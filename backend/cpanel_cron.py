"""Run the grace-period check from a cPanel Cron Job.

Example cron command (replace the virtualenv path with the one cPanel shows):

    * * * * * /home/USER/virtualenv/laundromat-api/3.12/bin/python \
      /home/USER/laundromat-api/cpanel_cron.py \
      >> /home/USER/laundromat-api/cron.log 2>&1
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

load_dotenv(ROOT / ".env")

from app.workers.jobs import check_grace_periods  # noqa: E402


if __name__ == "__main__":
    print(check_grace_periods())
