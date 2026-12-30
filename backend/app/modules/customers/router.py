"""Customers + services catalogue + store status."""
from __future__ import annotations
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core import security as sec
from app.core.capabilities import CAP_CHECKIN_MANAGE, CAP_QUEUE_MANAGE
from app.core.constants import STORE_SERVICE_KINDS
from app.core.database import get_db
from app.core.deps import require_role, require_capability, audit, get_store_id
from app.models import Customer, Promo, Service, OperatingDay, Order, Payment

customers = APIRouter(prefix="/customers", tags=["customers"])
catalogue = APIRouter(tags=["catalogue"])
store = APIRouter(prefix="/store", tags=["store"])

@customers.get("")
def list_customers(q: str = "", db: Session = Depends(get_db), _p: dict = Depends(require_role("staff"))):
    query = db.query(Customer)
    if q:
        like = f"%{q}%"
        query = query.filter((Customer.phone.like(like)) | (Customer.preferred_name.like(like)) | (Customer.first_name.like(like)))
    rows = query.order_by(Customer.created_at.desc()).limit(50).all()
    return [{"id": c.id, "preferred_name": c.preferred_name, "first_name": c.first_name,
             "phone": c.phone, "segment": c.segment, "customer_code": c.customer_code} for c in rows]

@customers.post("", status_code=201)
def create_customer(body: dict, db: Session = Depends(get_db), p: dict = Depends(require_capability(CAP_CHECKIN_MANAGE))):
    phone = sec.normalize_phone(body.get("phone", ""))
    if db.query(Customer).filter(Customer.phone == phone).first():
        raise HTTPException(409, "That phone number is already registered. Try signing in instead.")
    c = Customer(store_id=get_store_id(), first_name=body.get("first_name", "").strip()[:60],
                 last_name=body.get("last_name", "").strip()[:60],
                 preferred_name=(body.get("preferred_name") or body.get("first_name") or phone).strip()[:60],
                 phone=phone, email=(body.get("email") or "").strip().lower(), registered_via="in_store",
                 registered_by_user_id=p.get("sub", ""))
    db.add(c); db.commit(); db.refresh(c)
    audit(db, p.get("sub"), "customer.create", "customer", c.id, None, {"phone": c.phone}, store_id=c.store_id)
    db.commit()
    return {"id": c.id, "preferred_name": c.preferred_name}

@customers.get("/{cid}")
def get_customer(cid: str, db: Session = Depends(get_db), _p: dict = Depends(require_role("staff"))):
    c = db.query(Customer).get(cid)
    if not c:
        raise HTTPException(404, "We could not find that customer. They may have been removed.")
    orders = db.query(Order).filter(Order.customer_id == cid).all()
    paid = sum((p.amount for o in orders for p in db.query(Payment).filter(Payment.order_id == o.id, Payment.kind == "payment").all()), 0)
    return {"id": c.id, "preferred_name": c.preferred_name, "first_name": c.first_name,
            "last_name": c.last_name, "phone": c.phone, "email": c.email, "segment": c.segment,
            "visits": len(orders), "spend_kobo": paid,
            "orders": [{"id": o.id, "order_no": o.order_no, "status": o.status, "total": o.total} for o in orders[-20:]]}

@catalogue.get("/services")
def list_services(db: Session = Depends(get_db)):
    return [{"id": s.id, "kind": s.kind, "name": s.name, "unit_price": s.unit_price, "is_active": s.is_active}
            for s in db.query(Service).filter(Service.is_active == True).all()]  # noqa: E712

@catalogue.put("/services/{sid}")
def update_service(sid: str, body: dict, db: Session = Depends(get_db), p: dict = Depends(require_role("owner"))):
    s = db.query(Service).get(sid)
    if not s:
        raise HTTPException(404, "We could not find that service. It may have been removed.")
    before = {"unit_price": s.unit_price, "name": s.name}
    if "unit_price" in body: s.unit_price = int(body["unit_price"])
    if "name" in body: s.name = body["name"]
    if "is_active" in body: s.is_active = bool(body["is_active"])
    audit(db, p.get("sub"), "service.update", "service", sid, before, body)
    db.commit()
    return {"ok": True}

@store.get("/catalogue")
def store_catalogue(db: Session = Depends(get_db)):
    """Active products only. Wash services belong to the booking flow."""
    rows = (
        db.query(Service)
        .filter(Service.is_active == True, Service.kind.in_(STORE_SERVICE_KINDS))  # noqa: E712
        .order_by(Service.kind, Service.name)
        .all()
    )
    return [
        {"id": s.id, "kind": s.kind, "name": s.name, "unit_price": s.unit_price}
        for s in rows
    ]


@store.get("/packages")
def store_packages(db: Session = Depends(get_db)):
    rows = (
        db.query(Service)
        .filter(Service.kind.in_(("self_service_wash", "dropoff_wash")),
                Service.name.in_(("1 wash", "2 washes", "3 washes")),
                Service.is_active == True)  # noqa: E712
        .order_by(Service.kind, Service.washes)
        .all()
    )
    return {
        "packages": [
            {"id": r.id, "kind": r.kind, "name": r.name or "", "washes": int(r.washes or 1),
             "unit_price": int(r.unit_price or 0)}
            for r in rows
        ]
    }


@store.get("/hours")
def store_hours(db: Session = Depends(get_db)):
    from app.core.hours import hours_payload

    return {"days": hours_payload(db)}


@store.get("/promos")
def store_promos(db: Session = Depends(get_db)):
    """Running promos for the basket. Amounts are worked out by the order API."""
    now = datetime.now(timezone.utc)
    out = []
    for row in db.query(Promo).filter(Promo.active.is_(True)).all():
        start, end = row.starts_at, row.ends_at
        if start and start.tzinfo is None:
            start = start.replace(tzinfo=timezone.utc)
        if end and end.tzinfo is None:
            end = end.replace(tzinfo=timezone.utc)
        if start and now < start:
            continue
        if end and now > end:
            continue
        out.append({"id": row.id, "name": row.name or "", "percent": int(row.percent or 0),
                    "applies_to": row.applies_to or ""})
    return out


@store.get("/status")
def store_status(db: Session = Depends(get_db)):
    from app.queue.service import estimate_for_new_booking
    from app.core.hours import hours_for, queue_is_open
    from datetime import datetime, timezone
    day = db.query(OperatingDay).order_by(OperatingDay.date.desc()).first()
    est = estimate_for_new_booking(db, 1, datetime.now(timezone.utc))
    hours = hours_for(db)
    from app.core.config import settings as _s
    return {"accepting": bool(day.accepting_bookings if day else True) and queue_is_open(db),
            "dropoff_open": bool(day.dropoff_open if day else True) and queue_is_open(db),
            "dropoff_capacity": (day.dropoff_capacity if day else 10),
            "wait_minutes": est.get("wait_minutes"),
            "queue_open": hours["queue_opens_at"],
            "queue_close": hours["closes_at"],
            "washes_start": hours["washes_start_at"],
            "day": hours["day"],
            "payments_online": bool(_s.paystack_configured or _s.monnify_checkout_configured),
            "online_providers": [
                name for name, ok in (
                    ("paystack", _s.paystack_configured),
                    ("monnify", _s.monnify_checkout_configured),
                ) if ok
            ]}

@store.patch("/status")
def store_patch(body: dict, db: Session = Depends(get_db), p: dict = Depends(require_capability(CAP_QUEUE_MANAGE))):
    day = db.query(OperatingDay).order_by(OperatingDay.date.desc()).first()
    if not day:
        raise HTTPException(404, "There is no open day to update. Please refresh and try again.")
    for k in ("accepting_bookings", "dropoff_open", "dropoff_capacity"):
        if k in body:
            setattr(day, k, body[k])
    audit(db, p.get("sub"), "store.status", "operating_day", day.id, None, body)
    db.commit()
    return {"ok": True}
