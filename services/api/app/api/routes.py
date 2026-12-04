from __future__ import annotations

import asyncio
import json
from datetime import UTC, datetime
from typing import Any

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Response,
    UploadFile,
    status,
)
from sqlalchemy import func, or_, select, text
from sqlalchemy.orm import Session, sessionmaker

from app.analytics.engine import (
    compute_altitude_analytics,
    compute_catalog_overview,
    compute_debris_intelligence,
    compute_inclination_analytics,
    compute_snapshot_comparison,
    resolve_snapshot,
)
from app.assistant.knowledge_base import KNOWLEDGE_ARTICLES
from app.assistant.service import answer_space_question
from app.conjunctions.analyzer import analyze_pair_close_approach, screen_target_against_catalog
from app.conjunctions.cdm import SAMPLE_CDM_KVN, parse_and_analyze_cdm
from app.coordinates.frames import ensure_utc
from app.core.config import REPO_ROOT, Settings, get_settings
from app.core.security import (
    get_analysis_semaphore,
    require_admin_access,
    require_catalog_upload_access,
    require_public_write_or_admin,
    workspace_scope,
)
from app.ingestion.service import (
    ingest_user_upload,
    refresh_live_celestrak_snapshot,
)
from app.machine_learning.clustering import run_experimental_clustering
from app.models.entities import (
    ApplicationSetting,
    DatasetSnapshot,
    DataSource,
    HistoricalMetric,
    IngestionJob,
    OrbitalElement,
    ProviderReport,
    SimulationPreset,
    SnapshotMembership,
    SourceRefreshState,
    SpaceObject,
    WatchlistItem,
)
from app.orbital.mechanics import (
    compute_trajectory,
    element_to_omm_dict,
    propagate_omm_at,
)
from app.providers.celestrak import ALLOWED_GP_GROUPS, ProviderPolicyError
from app.reports.generator import build_report_payload, render_report_bytes
from app.schemas.api import (
    AssistantChatRequest,
    CatalogScreeningRequest,
    CDMAnalyzeRequest,
    CompareOrbitsRequest,
    EducationalConjunctionRequest,
    GroundTrackRequest,
    ManeuverPlanRequest,
    MLClusterRequest,
    PassPredictionRequest,
    PropagateRequest,
    RefreshDataRequest,
    ReportGenerateRequest,
    SimulationCompareRequest,
    SimulationOrbitRequest,
    SnapshotCompareRequest,
    TrajectoryRequest,
    UpdateSettingsRequest,
    WatchlistCreateRequest,
)
from app.simulations.simulator import (
    build_passes_ics,
    compute_geometric_observer_visibility,
    compute_observer_passes,
    plan_orbital_maneuver,
    simulate_two_body_orbit,
)
from app.storage.database import get_db

router = APIRouter(prefix="/api/v1")


async def _read_bounded_upload(file: UploadFile, max_bytes: int) -> bytes:
    # Read at most one byte over the limit, even when the upload was spooled to disk.
    raw = await file.read(max_bytes + 1)
    if len(raw) > max_bytes:
        raise HTTPException(status_code=413, detail=f"Uploaded file exceeds {max_bytes} byte limit.")
    return raw


def _serialize_catalog_item(obj: SpaceObject, elem: OrbitalElement, group_name: str, snap: DatasetSnapshot) -> dict[str, Any]:
    return {
        "noradCatId": obj.norad_cat_id,
        "objectName": obj.object_name,
        "objectId": obj.object_id,
        "classification": obj.classification,
        "regime": elem.regime,
        "opsStatusCode": obj.ops_status_code,
        "owner": obj.owner,
        "launchDate": obj.launch_date,
        "launchSite": obj.launch_site,
        "rcsM2": obj.rcs_m2,
        "catalogGroup": group_name,
        "epoch": elem.epoch.replace(tzinfo=UTC).isoformat() if elem.epoch.tzinfo is None else elem.epoch.isoformat(),
        "meanMotion": elem.mean_motion,
        "eccentricity": elem.eccentricity,
        "inclinationDeg": elem.inclination_deg,
        "raOfAscNodeDeg": elem.ra_of_asc_node_deg,
        "argOfPericenterDeg": elem.arg_of_pericenter_deg,
        "meanAnomalyDeg": elem.mean_anomaly_deg,
        "bstar": elem.bstar,
        "meanMotionDot": elem.mean_motion_dot,
        "meanMotionDdot": elem.mean_motion_ddot,
        "classificationType": elem.classification_type or "U",
        "ephemerisType": elem.ephemeris_type,
        "elementSetNo": elem.element_set_no,
        "revAtEpoch": elem.rev_at_epoch,
        "periodMin": round(elem.period_min, 3),
        "apogeeKm": round(elem.apogee_km, 2),
        "perigeeKm": round(elem.perigee_km, 2),
        "semiMajorAxisKm": round(elem.semi_major_axis_km, 2),
        "dataSource": snap.source_key,
        "retrievedAtUtc": snap.retrieved_at.replace(tzinfo=UTC).isoformat()
        if snap.retrieved_at.tzinfo is None
        else snap.retrieved_at.isoformat(),
    }


def _get_object_element(
    db: Session,
    norad_cat_id: int,
    snapshot_id: int | None = None,
) -> tuple[SpaceObject, OrbitalElement, DatasetSnapshot, str]:
    snap = resolve_snapshot(db, snapshot_id)
    if snap is None:
        raise HTTPException(status_code=404, detail="No dataset snapshot available.")
    row = db.execute(
        select(SpaceObject, OrbitalElement, SnapshotMembership.catalog_group)
        .join(SnapshotMembership, SnapshotMembership.norad_cat_id == SpaceObject.norad_cat_id)
        .join(OrbitalElement, OrbitalElement.id == SnapshotMembership.orbital_element_id)
        .where(SnapshotMembership.snapshot_id == snap.id, SpaceObject.norad_cat_id == norad_cat_id)
    ).first()
    if row is None:
        raise HTTPException(status_code=404, detail=f"Object NORAD {norad_cat_id} not found in snapshot #{snap.id}.")
    return row[0], row[1], snap, row[2]


@router.get("/health", tags=["System"])
def health_check() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "orbit-api",
        "timestamp_utc": datetime.now(UTC).isoformat(),
    }


@router.get("/ready", tags=["System"])
def readiness_check(db: Session = Depends(get_db)) -> dict[str, Any]:
    db.execute(text("SELECT 1"))
    snap_count = db.scalar(select(func.count(DatasetSnapshot.id))) or 0
    return {
        "status": "ready",
        "database": "connected",
        "snapshots_available": snap_count,
        "timestamp_utc": datetime.now(UTC).isoformat(),
    }


@router.get("/capabilities", tags=["System"])
def capabilities(settings: Settings = Depends(get_settings)) -> dict[str, Any]:
    return {
        "name": "ORBIT — Space Debris Intelligence Platform",
        "version": "0.1.0",
        "groq_enabled": bool(settings.groq_enabled and settings.groq_api_key.strip()),
        "ml_lab_enabled": settings.ml_lab_enabled,
        "cesium_ion_configured": False,
        "token_free_globe_imagery": "Natural Earth II (bundled locally)",
        "limits": {
            "max_propagation_objects": settings.max_propagation_objects,
            "max_visible_objects": settings.max_visible_objects,
            "max_trajectory_samples": settings.max_trajectory_samples,
            "max_concurrent_analysis_jobs": settings.max_concurrent_analysis_jobs,
        },
        "supported_export_formats": ["json", "csv", "pdf"],
    }


@router.get("/catalog", tags=["Catalog"])
def list_catalog(
    q: str | None = Query(default=None, max_length=120),
    classification: str | None = Query(default=None),
    regime: str | None = Query(default=None),
    group: str | None = Query(default=None),
    owner: str | None = Query(default=None),
    launch_year: str | None = Query(default=None),
    min_alt_km: float | None = Query(default=None),
    max_alt_km: float | None = Query(default=None),
    min_inc_deg: float | None = Query(default=None),
    max_inc_deg: float | None = Query(default=None),
    snapshot_id: int | None = Query(default=None),
    limit: int = Query(default=200, ge=1, le=10000),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    snap = resolve_snapshot(db, snapshot_id)
    if snap is None:
        return {"available": False, "snapshot": None, "total": 0, "items": []}

    effective_limit = min(limit, settings.max_visible_objects)
    base_stmt = (
        select(SpaceObject, OrbitalElement, SnapshotMembership.catalog_group)
        .join(SnapshotMembership, SnapshotMembership.norad_cat_id == SpaceObject.norad_cat_id)
        .join(OrbitalElement, OrbitalElement.id == SnapshotMembership.orbital_element_id)
        .where(SnapshotMembership.snapshot_id == snap.id)
    )

    if q:
        term = q.strip()
        if term.isdigit():
            base_stmt = base_stmt.where(
                or_(
                    SpaceObject.norad_cat_id == int(term),
                    SpaceObject.object_name.ilike(f"%{term}%"),
                    SpaceObject.object_id.ilike(f"%{term}%"),
                )
            )
        else:
            base_stmt = base_stmt.where(
                or_(
                    SpaceObject.object_name.ilike(f"%{term}%"),
                    SpaceObject.object_id.ilike(f"%{term}%"),
                )
            )

    if classification:
        classes = [c.strip().upper() for c in classification.split(",") if c.strip()]
        if classes:
            base_stmt = base_stmt.where(SpaceObject.classification.in_(classes))
    if regime:
        regimes = [r.strip().upper() for r in regime.split(",") if r.strip()]
        if regimes:
            base_stmt = base_stmt.where(OrbitalElement.regime.in_(regimes))
    if group:
        base_stmt = base_stmt.where(SnapshotMembership.catalog_group == group)
    if owner:
        base_stmt = base_stmt.where(SpaceObject.owner == owner.upper())
    if launch_year:
        base_stmt = base_stmt.where(SpaceObject.launch_date.like(f"{launch_year}%"))
    if min_alt_km is not None:
        base_stmt = base_stmt.where(((OrbitalElement.perigee_km + OrbitalElement.apogee_km) * 0.5) >= min_alt_km)
    if max_alt_km is not None:
        base_stmt = base_stmt.where(((OrbitalElement.perigee_km + OrbitalElement.apogee_km) * 0.5) <= max_alt_km)
    if min_inc_deg is not None:
        base_stmt = base_stmt.where(OrbitalElement.inclination_deg >= min_inc_deg)
    if max_inc_deg is not None:
        base_stmt = base_stmt.where(OrbitalElement.inclination_deg <= max_inc_deg)

    total = db.scalar(select(func.count()).select_from(base_stmt.subquery())) or 0
    rows = db.execute(
        base_stmt.order_by(SpaceObject.norad_cat_id.asc()).limit(effective_limit).offset(offset)
    ).all()

    return {
        "available": True,
        "snapshot": {
            "id": snap.id,
            "label": snap.snapshot_label,
            "source_key": snap.source_key,
            "is_fixture": snap.is_fixture,
            "retrieved_at": snap.retrieved_at.replace(tzinfo=UTC).isoformat()
            if snap.retrieved_at.tzinfo is None
            else snap.retrieved_at.isoformat(),
        },
        "total": total,
        "limit": effective_limit,
        "offset": offset,
        "items": [_serialize_catalog_item(obj, elem, grp, snap) for obj, elem, grp in rows],
    }


@router.get("/catalog/groups", tags=["Catalog"])
def catalog_groups(snapshot_id: int | None = None, db: Session = Depends(get_db)) -> dict[str, Any]:
    snap = resolve_snapshot(db, snapshot_id)
    groups = []
    if snap is not None:
        rows = db.execute(
            select(SnapshotMembership.catalog_group, func.count(SnapshotMembership.norad_cat_id))
            .where(SnapshotMembership.snapshot_id == snap.id)
            .group_by(SnapshotMembership.catalog_group)
            .order_by(func.count(SnapshotMembership.norad_cat_id).desc())
        ).all()
        groups = [{"group": g, "count": int(c)} for g, c in rows]
    return {
        "snapshot_id": snap.id if snap else None,
        "snapshot_groups": groups,
        "celestrak_supported_groups": ALLOWED_GP_GROUPS,
    }


@router.get("/catalog/{norad_cat_id}", tags=["Catalog"])
def get_object_detail(
    norad_cat_id: int,
    snapshot_id: int | None = None,
    timestamp_utc: datetime | None = None,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    obj, elem, snap, grp = _get_object_element(db, norad_cat_id, snapshot_id)
    omm = element_to_omm_dict(elem, obj.object_name, obj.object_id)
    target_dt = timestamp_utc or datetime.now(UTC)
    propagated = propagate_omm_at(omm, target_dt, source=snap.source_key, retrieved_at_utc=snap.retrieved_at)
    return {
        "object": _serialize_catalog_item(obj, elem, grp, snap),
        "propagated_state": propagated,
        "source_links": {
            "celestrak_gp_omm": f"https://celestrak.org/NORAD/elements/gp.php?CATNR={norad_cat_id}&FORMAT=csv",
            "celestrak_satcat": f"https://celestrak.org/satcat/table-satcat.php?CATNR={norad_cat_id}",
        },
    }


@router.get("/catalog/{norad_cat_id}/elements", tags=["Catalog"])
def get_object_elements(
    norad_cat_id: int,
    snapshot_id: int | None = None,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    obj, elem, snap, grp = _get_object_element(db, norad_cat_id, snapshot_id)
    return {
        "norad_cat_id": obj.norad_cat_id,
        "object_name": obj.object_name,
        "snapshot_id": snap.id,
        "catalog_group": grp,
        "source_format": elem.source_format,
        "record_hash": elem.record_hash,
        "omm": elem.raw_record_json,
    }


@router.get("/catalog/{norad_cat_id}/history", tags=["Catalog"])
def get_object_history(norad_cat_id: int, db: Session = Depends(get_db)) -> dict[str, Any]:
    obj = db.get(SpaceObject, norad_cat_id)
    if obj is None:
        raise HTTPException(status_code=404, detail=f"Object NORAD {norad_cat_id} not found.")
    rows = db.execute(
        select(OrbitalElement)
        .where(OrbitalElement.norad_cat_id == norad_cat_id)
        .order_by(OrbitalElement.epoch.desc())
        .limit(50)
    ).scalars().all()
    return {
        "norad_cat_id": norad_cat_id,
        "object_name": obj.object_name,
        "records": [
            {
                "id": el.id,
                "epoch_utc": el.epoch.replace(tzinfo=UTC).isoformat() if el.epoch.tzinfo is None else el.epoch.isoformat(),
                "mean_motion": el.mean_motion,
                "eccentricity": el.eccentricity,
                "inclination_deg": el.inclination_deg,
                "period_min": round(el.period_min, 3),
                "perigee_km": round(el.perigee_km, 2),
                "apogee_km": round(el.apogee_km, 2),
                "regime": el.regime,
                "source_format": el.source_format,
                "record_hash": el.record_hash,
            }
            for el in rows
        ],
    }


@router.get("/data/status", tags=["Data Ingestion"])
def data_status(db: Session = Depends(get_db), settings: Settings = Depends(get_settings)) -> dict[str, Any]:
    latest = resolve_snapshot(db, None)
    sources = db.scalars(select(DataSource)).all()
    refresh_states = db.scalars(select(SourceRefreshState)).all()
    recent_jobs = db.scalars(select(IngestionJob).order_by(IngestionJob.started_at.desc()).limit(10)).all()
    return {
        "latest_snapshot": {
            "id": latest.id,
            "label": latest.snapshot_label,
            "source_key": latest.source_key,
            "is_fixture": latest.is_fixture,
            "retrieved_at": latest.retrieved_at.replace(tzinfo=UTC).isoformat()
            if latest.retrieved_at.tzinfo is None
            else latest.retrieved_at.isoformat(),
            "valid_count": latest.valid_count,
            "rejected_count": latest.rejected_count,
            "warnings": latest.validation_warnings,
        }
        if latest
        else None,
        "refresh_policy": {
            "gp_refresh_min_hours": settings.gp_refresh_min_hours,
            "satcat_refresh_min_hours": settings.satcat_refresh_min_hours,
            "socrates_refresh_min_hours": settings.socrates_refresh_min_hours,
            "data_retention_days": settings.data_retention_days,
        },
        "data_sources": [
            {
                "key": s.key,
                "name": s.name,
                "base_url": s.base_url,
                "min_refresh_hours": s.min_refresh_hours,
            }
            for s in sources
        ],
        "refresh_states": [
            {
                "source_key": rs.source_key,
                "last_attempt_at": ensure_utc(rs.last_attempt_at).isoformat() if rs.last_attempt_at else None,
                "last_success_at": ensure_utc(rs.last_success_at).isoformat() if rs.last_success_at else None,
                "last_http_status": rs.last_http_status,
                "consecutive_failures": rs.consecutive_failures,
                "automation_halted": rs.automation_halted,
                "halted_reason": rs.halted_reason,
            }
            for rs in refresh_states
        ],
        "recent_jobs": [
            {
                "id": j.id,
                "source_key": j.source_key,
                "status": j.status,
                "trigger_type": j.trigger_type,
                "started_at": ensure_utc(j.started_at).isoformat(),
                "records_stored": j.records_stored,
                "records_rejected": j.records_rejected,
                "error_message": j.error_message,
            }
            for j in recent_jobs
        ],
    }


@router.get("/data/snapshots", tags=["Data Ingestion"])
def list_snapshots(db: Session = Depends(get_db)) -> dict[str, Any]:
    snaps = db.scalars(select(DatasetSnapshot).order_by(DatasetSnapshot.retrieved_at.desc(), DatasetSnapshot.id.desc())).all()
    metrics = {
        m.snapshot_id: m
        for m in db.scalars(select(HistoricalMetric)).all()
    }
    return {
        "snapshots": [
            {
                "id": s.id,
                "label": s.snapshot_label,
                "source_key": s.source_key,
                "is_fixture": s.is_fixture,
                "retrieved_at": s.retrieved_at.replace(tzinfo=UTC).isoformat()
                if s.retrieved_at.tzinfo is None
                else s.retrieved_at.isoformat(),
                "source_updated_at": ensure_utc(s.source_updated_at).isoformat() if s.source_updated_at else None,
                "valid_count": s.valid_count,
                "rejected_count": s.rejected_count,
                "content_checksum": s.content_checksum,
                "groups_included": s.groups_included,
                "metrics": {
                    "total_objects": metrics[s.id].total_objects,
                    "payload_count": metrics[s.id].payload_count,
                    "debris_count": metrics[s.id].debris_count,
                    "rocket_body_count": metrics[s.id].rocket_body_count,
                    "unknown_count": metrics[s.id].unknown_count,
                    "regime_counts": metrics[s.id].regime_counts_json,
                }
                if s.id in metrics
                else None,
            }
            for s in snaps
        ]
    }


@router.get("/data/snapshots/{snapshot_id}", tags=["Data Ingestion"])
def get_snapshot_detail(snapshot_id: int, db: Session = Depends(get_db)) -> dict[str, Any]:
    snap = db.get(DatasetSnapshot, snapshot_id)
    if snap is None:
        raise HTTPException(status_code=404, detail="Snapshot not found.")
    return {
        "id": snap.id,
        "label": snap.snapshot_label,
        "source_key": snap.source_key,
        "is_fixture": snap.is_fixture,
        "retrieved_at": snap.retrieved_at.replace(tzinfo=UTC).isoformat()
        if snap.retrieved_at.tzinfo is None
        else snap.retrieved_at.isoformat(),
        "valid_count": snap.valid_count,
        "rejected_count": snap.rejected_count,
        "content_checksum": snap.content_checksum,
        "validation_warnings": snap.validation_warnings,
        "groups_included": snap.groups_included,
    }


@router.post("/data/upload", tags=["Data Ingestion"], dependencies=[Depends(require_catalog_upload_access)])
async def upload_historical_elements(
    file: UploadFile = File(...),
    label: str | None = Form(default=None, max_length=128),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    raw = await _read_bounded_upload(file, settings.max_upload_bytes)
    try:
        snap = ingest_user_upload(db, settings, raw, file.filename or "upload.csv", label=label)
    except ValueError as exc:
        msg = str(exc)
        status_code = 413 if "budget" in msg.lower() else 422
        raise HTTPException(status_code=status_code, detail=msg) from exc
    return {
        "snapshot_id": snap.id,
        "label": snap.snapshot_label,
        "valid_count": snap.valid_count,
        "rejected_count": snap.rejected_count,
        "warnings": snap.validation_warnings,
    }


@router.post("/admin/data/refresh", tags=["Admin"], dependencies=[Depends(require_admin_access)])
async def admin_refresh_data(
    req: RefreshDataRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    try:
        snap = await refresh_live_celestrak_snapshot(
            db,
            settings,
            groups=req.groups,
            include_satcat=req.include_satcat,
            include_socrates=req.include_socrates,
            clear_halt=req.clear_halt,
        )
    except ProviderPolicyError as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {
        "snapshot_id": snap.id,
        "label": snap.snapshot_label,
        "valid_count": snap.valid_count,
        "rejected_count": snap.rejected_count,
        "retrieved_at": ensure_utc(snap.retrieved_at).isoformat(),
    }


@router.post("/orbits/propagate", tags=["Orbital Mechanics"])
async def propagate_orbits(
    req: PropagateRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    if len(req.norad_cat_ids) > settings.max_propagation_objects:
        raise HTTPException(
            status_code=422,
            detail=f"Requested {len(req.norad_cat_ids)} objects, exceeding MAX_PROPAGATION_OBJECTS={settings.max_propagation_objects}.",
        )
    snap = resolve_snapshot(db, req.snapshot_id)
    if snap is None:
        raise HTTPException(status_code=404, detail="No dataset snapshot available.")

    rows = db.execute(
        select(SpaceObject, OrbitalElement)
        .join(SnapshotMembership, SnapshotMembership.norad_cat_id == SpaceObject.norad_cat_id)
        .join(OrbitalElement, OrbitalElement.id == SnapshotMembership.orbital_element_id)
        .where(SnapshotMembership.snapshot_id == snap.id, SpaceObject.norad_cat_id.in_(req.norad_cat_ids))
    ).all()
    target_dt = req.timestamp_utc or datetime.now(UTC)

    def _compute() -> list[dict[str, Any]]:
        return [
            propagate_omm_at(
                element_to_omm_dict(elem, obj.object_name, obj.object_id),
                target_dt,
                source=snap.source_key,
                retrieved_at_utc=snap.retrieved_at,
            )
            for obj, elem in rows
        ]

    states = await asyncio.to_thread(_compute)
    return {
        "snapshot_id": snap.id,
        "timestamp_utc": target_dt.astimezone(UTC).isoformat() if target_dt.tzinfo else target_dt.replace(tzinfo=UTC).isoformat(),
        "count": len(states),
        "states": states,
    }


@router.post("/orbits/trajectory", tags=["Orbital Mechanics"])
async def orbit_trajectory(
    req: TrajectoryRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    obj, elem, snap, _ = _get_object_element(db, req.norad_cat_id, req.snapshot_id)
    omm = element_to_omm_dict(elem, obj.object_name, obj.object_id)
    start_dt = req.start_time_utc or datetime.now(UTC)
    return await asyncio.to_thread(
        compute_trajectory,
        omm,
        start_dt,
        req.duration_minutes,
        req.step_seconds,
        settings.max_trajectory_samples,
        snap.source_key,
        snap.retrieved_at,
    )


@router.post("/orbits/ground-track", tags=["Orbital Mechanics"])
async def orbit_ground_track(
    req: GroundTrackRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    obj, elem, snap, _ = _get_object_element(db, req.norad_cat_id, req.snapshot_id)
    omm = element_to_omm_dict(elem, obj.object_name, obj.object_id)
    start_dt = req.start_time_utc or datetime.now(UTC)
    traj = await asyncio.to_thread(
        compute_trajectory,
        omm,
        start_dt,
        req.duration_minutes,
        req.step_seconds,
        settings.max_trajectory_samples,
        snap.source_key,
        snap.retrieved_at,
    )
    current_state = await asyncio.to_thread(
        propagate_omm_at,
        omm,
        start_dt,
        snap.source_key,
        snap.retrieved_at,
    )
    visibility = None
    if req.observer_lat_deg is not None and req.observer_lon_deg is not None and current_state["valid"]:
        visibility = compute_geometric_observer_visibility(
            current_state["ecef_position_km"],
            req.observer_lat_deg,
            req.observer_lon_deg,
            req.observer_alt_m,
        )
    return {
        "norad_cat_id": obj.norad_cat_id,
        "object_name": obj.object_name,
        "current_state": current_state,
        "ground_track_wgs84": traj["frames"]["ground_track_wgs84"],
        "observer_visibility": visibility,
        "provenance": traj["provenance"],
    }


@router.post("/orbits/passes", tags=["Orbital Mechanics"])
async def orbit_passes_endpoint(req: PassPredictionRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    obj, elem, snap, _ = _get_object_element(db, req.norad_cat_id, req.snapshot_id)
    omm = element_to_omm_dict(elem, obj.object_name, obj.object_id)
    return await asyncio.to_thread(
        compute_observer_passes,
        omm,
        req.observer_lat_deg,
        req.observer_lon_deg,
        req.observer_alt_m,
        req.start_time_utc,
        req.days,
        req.min_elevation_deg,
    )


@router.post("/orbits/passes/ics", tags=["Orbital Mechanics"])
async def orbit_passes_ics_endpoint(req: PassPredictionRequest, db: Session = Depends(get_db)) -> Response:
    obj, elem, snap, _ = _get_object_element(db, req.norad_cat_id, req.snapshot_id)
    omm = element_to_omm_dict(elem, obj.object_name, obj.object_id)
    payload = await asyncio.to_thread(
        compute_observer_passes,
        omm,
        req.observer_lat_deg,
        req.observer_lon_deg,
        req.observer_alt_m,
        req.start_time_utc,
        req.days,
        req.min_elevation_deg,
    )
    ics_text = build_passes_ics(payload)
    return Response(
        content=ics_text.encode("utf-8"),
        media_type="text/calendar",
        headers={"Content-Disposition": f'attachment; filename="orbit-passes-{obj.norad_cat_id}.ics"'},
    )


@router.post("/orbits/compare", tags=["Orbital Mechanics"])
async def compare_objects(req: CompareOrbitsRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    snap = resolve_snapshot(db, req.snapshot_id)
    if snap is None:
        raise HTTPException(status_code=404, detail="No dataset snapshot available.")
    target_dt = req.timestamp_utc or datetime.now(UTC)
    items = []
    for cid in req.norad_cat_ids:
        obj, elem, _, grp = _get_object_element(db, cid, snap.id)
        omm = element_to_omm_dict(elem, obj.object_name, obj.object_id)
        state = await asyncio.to_thread(propagate_omm_at, omm, target_dt, snap.source_key, snap.retrieved_at)
        items.append(
            {
                "object": _serialize_catalog_item(obj, elem, grp, snap),
                "propagated_state": state,
            }
        )
    return {"snapshot_id": snap.id, "timestamp_utc": ensure_utc(target_dt).isoformat(), "objects": items}


@router.get("/analytics/overview", tags=["Analytics"])
def analytics_overview(snapshot_id: int | None = None, db: Session = Depends(get_db)) -> dict[str, Any]:
    return compute_catalog_overview(db, snapshot_id)


@router.get("/analytics/altitudes", tags=["Analytics"])
def analytics_altitudes(snapshot_id: int | None = None, db: Session = Depends(get_db)) -> dict[str, Any]:
    return compute_altitude_analytics(db, snapshot_id)


@router.get("/analytics/inclinations", tags=["Analytics"])
def analytics_inclinations(snapshot_id: int | None = None, db: Session = Depends(get_db)) -> dict[str, Any]:
    return compute_inclination_analytics(db, snapshot_id)


@router.get("/analytics/regimes", tags=["Analytics"])
def analytics_regimes(snapshot_id: int | None = None, db: Session = Depends(get_db)) -> dict[str, Any]:
    overview = compute_catalog_overview(db, snapshot_id)
    return {
        "available": overview.get("available", False),
        "snapshot": overview.get("snapshot"),
        "regime_distribution": overview.get("regime_distribution", []),
        "conventions": {
            "LEO": "perigee < 2,000 km & apogee <= 2,500 km (or period <= 128 min & apogee < 2,000 km)",
            "MEO": "2,000 km <= perigee < 33,000 km & period < 1,380 min",
            "GEOSTATIONARY_LIKE": "period within ±15 min of 1,436.07 min, inclination <= 5 deg, eccentricity < 0.01",
            "GEO": "1,380–1,500 min geosynchronous period & eccentricity < 0.02 (inclined/non-stationary)",
            "HEO": "eccentricity >= 0.25 with apogee >= 10,000 km or perigee <= 2,000 km",
            "OTHER": "Orbits outside standard educational boundaries",
        },
    }


@router.get("/analytics/debris", tags=["Analytics"])
def analytics_debris(snapshot_id: int | None = None, db: Session = Depends(get_db)) -> dict[str, Any]:
    return compute_debris_intelligence(db, snapshot_id)


@router.get("/analytics/data-quality", tags=["Analytics"])
def analytics_data_quality(snapshot_id: int | None = None, db: Session = Depends(get_db)) -> dict[str, Any]:
    overview = compute_catalog_overview(db, snapshot_id)
    if not overview.get("available"):
        return overview
    snap = db.get(DatasetSnapshot, overview["snapshot"]["id"])
    return {
        "available": True,
        "snapshot": overview["snapshot"],
        "epoch_age_distribution": overview["epoch_age_distribution"],
        "propagation_health_sample": overview["propagation_health_sample"],
        "validation_warnings": snap.validation_warnings if snap else [],
    }


@router.get("/conjunctions/reports", tags=["Conjunctions"])
def list_socrates_reports(
    q: str | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    stmt = select(ProviderReport).order_by(ProviderReport.tca_range_km.asc())
    if q:
        term = q.strip()
        if term.isdigit():
            cid = int(term)
            stmt = stmt.where(or_(ProviderReport.norad_cat_id_1 == cid, ProviderReport.norad_cat_id_2 == cid))
        else:
            stmt = stmt.where(
                or_(ProviderReport.object_name_1.ilike(f"%{term}%"), ProviderReport.object_name_2.ilike(f"%{term}%"))
            )
    rows = db.scalars(stmt.limit(limit)).all()
    return {
        "provider": "CelesTrak SOCRATES (7-day public conjunction screening)",
        "disclaimer": "Provider-reported screening summary only. Not operational collision-avoidance guidance.",
        "count": len(rows),
        "reports": [
            {
                "id": r.id,
                "norad_cat_id_1": r.norad_cat_id_1,
                "object_name_1": r.object_name_1,
                "dse_1": r.dse_1,
                "norad_cat_id_2": r.norad_cat_id_2,
                "object_name_2": r.object_name_2,
                "dse_2": r.dse_2,
                "tca_utc": r.tca_utc.replace(tzinfo=UTC).isoformat() if r.tca_utc.tzinfo is None else r.tca_utc.isoformat(),
                "tca_range_km": r.tca_range_km,
                "tca_relative_speed_km_s": r.tca_relative_speed_km_s,
                "max_prob": r.max_prob,
                "dilution_km": r.dilution_km,
                "retrieved_at_utc": ensure_utc(r.retrieved_at).isoformat(),
            }
            for r in rows
        ],
    }


@router.post("/conjunctions/educational-analysis", tags=["Conjunctions"])
async def run_educational_conjunction(
    req: EducationalConjunctionRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    obj_a, elem_a, snap, _ = _get_object_element(db, req.norad_cat_id_a, req.snapshot_id)
    obj_b, elem_b, _, _ = _get_object_element(db, req.norad_cat_id_b, snap.id)
    omm_a = element_to_omm_dict(elem_a, obj_a.object_name, obj_a.object_id)
    omm_b = element_to_omm_dict(elem_b, obj_b.object_name, obj_b.object_id)
    start_dt = req.start_time_utc or datetime.now(UTC)

    sem = get_analysis_semaphore(settings)
    try:
        await asyncio.wait_for(sem.acquire(), timeout=2.0)
    except TimeoutError as exc:
        raise HTTPException(
            status_code=429,
            detail="Another heavy orbital analysis is currently running. Please retry shortly.",
        ) from exc

    try:
        bind = db.get_bind()
        session_factory = sessionmaker(bind=bind, autoflush=False, autocommit=False)

        def _run_pair_analysis() -> dict[str, Any]:
            with session_factory() as thread_db:
                return analyze_pair_close_approach(
                    omm_a,
                    omm_b,
                    start_dt,
                    req.window_hours,
                    req.coarse_step_seconds,
                    thread_db,
                    snap.id,
                )

        return await asyncio.to_thread(_run_pair_analysis)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    finally:
        sem.release()


@router.post("/conjunctions/screen-catalog", tags=["Conjunctions"])
async def screen_catalog_conjunctions(
    req: CatalogScreeningRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    snap = resolve_snapshot(db, req.snapshot_id)
    if snap is None:
        raise HTTPException(status_code=404, detail="No dataset snapshot available.")
    sem = get_analysis_semaphore(settings)
    try:
        await asyncio.wait_for(sem.acquire(), timeout=2.0)
    except TimeoutError as exc:
        raise HTTPException(
            status_code=429,
            detail="Another heavy orbital analysis is currently running. Please retry shortly.",
        ) from exc
    try:
        bind = db.get_bind()
        session_factory = sessionmaker(bind=bind, autoflush=False, autocommit=False)
        snap_id = snap.id
        start_time = req.start_time_utc or datetime.now(UTC)

        def _run_screening() -> dict[str, Any]:
            with session_factory() as thread_db:
                return screen_target_against_catalog(
                    thread_db,
                    req.target_norad_cat_id,
                    snap_id,
                    start_time,
                    req.window_hours,
                    req.threshold_km,
                    req.max_candidates,
                )

        return await asyncio.to_thread(_run_screening)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    finally:
        sem.release()


@router.get("/conjunctions/cdm/sample", tags=["Conjunctions"])
def sample_cdm_endpoint() -> dict[str, Any]:
    return {
        "raw_kvn": SAMPLE_CDM_KVN,
        "analysis": parse_and_analyze_cdm(SAMPLE_CDM_KVN, hard_body_radius_m=15.0),
    }


@router.post("/conjunctions/cdm/analyze", tags=["Conjunctions"])
def analyze_cdm_text_endpoint(req: CDMAnalyzeRequest) -> dict[str, Any]:
    try:
        return parse_and_analyze_cdm(req.raw_text, hard_body_radius_m=req.hard_body_radius_m)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/conjunctions/cdm/upload", tags=["Conjunctions"])
async def analyze_cdm_file_endpoint(
    file: UploadFile = File(...),
    hard_body_radius_m: float = Form(default=15.0, ge=1.0, le=500.0),
) -> dict[str, Any]:
    raw = await _read_bounded_upload(file, 512_000)
    try:
        text_data = raw.decode("utf-8", errors="replace")
        return parse_and_analyze_cdm(text_data, hard_body_radius_m=hard_body_radius_m)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/simulation/orbit", tags=["Simulation Lab"])
def simulate_orbit_endpoint(req: SimulationOrbitRequest) -> dict[str, Any]:
    try:
        return simulate_two_body_orbit(
            altitude_km=req.altitude_km,
            semi_major_axis_km=req.semi_major_axis_km,
            eccentricity=req.eccentricity,
            inclination_deg=req.inclination_deg,
            raan_deg=req.raan_deg,
            arg_perigee_deg=req.arg_perigee_deg,
            initial_anomaly_deg=req.initial_anomaly_deg,
            steps=req.steps,
            label=req.label,
            include_j2=req.include_j2,
            include_drag=req.include_drag,
            area_to_mass_m2_kg=req.area_to_mass_m2_kg,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/simulation/maneuver", tags=["Simulation Lab"])
def simulate_maneuver_endpoint(req: ManeuverPlanRequest) -> dict[str, Any]:
    try:
        return plan_orbital_maneuver(
            initial_altitude_km=req.initial_altitude_km,
            target_altitude_km=req.target_altitude_km,
            inclination_deg=req.inclination_deg,
            plane_change_deg=req.plane_change_deg,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/simulation/compare", tags=["Simulation Lab"])
def simulate_compare_endpoint(req: SimulationCompareRequest) -> dict[str, Any]:
    try:
        res_a = simulate_two_body_orbit(**req.orbit_a.model_dump())
        res_b = simulate_two_body_orbit(**req.orbit_b.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {"orbit_a": res_a, "orbit_b": res_b}


@router.get("/simulation/presets", tags=["Simulation Lab"])
def list_simulation_presets(db: Session = Depends(get_db)) -> dict[str, Any]:
    presets = db.scalars(select(SimulationPreset).order_by(SimulationPreset.id.asc())).all()
    return {
        "presets": [
            {
                "slug": p.slug,
                "title": p.title,
                "description": p.description,
                "parameters": p.parameters_json,
            }
            for p in presets
        ]
    }


@router.get("/scenarios", tags=["Simulation Lab"])
def list_educational_scenarios() -> dict[str, Any]:
    scen_path = REPO_ROOT / "fixtures" / "synthetic-scenarios" / "synthetic_orbital_shells.json"
    if not scen_path.exists():
        return {"disclaimer": "Synthetic educational scenarios unavailable.", "scenarios": []}
    return json.loads(scen_path.read_text(encoding="utf-8"))


@router.post("/snapshots/compare", tags=["Snapshots"])
def compare_snapshots_endpoint(req: SnapshotCompareRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    try:
        return compute_snapshot_comparison(db, req.snapshot_a_id, req.snapshot_b_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/ml/cluster", tags=["Experimental ML Lab"])
async def ml_cluster_endpoint(
    req: MLClusterRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    if not settings.ml_lab_enabled:
        raise HTTPException(status_code=403, detail="Experimental ML Lab is disabled by configuration.")

    sem = get_analysis_semaphore(settings)
    try:
        await asyncio.wait_for(sem.acquire(), timeout=2.0)
    except TimeoutError as exc:
        raise HTTPException(status_code=429, detail="Analysis worker busy; please retry shortly.") from exc

    try:
        bind = db.get_bind()
        session_factory = sessionmaker(bind=bind, autoflush=False, autocommit=False)

        def _run_ml() -> dict[str, Any]:
            with session_factory() as thread_db:
                return run_experimental_clustering(
                    thread_db,
                    req.algorithm,
                    req.n_clusters,
                    req.sample_limit,
                    req.snapshot_id,
                    req.eps,
                    req.min_samples,
                    req.contamination,
                )

        return await asyncio.to_thread(_run_ml)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    finally:
        sem.release()


@router.post("/assistant/chat", tags=["Optional AI Assistant"])
async def assistant_chat_endpoint(
    req: AssistantChatRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    return await answer_space_question(
        db=db,
        settings=settings,
        question=req.question,
        norad_cat_id=req.norad_cat_id,
        snapshot_id=req.snapshot_id,
    )


@router.get("/knowledge", tags=["Knowledge Library"])
def knowledge_library(q: str | None = None) -> dict[str, Any]:
    items = KNOWLEDGE_ARTICLES
    if q:
        term = q.strip().lower()
        items = [
            a
            for a in KNOWLEDGE_ARTICLES
            if term in str(a["title"]).lower() or term in str(a["body"]).lower() or term in str(a["category"]).lower()
        ]
    return {"count": len(items), "articles": items}


@router.post("/reports/generate", tags=["Reports"], dependencies=[Depends(require_public_write_or_admin)])
def generate_report_endpoint(req: ReportGenerateRequest, db: Session = Depends(get_db)) -> Response:
    try:
        payload = build_report_payload(
            db=db,
            report_type=req.report_type,
            norad_cat_id=req.norad_cat_id,
            snapshot_id=req.snapshot_id,
            simulation_summary=req.simulation_summary,
            conjunction_summary=req.conjunction_summary,
        )
        data, media_type, ext = render_report_bytes(db, payload, req.export_format, snapshot_id=req.snapshot_id)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    filename = f"orbit-{req.report_type}-{datetime.now(UTC).strftime('%Y%m%d-%H%M%S')}.{ext}"
    return Response(
        content=data,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/watchlists", tags=["Watchlists"])
def list_watchlist(
    watchlist_name: str | None = Query(default=None, max_length=64),
    db: Session = Depends(get_db),
    scope: str = Depends(workspace_scope),
) -> dict[str, Any]:
    stmt = select(WatchlistItem).where(
        WatchlistItem.watchlist_name.startswith(scope) if scope else ~WatchlistItem.watchlist_name.contains(":")
    ).order_by(WatchlistItem.created_at.desc())
    if watchlist_name:
        stmt = stmt.where(WatchlistItem.watchlist_name == scope + watchlist_name)
    items = list(db.scalars(stmt).all())
    if not items:
        return {"items": []}

    norad_ids = list({w.norad_cat_id for w in items})
    objs_by_id = {
        obj.norad_cat_id: obj
        for obj in db.scalars(select(SpaceObject).where(SpaceObject.norad_cat_id.in_(norad_ids))).all()
    }
    snap = resolve_snapshot(db, None)
    elems_by_id: dict[int, OrbitalElement] = {}
    if snap is not None:
        elem_rows = db.execute(
            select(SnapshotMembership.norad_cat_id, OrbitalElement)
            .join(OrbitalElement, OrbitalElement.id == SnapshotMembership.orbital_element_id)
            .where(SnapshotMembership.snapshot_id == snap.id, SnapshotMembership.norad_cat_id.in_(norad_ids))
        ).all()
        elems_by_id = {cat_id: elem for cat_id, elem in elem_rows}

    enriched = []
    for w in items:
        obj = objs_by_id.get(w.norad_cat_id)
        elem = elems_by_id.get(w.norad_cat_id)
        enriched.append(
            {
                "id": w.id,
                "watchlist_name": w.watchlist_name.removeprefix(scope),
                "norad_cat_id": w.norad_cat_id,
                "notes": w.notes,
                "created_at": ensure_utc(w.created_at).isoformat(),
                "object_name": obj.object_name if obj else f"NORAD {w.norad_cat_id}",
                "classification": obj.classification if obj else "UNKNOWN",
                "regime": elem.regime if elem else None,
                "inclination_deg": elem.inclination_deg if elem else None,
                "perigee_km": round(elem.perigee_km, 2) if elem else None,
                "apogee_km": round(elem.apogee_km, 2) if elem else None,
            }
        )
    return {"items": enriched}


@router.post("/watchlists", status_code=status.HTTP_201_CREATED, tags=["Watchlists"], dependencies=[Depends(require_public_write_or_admin)])
def add_watchlist_item(req: WatchlistCreateRequest, db: Session = Depends(get_db), scope: str = Depends(workspace_scope)) -> dict[str, Any]:
    scoped_name = scope + req.watchlist_name
    if len(scoped_name) > 64 or ":" in req.watchlist_name:
        raise HTTPException(status_code=422, detail="Watchlist name is too long or contains a reserved colon.")
    existing = db.scalar(
        select(WatchlistItem).where(
            WatchlistItem.watchlist_name == scoped_name,
            WatchlistItem.norad_cat_id == req.norad_cat_id,
        )
    )
    if existing:
        existing.notes = req.notes
        db.commit()
        return {"id": existing.id, "norad_cat_id": existing.norad_cat_id, "notes": existing.notes}
    item = WatchlistItem(watchlist_name=scoped_name, norad_cat_id=req.norad_cat_id, notes=req.notes)
    db.add(item)
    db.commit()
    db.refresh(item)
    return {"id": item.id, "norad_cat_id": item.norad_cat_id, "notes": item.notes}


@router.delete("/watchlists/{norad_cat_id}", tags=["Watchlists"], dependencies=[Depends(require_public_write_or_admin)])
def remove_watchlist_item(
    norad_cat_id: int,
    watchlist_name: str | None = Query(default=None, max_length=64),
    db: Session = Depends(get_db),
    scope: str = Depends(workspace_scope),
) -> dict[str, Any]:
    stmt = select(WatchlistItem).where(
        WatchlistItem.norad_cat_id == norad_cat_id,
        WatchlistItem.watchlist_name.startswith(scope) if scope else ~WatchlistItem.watchlist_name.contains(":"),
    )
    if watchlist_name:
        stmt = stmt.where(WatchlistItem.watchlist_name == scope + watchlist_name)
    items = db.scalars(stmt).all()
    for it in items:
        db.delete(it)
    db.commit()
    return {"deleted": len(items), "norad_cat_id": norad_cat_id, "watchlist_name": watchlist_name}


@router.get("/settings", tags=["Settings"])
def get_app_settings(db: Session = Depends(get_db), settings: Settings = Depends(get_settings), scope: str = Depends(workspace_scope)) -> dict[str, Any]:
    rows = db.scalars(select(ApplicationSetting).where(
        ApplicationSetting.key.startswith(scope) if scope else ~ApplicationSetting.key.contains(":")
    )).all()
    stored = {r.key.removeprefix(scope): r.value_json for r in rows}
    flat_preferences = {
        k: (v.get("value") if isinstance(v, dict) and "value" in v else v)
        for k, v in stored.items()
    }
    return {
        "stored_preferences": stored,
        "preferences": flat_preferences,
        "runtime_defaults": {
            "max_visible_objects": settings.max_visible_objects,
            "gp_refresh_min_hours": settings.gp_refresh_min_hours,
            "data_retention_days": settings.data_retention_days,
            "groq_enabled": bool(settings.groq_enabled and settings.groq_api_key.strip()),
            "ml_lab_enabled": settings.ml_lab_enabled,
        },
    }


@router.put("/settings", tags=["Settings"], dependencies=[Depends(require_public_write_or_admin)])
def update_app_setting(req: UpdateSettingsRequest, db: Session = Depends(get_db), scope: str = Depends(workspace_scope)) -> dict[str, Any]:
    payload = req.model_dump(exclude_none=True)
    updated = {}
    for k, v in payload.items():
        row = db.get(ApplicationSetting, scope + k)
        if row is None:
            row = ApplicationSetting(key=scope + k, value_json={"value": v})
            db.add(row)
        else:
            row.value_json = {"value": v}
        updated[k] = v
    db.commit()
    return {"updated": updated}
