"""POS payments, real Paystack initialize/verify/webhook, refunds.

Money is always integer kobo. Cards are only offered when a real
PAYSTACK_SECRET_KEY is configured; otherwise the store takes payment
in person and no fake checkout URL is ever produced.
"""
from __future__ import annotations
import uuid
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from sqlalchemy import func
from sqlalchemy.orm import Session

import httpx

from app.core.database import get_db
from app.core.deps import require_capability, require_role, get_current_principal, audit
from app.core.capabilities import CAP_PAYMENTS_COLLECT
from app.core import security as sec
from app.core.config import settings
from app.core.email import order_email
from app.models import Customer, Order, OrderItem, Payment, Service, WashUnit
from app.queue.service import recompute

router = APIRouter(tags=["payments"])

PAYSTACK_API = "https://api.paystack.co"
PAYSTACK_TIMEOUT = 20.0
PAYSTACK_FEE_RATE = 0.015


def _paystack_key() -> str:
    """Return a usable secret key, or an empty string when not configured."""
    if not settings.paystack_configured:
        return ""
    return (settings.PAYSTACK_SECRET_KEY or "").strip()


def _order_for(db: Session, oid: str, principal: dict) -> Order:
    o = db.query(Order).get(oid)
    if not o:
        raise HTTPException(404, "We could not find that order. It may have been removed.")
    if principal.get("role") == "customer" and o.customer_id != principal.get("sub"):
        raise HTTPException(403, "This order belongs to another customer.")
    return o


def _washes_for(db: Session, o: Order) -> int:
    """Return the number of wash units an order should add to the queue.

    Retail orders contain products only and must never create a wash unit.
    Wash and drop-off orders always have an OrderItem for the self-service
    wash service, so the stored quantity is the source of truth.
    """
    if o.type == "retail":
        return 0
    rows = (
        db.query(OrderItem, Service)
        .join(Service, OrderItem.service_id == Service.id)
        .filter(OrderItem.order_id == o.id, Service.kind.in_(("self_service_wash", "dropoff_wash")))
        .all()
    )
    return sum(int(item.qty) * int(service.washes or 1) for item, service in rows)


def _ensure_wash_units(db: Session, o: Order) -> bool:
    """Open the queue for a paid wash order, once. Retail orders return False."""
    washes_n = _washes_for(db, o)
    if washes_n <= 0:
        return False
    if db.query(WashUnit).filter(WashUnit.order_id == o.id).count() > 0:
        return False
    mx = db.query(func.max(WashUnit.queue_seq)).scalar() or 0
    for i in range(washes_n):
        db.add(WashUnit(order_id=o.id, unit_no=f"{o.order_no}-{i + 1}",
                        queue_seq=int(mx) + 1 + i, status="queued"))
    return True


def _apply_success(
    db: Session, o: Order, reference: str, amount: int, metadata: dict,
    provider: str = "paystack",
) -> bool:
    """Idempotently confirm a payment and open the queue position."""
    if amount != int(o.total):
        raise HTTPException(409, "Amount mismatch. Flagged for refund review.")
    method = "monnify" if provider == "monnify" else "paystack_card"
    pay = db.query(Payment).filter(Payment.paystack_reference == reference).first()
    if pay and pay.status == "confirmed":
        return False
    if pay and pay.order_id != o.id:
        raise HTTPException(409, "Payment reference belongs to another order")
    if pay:
        pay.status = "confirmed"
        pay.amount = amount
        pay.method = method
    else:
        db.add(Payment(store_id=o.store_id, order_id=o.id, method=method,
                       amount=amount, kind="payment", status="confirmed",
                       paystack_reference=reference,
                       fee=int(amount * PAYSTACK_FEE_RATE) if amount else 0))
    o.status = "booked"
    o.payment_status = "paid"
    _ensure_wash_units(db, o)
    audit(db, provider, "payment.confirmed", "order", o.id, None,
          {"reference": reference, "amount": amount})
    db.commit()
    recompute(db)
    return True


PAYMENT_METHODS = ("cash", "transfer", "pos", "paystack_card", "monnify", "card")


def _queue_order_email(background_tasks: BackgroundTasks, db: Session, order: Order) -> None:
    customer = db.query(Customer).get(order.customer_id) if order.customer_id else None
    if customer and customer.email:
        name = customer.preferred_name or customer.first_name or ""
        background_tasks.add_task(
            order_email, customer.email, name, int(order.order_no or 0),
            f"₦{(int(order.total or 0) / 100):,.0f}",
        )


@router.post("/orders/{oid}/payments")
def record_payment(oid: str, body: dict, db: Session = Depends(get_db), p: dict = Depends(require_capability(CAP_PAYMENTS_COLLECT))):
    o = db.query(Order).get(oid)
    if not o:
        raise HTTPException(404, "We could not find that order. It may have been removed.")
    if o.status in ("cancelled", "expired"):
        raise HTTPException(409, "That order is closed. Payments cannot be recorded against it.")
    try:
        amount = int(body.get("amount", 0))
    except (TypeError, ValueError):
        raise HTTPException(400, "Enter a valid payment amount.")
    if amount <= 0:
        raise HTTPException(400, "Enter an amount greater than zero.")
    payments = db.query(Payment).filter(Payment.order_id == oid).all()
    paid = sum(x.amount for x in payments if x.kind == "payment" and x.status == "confirmed")
    paid -= sum(x.amount for x in payments if x.kind == "refund" and x.status == "confirmed")
    balance = max(0, int(o.total) - paid)
    if balance <= 0:
        raise HTTPException(409, "This order is already paid in full.")
    if amount > balance:
        raise HTTPException(400, f"That is more than the {balance // 100:,} naira balance on this order.")
    method = (body.get("method") or "cash").strip().lower()
    if method not in PAYMENT_METHODS:
        raise HTTPException(400, "Choose cash, transfer, POS, or card.")
    pay = Payment(store_id=o.store_id, order_id=oid, method=method, amount=amount, kind="payment",
                  status="confirmed", paystack_reference=body.get("paystack_reference"),
                  bank=(body.get("bank") or "").strip()[:40],
                  recorded_by=p.get("sub", ""))
    db.add(pay)
    db.flush()
    paid += amount
    o.payment_status = "paid" if paid >= o.total else ("partial" if paid > 0 else "unpaid")
    opened = False
    if o.payment_status == "paid" and o.status == "pending_payment":
        o.status = "booked"
        opened = _ensure_wash_units(db, o)
    audit(db, p.get("sub"), "payment.record", "order", oid, None,
          {"method": pay.method, "amount": amount, "payment_status": o.payment_status},
          body.get("reason", ""), p.get("ip", ""))
    db.commit()
    if opened:
        recompute(db)
    return {"ok": True, "payment_status": o.payment_status, "balance": max(0, int(o.total) - paid)}


@router.post("/payments/paystack/initialize")
def paystack_init(body: dict, db: Session = Depends(get_db), p: dict = Depends(get_current_principal)):
    key = _paystack_key()
    if not key:
        raise HTTPException(503, "Card payments are not available right now. Choose pay in store.")
    o = _order_for(db, body.get("order_id", ""), p)
    if o.status == "cancelled":
        raise HTTPException(409, "This order has been cancelled. Please start a new booking.")
    if o.payment_status == "paid":
        raise HTTPException(409, "This order is already paid. You can track it from My washes.")
    if int(o.total) <= 0:
        raise HTTPException(400, "This order has no total to charge. Please add an item first.")

    customer = db.query(Customer).get(o.customer_id)
    email = (body.get("email") or (customer.email if customer else "") or "").strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(400, "Enter a valid email address to pay by card.")
    if customer and not customer.email:
        customer.email = email
        db.commit()

    reference = f"LMT-{o.order_no}-{uuid.uuid4().hex[:10]}"
    db.add(Payment(store_id=o.store_id, order_id=o.id, method="paystack_card",
                   amount=int(o.total), kind="payment", status="pending",
                   paystack_reference=reference))
    db.commit()

    payload = {
        "email": email,
        "amount": int(o.total),
        "currency": "NGN",
        "reference": reference,
        "callback_url": settings.PAYSTACK_CALLBACK_URL,
        "metadata": {"order_id": o.id, "order_no": o.order_no,
                     "washes": _washes_for(db, o)},
    }
    try:
        with httpx.Client(timeout=PAYSTACK_TIMEOUT) as client:
            res = client.post(f"{PAYSTACK_API}/transaction/initialize",
                              json=payload, headers={"Authorization": f"Bearer {key}"})
        data = res.json()
    except (httpx.HTTPError, ValueError):
        _mark_failed(db, reference)
        raise HTTPException(502, "We could not reach the payment provider. Please try again.")
    if res.status_code >= 400 or not data.get("status"):
        _mark_failed(db, reference)
        raise HTTPException(502, "We could not start card payment. Please try another method.")
    auth = (data.get("data") or {}).get("authorization_url")
    if not auth:
        _mark_failed(db, reference)
        raise HTTPException(502, "We could not start card payment. Please try another method.")
    return {"authorization_url": auth, "reference": reference, "amount": int(o.total), "email": email}


def _mark_failed(db: Session, reference: str) -> None:
    pay = db.query(Payment).filter(Payment.paystack_reference == reference).first()
    if pay:
        pay.status = "failed"
        db.commit()


@router.get("/payments/paystack/verify")
def paystack_verify(
    background_tasks: BackgroundTasks,
    reference: str = Query(..., min_length=6),
    db: Session = Depends(get_db),
):
    """Verify a callback reference directly with Paystack. Safe to call twice."""
    key = _paystack_key()
    if not key:
        raise HTTPException(503, "Card payments are not available right now. Choose pay in store.")
    pay = db.query(Payment).filter(Payment.paystack_reference == reference).first()
    if not pay:
        raise HTTPException(404, "We could not find that payment.")
    o = db.query(Order).get(pay.order_id)
    if not o:
        raise HTTPException(404, "We could not find that order. It may have been removed.")
    try:
        with httpx.Client(timeout=PAYSTACK_TIMEOUT) as client:
            res = client.get(f"{PAYSTACK_API}/transaction/verify/{reference}",
                             headers={"Authorization": f"Bearer {key}"})
        data = res.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(502, "We could not reach the payment provider. Please try again.")
    if res.status_code >= 400 or not data.get("status"):
        raise HTTPException(502, "We could not verify that payment. Please try again or pay in store.")
    tx = data.get("data") or {}
    if tx.get("status") != "success":
        return {"ok": False, "payment_status": tx.get("status") or "pending",
                "order_id": o.id, "order_no": o.order_no}
    changed = _apply_success(db, o, reference, int(tx.get("amount") or 0), tx.get("metadata") or {})
    if changed:
        _queue_order_email(background_tasks, db, o)
    return {"ok": True, "order_id": o.id, "order_no": o.order_no,
            "order_type": o.type, "status": o.status, "payment_status": o.payment_status}


@router.post("/webhooks/paystack")
async def paystack_webhook(
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    key = _paystack_key()
    if not key:
        raise HTTPException(503, "Card payments are not available right now. Choose pay in store.")
    raw = await request.body()
    sig = request.headers.get("x-paystack-signature")
    if not sec.verify_paystack_signature(raw, sig):
        raise HTTPException(401, "Bad signature")
    try:
        event = await request.json()
    except Exception:
        raise HTTPException(400, "Bad JSON")
    data = event.get("data", {})
    reference = data.get("reference", "")
    amount = int(data.get("amount", 0))
    if event.get("event") != "charge.success":
        return {"ok": True, "ignored": True}
    if data.get("status") not in (None, "success"):
        return {"ok": True, "ignored": True}
    if not reference:
        raise HTTPException(400, "Missing reference")

    oid = (data.get("metadata") or {}).get("order_id")
    o = db.query(Order).get(oid) if oid else None
    if not o:
        pay = db.query(Payment).filter(Payment.paystack_reference == reference).first()
        o = db.query(Order).get(pay.order_id) if pay else None
    if not o:
        raise HTTPException(404, "We could not find the order for that payment.")

    changed = _apply_success(db, o, reference, amount, data.get("metadata") or {})
    if changed:
        _queue_order_email(background_tasks, db, o)
    return {"ok": True, "duplicate": not changed}


MONNIFY_SUCCESS_EVENTS = {"SUCCESSFUL_TRANSACTION", "COMPLETED_TRANSACTION", "PAYMENT_COMPLETED"}


def _monnify_access_token() -> str:
    """Authenticate with Monnify using Basic auth (API key as user, secret as password)."""
    import base64
    creds = base64.b64encode(
        f"{settings.MONNIFY_API_KEY}:{settings.MONNIFY_SECRET_KEY}".encode()
    ).decode()
    with httpx.Client(timeout=PAYSTACK_TIMEOUT) as client:
        res = client.post(
            f"{settings.MONNIFY_BASE_URL}/api/v1/auth/login",
            headers={"Authorization": f"Basic {creds}"},
        )
        res.raise_for_status()
        body = res.json()
    token = ((body.get("responseBody") or {}).get("accessToken") or "")
    if not token:
        raise HTTPException(502, "Could not authenticate with Monnify.")
    return token


def _monnify_transaction(reference: str) -> dict:
    """Authoritative transaction lookup by our paymentReference (v2 query API)."""
    token = _monnify_access_token()
    with httpx.Client(timeout=PAYSTACK_TIMEOUT) as client:
        res = client.get(
            f"{settings.MONNIFY_BASE_URL}/api/v2/merchant/transactions/query",
            params={"paymentReference": reference},
            headers={"Authorization": f"Bearer {token}"},
        )
    data = res.json() if res.status_code < 400 else {}
    return (data.get("responseBody") or {}) if isinstance(data, dict) else {}


@router.post("/webhooks/monnify")
async def monnify_webhook(
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """Receive Monnify notifications and confirm successful payments.

    Live notifications carry a monnify-signature header (HMAC-SHA512 of the raw
    body using the secret key). Monnify sandbox does not sign notifications.
    """
    raw = await request.body()
    sig = request.headers.get("monnify-signature")
    if sig:
        if not sec.verify_monnify_signature(raw, sig):
            raise HTTPException(401, "Bad signature")
    elif not settings.monnify_sandbox or not settings.monnify_configured:
        raise HTTPException(401, "Missing signature")

    try:
        event = await request.json()
    except Exception:
        raise HTTPException(400, "Bad JSON")
    if not isinstance(event, dict):
        raise HTTPException(400, "Bad JSON")

    event_type = str(event.get("eventType") or "").upper()
    data = event.get("eventData") if isinstance(event.get("eventData"), dict) else {}
    reference = str(data.get("paymentReference") or "")
    audit(
        db, "monnify", "webhook.monnify", "payment", reference or event_type,
        None, {"eventType": event_type, "paymentStatus": data.get("paymentStatus")},
        "Webhook received",
    )

    if event_type not in MONNIFY_SUCCESS_EVENTS:
        db.commit()
        return {"ok": True, "ignored": True, "eventType": event_type}
    if str(data.get("paymentStatus") or "PAID").upper() not in ("PAID", "SUCCESS", "SUCCESSFUL"):
        db.commit()
        return {"ok": True, "ignored": True}
    if not reference:
        raise HTTPException(400, "Missing paymentReference")

    # Live mode: confirm the transaction with Monnify before giving value.
    if not settings.monnify_sandbox:
        tx = _monnify_transaction(reference)
        if str(tx.get("paymentStatus") or "").upper() not in ("PAID", "OVERPAID"):
            db.commit()
            return {"ok": True, "ignored": True, "reason": "not_confirmed_by_monnify"}
        data = {**data, "amountPaid": tx.get("amountPaid", data.get("amountPaid"))}

    pay = db.query(Payment).filter(Payment.paystack_reference == reference).first()
    o = db.query(Order).get(pay.order_id) if pay else None
    if not o:
        db.commit()
        return {"ok": True, "ignored": True, "reason": "unknown_reference"}

    try:
        amount = round(float(data.get("amountPaid") or data.get("amount") or 0) * 100)
    except (TypeError, ValueError):
        amount = 0
    changed = _apply_success(
        db, o, reference, amount,
        {"order_id": o.id, "order_no": o.order_no}, provider="monnify",
    )
    if changed:
        _queue_order_email(background_tasks, db, o)
    return {"ok": True, "duplicate": not changed}


@router.post("/payments/monnify/initialize")
def monnify_init(body: dict, db: Session = Depends(get_db), p: dict = Depends(get_current_principal)):
    if not settings.monnify_checkout_configured:
        raise HTTPException(503, "Monnify payments are not available right now. Choose another method.")
    o = _order_for(db, body.get("order_id", ""), p)
    if o.status == "cancelled":
        raise HTTPException(409, "This order has been cancelled. Please start a new booking.")
    if o.payment_status == "paid":
        raise HTTPException(409, "This order is already paid. You can track it from My washes.")
    if int(o.total) <= 0:
        raise HTTPException(400, "This order has no total to charge. Please add an item first.")

    customer = db.query(Customer).get(o.customer_id)
    email = (body.get("email") or (customer.email if customer else "") or "").strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(400, "Enter a valid email address to pay online.")
    name = (body.get("name") or (customer.preferred_name if customer else "")
            or (customer.first_name if customer else "") or "").strip() or email.split("@")[0]
    if customer and not customer.email:
        customer.email = email
        db.commit()

    reference = f"MNFY-LMT-{o.order_no}-{uuid.uuid4().hex[:10]}"
    db.add(Payment(store_id=o.store_id, order_id=o.id, method="monnify",
                   amount=int(o.total), kind="payment", status="pending",
                   paystack_reference=reference))
    db.commit()

    payload = {
        "amount": int(o.total) / 100,
        "customerName": name,
        "customerEmail": email,
        "paymentReference": reference,
        "paymentDescription": f"SpinEase order {o.order_no}",
        "currencyCode": "NGN",
        "contractCode": settings.MONNIFY_CONTRACT_CODE,
        "redirectUrl": f"{settings.MONNIFY_CALLBACK_URL}?reference={reference}",
        "metadata": {"order_id": o.id, "order_no": o.order_no,
                     "washes": _washes_for(db, o)},
    }
    try:
        token = _monnify_access_token()
        with httpx.Client(timeout=PAYSTACK_TIMEOUT) as client:
            res = client.post(
                f"{settings.MONNIFY_BASE_URL}/api/v1/merchant/transactions/init-transaction",
                json=payload, headers={"Authorization": f"Bearer {token}"},
            )
        data = res.json()
    except (httpx.HTTPError, ValueError):
        _mark_failed(db, reference)
        raise HTTPException(502, "We could not reach the payment provider. Please try again.")
    checkout = ((data.get("responseBody") or {}).get("checkoutUrl") or "")
    if res.status_code >= 400 or not data.get("requestSuccessful") or not checkout:
        _mark_failed(db, reference)
        raise HTTPException(502, "We could not start Monnify payment. Please try another method.")
    return {"authorization_url": checkout, "checkout_url": checkout,
            "reference": reference, "amount": int(o.total), "email": email}


@router.get("/payments/monnify/verify")
def monnify_verify(
    background_tasks: BackgroundTasks,
    reference: str = Query(..., min_length=6),
    db: Session = Depends(get_db),
):
    """Verify a Monnify payment directly with Monnify. Safe to call twice."""
    if not settings.monnify_configured:
        raise HTTPException(503, "Monnify payments are not available right now.")
    pay = db.query(Payment).filter(Payment.paystack_reference == reference).first()
    if not pay:
        raise HTTPException(404, "We could not find that payment.")
    o = db.query(Order).get(pay.order_id)
    if not o:
        raise HTTPException(404, "We could not find that order. It may have been removed.")
    try:
        tx = _monnify_transaction(reference)
    except (httpx.HTTPError, ValueError):
        raise HTTPException(502, "We could not reach the payment provider. Please try again.")
    status = str(tx.get("paymentStatus") or "").upper()
    if status not in ("PAID", "OVERPAID", "SUCCESS", "SUCCESSFUL"):
        return {"ok": False, "payment_status": status or "pending",
                "order_id": o.id, "order_no": o.order_no}
    try:
        amount = round(float(tx.get("amountPaid") or 0) * 100)
    except (TypeError, ValueError):
        amount = 0
    changed = _apply_success(
        db, o, reference, amount, {"order_id": o.id, "order_no": o.order_no},
        provider="monnify",
    )
    if changed:
        _queue_order_email(background_tasks, db, o)
    return {"ok": True, "order_id": o.id, "order_no": o.order_no,
            "order_type": o.type, "status": o.status, "payment_status": o.payment_status}


@router.get("/payments/verify")
def payment_verify(
    background_tasks: BackgroundTasks,
    reference: str = Query(..., min_length=6),
    db: Session = Depends(get_db),
):
    """Verify a callback reference for whichever provider started the payment."""
    if reference == "latest":
        pay = (
            db.query(Payment)
            .filter(Payment.method == "monnify", Payment.status == "pending")
            .order_by(Payment.created_at.desc())
            .first()
        )
        if not pay:
            raise HTTPException(404, "We could not find a pending payment to check.")
        reference = pay.paystack_reference
    pay = db.query(Payment).filter(Payment.paystack_reference == reference).first()
    if not pay:
        raise HTTPException(404, "We could not find that payment.")
    if pay.method == "monnify" or reference.startswith("MNFY-"):
        return monnify_verify(background_tasks, reference, db)
    return paystack_verify(background_tasks, reference, db)


@router.post("/payments/{pid}/refund")
def refund(pid: str, body: dict, db: Session = Depends(get_db), p: dict = Depends(require_role("manager"))):
    orig = db.query(Payment).get(pid)
    if not orig:
        raise HTTPException(404, "We could not find that payment.")
    r = Payment(order_id=orig.order_id, method=orig.method, amount=int(body.get("amount", orig.amount)),
                kind="refund", status="confirmed", recorded_by=p.get("sub", ""))
    db.add(r)
    audit(db, p.get("sub"), "payment.refund", "payment", pid, None, body, body.get("reason", ""))
    db.commit()
    return {"ok": True}
