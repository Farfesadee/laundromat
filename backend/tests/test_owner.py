"""Owner console: owner-only reads and writes for the seven tab design."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from fastapi.testclient import TestClient

from app.core import security as sec
from app.core.config import settings
from app.core.database import Base, SessionLocal, engine, init_db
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
        db.add(
            User(
                store_id=settings.STORE_ID,
                email="owner@test.com",
                name="Owner",
                role="owner",
                password_hash=sec.hash_password("Owner1234"),
            )
        )
        db.add(
            User(
                store_id=settings.STORE_ID,
                email="super@test.com",
                name="Super Admin",
                role="super_admin",
                password_hash=sec.hash_password("Super1234"),
            )
        )
        db.add(
            User(
                store_id=settings.STORE_ID,
                email="staff@test.com",
                name="Staff",
                role="staff",
                password_hash=sec.hash_password("Staff1234"),
            )
        )
        db.commit()
    finally:
        db.close()
    return TestClient(app)


def _login(c: TestClient, email: str, password: str) -> dict:
    r = c.post("/api/v1/auth/staff/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _owner(c: TestClient) -> dict:
    return _login(c, "owner@test.com", "Owner1234")


def _super(c: TestClient) -> dict:
    return _login(c, "super@test.com", "Super1234")


def test_owner_can_read_sales():
    c = _client()
    h = _super(c)
    r = c.get("/api/v1/owner/sales", headers=h)
    assert r.status_code == 200, r.text
    body = r.json()
    for key in ("today_kobo", "month_kobo", "year_kobo", "month_expenses_kobo",
                "month_profit_kobo", "last_year_same_days_kobo", "daily", "monthly",
                "shifts", "daily_closes", "unpaid", "promo_uses", "discounts"):
        assert key in body


def test_owner_expense_create_list_delete():
    c = _client()
    h = _super(c)
    r = c.post(
        "/api/v1/owner/expenses",
        json={"month": 6, "year": 2026, "category": "Rent", "amount_kobo": 15000000,
              "note": "June rent"},
        headers=h,
    )
    assert r.status_code == 201, r.text
    eid = r.json()["id"]
    listed = c.get("/api/v1/owner/expenses?month=6&year=2026", headers=h)
    assert listed.status_code == 200, listed.text
    body = listed.json()
    assert any(e["id"] == eid and e["amount_kobo"] == 15000000 for e in body["items"])
    assert body["total_kobo"] >= 15000000
    assert len(body["by_month"]) == 12
    assert c.delete(f"/api/v1/owner/expenses/{eid}", headers=h).status_code == 200
    assert not any(e["id"] == eid for e in c.get(
        "/api/v1/owner/expenses?month=6&year=2026", headers=h
    ).json()["items"])


def test_owner_stock_request_and_approval_changes_quantity():
    c = _client()
    h = _super(c)
    r = c.post(
        "/api/v1/owner/stock",
        json={"name": "Regular detergent", "unit": "sachet", "units_per_case": 60,
              "reorder_cases": 4, "counted_by": "wash", "quantity": 0},
        headers=h,
    )
    assert r.status_code == 201, r.text
    iid = r.json()["id"]
    r = c.post(
        "/api/v1/owner/stock/requests",
        json={"kind": "delivery", "item_id": iid, "cases": 2, "note": "Restock"},
        headers=h,
    )
    assert r.status_code == 201, r.text
    rid = r.json()["id"]
    before = c.get("/api/v1/owner/stock", headers=h).json()
    assert any(x["id"] == iid and x["quantity"] == 0 for x in before["items"])
    assert any(x["id"] == rid and x["status"] == "pending" for x in before["requests"])
    r = c.patch(f"/api/v1/owner/stock/requests/{rid}/approve", headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["quantity"] == 120
    after = c.get("/api/v1/owner/stock", headers=h).json()
    assert any(x["id"] == iid and x["quantity"] == 120 for x in after["items"])
    assert any(x["item_id"] == iid and x["change"] == 120 and x["reason"] == "delivery"
               for x in after["movements"])


def test_owner_put_and_get_offers_is_idempotent():
    c = _client()
    h = _super(c)
    payload = {
        "discount_percent": 12,
        "discount_pin": "4321",
        "free_washes_per_week": 4,
        "promos": [{"name": "December deal", "percent": 10, "starts_at": "2026-12-01",
                    "ends_at": "2026-12-31", "applies_to": "dropoff", "active": True}],
        "milestones": [{"wash_number": 30, "free_washes": 1, "repeat_every": 0, "repeat_free": 0}],
        "handover_rules": [{"text": "Count the money in each bank app", "position": 1,
                            "active": True}],
    }
    assert c.put("/api/v1/owner/offers", json=payload, headers=_owner(c)).status_code == 403
    r = c.put("/api/v1/owner/offers", json=payload, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["discount_percent"] == 12
    first = c.get("/api/v1/owner/offers", headers=h)
    assert first.status_code == 200, first.text
    body = first.json()
    assert body["discount_pin"] == "4321"
    assert body["free_washes_per_week"] == 4
    assert body["promos"][0]["name"] == "December deal"
    assert body["milestones"][0]["wash_number"] == 30
    assert body["handover_rules"][0]["text"] == "Count the money in each bank app"
    r = c.put("/api/v1/owner/offers", json=payload, headers=_super(c))
    assert r.status_code == 200, r.text
    second = c.get("/api/v1/owner/offers", headers=h).json()
    assert len(second["promos"]) == 1
    assert len(second["milestones"]) == 1
    assert len(second["handover_rules"]) == 1


def test_owner_can_add_care_log_and_read_price_log():
    c = _client()
    h = _super(c)
    machines = c.get("/api/v1/admin/machines", headers=h).json()
    mid = machines[0]["id"]
    r = c.post(
        "/api/v1/owner/machines/care",
        json={"machine_id": mid, "kind": "Cleaned the lint filter", "note": "Morning check"},
        headers=h,
    )
    assert r.status_code == 201, r.text
    logs = c.get("/api/v1/owner/machines/care", headers=h)
    assert logs.status_code == 200, logs.text
    assert any(x["machine_id"] == mid and x["host"] == "Super Admin" for x in logs.json())

    services = c.get("/api/v1/admin/services", headers=h).json()
    sid = next(s["id"] for s in services if s["kind"] == "retail")
    r = c.patch(f"/api/v1/admin/services/{sid}", json={"unit_price": 999000}, headers=_super(c))
    assert r.status_code == 200, r.text
    log = c.get("/api/v1/owner/products/price-log", headers=h)
    assert log.status_code == 200, log.text
    assert any(x["entity_type"] == "service" and x["entity_id"] == sid
               and x["new_kobo"] == 999000 for x in log.json())


def test_non_owner_cannot_open_owner_console():
    c = _client()
    h = _login(c, "staff@test.com", "Staff1234")
    for path in ("/api/v1/owner/sales", "/api/v1/owner/expenses", "/api/v1/owner/stock",
                 "/api/v1/owner/offers", "/api/v1/owner/machines/care",
                 "/api/v1/owner/products/price-log"):
        assert c.get(path, headers=h).status_code == 403
