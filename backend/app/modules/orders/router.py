"""Orders + queue views + wash-unit lifecycle + machines + drop-off."""
from __future__ import annotations
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy import func

from app.core.capabilities import (
    CAP_CHECKIN_MANAGE,
    CAP_ORDERS_COMPLETE,
    CAP_ORDERS_CREATE,
    CAP_PAYMENTS_COLLECT,
    CAP_POS_SELL,
    CAP_QUEUE_MANAGE,
    CAP_WASH_MOVE,
    CAP_WASH_REMOVE,
    FULL_ACCESS_ROLES,
    has_capability,
)
from app.core.constants import MAX_STORE_ITEM_QTY, WASH_SERVICE_KINDS
from app.core.database import get_db
from app.core.deps import require_role, require_capability, get_current_principal, audit
from app.core import security as sec
from app.core import reporting as rep
from app.models import (
    Customer,
    DiscountUse,
    LoyaltyMilestone,
    Order,
    OrderItem,
    Payment,
    Promo,
    PromoUse,
    Service,
    Setting,
    StockItem,
    StockMovement,
    User,
    WashUnit,
    Machine,
    MachineEvent,
    ReworkEvent,
    OperatingDay,
)
from app.queue.service import recompute, estimate_for_new_booking

orders = APIRouter(prefix="/orders", tags=["orders"])
queue = APIRouter(prefix="/queue", tags=["queue"])
washes = APIRouter(prefix="/wash-units", tags=["wash-units"])
machines = APIRouter(prefix="/machines", tags=["machines"])
dropoff = APIRouter(prefix="/dropoff", tags=["dropoff"])

def _today(db: Session) -> OperatingDay:
    from app.core.config import settings as _s
    try:
        from zoneinfo import ZoneInfo
        today = datetime.now(ZoneInfo(_s.STORE_TIMEZONE)).date().isoformat()
    except Exception:
        today = datetime.now(timezone.utc).date().isoformat()
    from app.core.hours import hours_for

    d = db.query(OperatingDay).filter(OperatingDay.store_id == _s.STORE_ID, OperatingDay.date == today).first()
    if not d:
        hours = hours_for(db)
        d = OperatingDay(store_id=_s.STORE_ID, date=today,
                         queue_opens_at=hours["queue_opens_at"],
                         queue_closes_at=hours["closes_at"], accepting_bookings=True,
                         dropoff_open=True, dropoff_capacity=10, status="open")
        db.add(d); db.commit(); db.refresh(d)
    return d

def _next_order_no(db: Session) -> int:
    from app.core.config import settings as _s
    mx = db.query(func.max(Order.order_no)).scalar()
    base = _s.ORDER_NO_START - 1
    return int(mx) + 1 if mx else int(base) + 1

def _get_wash_service(db: Session) -> Service:
    from app.core.config import settings as _s
    s = db.query(Service).filter(Service.kind == "self_service_wash", Service.is_active == True).first()  # noqa: E712
    if not s:
        s = Service(store_id=_s.STORE_ID, kind="self_service_wash", name="Self-service Wash (10kg)",
                    unit_price=_s.WASH_PRICE_KOBO, is_active=True)
        db.add(s); db.commit(); db.refresh(s)
    return s

def _create_units(db: Session, order: Order, n: int, start_seq: int):
    units = []
    for i in range(n):
        u = WashUnit(order_id=order.id, unit_no=f"{order.order_no}-{i+1}",
                     queue_seq=start_seq + i, status="queued")
        db.add(u); units.append(u)
    return units

def _max_seq(db: Session) -> int:
    mx = db.query(func.max(WashUnit.queue_seq)).scalar() or 0
    return int(mx)

def _cycle_minutes(db: Session, key: str, fallback: int) -> int:
    row = db.query(Setting).filter(Setting.key == key).first()
    if not row:
        return fallback
    value = row.value
    if isinstance(value, dict):
        value = value.get("v", fallback)
    try:
        return max(1, int(value))
    except (TypeError, ValueError):
        return fallback

def _setting_value(db: Session, key: str, default):
    row = db.query(Setting).filter(Setting.key == key).first()
    if not row:
        return default
    value = row.value
    if isinstance(value, dict) and "v" in value:
        return value["v"]
    return default if value is None else value


def _total_washes(db: Session, customer_id: str | None) -> int:
    if not customer_id:
        return 0
    return int(
        db.query(func.count(WashUnit.id))
        .join(Order, WashUnit.order_id == Order.id)
        .filter(Order.customer_id == customer_id, WashUnit.status != "cancelled")
        .scalar()
        or 0
    )


def _loyalty_free_washes(db: Session, total_washes: int) -> int:
    """Free washes earned in total across all of a customer's washes."""
    earned = 0
    for m in db.query(LoyaltyMilestone).all():
        threshold = int(m.wash_number or 0)
        if threshold <= 0 or total_washes < threshold:
            continue
        earned += int(m.free_washes or 0)
        repeat = int(m.repeat_every or 0)
        if repeat > 0 and total_washes > threshold:
            earned += ((total_washes - threshold) // repeat) * int(m.repeat_free or 0)
    return earned


def _best_promo(db: Session, categories: set[str]):
    now = datetime.now(timezone.utc)
    best = None
    for promo in db.query(Promo).filter(Promo.active.is_(True)).all():
        start = promo.starts_at
        end = promo.ends_at
        if start and start.tzinfo is None:
            start = start.replace(tzinfo=timezone.utc)
        if end and end.tzinfo is None:
            end = end.replace(tzinfo=timezone.utc)
        if start and now < start:
            continue
        if end and now > end:
            continue
        if (promo.applies_to or "") not in categories:
            continue
        if best is None or int(promo.percent or 0) > int(best.percent or 0):
            best = promo
    return best


def _deduct_stock(db: Session, washes: int, principal: dict) -> None:
    """Consume one unit per wash of every supply counted per wash."""
    if washes <= 0:
        return
    for item in db.query(StockItem).filter(StockItem.counted_by == "wash").all():
        available = int(item.quantity or 0)
        if available <= 0:
            continue
        used = min(available, washes)
        item.quantity = available - used
        movement = StockMovement(
            store_id=item.store_id,
            item_id=item.id,
            change=-used,
            reason="sale",
            host_id=principal.get("sub", ""),
        )
        db.add(movement)


def _release_machine(db: Session, machine_id: str | None, wash_unit_id: str) -> None:
    if not machine_id:
        return
    machine = db.query(Machine).get(machine_id)
    if not machine:
        return
    if machine.current_wash_unit_id and machine.current_wash_unit_id != wash_unit_id:
        return
    machine.current_wash_unit_id = None
    machine.busy_until = None
    if machine.status == "running":
        machine.status = "available"

def _pick_machine(db: Session, machine_id: str | None, kind: str) -> Machine | None:
    if not machine_id:
        return None
    machine = db.query(Machine).get(machine_id)
    if not machine:
        raise HTTPException(404, "We could not find that machine. It may have been removed.")
    if machine.kind != kind:
        raise HTTPException(400, f"Choose a {kind} for that stage.")
    if machine.status in ("maintenance", "error"):
        raise HTTPException(409, "That machine is not available. Choose another one.")
    return machine

def _order_is_settled(db: Session, order: Order) -> bool:
    active = (
        db.query(WashUnit)
        .filter(WashUnit.order_id == order.id, WashUnit.status.notin_(("collected", "cancelled")))
        .count()
    )
    return active == 0

def _refresh_order_stage(db: Session, order: Order) -> None:
    units = db.query(WashUnit).filter(WashUnit.order_id == order.id).all()
    live = [u for u in units if u.status not in ("cancelled",)]
    if any(u.status in ("washing", "wash_done", "drying") for u in live):
        if order.status not in ("cancelled", "collected"):
            order.status = "in_progress"
    elif live and all(u.status in ("ready", "collected") for u in live):
        if order.status not in ("cancelled", "collected"):
            order.status = "ready" if any(u.status == "ready" for u in live) else "collected"
    elif units and all(u.status in ("cancelled", "collected") for u in units):
        order.status = "cancelled" if all(u.status == "cancelled" for u in units) else "collected"

# ---------- queue views ----------
@queue.get("/estimate")
def queue_estimate(washes: int = 1, db: Session = Depends(get_db)):
    return estimate_for_new_booking(db, max(1, washes), datetime.now(timezone.utc))

@queue.get("")
def queue_staff(db: Session = Depends(get_db), _p: dict = Depends(require_capability(CAP_QUEUE_MANAGE))):
    units = (db.query(WashUnit).filter(WashUnit.status.in_(("queued", "grace", "washing", "wash_done", "drying")))
             .order_by(WashUnit.queue_seq).limit(200).all())
    out = []
    for u in units:
        o = db.query(Order).get(u.order_id)
        c = db.query(Customer).get(o.customer_id) if o else None
        out.append({"id": u.id, "unit_no": u.unit_no, "customer": (c.preferred_name if c else "?"),
                    "washes": 1, "est_start": u.est_wash_start, "status": u.status,
                    "order_id": u.order_id, "skip_count": u.skip_count})
    return out

@queue.get("/public")
def queue_public(db: Session = Depends(get_db)):
    """TV-safe payload: time, preferred_name, machine label, status only."""
    units = (db.query(WashUnit).filter(WashUnit.status.in_(("washing", "drying", "queued", "wash_done")))
             .order_by(WashUnit.queue_seq).limit(12).all())
    now_serving, coming = [], []
    for u in units:
        o = db.query(Order).get(u.order_id)
        c = db.query(Customer).get(o.customer_id) if o else None
        m = db.query(Machine).get(u.washer_id) if u.washer_id else None
        prefix = "D" if (o and str(o.type or "").startswith("dropoff")) else "A"
        row = {"time": (u.est_wash_start.isoformat() if u.est_wash_start else None),
               "name": (c.preferred_name if c else "?"), "machine": (m.label if m else "-"),
               "status": u.status, "ticket": f"{prefix}{o.order_no if o else '-'}"}
        (now_serving if u.status in ("washing", "drying") else coming).append(row)
    return {"now_serving": now_serving[:6], "coming_up": coming[:6]}

# ---------- orders ----------
def _collect_line_items(db: Session, body: dict) -> list[tuple[Service, int]]:
    """Validate the products/drinks a staff member picked at the counter.

    Quantities are merged by service so the same latte cannot appear twice.
    Prices always come from the catalogue, never from the request body.
    """
    merged: dict[str, int] = {}
    for raw in list(body.get("items") or []) + list(body.get("addons") or []):
        if not isinstance(raw, dict):
            continue
        try:
            qty = int(raw.get("qty", 1) or 0)
        except (TypeError, ValueError):
            raise HTTPException(400, "Enter a valid quantity for each item.")
        if qty <= 0:
            continue
        sid = raw.get("service_id")
        service = db.query(Service).get(sid) if sid else None
        if not service or not service.is_active:
            raise HTTPException(400, "One of the selected items is no longer available. Please refresh the counter.")
        if service.kind in WASH_SERVICE_KINDS:
            raise HTTPException(400, "Add washes with the wash quantity, not as a product.")
        merged[service.id] = merged.get(service.id, 0) + qty
        if merged[service.id] > MAX_STORE_ITEM_QTY:
            raise HTTPException(
                400,
                f"Choose {MAX_STORE_ITEM_QTY} or fewer of {service.name}.",
            )
    return [
        (db.query(Service).get(sid), qty)
        for sid, qty in merged.items()
    ]


def _require_counter_capability(db: Session, principal: dict, capability: str) -> None:
    role = principal.get("role", "customer")
    if role in FULL_ACCESS_ROLES:
        return
    if role == "staff" and has_capability(db, principal.get("sub", ""), capability):
        return
    raise HTTPException(
        403,
        detail="You do not have access to that yet. Ask the store owner to grant it to your staff account.",
    )


@orders.post("")
def create_order(body: dict, db: Session = Depends(get_db), p: dict = Depends(get_current_principal)):
    from app.core.config import settings as _s
    role = p.get("role", "customer")
    idempotency_key = (body.get("idempotency_key") or "").strip()[:120]
    if idempotency_key:
        existing = (
            db.query(Order)
            .filter(
                Order.store_id == _s.STORE_ID,
                Order.created_by_user_id == p.get("sub", ""),
                Order.idempotency_key == idempotency_key,
            )
            .order_by(Order.created_at.desc())
            .first()
        )
        if existing:
            units = db.query(WashUnit).filter(WashUnit.order_id == existing.id).count()
            return {
                "id": existing.id,
                "order_no": existing.order_no,
                "status": existing.status,
                "total": existing.total,
                "payment_required": existing.status == "pending_payment",
                "queue_units": units,
                "reused": True,
            }
    wash_lines: list[tuple[Service, int]] = []
    raw_packages = body.get("wash_packages")
    if isinstance(raw_packages, list) and raw_packages:
        merged: dict[str, int] = {}
        for raw in raw_packages:
            if not isinstance(raw, dict):
                raise HTTPException(400, "Choose a valid wash package.")
            try:
                qty = int(raw.get("qty", 1) or 0)
            except (TypeError, ValueError):
                raise HTTPException(400, "Choose a valid quantity for each package.")
            if qty < 1 or qty > 20:
                raise HTTPException(400, "Choose between 1 and 20 of each package.")
            sid = str(raw.get("service_id") or "")
            service = db.get(Service, sid) if sid else None
            if not service or not service.is_active or service.kind not in WASH_SERVICE_KINDS:
                raise HTTPException(400, "One of those wash packages is not available. Please refresh and try again.")
            merged[service.id] = merged.get(service.id, 0) + qty
        for sid, qty in merged.items():
            if qty > 20:
                raise HTTPException(400, "Choose between 1 and 20 of each package.")
            wash_lines.append((db.get(Service, sid), qty))
        washes_n = sum(int(s.washes or 1) * qty for s, qty in wash_lines)
        if washes_n > 60:
            raise HTTPException(400, "This order has too many washes. Please split it into two orders.")
    else:
        try:
            washes_n = int(body.get("washes", 1))
        except (TypeError, ValueError):
            raise HTTPException(400, "Choose between 1 and 20 washes.")
        if washes_n < 0 or washes_n > 20:
            raise HTTPException(400, "Choose between 0 and 20 washes.")
        if washes_n > 0:
            wash_lines = [(_get_wash_service(db), washes_n)]
    line_items = _collect_line_items(db, body)
    if role == "staff":
        if washes_n > 0:
            _require_counter_capability(db, p, CAP_ORDERS_CREATE)
        if line_items:
            _require_counter_capability(db, p, CAP_POS_SELL)
    if body.get("type"):
        otype = str(body["type"]).strip()
    elif washes_n > 0:
        otype = "dropoff" if any(s.kind == "dropoff_wash" for s, _ in wash_lines) else "self_service"
    else:
        otype = "retail"
    if raw_packages:
        expected_kind = "dropoff_wash" if otype == "dropoff" else "self_service_wash"
        if any(s.kind != expected_kind for s, _ in wash_lines):
            raise HTTPException(400, "Those packages do not match this service. Please start again.")
    if otype == "retail" and washes_n > 0:
        raise HTTPException(400, "Retail orders cannot include washes.")
    if otype == "retail" and not line_items:
        raise HTTPException(400, "Add at least one item to this store order.")
    channel = body.get("channel", "in_store")
    raw_phone = (body.get("phone") or "").strip()
    phone = sec.normalize_phone(raw_phone) if raw_phone else None
    email = (body.get("email") or "").strip().lower()
    if email and ("@" not in email or "." not in email.split("@")[-1]):
        raise HTTPException(400, "Enter a valid email address")
    customer_id = body.get("customer_id")
    if role == "customer":
        if customer_id and customer_id != p.get("sub"):
            raise HTTPException(403, "You can only create orders for your own account.")
        customer_id = p.get("sub")
    c = db.get(Customer, customer_id) if customer_id else None
    if customer_id and not c:
        raise HTTPException(404, "We could not find that customer. Please search again.")
    if not c and phone:
        c = db.query(Customer).filter(Customer.phone == phone).first()
    if not c:
        c = Customer(store_id=_s.STORE_ID, phone=phone, email=email,
                     preferred_name=(body.get("preferred_name") or "Walk-in").strip()[:60],
                     first_name=(body.get("preferred_name") or "").strip()[:60], registered_via=channel,
                     registered_by_user_id=p.get("sub", "") if role != "customer" else "")
        db.add(c); db.flush()
    elif email and not c.email:
        c.email = email
    day = _today(db)
    if otype in ("self_service", "dropoff"):
        from app.core.hours import hours_for, queue_is_open

        if not day.accepting_bookings or not queue_is_open(db):
            hours = hours_for(db)
            raise HTTPException(
                409,
                f"Today's queue is closed. It reopens at {hours['queue_opens_at']}.",
            )
    svc = _get_wash_service(db) if washes_n > 0 else None
    no = _next_order_no(db)
    wash_subtotal = sum(int(s.unit_price) * qty for s, qty in wash_lines)
    cafe_subtotal = sum(int(s.unit_price) * qty for s, qty in line_items if s.kind in ("coffee", "drink"))
    shop_subtotal = sum(int(s.unit_price) * qty for s, qty in line_items if s.kind not in ("coffee", "drink"))
    subtotal = wash_subtotal + cafe_subtotal + shop_subtotal

    # Loyalty comes off first, at the package price for the wash type.
    loyalty_washes = 0
    loyalty_kobo = 0
    if washes_n > 0 and c:
        dropoff_svc = db.query(Service).filter(Service.kind == "dropoff_wash", Service.is_active == True).first()  # noqa: E712
        package_price = int(dropoff_svc.unit_price) if (otype == "dropoff" and dropoff_svc) else int(svc.unit_price)
        earned = _loyalty_free_washes(db, _total_washes(db, c.id) + washes_n)
        used = int(
            db.query(func.coalesce(func.sum(Order.loyalty_washes), 0))
            .filter(Order.customer_id == c.id)
            .scalar() or 0
        )
        loyalty_washes = min(max(0, earned - used), washes_n)
        loyalty_kobo = loyalty_washes * package_price

    # One promo only. The matching promo with the biggest percentage wins.
    promo = None
    promo_kobo = 0
    if wash_subtotal > 0:
        promo = _best_promo(db, {otype})
    if promo is None:
        promo = _best_promo(db, {"cafe"} if cafe_subtotal else set())
    if promo is None:
        promo = _best_promo(db, {"shop"} if shop_subtotal else set())
    if promo is not None:
        if promo.applies_to == otype:
            base = max(0, wash_subtotal - loyalty_kobo)
        elif promo.applies_to == "cafe":
            base = cafe_subtotal
        else:
            base = shop_subtotal
        promo_kobo = (base * int(promo.percent or 0) + 50) // 100

    # A staff discount needs the owner's PIN. The owner sets the percentage.
    discount = 0
    pin_discount_used = False
    if role != "customer" and (body.get("apply_discount") is True or "discount" in body):
        owner_pin = str(_setting_value(db, "owner_discount_pin", "") or "")
        supplied_pin = str(body.get("discount_pin") or "")
        if not owner_pin:
            raise HTTPException(400, "The owner has not set a discount PIN yet.")
        if supplied_pin != owner_pin:
            raise HTTPException(403, "That discount PIN is not correct.")
        percent = int(_setting_value(db, "owner_discount_percent", 10) or 10)
        base = max(0, subtotal - loyalty_kobo - promo_kobo)
        discount = (base * percent + 50) // 100
        pin_discount_used = True

    status = "booked" if channel != "online" else "pending_payment"
    if role != "customer" and body.get("paid") is True:
        status = "booked"
    payable_base = max(0, subtotal - loyalty_kobo - promo_kobo - discount)
    fee = rep.transaction_fee_kobo(payable_base)
    o = Order(order_no=no, customer_id=c.id, operating_day_id=day.id, type=otype, channel=channel,
              status=status, subtotal=subtotal, discount=discount,
              loyalty_washes=loyalty_washes, loyalty_kobo=loyalty_kobo,
              promo_kobo=promo_kobo, promo_id=promo.id if promo else None,
              fee_kobo=fee, total=payable_base + fee,
              payment_status="unpaid",
              created_by_user_id=p.get("sub", ""), idempotency_key=idempotency_key)
    db.add(o); db.flush()
    if promo is not None and promo_kobo > 0:
        db.add(PromoUse(store_id=_s.STORE_ID, promo_id=promo.id, order_id=o.id,
                        host_id=p.get("sub", "") if role != "customer" else "",
                        amount_kobo=promo_kobo))
    if pin_discount_used and discount > 0:
        db.add(DiscountUse(store_id=_s.STORE_ID, reference=f"order {no}",
                           host_id=p.get("sub", ""),
                           percent=int(_setting_value(db, "owner_discount_percent", 10) or 10),
                           amount_kobo=discount))
    if washes_n > 0:
        _deduct_stock(db, washes_n, p)
    for service, qty in wash_lines:
        db.add(OrderItem(order_id=o.id, service_id=service.id, qty=qty,
                         unit_price=service.unit_price, line_total=service.unit_price * qty))
    for service, qty in line_items:
        db.add(OrderItem(order_id=o.id, service_id=service.id, qty=qty,
                         unit_price=service.unit_price, line_total=service.unit_price * qty))
    # Online card orders only open the queue after Paystack confirms payment.
    # Pay-in-store orders (in_store channel) join the queue immediately.
    if washes_n > 0 and status == "booked":
        _create_units(db, o, washes_n, _max_seq(db) + 1)
    db.commit()
    if status == "booked":
        recompute(db)
    return {"id": o.id, "order_no": no, "status": o.status, "total": o.total,
            "subtotal": o.subtotal, "fee_kobo": fee,
            "loyalty_washes": loyalty_washes,
            "loyalty_kobo": loyalty_kobo, "promo_kobo": promo_kobo,
            "promo_name": promo.name if promo else "", "discount": discount,
            "payment_required": status == "pending_payment", "queue_units": washes_n}

@orders.get("/{oid}")
def get_order(oid: str, db: Session = Depends(get_db), _p: dict = Depends(get_current_principal)):
    o = db.query(Order).get(oid)
    if not o:
        raise HTTPException(404, "We could not find that order. It may have been removed.")
    if _p.get("role") == "customer" and o.customer_id != _p.get("sub"):
        raise HTTPException(403, "This order belongs to another customer.")
    units = db.query(WashUnit).filter(WashUnit.order_id == oid).all()
    items = (
        db.query(OrderItem, Service)
        .outerjoin(Service, OrderItem.service_id == Service.id)
        .filter(OrderItem.order_id == oid)
        .all()
    )
    pays = db.query(Payment).filter(Payment.order_id == oid).all()
    return {"id": o.id, "order_no": o.order_no, "status": o.status, "total": o.total,
            "subtotal": o.subtotal, "fee_kobo": int(o.fee_kobo or 0),
            "loyalty_washes": int(o.loyalty_washes or 0),
            "loyalty_kobo": int(o.loyalty_kobo or 0), "promo_kobo": int(o.promo_kobo or 0),
            "promo_id": o.promo_id or "", "discount": int(o.discount or 0),
            "payment_status": o.payment_status,
            "units": [{"id": u.id, "unit_no": u.unit_no, "status": u.status, "est_start": u.est_wash_start, "est_ready": u.est_ready_at} for u in units],
            "items": [{"name": s.name if s else "Item", "qty": i.qty, "unit_price": i.unit_price, "line_total": i.line_total} for i, s in items],
            "paid": sum(p.amount for p in pays if p.kind == "payment") - sum(p.amount for p in pays if p.kind == "refund")}

@orders.post("/{oid}/check-in")
def check_in(oid: str, db: Session = Depends(get_db), p: dict = Depends(require_capability(CAP_CHECKIN_MANAGE))):
    o = db.query(Order).get(oid)
    if not o:
        raise HTTPException(404, "We could not find that order. It may have been removed.")
    if o.status in ("cancelled", "expired"):
        raise HTTPException(409, "That order is closed. Please create a new order instead.")
    o.status = "checked_in"; o.checked_in_at = datetime.now(timezone.utc)
    for u in db.query(WashUnit).filter(WashUnit.order_id == oid, WashUnit.status == "grace").all():
        u.status = "queued"; u.grace_started_at = None; u.grace_expires_at = None  # grace cancelled on arrival
    audit(db, p.get("sub"), "order.checkin", "order", oid, None, {"status": "checked_in"}, ip=p.get("ip", ""))
    db.commit(); recompute(db)
    return {"ok": True}

@orders.post("/{oid}/cancel")
def cancel_order(oid: str, db: Session = Depends(get_db), p: dict = Depends(require_capability(CAP_ORDERS_COMPLETE))):
    o = db.query(Order).get(oid)
    if not o:
        raise HTTPException(404, "We could not find that order. It may have been removed.")
    o.status = "cancelled"
    for u in db.query(WashUnit).filter(WashUnit.order_id == oid).all():
        if u.status in ("queued", "grace", "washing", "wash_done", "drying", "ready"):
            _release_machine(db, u.washer_id, u.id)
            _release_machine(db, u.dryer_id, u.id)
            u.status = "cancelled"
    audit(db, p.get("sub"), "order.cancel", "order", oid, None, {"status": "cancelled"}, ip=p.get("ip", ""))
    db.commit(); recompute(db)
    return {"ok": True}

@orders.post("/{oid}/complete")
def complete_order(oid: str, body: dict, db: Session = Depends(get_db), p: dict = Depends(require_capability(CAP_ORDERS_COMPLETE))):
    o = db.query(Order).get(oid)
    if not o:
        raise HTTPException(404, "We could not find that order. It may have been removed.")
    reason = (body.get("reason") or "Customer collected the order").strip()
    now = datetime.now(timezone.utc)
    for u in db.query(WashUnit).filter(WashUnit.order_id == oid).all():
        if u.status == "cancelled":
            continue
        _release_machine(db, u.washer_id, u.id)
        _release_machine(db, u.dryer_id, u.id)
        u.status = "collected"
        if not u.dry_ended_at:
            u.dry_ended_at = now
    o.status = "collected"
    audit(db, p.get("sub"), "order.complete", "order", oid, {"status": "open"}, {"status": "collected"}, reason, p.get("ip", ""))
    db.commit(); recompute(db)
    return {"ok": True}

# ---------- wash units ----------
def _wu(db: Session, wid: str) -> WashUnit:
    u = db.query(WashUnit).get(wid)
    if not u:
        raise HTTPException(404, "We could not find that wash. It may have been removed.")
    return u

@washes.post("/{wid}/start")
def start_wash(wid: str, body: dict, db: Session = Depends(get_db), p: dict = Depends(require_capability(CAP_QUEUE_MANAGE))):
    u = _wu(db, wid)
    m = _pick_machine(db, body.get("machine_id"), "washer")
    if not m:
        m = (
            db.query(Machine)
            .filter(Machine.kind == "washer", Machine.status == "available")
            .order_by(Machine.label)
            .first()
        )
    if not m:
        raise HTTPException(409, "No washer is free right now. Move the load to the next machine when one opens.")
    _release_machine(db, u.washer_id, u.id)
    u.status = "washing"; u.wash_started_at = datetime.now(timezone.utc)
    m.status = "running"; m.current_wash_unit_id = u.id
    m.busy_until = u.wash_started_at + timedelta(minutes=_cycle_minutes(db, "wash_minutes", 35))
    u.washer_id = m.id
    o = db.query(Order).get(u.order_id)
    if o and o.status in ("booked", "checked_in"):
        o.status = "in_progress"
    audit(db, p.get("sub"), "wash.start", "wash_unit", wid, None, {"machine": m.id}, ip=p.get("ip", ""))
    db.commit(); recompute(db)
    return {"ok": True}

@washes.post("/{wid}/complete")
def complete_wash(wid: str, db: Session = Depends(get_db), p: dict = Depends(require_capability(CAP_QUEUE_MANAGE))):
    u = _wu(db, wid)
    _release_machine(db, u.washer_id, u.id)
    u.status = "wash_done"; u.wash_ended_at = datetime.now(timezone.utc)
    audit(db, p.get("sub"), "wash.complete", "wash_unit", wid, None, None, ip=p.get("ip", ""))
    db.commit(); recompute(db)
    return {"ok": True}

@washes.post("/{wid}/start-dry")
def start_dry(wid: str, body: dict, db: Session = Depends(get_db), p: dict = Depends(require_capability(CAP_QUEUE_MANAGE))):
    u = _wu(db, wid)
    m = _pick_machine(db, body.get("machine_id"), "dryer")
    if not m:
        m = (
            db.query(Machine)
            .filter(Machine.kind == "dryer", Machine.status == "available")
            .order_by(Machine.label)
            .first()
        )
    if not m:
        raise HTTPException(409, "No dryer is free right now. Wait for one to finish, then try again.")
    _release_machine(db, u.washer_id, u.id)
    u.status = "drying"; u.dry_started_at = datetime.now(timezone.utc)
    m.status = "running"; m.current_wash_unit_id = u.id
    m.busy_until = u.dry_started_at + timedelta(minutes=_cycle_minutes(db, "dry_minutes", 20))
    u.dryer_id = m.id
    audit(db, p.get("sub"), "dry.start", "wash_unit", wid, None, {"dryer": m.id}, ip=p.get("ip", ""))
    db.commit(); recompute(db)
    return {"ok": True}

@washes.post("/{wid}/dry-complete")
def dry_complete(wid: str, db: Session = Depends(get_db), p: dict = Depends(require_capability(CAP_QUEUE_MANAGE))):
    u = _wu(db, wid)
    _release_machine(db, u.dryer_id, u.id)
    u.status = "ready"; u.dry_ended_at = datetime.now(timezone.utc)
    o = db.query(Order).get(u.order_id)
    if o:
        _refresh_order_stage(db, o)
    audit(db, p.get("sub"), "dry.complete", "wash_unit", wid, None, None, ip=p.get("ip", ""))
    db.commit(); recompute(db)
    return {"ok": True}

@washes.post("/{wid}/collect")
def collect(wid: str, db: Session = Depends(get_db), p: dict = Depends(require_capability(CAP_QUEUE_MANAGE))):
    u = _wu(db, wid)
    _release_machine(db, u.washer_id, u.id)
    _release_machine(db, u.dryer_id, u.id)
    u.status = "collected"
    o = db.query(Order).get(u.order_id)
    if o:
        _refresh_order_stage(db, o)
    audit(db, p.get("sub"), "wash.collect", "wash_unit", wid, None, None, ip=p.get("ip", ""))
    db.commit(); recompute(db)
    return {"ok": True}

@washes.post("/{wid}/skip")
def skip(wid: str, body: dict, db: Session = Depends(get_db), p: dict = Depends(require_capability(CAP_QUEUE_MANAGE))):
    u = _wu(db, wid)
    before = {"seq": u.queue_seq, "est": str(u.est_wash_start)}
    u.queue_seq = _max_seq(db) + 1; u.skip_count += 1; u.status = "queued"
    u.grace_started_at = None; u.grace_expires_at = None
    audit(db, p.get("sub"), "wash.skip", "wash_unit", wid, before, {"seq": u.queue_seq}, body.get("reason", ""), p.get("ip", ""))
    db.commit(); recompute(db)
    return {"ok": True}

MOVE_TARGETS = ("queued", "washing", "wash_done", "drying", "ready", "collected")

@washes.post("/{wid}/move")
def move_wash(wid: str, body: dict, db: Session = Depends(get_db), p: dict = Depends(require_capability(CAP_WASH_MOVE))):
    """Move a wash between stages or machines. A reason is always required."""
    u = _wu(db, wid)
    target = (body.get("status") or body.get("stage") or "").strip()
    reason = (body.get("reason") or "").strip()
    if target not in MOVE_TARGETS:
        raise HTTPException(400, "Choose the stage this wash should move to.")
    if not reason:
        raise HTTPException(400, "Give a reason for moving this wash.")
    if u.status == "cancelled":
        raise HTTPException(409, "That wash has already been removed from the shop.")
    before = {"status": u.status, "washer": u.washer_id, "dryer": u.dryer_id}
    now = datetime.now(timezone.utc)
    machine = None
    if target == "washing":
        machine = _pick_machine(db, body.get("machine_id"), "washer")
        if not machine:
            machine = (
                db.query(Machine)
                .filter(Machine.kind == "washer", Machine.status == "available")
                .order_by(Machine.label)
                .first()
            )
        if not machine:
            raise HTTPException(409, "No washer is free right now. Free a machine first, then move this wash.")
    elif target == "drying":
        machine = _pick_machine(db, body.get("machine_id"), "dryer")
        if not machine:
            machine = (
                db.query(Machine)
                .filter(Machine.kind == "dryer", Machine.status == "available")
                .order_by(Machine.label)
                .first()
            )
        if not machine:
            raise HTTPException(409, "No dryer is free right now. Free a dryer first, then move this wash.")

    _release_machine(db, u.washer_id, u.id)
    _release_machine(db, u.dryer_id, u.id)

    if target == "queued":
        u.status = "queued"
        u.washer_id = None; u.dryer_id = None
        u.wash_started_at = None; u.wash_ended_at = None
        u.dry_started_at = None; u.dry_ended_at = None
        u.grace_started_at = None; u.grace_expires_at = None
    elif target == "washing":
        u.status = "washing"; u.washer_id = machine.id; u.dryer_id = None
        u.wash_started_at = now; u.wash_ended_at = None
        u.dry_started_at = None; u.dry_ended_at = None
        machine.status = "running"; machine.current_wash_unit_id = u.id
        machine.busy_until = now + timedelta(minutes=_cycle_minutes(db, "wash_minutes", 35))
    elif target == "wash_done":
        u.status = "wash_done"; u.wash_ended_at = now
    elif target == "drying":
        u.status = "drying"; u.dryer_id = machine.id
        u.dry_started_at = now; u.dry_ended_at = None
        machine.status = "running"; machine.current_wash_unit_id = u.id
        machine.busy_until = now + timedelta(minutes=_cycle_minutes(db, "dry_minutes", 20))
    elif target == "ready":
        u.status = "ready"; u.dry_ended_at = now
    elif target == "collected":
        u.status = "collected"
        if not u.dry_ended_at:
            u.dry_ended_at = now

    db.add(MachineEvent(machine_id=machine.id if machine else "", type="move", wash_unit_id=wid,
                        reason=reason, authorised_by=p.get("sub", "")))
    o = db.query(Order).get(u.order_id)
    if o:
        _refresh_order_stage(db, o)
    audit(db, p.get("sub"), "wash.move", "wash_unit", wid, before,
          {"status": target, "machine": machine.id if machine else ""}, reason, p.get("ip", ""))
    db.commit(); recompute(db)
    return {"ok": True, "status": u.status}

@washes.post("/{wid}/remove")
def remove_wash(wid: str, body: dict, db: Session = Depends(get_db), p: dict = Depends(require_capability(CAP_WASH_REMOVE))):
    """Take a wash out of the shop. The reason is kept in the audit trail."""
    u = _wu(db, wid)
    reason = (body.get("reason") or "").strip()
    if not reason:
        raise HTTPException(400, "Give a reason for removing this wash.")
    if u.status == "cancelled":
        raise HTTPException(409, "That wash has already been removed from the shop.")
    before = {"status": u.status, "washer": u.washer_id, "dryer": u.dryer_id}
    _release_machine(db, u.washer_id, u.id)
    _release_machine(db, u.dryer_id, u.id)
    u.status = "cancelled"
    o = db.query(Order).get(u.order_id)
    if o:
        _refresh_order_stage(db, o)
    audit(db, p.get("sub"), "wash.remove", "wash_unit", wid, before, {"status": "cancelled"}, reason, p.get("ip", ""))
    db.commit(); recompute(db)
    return {"ok": True}

@washes.post("/{wid}/rework")
def rework(wid: str, body: dict, db: Session = Depends(get_db), p: dict = Depends(require_capability(CAP_QUEUE_MANAGE))):
    u = _wu(db, wid)
    r = ReworkEvent(wash_unit_id=wid, type=body.get("type", "rewash"), reason=body.get("reason", ""),
                    machine_id=body.get("machine_id", ""), extra_minutes=int(body.get("extra_minutes", 20)),
                    staff_id=p.get("sub", ""))
    db.add(r)
    # extend machine busy time so engine re-projects
    mid = body.get("machine_id") or u.washer_id
    if mid:
        m = db.query(Machine).get(mid)
        if m:
            base = m.busy_until or datetime.now(timezone.utc)
            m.busy_until = base + __import__("datetime").timedelta(minutes=r.extra_minutes)
    u.status = "washing"
    audit(db, p.get("sub"), "wash.rework", "wash_unit", wid, None, body)
    db.commit(); recompute(db)
    return {"ok": True}

@washes.post("/{wid}/restart")
def restart(wid: str, body: dict, db: Session = Depends(get_db), p: dict = Depends(require_capability(CAP_QUEUE_MANAGE))):
    # manager PIN step-up
    pin = body.get("pin", "")
    ok = False; by = ""
    for usr in db.query(User).filter(User.role.in_(("manager", "owner", "super_admin"))).all():
        if usr.pin_hash and sec.verify_pin(pin, usr.pin_hash):
            ok = True; by = usr.email; break
    if not ok:
        raise HTTPException(403, "Enter your manager PIN to continue.")
    u = _wu(db, wid)
    u.wash_started_at = datetime.now(timezone.utc); u.status = "washing"
    mid = body.get("machine_id") or u.washer_id
    if mid:
        m = db.query(Machine).get(mid)
        if m:
            m.status = "running"
            m.busy_until = u.wash_started_at + __import__("datetime").timedelta(minutes=35)
    db.add(MachineEvent(machine_id=mid or "", type="restart", wash_unit_id=wid,
                        reason=body.get("reason", ""), authorised_by=by))
    audit(db, p.get("sub"), "wash.restart", "wash_unit", wid, None, {"by": by, "reason": body.get("reason", "")})
    db.commit(); recompute(db)
    return {"ok": True, "new_eta": (u.wash_started_at + __import__("datetime").timedelta(minutes=55)).isoformat()}

# ---------- machines ----------
@machines.get("")
def list_machines(db: Session = Depends(get_db)):
    return [{"id": m.id, "kind": m.kind, "label": m.label, "status": m.status,
             "busy_until": m.busy_until, "current": m.current_wash_unit_id}
            for m in db.query(Machine).order_by(Machine.kind, Machine.label).all()]

@machines.patch("/{mid}")
def patch_machine(mid: str, body: dict, db: Session = Depends(get_db), p: dict = Depends(require_capability(CAP_QUEUE_MANAGE))):
    m = db.query(Machine).get(mid)
    if not m:
        raise HTTPException(404, "We could not find that machine. It may have been removed.")
    before = {"status": m.status}
    m.status = body.get("status", m.status)
    if body.get("reason") is not None:
        db.add(MachineEvent(machine_id=mid, type="status", reason=body.get("reason", ""), authorised_by=p.get("sub", "")))
    if m.status == "error" and m.current_wash_unit_id:
        u = db.query(WashUnit).get(m.current_wash_unit_id)
        if u: u.status = "error"
    audit(db, p.get("sub"), "machine.patch", "machine", mid, before, {"status": m.status}, body.get("reason", ""))
    db.commit(); recompute(db)
    return {"ok": True}

@machines.post("/{mid}/events")
def machine_event(mid: str, body: dict, db: Session = Depends(get_db), p: dict = Depends(require_capability(CAP_QUEUE_MANAGE))):
    db.add(MachineEvent(machine_id=mid, type=body.get("type", "note"), wash_unit_id=body.get("wash_unit_id", ""),
                        reason=body.get("reason", ""), authorised_by=p.get("sub", "")))
    db.commit()
    return {"ok": True}

# ---------- drop-off ----------
@dropoff.get("/orders")
def dropoff_list(db: Session = Depends(get_db), _p: dict = Depends(require_role("staff"))):
    rows = db.query(Order).filter(Order.type == "dropoff").order_by(Order.created_at.desc()).limit(100).all()
    return [{"id": o.id, "order_no": o.order_no, "status": o.status, "total": o.total} for o in rows]

@dropoff.post("/orders")
def dropoff_create(body: dict, db: Session = Depends(get_db), p: dict = Depends(require_capability(CAP_ORDERS_CREATE))):
    body = dict(body); body["type"] = "dropoff"
    return create_order(body, db, p)

@dropoff.put("/capacity")
def dropoff_capacity(body: dict, db: Session = Depends(get_db), p: dict = Depends(require_capability(CAP_QUEUE_MANAGE))):
    day = _today(db)
    if "capacity" in body: day.dropoff_capacity = int(body["capacity"])
    if "open" in body: day.dropoff_open = bool(body["open"])
    audit(db, p.get("sub"), "dropoff.capacity", "operating_day", day.id, None, body)
    db.commit()
    return {"capacity": day.dropoff_capacity, "open": day.dropoff_open}
