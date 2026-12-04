# Orbital Mechanics & Coordinate Reference Frames

## 1. SGP4 Propagation & Two-Body Relationships

ORBIT ingests CCSDS Orbit Mean-elements Message (OMM) data and initializes SGP4/SDP4 `Satrec` objects directly (`EarthSatellite.from_omm` / `satellite.json2satrec`), supporting 5-to-9 digit NORAD catalog identifiers without legacy fixed-width TLE truncation.

Descriptive two-body equations used alongside SGP4 outputs:

- **Orbital Period:** `T = 1440 / mean_motion` (minutes, where `mean_motion` is in revolutions/day)
- **Mean Motion (rad/s):** `n = mean_motion * 2π / 86400`
- **Approximate Semi-Major Axis:** `a = (μ / n²)^(1/3)` using WGS-84 `μ = 398600.4418 km³/s²`
- **Perigee / Apogee Radius:** `r_p = a(1 - e)`, `r_a = a(1 + e)`
- **WGS-84 Equatorial Altitudes:** `h_p = r_p - 6378.137 km`, `h_a = r_a - 6378.137 km`

Two-body Keplerian simulations (`/simulator`) solve Kepler's equation `M = E - e sin(E)` via Newton-Raphson iteration (`1e-12` tolerance) and compute vis-viva velocity `v = sqrt(μ(2/r - 1/a))`.

## 2. Coordinate Reference Frames

- **TEME (True Equator Mean Equinox):** Raw inertial output frame of SGP4. Never treated as Earth-fixed.
- **ITRF / ECEF:** Backend computations use Skyfield's `itrs` frame (`geoc.frame_xyz_and_velocity(itrs)`) with bundled built-in Earth orientation parameters.
- **WGS-84 Geodetic:** Computed via `wgs84.geographic_position_of(geoc)` on the backend and `satellite.eciToGeodetic` (simplified GMST) in browser Web Workers.
- **Browser vs. Backend Cross-Check:** Verified in Vitest (`tests/unit/orbital-cross-check.test.ts`): TEME positions match within `< 0.01 km` and WGS-84 subpoints match within `< 0.01°` (`~32 m` horizontal GMST vs full nutation/polar-motion ITRS difference).

## 3. Documented Regime Boundaries

- **HEO:** `eccentricity >= 0.25` and (`apogee_km >= 10,000` or `perigee_km <= 2,000`)
- **LEO:** `perigee_km < 2,000` and `apogee_km <= 2,500` (or `period_min <= 128` and `apogee_km < 2,000`)
- **GEOSTATIONARY_LIKE:** `|period_min - 1436.07| <= 15`, `inclination_deg <= 5°`, `eccentricity < 0.01`
- **GEO:** `1380 <= period_min <= 1500` and `eccentricity < 0.02` (inclined or non-stationary geosynchronous)
- **MEO:** `2,000 <= perigee_km < 33,000` and `period_min < 1,380`
- **OTHER:** Orbits outside the above boundaries.
