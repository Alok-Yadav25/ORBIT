from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.storage.database import Base


def utc_now() -> datetime:
    return datetime.now(UTC)


class DataSource(Base):
    __tablename__ = "data_sources"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    key: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    base_url: Mapped[str] = mapped_column(String(512), nullable=False)
    license_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    min_refresh_hours: Mapped[float] = mapped_column(Float, default=2.0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class SpaceObject(Base):
    __tablename__ = "space_objects"

    norad_cat_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    object_name: Mapped[str] = mapped_column(String(160), nullable=False, index=True)
    object_id: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    classification: Mapped[str] = mapped_column(String(32), nullable=False, default="UNKNOWN", index=True)
    satcat_object_type: Mapped[str | None] = mapped_column(String(16), nullable=True)
    ops_status_code: Mapped[str | None] = mapped_column(String(8), nullable=True)
    owner: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    launch_date: Mapped[str | None] = mapped_column(String(16), nullable=True)
    launch_site: Mapped[str | None] = mapped_column(String(32), nullable=True)
    decay_date: Mapped[str | None] = mapped_column(String(16), nullable=True)
    rcs_m2: Mapped[float | None] = mapped_column(Float, nullable=True)
    orbit_center: Mapped[str | None] = mapped_column(String(16), nullable=True)
    orbit_type: Mapped[str | None] = mapped_column(String(16), nullable=True)
    primary_group: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    source_id: Mapped[int | None] = mapped_column(ForeignKey("data_sources.id", ondelete="SET NULL"), nullable=True, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    elements: Mapped[list[OrbitalElement]] = relationship(back_populates="space_object")


class OrbitalElement(Base):
    __tablename__ = "orbital_elements"
    __table_args__ = (
        Index("ix_orbital_elements_cat_epoch", "norad_cat_id", "epoch"),
        Index("ix_orbital_elements_regime", "regime"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    norad_cat_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("space_objects.norad_cat_id", ondelete="CASCADE"), nullable=False, index=True
    )
    source_id: Mapped[int | None] = mapped_column(ForeignKey("data_sources.id", ondelete="SET NULL"), nullable=True, index=True)
    epoch: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    mean_motion: Mapped[float] = mapped_column(Float, nullable=False)
    eccentricity: Mapped[float] = mapped_column(Float, nullable=False)
    inclination_deg: Mapped[float] = mapped_column(Float, nullable=False)
    ra_of_asc_node_deg: Mapped[float] = mapped_column(Float, nullable=False)
    arg_of_pericenter_deg: Mapped[float] = mapped_column(Float, nullable=False)
    mean_anomaly_deg: Mapped[float] = mapped_column(Float, nullable=False)
    bstar: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    mean_motion_dot: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    mean_motion_ddot: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    ephemeris_type: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    classification_type: Mapped[str] = mapped_column(String(8), nullable=False, default="U")
    element_set_no: Mapped[int] = mapped_column(Integer, nullable=False, default=999)
    rev_at_epoch: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    period_min: Mapped[float] = mapped_column(Float, nullable=False)
    semi_major_axis_km: Mapped[float] = mapped_column(Float, nullable=False)
    apogee_km: Mapped[float] = mapped_column(Float, nullable=False)
    perigee_km: Mapped[float] = mapped_column(Float, nullable=False)
    regime: Mapped[str] = mapped_column(String(32), nullable=False)

    source_format: Mapped[str] = mapped_column(String(32), nullable=False, default="OMM_CSV")
    record_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    raw_record_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    space_object: Mapped[SpaceObject] = relationship(back_populates="elements")


class DatasetSnapshot(Base):
    __tablename__ = "dataset_snapshots"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    snapshot_label: Mapped[str] = mapped_column(String(128), nullable=False)
    source_id: Mapped[int | None] = mapped_column(ForeignKey("data_sources.id", ondelete="SET NULL"), nullable=True, index=True)
    source_key: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    is_fixture: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    retrieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False, index=True)
    source_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    record_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    valid_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    rejected_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    content_checksum: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="READY")
    validation_warnings: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    groups_included: Mapped[list] = mapped_column(JSON, nullable=False, default=list)


class SnapshotMembership(Base):
    __tablename__ = "snapshot_memberships"
    __table_args__ = (
        Index("ix_snapshot_memberships_snapshot_cat", "snapshot_id", "norad_cat_id"),
    )

    snapshot_id: Mapped[int] = mapped_column(
        ForeignKey("dataset_snapshots.id", ondelete="CASCADE"), primary_key=True
    )
    orbital_element_id: Mapped[int] = mapped_column(
        ForeignKey("orbital_elements.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    norad_cat_id: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)
    catalog_group: Mapped[str] = mapped_column(String(64), nullable=False, default="general")


class IngestionJob(Base):
    __tablename__ = "ingestion_jobs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    source_key: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="RUNNING")
    trigger_type: Mapped[str] = mapped_column(String(32), nullable=False, default="MANUAL")
    records_fetched: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    records_stored: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    records_rejected: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    snapshot_id: Mapped[int | None] = mapped_column(
        ForeignKey("dataset_snapshots.id", ondelete="SET NULL"), nullable=True, index=True
    )
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)


class SourceRefreshState(Base):
    __tablename__ = "source_refresh_state"

    source_key: Mapped[str] = mapped_column(String(64), primary_key=True)
    last_attempt_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_success_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_http_status: Mapped[int | None] = mapped_column(Integer, nullable=True)
    consecutive_failures: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    cooldown_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    automation_halted: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    halted_reason: Mapped[str | None] = mapped_column(Text, nullable=True)


class ProviderReport(Base):
    __tablename__ = "provider_reports"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    provider: Mapped[str] = mapped_column(String(64), nullable=False, default="CELESTRAK_SOCRATES")
    retrieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    norad_cat_id_1: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)
    object_name_1: Mapped[str] = mapped_column(String(160), nullable=False)
    dse_1: Mapped[float | None] = mapped_column(Float, nullable=True)
    norad_cat_id_2: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)
    object_name_2: Mapped[str] = mapped_column(String(160), nullable=False)
    dse_2: Mapped[float | None] = mapped_column(Float, nullable=True)
    tca_utc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    tca_range_km: Mapped[float] = mapped_column(Float, nullable=False)
    tca_relative_speed_km_s: Mapped[float | None] = mapped_column(Float, nullable=True)
    max_prob: Mapped[float | None] = mapped_column(Float, nullable=True)
    dilution_km: Mapped[float | None] = mapped_column(Float, nullable=True)


class EducationalAnalysisRun(Base):
    __tablename__ = "educational_analysis_runs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    analysis_type: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    snapshot_id: Mapped[int | None] = mapped_column(
        ForeignKey("dataset_snapshots.id", ondelete="SET NULL"), nullable=True, index=True
    )
    parameters_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="COMPLETED")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    duration_ms: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)


class AnalysisResult(Base):
    __tablename__ = "analysis_results"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    run_id: Mapped[int] = mapped_column(
        ForeignKey("educational_analysis_runs.id", ondelete="CASCADE"), nullable=False, index=True
    )
    summary_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    provenance_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class SimulationPreset(Base):
    __tablename__ = "simulation_presets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    slug: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    title: Mapped[str] = mapped_column(String(128), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    parameters_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    is_system_preset: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class WatchlistItem(Base):
    __tablename__ = "watchlists"
    __table_args__ = (UniqueConstraint("watchlist_name", "norad_cat_id", name="uq_watchlist_object"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    watchlist_name: Mapped[str] = mapped_column(String(64), nullable=False, default="default")
    norad_cat_id: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class HistoricalMetric(Base):
    __tablename__ = "historical_metrics"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    snapshot_id: Mapped[int] = mapped_column(
        ForeignKey("dataset_snapshots.id", ondelete="CASCADE"), nullable=False, index=True
    )
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    total_objects: Mapped[int] = mapped_column(Integer, nullable=False)
    payload_count: Mapped[int] = mapped_column(Integer, nullable=False)
    debris_count: Mapped[int] = mapped_column(Integer, nullable=False)
    rocket_body_count: Mapped[int] = mapped_column(Integer, nullable=False)
    unknown_count: Mapped[int] = mapped_column(Integer, nullable=False)
    regime_counts_json: Mapped[dict] = mapped_column(JSON, nullable=False)


class GeneratedReport(Base):
    __tablename__ = "generated_reports"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    report_type: Mapped[str] = mapped_column(String(64), nullable=False)
    export_format: Mapped[str] = mapped_column(String(16), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    snapshot_id: Mapped[int | None] = mapped_column(
        ForeignKey("dataset_snapshots.id", ondelete="SET NULL"), nullable=True, index=True
    )
    metadata_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class ApplicationSetting(Base):
    __tablename__ = "application_settings"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)
