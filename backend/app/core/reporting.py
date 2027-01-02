"""Shared definitions for washes, channels, status labels and local-day bounds.

All customer-facing and admin surfaces use these so the same numbers appear
everywhere. A wash only counts as started once staff press Start wash.
"""
from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone

from app.core.config import settings

TRANSACTION_FEE_NUMERATOR = 25  # 2.5 percent, in tenths of a percent
TRANSACTION_FEE_DENOMINATOR = 1000

STARTED_STATUSES = ("washing", "wash_done", "drying", "ready", "collected")
ONGOING_STATUSES = ("washing", "wash_done", "drying", "ready")
TERMINAL_STATUSES = ("collected", "cancelled", "expired", "missed")

STATUS_POSSIBLE = "Possible wash"
STATUS_ONGOING = "Ongoing"
STATUS_COMPLETED = "Completed"
STATUS_MISSED = "Missed"
STATUS_CANCELLED = "Cancelled"

DISPLAY_STATUSES = (
    STATUS_POSSIBLE, STATUS_ONGOING, STATUS_COMPLETED, STATUS_MISSED, STATUS_CANCELLED
)


def store_tz():
    try:
        from zoneinfo import ZoneInfo
        return ZoneInfo(settings.STORE_TIMEZONE)
    except Exception:
        return timezone.utc


def now_local() -> datetime:
    return datetime.now(store_tz())


def local_today() -> date:
    return now_local().date()


def to_local_date(value: datetime | date | None) -> date | None:
    if not value:
        return None
    if isinstance(value, datetime):
        return value.astimezone(store_tz()).date() if value.tzinfo else value.date()
    return value


def day_bounds_utc(day: date) -> tuple[datetime, datetime]:
    """Naive UTC start (inclusive) and end (exclusive) for a store-local date."""
    tz = store_tz()
    start = datetime.combine(day, time.min, tzinfo=tz).astimezone(timezone.utc).replace(tzinfo=None)
    end = (datetime.combine(day + timedelta(days=1), time.min, tzinfo=tz)
           .astimezone(timezone.utc).replace(tzinfo=None))
    return start, end


def period_bounds_utc(start_date: date, end_date: date) -> tuple[datetime, datetime]:
    start, _ = day_bounds_utc(start_date)
    _, end = day_bounds_utc(end_date)
    return start, end


def local_naive(dt: datetime | None) -> datetime | None:
    if not dt:
        return None
    aware = dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    return aware.astimezone(store_tz()).replace(tzinfo=None)


def wash_started_on(u, day: date) -> bool:
    """A wash counts as done on the day staff pressed Start wash."""
    return (
        u.wash_started_at is not None
        and u.status not in ("cancelled", "missed")
        and to_local_date(u.wash_started_at) == day
    )


def is_started(u) -> bool:
    return u.status in STARTED_STATUSES


def is_ongoing(u) -> bool:
    return u.status in ONGOING_STATUSES


def transaction_fee_kobo(base_kobo: int) -> int:
    """2.5 percent charge on every transaction, rounded to the nearest kobo."""
    base = max(0, int(base_kobo or 0))
    return (base * TRANSACTION_FEE_NUMERATOR + TRANSACTION_FEE_DENOMINATOR // 2) // TRANSACTION_FEE_DENOMINATOR


def wash_tag(order) -> str:
    t = (getattr(order, "type", "") or "").lower()
    if t in ("dropoff", "drop_off", "dropoff_wash"):
        return "DO"
    if t in ("self_service", "self_service_wash", "self", "wash"):
        return "SS"
    return "OTHER"


def channel_label(order) -> str:
    c = (getattr(order, "channel", "") or "").lower()
    return "Online" if c in ("online", "web", "app") else "Walk-in"


def display_status(order, units: list) -> str:
    raw = (getattr(order, "status", "") or "").lower()
    if raw in ("cancelled", "expired"):
        return STATUS_CANCELLED
    statuses = [getattr(u, "status", "") for u in units]
    started = [s for s in statuses if s in STARTED_STATUSES]
    if started:
        return STATUS_COMPLETED if all(s == "collected" for s in started) else STATUS_ONGOING
    any_missed = any(s == "missed" for s in statuses)
    any_waiting = any(s in ("queued", "grace") for s in statuses)
    if any_missed and not any_waiting:
        return STATUS_MISSED
    return STATUS_POSSIBLE


def wash_groups(db) -> dict:
    """Three wash groups used on Owner and Overview, with SS/DO counts."""
    from collections import defaultdict
    from app.models import Customer, Order, WashUnit

    orders = {o.id: o for o in db.query(Order).all()}
    customers = {c.id: c for c in db.query(Customer).all()}
    units = db.query(WashUnit).order_by(WashUnit.created_at.desc()).all()
    groups = {
        "possible_washes": {"ss": 0, "do": 0, "total": 0, "rows": []},
        "unpaid_walkins": {"ss": 0, "do": 0, "total": 0, "rows": []},
        "paid_ongoing": {"ss": 0, "do": 0, "total": 0, "rows": []},
    }
    for u in units:
        o = orders.get(u.order_id)
        if not o or o.status in ("cancelled", "expired"):
            continue
        tag = wash_tag(o)
        if tag not in ("SS", "DO"):
            continue
        key = None
        if is_started(u):
            if o.payment_status == "paid":
                if is_ongoing(u):
                    key = "paid_ongoing"
            else:
                key = "unpaid_walkins"
        elif u.status in ("queued", "grace"):
            key = "possible_washes"
        if not key:
            continue
        bucket = groups[key]
        bucket["total"] += 1
        bucket["ss" if tag == "SS" else "do"] += 1
        if len(bucket["rows"]) < 8:
            c = customers.get(o.customer_id)
            bucket["rows"].append({
                "id": u.id,
                "unit_no": u.unit_no,
                "order_no": o.order_no,
                "tag": tag,
                "customer": (
                    (c.preferred_name or c.first_name or c.phone) if c else "Walk-in"
                ) or "Walk-in",
                "status": u.status,
                "started_at": _iso(u.wash_started_at),
                "paid": o.payment_status == "paid",
            })
    return groups


def _iso(value) -> str:
    if not value:
        return ""
    return value.isoformat() if hasattr(value, "isoformat") else str(value)
