"""Business rules: loyalty first, then the best promo, then the owner PIN discount."""
import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from fastapi.testclient import TestClient

from app.core import security as sec
from app.core.capabilities import CAP_ORDERS_CREATE, set_capabilities
from app.core.config import settings
from app.core.database import Base, SessionLocal, engine, init_db
from app.main import app
from app.models import StockItem, User
from app.scripts.seed import seed


def _client() -> TestClient:
    engine.dispose()
    Base.metadata.drop_all(bind=engine)
    init_db()
    seed()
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
        db.add(User(store_id=settings.STORE_ID, email="owner@test.com", name="Owner",
                    role="owner", password_hash=sec.hash_password("Owner1234")))
        db.add(User(store_id=settings.STORE_ID, email="super@test.com", name="Super Admin",
                    role="super_admin", password_hash=sec.hash_password("Super1234")))
        staff = User(store_id=settings.STORE_ID, email="staff@test.com", name="Staff",
                     role="staff", password_hash=sec.hash_password("Staff1234"),
                     pin_hash=sec.hash_pin("1234"))
        db.add(staff)
        db.flush()
        set_capabilities(db, staff.id, [CAP_ORDERS_CREATE], granted_by="owner")
        db.add(StockItem(store_id=settings.STORE_ID, name="Detergent Sachet", unit="sachet",
                         units_per_case=60, reorder_cases=4, counted_by="wash", quantity=20))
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
        "first_name": "Rules", "preferred_name": "Rules", "phone": "+2348010007777", "email": "rules@test.com",
        "password": "Customer1234",
    })
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _configure_offers(c: TestClient, owner: dict) -> None:
    start = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
    end = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
    r = c.put("/api/v1/owner/offers", headers=_super(c), json={
        "discount_percent": 10,
        "discount_pin": "4321",
        "promos": [{
            "name": "Launch offer", "percent": 10, "starts_at": start,
            "ends_at": end, "applies_to": "self_service", "active": True,
        }],
        "milestones": [{
            "wash_number": 1, "free_washes": 1, "repeat_every": 0, "repeat_free": 0,
        }],
    })
    assert r.status_code == 200, r.text


def test_loyalty_then_promo_and_stock_deduction():
    c = _client()
    owner = _login(c, "owner@test.com", "Owner1234")
    customer = _customer(c)
    _configure_offers(c, owner)

    r = c.post("/api/v1/orders", headers=customer, json={
        "washes": 2, "type": "self_service", "channel": "in_store",
    })
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["loyalty_washes"] == 1
    assert body["loyalty_kobo"] == 400000
    assert body["promo_kobo"] > 0
    assert body["promo_name"] == "Launch offer"
    base = body["subtotal"] - body["loyalty_kobo"] - body["promo_kobo"] - body["discount"]
    assert body["fee_kobo"] == round(base * 0.025)
    assert body["total"] == base + body["fee_kobo"]

    sales = c.get("/api/v1/owner/sales", headers=owner)
    assert sales.status_code == 200, sales.text
    assert any(u["promo"] == "Launch offer" and u["amount_kobo"] == body["promo_kobo"]
               for u in sales.json()["promo_uses"])

    db = SessionLocal()
    try:
        item = db.query(StockItem).filter(StockItem.name == "Detergent Sachet").first()
        assert int(item.quantity) == 18
    finally:
        db.close()


def test_staff_discount_needs_owner_pin():
    c = _client()
    owner = _login(c, "owner@test.com", "Owner1234")
    staff = _login(c, "staff@test.com", "Staff1234")
    _configure_offers(c, owner)

    wrong = c.post("/api/v1/orders", headers=staff, json={
        "washes": 1, "type": "self_service", "channel": "in_store",
        "apply_discount": True, "discount_pin": "0000",
    })
    assert wrong.status_code == 403, wrong.text

    right = c.post("/api/v1/orders", headers=staff, json={
        "washes": 2, "type": "self_service", "channel": "in_store",
        "apply_discount": True, "discount_pin": "4321",
    })
    assert right.status_code == 200, right.text
    assert right.json()["discount"] > 0

    sales = c.get("/api/v1/owner/sales", headers=owner)
    assert any(d["amount_kobo"] == right.json()["discount"] for d in sales.json()["discounts"])


def test_customer_cannot_apply_discount():
    c = _client()
    _configure_offers(c, _login(c, "owner@test.com", "Owner1234"))
    customer = _customer(c)
    r = c.post("/api/v1/orders", headers=customer, json={
        "washes": 1, "type": "self_service", "channel": "in_store",
        "apply_discount": True, "discount_pin": "4321",
    })
    assert r.status_code == 200, r.text
    assert r.json()["discount"] == 0
