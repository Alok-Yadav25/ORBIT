"""Initialize local SQLite database with fixture + cached CelesTrak snapshots."""
from __future__ import annotations

import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "services" / "api"))

from sqlalchemy import func, select  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.ingestion.service import (  # noqa: E402
    ingest_fixture_dataset,
    ingest_from_local_cache,
    seed_default_simulation_presets,
)
from app.models.entities import DatasetSnapshot  # noqa: E402
from app.storage.database import Base, get_engine, get_session_factory  # noqa: E402


def main() -> None:
    settings = get_settings()
    engine = get_engine()
    Base.metadata.create_all(bind=engine)
    SessionLocal = get_session_factory()

    with SessionLocal() as db:
        seed_default_simulation_presets(db)
        existing = db.scalar(select(func.count(DatasetSnapshot.id))) or 0
        if existing > 0:
            print(f"Database already contains {existing} snapshot(s); skipping duplicate seed.")
            return

        fixture_snap = ingest_fixture_dataset(db, settings)
        if fixture_snap:
            print(f"Seeded fixture snapshot id={fixture_snap.id} ({fixture_snap.valid_count} objects).")

        cache_snap = ingest_from_local_cache(
            db,
            settings,
            snapshot_label="CelesTrak Public GP Catalog Snapshot",
            is_fixture=False,
        )
        if cache_snap:
            print(f"Ingested local CelesTrak cache snapshot id={cache_snap.id} ({cache_snap.valid_count} objects).")


if __name__ == "__main__":
    main()
