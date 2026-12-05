"""Weekly opening hours used by the queue, the website and the owner console."""
from __future__ import annotations

from datetime import date, datetime, time, timezone

from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import StoreHours

DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def _valid(value, fallback: str) -> str:
    try:
        time.fromisoformat(str(value))
        return str(value)
    except (TypeError, ValueError):
        return fallback


def hours_for(db: Session, day: date | None = None) -> dict:
    """Return the hours for a given local date, with safe env fallbacks."""
    day = day or _local_today()
    row = (
        db.query(StoreHours)
        .filter(StoreHours.store_id == settings.STORE_ID, StoreHours.weekday == day.weekday())
        .first()
    )
    fallback_open = settings.QUEUE_OPEN
    fallback_close = settings.QUEUE_CLOSE
    return {
        "weekday": day.weekday(),
        "day": DAY_NAMES[day.weekday()],
        "queue_opens_at": _valid(row.queue_opens_at if row else None, fallback_open),
        "washes_start_at": _valid(row.washes_start_at if row else None, fallback_open),
        "closes_at": _valid(row.closes_at if row else None, fallback_close),
        "edited": bool(row),
    }


def _local_today() -> date:
    try:
        from zoneinfo import ZoneInfo

        return datetime.now(ZoneInfo(settings.STORE_TIMEZONE)).date()
    except Exception:
        return datetime.now(timezone.utc).date()


def local_now() -> datetime:
    try:
        from zoneinfo import ZoneInfo

        return datetime.now(ZoneInfo(settings.STORE_TIMEZONE))
    except Exception:
        return datetime.now(timezone.utc)


def queue_is_open(db: Session) -> bool:
    hours = hours_for(db)
    now = local_now().time().replace(tzinfo=None, second=0, microsecond=0)
    start = time.fromisoformat(hours["queue_opens_at"])
    end = time.fromisoformat(hours["closes_at"])
    return start <= now <= end


def hours_payload(db: Session) -> list[dict]:
    rows = {
        int(row.weekday): row
        for row in db.query(StoreHours).filter(StoreHours.store_id == settings.STORE_ID).all()
    }
    out = []
    for weekday, name in enumerate(DAY_NAMES):
        row = rows.get(weekday)
        fallback_open = settings.QUEUE_OPEN
        fallback_close = settings.QUEUE_CLOSE
        out.append({
            "weekday": weekday,
            "day": name,
            "queue_opens_at": _valid(row.queue_opens_at if row else None, fallback_open),
            "washes_start_at": _valid(row.washes_start_at if row else None, fallback_open),
            "closes_at": _valid(row.closes_at if row else None, fallback_close),
        })
    return out
