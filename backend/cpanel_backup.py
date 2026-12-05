"""Make a consistent SQLite backup for a cPanel deployment.

Run manually from the cPanel terminal, or add it to a daily Cron Job:

    python /home/USER/laundromat-api/cpanel_backup.py

The script uses SQLite's online backup API, so it is safe while the site is
serving requests. Backups are written to the `backups` folder beside the app.
"""
from __future__ import annotations

import os
import sqlite3
import sys
from datetime import datetime
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT / ".env")

url = (os.getenv("DATABASE_URL") or "").strip()
prefix = "sqlite:///"
if not url.startswith(prefix):
    print("cpanel_backup.py only supports a SQLite DATABASE_URL.", file=sys.stderr)
    sys.exit(2)

raw = url[len(prefix):]
db_path = Path(raw)
if not db_path.is_absolute():
    db_path = ROOT / db_path
if not db_path.exists():
    print(f"Database not found: {db_path}", file=sys.stderr)
    sys.exit(1)

out_dir = ROOT / "backups"
out_dir.mkdir(parents=True, exist_ok=True)
out_path = out_dir / f"laundromat-{datetime.now():%Y%m%d-%H%M%S}.db"

source = sqlite3.connect(db_path)
try:
    target = sqlite3.connect(out_path)
    try:
        source.backup(target)
    finally:
        target.close()
finally:
    source.close()

print(out_path)
