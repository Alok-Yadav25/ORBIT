from __future__ import annotations

import copy
import threading
import time
from collections import Counter, OrderedDict, defaultdict
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.coordinates.frames import (
    build_skyfield_satellite,
    ensure_utc,
    get_timescale,
    teme_to_itrf_and_geodetic,
)
from app.models.entities import DatasetSnapshot, OrbitalElement, SnapshotMembership, SpaceObject
from app.orbital.mechanics import element_to_omm_dict

_ANALYTICS_CACHE_TTL_SEC = 120.0
_ANALYTICS_CACHE_MAX_ENTRIES = 32
_analytics_cache: OrderedDict[tuple[str, int, str], tuple[float, dict[str, Any]]] = OrderedDict()
_analytics_cache_lock = threading.Lock()


def _get_cached_analytics(key: tuple[str, int, str]) -> dict[str, Any] | None:
    now = time.monotonic()
    with _analytics_cache_lock:
        entry = _analytics_cache.get(key)
        if entry is None:
            return None
        ts, payload = entry
        if (now - ts) > _ANALYTICS_CACHE_TTL_SEC:
            _analytics_cache.pop(key, None)
            return None
        _analytics_cache.move_to_end(key)
        return copy.deepcopy(payload)


def _set_cached_analytics(key: tuple[str, int, str], payload: dict[str, Any]) -> None:
    now = time.monotonic()
    with _analytics_cache_lock:
        _analytics_cache[key] = (now, copy.deepcopy(payload))
        _analytics_cache.move_to_end(key)
        while len(_analytics_cache) > _ANALYTICS_CACHE_MAX_ENTRIES:
            _analytics_cache.popitem(last=False)


def resolve_snapshot(db: Session, snapshot_id: int | None = None) -> DatasetSnapshot | None:
    if snapshot_id is not None:
        return db.get(DatasetSnapshot, snapshot_id)
    # Prefer latest live catalog snapshot (excluding isolated user uploads),
    # then latest non-upload snapshot, and fall back to any snapshot.
    for filters in (
        (DatasetSnapshot.is_fixture.is_(False), DatasetSnapshot.source_key != "user_upload"),
        (DatasetSnapshot.source_key != "user_upload",),
        (),
    ):
        stmt = (
            select(DatasetSnapshot)
            .where(*filters)
            .order_by(DatasetSnapshot.retrieved_at.desc(), DatasetSnapshot.id.desc())
            .limit(1)
        )
        snapshot = db.scalar(stmt)
        if snapshot is not None:
            return snapshot
    return None


def _fetch_snapshot_rows(db: Session, snapshot_id: int) -> list[tuple[SpaceObject, OrbitalElement, str]]:
    stmt = (
        select(SpaceObject, OrbitalElement, SnapshotMembership.catalog_group)
        .join(SnapshotMembership, SnapshotMembership.norad_cat_id == SpaceObject.norad_cat_id)
        .join(OrbitalElement, OrbitalElement.id == SnapshotMembership.orbital_element_id)
        .where(SnapshotMembership.snapshot_id == snapshot_id)
    )
    return list(db.execute(stmt).all())


def compute_catalog_overview(db: Session, snapshot_id: int | None = None) -> dict[str, Any]:
    snap = resolve_snapshot(db, snapshot_id)
    if snap is None:
        return {"available": False, "snapshot": None}

    cache_key = ("overview", snap.id, snap.content_checksum)
    cached = _get_cached_analytics(cache_key)
    if cached is not None:
        return cached

    rows = _fetch_snapshot_rows(db, snap.id)
    now = datetime.now(UTC)
    class_counts: Counter[str] = Counter()
    regime_counts: Counter[str] = Counter()
    group_counts: Counter[str] = Counter()
    launch_year_counts: Counter[str] = Counter()
    age_buckets: Counter[str] = Counter()

    for obj, elem, group_name in rows:
        class_counts[obj.classification] += 1
        regime_counts[elem.regime] += 1
        group_counts[group_name] += 1
        if obj.launch_date and len(obj.launch_date) >= 4 and obj.launch_date[:4].isdigit():
            launch_year_counts[obj.launch_date[:4]] += 1
        age_days = abs((now - ensure_utc(elem.epoch)).total_seconds()) / 86400.0
        if age_days < 1.0:
            age_buckets["< 1 day"] += 1
        elif age_days < 3.0:
            age_buckets["1-3 days"] += 1
        elif age_days < 7.0:
            age_buckets["3-7 days"] += 1
        elif age_days < 30.0:
            age_buckets["7-30 days"] += 1
        else:
            age_buckets["> 30 days"] += 1

    # Bounded propagation sanity sample across snapshot (up to 500 objects for fast response)
    ts = get_timescale()
    sample_step = max(1, len(rows) // 500)
    sampled = rows[::sample_step][:500]
    prop_ok = 0
    prop_fail = 0
    for obj, elem, _ in sampled:
        try:
            sat = build_skyfield_satellite(element_to_omm_dict(elem, obj.object_name, obj.object_id), ts)
            st = teme_to_itrf_and_geodetic(sat, now, ts)
            if st["valid"]:
                prop_ok += 1
            else:
                prop_fail += 1
        except Exception:
            prop_fail += 1

    sorted_years = [{"year": y, "count": launch_year_counts[y]} for y in sorted(launch_year_counts)]

    result = {
        "available": True,
        "snapshot": {
            "id": snap.id,
            "label": snap.snapshot_label,
            "source_key": snap.source_key,
            "is_fixture": snap.is_fixture,
            "retrieved_at": ensure_utc(snap.retrieved_at).isoformat(),
            "source_updated_at": ensure_utc(snap.source_updated_at).isoformat() if snap.source_updated_at else None,
            "valid_count": snap.valid_count,
            "rejected_count": snap.rejected_count,
            "content_checksum": snap.content_checksum,
            "groups_included": snap.groups_included,
        },
        "totals": {
            "total_objects": len(rows),
            "active_payloads": class_counts.get("ACTIVE_PAYLOAD", 0),
            "inactive_payloads": class_counts.get("INACTIVE_PAYLOAD", 0),
            "space_stations": class_counts.get("SPACE_STATION", 0),
            "total_payloads": class_counts.get("ACTIVE_PAYLOAD", 0)
            + class_counts.get("INACTIVE_PAYLOAD", 0)
            + class_counts.get("SPACE_STATION", 0),
            "debris": class_counts.get("DEBRIS", 0),
            "rocket_bodies": class_counts.get("ROCKET_BODY", 0),
            "unknown": class_counts.get("UNKNOWN", 0),
        },
        "classification_distribution": [
            {"classification": k, "count": v} for k, v in class_counts.most_common()
        ],
        "regime_distribution": [{"regime": k, "count": v} for k, v in regime_counts.most_common()],
        "group_distribution": [{"group": k, "count": v} for k, v in group_counts.most_common()],
        "launch_year_distribution": sorted_years,
        "epoch_age_distribution": [
            {"bucket": b, "count": age_buckets.get(b, 0)}
            for b in ["< 1 day", "1-3 days", "3-7 days", "7-30 days", "> 30 days"]
        ],
        "propagation_health_sample": {
            "sample_size": len(sampled),
            "propagated_ok": prop_ok,
            "propagated_failed": prop_fail,
            "timestamp_utc": now.isoformat(),
        },
    }
    _set_cached_analytics(cache_key, result)
    return result


def compute_altitude_analytics(db: Session, snapshot_id: int | None = None) -> dict[str, Any]:
    snap = resolve_snapshot(db, snapshot_id)
    if snap is None:
        return {"available": False}
    cache_key = ("altitudes", snap.id, snap.content_checksum)
    cached = _get_cached_analytics(cache_key)
    if cached is not None:
        return cached
    rows = _fetch_snapshot_rows(db, snap.id)

    # 100 km bins from 0 to 2,000 km for LEO shell inspection + broader regime bands above 2,000 km
    leo_bins: dict[int, Counter[str]] = defaultdict(Counter)
    macro_bands: dict[str, Counter[str]] = defaultdict(Counter)
    eccentricity_bins: Counter[str] = Counter()
    period_bins: Counter[str] = Counter()

    for obj, elem, _ in rows:
        mean_alt = 0.5 * (elem.perigee_km + elem.apogee_km)
        cls = obj.classification
        if mean_alt < 2000.0:
            b = max(0, int(mean_alt // 100) * 100)
            leo_bins[b][cls] += 1
            macro_bands["LEO (< 2,000 km)"][cls] += 1
        elif mean_alt < 10000.0:
            macro_bands["Lower MEO (2,000–10,000 km)"][cls] += 1
        elif mean_alt < 33000.0:
            macro_bands["Upper MEO / GNSS (10,000–33,000 km)"][cls] += 1
        elif mean_alt < 38000.0:
            macro_bands["GEO Corridor (33,000–38,000 km)"][cls] += 1
        else:
            macro_bands["Super-GEO / HEO Apogee (> 38,000 km)"][cls] += 1

        if elem.eccentricity < 0.005:
            eccentricity_bins["Near-circular (< 0.005)"] += 1
        elif elem.eccentricity < 0.05:
            eccentricity_bins["Low eccentricity (0.005–0.05)"] += 1
        elif elem.eccentricity < 0.25:
            eccentricity_bins["Moderate (0.05–0.25)"] += 1
        else:
            eccentricity_bins["Highly elliptical (>= 0.25)"] += 1

        if elem.period_min < 120:
            period_bins["< 120 min (LEO)"] += 1
        elif elem.period_min < 600:
            period_bins["120–600 min (Low MEO / Transfer)"] += 1
        elif elem.period_min < 900:
            period_bins["600–900 min (GNSS MEO)"] += 1
        elif elem.period_min <= 1500:
            period_bins["900–1,500 min (GEO / Sub-GEO)"] += 1
        else:
            period_bins["> 1,500 min (Super-GEO)"] += 1

    leo_histogram = []
    for b in range(0, 2000, 100):
        c = leo_bins[b]
        total = sum(c.values())
        leo_histogram.append(
            {
                "band_km": f"{b}-{b + 100}",
                "min_km": b,
                "max_km": b + 100,
                "total": total,
                "ACTIVE_PAYLOAD": c.get("ACTIVE_PAYLOAD", 0),
                "INACTIVE_PAYLOAD": c.get("INACTIVE_PAYLOAD", 0),
                "SPACE_STATION": c.get("SPACE_STATION", 0),
                "ROCKET_BODY": c.get("ROCKET_BODY", 0),
                "DEBRIS": c.get("DEBRIS", 0),
                "UNKNOWN": c.get("UNKNOWN", 0),
            }
        )

    macro_order = [
        "LEO (< 2,000 km)",
        "Lower MEO (2,000–10,000 km)",
        "Upper MEO / GNSS (10,000–33,000 km)",
        "GEO Corridor (33,000–38,000 km)",
        "Super-GEO / HEO Apogee (> 38,000 km)",
    ]
    macro_list = [
        {"band": band, "total": sum(macro_bands[band].values()), **dict(macro_bands[band])}
        for band in macro_order
    ]

    result = {
        "available": True,
        "snapshot_id": snap.id,
        "snapshot_label": snap.snapshot_label,
        "leo_100km_histogram": leo_histogram,
        "macro_altitude_bands": macro_list,
        "eccentricity_distribution": [{"bucket": k, "count": v} for k, v in eccentricity_bins.items()],
        "period_distribution": [{"bucket": k, "count": v} for k, v in period_bins.items()],
        "note": "Mean two-body altitude = (perigee + apogee) / 2 derived from GP mean motion and eccentricity.",
    }
    _set_cached_analytics(cache_key, result)
    return result


def compute_inclination_analytics(db: Session, snapshot_id: int | None = None) -> dict[str, Any]:
    snap = resolve_snapshot(db, snapshot_id)
    if snap is None:
        return {"available": False}
    cache_key = ("inclinations", snap.id, snap.content_checksum)
    cached = _get_cached_analytics(cache_key)
    if cached is not None:
        return cached
    rows = _fetch_snapshot_rows(db, snap.id)

    inc_bins: dict[int, Counter[str]] = defaultdict(Counter)
    heatmap_counts: Counter[tuple[int, int]] = Counter()

    for obj, elem, _ in rows:
        ib = min(175, max(0, int(elem.inclination_deg // 5) * 5))
        inc_bins[ib][obj.classification] += 1

        mean_alt = 0.5 * (elem.perigee_km + elem.apogee_km)
        if mean_alt <= 2400.0:
            alt_b = max(0, int(mean_alt // 150) * 150)
            inc_b10 = min(170, max(0, int(elem.inclination_deg // 10) * 10))
            heatmap_counts[(alt_b, inc_b10)] += 1

    inc_histogram = [
        {
            "band_deg": f"{b}-{b + 5}",
            "min_deg": b,
            "total": sum(inc_bins[b].values()),
            "DEBRIS": inc_bins[b].get("DEBRIS", 0),
            "ROCKET_BODY": inc_bins[b].get("ROCKET_BODY", 0),
            "ACTIVE_PAYLOAD": inc_bins[b].get("ACTIVE_PAYLOAD", 0),
            "INACTIVE_PAYLOAD": inc_bins[b].get("INACTIVE_PAYLOAD", 0),
        }
        for b in range(0, 180, 5)
        if sum(inc_bins[b].values()) > 0
    ]

    heatmap_cells = [
        {"altitude_bin_km": alt_b, "inclination_bin_deg": inc_b, "count": cnt}
        for (alt_b, inc_b), cnt in sorted(heatmap_counts.items())
    ]

    result = {
        "available": True,
        "snapshot_id": snap.id,
        "snapshot_label": snap.snapshot_label,
        "inclination_histogram": inc_histogram,
        "leo_altitude_inclination_heatmap": heatmap_cells,
    }
    _set_cached_analytics(cache_key, result)
    return result


def compute_debris_intelligence(db: Session, snapshot_id: int | None = None) -> dict[str, Any]:
    snap = resolve_snapshot(db, snapshot_id)
    if snap is None:
        return {"available": False}
    cache_key = ("debris", snap.id, snap.content_checksum)
    cached = _get_cached_analytics(cache_key)
    if cached is not None:
        return cached
    rows = _fetch_snapshot_rows(db, snap.id)

    debris_rows = [(obj, elem, grp) for obj, elem, grp in rows if obj.classification == "DEBRIS"]
    rb_rows = [(obj, elem, grp) for obj, elem, grp in rows if obj.classification == "ROCKET_BODY"]
    inactive_rows = [(obj, elem, grp) for obj, elem, grp in rows if obj.classification == "INACTIVE_PAYLOAD"]

    event_groups: Counter[str] = Counter()
    shell_concentrations: Counter[str] = Counter()
    for obj, elem, grp in debris_rows + rb_rows + inactive_rows:
        if "debris" in grp.lower():
            event_groups[grp] += 1
        elif "FENGYUN" in obj.object_name.upper():
            event_groups["fengyun-1c-debris"] += 1
        elif "COSMOS 2251" in obj.object_name.upper():
            event_groups["cosmos-2251-debris"] += 1
        elif "IRIDIUM 33" in obj.object_name.upper():
            event_groups["iridium-33-debris"] += 1

        mean_alt = 0.5 * (elem.perigee_km + elem.apogee_km)
        if mean_alt < 600:
            shell_concentrations["300–600 km (Lower LEO)"] += 1
        elif mean_alt < 900:
            shell_concentrations["600–900 km (Sun-Sync Peak)"] += 1
        elif mean_alt < 1200:
            shell_concentrations["900–1,200 km (Upper LEO)"] += 1
        elif mean_alt < 2000:
            shell_concentrations["1,200–2,000 km (High LEO)"] += 1
        elif mean_alt < 33000:
            shell_concentrations["2,000–33,000 km (MEO)"] += 1
        else:
            shell_concentrations[">= 33,000 km (GEO/HEO)"] += 1

    alt_data = compute_altitude_analytics(db, snap.id)
    gabbard_points: list[dict[str, Any]] = []
    # Collect deterministic representative sample across non-operational debris/rocket bodies for Gabbard plot
    non_op_all = debris_rows + rb_rows + inactive_rows
    g_step = max(1, len(non_op_all) // 450)
    for obj, elem, grp in non_op_all[::g_step][:450]:
        name_u = obj.object_name.upper()
        family = "OTHER_DEBRIS"
        if "fengyun" in grp.lower() or "FENGYUN" in name_u:
            family = "FENGYUN-1C"
        elif "cosmos-2251" in grp.lower() or "COSMOS 2251" in name_u:
            family = "COSMOS-2251"
        elif "iridium-33" in grp.lower() or "IRIDIUM 33" in name_u:
            family = "IRIDIUM-33"
        elif obj.classification == "ROCKET_BODY":
            family = "ROCKET_BODY"
        elif obj.classification == "INACTIVE_PAYLOAD":
            family = "INACTIVE_PAYLOAD"
        gabbard_points.append(
            {
                "norad_cat_id": obj.norad_cat_id,
                "object_name": obj.object_name,
                "classification": obj.classification,
                "family": family,
                "period_min": round(elem.period_min, 2),
                "perigee_km": round(elem.perigee_km, 2),
                "apogee_km": round(elem.apogee_km, 2),
                "inclination_deg": round(elem.inclination_deg, 2),
            }
        )

    result = {
        "available": True,
        "snapshot_id": snap.id,
        "snapshot_label": snap.snapshot_label,
        "summary": {
            "cataloged_debris": len(debris_rows),
            "rocket_bodies": len(rb_rows),
            "inactive_payloads": len(inactive_rows),
            "non_operational_total": len(debris_rows) + len(rb_rows) + len(inactive_rows),
            "total_cataloged_in_snapshot": len(rows),
        },
        "fragmentation_event_groups": [
            {"group": g, "count": c} for g, c in event_groups.most_common()
        ],
        "non_operational_shell_concentration": [
            {"shell": k, "count": v} for k, v in shell_concentrations.most_common()
        ],
        "leo_100km_histogram": alt_data.get("leo_100km_histogram", []),
        "gabbard_points": gabbard_points,
        "scientific_limitations": [
            "Counts represent only publicly cataloged objects in this dataset (typically >= ~10 cm in LEO).",
            "Hundreds of thousands of uncataloged sub-centimeter and millimeter debris fragments are absent from public GP catalogs.",
            "Shell object concentration indicates spatial crowding, not a scientifically validated collision probability.",
        ],
    }
    _set_cached_analytics(cache_key, result)
    return result


def _fetch_comparison_rows(db: Session, snapshot_id: int) -> dict[int, dict[str, Any]]:
    stmt = (
        select(
            SpaceObject.norad_cat_id,
            SpaceObject.object_name,
            SpaceObject.classification,
            OrbitalElement.record_hash,
            OrbitalElement.perigee_km,
            OrbitalElement.apogee_km,
            OrbitalElement.inclination_deg,
            OrbitalElement.mean_motion,
            OrbitalElement.epoch,
        )
        .join(SnapshotMembership, SnapshotMembership.norad_cat_id == SpaceObject.norad_cat_id)
        .join(OrbitalElement, OrbitalElement.id == SnapshotMembership.orbital_element_id)
        .where(SnapshotMembership.snapshot_id == snapshot_id)
    )
    out: dict[int, dict[str, Any]] = {}
    for row in db.execute(stmt).all():
        out[row.norad_cat_id] = {
            "object_name": row.object_name,
            "classification": row.classification,
            "record_hash": row.record_hash,
            "perigee_km": row.perigee_km,
            "apogee_km": row.apogee_km,
            "inclination_deg": row.inclination_deg,
            "mean_motion": row.mean_motion,
            "epoch": row.epoch,
        }
    return out


def compute_snapshot_comparison(
    db: Session,
    snapshot_a_id: int,
    snapshot_b_id: int,
) -> dict[str, Any]:
    snap_a = db.get(DatasetSnapshot, snapshot_a_id)
    snap_b = db.get(DatasetSnapshot, snapshot_b_id)
    if snap_a is None or snap_b is None:
        raise ValueError("One or both requested snapshot IDs do not exist.")

    rows_a = _fetch_comparison_rows(db, snap_a.id)
    rows_b = _fetch_comparison_rows(db, snap_b.id)

    ids_a = set(rows_a.keys())
    ids_b = set(rows_b.keys())

    added_ids = sorted(ids_b - ids_a)
    absent_ids = sorted(ids_a - ids_b)
    common_ids = sorted(ids_a & ids_b)

    changed_elements = []
    for cid in common_ids:
        a = rows_a[cid]
        b = rows_b[cid]
        alt_a = 0.5 * (a["perigee_km"] + a["apogee_km"])
        alt_b = 0.5 * (b["perigee_km"] + b["apogee_km"])
        delta_alt = alt_b - alt_a
        delta_inc = b["inclination_deg"] - a["inclination_deg"]
        delta_mm = b["mean_motion"] - a["mean_motion"]
        if a["record_hash"] != b["record_hash"]:
            changed_elements.append(
                {
                    "norad_cat_id": cid,
                    "object_name": b["object_name"],
                    "delta_altitude_km": round(delta_alt, 4),
                    "delta_inclination_deg": round(delta_inc, 4),
                    "delta_mean_motion": round(delta_mm, 6),
                    "epoch_a": ensure_utc(a["epoch"]).isoformat(),
                    "epoch_b": ensure_utc(b["epoch"]).isoformat(),
                }
            )

    changed_elements.sort(key=lambda item: abs(item["delta_altitude_km"]), reverse=True)

    return {
        "snapshot_a": {
            "id": snap_a.id,
            "label": snap_a.snapshot_label,
            "retrieved_at": ensure_utc(snap_a.retrieved_at).isoformat(),
            "valid_count": snap_a.valid_count,
        },
        "snapshot_b": {
            "id": snap_b.id,
            "label": snap_b.snapshot_label,
            "retrieved_at": ensure_utc(snap_b.retrieved_at).isoformat(),
            "valid_count": snap_b.valid_count,
        },
        "summary": {
            "objects_in_a": len(ids_a),
            "objects_in_b": len(ids_b),
            "common_objects": len(common_ids),
            "added_objects_count": len(added_ids),
            "absent_from_newer_count": len(absent_ids),
            "changed_elements_count": len(changed_elements),
            # SATCAT metadata is shared/current, so historical changes cannot be inferred.
            "classification_changes_count": None,
        },
        "added_sample": [
            {"norad_cat_id": cid, "object_name": rows_b[cid]["object_name"], "classification": rows_b[cid]["classification"]}
            for cid in added_ids[:50]
        ],
        "absent_sample": [
            {"norad_cat_id": cid, "object_name": rows_a[cid]["object_name"], "classification": rows_a[cid]["classification"]}
            for cid in absent_ids[:50]
        ],
        "top_changed_elements": changed_elements[:50],
        "classification_changes": [],
        "classification_changes_available": False,
        "scientific_limitations": [
            "Objects absent from a newer snapshot are NOT automatically classified as decayed or destroyed.",
            "Differences may reflect provider group selection, filtering, catalog updates, or temporary tracking gaps.",
            "Names and SATCAT classifications reflect current shared metadata. Historical classification changes were not recorded and cannot be assessed.",
        ],
    }
