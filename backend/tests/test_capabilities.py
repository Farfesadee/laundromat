"""Staff capability grants, counter sales, and wash movement controls."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from fastapi.testclient import TestClient

from app.core import security as sec
from app.core.capabilities import (
    ALL_CAPABILITIES,
    CAP_CHECKIN_MANAGE,
    CAP_ORDERS_CREATE,
    CAP_PAYMENTS_COLLECT,
    CAP_POS_SELL,
    CAP_QUEUE_MANAGE,
    CAP_WASH_MOVE,
    CAP_WASH_REMOVE,
)
from app.core.config import settings
from app.core.database import Base, SessionLocal, engine, init_db
from app.main import app
from app.models import AuditLog, User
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
        db.add(
            User(
                store_id=settings.STORE_ID,
                email="owner@test.com",
                name="Owner",
                role="owner",
                password_hash=sec.hash_password("Owner1234"),
                pin_hash=sec.hash_pin("4321"),
            )
        )
        db.add(
            User(
                store_id=settings.STORE_ID,
                email="super@test.com",
                name="Super Admin",
                role="super_admin",
                password_hash=sec.hash_password("Super1234"),
                pin_hash=sec.hash_pin("9876"),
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


def _super_admin(c: TestClient) -> dict:
    return _login(c, "super@test.com", "Super1234")


def _customer(c: TestClient, email: str, phone: str) -> dict:
    r = c.post(
        "/api/v1/auth/register",
        json={
            "first_name": "Store",
            "last_name": "Customer",
            "preferred_name": "Store Customer",
            "phone": phone,
            "email": email,
            "password": "Customer1234",
        },
    )
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _new_staff(c: TestClient, h: dict, email: str, caps: list[str]) -> str:
    r = c.post(
        "/api/v1/admin/team",
        json={
            "email": email,
            "name": email.split("@")[0],
            "role": "staff",
            "password": "Staff1234",
            "capabilities": caps,
        },
        headers=h,
    )
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _set_caps(c: TestClient, h: dict, uid: str, caps: list[str]) -> None:
    r = c.patch(f"/api/v1/admin/team/{uid}", json={"capabilities": caps}, headers=h)
    assert r.status_code == 200, r.text


def test_staff_needs_explicit_capabilities_and_me_lists_them():
    c = _client()
    h = _owner(c)
    uid = _new_staff(c, _super_admin(c), "queue.staff@test.com", [CAP_QUEUE_MANAGE])
    sh = _login(c, "queue.staff@test.com", "Staff1234")

    me = c.get("/api/v1/me", headers=sh).json()
    assert me["capabilities"] == [CAP_QUEUE_MANAGE]
    assert any(item["id"] == CAP_QUEUE_MANAGE for item in me["capability_catalog"])

    denied = c.post(
        "/api/v1/orders",
        json={"phone": "+2348090000001", "preferred_name": "Denied", "washes": 1},
        headers=sh,
    )
    assert denied.status_code == 403

    _set_caps(c, _super_admin(c), uid, [CAP_ORDERS_CREATE])
    created = c.post(
        "/api/v1/orders",
        json={"phone": "+2348090000001", "preferred_name": "Allowed", "washes": 1},
        headers=sh,
    )
    assert created.status_code == 200, created.text
    assert created.json()["queue_units"] == 1

    team = c.get("/api/v1/admin/team", headers=h).json()
    row = next(member for member in team if member["id"] == uid)
    assert row["granted_capabilities"] == [CAP_ORDERS_CREATE]
    assert row["capabilities"] == [CAP_ORDERS_CREATE]


def test_move_and_remove_require_reason_and_are_audited():
    c = _client()
    h = _owner(c)
    uid = _new_staff(c, _super_admin(c), "floor.staff@test.com", [CAP_QUEUE_MANAGE, CAP_WASH_MOVE, CAP_ORDERS_CREATE])
    sh = _login(c, "floor.staff@test.com", "Staff1234")

    order = c.post(
        "/api/v1/orders",
        json={"phone": "+2348090000002", "preferred_name": "Floor", "washes": 1},
        headers=sh,
    )
    assert order.status_code == 200, order.text
    oid = order.json()["id"]
    unit = next(u for u in c.get("/api/v1/queue", headers=sh).json() if u["order_id"] == oid)

    no_reason = c.post(
        f"/api/v1/wash-units/{unit['id']}/move",
        json={"status": "washing"},
        headers=sh,
    )
    assert no_reason.status_code == 400

    washer = next(m for m in c.get("/api/v1/machines", headers=sh).json()
                  if m["kind"] == "washer" and m["status"] == "available")
    moved = c.post(
        f"/api/v1/wash-units/{unit['id']}/move",
        json={"status": "washing", "machine_id": washer["id"], "reason": "Customer arrived early"},
        headers=sh,
    )
    assert moved.status_code == 200, moved.text

    denied_remove = c.post(
        f"/api/v1/wash-units/{unit['id']}/remove",
        json={"reason": "Duplicate booking"},
        headers=sh,
    )
    assert denied_remove.status_code == 403

    _set_caps(c, _super_admin(c), uid, [CAP_QUEUE_MANAGE, CAP_WASH_MOVE, CAP_WASH_REMOVE, CAP_ORDERS_CREATE])
    removed = c.post(
        f"/api/v1/wash-units/{unit['id']}/remove",
        json={"reason": "Duplicate booking"},
        headers=sh,
    )
    assert removed.status_code == 200, removed.text

    db = SessionLocal()
    try:
        reasons = {
            row.reason
            for row in db.query(AuditLog)
            .filter(AuditLog.action.in_(["wash.move", "wash.remove"]))
            .all()
        }
        assert "Customer arrived early" in reasons
        assert "Duplicate booking" in reasons
    finally:
        db.close()


def test_counter_sale_attaches_drinks_and_takes_payment():
    c = _client()
    h = _owner(c)
    _new_staff(c, _super_admin(c), "pos.staff@test.com",
               [CAP_ORDERS_CREATE, CAP_POS_SELL, CAP_PAYMENTS_COLLECT, CAP_CHECKIN_MANAGE])
    sh = _login(c, "pos.staff@test.com", "Staff1234")

    services = c.get("/api/v1/services").json()
    wash = next(s for s in services if s["kind"] == "self_service_wash")
    drink = next(s for s in services if s["kind"] == "coffee")

    created = c.post(
        "/api/v1/orders",
        json={
            "phone": "+2348090000003",
            "preferred_name": "Counter Customer",
            "washes": 1,
            "type": "self_service",
            "channel": "in_store",
            "items": [{"service_id": drink["id"], "qty": 2}],
        },
        headers=sh,
    )
    assert created.status_code == 200, created.text
    body = created.json()
    assert body["total"] == round((wash["unit_price"] + drink["unit_price"] * 2) * 1.025)

    detail = c.get(f"/api/v1/orders/{body['id']}", headers=sh).json()
    names = {item["name"]: item["qty"] for item in detail["items"]}
    assert names[drink["name"]] == 2

    paid = c.post(
        f"/api/v1/orders/{body['id']}/payments",
        json={"method": "transfer", "amount": body["total"]},
        headers=sh,
    )
    assert paid.status_code == 200, paid.text
    assert paid.json()["payment_status"] == "paid"
    assert paid.json()["balance"] == 0

    overpay = c.post(
        f"/api/v1/orders/{body['id']}/payments",
        json={"method": "cash", "amount": 100},
        headers=sh,
    )
    assert overpay.status_code == 409


def test_store_catalogue_lists_only_active_products():
    c = _client()
    h = _owner(c)

    catalogue = c.get("/api/v1/store/catalogue")
    assert catalogue.status_code == 200, catalogue.text
    rows = catalogue.json()
    assert rows
    assert {row["kind"] for row in rows} <= {"coffee", "drink", "retail", "other"}

    wash = next(
        service
        for service in c.get("/api/v1/admin/services", headers=h).json()
        if service["kind"] == "self_service_wash"
    )
    hidden = c.patch(
        f"/api/v1/admin/services/{wash['id']}",
        json={"is_active": False},
        headers=_super_admin(c),
    )
    assert hidden.status_code == 200, hidden.text
    after = c.get("/api/v1/store/catalogue").json()
    assert all(row["id"] != wash["id"] for row in after)


def test_admin_delete_archives_sold_products_and_removes_unused_ones():
    c = _client()
    h = _owner(c)
    super_h = _super_admin(c)

    created = c.post(
        "/api/v1/admin/services",
        json={"kind": "retail", "name": "Test Soap", "unit_price": 123400},
        headers=super_h,
    )
    assert created.status_code == 201, created.text
    sold_id = created.json()["id"]

    order = c.post(
        "/api/v1/orders",
        json={
            "washes": 0,
            "type": "retail",
            "channel": "in_store",
            "items": [{"service_id": sold_id, "qty": 2}],
        },
        headers=h,
    )
    assert order.status_code == 200, order.text
    assert order.json()["total"] == 252970
    oid = order.json()["id"]

    owner_denied = c.delete(f"/api/v1/admin/services/{sold_id}", headers=h)
    assert owner_denied.status_code == 403, owner_denied.text
    assert owner_denied.json()["detail"] == "Only a super admin can make changes."

    deleted = c.delete(f"/api/v1/admin/services/{sold_id}", headers=super_h)
    assert deleted.status_code == 200, deleted.text
    assert deleted.json()["archived"] is True
    assert all(
        row["id"] != sold_id for row in c.get("/api/v1/store/catalogue").json()
    )

    detail = c.get(f"/api/v1/orders/{oid}", headers=h).json()
    assert "Test Soap" in {item["name"] for item in detail["items"]}
    admin_row = next(
        row
        for row in c.get("/api/v1/admin/services", headers=h).json()
        if row["id"] == sold_id
    )
    assert admin_row["is_active"] is False

    unused = c.post(
        "/api/v1/admin/services",
        json={"kind": "retail", "name": "Unused Soap", "unit_price": 50000},
        headers=super_h,
    )
    unused_id = unused.json()["id"]
    assert c.delete(f"/api/v1/admin/services/{unused_id}", headers=h).status_code == 403
    removed = c.delete(f"/api/v1/admin/services/{unused_id}", headers=super_h)
    assert removed.status_code == 200, removed.text
    assert removed.json()["archived"] is False
    assert all(
        row["id"] != unused_id
        for row in c.get("/api/v1/admin/services", headers=h).json()
    )

    wash = next(
        row
        for row in c.get("/api/v1/admin/services", headers=h).json()
        if row["kind"] == "self_service_wash"
    )
    assert c.delete(f"/api/v1/admin/services/{wash['id']}", headers=super_h).status_code == 400


def test_customer_cannot_discount_or_skip_payment_on_a_store_order():
    c = _client()
    h = _customer(c, "store.customer@test.com", "08055559001")
    item = c.get("/api/v1/store/catalogue").json()[0]

    payload = {
        "washes": 0,
        "type": "retail",
        "channel": "online",
        "items": [{"service_id": item["id"], "qty": 1}],
        "discount": item["unit_price"],
        "paid": True,
        "idempotency_key": "store-order-retry-1",
    }
    created = c.post("/api/v1/orders", json=payload, headers=h)
    assert created.status_code == 200, created.text
    body = created.json()
    assert body["total"] == round(item["unit_price"] * 1.025)
    assert body["status"] == "pending_payment"
    assert body["payment_required"] is True

    retried = c.post("/api/v1/orders", json=payload, headers=h)
    assert retried.status_code == 200, retried.text
    assert retried.json()["id"] == body["id"]
    assert retried.json()["reused"] is True


def test_owner_has_full_access_and_can_check_in_and_complete():
    c = _client()
    h = _owner(c)
    me = c.get("/api/v1/me", headers=h).json()
    assert me["capabilities"] == list(ALL_CAPABILITIES)

    created = c.post(
        "/api/v1/orders",
        json={"phone": "+2348090000004", "preferred_name": "Owner Sale", "washes": 1},
        headers=h,
    )
    assert created.status_code == 200, created.text
    oid = created.json()["id"]
    assert c.post(f"/api/v1/orders/{oid}/check-in", headers=h).status_code == 200
    completed = c.post(f"/api/v1/orders/{oid}/complete", json={"reason": "Handed over"}, headers=h)
    assert completed.status_code == 200, completed.text
    detail = c.get(f"/api/v1/orders/{oid}", headers=h).json()
    assert detail["status"] == "collected"
