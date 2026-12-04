from __future__ import annotations

import httpx
import pytest
from sqlalchemy import func, select

from app.models.entities import OrbitalElement, SnapshotMembership, SourceRefreshState
from app.providers.celestrak import ProviderPolicyError, fetch_celestrak_csv


def test_snapshot_deduplication_and_catalog_api(seeded_client, isolated_env):
    from app.ingestion.service import ingest_fixture_dataset

    # Re-ingest identical fixture dataset -> orbital_elements count must stay deduplicated
    with isolated_env["session_factory"]() as db:
        elems_before = db.scalar(select(func.count(OrbitalElement.id)))
        ingest_fixture_dataset(db, isolated_env["settings"])
        elems_after = db.scalar(select(func.count(OrbitalElement.id)))
        members_total = db.scalar(select(func.count(SnapshotMembership.snapshot_id)))
        assert elems_before == elems_after
        assert members_total > elems_after

    r_health = seeded_client.get("/api/v1/health")
    assert r_health.status_code == 200
    assert r_health.json()["status"] == "ok"

    # Search 6-digit NORAD object & ISS
    r_cat = seeded_client.get("/api/v1/catalog?q=100057")
    assert r_cat.status_code == 200
    assert r_cat.json()["total"] >= 1

    r_iss = seeded_client.get("/api/v1/catalog/25544")
    assert r_iss.status_code == 200
    assert r_iss.json()["propagated_state"]["valid"] is True

    # Overview & Debris analytics
    r_ov = seeded_client.get("/api/v1/analytics/overview")
    assert r_ov.status_code == 200
    assert r_ov.json()["totals"]["total_objects"] > 100

    r_deb = seeded_client.get("/api/v1/analytics/debris")
    assert r_deb.status_code == 200
    assert r_deb.json()["summary"]["cataloged_debris"] > 0


def test_admin_auth_and_celestrak_policy_halt(seeded_client, isolated_env, monkeypatch: pytest.MonkeyPatch):
    # Admin endpoint without token must fail 401
    r_unauth = seeded_client.post("/api/v1/admin/data/refresh", json={"groups": ["stations"]})
    assert r_unauth.status_code == 401

    # Simulate non-200 HTTP response from CelesTrak -> must halt automated requests
    class MockResponse:
        status_code = 429
        content = b"Rate limit exceeded"

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

    class MockAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        def stream(self, *args, **kwargs):
            return MockResponse()

    monkeypatch.setattr(httpx, "AsyncClient", MockAsyncClient)

    import asyncio

    with isolated_env["session_factory"]() as db:
        with pytest.raises(ProviderPolicyError):
            asyncio.run(
                fetch_celestrak_csv(
                    db=db,
                    settings=isolated_env["settings"],
                    source_key="celestrak_gp:stations",
                    url="https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=csv",
                    cache_filename="stations.csv",
                    min_hours=2.0,
                )
            )
        state = db.get(SourceRefreshState, "celestrak_gp:stations")
        assert state is not None
        assert state.automation_halted is True


def test_watchlist_assistant_upload_snapshot_compare_and_reports(seeded_client):
    # Watchlist CRUD
    r_add = seeded_client.post("/api/v1/watchlists", json={"norad_cat_id": 25544, "notes": "ISS monitor"})
    assert r_add.status_code == 201
    r_list = seeded_client.get("/api/v1/watchlists")
    assert r_list.status_code == 200
    assert len(r_list.json()["items"]) == 1
    r_del = seeded_client.delete("/api/v1/watchlists/25544")
    assert r_del.status_code == 200

    # Snapshot compare between baseline (#1) and curated (#2)
    r_snaps = seeded_client.get("/api/v1/data/snapshots")
    snaps = r_snaps.json()["snapshots"]
    assert len(snaps) >= 2
    r_cmp = seeded_client.post(
        "/api/v1/snapshots/compare",
        json={"snapshot_a_id": snaps[-1]["id"], "snapshot_b_id": snaps[0]["id"]},
    )
    assert r_cmp.status_code == 200
    assert r_cmp.json()["summary"]["changed_elements_count"] > 0

    # Optional AI assistant deterministic grounded fallback (Groq disabled)
    r_ai = seeded_client.post(
        "/api/v1/assistant/chat",
        json={"question": "What is SGP4 and why does close approach not give collision probability?", "norad_cat_id": 25544},
    )
    assert r_ai.status_code == 200
    body = r_ai.json()
    assert body["groq_configured"] is False
    assert "25544" in body["answer"]

    # Report exports (JSON, CSV, PDF)
    for fmt in ["json", "csv", "pdf"]:
        r_rep = seeded_client.post(
            "/api/v1/reports/generate",
            json={"report_type": "catalog_overview", "export_format": fmt, "norad_cat_id": 25544},
        )
        assert r_rep.status_code == 200
        assert len(r_rep.content) > 100


def test_upload_ground_track_compare_and_analytics_endpoints(seeded_client):
    # Valid TLE upload
    tle_bytes = (
        b"0 VANGUARD 1\n"
        b"1 00005U 58002B   00179.78495062  .00000023  00000-0  28098-4 0  4753\n"
        b"2 00005  34.2682 348.7242 1859667 331.7664  19.3264 10.82419157413667\n"
    )
    r_up = seeded_client.post(
        "/api/v1/data/upload",
        files={"file": ("vanguard.tle", tle_bytes, "text/plain")},
        data={"label": "Uploaded Vanguard"},
    )
    assert r_up.status_code == 200
    assert r_up.json()["valid_count"] == 1

    # Invalid/empty upload rejected cleanly with 422
    r_bad = seeded_client.post(
        "/api/v1/data/upload",
        files={"file": ("bad.txt", b"not orbital elements", "text/plain")},
    )
    assert r_bad.status_code == 422

    # Ground-track with observer geometric line-of-sight on default catalog snapshot
    r_gt = seeded_client.post(
        "/api/v1/orbits/ground-track",
        json={
            "norad_cat_id": 25544,
            "duration_minutes": 180,
            "step_seconds": 120,
            "observer_lat_deg": 28.6139,
            "observer_lon_deg": 77.2090,
        },
    )
    assert r_gt.status_code == 200

    # Ground-track on explicitly selected uploaded snapshot (NORAD 00005)
    uploaded_snapshot_id = r_up.json()["snapshot_id"]
    r_gt_up = seeded_client.post(
        "/api/v1/orbits/ground-track",
        json={
            "norad_cat_id": 5,
            "snapshot_id": uploaded_snapshot_id,
            "duration_minutes": 90,
            "step_seconds": 180,
        },
    )
    assert r_gt_up.status_code == 200
    assert r_gt_up.json()["norad_cat_id"] == 5
    assert len(r_gt_up.json()["ground_track_wgs84"]["segments"]) >= 1
    gt_json = r_gt.json()
    assert len(gt_json["ground_track_wgs84"]["segments"]) >= 1
    assert "Not assessable" in gt_json["observer_visibility"]["naked_eye_visibility_status"]

    # Orbit compare & analytics routes
    r_cmp = seeded_client.post("/api/v1/orbits/compare", json={"norad_cat_ids": [25544, 48274]})
    assert r_cmp.status_code == 200
    assert len(r_cmp.json()["objects"]) == 2

    for ep in [
        "/api/v1/analytics/altitudes",
        "/api/v1/analytics/inclinations",
        "/api/v1/analytics/regimes",
        "/api/v1/analytics/data-quality",
        "/api/v1/scenarios",
    ]:
        r = seeded_client.get(ep)
        assert r.status_code == 200, f"Endpoint {ep} failed: {r.text}"
