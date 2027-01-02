"""Sync SQLAlchemy engine (SQLite by default, Postgres via DATABASE_URL)."""
from __future__ import annotations
import os
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker, declarative_base

from app.core.config import settings

url = settings.DATABASE_URL
# Allow running from repo root or backend/ : normalise sqlite relative path to backend/
if url.startswith("sqlite") and not url.startswith("sqlite:////"):
    # sqlite:///./laundromat.db -> place next to backend/
    db_file = url.split("sqlite:///")[-1]
    if not os.path.isabs(db_file):
        here = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
        # here == backend/
        url = f"sqlite:///{os.path.join(here, os.path.basename(db_file))}"

connect_args = {"check_same_thread": False} if url.startswith("sqlite") else {}
engine = create_engine(url, connect_args=connect_args, future=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)
Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

# Columns added after the first release. create_all() creates new tables but
# never changes an existing one, so add each missing column explicitly.
_ORDER_COLUMNS = {
    "loyalty_washes": "INTEGER DEFAULT 0",
    "loyalty_kobo": "BIGINT DEFAULT 0",
    "promo_kobo": "BIGINT DEFAULT 0",
    "promo_id": "VARCHAR",
    "fee_kobo": "BIGINT DEFAULT 0",
}

_SERVICE_COLUMNS = {
    "washes": "INTEGER DEFAULT 1",
}

_CUSTOMER_COLUMNS = {
    "marketing_opt_in": "BOOLEAN DEFAULT FALSE",
}

_WASH_UNIT_COLUMNS = {
    "missed_at": "TIMESTAMP",
}


def _table_columns(conn, table: str) -> set[str]:
    if url.startswith("sqlite"):
        return {row[1] for row in conn.execute(text(f"PRAGMA table_info({table})"))}
    return {
        row[0]
        for row in conn.execute(
            text(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_schema = 'public' AND table_name = :table"
            ),
            {"table": table},
        )
    }


def _migrate_order_columns() -> None:
    with engine.begin() as conn:
        existing = _table_columns(conn, "orders")
        for name, definition in _ORDER_COLUMNS.items():
            if existing and name not in existing:
                conn.execute(text(f"ALTER TABLE orders ADD COLUMN {name} {definition}"))
        service_cols = _table_columns(conn, "services")
        for name, definition in _SERVICE_COLUMNS.items():
            if service_cols and name not in service_cols:
                conn.execute(text(f"ALTER TABLE services ADD COLUMN {name} {definition}"))
        customer_cols = _table_columns(conn, "customers")
        for name, definition in _CUSTOMER_COLUMNS.items():
            if customer_cols and name not in customer_cols:
                conn.execute(text(f"ALTER TABLE customers ADD COLUMN {name} {definition}"))
        unit_cols = _table_columns(conn, "wash_units")
        for name, definition in _WASH_UNIT_COLUMNS.items():
            if unit_cols and name not in unit_cols:
                conn.execute(text(f"ALTER TABLE wash_units ADD COLUMN {name} {definition}"))


def init_db():
    import app.models  # noqa: F401  (register tables)
    Base.metadata.create_all(bind=engine)
    _migrate_order_columns()
