"""Missed washes at close and 30-day customer requeue."""
import os, sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from fastapi.testclient import TestClient
from app.core import security as sec
from app.core.config import settings
from app.core.database import Base, SessionLocal, engine, init_db
from app.main import app
from app.models import Customer, Order, Payment, StoreHours, WashUnit
from app.scripts.seed import seed
from app.workers.jobs import close_day_and_mark_missed


def _client():
    engine.dispose()
    Base.metadata.drop_all(bind=engine)
    init_db()
    seed()
    db = SessionLocal()
    try:
        for row in db.query(StoreHours).all():
            row.queue_opens_at = "00:00"
            row.washes_start_at = "00:00"
            row.closes_at = "23:59"
        db.commit()
    finally:
        db.close()
    return TestClient(app)


def test_missed_wash_requires_no_second_payment_and_requeues():
    c = _client()
    payload = {
        "first_name": "Tola",
        "last_name": "Ade",
        "preferred_name": "Tola",
        "phone": "08055550199",
        "email": "tola@example.com",
        "password": "Customer1234",
    }
    reg = c.post("/api/v1/auth/register", json=payload)
    assert reg.status_code == 201, reg.text
    h = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    created = c.post(
        "/api/v1/orders",
        json={"phone": "+2348055550199", "preferred_name": "Tola", "email": "tola@example.com",
              "washes": 1, "channel": "online"},
        headers=h,
    )
    assert created.status_code == 200, created.text
    oid = created.json()["id"]

    db = SessionLocal()
    try:
        order = db.get(Order, oid)
        order.payment_status = "paid"
        order.status = "booked"
        db.add(Payment(store_id=settings.STORE_ID, order_id=oid, method="monnify",
                       amount=order.total, kind="payment", status="confirmed",
                       paystack_reference="MNFY-TEST-REQUEUE"))
        unit = db.query(WashUnit).filter(WashUnit.order_id == oid).first()
        if not unit:
            unit = WashUnit(store_id=settings.STORE_ID, order_id=oid,
                            unit_no=f"{order.order_no}-1", queue_seq=1, status="queued")
            db.add(unit)
        unit.created_at = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=1)
        for row in db.query(StoreHours).all():
            row.closes_at = "00:01"
        db.commit()
        uid = unit.id
    finally:
        db.close()

    result = close_day_and_mark_missed()
    assert result["marked"] >= 1

    rows = c.get("/api/v1/me/orders", headers=h).json()
    unit_row = next(u for o in rows for u in o["units"] if u["id"] == uid)
    assert unit_row["status"] == "missed"
    assert unit_row["missed_at"]
    assert unit_row["paid_at"]

    # Next day: booking opens again.
    db = SessionLocal()
    try:
        for row in db.query(StoreHours).all():
            row.closes_at = "23:59"
        db.commit()
    finally:
        db.close()
    assert c.get("/api/v1/me/orders", headers=h).json()[0]["units"][0]["can_requeue"] is True

    r = c.post(f"/api/v1/wash-units/{uid}/requeue", json={}, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["ok"] is True

    rows = c.get("/api/v1/me/orders", headers=h).json()
    unit_row = next(u for o in rows for u in o["units"] if u["id"] == uid)
    assert unit_row["status"] == "queued"

    # A second requeue on a non-missed unit is rejected.
    assert c.post(f"/api/v1/wash-units/{uid}/requeue", json={}, headers=h).status_code == 409
