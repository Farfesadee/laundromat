"""Owner console read and write surfaces for the seven tab design.

Every route needs the owner role. Money is always integer kobo. Every write
is recorded with the shared audit helper so the activity log stays complete.
"""
from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.constants import ROLE_SUPER_ADMIN
from app.core.database import get_db
from app.core.email import promotional_email
from app.core.deps import audit, get_current_principal, require_role
from app.models import (
    CareLog,
    Customer,
    DailyClose,
    DiscountUse,
    Expense,
    HandoverRule,
    LoyaltyMilestone,
    Machine,
    Order,
    OrderItem,
    Payment,
    PriceChange,
    Promo,
    PromoUse,
    Service,
    Setting,
    Shift,
    StockItem,
    StockMovement,
    StockRequest,
    StoreHours,
    User,
    WashUnit,
)

def _super_admin_for_writes(
    request: Request,
    principal: dict = Depends(get_current_principal),
) -> dict:
    if request.method in ("POST", "PUT", "PATCH", "DELETE"):
        if principal.get("role") != ROLE_SUPER_ADMIN:
            raise HTTPException(403, "Only a super admin can make changes.")
    return principal


router = APIRouter(prefix="/owner", tags=["owner"], dependencies=[Depends(_super_admin_for_writes)])
Admin = Depends(require_role("owner"))

_MIN_YEAR, _MAX_YEAR = 2000, 2100


# ---------------------------------------------------------------------------
# Small shared helpers
# ---------------------------------------------------------------------------


def _naive(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo:
        return value.astimezone(timezone.utc).replace(tzinfo=None)
    return value


def _iso(value) -> str:
    value = _naive(value) if isinstance(value, datetime) else value
    return value.isoformat() if value else ""


def _today() -> date:
    return datetime.now(timezone.utc).date()


def _host_name(db: Session, host_id: str) -> str:
    if not host_id:
        return ""
    u = db.query(User).get(host_id)
    if u:
        return u.name or u.email or host_id
    key = str(host_id).lower()
    for user in db.query(User).all():
        if (user.name or "").lower() == key or (user.email or "").lower() == key:
            return user.name or user.email or host_id
    return host_id


def _customer_name(c: Customer | None) -> str:
    if not c:
        return "Walk-in"
    return c.preferred_name or " ".join(x for x in (c.first_name, c.last_name) if x).strip() or c.phone or "Customer"


def _setting(db: Session, key: str, default):
    row = db.query(Setting).filter(Setting.key == key).first()
    if not row:
        return default
    value = row.value
    if isinstance(value, dict) and "v" in value:
        return value["v"]
    return value if value is not None else default


def _put_setting(db: Session, key: str, value) -> None:
    row = db.query(Setting).filter(Setting.key == key).first()
    if row:
        row.value = {"v": value}
    else:
        db.add(Setting(store_id=settings.STORE_ID, key=key, value={"v": value}))


def _int(body: dict, key: str, default: int | None = None, low: int | None = None,
         high: int | None = None, label: str = "number") -> int:
    raw = body.get(key, default)
    try:
        value = int(raw)
    except (TypeError, ValueError):
        raise HTTPException(400, f"Enter a valid {label}.")
    if low is not None and value < low:
        raise HTTPException(400, f"The {label} cannot be below {low}.")
    if high is not None and value > high:
        raise HTTPException(400, f"The {label} cannot be above {high}.")
    return value


def _period(month: int, year: int) -> None:
    if not 1 <= month <= 12:
        raise HTTPException(400, "Choose a month between 1 and 12.")
    if not _MIN_YEAR <= year <= _MAX_YEAR:
        raise HTTPException(400, f"Choose a year between {_MIN_YEAR} and {_MAX_YEAR}.")


def _parse_date_time(value) -> datetime | None:
    if not value:
        return None
    if isinstance(value, datetime):
        return _naive(value)
    try:
        parsed = datetime.fromisoformat(str(value).strip().replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(400, "Enter dates as YYYY-MM-DD.")
    return _naive(parsed)


def _json_total(value, *keys: str) -> int:
    if not isinstance(value, dict):
        return 0
    for key in keys:
        try:
            return int(value.get(key) or 0)
        except (TypeError, ValueError):
            continue
    return 0


# ---------------------------------------------------------------------------
# Sales tab
# ---------------------------------------------------------------------------


def _category(kind: str, order_type: str) -> str:
    if kind == "self_service_wash" or (not kind and order_type == "self_service"):
        return "wash"
    if kind == "dropoff_wash" or (not kind and order_type in ("dropoff", "drop_off")):
        return "dropoff"
    return "cafe"


def _split_amount(db: Session, order: Order | None, amount: int) -> dict[str, int]:
    """Share an order payment across wash, drop-off and cafe buckets."""
    if not order:
        return {"cafe": amount}
    weights: dict[str, int] = defaultdict(int)
    items = (
        db.query(OrderItem, Service)
        .outerjoin(Service, OrderItem.service_id == Service.id)
        .filter(OrderItem.order_id == order.id)
        .all()
    )
    for item, service in items:
        kind = service.kind if service else ""
        weights[_category(kind, order.type or "")] += max(0, int(item.line_total or 0))
    if not sum(weights.values()):
        weights[_category("", order.type or "")] = 1
    total_weight = sum(weights.values())
    keys = list(weights)
    result: dict[str, int] = {}
    left = amount
    for i, key in enumerate(keys):
        share = amount if i == len(keys) - 1 else int(amount * weights[key] / total_weight)
        result[key] = share
        left -= share
    # Keep the buckets in step with the payment even with integer rounding.
    result[keys[-1]] += left
    return result


def _sales_buckets(db: Session):
    daily = defaultdict(lambda: {"wash": 0, "dropoff": 0, "cafe": 0})
    monthly = defaultdict(lambda: {"wash": 0, "dropoff": 0, "cafe": 0})
    orders = {o.id: o for o in db.query(Order).all()}
    payments = db.query(Payment).filter(Payment.status == "confirmed").all()
    last_year = _today().year - 1
    last_year_same_days = 0
    for pay in payments:
        moment = _naive(pay.paid_at) or _naive(pay.created_at)
        if not moment:
            continue
        day = moment.date()
        amount = -int(pay.amount or 0) if pay.kind == "refund" else int(pay.amount or 0)
        if day.year == last_year and day.month == _today().month and day.day <= _today().day:
            last_year_same_days += amount
        for bucket in (daily[day], monthly[(day.year, day.month)]):
            for cat, share in _split_amount(db, orders.get(pay.order_id), amount).items():
                bucket[cat] += share
    return daily, monthly, last_year_same_days


def _bucket_total(bucket: dict) -> int:
    return sum(int(v) for v in bucket.values())


def _row(day_key, bucket: dict, date_key: bool) -> dict:
    row = {"wash_kobo": bucket["wash"], "dropoff_kobo": bucket["dropoff"],
           "cafe_kobo": bucket["cafe"], "total_kobo": _bucket_total(bucket)}
    if date_key:
        row["date"] = day_key.isoformat()
    else:
        row["year"], row["month"] = day_key
    return row


@router.get("/sales")
def sales(db: Session = Depends(get_db), _p: dict = Admin):
    today = _today()
    daily, monthly, last_year_same_days = _sales_buckets(db)
    day_bucket = daily[today]
    month_bucket = monthly[(today.year, today.month)]
    year_total = sum(_bucket_total(bucket) for (year, _m), bucket in monthly.items() if year == today.year)
    month_expenses = db.query(func.coalesce(func.sum(Expense.amount_kobo), 0)).filter(
        Expense.month == today.month, Expense.year == today.year
    ).scalar() or 0

    shifts = []
    for s in db.query(Shift).order_by(Shift.started_at.desc()).all():
        shifts.append({
            "id": s.id,
            "host": _host_name(db, s.host_id or ""),
            "kind": s.kind or "opening",
            "note": s.note or "",
            "amount_kobo": int(s.amount_kobo or 0),
            "mismatch_kobo": int(s.mismatch_kobo or 0),
            "status": s.status or "open",
            "started_at": _iso(s.started_at),
            "ended_at": _iso(s.ended_at),
        })

    daily_closes = []
    for d in db.query(DailyClose).order_by(DailyClose.closed_at.desc()).all():
        actual = _json_total(d.actual, "total", "collected_kobo", "amount_kobo")
        expected = _json_total(d.expected, "total", "expected_kobo", "amount_kobo")
        mismatch = _json_total(d.variance, "total", "variance_total") or (expected - actual)
        daily_closes.append({
            "id": d.id,
            "host": _host_name(db, d.closed_by or ""),
            "kind": "daily_close",
            "note": d.notes or "",
            "amount_kobo": actual,
            "mismatch_kobo": mismatch,
            "status": "closed",
            "started_at": _iso(d.closed_at),
            "ended_at": _iso(d.closed_at),
        })

    unpaid = []
    for o in db.query(Order).order_by(Order.created_at.desc()).all():
        is_unpaid = (o.status or "") in ("pending_payment", "unpaid") or (o.payment_status or "") == "unpaid"
        if not is_unpaid or (o.status or "") in ("cancelled", "expired"):
            continue
        paid = 0
        for pay in db.query(Payment).filter(Payment.order_id == o.id).all():
            if pay.status != "confirmed":
                continue
            paid += int(pay.amount or 0) * (-1 if pay.kind == "refund" else 1)
        balance = max(0, int(o.total or 0) - paid)
        if balance == 0 and (o.payment_status or "") != "unpaid":
            continue
        c = db.query(Customer).get(o.customer_id) if o.customer_id else None
        washes = db.query(func.coalesce(func.sum(OrderItem.qty), 0)).filter(
            OrderItem.order_id == o.id
        ).scalar() or 0
        unpaid.append({
            "id": o.id,
            "order_no": o.order_no,
            "customer": _customer_name(c),
            "washes": int(washes),
            "amount_kobo": balance,
            "status": o.status or "",
            "created_at": _iso(o.created_at),
        })

    promo_names = {p.id: p.name for p in db.query(Promo).all()}
    promo_uses = []
    for u in db.query(PromoUse).order_by(PromoUse.created_at.desc()).all():
        promo_uses.append({
            "id": u.id,
            "promo": promo_names.get(u.promo_id, ""),
            "host": _host_name(db, u.host_id or ""),
            "order_id": u.order_id or "",
            "amount_kobo": int(u.amount_kobo or 0),
            "created_at": _iso(u.created_at),
        })

    discounts = []
    for d in db.query(DiscountUse).order_by(DiscountUse.created_at.desc()).all():
        discounts.append({
            "id": d.id,
            "reference": d.reference or "",
            "host": _host_name(db, d.host_id or ""),
            "percent": int(d.percent or 0),
            "amount_kobo": int(d.amount_kobo or 0),
            "created_at": _iso(d.created_at),
        })

    return {
        "today_kobo": _bucket_total(day_bucket),
        "month_kobo": _bucket_total(month_bucket),
        "year_kobo": year_total,
        "month_expenses_kobo": int(month_expenses),
        "month_profit_kobo": _bucket_total(month_bucket) - int(month_expenses),
        "last_year_same_days_kobo": last_year_same_days,
        "daily": [_row(day, bucket, True) for day, bucket in sorted(daily.items()) if day.year == today.year and day.month == today.month],
        "monthly": [_row(key, bucket, False) for key, bucket in sorted(monthly.items()) if key[0] == today.year],
        "shifts": shifts,
        "daily_closes": daily_closes,
        "unpaid": unpaid,
        "promo_uses": promo_uses,
        "discounts": discounts,
    }


# ---------------------------------------------------------------------------
# Expenses tab
# ---------------------------------------------------------------------------


def _expense_row(e: Expense) -> dict:
    return {
        "id": e.id,
        "month": int(e.month or 0),
        "year": int(e.year or 0),
        "category": e.category or "",
        "amount_kobo": int(e.amount_kobo or 0),
        "note": e.note or "",
        "created_by": e.created_by or "",
        "created_at": _iso(e.created_at),
    }


@router.get("/expenses")
def list_expenses(month: int | None = None, year: int | None = None,
                  db: Session = Depends(get_db), _p: dict = Admin):
    today = _today()
    month = today.month if month is None else month
    year = today.year if year is None else year
    _period(month, year)
    rows = db.query(Expense).filter(Expense.month == month, Expense.year == year).order_by(
        Expense.created_at.desc()
    ).all()
    daily, monthly, _ = _sales_buckets(db)
    by_month = []
    for m in range(1, 13):
        total = db.query(func.coalesce(func.sum(Expense.amount_kobo), 0)).filter(
            Expense.month == m, Expense.year == year
        ).scalar() or 0
        sales = _bucket_total(monthly.get((year, m), {"wash": 0, "dropoff": 0, "cafe": 0}))
        by_month.append({"month": m, "year": year, "total_kobo": int(total),
                         "sales_kobo": sales, "profit_kobo": sales - int(total)})
    return {
        "items": [_expense_row(e) for e in rows],
        "total_kobo": sum(int(e.amount_kobo or 0) for e in rows),
        "by_month": by_month,
    }


@router.post("/expenses", status_code=201)
def create_expense(body: dict, db: Session = Depends(get_db), p: dict = Admin):
    today = _today()
    month = _int(body, "month", today.month, 1, 12, "month")
    year = _int(body, "year", today.year, _MIN_YEAR, _MAX_YEAR, "year")
    amount = _int(body, "amount_kobo", 0, 0, None, "amount")
    category = (body.get("category") or "").strip()[:80]
    if not category:
        raise HTTPException(400, "Choose a category for this expense.")
    e = Expense(store_id=settings.STORE_ID, month=month, year=year, category=category,
                amount_kobo=amount, note=(body.get("note") or "").strip()[:300],
                created_by=p.get("sub", ""))
    db.add(e)
    db.flush()
    audit(db, p.get("sub"), "expense.create", "expense", e.id, None, _expense_row(e),
          ip=p.get("ip", ""))
    db.commit()
    return {"id": e.id}


@router.delete("/expenses/{eid}")
def delete_expense(eid: str, db: Session = Depends(get_db), p: dict = Admin):
    e = db.query(Expense).get(eid)
    if not e:
        raise HTTPException(404, "We could not find that expense. It may have been removed.")
    before = _expense_row(e)
    db.delete(e)
    audit(db, p.get("sub"), "expense.delete", "expense", eid, before, None, ip=p.get("ip", ""))
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------------------
# Stock tab
# ---------------------------------------------------------------------------


def _stock_row(item: StockItem) -> dict:
    per = int(item.units_per_case or 1) or 1
    qty = int(item.quantity or 0)
    return {
        "id": item.id,
        "name": item.name or "",
        "unit": item.unit or "",
        "units_per_case": per,
        "reorder_cases": int(item.reorder_cases or 0),
        "counted_by": item.counted_by or "wash",
        "quantity": qty,
        "cases": round(qty / per, 2),
        "low": qty < int(item.reorder_cases or 0) * per,
        "sale_price_kobo": int(item.sale_price_kobo or 0),
        "created_at": _iso(item.created_at),
    }


def _request_row(db: Session, r: StockRequest) -> dict:
    item = db.query(StockItem).get(r.item_id) if r.item_id else None
    return {
        "id": r.id,
        "kind": r.kind or "delivery",
        "item_id": r.item_id or "",
        "item": item.name if item else "",
        "cases": int(r.cases or 0),
        "note": r.note or "",
        "host": _host_name(db, r.host_id or ""),
        "status": r.status or "pending",
        "decided_by": _host_name(db, r.decided_by or ""),
        "decided_at": _iso(r.decided_at),
        "created_at": _iso(r.created_at),
    }


def _movement_row(db: Session, m: StockMovement) -> dict:
    item = db.query(StockItem).get(m.item_id) if m.item_id else None
    return {
        "id": m.id,
        "item_id": m.item_id or "",
        "item": item.name if item else "",
        "change": int(m.change or 0),
        "reason": m.reason or "",
        "host": _host_name(db, m.host_id or ""),
        "created_at": _iso(m.created_at),
    }


@router.get("/stock")
def stock(db: Session = Depends(get_db), _p: dict = Admin):
    return {
        "items": [_stock_row(i) for i in db.query(StockItem).order_by(StockItem.name).all()],
        "requests": [_request_row(db, r) for r in db.query(StockRequest).order_by(StockRequest.created_at.desc()).all()],
        "movements": [_movement_row(db, m) for m in db.query(StockMovement).order_by(StockMovement.created_at.desc()).all()],
    }


@router.post("/stock", status_code=201)
def create_stock_item(body: dict, db: Session = Depends(get_db), p: dict = Admin):
    name = (body.get("name") or "").strip()
    if not name:
        raise HTTPException(400, "Enter a name for this supply.")
    counted_by = (body.get("counted_by") or "wash").strip()
    if counted_by not in ("wash", "bottle"):
        raise HTTPException(400, "Choose wash or bottle for how this supply is counted.")
    item = StockItem(
        store_id=settings.STORE_ID,
        name=name[:80],
        unit=(body.get("unit") or "").strip()[:30],
        units_per_case=_int(body, "units_per_case", 1, 1, None, "case size"),
        reorder_cases=_int(body, "reorder_cases", 1, 0, None, "reorder level"),
        counted_by=counted_by,
        quantity=_int(body, "quantity", 0, 0, None, "quantity"),
        sale_price_kobo=_int(body, "sale_price_kobo", 0, 0, None, "sale price"),
    )
    db.add(item)
    db.flush()
    audit(db, p.get("sub"), "stock.create", "stock_item", item.id, None, _stock_row(item),
          ip=p.get("ip", ""))
    db.commit()
    return {"id": item.id}


@router.post("/stock/requests", status_code=201)
def create_stock_request(body: dict, db: Session = Depends(get_db), p: dict = Admin):
    kind = (body.get("kind") or "").strip()
    if kind not in ("delivery", "recount"):
        raise HTTPException(400, "Choose delivery or recount.")
    item_id = (body.get("item_id") or "").strip()
    item = db.query(StockItem).get(item_id) if item_id else None
    if not item:
        raise HTTPException(404, "We could not find that stock item. It may have been removed.")
    r = StockRequest(
        store_id=settings.STORE_ID,
        kind=kind,
        item_id=item.id,
        cases=_int(body, "cases", 0, 0, None, "number of cases"),
        note=(body.get("note") or "").strip()[:300],
        host_id=(body.get("host_id") or p.get("sub") or "").strip(),
        status="pending",
    )
    db.add(r)
    db.flush()
    audit(db, p.get("sub"), "stock.request", "stock_request", r.id, None, _request_row(db, r),
          ip=p.get("ip", ""))
    db.commit()
    return {"id": r.id, "status": "pending"}


@router.patch("/stock/requests/{rid}/approve")
def approve_stock_request(rid: str, db: Session = Depends(get_db), p: dict = Admin):
    r = db.query(StockRequest).get(rid)
    if not r:
        raise HTTPException(404, "We could not find that stock request. It may have been removed.")
    if r.status == "approved":
        return {"ok": True, "status": "approved", "already": True}
    item = db.query(StockItem).get(r.item_id) if r.item_id else None
    if not item:
        raise HTTPException(404, "We could not find that stock item. It may have been removed.")
    per = int(item.units_per_case or 1)
    cases = int(r.cases or 0)
    new_quantity = int(item.quantity or 0) + cases * per if r.kind == "delivery" else cases * per
    difference = new_quantity - int(item.quantity or 0)
    before = _stock_row(item)
    previous_status = r.status or "pending"
    item.quantity = new_quantity
    r.status = "approved"
    r.decided_by = p.get("sub", "")
    r.decided_at = datetime.utcnow()
    movement = StockMovement(store_id=settings.STORE_ID, item_id=item.id, change=difference,
                             reason="delivery" if r.kind == "delivery" else "recount",
                             host_id=r.host_id or "")
    db.add(movement)
    audit(db, p.get("sub"), "stock.request.approve", "stock_request", r.id,
          {"item": before, "status": previous_status},
          {"item": _stock_row(item), "status": "approved"}, ip=p.get("ip", ""))
    db.commit()
    return {"ok": True, "status": "approved", "quantity": new_quantity}


@router.patch("/stock/{sid}")
def update_stock_item(sid: str, body: dict, db: Session = Depends(get_db), p: dict = Admin):
    item = db.query(StockItem).get(sid)
    if not item:
        raise HTTPException(404, "We could not find that stock item. It may have been removed.")
    before = _stock_row(item)
    if "name" in body:
        name = (body.get("name") or "").strip()
        if not name:
            raise HTTPException(400, "Enter a name for this supply.")
        item.name = name[:80]
    if "unit" in body:
        item.unit = (body.get("unit") or "").strip()[:30]
    if "units_per_case" in body:
        item.units_per_case = _int(body, "units_per_case", 1, 1, None, "case size")
    if "reorder_cases" in body:
        item.reorder_cases = _int(body, "reorder_cases", 1, 0, None, "reorder level")
    if "counted_by" in body:
        counted_by = (body.get("counted_by") or "").strip()
        if counted_by not in ("wash", "bottle"):
            raise HTTPException(400, "Choose wash or bottle for how this supply is counted.")
        item.counted_by = counted_by
    if "sale_price_kobo" in body:
        item.sale_price_kobo = _int(body, "sale_price_kobo", 0, 0, None, "sale price")
    if "quantity" in body:
        quantity = _int(body, "quantity", 0, 0, None, "quantity")
        if quantity != int(before["quantity"]):
            item.quantity = quantity
            db.add(StockMovement(store_id=settings.STORE_ID, item_id=item.id,
                                 change=quantity - int(before["quantity"]), reason="recount",
                                 host_id=p.get("sub", "")))
    audit(db, p.get("sub"), "stock.update", "stock_item", sid, before, _stock_row(item),
          ip=p.get("ip", ""))
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------------------
# Offers tab
# ---------------------------------------------------------------------------


def _promo_row(p: Promo) -> dict:
    return {
        "id": p.id,
        "name": p.name or "",
        "percent": int(p.percent or 0),
        "starts_at": _iso(p.starts_at),
        "ends_at": _iso(p.ends_at),
        "applies_to": p.applies_to or "",
        "active": bool(p.active),
        "created_by": p.created_by or "",
    }


def _milestone_row(m: LoyaltyMilestone) -> dict:
    return {
        "id": m.id,
        "wash_number": int(m.wash_number or 0),
        "free_washes": int(m.free_washes or 0),
        "repeat_every": int(m.repeat_every or 0),
        "repeat_free": int(m.repeat_free or 0),
    }


def _rule_row(r: HandoverRule) -> dict:
    return {"id": r.id, "text": r.text or "", "position": int(r.position or 0),
            "active": bool(r.active)}


def _offers_payload(db: Session) -> dict:
    return {
        "discount_percent": int(_setting(db, "owner_discount_percent", 10) or 0),
        "discount_pin": str(_setting(db, "owner_discount_pin", "") or ""),
        "promos": [_promo_row(p) for p in db.query(Promo).order_by(Promo.created_at).all()],
        "milestones": [_milestone_row(m) for m in db.query(LoyaltyMilestone).order_by(LoyaltyMilestone.wash_number).all()],
        "handover_rules": [_rule_row(r) for r in db.query(HandoverRule).order_by(HandoverRule.position).all()],
        "free_washes_per_week": int(_setting(db, "owner_free_washes_per_week", 3) or 0),
    }


def _replace_rows(db: Session, model, items: list, apply) -> None:
    items = [i for i in items if isinstance(i, dict)]
    keep = {str(i["id"]) for i in items if i.get("id")}
    for row in db.query(model).all():
        if row.id not in keep:
            db.delete(row)
    for item in items:
        supplied_id = str(item["id"]) if item.get("id") else ""
        row = db.query(model).get(supplied_id) if supplied_id else None
        if row:
            apply(row, item)
        else:
            new_row = model(id=supplied_id) if supplied_id else model()
            db.add(apply(new_row, item))


@router.get("/offers")
def get_offers(db: Session = Depends(get_db), _p: dict = Admin):
    return _offers_payload(db)


@router.put("/offers")
def put_offers(body: dict, db: Session = Depends(get_db), p: dict = Admin):
    if p.get("role") != ROLE_SUPER_ADMIN:
        raise HTTPException(403, "Only a super admin can change discount and promo rules.")
    before = _offers_payload(db)
    if "discount_percent" in body:
        percent = _int(body, "discount_percent", 10, 1, 100, "discount percentage")
        _put_setting(db, "owner_discount_percent", percent)
    if "discount_pin" in body:
        pin = str(body.get("discount_pin") or "").strip()
        if pin and (not pin.isdigit() or len(pin) != 4):
            raise HTTPException(400, "The discount PIN needs to be exactly 4 digits.")
        _put_setting(db, "owner_discount_pin", pin)
    if "free_washes_per_week" in body:
        _put_setting(db, "owner_free_washes_per_week",
                     _int(body, "free_washes_per_week", 3, 0, 100, "free wash allowance"))

    def promo_apply(row: Promo, item: dict) -> Promo:
        if "name" in item:
            name = (item.get("name") or "").strip()
            if not name:
                raise HTTPException(400, "Give each promo a name.")
            row.name = name[:80]
        if "percent" in item:
            row.percent = _int(item, "percent", 0, 1, 100, "promo percentage")
        for key in ("starts_at", "ends_at"):
            if key in item:
                setattr(row, key, _parse_date_time(item.get(key)))
        if "applies_to" in item:
            row.applies_to = str(item.get("applies_to") or "")[:120]
        if "active" in item:
            row.active = bool(item["active"])
        if not row.store_id:
            row.store_id = settings.STORE_ID
        if not row.created_by:
            row.created_by = p.get("sub", "")
        return row

    def milestone_apply(row: LoyaltyMilestone, item: dict) -> LoyaltyMilestone:
        for key, low, high in (("wash_number", 1, 100000), ("free_washes", 1, 10),
                               ("repeat_every", 0, 100000), ("repeat_free", 0, 10)):
            if key in item:
                setattr(row, key, _int(item, key, 0, low, high, key.replace("_", " ")))
        if not row.store_id:
            row.store_id = settings.STORE_ID
        return row

    def rule_apply(row: HandoverRule, item: dict) -> HandoverRule:
        if "text" in item:
            row.text = str(item.get("text") or "").strip()[:300]
        if "position" in item:
            row.position = _int(item, "position", 0, 0, 10000, "position")
        if "active" in item:
            row.active = bool(item["active"])
        if not row.store_id:
            row.store_id = settings.STORE_ID
        return row

    if "promos" in body:
        _replace_rows(db, Promo, body["promos"] or [], promo_apply)
    if "milestones" in body:
        _replace_rows(db, LoyaltyMilestone, body["milestones"] or [], milestone_apply)
    if "handover_rules" in body:
        _replace_rows(db, HandoverRule, body["handover_rules"] or [], rule_apply)
    db.flush()
    after = _offers_payload(db)
    audit(db, p.get("sub"), "offers.update", "settings", "owner_offers", before, after,
          ip=p.get("ip", ""))
    db.commit()
    return after


# ---------------------------------------------------------------------------
# Machines and products tabs
# ---------------------------------------------------------------------------


def _care_row(db: Session, c: CareLog) -> dict:
    machine = db.query(Machine).get(c.machine_id) if c.machine_id else None
    return {
        "id": c.id,
        "machine_id": c.machine_id or "",
        "machine": machine.label if machine else "",
        "host": _host_name(db, c.host_id or ""),
        "kind": c.kind or "",
        "note": c.note or "",
        "created_at": _iso(c.created_at),
    }


@router.get("/machines/care")
def care_logs(db: Session = Depends(get_db), _p: dict = Admin):
    return [_care_row(db, c) for c in db.query(CareLog).order_by(CareLog.created_at.desc()).all()]


@router.post("/machines/care", status_code=201)
def create_care_log(body: dict, db: Session = Depends(get_db), p: dict = Admin):
    machine_id = (body.get("machine_id") or "").strip()
    machine = db.query(Machine).get(machine_id) if machine_id else None
    if not machine:
        raise HTTPException(404, "We could not find that machine. It may have been removed.")
    kind = (body.get("kind") or "").strip()
    if not kind:
        raise HTTPException(400, "Choose what was done to the machine.")
    c = CareLog(store_id=settings.STORE_ID, machine_id=machine.id, kind=kind[:80],
                note=(body.get("note") or "").strip()[:300], host_id=p.get("sub", ""))
    db.add(c)
    db.flush()
    audit(db, p.get("sub"), "machine.care", "care_log", c.id, None, _care_row(db, c),
          ip=p.get("ip", ""))
    db.commit()
    return {"id": c.id}


@router.get("/products/price-log")
def price_log(db: Session = Depends(get_db), _p: dict = Admin):
    return [
        {
            "id": c.id,
            "entity_type": c.entity_type or "",
            "entity_id": c.entity_id or "",
            "old_kobo": int(c.old_kobo or 0),
            "new_kobo": int(c.new_kobo or 0),
            "changed_by": _host_name(db, c.changed_by or ""),
            "created_at": _iso(c.created_at),
        }
        for c in db.query(PriceChange).order_by(PriceChange.created_at.desc()).all()
    ]


@router.post("/newsletter")
def send_newsletter(
    body: dict,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    p: dict = Admin,
):
    subject = str(body.get("subject") or "").strip()[:120]
    message = str(body.get("message") or "").strip()[:2000]
    if not subject or not message:
        raise HTTPException(400, "Add a subject and a message.")
    recipients = (
        db.query(Customer)
        .filter(Customer.marketing_opt_in.is_(True), Customer.email != "")
        .all()
    )
    for customer in recipients:
        background_tasks.add_task(
            promotional_email,
            customer.email,
            customer.preferred_name or customer.first_name or "",
            subject,
            message,
        )
    audit(db, p.get("sub"), "newsletter.send", "customers", "opted_in", None,
          {"subject": subject, "recipients": len(recipients)}, ip=p.get("ip", ""))
    db.commit()
    return {"sent": len(recipients)}


@router.get("/hours")
def get_hours(db: Session = Depends(get_db), _p: dict = Admin):
    from app.core.hours import hours_payload

    return {"days": hours_payload(db)}


@router.put("/hours")
def put_hours(body: dict, db: Session = Depends(get_db), p: dict = Admin):
    from app.core.hours import hours_payload

    days = body.get("days")
    if not isinstance(days, list):
        raise HTTPException(400, "Send the seven days of opening hours.")
    before = {"days": hours_payload(db)}
    seen: set[int] = set()
    for row in days:
        if not isinstance(row, dict):
            raise HTTPException(400, "Each day needs valid times.")
        weekday = _int(row, "weekday", 0, 0, 6, "weekday")
        if weekday in seen:
            raise HTTPException(400, "Each day can appear only once.")
        seen.add(weekday)
        values = []
        for key in ("queue_opens_at", "washes_start_at", "closes_at"):
            value = str(row.get(key) or "").strip()
            try:
                from datetime import time as _time

                _time.fromisoformat(value)
            except ValueError:
                raise HTTPException(400, f"Enter a valid time for {key}.")
            values.append(value)
        entry = (
            db.query(StoreHours)
            .filter(StoreHours.store_id == settings.STORE_ID, StoreHours.weekday == weekday)
            .first()
        )
        if not entry:
            entry = StoreHours(store_id=settings.STORE_ID, weekday=weekday)
            db.add(entry)
        entry.queue_opens_at, entry.washes_start_at, entry.closes_at = values
    db.flush()
    after = {"days": hours_payload(db)}
    audit(db, p.get("sub"), "hours.update", "settings", "store_hours", before, after,
          ip=p.get("ip", ""))
    db.commit()
    return after
