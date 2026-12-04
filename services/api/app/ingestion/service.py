from __future__ import annotations

import asyncio
import csv
import hashlib
import json
from collections import Counter
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import REPO_ROOT, Settings
from app.core.logging import get_logger
from app.core.security import enforce_database_budget
from app.ingestion.parsers import (
    classify_object_from_metadata,
    parse_omm_csv_text,
    parse_uploaded_orbital_file,
)
from app.models.entities import (
    DatasetSnapshot,
    DataSource,
    EducationalAnalysisRun,
    GeneratedReport,
    HistoricalMetric,
    IngestionJob,
    OrbitalElement,
    ProviderReport,
    SimulationPreset,
    SnapshotMembership,
    SourceRefreshState,
    SpaceObject,
)
from app.providers.celestrak import ALLOWED_GP_GROUPS, build_gp_url, fetch_celestrak_csv

logger = get_logger(__name__)

DEFAULT_GROUPS_TO_INGEST = [
    "stations",
    "cosmos-2251-debris",
    "fengyun-1c-debris",
    "iridium-33-debris",
    "weather",
    "science",
    "gnss",
    "geo",
    "last-30-days",
    "gpz-plus",
    "analyst",
    "active",
]


def ensure_default_data_sources(db: Session, settings: Settings) -> dict[str, DataSource]:
    defaults = [
        {
            "key": "celestrak_gp",
            "name": "CelesTrak General Perturbations (GP/OMM)",
            "base_url": f"{settings.celestrak_base_url}/NORAD/elements/gp.php",
            "license_notes": "Public GP orbital elements provided by CelesTrak; obey refresh intervals.",
            "min_refresh_hours": settings.gp_refresh_min_hours,
        },
        {
            "key": "celestrak_satcat",
            "name": "CelesTrak Satellite Catalog (SATCAT)",
            "base_url": f"{settings.celestrak_base_url}/pub/satcat.csv",
            "license_notes": "Public catalog metadata including object types and operational status codes.",
            "min_refresh_hours": settings.satcat_refresh_min_hours,
        },
        {
            "key": "celestrak_socrates",
            "name": "CelesTrak SOCRATES Conjunction Reports",
            "base_url": f"{settings.celestrak_base_url}/SOCRATES/sort-minRange.csv",
            "license_notes": "Public 7-day conjunction screening summary provided by CelesTrak SOCRATES.",
            "min_refresh_hours": settings.socrates_refresh_min_hours,
        },
        {
            "key": "orbit_fixture",
            "name": "ORBIT Offline Educational Fixture Dataset",
            "base_url": "local://fixtures/orbital-elements",
            "license_notes": "Curated snapshot extracted from public CelesTrak GP/SATCAT/SOCRATES records for offline reproducible validation.",
            "min_refresh_hours": 0.0,
        },
        {
            "key": "user_upload",
            "name": "User-Supplied Historical Orbital Element File",
            "base_url": "local://upload",
            "license_notes": "User-provided TLE or OMM CSV/JSON data.",
            "min_refresh_hours": 0.0,
        },
    ]
    result: dict[str, DataSource] = {}
    for item in defaults:
        existing = db.scalar(select(DataSource).where(DataSource.key == item["key"]))
        if existing is None:
            existing = DataSource(**item)
            db.add(existing)
            db.flush()
        result[item["key"]] = existing
    db.commit()
    return result


def seed_default_simulation_presets(db: Session) -> None:
    presets = [
        {
            "slug": "iss-leo-circular",
            "title": "ISS-Like LEO Orbit",
            "description": "420 km near-circular Low Earth Orbit at 51.6° inclination demonstrating fast 93-minute orbital period (~7.66 km/s).",
            "parameters_json": {
                "altitude_km": 420.0,
                "eccentricity": 0.0007,
                "inclination_deg": 51.6,
                "raan_deg": 45.0,
                "arg_perigee_deg": 80.0,
                "initial_anomaly_deg": 0.0,
            },
        },
        {
            "slug": "sun-sync-polar",
            "title": "Sun-Synchronous LEO Shell",
            "description": "780 km near-polar (98.5°) orbit typical of Earth-observation satellites and congested polar debris bands.",
            "parameters_json": {
                "altitude_km": 780.0,
                "eccentricity": 0.002,
                "inclination_deg": 98.5,
                "raan_deg": 120.0,
                "arg_perigee_deg": 90.0,
                "initial_anomaly_deg": 30.0,
            },
        },
        {
            "slug": "gps-meo",
            "title": "GNSS Medium Earth Orbit",
            "description": "20,200 km circular MEO orbit at 55° inclination with ~11h 58m half-sidereal period.",
            "parameters_json": {
                "altitude_km": 20200.0,
                "eccentricity": 0.01,
                "inclination_deg": 55.0,
                "raan_deg": 200.0,
                "arg_perigee_deg": 0.0,
                "initial_anomaly_deg": 60.0,
            },
        },
        {
            "slug": "geostationary-like",
            "title": "Geostationary-Like Equatorial Ring",
            "description": "35,786 km near-equatorial circular orbit matching Earth's sidereal rotation period (~23h 56m).",
            "parameters_json": {
                "altitude_km": 35786.0,
                "eccentricity": 0.0004,
                "inclination_deg": 0.1,
                "raan_deg": 0.0,
                "arg_perigee_deg": 0.0,
                "initial_anomaly_deg": 90.0,
            },
        },
        {
            "slug": "molniya-heo",
            "title": "Molniya Highly Elliptical Orbit",
            "description": "Highly eccentric (e = 0.72) critically inclined (63.4°) orbit illustrating Kepler's Second Law speed variation between perigee and apogee.",
            "parameters_json": {
                "altitude_km": 500.0,
                "eccentricity": 0.72,
                "inclination_deg": 63.4,
                "raan_deg": 100.0,
                "arg_perigee_deg": 270.0,
                "initial_anomaly_deg": 10.0,
            },
        },
    ]
    for p in presets:
        existing = db.scalar(select(SimulationPreset).where(SimulationPreset.slug == p["slug"]))
        if existing is None:
            db.add(SimulationPreset(**p))
    db.commit()


def load_satcat_lookup(satcat_path: Path | None) -> dict[int, dict[str, str]]:
    lookup: dict[int, dict[str, str]] = {}
    if not satcat_path or not satcat_path.exists():
        return lookup
    with satcat_path.open("r", encoding="utf-8", errors="replace", newline="") as handle:
        for row in csv.DictReader(handle):
            cid = (row.get("NORAD_CAT_ID") or "").strip()
            if cid.isdigit():
                lookup[int(cid)] = row
    return lookup


def _parse_optional_float(val: str | None) -> float | None:
    if val is None:
        return None
    txt = val.strip()
    if not txt:
        return None
    try:
        return float(txt)
    except ValueError:
        return None


def persist_parsed_snapshot(
    db: Session,
    records: list[dict[str, Any]],
    warnings: list[str],
    snapshot_label: str,
    source_key: str,
    source_id: int | None,
    groups_included: list[str],
    is_fixture: bool = False,
    retrieved_at: datetime | None = None,
    rejected_count_override: int | None = None,
) -> DatasetSnapshot:
    """Persist SpaceObjects, deduplicated OrbitalElements, SnapshotMembership, and HistoricalMetric."""
    now = retrieved_at or datetime.now(UTC)
    # Deduplicate per NORAD ID within this snapshot (priority order: stations, debris, specific, active)
    dedup_by_cat: dict[int, dict[str, Any]] = {}
    for rec in records:
        cid = rec["norad_cat_id"]
        if cid not in dedup_by_cat:
            dedup_by_cat[cid] = rec
        else:
            # Prefer specific group classification over broad 'active'/'general'
            existing_grp = dedup_by_cat[cid]["catalog_group"]
            new_grp = rec["catalog_group"]
            if existing_grp in {"active", "general"} and new_grp not in {"active", "general"}:
                dedup_by_cat[cid] = rec

    unique_records = list(dedup_by_cat.values())
    checksum_hash = hashlib.sha256(
        "|".join(sorted(r["record_hash"] for r in unique_records)).encode("utf-8")
    ).hexdigest()

    # Upsert SpaceObjects in batches
    cat_ids = [r["norad_cat_id"] for r in unique_records]
    existing_objs: dict[int, SpaceObject] = {}
    for chunk_start in range(0, len(cat_ids), 500):
        chunk = cat_ids[chunk_start : chunk_start + 500]
        rows = db.scalars(select(SpaceObject).where(SpaceObject.norad_cat_id.in_(chunk))).all()
        for obj in rows:
            existing_objs[obj.norad_cat_id] = obj

    for r in unique_records:
        cid = r["norad_cat_id"]
        sc = r.get("satcat_row") or {}
        obj = existing_objs.get(cid)
        if obj is None:
            obj = SpaceObject(
                norad_cat_id=cid,
                object_name=r["object_name"],
                object_id=r["object_id"],
                classification=r["classification"],
                satcat_object_type=(sc.get("OBJECT_TYPE") or "").strip() or None,
                ops_status_code=(sc.get("OPS_STATUS_CODE") or "").strip() or None,
                owner=(sc.get("OWNER") or "").strip() or None,
                launch_date=(sc.get("LAUNCH_DATE") or "").strip() or None,
                launch_site=(sc.get("LAUNCH_SITE") or "").strip() or None,
                decay_date=(sc.get("DECAY_DATE") or "").strip() or None,
                rcs_m2=_parse_optional_float(sc.get("RCS")),
                orbit_center=(sc.get("ORBIT_CENTER") or "").strip() or None,
                orbit_type=(sc.get("ORBIT_TYPE") or "").strip() or None,
                primary_group=r["catalog_group"],
                source_id=source_id,
            )
            db.add(obj)
            existing_objs[cid] = obj
        else:
            obj.object_name = r["object_name"]
            if r["object_id"]:
                obj.object_id = r["object_id"]
            if r["classification"] != "UNKNOWN" or obj.classification == "UNKNOWN":
                obj.classification = r["classification"]
            if sc:
                obj.satcat_object_type = (sc.get("OBJECT_TYPE") or "").strip() or obj.satcat_object_type
                obj.ops_status_code = (sc.get("OPS_STATUS_CODE") or "").strip() or obj.ops_status_code
                obj.owner = (sc.get("OWNER") or "").strip() or obj.owner
                obj.launch_date = (sc.get("LAUNCH_DATE") or "").strip() or obj.launch_date
                obj.launch_site = (sc.get("LAUNCH_SITE") or "").strip() or obj.launch_site
                obj.rcs_m2 = _parse_optional_float(sc.get("RCS")) or obj.rcs_m2
            obj.primary_group = r["catalog_group"]

    db.flush()

    # Deduplicate OrbitalElements globally via record_hash
    hashes = [r["record_hash"] for r in unique_records]
    existing_elems: dict[str, OrbitalElement] = {}
    for chunk_start in range(0, len(hashes), 500):
        chunk = hashes[chunk_start : chunk_start + 500]
        rows = db.scalars(select(OrbitalElement).where(OrbitalElement.record_hash.in_(chunk))).all()
        for el in rows:
            existing_elems[el.record_hash] = el

    for r in unique_records:
        rh = r["record_hash"]
        if rh not in existing_elems:
            el = OrbitalElement(
                norad_cat_id=r["norad_cat_id"],
                source_id=source_id,
                epoch=r["epoch"],
                mean_motion=r["mean_motion"],
                eccentricity=r["eccentricity"],
                inclination_deg=r["inclination_deg"],
                ra_of_asc_node_deg=r["ra_of_asc_node_deg"],
                arg_of_pericenter_deg=r["arg_of_pericenter_deg"],
                mean_anomaly_deg=r["mean_anomaly_deg"],
                bstar=r["bstar"],
                mean_motion_dot=r["mean_motion_dot"],
                mean_motion_ddot=r["mean_motion_ddot"],
                ephemeris_type=r["ephemeris_type"],
                classification_type=r["classification_type"],
                element_set_no=r["element_set_no"],
                rev_at_epoch=r["rev_at_epoch"],
                period_min=r["period_min"],
                semi_major_axis_km=r["semi_major_axis_km"],
                apogee_km=r["apogee_km"],
                perigee_km=r["perigee_km"],
                regime=r["regime"],
                source_format=r["source_format"],
                record_hash=rh,
                raw_record_json=r["raw_record_json"],
            )
            db.add(el)
            existing_elems[rh] = el

    db.flush()

    rejected_count = rejected_count_override if rejected_count_override is not None else len(warnings)
    snapshot = DatasetSnapshot(
        snapshot_label=snapshot_label,
        source_id=source_id,
        source_key=source_key,
        is_fixture=is_fixture,
        retrieved_at=now,
        source_updated_at=max((r["epoch"] for r in unique_records), default=now),
        record_count=len(unique_records) + rejected_count,
        valid_count=len(unique_records),
        rejected_count=rejected_count,
        content_checksum=checksum_hash,
        status="READY",
        validation_warnings=warnings[:50],
        groups_included=groups_included,
    )
    db.add(snapshot)
    db.flush()

    memberships = [
        SnapshotMembership(
            snapshot_id=snapshot.id,
            orbital_element_id=existing_elems[r["record_hash"]].id,
            norad_cat_id=r["norad_cat_id"],
            catalog_group=r["catalog_group"],
        )
        for r in unique_records
    ]
    db.add_all(memberships)

    # Record HistoricalMetric summary for snapshot time machine
    class_counts = Counter(r["classification"] for r in unique_records)
    regime_counts = Counter(r["regime"] for r in unique_records)
    db.add(
        HistoricalMetric(
            snapshot_id=snapshot.id,
            recorded_at=now,
            total_objects=len(unique_records),
            payload_count=class_counts.get("ACTIVE_PAYLOAD", 0)
            + class_counts.get("INACTIVE_PAYLOAD", 0)
            + class_counts.get("SPACE_STATION", 0),
            debris_count=class_counts.get("DEBRIS", 0),
            rocket_body_count=class_counts.get("ROCKET_BODY", 0),
            unknown_count=class_counts.get("UNKNOWN", 0),
            regime_counts_json=dict(regime_counts),
        )
    )
    db.commit()
    db.refresh(snapshot)
    return snapshot


def ingest_socrates_csv_file(db: Session, csv_path: Path, max_rows: int = 2500) -> int:
    """Ingest CelesTrak SOCRATES CSV rows into provider_reports (replacing stale cache)."""
    if not csv_path.exists():
        return 0
    db.execute(delete(ProviderReport).where(ProviderReport.provider == "CELESTRAK_SOCRATES"))
    now = datetime.now(UTC)
    count = 0
    skipped_rows = 0
    with csv_path.open("r", encoding="utf-8", errors="replace", newline="") as handle:
        reader = csv.DictReader(handle)
        batch: list[ProviderReport] = []
        for row in reader:
            try:
                id1 = int(row["NORAD_CAT_ID_1"].strip())
                id2 = int(row["NORAD_CAT_ID_2"].strip())
                tca_str = row["TCA"].strip().replace(" ", "T")
                tca_dt = datetime.fromisoformat(tca_str).replace(tzinfo=UTC)
                batch.append(
                    ProviderReport(
                        provider="CELESTRAK_SOCRATES",
                        retrieved_at=now,
                        norad_cat_id_1=id1,
                        object_name_1=row["OBJECT_NAME_1"].strip(),
                        dse_1=_parse_optional_float(row.get("DSE_1")),
                        norad_cat_id_2=id2,
                        object_name_2=row["OBJECT_NAME_2"].strip(),
                        dse_2=_parse_optional_float(row.get("DSE_2")),
                        tca_utc=tca_dt,
                        tca_range_km=float(row["TCA_RANGE"]),
                        tca_relative_speed_km_s=_parse_optional_float(row.get("TCA_RELATIVE_SPEED")),
                        max_prob=_parse_optional_float(row.get("MAX_PROB")),
                        dilution_km=_parse_optional_float(row.get("DILUTION")),
                    )
                )
                count += 1
                if count >= max_rows:
                    break
            except Exception:
                skipped_rows += 1
                continue
        if batch:
            db.add_all(batch)
    db.commit()
    if skipped_rows:
        logger.warning("socrates_csv_skipped_rows", skipped_rows=skipped_rows, path=str(csv_path))
    return count


def ingest_from_local_cache(
    db: Session,
    settings: Settings,
    groups: list[str] | None = None,
    snapshot_label: str = "CelesTrak Local Cache Snapshot",
    is_fixture: bool = False,
) -> DatasetSnapshot | None:
    """Ingest already-downloaded CelesTrak CSVs from .cache/orbital-data into a new snapshot."""
    sources = ensure_default_data_sources(db, settings)
    cache_dir = settings.cache_path
    satcat_path = cache_dir / "satcat.csv"
    satcat_lookup = load_satcat_lookup(satcat_path)

    target_groups = groups or DEFAULT_GROUPS_TO_INGEST
    all_records: list[dict[str, Any]] = []
    all_warnings: list[str] = []
    loaded_groups: list[str] = []
    newest_mtime: datetime | None = None

    for group in target_groups:
        candidates = [
            cache_dir / f"gp_{group}.csv",
            cache_dir / f"{group}_sample.csv",
        ]
        path = next((p for p in candidates if p.exists()), None)
        if not path:
            continue
        mtime = datetime.fromtimestamp(path.stat().st_mtime, tz=UTC)
        if newest_mtime is None or mtime > newest_mtime:
            newest_mtime = mtime
        recs, warns = parse_omm_csv_text(
            path.read_text(encoding="utf-8", errors="replace"),
            catalog_group=group,
            satcat_lookup=satcat_lookup,
            source_format="OMM_CSV",
        )
        all_records.extend(recs)
        all_warnings.extend(warns)
        loaded_groups.append(group)

    if not all_records:
        return None

    source_key = "orbit_fixture" if is_fixture else "celestrak_gp"
    job = IngestionJob(
        source_key=source_key,
        trigger_type="CACHE_INGEST",
        records_fetched=len(all_records) + len(all_warnings),
    )
    db.add(job)
    db.flush()

    snapshot = persist_parsed_snapshot(
        db=db,
        records=all_records,
        warnings=all_warnings,
        snapshot_label=snapshot_label,
        source_key=source_key,
        source_id=sources[source_key].id,
        groups_included=loaded_groups,
        is_fixture=is_fixture,
        retrieved_at=newest_mtime or datetime.now(UTC),
    )
    job.finished_at = datetime.now(UTC)
    job.status = "COMPLETED"
    job.records_stored = snapshot.valid_count
    job.records_rejected = snapshot.rejected_count
    job.snapshot_id = snapshot.id

    # Mark refresh state timestamps from actual cache mtime without triggering network calls
    if not is_fixture:
        state = db.get(SourceRefreshState, "celestrak_gp")
        if state is None:
            state = SourceRefreshState(
                source_key="celestrak_gp",
                last_attempt_at=newest_mtime,
                last_success_at=newest_mtime,
                last_http_status=200,
            )
            db.add(state)

    socrates_path = cache_dir / "socrates_sort_minRange.csv"
    if socrates_path.exists() and db.scalar(select(func.count(ProviderReport.id))) == 0:
        ingest_socrates_csv_file(db, socrates_path)

    db.commit()
    return snapshot


def ingest_fixture_dataset(db: Session, settings: Settings) -> DatasetSnapshot | None:
    """Ingest curated offline fixture datasets from fixtures/orbital-elements/."""
    sources = ensure_default_data_sources(db, settings)
    seed_default_simulation_presets(db)

    fixtures_dir = REPO_ROOT / "fixtures" / "orbital-elements"
    satcat_fixture = fixtures_dir / "curated_satcat_sample.csv"
    satcat_lookup = load_satcat_lookup(satcat_fixture)
    groups_path = fixtures_dir / "curated_catalog_groups.json"
    group_by_id = {
        int(cid): group
        for group, ids in json.loads(groups_path.read_text()).items()
        for cid in ids
    } if groups_path.exists() else {}

    def parse_fixture(path: Path, fallback_group: str):
        recs, warns = parse_omm_csv_text(
            path.read_text(encoding="utf-8", errors="replace"),
            catalog_group=fallback_group, satcat_lookup=satcat_lookup,
        )
        for rec in recs:
            group = group_by_id.get(rec["norad_cat_id"], fallback_group)
            rec["catalog_group"] = group
            rec["classification"] = classify_object_from_metadata(rec["satcat_row"], group)
        return recs, warns

    # First ingest baseline historical snapshot if present and DB has no snapshots yet
    created_latest: DatasetSnapshot | None = None
    existing_count = db.scalar(select(func.count(DatasetSnapshot.id))) or 0

    baseline_path = fixtures_dir / "historical_snapshot_baseline.csv"
    if existing_count == 0 and baseline_path.exists():
        b_recs, b_warns = parse_fixture(baseline_path, "fixture-baseline")
        if b_recs:
            persist_parsed_snapshot(
                db=db,
                records=b_recs,
                warnings=b_warns,
                snapshot_label="Fixture Baseline Snapshot (-48h)",
                source_key="orbit_fixture",
                source_id=sources["orbit_fixture"].id,
                groups_included=sorted({r["catalog_group"] for r in b_recs}),
                is_fixture=True,
                retrieved_at=datetime.now(UTC) - timedelta(days=2),
            )

    current_fixture = fixtures_dir / "curated_omm_sample.csv"
    if current_fixture.exists():
        recs, warns = parse_fixture(current_fixture, "fixture-curated")
        if recs:
            created_latest = persist_parsed_snapshot(
                db=db,
                records=recs,
                warnings=warns,
                snapshot_label="ORBIT Educational Fixture Dataset",
                source_key="orbit_fixture",
                source_id=sources["orbit_fixture"].id,
                groups_included=sorted({r["catalog_group"] for r in recs}),
                is_fixture=True,
                retrieved_at=datetime.now(UTC),
            )

    socrates_fixture = fixtures_dir / "curated_socrates_sample.csv"
    if socrates_fixture.exists():
        ingest_socrates_csv_file(db, socrates_fixture)

    return created_latest


async def refresh_live_celestrak_snapshot(
    db: Session,
    settings: Settings,
    groups: list[str] | None = None,
    include_satcat: bool = False,
    include_socrates: bool = False,
    clear_halt: bool = False,
) -> DatasetSnapshot:
    """Refresh live data from CelesTrak respecting usage policy, concurrency bounds, and error halting."""
    enforce_database_budget(db, settings)
    sources = ensure_default_data_sources(db, settings)
    source_gp_id = sources["celestrak_gp"].id
    target_groups = [
        g
        for g in (
            groups
            or [
                "stations",
                "cosmos-2251-debris",
                "fengyun-1c-debris",
                "iridium-33-debris",
                "weather",
                "science",
                "gnss",
                "geo",
            ]
        )
        if g in ALLOWED_GP_GROUPS
    ]
    if not target_groups:
        raise ValueError("No valid CelesTrak GP groups specified.")

    bind = db.get_bind()
    session_factory = sessionmaker(bind=bind, autoflush=False, autocommit=False)

    job = IngestionJob(source_key="celestrak_gp", trigger_type="LIVE_REFRESH")
    db.add(job)
    db.commit()
    db.refresh(job)
    job_id = job.id

    try:
        fetch_sem = asyncio.Semaphore(3)

        async def _fetch_group(grp: str) -> tuple[str, Path]:
            async with fetch_sem:
                with session_factory() as task_db:
                    path = await fetch_celestrak_csv(
                        task_db,
                        settings,
                        source_key=f"celestrak_gp:{grp}",
                        url=build_gp_url(settings, grp),
                        cache_filename=f"gp_{grp}.csv",
                        min_hours=settings.gp_refresh_min_hours,
                        clear_halt=clear_halt,
                    )
                return grp, path

        if include_satcat:
            with session_factory() as satcat_db:
                await fetch_celestrak_csv(
                    satcat_db,
                    settings,
                    source_key="celestrak_satcat",
                    url=f"{settings.celestrak_base_url.rstrip('/')}/pub/satcat.csv",
                    cache_filename="satcat.csv",
                    min_hours=settings.satcat_refresh_min_hours,
                    clear_halt=clear_halt,
                )

        fetched_groups = await asyncio.gather(*[_fetch_group(grp) for grp in target_groups])

        soc_path: Path | None = None
        if include_socrates:
            with session_factory() as soc_db:
                soc_path = await fetch_celestrak_csv(
                    soc_db,
                    settings,
                    source_key="celestrak_socrates",
                    url=f"{settings.celestrak_base_url.rstrip('/')}/SOCRATES/sort-minRange.csv",
                    cache_filename="socrates_sort_minRange.csv",
                    min_hours=settings.socrates_refresh_min_hours,
                    clear_halt=clear_halt,
                )

        def _parse_and_persist() -> tuple[int, int]:
            with session_factory() as work_db:
                satcat_lookup = load_satcat_lookup(settings.cache_path / "satcat.csv")
                all_records: list[dict[str, Any]] = []
                all_warnings: list[str] = []
                for grp, csv_path in fetched_groups:
                    recs, warns = parse_omm_csv_text(
                        csv_path.read_text(encoding="utf-8", errors="replace"),
                        catalog_group=grp,
                        satcat_lookup=satcat_lookup,
                    )
                    all_records.extend(recs)
                    all_warnings.extend(warns)

                if soc_path is not None:
                    ingest_socrates_csv_file(work_db, soc_path)

                snapshot = persist_parsed_snapshot(
                    db=work_db,
                    records=all_records,
                    warnings=all_warnings,
                    snapshot_label=f"CelesTrak Live Refresh ({', '.join(target_groups[:3])})",
                    source_key="celestrak_gp",
                    source_id=source_gp_id,
                    groups_included=target_groups,
                    is_fixture=False,
                )
                work_job = work_db.get(IngestionJob, job_id)
                if work_job is not None:
                    work_job.finished_at = datetime.now(UTC)
                    work_job.status = "COMPLETED"
                    work_job.records_fetched = snapshot.record_count
                    work_job.records_stored = snapshot.valid_count
                    work_job.records_rejected = snapshot.rejected_count
                    work_job.snapshot_id = snapshot.id
                    work_db.commit()
                pruned = enforce_retention_policy(
                    work_db,
                    retention_days=settings.data_retention_days,
                    min_snapshots_keep=3,
                )
                return snapshot.id, pruned

        snapshot_id, pruned_snapshots = await asyncio.to_thread(_parse_and_persist)
        if pruned_snapshots:
            logger.info("retention_policy_pruned_snapshots", count=pruned_snapshots)
        db.expire_all()
        stored_snapshot = db.get(DatasetSnapshot, snapshot_id)
        if stored_snapshot is None:
            raise RuntimeError(f"Persisted snapshot #{snapshot_id} could not be reloaded.")
        return stored_snapshot
    except Exception as exc:
        job.finished_at = datetime.now(UTC)
        job.status = "FAILED"
        job.error_message = str(exc)
        db.commit()
        raise


def ingest_user_upload(
    db: Session,
    settings: Settings,
    raw_bytes: bytes,
    filename: str,
    label: str | None = None,
) -> DatasetSnapshot:
    enforce_database_budget(db, settings, extra_bytes=len(raw_bytes))
    sources = ensure_default_data_sources(db, settings)
    satcat_lookup = load_satcat_lookup(settings.cache_path / "satcat.csv")
    recs, warns = parse_uploaded_orbital_file(raw_bytes, filename, satcat_lookup=satcat_lookup)
    if not recs:
        raise ValueError("Uploaded file contained zero valid orbital element records.")
    return persist_parsed_snapshot(
        db=db,
        records=recs,
        warnings=warns,
        snapshot_label=label or f"Uploaded Snapshot: {filename}"[:128],
        source_key="user_upload",
        source_id=sources["user_upload"].id,
        groups_included=["user-upload"],
        is_fixture=False,
    )


def enforce_retention_policy(db: Session, retention_days: int = 30, min_snapshots_keep: int = 3) -> int:
    """Prune expired snapshots safely while clearing nullable child references and orphaned orbital elements."""
    total = db.scalar(select(func.count(DatasetSnapshot.id))) or 0
    if total <= min_snapshots_keep:
        return 0
    cutoff = datetime.now(UTC) - timedelta(days=retention_days)
    old_snaps = db.scalars(
        select(DatasetSnapshot)
        .where(DatasetSnapshot.retrieved_at < cutoff, DatasetSnapshot.is_fixture.is_(False))
        .order_by(DatasetSnapshot.retrieved_at.asc())
    ).all()
    deletable = max(0, total - min_snapshots_keep)
    targets = old_snaps[:deletable]
    if not targets:
        return 0

    prune_ids = [snap.id for snap in targets]
    # Clear child snapshot_id references first so existing DBs without ON DELETE SET NULL DDL prune cleanly.
    db.execute(update(IngestionJob).where(IngestionJob.snapshot_id.in_(prune_ids)).values(snapshot_id=None))
    db.execute(
        update(EducationalAnalysisRun)
        .where(EducationalAnalysisRun.snapshot_id.in_(prune_ids))
        .values(snapshot_id=None)
    )
    db.execute(update(GeneratedReport).where(GeneratedReport.snapshot_id.in_(prune_ids)).values(snapshot_id=None))

    for snap in targets:
        db.delete(snap)
    db.flush()

    # Remove orphaned OrbitalElement rows no longer belonging to any snapshot.
    db.execute(delete(OrbitalElement).where(~OrbitalElement.id.in_(select(SnapshotMembership.orbital_element_id))))
    db.commit()
    return len(prune_ids)
