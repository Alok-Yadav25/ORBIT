from __future__ import annotations

import math
from datetime import UTC, datetime, timedelta
from typing import Any

from app.coordinates.frames import (
    build_skyfield_satellite,
    ensure_utc,
    get_timescale,
    teme_to_itrf_and_geodetic,
)
from app.orbital.constants import (
    EPOCH_CAUTION_DAYS,
    EPOCH_STALE_DAYS,
    MINUTES_PER_DAY,
    MU_EARTH_KM3_S2,
    R_EARTH_EQUATORIAL_KM,
    SECONDS_PER_DAY,
    SIDEREAL_DAY_MIN,
)


def classify_orbital_regime(
    period_min: float,
    eccentricity: float,
    inclination_deg: float,
    perigee_km: float,
    apogee_km: float,
) -> str:
    """Classify an orbit into an educational regime using documented period, eccentricity, inclination, and altitude boundaries.

    Conventions:
    - HEO: eccentricity >= 0.25 and apogee_km >= 10,000 km (or low perigee eccentric transfer/Molniya orbits)
    - LEO: perigee_km < 2,000 km and apogee_km <= 2,500 km (or period <= 128 min and apogee_km < 2,000 km)
    - GEOSTATIONARY_LIKE: period within ±15 min of sidereal day (1436.07 min), inclination <= 5 deg, eccentricity < 0.01
    - GEO: period between 1,380 and 1,500 min and eccentricity < 0.02 (geosynchronous but inclined/non-stationary)
    - MEO: 2,000 km <= perigee_km < 33,000 km and period_min < 1,380 min
    - OTHER: orbits outside standard LEO/MEO/GEO/HEO zones
    """
    if eccentricity >= 0.25 and (apogee_km >= 10000.0 or perigee_km <= 2000.0):
        return "HEO"
    if (perigee_km < 2000.0 and apogee_km <= 2500.0) or (period_min <= 128.0 and apogee_km < 2000.0):
        return "LEO"
    if 1380.0 <= period_min <= 1500.0 and eccentricity < 0.02:
        if abs(period_min - SIDEREAL_DAY_MIN) <= 15.0 and inclination_deg <= 5.0 and eccentricity < 0.01:
            return "GEOSTATIONARY_LIKE"
        return "GEO"
    if 2000.0 <= perigee_km < 33000.0 and period_min < 1380.0:
        return "MEO"
    return "OTHER"


def compute_two_body_characteristics(
    mean_motion_rev_day: float,
    eccentricity: float,
    inclination_deg: float,
) -> dict[str, Any]:
    """Compute approximate two-body orbital period, semi-major axis, perigee, apogee, and regime.

    Explicitly distinct from SGP4 Brouwer mean elements: uses Keplerian two-body approximations
    with WGS-84 gravitational parameter mu = 398600.4418 km^3/s^2 and R_earth = 6378.137 km.
    """
    if mean_motion_rev_day <= 0 or not math.isfinite(mean_motion_rev_day):
        raise ValueError("mean_motion must be positive and finite")
    if not (0.0 <= eccentricity < 1.0) or not math.isfinite(eccentricity):
        raise ValueError("eccentricity must satisfy 0 <= e < 1")

    period_min = MINUTES_PER_DAY / mean_motion_rev_day
    n_rad_s = (mean_motion_rev_day * 2.0 * math.pi) / SECONDS_PER_DAY
    semi_major_axis_km = (MU_EARTH_KM3_S2 / (n_rad_s * n_rad_s)) ** (1.0 / 3.0)
    perigee_radius_km = semi_major_axis_km * (1.0 - eccentricity)
    apogee_radius_km = semi_major_axis_km * (1.0 + eccentricity)
    perigee_km = perigee_radius_km - R_EARTH_EQUATORIAL_KM
    apogee_km = apogee_radius_km - R_EARTH_EQUATORIAL_KM
    regime = classify_orbital_regime(
        period_min=period_min,
        eccentricity=eccentricity,
        inclination_deg=inclination_deg,
        perigee_km=perigee_km,
        apogee_km=apogee_km,
    )
    return {
        "period_min": period_min,
        "semi_major_axis_km": semi_major_axis_km,
        "perigee_km": perigee_km,
        "apogee_km": apogee_km,
        "regime": regime,
    }


def evaluate_epoch_staleness(epoch_utc: datetime, target_utc: datetime) -> tuple[float, str | None]:
    delta_days = abs((ensure_utc(target_utc) - ensure_utc(epoch_utc)).total_seconds()) / SECONDS_PER_DAY
    if delta_days > EPOCH_STALE_DAYS:
        return (
            delta_days,
            f"Target time is {delta_days:.1f} days from GP element epoch; SGP4 drag/perturbation uncertainty grows substantially over multi-week intervals.",
        )
    if delta_days > EPOCH_CAUTION_DAYS:
        return (
            delta_days,
            f"Target time is {delta_days:.1f} days from GP element epoch; atmospheric drag and unmodeled maneuvers may cause position drift.",
        )
    return delta_days, None


def element_to_omm_dict(elem: Any, object_name: str = "OBJECT", object_id: str | None = None) -> dict[str, Any]:
    """Convert an OrbitalElement ORM object or dict into CCSDS OMM dict accepted by Skyfield/sgp4."""
    if isinstance(elem, dict):
        return elem
    epoch_str = ensure_utc(elem.epoch).strftime("%Y-%m-%dT%H:%M:%S.%f")
    return {
        "OBJECT_NAME": object_name,
        "OBJECT_ID": object_id or "",
        "EPOCH": epoch_str,
        "MEAN_MOTION": float(elem.mean_motion),
        "ECCENTRICITY": float(elem.eccentricity),
        "INCLINATION": float(elem.inclination_deg),
        "RA_OF_ASC_NODE": float(elem.ra_of_asc_node_deg),
        "ARG_OF_PERICENTER": float(elem.arg_of_pericenter_deg),
        "MEAN_ANOMALY": float(elem.mean_anomaly_deg),
        "EPHEMERIS_TYPE": int(elem.ephemeris_type),
        "CLASSIFICATION_TYPE": str(elem.classification_type or "U"),
        "NORAD_CAT_ID": int(elem.norad_cat_id),
        "ELEMENT_SET_NO": int(elem.element_set_no),
        "REV_AT_EPOCH": int(elem.rev_at_epoch),
        "BSTAR": float(elem.bstar),
        "MEAN_MOTION_DOT": float(elem.mean_motion_dot),
        "MEAN_MOTION_DDOT": float(elem.mean_motion_ddot),
    }


def build_provenance(
    source: str,
    data_epoch_utc: datetime | None,
    retrieved_at_utc: datetime | None,
    calculation_time_utc: datetime,
    propagation_model: str,
    coordinate_frame: str,
    units: str,
    value_origin: str,
    stale_warning: str | None = None,
    extra_limitations: list[str] | None = None,
) -> dict[str, Any]:
    limitations = [
        "Calculated SGP4 GP estimate, not a live radar or optical tracking measurement.",
        "GP elements do not include position covariance or spacecraft maneuver schedules.",
    ]
    if extra_limitations:
        limitations.extend(extra_limitations)
    return {
        "source": source,
        "data_epoch_utc": ensure_utc(data_epoch_utc).isoformat() if data_epoch_utc else None,
        "retrieved_at_utc": ensure_utc(retrieved_at_utc).isoformat() if retrieved_at_utc else None,
        "calculation_time_utc": ensure_utc(calculation_time_utc).isoformat(),
        "propagation_model": propagation_model,
        "coordinate_frame": coordinate_frame,
        "units": units,
        "value_origin": value_origin,
        "assumptions": [
            "NORAD SGP4/SDP4 simplified general perturbations theory using WGS-72 constants internally.",
            "ITRF/ECEF and WGS-84 geodetic coordinates transformed via Skyfield built-in Earth orientation parameters.",
        ],
        "limitations": limitations,
        "stale_warning": stale_warning,
    }


def propagate_omm_at(
    omm_dict: dict[str, Any],
    target_dt_utc: datetime,
    source: str = "CelesTrak GP/OMM",
    retrieved_at_utc: datetime | None = None,
) -> dict[str, Any]:
    ts = get_timescale()
    target_dt = ensure_utc(target_dt_utc)
    epoch_dt = datetime.fromisoformat(str(omm_dict["EPOCH"]).replace("Z", "+00:00"))
    epoch_dt = ensure_utc(epoch_dt)
    delta_days, stale_warning = evaluate_epoch_staleness(epoch_dt, target_dt)

    sat = build_skyfield_satellite(omm_dict, ts)
    state = teme_to_itrf_and_geodetic(sat, target_dt, ts)
    state["norad_cat_id"] = int(omm_dict["NORAD_CAT_ID"])
    state["timestamp_utc"] = target_dt.isoformat()
    state["days_from_epoch"] = round(delta_days, 4)
    state["provenance"] = build_provenance(
        source=source,
        data_epoch_utc=epoch_dt,
        retrieved_at_utc=retrieved_at_utc,
        calculation_time_utc=datetime.now(UTC),
        propagation_model="SGP4 (Skyfield + python-sgp4)",
        coordinate_frame="TEME (inertial) & ITRF/ECEF + WGS-84 Geodetic",
        units="km, km/s, degrees",
        value_origin="CALCULATED_MODEL_ESTIMATE",
        stale_warning=stale_warning,
    )
    return state


def split_antimeridian_ground_track(points: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    """Split ground track polylines cleanly when longitude wraps across ±180 degrees."""
    if not points:
        return []
    segments: list[list[dict[str, Any]]] = [[points[0]]]
    for pt in points[1:]:
        prev = segments[-1][-1]
        if abs(pt["longitude_deg"] - prev["longitude_deg"]) > 180.0:
            segments.append([pt])
        else:
            segments[-1].append(pt)
    return segments


def compute_trajectory(
    omm_dict: dict[str, Any],
    start_dt_utc: datetime,
    duration_minutes: float = 95.0,
    step_seconds: float = 60.0,
    max_samples: int = 720,
    source: str = "CelesTrak GP/OMM",
    retrieved_at_utc: datetime | None = None,
) -> dict[str, Any]:
    """Compute bounded forward/centered inertial (TEME), Earth-fixed (ITRF/ECEF), and ground-track trajectory."""
    ts = get_timescale()
    start_dt = ensure_utc(start_dt_utc)
    epoch_dt = ensure_utc(datetime.fromisoformat(str(omm_dict["EPOCH"]).replace("Z", "+00:00")))

    total_seconds = max(60.0, duration_minutes * 60.0)
    raw_steps = int(total_seconds / max(5.0, step_seconds)) + 1
    if raw_steps > max_samples:
        step_seconds = total_seconds / (max_samples - 1)
        raw_steps = max_samples

    sat = build_skyfield_satellite(omm_dict, ts)
    teme_points: list[dict[str, Any]] = []
    ecef_points: list[dict[str, Any]] = []
    ground_track_points: list[dict[str, Any]] = []
    errors: list[str] = []

    min_alt_pt: dict[str, Any] | None = None
    max_alt_pt: dict[str, Any] | None = None

    for idx in range(raw_steps):
        sample_dt = start_dt + timedelta(seconds=idx * step_seconds)
        state = teme_to_itrf_and_geodetic(sat, sample_dt, ts)
        if not state["valid"]:
            errors.append(f"{sample_dt.isoformat()}: {state['error']}")
            continue

        iso = sample_dt.isoformat()
        teme_points.append({"t": iso, "xyz_km": state["teme_position_km"]})
        ecef_points.append({"t": iso, "xyz_km": state["ecef_position_km"]})
        gt_pt = {
            "t": iso,
            "latitude_deg": round(state["latitude_deg"], 5),
            "longitude_deg": round(state["longitude_deg"], 5),
            "altitude_km": round(state["altitude_km"], 3),
            "speed_km_s": round(state["speed_km_s"], 4),
        }
        ground_track_points.append(gt_pt)

        if min_alt_pt is None or gt_pt["altitude_km"] < min_alt_pt["altitude_km"]:
            min_alt_pt = gt_pt
        if max_alt_pt is None or gt_pt["altitude_km"] > max_alt_pt["altitude_km"]:
            max_alt_pt = gt_pt

    _, stale_warning = evaluate_epoch_staleness(epoch_dt, start_dt)
    return {
        "norad_cat_id": int(omm_dict["NORAD_CAT_ID"]),
        "object_name": str(omm_dict.get("OBJECT_NAME", "")),
        "start_time_utc": start_dt.isoformat(),
        "duration_minutes": duration_minutes,
        "step_seconds": round(step_seconds, 2),
        "sample_count": len(ground_track_points),
        "frames": {
            "inertial_teme": {
                "coordinate_frame": "TEME (True Equator Mean Equinox)",
                "units": "km",
                "points": teme_points,
            },
            "earth_fixed_ecef": {
                "coordinate_frame": "ITRF / ECEF (Earth-fixed rotating frame)",
                "units": "km",
                "points": ecef_points,
            },
            "ground_track_wgs84": {
                "coordinate_frame": "WGS-84 Geodetic Sub-satellite Track",
                "units": "degrees, km",
                "segments": split_antimeridian_ground_track(ground_track_points),
            },
        },
        "extrema": {
            "min_altitude_sample": min_alt_pt,
            "max_altitude_sample": max_alt_pt,
        },
        "warnings": errors[:10],
        "provenance": build_provenance(
            source=source,
            data_epoch_utc=epoch_dt,
            retrieved_at_utc=retrieved_at_utc,
            calculation_time_utc=datetime.now(UTC),
            propagation_model="SGP4 (Skyfield + python-sgp4)",
            coordinate_frame="Separate TEME, ITRF/ECEF, and WGS-84 frames",
            units="km, km/s, degrees",
            value_origin="CALCULATED_MODEL_ESTIMATE",
            stale_warning=stale_warning,
        ),
    }
