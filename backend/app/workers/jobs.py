"""Background jobs: grace-period scheduler, approaching-turn nudges, nightly metrics.

Runs in-process via APScheduler thread when Redis/ARQ is unavailable (local/dev),
and the same functions are registered as ARQ tasks for production.
"""
from __future__ import annotations
from datetime import datetime, time, timezone, timedelta
import asyncio

def close_day_and_mark_missed():
    """After closing time, move uncollected queued/grace units out of the queue as missed."""
    from app.core.config import settings as _s
    from app.core.database import SessionLocal
    from app.core.deps import audit
    from app.core.hours import hours_for
    from app.models import Order, WashUnit

    db = SessionLocal()
    try:
        try:
            from zoneinfo import ZoneInfo
            tz = ZoneInfo(_s.STORE_TIMEZONE)
        except Exception:
            tz = timezone.utc
        now_local = datetime.now(tz)
        hours = hours_for(db, now_local.date())
        close_local = datetime.combine(
            now_local.date(), time.fromisoformat(hours["closes_at"]), tzinfo=tz
        )
        start_today = datetime.combine(now_local.date(), time.min, tzinfo=tz)
        cutoff_local = close_local if now_local >= close_local else start_today
        cutoff_utc_naive = cutoff_local.astimezone(timezone.utc).replace(tzinfo=None)
        now_utc_naive = datetime.now(timezone.utc).replace(tzinfo=None)
        rows = (
            db.query(WashUnit)
            .filter(
                WashUnit.status.in_(("queued", "grace")),
                WashUnit.created_at <= cutoff_utc_naive,
            )
            .all()
        )
        marked = 0
        for u in rows:
            o = db.get(Order, u.order_id)
            if not o or o.payment_status != "paid":
                continue
            before = {"status": u.status, "washer_id": u.washer_id, "dryer_id": u.dryer_id}
            u.status = "missed"
            u.missed_at = now_utc_naive
            u.grace_started_at = None
            u.grace_expires_at = None
            u.washer_id = None
            u.dryer_id = None
            audit(db, "system", "wash.missed", "wash_unit", u.id, before, {"status": "missed"})
            marked += 1
        db.commit()
        if marked:
            from app.queue.service import recompute
            recompute(db)
        return {"marked": marked}
    finally:
        db.close()


def check_grace_periods():
    """Move units past est start (customer not checked in) into grace; alert on expiry."""
    try:
        close_day_and_mark_missed()
    except Exception:
        pass
    from app.core.database import SessionLocal
    from app.models import WashUnit, Order, Notification
    db = SessionLocal()
    try:
        now = datetime.now(timezone.utc)
        changed = 0
        for u in db.query(WashUnit).filter(WashUnit.status == "queued").all():
            est = u.est_wash_start
            if not est:
                continue
            est_aware = est if est.tzinfo else est.replace(tzinfo=timezone.utc)
            if now >= est_aware and not u.grace_started_at:
                o = db.query(Order).get(u.order_id)
                checked = bool(o and o.status in ("checked_in", "in_progress"))
                if not checked:
                    u.status = "grace"
                    u.grace_started_at = now
                    u.grace_expires_at = now + timedelta(minutes=10)
                    try:
                        db.add(Notification(customer_id=o.customer_id if o else "", template="grace_running",
                                            channel="in_app", status="queued",
                                            payload={"unit": u.unit_no, "expires": u.grace_expires_at.isoformat()},
                                            dedupe_key=f"grace:{u.id}:{now.date().isoformat()}"))
                    except Exception:
                        pass
                    changed += 1
        # grace expiry -> staff alert via realtime publish
        expired = [u for u in db.query(WashUnit).filter(WashUnit.status == "grace").all()
                   if u.grace_expires_at and (u.grace_expires_at if u.grace_expires_at.tzinfo else u.grace_expires_at.replace(tzinfo=timezone.utc)) <= now]
        db.commit()
        if expired:
            try:
                from app.core.config import settings as _s
                loop = asyncio.new_event_loop()
                from app.core import realtime as rt
                for u in expired:
                    loop.run_until_complete(rt.publish(f"store:{_s.STORE_ID}:staff",
                        {"alert": "GRACE_EXPIRED", "unit": u.unit_no,
                                                   "text": f"10-MINUTE GRACE PERIOD EXPIRED for {u.unit_no}. Staff should Skip or Check-in"}))
                loop.close()
            except Exception:
                pass
        return {"grace_started": changed, "expired": len(expired)}
    finally:
        db.close()

async def arq_startup(ctx):
    pass

async def arq_shutdown(ctx):
    pass

async def arq_check_grace(ctx):
    return check_grace_periods()

class WorkerSettings:
    functions = [arq_check_grace]
    cron_jobs = []
