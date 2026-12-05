"""Operational capabilities that an owner can grant to individual staff.

Owners, super admins and managers always have every capability. Staff accounts
start with none and are granted access explicitly from the admin console. The
catalogue is the single source of truth for ids, labels and descriptions used
by both the API and the admin UI.
"""
from __future__ import annotations

from sqlalchemy.orm import Session

from app.core.constants import ROLE_MANAGER, ROLE_OWNER, ROLE_STAFF, ROLE_SUPER_ADMIN
from app.models import StaffPermission, User

CAP_QUEUE_MANAGE = "queue.manage"
CAP_WASH_MOVE = "wash.move"
CAP_WASH_REMOVE = "wash.remove"
CAP_CHECKIN_MANAGE = "checkin.manage"
CAP_ORDERS_CREATE = "orders.create"
CAP_ORDERS_COMPLETE = "orders.complete"
CAP_POS_SELL = "pos.sell"
CAP_PAYMENTS_COLLECT = "payments.collect"

CAPABILITY_CATALOG = (
    {
        "id": CAP_QUEUE_MANAGE,
        "label": "Run the queue",
        "description": "Start washes, move loads to the dryer, mark ready, collect, and skip.",
    },
    {
        "id": CAP_WASH_MOVE,
        "label": "Move a wash",
        "description": "Move a wash between stages or machines, with a recorded reason.",
    },
    {
        "id": CAP_WASH_REMOVE,
        "label": "Remove a wash",
        "description": "Take a wash out of the shop, with a recorded reason.",
    },
    {
        "id": CAP_CHECKIN_MANAGE,
        "label": "Check customers in",
        "description": "Register walk-in customers and check them in for their wash.",
    },
    {
        "id": CAP_ORDERS_CREATE,
        "label": "Create orders",
        "description": "Create wash orders for customers at the counter.",
    },
    {
        "id": CAP_ORDERS_COMPLETE,
        "label": "Complete orders",
        "description": "Close an order once every wash has been collected.",
    },
    {
        "id": CAP_POS_SELL,
        "label": "Sell products",
        "description": "Sell coffee, latte, espresso, drinks, and other catalogue items.",
    },
    {
        "id": CAP_PAYMENTS_COLLECT,
        "label": "Record payments",
        "description": "Take cash, transfer, or card terminal payments and push balances.",
    },
)

ALL_CAPABILITIES = tuple(item["id"] for item in CAPABILITY_CATALOG)
CAPABILITY_IDS = frozenset(ALL_CAPABILITIES)
FULL_ACCESS_ROLES = frozenset((ROLE_MANAGER, ROLE_OWNER, ROLE_SUPER_ADMIN))


def normalize_capabilities(values) -> list[str]:
    """Keep known ids only, in catalogue order, without duplicates."""
    if not isinstance(values, (list, tuple, set)):
        return []
    wanted = {str(value) for value in values}
    return [cap for cap in ALL_CAPABILITIES if cap in wanted]


def granted_capabilities(db: Session, user_id: str) -> list[str]:
    rows = (
        db.query(StaffPermission)
        .filter(StaffPermission.user_id == user_id)
        .all()
    )
    return normalize_capabilities([row.capability for row in rows])


def effective_capabilities(db: Session, user: User | None) -> list[str]:
    if user is None:
        return []
    if user.role in FULL_ACCESS_ROLES:
        return list(ALL_CAPABILITIES)
    if user.role != ROLE_STAFF:
        return []
    return granted_capabilities(db, user.id)


def has_capability(db: Session, user_id: str, capability: str) -> bool:
    if capability not in CAPABILITY_IDS:
        return False
    return (
        db.query(StaffPermission.id)
        .filter(
            StaffPermission.user_id == user_id,
            StaffPermission.capability == capability,
        )
        .first()
        is not None
    )


def set_capabilities(
    db: Session,
    user_id: str,
    values,
    granted_by: str = "",
) -> list[str]:
    """Replace a staff member's grants. Returns the normalized result."""
    wanted = normalize_capabilities(values)
    db.query(StaffPermission).filter(StaffPermission.user_id == user_id).delete()
    for capability in wanted:
        db.add(
            StaffPermission(
                user_id=user_id,
                capability=capability,
                granted_by=granted_by,
            )
        )
    return wanted
