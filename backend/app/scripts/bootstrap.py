"""Small, idempotent startup data migrations.

create_all() adds new tables on an existing database. This module handles the
two data changes that create_all cannot express:

1. Staff capability grants: before capabilities existed, every active staff
   account could work the queue. Backfill those accounts once so deploys do not
   silently lock the team out. New staff accounts start with no grants.
2. The counter products the store sells: drinks, coffee and a small set of
   laundry essentials are added to the catalogue when they are missing.
"""
from __future__ import annotations

from sqlalchemy import func

from app.core.capabilities import ALL_CAPABILITIES
from app.core.config import settings
from app.core.database import SessionLocal
from app.models import Service, Setting, StaffPermission, StoreHours, User

BACKFILL_KEY = "staff_permissions_backfilled_v1"

WASH_PACKAGES = (
    ("self_service_wash", "1 wash", 1, 400000),
    ("self_service_wash", "2 washes", 2, 760000),
    ("self_service_wash", "3 washes", 3, 1050000),
    ("dropoff_wash", "1 wash", 1, 550000),
    ("dropoff_wash", "2 washes", 2, 1050000),
)


def _ensure_wash_packages(db) -> int:
    """Seed the package prices shown on the website and booking flow."""
    added = 0
    for kind, name, washes, price in WASH_PACKAGES:
        exists = (
            db.query(Service.id)
            .filter(Service.store_id == settings.STORE_ID, Service.kind == kind, func.lower(Service.name) == name.lower())
            .first()
        )
        if exists:
            continue
        db.add(Service(store_id=settings.STORE_ID, kind=kind, name=name,
                       unit_price=price, washes=washes, is_active=True))
        added += 1
    return added


PRODUCTS = (
    ("Bottled Water", "drink", 50000),
    ("Soft Drink", "drink", 100000),
    ("Hot Coffee", "coffee", 150000),
    ("Iced Coffee", "coffee", 200000),
    ("Latte", "coffee", 200000),
    ("Espresso", "coffee", 150000),
    ("Cappuccino", "coffee", 250000),
    ("Laundry Bag", "retail", 750000),
    ("Detergent Sachet", "retail", 30000),
    ("Fabric Softener Sachet", "retail", 30000),
)


def _backfill_staff_permissions(db) -> int:
    flag = db.query(Setting).filter(Setting.key == BACKFILL_KEY).first()
    if flag:
        return 0
    granted = 0
    staff = db.query(User).filter(User.role == "staff", User.is_active == True).all()  # noqa: E712
    for user in staff:
        existing = db.query(StaffPermission).filter(StaffPermission.user_id == user.id).count()
        if existing:
            continue
        for capability in ALL_CAPABILITIES:
            db.add(StaffPermission(store_id=user.store_id, user_id=user.id,
                                   capability=capability, granted_by="startup-backfill"))
        granted += 1
    db.add(Setting(store_id=settings.STORE_ID, key=BACKFILL_KEY, value={"v": True}))
    return granted


WEEKLY_HOURS = {
    0: ("07:00", "09:00", "21:00"),
    1: ("07:00", "09:00", "21:00"),
    2: ("07:00", "09:00", "21:00"),
    3: ("07:00", "09:00", "21:00"),
    4: ("07:00", "09:00", "21:00"),
    5: ("07:00", "09:00", "21:00"),
    6: ("09:00", "10:00", "20:00"),
}


def _ensure_store_hours(db) -> int:
    """Seed the owner's weekly schedule once, then leave owner edits alone."""
    added = 0
    for weekday, (queue_open, washes_start, close) in WEEKLY_HOURS.items():
        exists = db.query(StoreHours.id).filter(
            StoreHours.store_id == settings.STORE_ID, StoreHours.weekday == weekday
        ).first()
        if exists:
            continue
        db.add(StoreHours(store_id=settings.STORE_ID, weekday=weekday,
                          queue_opens_at=queue_open, washes_start_at=washes_start,
                          closes_at=close))
        added += 1
    return added


def _ensure_store_products(db) -> int:
    added = 0
    for name, kind, price in PRODUCTS:
        exists = db.query(Service.id).filter(func.lower(Service.name) == name.lower()).first()
        if exists:
            continue
        db.add(Service(store_id=settings.STORE_ID, kind=kind, name=name,
                       unit_price=price, is_active=True))
        added += 1
    return added


def bootstrap_defaults() -> dict:
    db = SessionLocal()
    try:
        backfilled = _backfill_staff_permissions(db)
        products = _ensure_store_products(db)
        packages = _ensure_wash_packages(db)
        hours = _ensure_store_hours(db)
        db.commit()
        return {"staff_backfilled": backfilled, "products_added": products,
                "packages_added": packages, "hours_added": hours}
    finally:
        db.close()
