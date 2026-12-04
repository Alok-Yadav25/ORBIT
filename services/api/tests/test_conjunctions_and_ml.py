from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

import pytest

from app.conjunctions.analyzer import analyze_pair_close_approach
from app.machine_learning.clustering import run_experimental_clustering

REPO_ROOT = Path(__file__).resolve().parents[3]


def test_synthetic_conjunction_numerical_refinement():
    fixture_path = REPO_ROOT / "fixtures" / "synthetic-scenarios" / "conjunction_test_cases.json"
    data = json.loads(fixture_path.read_text(encoding="utf-8"))
    case = data["cases"][0]

    start_dt = datetime.fromisoformat("2026-11-30T11:30:00+00:00")
    res = analyze_pair_close_approach(
        omm_a=case["object_a"],
        omm_b=case["object_b"],
        start_dt_utc=start_dt,
        window_hours=1.5,
        coarse_step_seconds=20.0,
    )

    assert res["closest_approach"]["min_separation_km"] < case["expected_max_miss_km"]
    assert res["collision_probability_status"] == "Not assessable from the available orbital elements."
    assert res["closest_approach"]["relative_speed_km_s"] > 5.0
    assert len(res["distance_series"]) > 10


def test_close_approach_rejects_identical_objects():
    fixture_path = REPO_ROOT / "fixtures" / "synthetic-scenarios" / "conjunction_test_cases.json"
    case = json.loads(fixture_path.read_text(encoding="utf-8"))["cases"][0]
    with pytest.raises(ValueError):
        analyze_pair_close_approach(
            omm_a=case["object_a"],
            omm_b=case["object_a"],
            start_dt_utc=datetime.fromisoformat("2026-11-30T12:00:00+00:00"),
        )


def test_experimental_ml_clustering_modes(isolated_env):
    from app.ingestion.service import ingest_fixture_dataset

    with isolated_env["session_factory"]() as db:
        snap = ingest_fixture_dataset(db, isolated_env["settings"])
        assert snap is not None

        km = run_experimental_clustering(db, algorithm="kmeans", n_clusters=4, sample_limit=300, snapshot_id=snap.id)
        assert km["experimental"] is True
        assert km["silhouette_score"] is not None
        assert len(km["clusters"]) == 4

        dbscan = run_experimental_clustering(db, algorithm="dbscan", sample_limit=300, snapshot_id=snap.id)
        assert dbscan["experimental"] is True

        iso = run_experimental_clustering(db, algorithm="isolation_forest", sample_limit=300, snapshot_id=snap.id)
        assert iso["experimental"] is True
        assert any("NOT operational damage" in lim for lim in iso["scientific_limitations"])
