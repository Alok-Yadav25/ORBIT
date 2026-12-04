"""Migrate and seed only the temporary database selected by the Playwright harness."""
from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services/api"))

from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from app.core.config import get_settings  # noqa: E402
from app.ingestion.service import ingest_fixture_dataset  # noqa: E402
from app.storage.database import get_session_factory  # noqa: E402

selected_database = os.environ.get("ORBIT_E2E_DATABASE")
if not selected_database or os.environ.get("APP_ENV") != "test" or selected_database != os.environ.get("DATABASE_URL"):
    raise RuntimeError("E2E seeding requires an explicitly selected temporary database.")

cfg = Config(str(ROOT / "services/api/alembic.ini"))
cfg.set_main_option("script_location", str(ROOT / "services/api/migrations"))
command.upgrade(cfg, "head")
with get_session_factory()() as db:
    ingest_fixture_dataset(db, get_settings())
