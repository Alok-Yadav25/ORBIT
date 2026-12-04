from __future__ import annotations

import math
from datetime import UTC, datetime, timedelta
from typing import Any

import numpy as np
from sgp4.api import jday

from app.coordinates.frames import build_skyfield_satellite, ensure_utc, get_timescale
from app.orbital.constants import (
    MU_EARTH_KM3_S2,
    R_EARTH_EQUATORIAL_KM,
    SIDEREAL_DAY_MIN,
    WGS84_FLATTENING,
)
from app.orbital.mechanics import build_provenance, classify_orbital_regime

J2_EARTH = 1.08262668e-3


def _atm_density_kg_m3(alt_km: float) -> float:
    """Coarse USSA-76 exponential piecewise atmosphere density approximation for educational drag estimates."""
    if alt_km > 1000.0:
        return 0.0
    bands = [
        (150.0, 2.07e-9, 26.6),
        (250.0, 7.248e-11, 45.5),
        (350.0, 9.518e-12, 53.2),
        (450.0, 1.585e-12, 60.8),
        (600.0, 1.454e-13, 79.8),
        (800.0, 1.170e-14, 124.0),
    ]
    h0, rho0, H = bands[-1]
    for base_h, base_rho, scale_h in reversed(bands):
        if alt_km >= base_h:
            h0, rho0, H = base_h, base_rho, scale_h
            break
    else:
        h0, rho0, H = 120.0, 2.44e-8, 22.0
    return rho0 * math.exp(-(alt_km - h0) / H)


def _sun_direction_eci(dt_utc: datetime) -> np.ndarray:
    """Low-precision Meeus astronomical Sun direction unit vector in ECI/TEME (~0.01 deg accuracy, zero files)."""
    dt = ensure_utc(dt_utc)
    jd = (dt.timestamp() / 86400.0) + 2440587.5
    n = jd - 2451545.0
    l_deg = (280.460 + 0.9856474 * n) % 360.0
    g_rad = math.radians((357.528 + 0.9856003 * n) % 360.0)
    lam_rad = math.radians(l_deg + 1.915 * math.sin(g_rad) + 0.020 * math.sin(2.0 * g_rad))
    eps_rad = math.radians(23.439 - 0.0000004 * n)
    vec = np.array(
        [
            math.cos(lam_rad),
            math.cos(eps_rad) * math.sin(lam_rad),
            math.sin(eps_rad) * math.sin(lam_rad),
        ],
        dtype=float,
    )
    return vec / np.linalg.norm(vec)


def _solve_kepler(mean_anomaly_rad: float, eccentricity: float) -> float:
    """Solve M = E - e sin(E) via Newton-Raphson iteration."""
    m = mean_anomaly_rad % (2.0 * math.pi)
    e_anom = m if eccentricity < 0.8 else math.pi
    for _ in range(30):
        f = e_anom - eccentricity * math.sin(e_anom) - m
        fp = 1.0 - eccentricity * math.cos(e_anom)
        delta = f / fp
        e_anom -= delta
        if abs(delta) < 1e-12:
            break
    return e_anom


def _perifocal_to_eci_matrix(raan_rad: float, inc_rad: float, argp_rad: float) -> np.ndarray:
    cO, sO = math.cos(raan_rad), math.sin(raan_rad)
    ci, si = math.cos(inc_rad), math.sin(inc_rad)
    cw, sw = math.cos(argp_rad), math.sin(argp_rad)
    return np.array(
        [
            [cO * cw - sO * sw * ci, -cO * sw - sO * cw * ci, sO * si],
            [sO * cw + cO * sw * ci, -sO * sw + cO * cw * ci, -cO * si],
            [sw * si, cw * si, ci],
        ],
        dtype=float,
    )


def simulate_two_body_orbit(
    altitude_km: float | None = None,
    semi_major_axis_km: float | None = None,
    eccentricity: float = 0.001,
    inclination_deg: float = 51.6,
    raan_deg: float = 0.0,
    arg_perigee_deg: float = 0.0,
    initial_anomaly_deg: float = 0.0,
    steps: int = 180,
    label: str = "Simulated Orbit",
    include_j2: bool = False,
    include_drag: bool = False,
    area_to_mass_m2_kg: float = 0.015,
) -> dict[str, Any]:
    """Compute idealized Keplerian two-body orbital state, velocity profile, and ground track.

    When altitude_km is supplied without semi_major_axis_km, altitude_km represents perigee altitude
    for eccentric orbits (r_p = R_earth + altitude_km -> a = r_p / (1 - e)), ensuring physical perigee clarity.
    """
    if not (0.0 <= eccentricity < 0.95):
        raise ValueError("Eccentricity must satisfy 0.0 <= e < 0.95 for closed educational orbits.")
    if not (0.0 <= inclination_deg <= 180.0):
        raise ValueError("Inclination must satisfy 0.0 <= i <= 180.0 degrees.")

    if semi_major_axis_km is not None:
        a_km = float(semi_major_axis_km)
        if a_km <= R_EARTH_EQUATORIAL_KM + 120.0:
            raise ValueError("Semi-major axis must exceed Earth radius + 120 km atmosphere boundary.")
        r_perigee_km = a_km * (1.0 - eccentricity)
        perigee_alt_km = r_perigee_km - R_EARTH_EQUATORIAL_KM
    elif altitude_km is not None:
        perigee_alt_km = float(altitude_km)
        if perigee_alt_km < 120.0 or perigee_alt_km > 120000.0:
            raise ValueError("Altitude must be between 120 km and 120,000 km.")
        r_perigee_km = R_EARTH_EQUATORIAL_KM + perigee_alt_km
        a_km = r_perigee_km / (1.0 - eccentricity)
    else:
        raise ValueError("Provide either altitude_km or semi_major_axis_km.")

    if perigee_alt_km < 120.0:
        raise ValueError(
            f"Perigee altitude ({perigee_alt_km:.1f} km) drops below 120 km Kármán/atmospheric re-entry threshold."
        )

    r_apogee_km = a_km * (1.0 + eccentricity)
    apogee_alt_km = r_apogee_km - R_EARTH_EQUATORIAL_KM
    period_s = 2.0 * math.pi * math.sqrt((a_km**3) / MU_EARTH_KM3_S2)
    period_min = period_s / 60.0
    mean_motion_rev_day = 1440.0 / period_min
    specific_energy = -MU_EARTH_KM3_S2 / (2.0 * a_km)
    specific_ang_mom = math.sqrt(MU_EARTH_KM3_S2 * a_km * (1.0 - eccentricity * eccentricity))

    v_perigee_km_s = math.sqrt(MU_EARTH_KM3_S2 * (2.0 / r_perigee_km - 1.0 / a_km))
    v_apogee_km_s = math.sqrt(MU_EARTH_KM3_S2 * (2.0 / r_apogee_km - 1.0 / a_km))
    v_circular_ref_km_s = math.sqrt(MU_EARTH_KM3_S2 / a_km)

    # Pre-compute J2 secular precession & exponential drag rates so perturbations evolve the simulated orbit directly.
    p_km = a_km * (1.0 - eccentricity * eccentricity)
    n_rad_s = (2.0 * math.pi) / period_s
    inc_rad = math.radians(inclination_deg)
    j2_factor = 1.5 * J2_EARTH * ((R_EARTH_EQUATORIAL_KM / p_km) ** 2) * n_rad_s
    raan_dot_deg_day = math.degrees(-j2_factor * math.cos(inc_rad)) * 86400.0
    argp_dot_deg_day = math.degrees(0.5 * j2_factor * (5.0 * (math.cos(inc_rad) ** 2) - 1.0)) * 86400.0

    # Sun-synchronous critical inclination: cos(i) = -omega_sun / (-1.5 * J2 * (R_E/p)^2 * n)
    omega_sun_rad_s = (2.0 * math.pi) / (365.24219 * 86400.0)
    cos_sso = -omega_sun_rad_s / max(1e-12, j2_factor)
    sso_inc_deg = round(math.degrees(math.acos(cos_sso)), 2) if -1.0 <= cos_sso <= 1.0 else None

    rho = _atm_density_kg_m3(perigee_alt_km)
    cd = 2.2
    v_perigee_ms = v_perigee_km_s * 1000.0
    da_dt_m_per_day = 0.0
    if rho > 0.0:
        da_dt_m_per_day = -(rho * cd * max(0.001, area_to_mass_m2_kg) * (a_km * 1000.0) * v_perigee_ms * 86400.0) * (
            0.35 if eccentricity > 0.05 else 1.0
        )

    base_rot = _perifocal_to_eci_matrix(
        math.radians(raan_deg),
        inc_rad,
        math.radians(arg_perigee_deg),
    )

    n_steps = max(36, min(360, int(steps)))
    m0_rad = math.radians(initial_anomaly_deg)
    omega_earth_rad_s = 2.0 * math.pi / (SIDEREAL_DAY_MIN * 60.0)

    orbit_points: list[dict[str, Any]] = []
    ground_track_segments: list[list[dict[str, float]]] = [[]]

    for idx in range(n_steps + 1):
        frac = idx / n_steps
        t_sec = frac * period_s
        dt_days = t_sec / 86400.0
        a_step = (
            max(R_EARTH_EQUATORIAL_KM + 120.5, a_km + (da_dt_m_per_day / 1000.0) * dt_days)
            if (include_drag and da_dt_m_per_day != 0.0)
            else a_km
        )
        if include_j2:
            rot = _perifocal_to_eci_matrix(
                math.radians(raan_deg + raan_dot_deg_day * dt_days),
                inc_rad,
                math.radians(arg_perigee_deg + argp_dot_deg_day * dt_days),
            )
        else:
            rot = base_rot

        m_rad = m0_rad + 2.0 * math.pi * frac
        e_anom = _solve_kepler(m_rad, eccentricity)
        cos_e, sin_e = math.cos(e_anom), math.sin(e_anom)
        r_mag = a_step * (1.0 - eccentricity * cos_e)

        # Perifocal position & velocity
        x_p = a_step * (cos_e - eccentricity)
        y_p = a_step * math.sqrt(1.0 - eccentricity * eccentricity) * sin_e
        fac = math.sqrt(MU_EARTH_KM3_S2 * a_step) / r_mag
        vx_p = -fac * sin_e
        vy_p = fac * math.sqrt(1.0 - eccentricity * eccentricity) * cos_e

        r_eci = rot @ np.array([x_p, y_p, 0.0])
        v_eci = rot @ np.array([vx_p, vy_p, 0.0])
        speed = float(np.linalg.norm(v_eci))

        # Idealized rotating-Earth subpoint (spherical Earth model for educational ground track)
        theta_g = omega_earth_rad_s * t_sec
        x_ef = r_eci[0] * math.cos(theta_g) + r_eci[1] * math.sin(theta_g)
        y_ef = -r_eci[0] * math.sin(theta_g) + r_eci[1] * math.cos(theta_g)
        z_ef = r_eci[2]
        lat_deg = math.degrees(math.atan2(z_ef, math.hypot(x_ef, y_ef)))
        lon_deg = math.degrees(math.atan2(y_ef, x_ef))

        orbit_points.append(
            {
                "step": idx,
                "t_min": round(t_sec / 60.0, 3),
                "eci_km": [round(float(v), 3) for v in r_eci],
                "vel_km_s": [round(float(v), 4) for v in v_eci],
                "speed_km_s": round(speed, 4),
                "altitude_km": round(r_mag - R_EARTH_EQUATORIAL_KM, 3),
                "lat_deg": round(lat_deg, 4),
                "lon_deg": round(lon_deg, 4),
            }
        )

        if ground_track_segments[-1] and abs(lon_deg - ground_track_segments[-1][-1]["lon_deg"]) > 180.0:
            ground_track_segments.append([])
        ground_track_segments[-1].append({"lat_deg": round(lat_deg, 4), "lon_deg": round(lon_deg, 4)})

    regime = classify_orbital_regime(
        period_min=period_min,
        eccentricity=eccentricity,
        inclination_deg=inclination_deg,
        perigee_km=perigee_alt_km,
        apogee_km=apogee_alt_km,
    )

    lim_list = [
        "Hypothetical educational simulation only — NOT a cataloged satellite.",
        "Visual trajectory trace illustrates single-revolution Keplerian conic geometry."
        if not include_j2 and not include_drag
        else "Analytical J2 secular rates & piecewise exponential atmosphere provide first-order educational perturbation intuition, not high-precision numerical integration.",
    ]

    provenance = build_provenance(
        source="ORBIT Idealized Two-Body + Analytical Perturbation Lab",
        data_epoch_utc=None,
        retrieved_at_utc=None,
        calculation_time_utc=datetime.now(UTC),
        propagation_model="Keplerian Two-Body + Analytical J2/Drag Diagnostics"
        if (include_j2 or include_drag)
        else "Idealized Two-Body Keplerian Equation Solver",
        coordinate_frame="Geocentric Equatorial Inertial (ECI) + Idealized Rotating Subpoint",
        units="km, km/s, minutes, degrees",
        value_origin="HYPOTHETICAL_SIMULATION",
        extra_limitations=lim_list,
    )

    return {
        "label": label,
        "is_hypothetical": True,
        "parameters": {
            "semi_major_axis_km": round(a_km, 3),
            "perigee_altitude_km": round(perigee_alt_km, 3),
            "apogee_altitude_km": round(apogee_alt_km, 3),
            "eccentricity": eccentricity,
            "inclination_deg": inclination_deg,
            "raan_deg": raan_deg,
            "arg_perigee_deg": arg_perigee_deg,
            "initial_anomaly_deg": initial_anomaly_deg,
            "include_j2": include_j2,
            "include_drag": include_drag,
        },
        "derived_metrics": {
            "regime": regime,
            "orbital_period_min": round(period_min, 3),
            "mean_motion_rev_day": round(mean_motion_rev_day, 5),
            "perigee_speed_km_s": round(v_perigee_km_s, 4),
            "apogee_speed_km_s": round(v_apogee_km_s, 4),
            "circular_reference_speed_km_s": round(v_circular_ref_km_s, 4),
            "specific_energy_km2_s2": round(specific_energy, 4),
            "specific_angular_momentum_km2_s": round(specific_ang_mom, 2),
        },
        "perturbation_metrics": {
            "j2_enabled": include_j2,
            "drag_enabled": include_drag,
            "raan_drift_deg_per_day": round(raan_dot_deg_day, 4),
            "arg_perigee_drift_deg_per_day": round(argp_dot_deg_day, 4),
            "sun_synchronous_inclination_deg": sso_inc_deg,
            "perigee_atm_density_kg_m3": float(f"{rho:.3e}"),
            "estimated_sma_decay_m_per_day": round(da_dt_m_per_day, 3),
            "drag_note": (
                "Atmospheric drag negligible above ~1,000 km."
                if perigee_alt_km > 1000.0
                else (
                    "Rapid aerodynamic decay zone (< 300 km)."
                    if perigee_alt_km < 300.0
                    else "Gradual thermospheric drag zone (solar-cycle sensitive)."
                )
            ),
        },
        "orbit_samples": orbit_points,
        "ground_track_segments": ground_track_segments,
        "provenance": provenance,
    }


def compute_geometric_observer_visibility(
    sat_ecef_km: list[float],
    observer_lat_deg: float,
    observer_lon_deg: float,
    observer_alt_m: float = 0.0,
) -> dict[str, Any]:
    """Compute geometric elevation & azimuth from an observer to a satellite ECEF coordinate.

    Explicitly separates geometric line-of-sight above horizon from actual optical naked-eye visibility.
    """
    lat = math.radians(observer_lat_deg)
    lon = math.radians(observer_lon_deg)
    a = R_EARTH_EQUATORIAL_KM
    f = 1.0 / 298.257223563
    e2 = f * (2.0 - f)
    sin_lat, cos_lat = math.sin(lat), math.cos(lat)
    n = a / math.sqrt(1.0 - e2 * sin_lat * sin_lat)
    alt_km = observer_alt_m / 1000.0

    obs_x = (n + alt_km) * cos_lat * math.cos(lon)
    obs_y = (n + alt_km) * cos_lat * math.sin(lon)
    obs_z = (n * (1.0 - e2) + alt_km) * sin_lat

    dx = sat_ecef_km[0] - obs_x
    dy = sat_ecef_km[1] - obs_y
    dz = sat_ecef_km[2] - obs_z
    slant_range_km = math.sqrt(dx * dx + dy * dy + dz * dz)

    # Topocentric South-East-Zenith -> East-North-Up
    sin_lon, cos_lon = math.sin(lon), math.cos(lon)
    east = -sin_lon * dx + cos_lon * dy
    north = -sin_lat * cos_lon * dx - sin_lat * sin_lon * dy + cos_lat * dz
    up = cos_lat * cos_lon * dx + cos_lat * sin_lon * dy + sin_lat * dz

    elevation_deg = math.degrees(math.asin(max(-1.0, min(1.0, up / max(1e-9, slant_range_km)))))
    azimuth_deg = math.degrees(math.atan2(east, north)) % 360.0
    geometric_los = elevation_deg > 0.0

    return {
        "observer": {
            "latitude_deg": observer_lat_deg,
            "longitude_deg": observer_lon_deg,
            "altitude_m": observer_alt_m,
        },
        "geometric_line_of_sight": geometric_los,
        "elevation_deg": round(elevation_deg, 2),
        "azimuth_deg": round(azimuth_deg, 2),
        "slant_range_km": round(slant_range_km, 2),
        "naked_eye_visibility_status": "Not assessable from geometry alone",
        "visibility_caveats": [
            "Geometric line-of-sight only confirms the object is above the local mathematical horizon.",
            "Actual visual observation requires sunlight illumination of the object, dark sky at observer site, cloud-free atmosphere, and sufficient apparent magnitude / radar cross-section.",
        ],
    }


def plan_orbital_maneuver(
    initial_altitude_km: float,
    target_altitude_km: float,
    inclination_deg: float = 51.6,
    plane_change_deg: float = 0.0,
) -> dict[str, Any]:
    """Compute an educational Hohmann transfer + optional simple inclination change maneuver."""
    r1 = R_EARTH_EQUATORIAL_KM + float(initial_altitude_km)
    r2 = R_EARTH_EQUATORIAL_KM + float(target_altitude_km)
    a_tx = 0.5 * (r1 + r2)
    e_tx = abs(r2 - r1) / (r1 + r2)

    v1 = math.sqrt(MU_EARTH_KM3_S2 / r1)
    v2 = math.sqrt(MU_EARTH_KM3_S2 / r2)
    v_tx_p = math.sqrt(MU_EARTH_KM3_S2 * (2.0 / r1 - 1.0 / a_tx))
    v_tx_a = math.sqrt(MU_EARTH_KM3_S2 * (2.0 / r2 - 1.0 / a_tx))

    dv1 = abs(v_tx_p - v1)
    # Optional combined or terminal plane change at apoapsis/target radius
    d_inc_rad = math.radians(abs(float(plane_change_deg)))
    if d_inc_rad > 1e-6:
        # Cosine law for simultaneous circularization + inclination burn at node
        dv2 = math.sqrt(max(0.0, v2 * v2 + v_tx_a * v_tx_a - 2.0 * v2 * v_tx_a * math.cos(d_inc_rad)))
    else:
        dv2 = abs(v2 - v_tx_a)

    transfer_time_s = math.pi * math.sqrt((a_tx**3) / MU_EARTH_KM3_S2)

    # Generate 3D ECI sample points for Initial, Half-Transfer Ellipse, and Target Orbits
    init_orbit = simulate_two_body_orbit(
        altitude_km=initial_altitude_km,
        eccentricity=0.0,
        inclination_deg=inclination_deg,
        steps=90,
        label="Initial Orbit",
    )
    targ_orbit = simulate_two_body_orbit(
        altitude_km=target_altitude_km,
        eccentricity=0.0,
        inclination_deg=min(180.0, max(0.0, inclination_deg + plane_change_deg)),
        steps=90,
        label="Target Orbit",
    )
    tx_alt_perigee = min(initial_altitude_km, target_altitude_km)
    tx_orbit = simulate_two_body_orbit(
        altitude_km=tx_alt_perigee,
        eccentricity=min(0.94, e_tx),
        inclination_deg=inclination_deg,
        arg_perigee_deg=0.0 if target_altitude_km >= initial_altitude_km else 180.0,
        steps=100,
        label="Hohmann Transfer",
    )
    half_len = len(tx_orbit["orbit_samples"]) // 2 + 1

    return {
        "maneuver_type": "Hohmann Transfer" + (" + Inclination Change" if abs(plane_change_deg) > 1e-4 else ""),
        "initial_altitude_km": round(float(initial_altitude_km), 2),
        "target_altitude_km": round(float(target_altitude_km), 2),
        "plane_change_deg": round(float(plane_change_deg), 2),
        "delta_v1_km_s": round(dv1, 4),
        "delta_v2_km_s": round(dv2, 4),
        "total_delta_v_km_s": round(dv1 + dv2, 4),
        "transfer_time_min": round(transfer_time_s / 60.0, 2),
        "transfer_eccentricity": round(e_tx, 5),
        "transfer_semi_major_axis_km": round(a_tx, 2),
        "orbits": {
            "initial_eci_km": [s["eci_km"] for s in init_orbit["orbit_samples"]],
            "transfer_eci_km": [s["eci_km"] for s in tx_orbit["orbit_samples"][:half_len]],
            "target_eci_km": [s["eci_km"] for s in targ_orbit["orbit_samples"]],
        },
        "provenance": init_orbit["provenance"],
    }


def compute_observer_passes(
    omm_dict: dict[str, Any],
    observer_lat_deg: float,
    observer_lon_deg: float,
    observer_alt_m: float = 0.0,
    start_dt_utc: datetime | None = None,
    days: int = 5,
    min_elevation_deg: float = 10.0,
) -> dict[str, Any]:
    """Compute multi-day topocentric passes with cylindrical Earth-shadow satellite illumination check."""
    start_dt = ensure_utc(start_dt_utc or datetime.now(UTC))
    bounded_days = max(1, min(7, int(days)))
    min_el = max(0.0, min(60.0, float(min_elevation_deg)))
    step_sec = 30.0
    total_sec = bounded_days * 86400.0
    n_samples = int(total_sec / step_sec) + 1
    times_sec = np.linspace(0.0, total_sec, n_samples)

    ts = get_timescale()
    sat = build_skyfield_satellite(omm_dict, ts)
    jd0, fr0 = jday(
        start_dt.year,
        start_dt.month,
        start_dt.day,
        start_dt.hour,
        start_dt.minute,
        start_dt.second + start_dt.microsecond / 1_000_000.0,
    )
    jd_arr = np.full(n_samples, jd0, dtype=float)
    fr_arr = fr0 + (times_sec / 86400.0)
    err_arr, r_teme_arr, _ = sat.model.sgp4_array(jd_arr, fr_arr)

    # GMST rotation angles across all timestamps (IAU 1982 GMST expression matching satellite.js)
    jd_full = jd_arr + fr_arr
    tut1 = (jd_full - 2451545.0) / 36525.0
    gmst_sec = (
        67310.54841
        + (876600.0 * 3600.0 + 8640184.812866) * tut1
        + 0.093104 * (tut1**2)
        - 6.2e-6 * (tut1**3)
    )
    theta = (gmst_sec * (2.0 * math.pi / 86400.0)) % (2.0 * math.pi)
    cos_t, sin_t = np.cos(theta), np.sin(theta)

    x_ecf = cos_t * r_teme_arr[:, 0] + sin_t * r_teme_arr[:, 1]
    y_ecf = -sin_t * r_teme_arr[:, 0] + cos_t * r_teme_arr[:, 1]
    z_ecf = r_teme_arr[:, 2]

    lat = math.radians(observer_lat_deg)
    lon = math.radians(observer_lon_deg)
    e2 = WGS84_FLATTENING * (2.0 - WGS84_FLATTENING)
    sin_lat, cos_lat = math.sin(lat), math.cos(lat)
    sin_lon, cos_lon = math.sin(lon), math.cos(lon)
    n_earth = R_EARTH_EQUATORIAL_KM / math.sqrt(1.0 - e2 * sin_lat * sin_lat)
    alt_km = observer_alt_m / 1000.0

    obs_x = (n_earth + alt_km) * cos_lat * cos_lon
    obs_y = (n_earth + alt_km) * cos_lat * sin_lon
    obs_z = (n_earth * (1.0 - e2) + alt_km) * sin_lat

    dx = x_ecf - obs_x
    dy = y_ecf - obs_y
    dz = z_ecf - obs_z
    slant = np.sqrt(dx * dx + dy * dy + dz * dz)

    east = -sin_lon * dx + cos_lon * dy
    north = -sin_lat * cos_lon * dx - sin_lat * sin_lon * dy + cos_lat * dz
    up = cos_lat * cos_lon * dx + cos_lat * sin_lon * dy + sin_lat * dz

    valid = (err_arr == 0) & np.isfinite(slant) & (slant > 1e-6)
    el_deg = np.where(valid, np.degrees(np.arcsin(np.clip(up / np.maximum(1e-6, slant), -1.0, 1.0))), -90.0)
    az_deg = np.degrees(np.arctan2(east, north)) % 360.0

    above = (el_deg >= min_el) & valid
    passes: list[dict[str, Any]] = []
    idx = 0
    while idx < n_samples:
        if not above[idx]:
            idx += 1
            continue
        start_idx = idx
        while idx + 1 < n_samples and above[idx + 1]:
            idx += 1
        end_idx = idx
        sub_el = el_deg[start_idx : end_idx + 1]
        rel_peak = int(np.argmax(sub_el))
        peak_idx = start_idx + rel_peak

        aos_dt = start_dt + timedelta(seconds=float(times_sec[start_idx]))
        tca_dt = start_dt + timedelta(seconds=float(times_sec[peak_idx]))
        los_dt = start_dt + timedelta(seconds=float(times_sec[end_idx]))

        # Check satellite sunlit illumination across the full pass arc (AOS -> TCA -> LOS) + observer sky twilight
        sun_eci = _sun_direction_eci(tca_dt)
        sunlit_count = 0
        pass_len = end_idx - start_idx + 1
        for k in range(start_idx, end_idx + 1):
            r_sat_k = r_teme_arr[k]
            proj_k = float(np.dot(r_sat_k, sun_eci))
            shadow_k = False
            if proj_k < 0.0:
                perp_sq_k = max(0.0, float(np.dot(r_sat_k, r_sat_k)) - proj_k * proj_k)
                shadow_k = perp_sq_k < (R_EARTH_EQUATORIAL_KM * R_EARTH_EQUATORIAL_KM)
            if not shadow_k:
                sunlit_count += 1
        sunlit_fraction = sunlit_count / max(1, pass_len)
        any_sunlit = sunlit_count > 0
        illumination_status = (
            "Fully Sunlit"
            if sunlit_count == pass_len
            else ("Partially Sunlit" if any_sunlit else "In Earth Shadow")
        )

        # Standard Bennett optical atmospheric refraction adjustment (deg) for apparent peak elevation
        el_peak_geom = float(el_deg[peak_idx])
        refraction_deg = (
            (1.02 / math.tan(math.radians(el_peak_geom + 10.3 / (el_peak_geom + 5.11)))) / 60.0
            if el_peak_geom >= -0.5
            else 0.0
        )
        apparent_max_el = min(90.0, el_peak_geom + refraction_deg)

        # Rotate sun vector into ECEF at peak_idx to measure solar elevation at ground site
        th_p = float(theta[peak_idx])
        sx_ecf = math.cos(th_p) * sun_eci[0] + math.sin(th_p) * sun_eci[1]
        sy_ecf = -math.sin(th_p) * sun_eci[0] + math.cos(th_p) * sun_eci[1]
        sz_ecf = sun_eci[2]
        obs_zenith_ecf = np.array([cos_lat * cos_lon, cos_lat * sin_lon, sin_lat], dtype=float)
        sun_el_site_deg = math.degrees(
            math.asin(max(-1.0, min(1.0, float(np.dot(obs_zenith_ecf, [sx_ecf, sy_ecf, sz_ecf])))))
        )
        if sun_el_site_deg > 0.0:
            sky_cond = "Daylight"
        elif sun_el_site_deg > -6.0:
            sky_cond = "Civil Twilight"
        elif sun_el_site_deg > -18.0:
            sky_cond = "Dark Twilight"
        else:
            sky_cond = "Astronomical Night"

        passes.append(
            {
                "pass_index": len(passes) + 1,
                "aos_utc": aos_dt.isoformat(),
                "tca_utc": tca_dt.isoformat(),
                "los_utc": los_dt.isoformat(),
                "duration_sec": int(round((los_dt - aos_dt).total_seconds())),
                "max_elevation_deg": round(el_peak_geom, 2),
                "apparent_max_elevation_deg": round(apparent_max_el, 2),
                "aos_azimuth_deg": round(float(az_deg[start_idx]), 1),
                "tca_azimuth_deg": round(float(az_deg[peak_idx]), 1),
                "los_azimuth_deg": round(float(az_deg[end_idx]), 1),
                "min_slant_range_km": round(float(slant[peak_idx]), 1),
                "satellite_sunlit": any_sunlit,
                "sunlit_fraction": round(sunlit_fraction, 2),
                "illumination_status": illumination_status,
                "ground_sky_condition": sky_cond,
                "likely_visually_favorable": any_sunlit and (-18.0 <= sun_el_site_deg <= -3.0),
            }
        )
        if len(passes) >= 200:
            break
        idx += 1

    epoch_dt = ensure_utc(datetime.fromisoformat(str(omm_dict["EPOCH"]).replace("Z", "+00:00")))
    return {
        "norad_cat_id": int(omm_dict["NORAD_CAT_ID"]),
        "object_name": str(omm_dict["OBJECT_NAME"]),
        "observer": {
            "latitude_deg": observer_lat_deg,
            "longitude_deg": observer_lon_deg,
            "altitude_m": observer_alt_m,
        },
        "window_days": bounded_days,
        "min_elevation_deg": min_el,
        "passes_found": len(passes),
        "passes": passes,
        "provenance": build_provenance(
            source="ORBIT Topocentric Pass Predictor (SGP4 + GMST + Meeus Solar Shadow)",
            data_epoch_utc=epoch_dt,
            retrieved_at_utc=None,
            calculation_time_utc=datetime.now(UTC),
            propagation_model="SGP4 (sgp4_array) + WGS-84 ENU Topocentric Transform",
            coordinate_frame="TEME -> ECEF (GMST) -> Topocentric ENU Horizon",
            units="degrees, km, seconds UTC",
            value_origin="CALCULATED_MODEL_ESTIMATE",
            extra_limitations=[
                "Illumination uses spherical-Earth cylindrical shadow & Meeus solar vector; neglects atmospheric refraction & weather.",
                "Naked-eye brightness also depends on target attitude, phase angle, and optical cross-section.",
            ],
        ),
    }


def build_passes_ics(passes_payload: dict[str, Any]) -> str:
    """Format predicted passes into an RFC-5545 iCalendar (.ics) schedule."""
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//ORBIT//Orbital Pass Predictor//EN",
        "CALSCALE:GREGORIAN",
    ]
    obj_name = str(passes_payload["object_name"])
    norad = passes_payload["norad_cat_id"]
    for p in passes_payload.get("passes", []):
        dt_s = datetime.fromisoformat(p["aos_utc"]).astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")
        dt_e = datetime.fromisoformat(p["los_utc"]).astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")
        status = "Sunlit" if p["satellite_sunlit"] else "Eclipsed"
        lines.extend(
            [
                "BEGIN:VEVENT",
                f"UID:orbit-{norad}-{p['pass_index']}@orbit.local",
                f"DTSTAMP:{dt_s}",
                f"DTSTART:{dt_s}",
                f"DTEND:{dt_e}",
                f"SUMMARY:{obj_name} (#{norad}) Pass — Max El {p['max_elevation_deg']} deg ({status})",
                f"DESCRIPTION:AOS Az {p['aos_azimuth_deg']} deg -> Max El {p['max_elevation_deg']} deg @ {p['tca_azimuth_deg']} deg -> LOS Az {p['los_azimuth_deg']} deg | Range {p['min_slant_range_km']} km | Sky: {p['ground_sky_condition']}",
                "END:VEVENT",
            ]
        )
    lines.append("END:VCALENDAR")
    return "\r\n".join(lines) + "\r\n"
