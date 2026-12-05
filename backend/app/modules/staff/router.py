"""Staff desk reports: today's numbers from the live operational tables."""
from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.deps import audit, require_role
from app.models import (
    Customer,
    Handover,
    HandoverRule,
    Order,
    Payment,
    Shift,
    User,
    WashUnit,
)

router = APIRouter(prefix="/staff", tags=["staff"])
Staff = Depends(require_role("staff"))


def _naive(value):
    if value is None:
        return None
    return value.astimezone(timezone.utc).replace(tzinfo=None) if value.tzinfo else value


def _date(value):
    moment = _naive(value)
    return moment.date() if moment else None


def _today():
    return datetime.now(timezone.utc).date()


def _host_name(db: Session, host_id: str) -> str:
    if not host_id:
        return ""
    u = db.query(User).get(host_id)
    if u:
        return u.name or u.email or host_id
    key = host_id.lower()
    for user in db.query(User).all():
        if (user.name or "").lower() == key or (user.email or "").lower() == key:
            return user.name or user.email or host_id
    return host_id


@router.get("/reports")
def staff_reports(db: Session = Depends(get_db), _p: dict = Staff):
    today = _today()
    orders = db.query(Order).all()
    today_orders = [o for o in orders if _date(o.created_at) == today]
    washes_today = sum(1 for u in db.query(WashUnit).all() if _date(u.created_at) == today)

    payments = [
        p for p in db.query(Payment).all()
        if p.status == "confirmed" and _date(p.paid_at or p.created_at) == today
    ]
    payments_kobo = sum(int(p.amount or 0) * (-1 if p.kind == "refund" else 1) for p in payments)

    by_method: dict[str, int] = defaultdict(int)
    by_bank: dict[str, int] = defaultdict(int)
    for p in payments:
        amount = int(p.amount or 0) * (-1 if p.kind == "refund" else 1)
        by_method[(p.method or "other").strip().lower()] += amount
        by_bank[(p.bank or "Not recorded").strip() or "Not recorded"] += amount

    shifts = []
    for s in db.query(Shift).order_by(Shift.started_at.desc()).all():
        if _date(s.started_at) != today:
            continue
        shifts.append({
            "id": s.id,
            "host": _host_name(db, s.host_id or ""),
            "kind": s.kind or "opening",
            "note": s.note or "",
            "amount_kobo": int(s.amount_kobo or 0),
            "mismatch_kobo": int(s.mismatch_kobo or 0),
            "status": s.status or "open",
            "started_at": (_naive(s.started_at).isoformat() if s.started_at else ""),
            "ended_at": (_naive(s.ended_at).isoformat() if s.ended_at else ""),
        })

    unpaid_count = 0
    for o in orders:
        if (o.status or "") in ("cancelled", "expired"):
            continue
        if (o.status or "") in ("pending_payment", "unpaid") or (o.payment_status or "") == "unpaid":
            unpaid_count += 1

    return {
        "orders_today": len(today_orders),
        "washes_today": washes_today,
        "payments_kobo": payments_kobo,
        "payments_by_method": [{"method": k, "amount_kobo": v} for k, v in sorted(by_method.items())],
        "payments_by_bank": [{"bank": k, "amount_kobo": v} for k, v in sorted(by_bank.items())],
        "shifts": shifts,
        "unpaid_count": unpaid_count,
    }


def _shift_row(s: Shift) -> dict:
    return {
        "id": s.id,
        "host_id": s.host_id or "",
        "host": "",
        "kind": s.kind or "opening",
        "status": s.status or "open",
        "note": s.note or "",
        "amount_kobo": int(s.amount_kobo or 0),
        "mismatch_kobo": int(s.mismatch_kobo or 0),
        "started_at": _naive(s.started_at).isoformat() if s.started_at else "",
        "ended_at": _naive(s.ended_at).isoformat() if s.ended_at else "",
    }


@router.get("/shifts/current")
def current_shift(db: Session = Depends(get_db), p: dict = Staff):
    row = (
        db.query(Shift)
        .filter(Shift.host_id == p.get("sub", ""), Shift.status == "open")
        .order_by(Shift.started_at.desc())
        .first()
    )
    if not row:
        return None
    result = _shift_row(row)
    result["host"] = _host_name(db, row.host_id or "")
    return result


@router.post("/shifts/open", status_code=201)
def open_shift(body: dict, db: Session = Depends(get_db), p: dict = Staff):
    kind = (body.get("kind") or "").strip()
    if kind not in ("opening", "closing"):
        raise HTTPException(400, "Choose opening shift or closing shift.")
    existing = (
        db.query(Shift)
        .filter(Shift.host_id == p.get("sub", ""), Shift.status == "open")
        .first()
    )
    if existing:
        raise HTTPException(409, "Close the shift you are on before opening another.")
    row = Shift(
        store_id=settings.STORE_ID,
        host_id=p.get("sub", ""),
        kind=kind,
        started_at=_naive(datetime.now(timezone.utc)),
        status="open",
        note=(body.get("note") or "").strip()[:300],
    )
    db.add(row)
    db.flush()
    audit(db, p.get("sub"), "shift.open", "shift", row.id, None, _shift_row(row), ip=p.get("ip", ""))
    db.commit()
    return _shift_row(row)


@router.post("/shifts/close")
def close_shift(body: dict, db: Session = Depends(get_db), p: dict = Staff):
    row = (
        db.query(Shift)
        .filter(Shift.host_id == p.get("sub", ""), Shift.status == "open")
        .order_by(Shift.started_at.desc())
        .first()
    )
    if not row:
        raise HTTPException(404, "There is no open shift to close.")
    since = row.started_at
    total = 0
    if since is not None:
        for pay in db.query(Payment).filter(Payment.status == "confirmed").all():
            moment = _naive(pay.paid_at) or _naive(pay.created_at)
            if moment is None or moment < since:
                continue
            if (pay.recorded_by or "") != (p.get("sub") or ""):
                continue
            total += int(pay.amount or 0) * (-1 if pay.kind == "refund" else 1)
    reported = int(body.get("amount_kobo") or total)
    row.amount_kobo = total
    row.mismatch_kobo = reported - total
    row.note = (body.get("note") or row.note or "").strip()[:300]
    row.status = "closed"
    row.ended_at = _naive(datetime.now(timezone.utc))
    before = _shift_row(row)
    audit(db, p.get("sub"), "shift.close", "shift", row.id, before, _shift_row(row), ip=p.get("ip", ""))
    db.commit()
    return _shift_row(row)


@router.get("/handover-rules")
def handover_rules(db: Session = Depends(get_db), _p: dict = Staff):
    rows = db.query(HandoverRule).filter(HandoverRule.active.is_(True)).order_by(HandoverRule.position).all()
    return [{"id": r.id, "text": r.text or "", "position": int(r.position or 0)} for r in rows]


@router.post("/shifts/handover", status_code=201)
def create_handover(body: dict, db: Session = Depends(get_db), p: dict = Staff):
    to_host = (body.get("to_host_id") or "").strip()
    if not to_host:
        raise HTTPException(400, "Choose who is taking over.")
    recipient = db.query(User).get(to_host)
    if not recipient:
        raise HTTPException(404, "We could not find that team member.")
    rules = [
        r.text or ""
        for r in db.query(HandoverRule)
        .filter(HandoverRule.active.is_(True))
        .order_by(HandoverRule.position)
        .all()
    ]
    row = Handover(
        store_id=settings.STORE_ID,
        from_shift_id=(body.get("shift_id") or "").strip(),
        to_host_id=to_host,
        note=(body.get("note") or "").strip()[:300],
        rules_text="\n".join(rules),
        created_at=_naive(datetime.now(timezone.utc)),
    )
    db.add(row)
    db.flush()
    audit(db, p.get("sub"), "handover.create", "handover", row.id, None, {"to": to_host}, ip=p.get("ip", ""))
    db.commit()
    return {"id": row.id, "to_host": recipient.name or recipient.email or to_host, "status": "waiting"}


@router.get("/shifts/handover/pending")
def pending_handovers(db: Session = Depends(get_db), p: dict = Staff):
    rows = (
        db.query(Handover)
        .filter(Handover.to_host_id == p.get("sub", ""), Handover.accepted_at.is_(None))
        .order_by(Handover.created_at.desc())
        .all()
    )
    return [
        {
            "id": r.id,
            "from_host": _host_name(db, _shift_host(db, r.from_shift_id)),
            "note": r.note or "",
            "rules": [line for line in (r.rules_text or "").split("\n") if line.strip()],
            "created_at": _naive(r.created_at).isoformat() if r.created_at else "",
        }
        for r in rows
    ]


def _shift_host(db: Session, shift_id: str) -> str:
    if not shift_id:
        return ""
    row = db.query(Shift).get(shift_id)
    return row.host_id if row else ""


@router.post("/shifts/handover/{hid}/accept")
def accept_handover(hid: str, body: dict, db: Session = Depends(get_db), p: dict = Staff):
    row = db.query(Handover).get(hid)
    if not row:
        raise HTTPException(404, "We could not find that handover.")
    if row.to_host_id != p.get("sub", ""):
        raise HTTPException(403, "That handover belongs to another host.")
    if row.accepted_at:
        return {"ok": True, "already": True}
    if body.get("rules_accepted") is not True:
        raise HTTPException(400, "Tick every handover rule before accepting.")
    row.accepted_at = _naive(datetime.now(timezone.utc))
    if row.from_shift_id:
        shift = db.query(Shift).get(row.from_shift_id)
        if shift:
            shift.status = "handed_over"
            shift.ended_at = row.accepted_at
    audit(db, p.get("sub"), "handover.accept", "handover", row.id, None, {"accepted_at": row.accepted_at.isoformat()}, ip=p.get("ip", ""))
    db.commit()
    return {"ok": True}
