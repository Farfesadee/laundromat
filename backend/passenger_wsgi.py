"""WSGI entry point for cPanel's Setup Python App.

cPanel Passenger is WSGI only, while FastAPI is ASGI. a2wsgi bridges the two
for normal HTTP requests. WebSockets are not available through this bridge,
so the frontend uses its polling fallback. The grace-period scheduler is run
by cPanel Cron instead of an in-process thread.

Passenger imports this module and looks for `application`.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent
os.chdir(ROOT)
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

# Load production values from the app root before importing settings.
load_dotenv(ROOT / ".env")

from a2wsgi import ASGIMiddleware  # noqa: E402

# The database is created once from the cPanel terminal with
# `python -m app.scripts.seed`. Do not run DDL here: every Passenger worker
# imports this module, and concurrent CREATE INDEX calls corrupt SQLite's
# schema with errors such as "index already exists".
from app.main import app  # noqa: E402

application = ASGIMiddleware(app)
