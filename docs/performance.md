# Measured Performance Benchmarks

All figures below were measured directly on local development hardware via `scripts/benchmark_orbit.py` and `vitest` / `next build`. No synthetic or extrapolated numbers are included.

## Test Hardware & Environment

- **Machine:** Apple Silicon `arm64` (MacBook Air M1, macOS 27.2)
- **Python:** 3.12.0 (`.venv`)
- **Node.js:** v22.14.0 (`pnpm` 12.23.0)
- **Dataset:** Real cached CelesTrak GP datasets (`gp_active.csv`: 16,925 records; full local SQLite snapshot: 21,338 objects)

## Observed Backend & Propagation Metrics

| Metric | Measured Result |
| --- | --- |
| Parse & validate `gp_active.csv` (16,925 OMM rows) | `371.46 ms` (0 rejected) |
| Python SGP4 + Skyfield ITRS propagation (2,000 objects) | `501.79 ms` (`3,985.7 objects/sec`) |
| `GET /api/v1/catalog?limit=2000` response latency | `342.50 ms` |
| `GET /api/v1/catalog?limit=2000` uncompressed JSON payload | `1,456,608 bytes` (~1.39 MB; compressed via GZip middleware over HTTP) |
| `GET /api/v1/analytics/overview` (21,338 objects + 500 SGP4 sample) | `1,298.94 ms` |
| `GET /api/v1/analytics/debris` (21,338 objects) | `1,732.57 ms` |
| Backend peak process RSS (full 21,338-object DB + SciPy + Skyfield + sklearn) | `473.61 MB` |
| Browser `satellite.js` OMM `json2satrec` init (2,000 objects) | `54.94 ms` |
| Browser `satellite.js` SGP4 + ECEF + WGS-84 propagation (2,000 objects) | `22.00 ms` (`~90,906 objects/sec`) |
| Playwright Chromium E2E landing load + live stats ready | `1,932 ms` |
| Playwright Chromium E2E `/explore` globe + worker telemetry ready | `1,988 ms` |

## Hosted Free-Tier Memory Guidance

Because Render's free web service provides 512 MB RAM, production deployments should maintain `MAX_PROPAGATION_OBJECTS=2000`, `MAX_CONCURRENT_ANALYSIS_JOBS=1`, and keep the hosted PostgreSQL snapshot focused (`MAX_VISIBLE_OBJECTS=5000`) or use the curated ~560–5,000 object groups rather than holding large all-in-memory CSV buffers simultaneously.
