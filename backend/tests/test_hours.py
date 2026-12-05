"""Per-day opening hours: owner schedule, public display and booking rules."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from fastapi.testclient import TestClient

from app.core import security as sec
from app.core.config import settings
from app.core.database import Base, SessionLocal, engine, init_db
from app.core.hours import _local_today
from app.main import app
from app.models import User
from app.scripts.seed import seed


def _client() -> TestClient:
    engine.dispose()
    Base.metadata.drop_all(bind=engine)
    init_db()
    seed()
    db = SessionLocal()
    try:
        db.add(User(store_id=settings.STORE_ID, email="owner@test.com", name="Owner",
                    role="owner", password_hash=sec.hash_password("Owner1234")))
        db.add(User(store_id=settings.STORE_ID, email="super@test.com", name="Super Admin",
                    role="super_admin", password_hash=sec.hash_password("Super1234")))
        db.commit()
    finally:
        db.close()
    return TestClient(app)


def _login(c: TestClient, email: str, password: str) -> dict:
    r = c.post("/api/v1/auth/staff/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _super(c: TestClient) -> dict:
    return _login(c, "super@test.com", "Super1234")


def _customer(c: TestClient) -> dict:
    r = c.post("/api/v1/auth/register", json={
        "first_name": "Hours", "preferred_name": "Hours", "phone": "+2348010005555", "email": "hours@test.com",
        "password": "Customer1234",
    })
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_default_weekly_hours_are_public():
    c = _client()
    r = c.get("/api/v1/store/hours")
    assert r.status_code == 200, r.text
    days = r.json()["days"]
    assert len(days) == 7
    assert days[0]["day"] == "Monday"
    assert (days[0]["queue_opens_at"], days[0]["washes_start_at"], days[0]["closes_at"]) == ("07:00", "09:00", "21:00")
    assert days[6]["day"] == "Sunday"
    assert (days[6]["queue_opens_at"], days[6]["washes_start_at"], days[6]["closes_at"]) == ("09:00", "10:00", "20:00")

    status = c.get("/api/v1/store/status")
    assert status.status_code == 200, status.text
    body = status.json()
    assert body["queue_open"] in ("07:00", "09:00")
    assert "washes_start" in body and "day" in body


def test_owner_can_edit_hours():
    c = _client()
    owner = _login(c, "owner@test.com", "Owner1234")
    days = c.get("/api/v1/owner/hours", headers=owner).json()["days"]
    days[0]["queue_opens_at"] = "07:30"
    days[0]["washes_start_at"] = "09:30"
    days[0]["closes_at"] = "20:30"
    assert c.put("/api/v1/owner/hours", headers=owner, json={"days": days}).status_code == 403
    r = c.put("/api/v1/owner/hours", headers=_super(c), json={"days": days})
    assert r.status_code == 200, r.text
    assert r.json()["days"][0]["queue_opens_at"] == "07:30"
    assert c.get("/api/v1/store/hours").json()["days"][0]["washes_start_at"] == "09:30"
    assert c.get("/api/v1/owner/hours").status_code == 401
    assert c.get("/api/v1/owner/hours", headers=_customer(c)).status_code == 403


def test_booking_outside_opening_hours_is_blocked():
    c = _client()
    owner = _login(c, "owner@test.com", "Owner1234")
    customer = _customer(c)
    days = c.get("/api/v1/owner/hours", headers=owner).json()["days"]
    today = _local_today().weekday()
    days[today]["queue_opens_at"] = "00:00"
    days[today]["washes_start_at"] = "00:00"
    days[today]["closes_at"] = "00:00"
    assert c.put("/api/v1/owner/hours", headers=_super(c), json={"days": days}).status_code == 200

    r = c.post("/api/v1/orders", headers=customer, json={
        "washes": 1, "type": "self_service", "channel": "in_store",
    })
    assert r.status_code == 409, r.text
    assert "queue is closed" in r.json()["detail"]
