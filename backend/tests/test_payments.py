"""Paystack webhook: signature, replay idempotency, amount mismatch."""
import os, sys, json, hashlib, hmac
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from fastapi.testclient import TestClient
from app.main import app
from app.core.database import SessionLocal, init_db
from app.core import security as sec
from app.core.capabilities import ALL_CAPABILITIES, set_capabilities
from app.core.config import settings
from app.models import User, WashUnit
from app.scripts.seed import seed

DB = os.path.join(os.path.dirname(__file__), "..", "laundromat.db")

def _client():
    from app.core.database import engine, Base
    engine.dispose()
    Base.metadata.drop_all(bind=engine)
    init_db(); seed()
    db = SessionLocal()
    try:
        from app.models import StoreHours
        for hours_row in db.query(StoreHours).all():
            hours_row.queue_opens_at = "00:00"
            hours_row.closes_at = "23:59"
        db.commit()
    finally:
        db.close()
    db = SessionLocal()
    try:
        staff = db.query(User).filter(User.email == "staff@test.com").first()
        if not staff:
            staff = User(store_id=settings.STORE_ID, email="staff@test.com", name="Staff",
                         role="staff", password_hash=sec.hash_password("Staff1234"))
            db.add(staff)
            db.flush()
        set_capabilities(db, staff.id, list(ALL_CAPABILITIES), granted_by="test")
        db.commit()
    finally:
        db.close()
    return TestClient(app)

def _staff(c):
    r = c.post("/api/v1/auth/staff/login", json={"email": "staff@test.com", "password": "Staff1234"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}

def _sign(body: bytes):
    return hmac.new(settings.PAYSTACK_SECRET_KEY.encode(), body, hashlib.sha512).hexdigest()

def test_online_order_opens_queue_only_after_payment():
    c = _client(); h = _staff(c)
    r = c.post("/api/v1/orders", json={"phone": "+2348031234599", "preferred_name": "Online",
                                       "washes": 2, "channel": "online"}, headers=h)
    assert r.status_code == 200, r.text
    body = r.json(); oid = body["id"]
    assert body["payment_required"] is True
    assert all(u["order_id"] != oid for u in c.get("/api/v1/queue", headers=h).json())
    event = {"event": "charge.success", "data": {"reference": "REF-ONLINE-1", "amount": body["total"],
             "status": "success", "metadata": {"order_id": oid, "washes": 2}}}
    raw = json.dumps(event).encode()
    hd = {"x-paystack-signature": _sign(raw), "Content-Type": "application/json"}
    assert c.post("/api/v1/webhooks/paystack", content=raw, headers=hd).status_code == 200
    queued = [u for u in c.get("/api/v1/queue", headers=h).json() if u["order_id"] == oid]
    assert len(queued) == 2


def test_retail_payment_never_creates_wash_units():
    c = _client(); h = _staff(c)
    item = c.get("/api/v1/store/catalogue").json()[0]
    r = c.post(
        "/api/v1/orders",
        json={
            "phone": "+2348031234777",
            "preferred_name": "Store Shopper",
            "email": "shopper@example.com",
            "washes": 0,
            "type": "retail",
            "channel": "online",
            "items": [{"service_id": item["id"], "qty": 2}],
        },
        headers=h,
    )
    assert r.status_code == 200, r.text
    body = r.json()
    oid = body["id"]
    assert body["payment_required"] is True
    assert body["queue_units"] == 0

    event = {
        "event": "charge.success",
        "data": {
            "reference": "REF-STORE-1",
            "amount": body["total"],
            "status": "success",
            "metadata": {"order_id": oid, "washes": 5},
        },
    }
    raw = json.dumps(event).encode()
    signature = {"x-paystack-signature": _sign(raw), "Content-Type": "application/json"}
    assert c.post("/api/v1/webhooks/paystack", content=raw, headers=signature).status_code == 200

    detail = c.get(f"/api/v1/orders/{oid}", headers=h).json()
    assert detail["payment_status"] == "paid"
    assert detail["status"] == "booked"
    assert all(row["order_id"] != oid for row in c.get("/api/v1/queue", headers=h).json())

    db = SessionLocal()
    try:
        assert db.query(WashUnit).filter(WashUnit.order_id == oid).count() == 0
    finally:
        db.close()


def test_store_status_reports_payment_mode():
    c = _client()
    r = c.get("/api/v1/store/status")
    assert r.status_code == 200 and "payments_online" in r.json()


def test_webhook_replay_and_mismatch():
    c = _client(); h = _staff(c)
    r = c.post("/api/v1/orders", json={"phone": "+2348031234500", "preferred_name": "Webby",
                                       "washes": 1, "channel": "online"}, headers=h)
    assert r.status_code == 200, r.text
    oid = r.json()["id"]; total = r.json()["total"]
    event = {"event": "charge.success", "data": {"reference": "REF-1", "amount": total,
             "metadata": {"order_id": oid, "washes": 1}}}
    raw = json.dumps(event).encode()
    hd = {"x-paystack-signature": _sign(raw)}
    assert c.post("/api/v1/webhooks/paystack", content=raw, headers={**hd, "Content-Type": "application/json"}).status_code == 200
    r2 = c.post("/api/v1/webhooks/paystack", content=raw, headers={**hd, "Content-Type": "application/json"})
    assert r2.status_code == 200 and r2.json().get("duplicate") is True
    bad = c.post("/api/v1/webhooks/paystack", content=raw, headers={"x-paystack-signature": "nope", "Content-Type": "application/json"})
    assert bad.status_code == 401
    event2 = {"event": "charge.success", "data": {"reference": "REF-2", "amount": total + 100,
              "metadata": {"order_id": oid, "washes": 1}}}
    raw2 = json.dumps(event2).encode()
    hd2 = {"x-paystack-signature": _sign(raw2), "Content-Type": "application/json"}
    assert c.post("/api/v1/webhooks/paystack", content=raw2, headers=hd2).status_code == 409


def test_monnify_webhook_confirms_payment_and_is_idempotent():
    c = _client(); h = _staff(c)
    old_key, old_api = settings.MONNIFY_SECRET_KEY, settings.MONNIFY_API_KEY
    settings.MONNIFY_SECRET_KEY = "monnify-test-secret"
    settings.MONNIFY_API_KEY = "MK_TEST_EXAMPLE"
    try:
        assert c.post("/api/v1/webhooks/monnify", json={"eventType": "SUCCESSFUL_TRANSACTION",
                      "eventData": {"paymentReference": "BAD", "amountPaid": 100}},
                      headers={"monnify-signature": "bad"}).status_code == 401

        r = c.post("/api/v1/orders", json={"phone": "+2348031234598", "preferred_name": "Monnify",
                                           "washes": 2, "channel": "online"}, headers=h)
        assert r.status_code == 200, r.text
        oid, total = r.json()["id"], r.json()["total"]
        ref = "MNFY-LMT-TEST-1"
        db = SessionLocal()
        try:
            from app.models import Payment
            db.add(Payment(store_id=settings.STORE_ID, order_id=oid, method="monnify",
                           amount=total, kind="payment", status="pending",
                           paystack_reference=ref))
            db.commit()
        finally:
            db.close()

        event = {"eventType": "SUCCESSFUL_TRANSACTION",
                 "eventData": {"paymentReference": ref, "amountPaid": total / 100,
                               "paymentStatus": "PAID"}}
        raw = json.dumps(event, separators=(",", ":")).encode()
        sig = hmac.new(settings.MONNIFY_SECRET_KEY.encode(), raw, hashlib.sha512).hexdigest()
        hd = {"monnify-signature": sig, "Content-Type": "application/json"}
        first = c.post("/api/v1/webhooks/monnify", content=raw, headers=hd)
        assert first.status_code == 200, first.text
        assert first.json().get("duplicate") is False
        queued = [u for u in c.get("/api/v1/queue", headers=h).json() if u["order_id"] == oid]
        assert len(queued) == 2
        second = c.post("/api/v1/webhooks/monnify", content=raw, headers=hd)
        assert second.status_code == 200 and second.json().get("duplicate") is True
        other = {"eventType": "SETTLEMENT_COMPLETED", "eventData": {"paymentReference": ref}}
        raw2 = json.dumps(other, separators=(",", ":")).encode()
        hd2 = {"monnify-signature": hmac.new(settings.MONNIFY_SECRET_KEY.encode(), raw2,
               hashlib.sha512).hexdigest(), "Content-Type": "application/json"}
        ignored = c.post("/api/v1/webhooks/monnify", content=raw2, headers=hd2)
        assert ignored.status_code == 200 and ignored.json().get("ignored") is True
    finally:
        settings.MONNIFY_SECRET_KEY = old_key
        settings.MONNIFY_API_KEY = old_api
