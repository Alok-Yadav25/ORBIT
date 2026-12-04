"""Measure genuine ORBIT backend & propagation performance benchmarks on local hardware."""
from __future__ import annotations

import json
import os
import platform
import resource
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "services" / "api"))

from fastapi.testclient import TestClient  # noqa: E402

from app.ingestion.parsers import parse_omm_csv_text  # noqa: E402
from app.main import app  # noqa: E402
from app.orbital.mechanics import propagate_omm_at  # noqa: E402


def main() -> None:
    cache_active = REPO_ROOT / ".cache" / "orbital-data" / "gp_active.csv"
    csv_text = cache_active.read_text(encoding="utf-8", errors="replace")

    t0 = time.perf_counter()
    recs, warns = parse_omm_csv_text(csv_text, catalog_group="active")
    parse_ms = (time.perf_counter() - t0) * 1000.0

    # Propagate 2,000 objects via Python SGP4 + Skyfield ITRS
    sample = recs[:2000]
    now = datetime.now(UTC)
    t1 = time.perf_counter()
    valid_prop = 0
    for rec in sample:
        st = propagate_omm_at(rec["raw_record_json"], now)
        if st["valid"]:
            valid_prop += 1
    prop_ms = (time.perf_counter() - t1) * 1000.0

    # API response latency & payload size
    with TestClient(app) as client:
        t2 = time.perf_counter()
        r_cat = client.get("/api/v1/catalog?limit=2000")
        cat_ms = (time.perf_counter() - t2) * 1000.0
        cat_bytes = len(r_cat.content)

        t3 = time.perf_counter()
        r_ov = client.get("/api/v1/analytics/overview")
        ov_ms = (time.perf_counter() - t3) * 1000.0

        t4 = time.perf_counter()
        r_deb = client.get("/api/v1/analytics/debris")
        deb_ms = (time.perf_counter() - t4) * 1000.0

    # Peak RSS in MB (macOS ru_maxrss is in bytes)
    rss_raw = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    peak_rss_mb = rss_raw / (1024 * 1024) if sys.platform == "darwin" else rss_raw / 1024

    report = {
        "measured_at_utc": datetime.now(UTC).isoformat(),
        "environment": {
            "platform": platform.platform(),
            "machine": platform.machine(),
            "python": platform.python_version(),
        },
        "dataset": {
            "file": str(cache_active.name),
            "parsed_records": len(recs),
            "rejected_records": len(warns),
        },
        "benchmarks": {
            "catalog_csv_parse_ms": round(parse_ms, 2),
            "python_sgp4_skyfield_2000_objects_ms": round(prop_ms, 2),
            "python_propagation_rate_obj_per_sec": round(valid_prop / (prop_ms / 1000.0), 1),
            "api_catalog_2000_latency_ms": round(cat_ms, 2),
            "api_catalog_2000_json_bytes": cat_bytes,
            "api_analytics_overview_ms": round(ov_ms, 2),
            "api_analytics_debris_ms": round(deb_ms, 2),
            "backend_peak_rss_mb": round(peak_rss_mb, 2),
        },
    }
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
