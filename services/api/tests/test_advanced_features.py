from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient


def test_cdm_parser_covariance_and_without_covariance(seeded_client):
    # Sample CDM with full RTN covariance -> Pc computable
    r_sample = seeded_client.get("/api/v1/conjunctions/cdm/sample")
    assert r_sample.status_code == 200
    data = r_sample.json()["analysis"]
    assert data["covariance_available"] is True
    assert data["collision_probability_2d"] is not None
    assert 0.0 <= data["collision_probability_2d"] <= 1.0
    assert data["combined_3sigma_axes_m"]["sigma_major_m"] > 0

    # CDM without covariance -> never fabricates Pc
    kvn_no_cov = """CCSDS_CDM_VERS = 1.0
TCA = 2026-12-01T14:22:18.000
MISS_DISTANCE = 250.0 [m]
RELATIVE_SPEED = 14100.0 [m/s]
OBJECT = OBJECT1
OBJECT_DESIGNATOR = 25544
OBJECT_NAME = ISS
OBJECT = OBJECT2
OBJECT_DESIGNATOR = 310001
OBJECT_NAME = DEBRIS-A
"""
    r_no_cov = seeded_client.post(
        "/api/v1/conjunctions/cdm/analyze",
        json={"raw_text": kvn_no_cov, "hard_body_radius_m": 15.0},
    )
    assert r_no_cov.status_code == 200
    no_cov_json = r_no_cov.json()
    assert no_cov_json["covariance_available"] is False
    assert no_cov_json["collision_probability_2d"] is None
    assert "not computable" in no_cov_json["collision_probability_status"].lower()


def test_one_vs_catalog_screening_and_passes_and_maneuvers(seeded_client):
    # One-vs-catalog screening for ISS (25544)
    r_screen = seeded_client.post(
        "/api/v1/conjunctions/screen-catalog",
        json={"target_norad_cat_id": 25544, "window_hours": 12.0, "threshold_km": 300.0},
    )
    assert r_screen.status_code == 200
    scr = r_screen.json()
    assert scr["target"]["norad_cat_id"] == 25544
    assert scr["screening_parameters"]["shell_overlap_candidates_checked"] >= 1

    # Multi-day observer pass predictor + ICS export
    r_passes = seeded_client.post(
        "/api/v1/orbits/passes",
        json={
            "norad_cat_id": 25544,
            "observer_lat_deg": 28.6139,
            "observer_lon_deg": 77.2090,
            "days": 2,
            "min_elevation_deg": 5.0,
        },
    )
    assert r_passes.status_code == 200
    assert r_passes.json()["passes_found"] >= 1

    r_ics = seeded_client.post(
        "/api/v1/orbits/passes/ics",
        json={
            "norad_cat_id": 25544,
            "observer_lat_deg": 28.6139,
            "observer_lon_deg": 77.2090,
            "days": 2,
            "min_elevation_deg": 5.0,
        },
    )
    assert r_ics.status_code == 200
    assert "BEGIN:VCALENDAR" in r_ics.text

    # J2 + drag perturbation simulator & Hohmann transfer maneuver planner
    r_sim = seeded_client.post(
        "/api/v1/simulation/orbit",
        json={
            "altitude_km": 550.0,
            "eccentricity": 0.002,
            "inclination_deg": 97.6,
            "include_j2": True,
            "include_drag": True,
        },
    )
    assert r_sim.status_code == 200
    pm = r_sim.json()["perturbation_metrics"]
    assert abs(pm["raan_drift_deg_per_day"] - 0.9856) < 0.25  # Sun-synchronous rate ~ +0.986 deg/day
    assert pm["estimated_sma_decay_m_per_day"] < 0.0

    r_man = seeded_client.post(
        "/api/v1/simulation/maneuver",
        json={"initial_altitude_km": 420.0, "target_altitude_km": 800.0, "inclination_deg": 51.6, "plane_change_deg": 0.0},
    )
    assert r_man.status_code == 200
    man = r_man.json()
    assert 0.15 < man["total_delta_v_km_s"] < 0.30
    assert man["transfer_time_min"] > 40.0

    # Gabbard debris points + PDF vector chart report + scoped watchlist deletion
    r_deb = seeded_client.get("/api/v1/analytics/debris")
    assert r_deb.status_code == 200
    assert "gabbard_points" in r_deb.json()

    r_pdf = seeded_client.post("/api/v1/reports/generate", json={"report_type": "catalog_overview", "export_format": "pdf"})
    assert r_pdf.status_code == 200
    assert r_pdf.content[:4] == b"%PDF"

    seeded_client.post("/api/v1/watchlists", json={"norad_cat_id": 25544, "watchlist_name": "alpha"})
    seeded_client.post("/api/v1/watchlists", json={"norad_cat_id": 25544, "watchlist_name": "beta"})
    r_del = seeded_client.delete("/api/v1/watchlists/25544?watchlist_name=alpha")
    assert r_del.status_code == 200
    assert r_del.json()["deleted"] == 1
    r_rem = seeded_client.get("/api/v1/watchlists?watchlist_name=beta")
    assert len(r_rem.json()["items"]) == 1


def test_retention_pruning_nullifies_child_fks_and_cleans_orphans(isolated_env):
    from sqlalchemy import select

    from app.ingestion.service import enforce_retention_policy, ingest_fixture_dataset
    from app.models.entities import (
        DatasetSnapshot,
        EducationalAnalysisRun,
        GeneratedReport,
        IngestionJob,
        OrbitalElement,
        SnapshotMembership,
        SpaceObject,
    )

    with isolated_env["session_factory"]() as db:
        ingest_fixture_dataset(db, isolated_env["settings"])
        # Add two additional snapshots (3 non-expired total) + 1 expired snapshot referenced by child FKs
        for idx in range(2):
            db.add(
                DatasetSnapshot(
                    snapshot_label=f"Recent Snap {idx}",
                    source_key="celestrak_gp",
                    is_fixture=False,
                    retrieved_at=datetime.now(UTC) - timedelta(days=idx + 1),
                    content_checksum=f"recent-{idx}",
                )
            )
        old_snap = DatasetSnapshot(
            snapshot_label="Expired Snap",
            source_key="celestrak_gp",
            is_fixture=False,
            retrieved_at=datetime.now(UTC) - timedelta(days=45),
            content_checksum="expired-001",
        )
        db.add(old_snap)
        db.flush()

        orphan_obj = db.get(SpaceObject, 99999901) or SpaceObject(norad_cat_id=99999901, object_name="ORPHAN-SAT")
        db.add(orphan_obj)
        orphan_elem = OrbitalElement(
            norad_cat_id=99999901,
            epoch=datetime.now(UTC) - timedelta(days=45),
            mean_motion=15.1,
            eccentricity=0.001,
            inclination_deg=51.6,
            ra_of_asc_node_deg=10.0,
            arg_of_pericenter_deg=20.0,
            mean_anomaly_deg=30.0,
            period_min=95.0,
            semi_major_axis_km=6900.0,
            apogee_km=528.0,
            perigee_km=515.0,
            regime="LEO",
            record_hash="orphan-hash-99999901",
            raw_record_json={"NORAD_CAT_ID": 99999901},
        )
        db.add(orphan_elem)
        db.flush()
        db.add(
            SnapshotMembership(
                snapshot_id=old_snap.id,
                orbital_element_id=orphan_elem.id,
                norad_cat_id=99999901,
                catalog_group="expired-group",
            )
        )
        job = IngestionJob(source_key="celestrak_gp", status="COMPLETED", snapshot_id=old_snap.id)
        run = EducationalAnalysisRun(
            analysis_type="PAIR_CONJUNCTION",
            snapshot_id=old_snap.id,
            parameters_json={"norad_a": 25544},
        )
        rep = GeneratedReport(
            report_type="catalog_overview",
            export_format="json",
            title="Old Report",
            snapshot_id=old_snap.id,
            metadata_json={},
        )
        db.add_all([job, run, rep])
        db.commit()
        old_id, orphan_elem_id, job_id, run_id, rep_id = old_snap.id, orphan_elem.id, job.id, run.id, rep.id

        removed = enforce_retention_policy(db, retention_days=30, min_snapshots_keep=3)
        assert removed == 1
        assert db.get(DatasetSnapshot, old_id) is None
        assert db.get(OrbitalElement, orphan_elem_id) is None
        assert db.get(IngestionJob, job_id).snapshot_id is None
        assert db.get(EducationalAnalysisRun, run_id).snapshot_id is None
        assert db.get(GeneratedReport, rep_id).snapshot_id is None
        # Ensure active fixture elements are still retained
        assert db.scalar(select(OrbitalElement.id).limit(1)) is not None


def test_settings_roundtrip_report_validation_cdm_axes_and_perturbed_sim(seeded_client: TestClient):
    # Settings PUT/GET supports frontend values
    r_put = seeded_client.put(
        "/api/v1/settings",
        json={
            "theme": "light",
            "color_palette": "golden-swarm",
            "time_format": "LOCAL",
            "default_quality": "high",
            "max_visible_objects": 5000,
            "show_graticule": True,
        },
    )
    assert r_put.status_code == 200
    r_get = seeded_client.get("/api/v1/settings")
    assert r_get.status_code == 200
    prefs = r_get.json()["preferences"]
    assert prefs["color_palette"] == "golden-swarm"
    assert prefs["default_quality"] == "high"
    assert prefs["show_graticule"] is True

    # Report generation validates object_profile requires a valid NORAD ID
    r_missing = seeded_client.post("/api/v1/reports/generate", json={"report_type": "object_profile", "export_format": "json"})
    assert r_missing.status_code == 422

    # CDM sample provides oriented principal covariance axes
    r_cdm = seeded_client.get("/api/v1/conjunctions/cdm/sample")
    assert r_cdm.status_code == 200
    assert len(r_cdm.json()["analysis"]["combined_3sigma_principal_axes_rtn"]) == 3

    # J2/Drag simulation visibly perturbs propagated samples vs unperturbed Keplerian run
    base_payload = {
        "altitude_km": 320.0,
        "eccentricity": 0.02,
        "inclination_deg": 53.0,
        "raan_deg": 45.0,
        "arg_perigee_deg": 60.0,
        "include_j2": False,
        "include_drag": False,
    }
    sim_clean = seeded_client.post("/api/v1/simulation/orbit", json=base_payload).json()
    sim_pert = seeded_client.post(
        "/api/v1/simulation/orbit",
        json={**base_payload, "include_j2": True, "include_drag": True},
    ).json()
    assert sim_clean["orbit_samples"][-1]["eci_km"] != sim_pert["orbit_samples"][-1]["eci_km"]

    # Screening metadata exposes deterministic shell totals
    r_scr = seeded_client.post(
        "/api/v1/conjunctions/screen-catalog",
        json={"target_norad_cat_id": 25544, "window_hours": 6.0, "threshold_km": 200.0},
    )
    assert r_scr.status_code == 200
    assert "shell_overlap_total_in_snapshot" in r_scr.json()["screening_parameters"]


def test_security_proxy_guard_budget_and_alembic_schema(tmp_path, monkeypatch):
    from fastapi import HTTPException
    from sqlalchemy import create_engine, inspect
    from starlette.requests import Request

    from app.core.config import Settings
    from app.core.security import (
        enforce_sqlite_db_budget,
        require_admin_access,
        require_public_write_or_admin,
    )

    def _make_req(client_host: str = "127.0.0.1", headers: list[tuple[bytes, bytes]] | None = None) -> Request:
        return Request(
            {
                "type": "http",
                "method": "POST",
                "path": "/api/v1/admin/data/refresh",
                "headers": headers or [],
                "client": (client_host, 12345),
            }
        )

    dev_settings = Settings(app_env="development", orbit_admin_token="", allow_public_deployment=False)
    # Direct localhost allowed in dev
    require_admin_access(request=_make_req("127.0.0.1"), settings=dev_settings)
    # Proxied localhost must fail closed without ORBIT_ADMIN_TOKEN
    try:
        require_admin_access(
            request=_make_req("127.0.0.1", [(b"x-forwarded-for", b"203.0.113.9")]),
            settings=dev_settings,
        )
        raise AssertionError("Expected proxy header rejection")
    except HTTPException as exc:
        assert exc.status_code == 403

    # Production without allow_public_deployment guards write endpoints
    prod_settings = Settings(app_env="production", orbit_admin_token="secret", allow_public_deployment=False)
    try:
        require_public_write_or_admin(request=_make_req("127.0.0.1"), settings=prod_settings)
        raise AssertionError("Expected 401 on protected production write")
    except HTTPException as exc:
        assert exc.status_code == 401

    # DB budget enforcement rejects writes exceeding hosted_db_budget_mb
    db_file = tmp_path / "budget.db"
    db_file.write_bytes(b"0" * (2 * 1024 * 1024))
    budget_settings = Settings(database_url=f"sqlite:///{db_file.as_posix()}", hosted_db_budget_mb=1)
    try:
        enforce_sqlite_db_budget(budget_settings, extra_bytes=1024)
        raise AssertionError("Expected ValueError on DB budget overrun")
    except ValueError as exc:
        assert "budget" in str(exc).lower()

    # Verify Alembic 0001 initial schema runs cleanly with SET NULL constraints
    from pathlib import Path

    from alembic import command
    from alembic.config import Config

    alembic_db = tmp_path / "alembic_check.db"
    cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    cfg.set_main_option("script_location", str(Path(__file__).resolve().parents[1] / "migrations"))
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{alembic_db.as_posix()}")
    from app.core.config import get_settings

    get_settings.cache_clear()
    command.upgrade(cfg, "head")
    insp = inspect(create_engine(f"sqlite:///{alembic_db.as_posix()}"))
    job_fks = insp.get_foreign_keys("ingestion_jobs")
    assert job_fks and job_fks[0].get("options", {}).get("ondelete") == "SET NULL"
    get_settings.cache_clear()


def test_socrates_csv_logs_malformed_rows(isolated_env, tmp_path):
    from app.ingestion.service import ingest_socrates_csv_file

    bad_csv = tmp_path / "mixed_socrates.csv"
    bad_csv.write_text(
        "\n".join(
            [
                "NORAD_CAT_ID_1,OBJECT_NAME_1,DSE_1,NORAD_CAT_ID_2,OBJECT_NAME_2,DSE_2,TCA,TCA_RANGE,TCA_RELATIVE_SPEED,MAX_PROB,DILUTION",
                "25544,ISS,1.2,48274,CSS,0.8,2026-12-01T12:00:00,4.2,12.5,1e-6,0.5",
                "BAD_ID,BROKEN,,48274,CSS,,BAD_DATE,not_num,,,",
            ]
        ),
        encoding="utf-8",
    )
    with isolated_env["session_factory"]() as db:
        inserted = ingest_socrates_csv_file(db, bad_csv)
        assert inserted == 1
