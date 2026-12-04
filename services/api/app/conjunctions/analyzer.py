from __future__ import annotations

import time
from datetime import UTC, datetime, timedelta
from typing import Any

import numpy as np
from scipy.optimize import minimize_scalar
from sgp4.api import jday
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.coordinates.frames import build_skyfield_satellite, ensure_utc, get_timescale
from app.models.entities import (
    AnalysisResult,
    EducationalAnalysisRun,
    OrbitalElement,
    SnapshotMembership,
    SpaceObject,
)
from app.orbital.mechanics import build_provenance, element_to_omm_dict, evaluate_epoch_staleness


def _sgp4_state_teme(sat, dt_utc: datetime) -> tuple[np.ndarray | None, np.ndarray | None, int]:
    dt = ensure_utc(dt_utc)
    sec = dt.second + dt.microsecond / 1_000_000.0
    jd, fr = jday(dt.year, dt.month, dt.day, dt.hour, dt.minute, sec)
    err, r, v = sat.model.sgp4(jd, fr)
    if err != 0 or not np.all(np.isfinite(r)) or not np.all(np.isfinite(v)):
        return None, None, err
    return np.array(r, dtype=float), np.array(v, dtype=float), 0


def analyze_pair_close_approach(
    omm_a: dict[str, Any],
    omm_b: dict[str, Any],
    start_dt_utc: datetime,
    window_hours: float = 24.0,
    coarse_step_seconds: float = 30.0,
    db: Session | None = None,
    snapshot_id: int | None = None,
    source_label: str = "CelesTrak GP/OMM (On-Demand ORBIT Educational Screening)",
) -> dict[str, Any]:
    """Perform bounded on-demand two-object close-approach estimation with SciPy scalar refinement.

    Never generates collision probabilities or fabricated covariance matrices.
    """
    t0_wall = time.perf_counter()
    if int(omm_a["NORAD_CAT_ID"]) == int(omm_b["NORAD_CAT_ID"]):
        raise ValueError("Select two distinct orbital objects for close-approach analysis.")

    bounded_hours = min(max(0.25, float(window_hours)), 168.0)  # Max 7 days
    bounded_step = min(max(5.0, float(coarse_step_seconds)), 120.0)
    total_seconds = bounded_hours * 3600.0
    # Vectorized C++ sgp4_array handles up to 25,000 samples in tens of milliseconds (~24s max step at 7 days)
    if total_seconds / bounded_step > 25000:
        bounded_step = total_seconds / 25000.0

    start_dt = ensure_utc(start_dt_utc)
    ts = get_timescale()
    sat_a = build_skyfield_satellite(omm_a, ts)
    sat_b = build_skyfield_satellite(omm_b, ts)

    epoch_a = ensure_utc(datetime.fromisoformat(str(omm_a["EPOCH"]).replace("Z", "+00:00")))
    epoch_b = ensure_utc(datetime.fromisoformat(str(omm_b["EPOCH"]).replace("Z", "+00:00")))
    dse_a, warn_a = evaluate_epoch_staleness(epoch_a, start_dt + timedelta(hours=bounded_hours / 2.0))
    dse_b, warn_b = evaluate_epoch_staleness(epoch_b, start_dt + timedelta(hours=bounded_hours / 2.0))

    n_samples = int(total_seconds / bounded_step) + 1
    times_sec = np.linspace(0.0, total_seconds, n_samples)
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
    err_a, ra_arr, va_arr = sat_a.model.sgp4_array(jd_arr, fr_arr)
    err_b, rb_arr, vb_arr = sat_b.model.sgp4_array(jd_arr, fr_arr)

    valid_a = (err_a == 0) & np.all(np.isfinite(ra_arr), axis=1) & np.all(np.isfinite(va_arr), axis=1)
    valid_b = (err_b == 0) & np.all(np.isfinite(rb_arr), axis=1) & np.all(np.isfinite(vb_arr), axis=1)
    valid_mask = valid_a & valid_b

    distances = np.full(n_samples, np.nan, dtype=float)
    rel_speeds = np.full(n_samples, np.nan, dtype=float)
    if np.any(valid_mask):
        distances[valid_mask] = np.linalg.norm(ra_arr[valid_mask] - rb_arr[valid_mask], axis=1)
        rel_speeds[valid_mask] = np.linalg.norm(va_arr[valid_mask] - vb_arr[valid_mask], axis=1)
    if not np.any(valid_mask):
        raise ValueError("Unable to propagate either object reliably across the selected time window.")

    # Identify candidate local minima (plus global minimum across coarse grid)
    candidate_indices: list[int] = []
    for idx in range(1, n_samples - 1):
        if valid_mask[idx - 1] and valid_mask[idx] and valid_mask[idx + 1] and (
            distances[idx] <= distances[idx - 1] and distances[idx] <= distances[idx + 1]
        ):
            candidate_indices.append(idx)

    global_min_idx = int(np.nanargmin(distances))
    if global_min_idx not in candidate_indices:
        candidate_indices.append(global_min_idx)

    # Sort candidate minima by coarse distance and refine top 5 numerically using SciPy minimize_scalar
    candidate_indices.sort(key=lambda i: distances[i])
    refined_encounters: list[dict[str, Any]] = []

    def separation_at_sec(offset_sec: float) -> float:
        dt_eval = start_dt + timedelta(seconds=float(offset_sec))
        ra, _, _ = _sgp4_state_teme(sat_a, dt_eval)
        rb, _, _ = _sgp4_state_teme(sat_b, dt_eval)
        if ra is None or rb is None:
            return 1e12
        return float(np.linalg.norm(ra - rb))

    for idx in candidate_indices[:5]:
        lo = float(times_sec[max(0, idx - 1)])
        hi = float(times_sec[min(n_samples - 1, idx + 1)])
        if hi <= lo:
            best_sec = float(times_sec[idx])
        else:
            res = minimize_scalar(
                separation_at_sec,
                bounds=(lo, hi),
                method="bounded",
                options={"xatol": 0.05},
            )
            best_sec = float(res.x)

        tca_dt = start_dt + timedelta(seconds=best_sec)
        ra, va, _ = _sgp4_state_teme(sat_a, tca_dt)
        rb, vb, _ = _sgp4_state_teme(sat_b, tca_dt)
        if ra is None or rb is None or va is None or vb is None:
            continue
        sep_km = float(np.linalg.norm(ra - rb))
        rel_v_km_s = float(np.linalg.norm(va - vb))
        refined_encounters.append(
            {
                "tca_utc": tca_dt.isoformat(),
                "offset_seconds": round(best_sec, 3),
                "min_separation_km": round(sep_km, 4),
                "relative_speed_km_s": round(rel_v_km_s, 4),
                "position_a_teme_km": [round(float(x), 4) for x in ra],
                "position_b_teme_km": [round(float(x), 4) for x in rb],
            }
        )

    if not refined_encounters:
        raise ValueError("Numerical refinement failed to converge on a valid encounter.")

    refined_encounters.sort(key=lambda item: item["min_separation_km"])
    closest = refined_encounters[0]

    # Downsample distance curve to max 240 points while preserving the closest-approach minimum vertex
    chart_stride = max(1, n_samples // 240)
    sample_indices = sorted(set(range(0, n_samples, chart_stride)) | {global_min_idx})
    distance_series = []
    for idx in sample_indices:
        if valid_mask[idx]:
            sample_dt = start_dt + timedelta(seconds=float(times_sec[idx]))
            distance_series.append(
                {
                    "t_utc": sample_dt.isoformat(),
                    "hours_from_start": round(float(times_sec[idx]) / 3600.0, 4),
                    "separation_km": round(float(distances[idx]), 3),
                    "relative_speed_km_s": round(float(rel_speeds[idx]), 3),
                }
            )

    # Local encounter trajectory (±15 minutes around TCA at 30s steps)
    tca_dt = datetime.fromisoformat(closest["tca_utc"])
    local_track_a = []
    local_track_b = []
    for dt_off in range(-900, 901, 60):
        dt_pt = tca_dt + timedelta(seconds=dt_off)
        ra, _, _ = _sgp4_state_teme(sat_a, dt_pt)
        rb, _, _ = _sgp4_state_teme(sat_b, dt_pt)
        if ra is not None and rb is not None:
            local_track_a.append({"t_offset_s": dt_off, "xyz_km": [round(float(x), 3) for x in ra]})
            local_track_b.append({"t_offset_s": dt_off, "xyz_km": [round(float(x), 3) for x in rb]})

    warnings: list[str] = []
    if warn_a:
        warnings.append(f"Object A ({omm_a['OBJECT_NAME']}): {warn_a}")
    if warn_b:
        warnings.append(f"Object B ({omm_b['OBJECT_NAME']}): {warn_b}")
    warnings.append("No orbital covariance or physical cross-section radius is available in GP elements.")

    duration_ms = round((time.perf_counter() - t0_wall) * 1000.0, 2)
    provenance = build_provenance(
        source=source_label,
        data_epoch_utc=epoch_a,
        retrieved_at_utc=None,
        calculation_time_utc=datetime.now(UTC),
        propagation_model="SGP4 (TEME) + SciPy Bounded Brent Refinement",
        coordinate_frame="TEME (True Equator Mean Equinox)",
        units="km, km/s, seconds UTC",
        value_origin="CALCULATED_MODEL_ESTIMATE",
        stale_warning=" | ".join([w for w in [warn_a, warn_b] if w]) or None,
        extra_limitations=[
            "A predicted minimum separation is NOT a collision probability.",
            "Failure to detect an encounter within this bounded window does not imply no conjunction exists outside it.",
        ],
    )

    result_payload: dict[str, Any] = {
        "object_a": {
            "norad_cat_id": int(omm_a["NORAD_CAT_ID"]),
            "object_name": str(omm_a["OBJECT_NAME"]),
            "epoch_utc": epoch_a.isoformat(),
            "days_since_epoch_at_midpoint": round(dse_a, 3),
        },
        "object_b": {
            "norad_cat_id": int(omm_b["NORAD_CAT_ID"]),
            "object_name": str(omm_b["OBJECT_NAME"]),
            "epoch_utc": epoch_b.isoformat(),
            "days_since_epoch_at_midpoint": round(dse_b, 3),
        },
        "analysis_window": {
            "start_utc": start_dt.isoformat(),
            "end_utc": (start_dt + timedelta(hours=bounded_hours)).isoformat(),
            "duration_hours": bounded_hours,
            "coarse_step_seconds": round(bounded_step, 2),
            "coarse_samples": n_samples,
        },
        "closest_approach": closest,
        "candidate_minima": refined_encounters,
        "collision_probability_status": "Not assessable from the available orbital elements.",
        "distance_series": distance_series,
        "local_encounter_tracks": {
            "object_a_teme": local_track_a,
            "object_b_teme": local_track_b,
        },
        "warnings": warnings,
        "duration_ms": duration_ms,
        "provenance": provenance,
    }

    if db is not None:
        run = EducationalAnalysisRun(
            analysis_type="CLOSE_APPROACH_PAIR",
            snapshot_id=snapshot_id,
            parameters_json={
                "norad_a": int(omm_a["NORAD_CAT_ID"]),
                "norad_b": int(omm_b["NORAD_CAT_ID"]),
                "start_utc": start_dt.isoformat(),
                "window_hours": bounded_hours,
            },
            status="COMPLETED",
            duration_ms=duration_ms,
        )
        db.add(run)
        db.flush()
        run_id = run.id
        db.add(
            AnalysisResult(
                run_id=run_id,
                summary_json={
                    "closest_approach": closest,
                    "collision_probability_status": result_payload["collision_probability_status"],
                },
                provenance_json=provenance,
            )
        )
        db.commit()
        result_payload["analysis_run_id"] = run_id

    return result_payload


def screen_target_against_catalog(
    db: Session,
    target_norad_cat_id: int,
    snapshot_id: int,
    start_dt_utc: datetime,
    window_hours: float = 24.0,
    threshold_km: float = 50.0,
    max_candidates: int = 1200,
) -> dict[str, Any]:
    """One-vs-catalog educational close-approach pre-screener using apogee/perigee shell overlap + sgp4_array."""
    t0_wall = time.perf_counter()
    start_dt = ensure_utc(start_dt_utc)
    bounded_hours = min(max(1.0, float(window_hours)), 72.0)
    bounded_thresh = min(max(2.0, float(threshold_km)), 500.0)
    step_sec = 45.0 if bounded_hours <= 48.0 else 60.0
    total_sec = bounded_hours * 3600.0
    n_samples = int(total_sec / step_sec) + 1
    times_sec = np.linspace(0.0, total_sec, n_samples)

    target_row = db.execute(
        select(SpaceObject, OrbitalElement)
        .join(SnapshotMembership, SnapshotMembership.norad_cat_id == SpaceObject.norad_cat_id)
        .join(OrbitalElement, OrbitalElement.id == SnapshotMembership.orbital_element_id)
        .where(
            SnapshotMembership.snapshot_id == snapshot_id,
            SpaceObject.norad_cat_id == target_norad_cat_id,
        )
    ).first()
    if target_row is None:
        raise ValueError(f"Target NORAD {target_norad_cat_id} not found in snapshot #{snapshot_id}.")

    t_obj, t_elem = target_row
    alt_margin_km = max(75.0, bounded_thresh * 1.5)
    t_perigee = t_elem.perigee_km - alt_margin_km
    t_apogee = t_elem.apogee_km + alt_margin_km
    target_mean_alt = 0.5 * (t_elem.perigee_km + t_elem.apogee_km)
    max_cand = max(50, min(2000, max_candidates))

    shell_where = (
        SnapshotMembership.snapshot_id == snapshot_id,
        SpaceObject.norad_cat_id != target_norad_cat_id,
        OrbitalElement.perigee_km <= t_apogee,
        OrbitalElement.apogee_km >= t_perigee,
    )
    shell_total_count = (
        db.scalar(
            select(func.count(SpaceObject.norad_cat_id))
            .join(SnapshotMembership, SnapshotMembership.norad_cat_id == SpaceObject.norad_cat_id)
            .join(OrbitalElement, OrbitalElement.id == SnapshotMembership.orbital_element_id)
            .where(*shell_where)
        )
        or 0
    )

    # Deterministically prioritize overlapping objects closest to target's mean orbital altitude shell
    shell_rows = list(
        db.execute(
            select(SpaceObject, OrbitalElement)
            .join(SnapshotMembership, SnapshotMembership.norad_cat_id == SpaceObject.norad_cat_id)
            .join(OrbitalElement, OrbitalElement.id == SnapshotMembership.orbital_element_id)
            .where(*shell_where)
            .order_by(
                func.abs(((OrbitalElement.perigee_km + OrbitalElement.apogee_km) * 0.5) - target_mean_alt).asc(),
                SpaceObject.norad_cat_id.asc(),
            )
            .limit(max_cand)
        ).all()
    )

    ts = get_timescale()
    target_omm = element_to_omm_dict(t_elem, t_obj.object_name, t_obj.object_id)
    target_sat = build_skyfield_satellite(target_omm, ts)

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
    err_t, rt_arr, vt_arr = target_sat.model.sgp4_array(jd_arr, fr_arr)
    valid_t = (err_t == 0) & np.all(np.isfinite(rt_arr), axis=1) & np.all(np.isfinite(vt_arr), axis=1)
    if not np.any(valid_t):
        raise ValueError("Unable to propagate target object across the screening window.")

    coarse_hits: list[tuple[float, int, SpaceObject, OrbitalElement]] = []
    for cand_obj, cand_elem in shell_rows:
        try:
            cand_sat = build_skyfield_satellite(
                element_to_omm_dict(cand_elem, cand_obj.object_name, cand_obj.object_id),
                ts,
            )
            err_c, rc_arr, _ = cand_sat.model.sgp4_array(jd_arr, fr_arr)
            valid = valid_t & (err_c == 0) & np.all(np.isfinite(rc_arr), axis=1)
            if not np.any(valid):
                continue
            dists = np.linalg.norm(rc_arr[valid] - rt_arr[valid], axis=1)
            valid_indices = np.where(valid)[0]
            local_arg = int(np.argmin(dists))
            min_d = float(dists[local_arg])
            if min_d <= bounded_thresh * 1.6:
                coarse_hits.append((min_d, int(valid_indices[local_arg]), cand_obj, cand_elem))
        except Exception:
            continue

    coarse_hits.sort(key=lambda x: x[0])
    encounters: list[dict[str, Any]] = []

    for _, best_idx, cand_obj, cand_elem in coarse_hits[:25]:
        cand_sat = build_skyfield_satellite(
            element_to_omm_dict(cand_elem, cand_obj.object_name, cand_obj.object_id),
            ts,
        )
        lo = float(times_sec[max(0, best_idx - 1)])
        hi = float(times_sec[min(n_samples - 1, best_idx + 1)])

        def _sep(sec_off: float, c_sat=cand_sat) -> float:
            dt_eval = start_dt + timedelta(seconds=float(sec_off))
            ra, _, _ = _sgp4_state_teme(target_sat, dt_eval)
            rb, _, _ = _sgp4_state_teme(c_sat, dt_eval)
            if ra is None or rb is None:
                return 1e12
            return float(np.linalg.norm(ra - rb))

        best_sec = float(times_sec[best_idx])
        if hi > lo:
            res = minimize_scalar(_sep, bounds=(lo, hi), method="bounded", options={"xatol": 0.05})
            best_sec = float(res.x)

        tca_dt = start_dt + timedelta(seconds=best_sec)
        ra, va, _ = _sgp4_state_teme(target_sat, tca_dt)
        rb, vb, _ = _sgp4_state_teme(cand_sat, tca_dt)
        if ra is None or rb is None or va is None or vb is None:
            continue
        sep_km = float(np.linalg.norm(ra - rb))
        if sep_km > bounded_thresh:
            continue
        rel_v = float(np.linalg.norm(va - vb))
        dse_c, _ = evaluate_epoch_staleness(cand_elem.epoch, tca_dt)
        encounters.append(
            {
                "norad_cat_id": cand_obj.norad_cat_id,
                "object_name": cand_obj.object_name,
                "classification": cand_obj.classification,
                "regime": cand_elem.regime,
                "tca_utc": tca_dt.isoformat(),
                "min_separation_km": round(sep_km, 4),
                "relative_speed_km_s": round(rel_v, 4),
                "candidate_epoch_age_days": round(dse_c, 2),
                "collision_probability_status": "Not assessable from GP elements",
            }
        )

    encounters.sort(key=lambda item: item["min_separation_km"])
    duration_ms = round((time.perf_counter() - t0_wall) * 1000.0, 2)

    return {
        "target": {
            "norad_cat_id": t_obj.norad_cat_id,
            "object_name": t_obj.object_name,
            "classification": t_obj.classification,
            "regime": t_elem.regime,
            "perigee_km": round(t_elem.perigee_km, 2),
            "apogee_km": round(t_elem.apogee_km, 2),
        },
        "screening_parameters": {
            "window_hours": bounded_hours,
            "threshold_km": bounded_thresh,
            "shell_overlap_candidates_checked": len(shell_rows),
            "shell_overlap_total_in_snapshot": shell_total_count,
            "candidates_truncated": shell_total_count > len(shell_rows),
            "step_seconds": step_sec,
            "start_utc": start_dt.isoformat(),
            "end_utc": (start_dt + timedelta(hours=bounded_hours)).isoformat(),
        },
        "matches_found": len(encounters),
        "encounters": encounters,
        "duration_ms": duration_ms,
        "provenance": build_provenance(
            source="ORBIT Educational Altitude-Overlap + Vectorized SGP4 Pre-Screener",
            data_epoch_utc=t_elem.epoch,
            retrieved_at_utc=None,
            calculation_time_utc=datetime.now(UTC),
            propagation_model="Apogee/Perigee Shell Filter + sgp4_array + SciPy Refinement",
            coordinate_frame="TEME (True Equator Mean Equinox)",
            units="km, km/s, UTC",
            value_origin="CALCULATED_MODEL_ESTIMATE",
            extra_limitations=[
                "Geometric miss distance computed from public GP elements without covariance; not collision probability.",
                "Candidates capped at shell-overlapping subset ordered by query budget; not exhaustive operational conjunction assessment.",
            ],
        ),
    }
