from __future__ import annotations

from datetime import UTC, datetime
from functools import lru_cache
from typing import Any

import numpy as np
from skyfield.api import EarthSatellite, Timescale, load, wgs84
from skyfield.framelib import itrs

from app.orbital.constants import R_EARTH_EQUATORIAL_KM, WGS84_FLATTENING


@lru_cache(maxsize=1)
def get_timescale() -> Timescale:
    """Return Skyfield timescale using bundled built-in Earth orientation/delta-T data."""
    return load.timescale(builtin=True)


def ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def datetime_to_skyfield_time(dt: datetime, ts: Timescale | None = None):
    ts = ts or get_timescale()
    dt_utc = ensure_utc(dt)
    second_with_frac = dt_utc.second + dt_utc.microsecond / 1_000_000.0
    return ts.utc(
        dt_utc.year,
        dt_utc.month,
        dt_utc.day,
        dt_utc.hour,
        dt_utc.minute,
        second_with_frac,
    )


def build_skyfield_satellite(omm_record: dict[str, Any], ts: Timescale | None = None) -> EarthSatellite:
    """Construct a Skyfield EarthSatellite directly from CCSDS OMM fields (supports >5-digit NORAD IDs)."""
    ts = ts or get_timescale()
    return EarthSatellite.from_omm(ts, omm_record)


def teme_to_itrf_and_geodetic(
    sat: EarthSatellite,
    dt_utc: datetime,
    ts: Timescale | None = None,
) -> dict[str, Any]:
    """Propagate satellite at dt_utc and compute TEME, ITRF (ECEF), and WGS-84 geodetic state."""
    ts = ts or get_timescale()
    t = datetime_to_skyfield_time(dt_utc, ts)
    geoc = sat.at(t)

    # Check SGP4 numerical propagation error code recorded on model
    # Note: Skyfield exposes sat.model.error after propagation, or geoc.message when invalid
    if getattr(geoc, "message", None):
        return {
            "valid": False,
            "error": str(geoc.message),
            "teme_position_km": [0.0, 0.0, 0.0],
            "teme_velocity_km_s": [0.0, 0.0, 0.0],
            "ecef_position_km": [0.0, 0.0, 0.0],
            "ecef_velocity_km_s": [0.0, 0.0, 0.0],
            "latitude_deg": 0.0,
            "longitude_deg": 0.0,
            "altitude_km": 0.0,
            "speed_km_s": 0.0,
        }

    # Raw TEME coordinates directly from sgp4 Satrec for transparency
    from sgp4.api import jday

    dt_norm = ensure_utc(dt_utc)
    sec = dt_norm.second + dt_norm.microsecond / 1_000_000.0
    jd, fr = jday(dt_norm.year, dt_norm.month, dt_norm.day, dt_norm.hour, dt_norm.minute, sec)
    err_code, r_teme_vec, v_teme_vec = sat.model.sgp4(jd, fr)
    if err_code != 0 or any(not np.isfinite(x) for x in (*r_teme_vec, *v_teme_vec)):
        return {
            "valid": False,
            "error": f"SGP4 propagation error code {err_code}",
            "teme_position_km": [0.0, 0.0, 0.0],
            "teme_velocity_km_s": [0.0, 0.0, 0.0],
            "ecef_position_km": [0.0, 0.0, 0.0],
            "ecef_velocity_km_s": [0.0, 0.0, 0.0],
            "latitude_deg": 0.0,
            "longitude_deg": 0.0,
            "altitude_km": 0.0,
            "speed_km_s": 0.0,
        }

    ecef_pos, ecef_vel = geoc.frame_xyz_and_velocity(itrs)
    ecef_pos_km = [float(x) for x in ecef_pos.km]
    ecef_vel_kms = [float(x) for x in ecef_vel.km_per_s]

    if any(not np.isfinite(x) for x in (*ecef_pos_km, *ecef_vel_kms)):
        return {
            "valid": False,
            "error": "Non-finite coordinate transformation result",
            "teme_position_km": [0.0, 0.0, 0.0],
            "teme_velocity_km_s": [0.0, 0.0, 0.0],
            "ecef_position_km": [0.0, 0.0, 0.0],
            "ecef_velocity_km_s": [0.0, 0.0, 0.0],
            "latitude_deg": 0.0,
            "longitude_deg": 0.0,
            "altitude_km": 0.0,
            "speed_km_s": 0.0,
        }

    geo = wgs84.geographic_position_of(geoc)
    lat_deg = float(geo.latitude.degrees)
    lon_deg = float(geo.longitude.degrees)
    alt_km = float(geo.elevation.km)
    speed_km_s = float(np.linalg.norm(v_teme_vec))

    return {
        "valid": True,
        "error": None,
        "teme_position_km": [float(x) for x in r_teme_vec],
        "teme_velocity_km_s": [float(x) for x in v_teme_vec],
        "ecef_position_km": ecef_pos_km,
        "ecef_velocity_km_s": ecef_vel_kms,
        "latitude_deg": lat_deg,
        "longitude_deg": lon_deg,
        "altitude_km": alt_km,
        "speed_km_s": speed_km_s,
    }


def ecef_to_geodetic_wgs84(x_km: float, y_km: float, z_km: float) -> tuple[float, float, float]:
    """Bowring/iterative WGS-84 ECEF (km) to geodetic (lat_deg, lon_deg, alt_km)."""
    a = R_EARTH_EQUATORIAL_KM
    f = WGS84_FLATTENING
    e2 = f * (2.0 - f)
    lon = float(np.arctan2(y_km, x_km))
    p = float(np.hypot(x_km, y_km))
    lat = float(np.arctan2(z_km, p * (1.0 - e2)))
    for _ in range(6):
        sin_lat = float(np.sin(lat))
        n = a / np.sqrt(1.0 - e2 * sin_lat * sin_lat)
        lat = float(np.arctan2(z_km + e2 * n * sin_lat, p))
    sin_lat = float(np.sin(lat))
    cos_lat = float(np.cos(lat))
    n = a / np.sqrt(1.0 - e2 * sin_lat * sin_lat)
    alt = p / cos_lat - n if abs(cos_lat) > 1e-10 else abs(z_km) - a * np.sqrt(1.0 - e2)
    return float(np.degrees(lat)), float(np.degrees(lon)), float(alt)
