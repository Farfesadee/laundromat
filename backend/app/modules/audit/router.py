"""Admin: users, settings, audit, notifications, /me."""
from __future__ import annotations
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import require_role, get_current_principal, audit
from app.core.capabilities import CAPABILITY_CATALOG, effective_capabilities
from app.core import security as sec
from app.models import User, Setting, AuditLog, Notification, Customer, Order, OrderItem, Payment, Service, WashUnit

router = APIRouter(tags=["admin"])

@router.get("/me")
def me(p: dict = Depends(get_current_principal), db: Session = Depends(get_db)):
    if p.get("role") == "customer":
        c = db.query(Customer).get(p["sub"])
        orders = []
        if c:
            from app.models import Order
            orders = [{"id": o.id, "order_no": o.order_no, "status": o.status, "total": o.total}
                      for o in db.query(Order).filter(Order.customer_id == c.id).order_by(Order.created_at.desc()).limit(20).all()]
        return {"id": p["sub"], "role": "customer",
                "preferred_name": c.preferred_name if c else "",
                "first_name": c.first_name if c else "",
                "last_name": c.last_name if c else "",
                "phone": c.phone if c else "", "email": c.email if c else "", "orders": orders}
    u = db.query(User).get(p["sub"])
    capabilities = effective_capabilities(db, u)
    return {"id": p["sub"], "role": p.get("role"), "email": u.email if u else "", "name": u.name if u else "",
            "capabilities": capabilities, "capability_catalog": list(CAPABILITY_CATALOG)}

def _paid_at_for(db: Session, order: Order) -> datetime | None:
    pay = (
        db.query(Payment)
        .filter(Payment.order_id == order.id, Payment.kind == "payment", Payment.status == "confirmed")
        .order_by(Payment.paid_at.desc())
        .first()
    )
    return (pay.paid_at or pay.created_at) if pay else None


@router.get("/me/orders")
def my_orders(p: dict = Depends(get_current_principal), db: Session = Depends(get_db)):
    try:
        from app.workers.jobs import close_day_and_mark_missed
        close_day_and_mark_missed()
    except Exception:
        pass
    from app.core.hours import queue_is_open
    booking_open = queue_is_open(db)
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    rows = db.query(Order).filter(Order.customer_id == p["sub"]).order_by(Order.created_at.desc()).limit(20).all()
    out = []
    for o in rows:
        units = db.query(WashUnit).filter(WashUnit.order_id == o.id).all()
        items = (
            db.query(OrderItem, Service)
            .outerjoin(Service, OrderItem.service_id == Service.id)
            .filter(OrderItem.order_id == o.id)
            .order_by(OrderItem.created_at)
            .all()
        )
        paid_at = _paid_at_for(db, o)
        if paid_at and paid_at.tzinfo:
            paid_at = paid_at.astimezone(timezone.utc).replace(tzinfo=None)
        valid_until = paid_at + timedelta(days=30) if paid_at else None
        out.append({
            "id": o.id,
            "order_no": o.order_no,
            "type": o.type,
            "channel": o.channel,
            "status": o.status,
            "payment_status": o.payment_status,
            "total": o.total,
            "fee_kobo": int(o.fee_kobo or 0),
            "created_at": o.created_at,
            "paid_at": paid_at,
            "units": [
                {
                    "id": u.id,
                    "unit_no": u.unit_no,
                    "status": u.status,
                    "est_start": u.est_wash_start,
                    "est_ready": u.est_ready_at,
                    "missed_at": u.missed_at,
                    "paid_at": paid_at,
                    "requeue_valid_until": valid_until,
                    "can_requeue": bool(
                        u.status == "missed" and booking_open and valid_until
                        and valid_until > now
                    ),
                }
                for u in units
            ],
            "items": [
                {
                    "name": service.name if service else "Item",
                    "qty": item.qty,
                    "line_total": item.line_total,
                }
                for item, service in items
            ],
        })
    return out


@router.post("/wash-units/{wid}/requeue")
def requeue_missed(wid: str, p: dict = Depends(get_current_principal), db: Session = Depends(get_db)):
    """Let a customer rejoin today's queue for a missed paid wash, once, within 30 days."""
    from app.core.hours import queue_is_open
    from app.queue.service import recompute

    u = db.query(WashUnit).get(wid)
    if not u:
        raise HTTPException(404, "We could not find that wash.")
    o = db.get(Order, u.order_id)
    if not o or o.customer_id != p["sub"]:
        raise HTTPException(403, "This wash belongs to another customer.")
    if u.status != "missed":
        raise HTTPException(409, "This wash does not need requeuing.")
    if not queue_is_open(db):
        raise HTTPException(409, "Booking is closed right now. Requeue when booking opens.")
    paid_at = _paid_at_for(db, o)
    now = datetime.now(timezone.utc)
    paid_aware = paid_at if paid_at and paid_at.tzinfo else (paid_at.replace(tzinfo=timezone.utc) if paid_at else None)
    if not paid_aware or now - paid_aware > timedelta(days=30):
        raise HTTPException(409, "The 30-day requeue window for this payment has expired.")

    mx = db.query(func.max(WashUnit.queue_seq)).scalar() or 0
    before = {"status": u.status, "seq": u.queue_seq}
    u.status = "queued"
    u.created_at = now
    u.missed_at = None
    u.grace_started_at = None
    u.grace_expires_at = None
    u.washer_id = None
    u.dryer_id = None
    u.queue_seq = int(mx) + 1
    u.est_wash_start = None
    u.est_ready_at = None
    if o.status in ("cancelled", "expired"):
        o.status = "booked"
    audit(db, p.get("sub"), "wash.requeue", "wash_unit", wid, before,
          {"status": "queued", "seq": u.queue_seq})
    db.commit()
    recompute(db)
    return {"ok": True, "unit_no": u.unit_no, "order_no": o.order_no}

@router.get("/users")
def list_users(db: Session = Depends(get_db), _p: dict = Depends(require_role("manager"))):
    return [{"id": u.id, "email": u.email, "name": u.name, "role": u.role, "active": u.is_active}
            for u in db.query(User).all()]

@router.post("/users", status_code=201)
def create_user(body: dict, db: Session = Depends(get_db), p: dict = Depends(require_role("owner"))):
    if db.query(User).filter(User.email == body.get("email")).first():
        raise HTTPException(400, "A team member with that email already exists.")
    if not body.get("password"):
        raise HTTPException(400, "Set an initial password for this team member.")
    u = User(email=body["email"], name=body.get("name", ""), role=body.get("role", "staff"),
             password_hash=sec.hash_password(body["password"]),
             pin_hash=sec.hash_pin(body["pin"]) if body.get("pin") else "")
    db.add(u)
    audit(db, p.get("sub"), "user.create", "user", body["email"], None, {"role": u.role})
    db.commit()
    return {"ok": True}

@router.get("/settings")
def get_settings(db: Session = Depends(get_db)):
    return {s.key: s.value for s in db.query(Setting).all()}

@router.put("/settings")
def put_settings(body: dict, db: Session = Depends(get_db), p: dict = Depends(require_role("owner"))):
    for k, v in body.items():
        s = db.query(Setting).filter(Setting.key == k).first()
        if not s:
            s = Setting(key=k, value=v); db.add(s)
        else:
            s.value = v
    audit(db, p.get("sub"), "settings.update", "settings", "all", None, body)
    db.commit()
    return {"ok": True}

@router.get("/audit")
def list_audit(actor: str = "", action: str = "", db: Session = Depends(get_db), _p: dict = Depends(require_role("manager"))):
    q = db.query(AuditLog).order_by(AuditLog.occurred_at.desc()).limit(200)
    rows = q.all()
    if actor: rows = [r for r in rows if r.actor_user_id == actor]
    if action: rows = [r for r in rows if r.action == action]
    return [{"actor": r.actor_user_id, "action": r.action, "entity": f"{r.entity_type}:{r.entity_id}",
             "reason": r.reason, "at": r.occurred_at} for r in rows]

@router.get("/notifications")
def list_notifications(db: Session = Depends(get_db), p: dict = Depends(get_current_principal)):
    rows = db.query(Notification).filter(Notification.customer_id == p["sub"]).order_by(Notification.created_at.desc()).limit(50).all()
    return [{"template": n.template, "status": n.status, "payload": n.payload, "at": n.created_at} for n in rows]
