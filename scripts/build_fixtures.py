"""Build curated offline educational fixtures in fixtures/ from cached CelesTrak public CSVs."""
from __future__ import annotations

import csv
import json
from datetime import datetime, timedelta
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
CACHE_DIR = REPO_ROOT / ".cache" / "orbital-data"
FIXTURES_ORM_DIR = REPO_ROOT / "fixtures" / "orbital-elements"
FIXTURES_SYN_DIR = REPO_ROOT / "fixtures" / "synthetic-scenarios"


def _read_csv(path: Path) -> list[dict[str, str]]:
    with path.open("r", encoding="utf-8", errors="replace", newline="") as f:
        return list(csv.DictReader(f))


def _write_csv(path: Path, fieldnames: list[str], rows: list[dict[str, str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for row in rows:
            writer.writerow({k: row.get(k, "") for k in fieldnames})


def main() -> None:
    FIXTURES_ORM_DIR.mkdir(parents=True, exist_ok=True)
    FIXTURES_SYN_DIR.mkdir(parents=True, exist_ok=True)

    satcat_rows = _read_csv(CACHE_DIR / "satcat.csv")
    satcat_by_id = {int(r["NORAD_CAT_ID"]): r for r in satcat_rows if r["NORAD_CAT_ID"].isdigit()}

    picks: dict[int, dict[str, str]] = {}
    gp_sources = [
        ("stations_sample.csv", 20),
        ("gp_science.csv", 35),
        ("gp_weather.csv", 35),
        ("gp_gnss.csv", 40),
        ("gp_geo.csv", 50),
        ("gp_fengyun-1c-debris.csv", 60),
        ("gp_cosmos-2251-debris.csv", 40),
        ("gp_iridium-33-debris.csv", 30),
        ("gp_last-30-days.csv", 30),
        ("gp_gpz-plus.csv", 80),
        ("gp_analyst.csv", 30),
        ("gp_active.csv", 60),
    ]

    gp_fields: list[str] = []
    for fname, limit in gp_sources:
        fpath = CACHE_DIR / fname
        if not fpath.exists():
            continue
        rows = _read_csv(fpath)
        if not gp_fields and rows:
            gp_fields = list(rows[0].keys())
        taken = 0
        for r in rows:
            cid = int(r["NORAD_CAT_ID"])
            if cid not in picks:
                picks[cid] = r
                taken += 1
            if taken >= limit:
                break

    # Ensure key 6-digit and high-eccentricity / HEO / R/B objects are included
    for extra_file in ["gp_active.csv", "gp_fengyun-1c-debris.csv", "gp_gpz-plus.csv"]:
        for r in _read_csv(CACHE_DIR / extra_file):
            cid = int(r["NORAD_CAT_ID"])
            ecc = float(r["ECCENTRICITY"])
            sc = satcat_by_id.get(cid, {})
            if (cid >= 100000 or ecc >= 0.35 or sc.get("OBJECT_TYPE") == "R/B") and len(picks) < 560:
                picks.setdefault(cid, r)

    curated_rows = list(picks.values())
    _write_csv(FIXTURES_ORM_DIR / "curated_omm_sample.csv", gp_fields, curated_rows)
    # Preserve verified provider membership so fixture station/debris filters work offline.
    assigned_groups: dict[int, str] = {}
    for fname, _ in gp_sources:
        fpath = CACHE_DIR / fname
        if not fpath.exists():
            continue
        group = "stations" if fname == "stations_sample.csv" else fname.removeprefix("gp_").removesuffix(".csv")
        for row in _read_csv(fpath):
            cid = int(row["NORAD_CAT_ID"])
            if cid in picks:
                assigned_groups.setdefault(cid, group)
    group_manifest: dict[str, list[int]] = {}
    for cid, group in assigned_groups.items():
        group_manifest.setdefault(group, []).append(cid)
    (FIXTURES_ORM_DIR / "curated_catalog_groups.json").write_text(
        json.dumps({g: sorted(ids) for g, ids in group_manifest.items()}, indent=2) + "\n",
        encoding="utf-8",
    )

    # Matching SATCAT fixture
    satcat_fields = list(satcat_rows[0].keys())
    curated_satcat = [satcat_by_id[cid] for cid in picks if cid in satcat_by_id]
    _write_csv(FIXTURES_ORM_DIR / "curated_satcat_sample.csv", satcat_fields, curated_satcat)

    # Historical baseline snapshot (-48h simulated prior snapshot from subset with minor epoch/mean-anomaly shift)
    baseline_rows: list[dict[str, str]] = []
    for r in curated_rows[:420]:
        copy_r = dict(r)
        dt = datetime.fromisoformat(copy_r["EPOCH"]) - timedelta(days=2)
        copy_r["EPOCH"] = dt.strftime("%Y-%m-%dT%H:%M:%S.%f")
        copy_r["MEAN_ANOMALY"] = f"{(float(copy_r['MEAN_ANOMALY']) - 12.5) % 360.0:.4f}"
        copy_r["MEAN_MOTION"] = f"{max(0.1, float(copy_r['MEAN_MOTION']) - 0.00012):.8f}"
        baseline_rows.append(copy_r)
    _write_csv(FIXTURES_ORM_DIR / "historical_snapshot_baseline.csv", gp_fields, baseline_rows)

    # Matching SOCRATES sample
    soc_path = CACHE_DIR / "socrates_sort_minRange.csv"
    if soc_path.exists():
        soc_rows = _read_csv(soc_path)
        soc_fields = list(soc_rows[0].keys())
        matched = [
            r
            for r in soc_rows[:15000]
            if int(r["NORAD_CAT_ID_1"]) in picks or int(r["NORAD_CAT_ID_2"]) in picks
        ][:120]
        if not matched:
            matched = soc_rows[:80]
        _write_csv(FIXTURES_ORM_DIR / "curated_socrates_sample.csv", soc_fields, matched)

    # Synthetic conjunction validation test cases (known crossing geometry for numerical verification)
    synthetic_conjunctions = {
        "description": "Synthetic educational OMM fixtures with known crossing geometry at 2026-11-30T12:00:00Z for close-approach solver verification.",
        "epoch_utc": "2026-11-30T12:00:00.000000",
        "cases": [
            {
                "name": "Equatorial Crossing Pair (Known Zero-Separation at Epoch)",
                "expected_tca_utc": "2026-11-30T12:00:00+00:00",
                "expected_max_miss_km": 5.0,
                "object_a": {
                    "OBJECT_NAME": "SYNTH-SAT-ALPHA",
                    "OBJECT_ID": "2026-999A",
                    "EPOCH": "2026-11-30T12:00:00.000000",
                    "MEAN_MOTION": 15.2,
                    "ECCENTRICITY": 0.0001,
                    "INCLINATION": 53.0,
                    "RA_OF_ASC_NODE": 0.0,
                    "ARG_OF_PERICENTER": 0.0,
                    "MEAN_ANOMALY": 0.0,
                    "EPHEMERIS_TYPE": 0,
                    "CLASSIFICATION_TYPE": "U",
                    "NORAD_CAT_ID": 310001,
                    "ELEMENT_SET_NO": 999,
                    "REV_AT_EPOCH": 1,
                    "BSTAR": 0.0,
                    "MEAN_MOTION_DOT": 0.0,
                    "MEAN_MOTION_DDOT": 0.0,
                },
                "object_b": {
                    "OBJECT_NAME": "SYNTH-DEBRIS-BETA",
                    "OBJECT_ID": "2026-999B",
                    "EPOCH": "2026-11-30T12:00:00.000000",
                    "MEAN_MOTION": 15.2,
                    "ECCENTRICITY": 0.0001,
                    "INCLINATION": 97.5,
                    "RA_OF_ASC_NODE": 0.0,
                    "ARG_OF_PERICENTER": 0.0,
                    "MEAN_ANOMALY": 0.0,
                    "EPHEMERIS_TYPE": 0,
                    "CLASSIFICATION_TYPE": "U",
                    "NORAD_CAT_ID": 310002,
                    "ELEMENT_SET_NO": 999,
                    "REV_AT_EPOCH": 1,
                    "BSTAR": 0.0,
                    "MEAN_MOTION_DOT": 0.0,
                    "MEAN_MOTION_DDOT": 0.0,
                },
            }
        ],
    }
    (FIXTURES_SYN_DIR / "conjunction_test_cases.json").write_text(
        json.dumps(synthetic_conjunctions, indent=2), encoding="utf-8"
    )

    synthetic_shells = {
        "disclaimer": "Synthetic educational datasets for comparing idealized orbital regimes and congestion concepts. Not real tracking observations.",
        "scenarios": [
            {
                "id": "sparse-vs-crowded-leo",
                "title": "Sparse vs. Crowded LEO Shells",
                "description": "Illustrates how narrow altitude bands (540-560 km, 780-850 km) concentrate object density compared with sparse intermediate altitudes.",
                "shells": [
                    {"altitude_km": 420, "label": "Crewed Station Band", "synthetic_count": 18, "inclinations_deg": [41.5, 51.6]},
                    {"altitude_km": 550, "label": "Dense Mega-Constellation Band", "synthetic_count": 320, "inclinations_deg": [43.0, 53.0, 97.6]},
                    {"altitude_km": 820, "label": "Legacy Sun-Sync Debris Shell", "synthetic_count": 210, "inclinations_deg": [98.6, 99.1]},
                    {"altitude_km": 1150, "label": "Upper LEO Sparse Transition", "synthetic_count": 42, "inclinations_deg": [70.0, 86.4]},
                ],
            },
            {
                "id": "circular-vs-elliptical",
                "title": "Circular vs. Highly Elliptical Populations",
                "description": "Compares uniform-speed circular orbits against Keplerian speed variation in Molniya/GTO elliptical paths.",
                "shells": [
                    {"altitude_km": 600, "eccentricity": 0.001, "label": "Near-Circular LEO", "speed_range_km_s": [7.55, 7.57]},
                    {"altitude_km": 500, "eccentricity": 0.72, "label": "Molniya HEO (500 x 39,800 km)", "speed_range_km_s": [1.51, 10.05]},
                ],
            },
            {
                "id": "tracking-uncertainty-education",
                "title": "Epoch Age & Drag Perturbation Concept",
                "description": "Shows qualitatively why low-altitude objects experience greater atmospheric drag dispersion over time than high-altitude objects.",
                "bands": [
                    {"altitude_km": 350, "relative_drag_sensitivity": "High", "note": "Thermospheric density varies sharply with solar EUV activity."},
                    {"altitude_km": 800, "relative_drag_sensitivity": "Low-Moderate", "note": "Multi-decade orbital lifetimes amplify fragmentation persistence."},
                    {"altitude_km": 35786, "relative_drag_sensitivity": "Negligible (SRP & Luni-Solar Dominated)", "note": "Perturbations dominated by solar radiation pressure and Moon/Sun gravity."},
                ],
            },
        ],
    }
    (FIXTURES_SYN_DIR / "synthetic_orbital_shells.json").write_text(
        json.dumps(synthetic_shells, indent=2), encoding="utf-8"
    )
    print(f"Built fixtures: {len(curated_rows)} OMM rows, {len(curated_satcat)} SATCAT rows.")


if __name__ == "__main__":
    main()
