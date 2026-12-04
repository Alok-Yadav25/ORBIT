from __future__ import annotations

import math
from datetime import UTC, datetime, timedelta

import pytest

from app.ingestion.parsers import (
    classify_object_from_metadata,
    parse_omm_csv_text,
    parse_tle_text,
)
from app.orbital.constants import MU_EARTH_KM3_S2, R_EARTH_EQUATORIAL_KM
from app.orbital.mechanics import (
    classify_orbital_regime,
    compute_trajectory,
    compute_two_body_characteristics,
    propagate_omm_at,
)
from app.simulations.simulator import compute_geometric_observer_visibility, simulate_two_body_orbit


def test_omm_csv_parsing_and_six_digit_norad_ids():
    csv_text = "\n".join(
        [
            "OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT",
            "SOYUZ-MS 29,2026-071A,2026-11-30T02:29:40.434144,15.49657432,.00074348,51.6306,198.9932,79.6878,280.4949,0,U,100057,999,59747,.88985723E-4,.4567E-4,0",
            "MALFORMED ROW,2026-999Z,INVALID_DATE,15.0,1.5,51.0,0,0,0,0,U,100058,999,1,0,0,0",
        ]
    )
    recs, warnings = parse_omm_csv_text(csv_text, catalog_group="stations")
    assert len(recs) == 1
    assert len(warnings) == 1
    assert recs[0]["norad_cat_id"] == 100057
    assert recs[0]["classification"] == "SPACE_STATION"
    assert recs[0]["regime"] == "LEO"


def test_legacy_tle_parsing_and_classification_preserves_unknown():
    tle = "\n".join(
        [
            "0 VANGUARD 1",
            "1 00005U 58002B   00179.78495062  .00000023  00000-0  28098-4 0  4753",
            "2 00005  34.2682 348.7242 1859667 331.7664  19.3264 10.82419157413667",
        ]
    )
    recs, warnings = parse_tle_text(tle, catalog_group="user-upload")
    assert not warnings
    assert len(recs) == 1
    assert recs[0]["norad_cat_id"] == 5
    # Without SATCAT metadata or specific catalog group, classification stays UNKNOWN (never guessed from name)
    assert recs[0]["classification"] == "UNKNOWN"
    assert classify_object_from_metadata(None, "unknown-upload") == "UNKNOWN"


def test_vallado_vanguard_sgp4_reference_propagation():
    """Verify against Vallado et al. standard SGP4 test case (NORAD 00005 at tsince = 0 min).

    Official Vallado reference TEME state at epoch (tsince = 0):
    r ~ (7022.465, -1400.083, 0.039) km (within WGS72 vs Skyfield precision).
    """
    tle = "\n".join(
        [
            "VANGUARD 1",
            "1 00005U 58002B   00179.78495062  .00000023  00000-0  28098-4 0  4753",
            "2 00005  34.2682 348.7242 1859667 331.7664  19.3264 10.82419157413667",
        ]
    )
    recs, _ = parse_tle_text(tle)
    omm = recs[0]["raw_record_json"]
    epoch_dt = recs[0]["epoch"]
    state = propagate_omm_at(omm, epoch_dt)
    assert state["valid"] is True
    rx, ry, rz = state["teme_position_km"]
    # Compare against Vallado Revisiting Spacetrack Report #3 reference at tsince = 0 (km)
    assert abs(rx - 7022.46529) < 0.5
    assert abs(ry - (-1400.08297)) < 0.5
    assert abs(rz - 0.03995) < 0.5
    # Verify TEME != ECEF (Earth rotation distinguishes frames!)
    assert state["teme_position_km"] != state["ecef_position_km"]


def test_two_body_and_regime_classification_boundaries():
    iss_chars = compute_two_body_characteristics(15.49657432, 0.00074348, 51.6306)
    assert abs(iss_chars["period_min"] - (1440.0 / 15.49657432)) < 1e-6
    assert 400.0 < iss_chars["perigee_km"] < 440.0
    assert iss_chars["regime"] == "LEO"

    # Inclined geosynchronous is GEO, NOT GEOSTATIONARY_LIKE
    assert classify_orbital_regime(1436.1, 0.001, 15.0, 35750.0, 35820.0) == "GEO"
    # True equatorial circular geosynchronous is GEOSTATIONARY_LIKE
    assert classify_orbital_regime(1436.07, 0.0003, 0.2, 35770.0, 35800.0) == "GEOSTATIONARY_LIKE"
    # HEO Molniya
    assert classify_orbital_regime(718.0, 0.72, 63.4, 500.0, 39800.0) == "HEO"


def test_stale_epoch_warnings_and_antimeridian_trajectory():
    omm = {
        "OBJECT_NAME": "ISS (ZARYA)",
        "OBJECT_ID": "1998-067A",
        "EPOCH": "2026-11-30T02:29:40.434144",
        "MEAN_MOTION": 15.49657432,
        "ECCENTRICITY": 0.00074348,
        "INCLINATION": 51.6306,
        "RA_OF_ASC_NODE": 198.9932,
        "ARG_OF_PERICENTER": 79.6878,
        "MEAN_ANOMALY": 280.4949,
        "EPHEMERIS_TYPE": 0,
        "CLASSIFICATION_TYPE": "U",
        "NORAD_CAT_ID": 25544,
        "ELEMENT_SET_NO": 999,
        "REV_AT_EPOCH": 59747,
        "BSTAR": 0.000088985723,
        "MEAN_MOTION_DOT": 0.00004567,
        "MEAN_MOTION_DDOT": 0.0,
    }
    epoch_dt = datetime.fromisoformat(omm["EPOCH"]).replace(tzinfo=UTC)
    stale_state = propagate_omm_at(omm, epoch_dt + timedelta(days=45))
    assert stale_state["provenance"]["stale_warning"] is not None
    assert "days from GP element epoch" in stale_state["provenance"]["stale_warning"]

    traj = compute_trajectory(omm, epoch_dt, duration_minutes=190, step_seconds=60)
    segments = traj["frames"]["ground_track_wgs84"]["segments"]
    # Across 2 full LEO orbits (~190 min), ISS must cross ±180° antimeridian -> >= 2 segments without >180° jumps
    assert len(segments) >= 2
    for seg in segments:
        for i in range(1, len(seg)):
            assert abs(seg[i]["longitude_deg"] - seg[i - 1]["longitude_deg"]) <= 180.0


def test_hypothetical_two_body_simulator_physics():
    # Circular orbit check: v = sqrt(mu / r)
    sim = simulate_two_body_orbit(altitude_km=500.0, eccentricity=0.0, inclination_deg=45.0)
    r = R_EARTH_EQUATORIAL_KM + 500.0
    expected_v = math.sqrt(MU_EARTH_KM3_S2 / r)
    assert abs(sim["derived_metrics"]["circular_reference_speed_km_s"] - expected_v) < 1e-3
    assert sim["is_hypothetical"] is True

    # Elliptical orbit check: perigee speed > apogee speed (Kepler's Second Law)
    heo = simulate_two_body_orbit(altitude_km=500.0, eccentricity=0.65, inclination_deg=63.4)
    assert heo["derived_metrics"]["perigee_speed_km_s"] > heo["derived_metrics"]["apogee_speed_km_s"]

    # Reject below-atmosphere trajectory
    with pytest.raises(ValueError):
        simulate_two_body_orbit(altitude_km=80.0, eccentricity=0.0)

    # Geometric LOS check explicitly refuses naked-eye confirmation
    vis = compute_geometric_observer_visibility([6778.0, 0.0, 0.0], 0.0, 0.0)
    assert vis["geometric_line_of_sight"] is True
    assert "Not assessable" in vis["naked_eye_visibility_status"]
