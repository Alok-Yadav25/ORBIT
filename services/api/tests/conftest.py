from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

API_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = Path(__file__).resolve().parents[3]
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))


@pytest.fixture()
def isolated_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "test_orbit.db"
    cache_dir = tmp_path / "cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    monkeypatch.setenv("APP_ENV", "test")
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_file.as_posix()}")
    monkeypatch.setenv("ORBITAL_DATA_CACHE_DIR", str(cache_dir))
    monkeypatch.setenv("GROQ_ENABLED", "false")
    monkeypatch.setenv("GROQ_API_KEY", "")
    monkeypatch.setenv("ORBIT_ADMIN_TOKEN", "test-secret-admin-token")

    from app.core.config import get_settings
    from app.models import entities  # noqa: F401 - register metadata before create_all
    from app.storage.database import Base, get_session_factory, reset_engine

    get_settings.cache_clear()
    engine = reset_engine(f"sqlite:///{db_file.as_posix()}")
    Base.metadata.create_all(bind=engine)
    return {
        "db_file": db_file,
        "cache_dir": cache_dir,
        "session_factory": get_session_factory(),
        "settings": get_settings(),
    }


@pytest.fixture()
def seeded_client(isolated_env):
    from app.ingestion.service import ingest_fixture_dataset
    from app.main import app

    with isolated_env["session_factory"]() as db:
        ingest_fixture_dataset(db, isolated_env["settings"])

    with TestClient(app) as client:
        yield client
