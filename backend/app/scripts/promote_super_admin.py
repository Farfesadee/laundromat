"""Promote an existing team account to super admin.

Use this once to establish the first super admin. It never creates an account
and never changes a password, so there is no new credential to leak. Further
super admins can then be created from the console by an existing super admin.

    SUPER_ADMIN_EMAIL=you@example.com python -m app.scripts.promote_super_admin
"""
from __future__ import annotations

import os
import sys

from app.core.constants import ROLE_SUPER_ADMIN
from app.core.database import SessionLocal, init_db
from app.core.deps import audit
from app.models import User


def main() -> int:
    email = (os.getenv("SUPER_ADMIN_EMAIL") or "").strip().lower()
    if not email:
        print("SUPER_ADMIN_EMAIL is required", file=sys.stderr)
        return 2

    init_db()
    db = SessionLocal()
    try:
        user = db.query(User).filter(User.email == email).first()
        if not user:
            print(f"No team account exists for {email}", file=sys.stderr)
            return 1
        if user.role == ROLE_SUPER_ADMIN:
            print(f"{email} is already a super admin")
            return 0
        before = {"role": user.role, "active": user.is_active}
        user.role = ROLE_SUPER_ADMIN
        user.is_active = True
        audit(
            db,
            None,
            "user.role.promote",
            "user",
            user.id,
            before,
            {"role": user.role, "active": user.is_active},
            reason="Bootstrap super admin",
        )
        db.commit()
        print(f"{email} promoted from {before['role']} to {ROLE_SUPER_ADMIN}")
        print("Reload the console or sign in again before the new role appears in the interface.")
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
