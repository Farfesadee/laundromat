"""Staff desk reports: staff can read, customers cannot."""
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from fastapi.testclient import TestClient

from app.core import security as sec
from app.core.config import settings
from app.core.database import Base, SessionLocal, engine, init_db
from app.main import app
from app.models import Order, Payment, Shift, User, WashUnit
from app.scripts.seed import seed


def _client() -> TestClient:
    engine.dispose()
    Base.metadata.drop_all(bind=engine)
    init_db()
    seed()
    db = SessionLocal()
    try:
        db.add(User(store_id=settings.STORE_ID, email="staff@test.com", name="Staff",
                    role="staff", password_hash=sec.hash_password("Staff1234")))
        o = Order(store_id=settings.STORE_ID, order_no=9001, status="pending_payment",
                  payment_status="unpaid", total=400000)
        db.add(o)
        db.flush()
        db.add(WashUnit(order_id=o.id, unit_no="9001-1", queue_seq=1, status="queued"))
        db.add(Payment(store_id=settings.STORE_ID, order_id=o.id, method="transfer",
                       bank="Opay", amount=400000, kind="payment", status="confirmed"))
        db.add(Shift(store_id=settings.STORE_ID, host_id="", kind="opening",
                     status="open", amount_kobo=400000))
        db.commit()
    finally:
        db.close()
    return TestClient(app)


def _staff(c: TestClient) -> dict:
    r = c.post("/api/v1/auth/staff/login", json={"email": "staff@test.com", "password": "Staff1234"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _customer(c: TestClient) -> dict:
    r = c.post("/api/v1/auth/register", json={
        "first_name": "Report", "preferred_name": "Report", "phone": "+2348010009999", "email": "report@test.com",
        "password": "Customer1234",
    })
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_staff_reports_readable_by_staff_and_not_customers():
    c = _client()
    r = c.get("/api/v1/staff/reports", headers=_staff(c))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["orders_today"] >= 1
    assert body["washes_today"] >= 1
    assert body["payments_kobo"] >= 400000
    assert any(x["bank"] == "Opay" and x["amount_kobo"] == 400000
               for x in body["payments_by_bank"])
    assert body["payments_by_method"]
    assert body["unpaid_count"] >= 1
    for key in ("id", "host", "kind", "note", "amount_kobo", "mismatch_kobo",
                "status", "started_at", "ended_at"):
        assert key in body["shifts"][0]

    assert c.get("/api/v1/staff/reports", headers=_customer(c)).status_code == 403


def test_staff_shift_open_close_and_handover():
    c = _client()
    h = _staff(c)
    db = SessionLocal()
    try:
        staff_id = db.query(User).filter(User.email == "staff@test.com").first().id
    finally:
        db.close()

    opened = c.post("/api/v1/staff/shifts/open", json={"kind": "closing"}, headers=h)
    assert opened.status_code == 201, opened.text
    shift_id = opened.json()["id"]
    assert opened.json()["status"] == "open"

    conflict = c.post("/api/v1/staff/shifts/open", json={"kind": "opening"}, headers=h)
    assert conflict.status_code == 409

    closed = c.post("/api/v1/staff/shifts/close", json={"note": "Cash checked"}, headers=h)
    assert closed.status_code == 200, closed.text
    assert closed.json()["status"] == "closed"

    handover = c.post("/api/v1/staff/shifts/handover", json={
        "shift_id": shift_id, "to_host_id": staff_id, "note": "Two washes left",
    }, headers=h)
    assert handover.status_code == 201, handover.text
    handover_id = handover.json()["id"]

    pending = c.get("/api/v1/staff/shifts/handover/pending", headers=h)
    assert pending.status_code == 200, pending.text
    assert any(row["id"] == handover_id for row in pending.json())

    denied = c.post(f"/api/v1/staff/shifts/handover/{handover_id}/accept", json={"rules_accepted": False}, headers=h)
    assert denied.status_code == 400

    accepted = c.post(f"/api/v1/staff/shifts/handover/{handover_id}/accept", json={"rules_accepted": True}, headers=h)
    assert accepted.status_code == 200, accepted.text

