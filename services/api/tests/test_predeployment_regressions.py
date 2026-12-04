from __future__ import annotations

import asyncio
from io import BytesIO

import pytest
from fastapi import HTTPException, UploadFile

from app.core.config import Settings, get_settings


@pytest.mark.parametrize("payload", [b"null", b"42", b'"text"', b'{"records":null}', b'{"records":{}}'])
def test_malformed_json_uploads_return_validation_errors(seeded_client, payload):
    response = seeded_client.post(
        "/api/v1/data/upload", files={"file": ("bad.json", payload, "application/json")}
    )
    assert response.status_code == 422


@pytest.mark.parametrize("raw", ["<cdm><broken>", "<cdm/>" + "x" * 20])
def test_malformed_cdm_xml_returns_validation_error(seeded_client, raw):
    response = seeded_client.post("/api/v1/conjunctions/cdm/analyze", json={"raw_text": raw})
    assert response.status_code == 422


def test_upload_read_stops_at_size_limit():
    from app.api.routes import _read_bounded_upload

    stream = BytesIO(b"x" * 10_000)
    upload = UploadFile(file=stream, filename="large.csv")
    with pytest.raises(HTTPException) as exc:
        asyncio.run(_read_bounded_upload(upload, 1024))
    assert exc.value.status_code == 413
    assert stream.tell() == 1025


def test_hosted_catalog_import_requires_admin_even_in_public_mode(seeded_client, monkeypatch):
    from app.main import app

    settings = Settings(app_env="production", allow_public_deployment=True, orbit_admin_token="secret")
    app.dependency_overrides[get_settings] = lambda: settings
    try:
        denied = seeded_client.post("/api/v1/data/upload", files={"file": ("bad.json", b"null")})
        assert denied.status_code == 401
        accepted_auth = seeded_client.post(
            "/api/v1/data/upload", files={"file": ("bad.json", b"null")},
            headers={"X-ORBIT-Admin-Token": "secret"},
        )
        assert accepted_auth.status_code == 422
    finally:
        app.dependency_overrides.clear()


def test_browser_workspaces_cannot_read_overwrite_or_delete_each_other(seeded_client):
    a = {"X-ORBIT-Workspace-Token": "a" * 64}
    b = {"X-ORBIT-Workspace-Token": "b" * 64}
    for headers, notes in [(a, "Workspace A"), (b, "Workspace B")]:
        response = seeded_client.post(
            "/api/v1/watchlists", headers=headers,
            json={"norad_cat_id": 25544, "notes": notes},
        )
        assert response.status_code == 201
    assert seeded_client.get("/api/v1/watchlists", headers=a).json()["items"][0]["notes"] == "Workspace A"
    assert seeded_client.get("/api/v1/watchlists", headers=b).json()["items"][0]["notes"] == "Workspace B"
    assert seeded_client.get("/api/v1/watchlists").json()["items"] == []
    seeded_client.delete("/api/v1/watchlists/25544", headers=a)
    assert len(seeded_client.get("/api/v1/watchlists", headers=b).json()["items"]) == 1
    for headers, theme in [(a, "light"), (b, "dark")]:
        assert seeded_client.put("/api/v1/settings", headers=headers, json={"theme": theme}).status_code == 200
    assert seeded_client.get("/api/v1/settings", headers=a).json()["preferences"]["theme"] == "light"
    assert seeded_client.get("/api/v1/settings", headers=b).json()["preferences"]["theme"] == "dark"
    assert seeded_client.get("/api/v1/settings").json()["preferences"] == {}


@pytest.mark.parametrize("url", ["postgres://user:secret@db/orbit", "postgresql://user:secret@db/orbit"])
def test_postgresql_connection_strings_select_installed_psycopg_driver(url):
    settings = Settings(database_url=url)
    assert settings.resolved_database_url == "postgresql+psycopg://user:secret@db/orbit"


def test_cdm_form_enforces_same_radius_bounds_as_json(seeded_client):
    response = seeded_client.post(
        "/api/v1/conjunctions/cdm/upload", files={"file": ("input.xml", b"<cdm/>")},
        data={"hard_body_radius_m": "-20"},
    )
    assert response.status_code == 422


def test_orbital_deduplication_preserves_updated_derivatives():
    import csv

    from app.core.config import REPO_ROOT
    from app.ingestion.parsers import validate_and_normalize_omm_row

    with (REPO_ROOT / "fixtures/orbital-elements/curated_omm_sample.csv").open() as handle:
        row = next(csv.DictReader(handle))
    before = validate_and_normalize_omm_row(row)
    after = validate_and_normalize_omm_row({**row, "MEAN_MOTION_DOT": "0.000987654"})
    assert before["record_hash"] != after["record_hash"]


def test_provider_stream_halts_before_caching_oversized_payload(isolated_env, monkeypatch):
    import httpx

    from app.models.entities import SourceRefreshState
    from app.providers import celestrak

    original_client = httpx.AsyncClient
    transport = httpx.MockTransport(lambda request: httpx.Response(200, content=b"x" * 2048))
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kwargs: original_client(transport=transport, **kwargs))
    monkeypatch.setattr(celestrak, "MAX_DOWNLOAD_BYTES", 1024)
    with isolated_env["session_factory"]() as db:
        with pytest.raises(celestrak.ProviderPolicyError, match="maximum allowed"):
            asyncio.run(celestrak.fetch_celestrak_csv(
                db, isolated_env["settings"], "celestrak_gp:stations",
                "https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=csv", "oversized.csv", 2,
            ))
        assert db.get(SourceRefreshState, "celestrak_gp:stations").automation_halted
    assert not (isolated_env["cache_dir"] / "oversized.csv").exists()


def test_report_exports_escape_uploaded_labels(seeded_client, isolated_env):
    import csv
    import io

    from app.reports.generator import build_report_payload, render_report_bytes

    with isolated_env["session_factory"]() as db:
        payload = build_report_payload(db, "object_profile", norad_cat_id=25544)
        payload["snapshot"]["label"] = '<img src="file:///no-such-image"/> & Snapshot'
        data, _, _ = render_report_bytes(db, payload, "pdf")
        assert data.startswith(b"%PDF-")
        payload["snapshot"]["label"] = '=HYPERLINK("https://example.invalid")'
        data, _, _ = render_report_bytes(db, payload, "csv")
        row = next(row for row in csv.reader(io.StringIO(data.decode())) if row[:2] == ["Snapshot", "Label"])
        assert row[2].startswith("'=")


def test_json_body_limit_covers_declared_and_chunked_requests(seeded_client):
    raw = b'{"question":"' + b"x" * (1024 * 1024) + b'"}'
    declared = seeded_client.post("/api/v1/assistant/chat", content=raw, headers={"Content-Type": "application/json"})
    assert declared.status_code == 413
    chunked = seeded_client.post(
        "/api/v1/assistant/chat", content=iter([raw[:512], raw[512:]]),
        headers={"Content-Type": "application/json"},
    )
    assert chunked.status_code == 413


def test_fixture_catalog_preserves_actual_station_group(seeded_client):
    response = seeded_client.get("/api/v1/catalog?group=stations")
    assert response.status_code == 200
    assert any(item["noradCatId"] == 25544 for item in response.json()["items"])
    assert all(item["classification"] == "SPACE_STATION" for item in response.json()["items"])


def test_proxy_rate_limit_key_ignores_spoofed_leftmost_address():
    from starlette.requests import Request

    from app.core.security import extract_rate_limit_key

    request = Request({
        "type": "http", "client": ("127.0.0.1", 80),
        "headers": [(b"x-forwarded-for", b"1.1.1.1, 8.8.8.8, 10.0.0.1")],
    })
    assert extract_rate_limit_key(request, Settings(allow_public_deployment=True)) == "8.8.8.8"


def test_sqlite_api_dates_keep_explicit_utc_offsets(seeded_client):
    from datetime import datetime

    seeded_client.post("/api/v1/watchlists", json={"norad_cat_id": 25544})
    timestamp = seeded_client.get("/api/v1/watchlists").json()["items"][0]["created_at"]
    assert datetime.fromisoformat(timestamp).utcoffset().total_seconds() == 0
    snapshots = seeded_client.get("/api/v1/data/snapshots").json()["snapshots"]
    assert datetime.fromisoformat(snapshots[0]["source_updated_at"]).utcoffset().total_seconds() == 0
    report = seeded_client.post(
        "/api/v1/reports/generate", json={"report_type": "object_profile", "norad_cat_id": 25544, "export_format": "json"},
    ).json()
    assert datetime.fromisoformat(report["selected_object"]["epoch_utc"]).utcoffset().total_seconds() == 0


def test_snapshot_comparison_does_not_invent_historical_metadata_counts(seeded_client):
    snapshots = seeded_client.get("/api/v1/data/snapshots").json()["snapshots"]
    response = seeded_client.post("/api/v1/snapshots/compare", json={
        "snapshot_a_id": snapshots[-1]["id"], "snapshot_b_id": snapshots[0]["id"],
    })
    assert response.status_code == 200
    assert response.json()["summary"]["classification_changes_count"] is None
    assert response.json()["classification_changes_available"] is False


def test_postgresql_migration_sql_protects_browser_workspaces(monkeypatch):
    import io
    from pathlib import Path

    from alembic import command
    from alembic.config import Config

    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://orbit:placeholder@localhost/orbit")
    get_settings.cache_clear()
    api_dir = Path(__file__).resolve().parents[1]
    output = io.StringIO()
    cfg = Config(str(api_dir / "alembic.ini"), output_buffer=output)
    cfg.set_main_option("script_location", str(api_dir / "migrations"))
    try:
        command.upgrade(cfg, "head", sql=True)
    finally:
        get_settings.cache_clear()
    sql = output.getvalue()
    assert 'ALTER TABLE public."watchlists" ENABLE ROW LEVEL SECURITY' in sql
    assert 'ALTER TABLE public."application_settings" ENABLE ROW LEVEL SECURITY' in sql
    assert 'REVOKE ALL ON TABLE public."watchlists" FROM anon' in sql


def test_production_startup_requires_alembic_migrations(isolated_env, monkeypatch):
    from fastapi.testclient import TestClient

    from app import main

    monkeypatch.setattr(main, "settings", Settings(app_env="production"))
    with pytest.raises(RuntimeError, match="migrations are missing or outdated"), TestClient(main.app):
        pass
