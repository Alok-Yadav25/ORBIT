from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


class PropagateRequest(BaseModel):
    norad_cat_ids: list[int] = Field(..., min_length=1, max_length=2000)
    timestamp_utc: datetime | None = None
    snapshot_id: int | None = None


class TrajectoryRequest(BaseModel):
    norad_cat_id: int = Field(..., ge=1, le=999_999_999)
    start_time_utc: datetime | None = None
    duration_minutes: float = Field(default=95.0, ge=5.0, le=1440.0)
    step_seconds: float = Field(default=60.0, ge=10.0, le=600.0)
    snapshot_id: int | None = None


class GroundTrackRequest(BaseModel):
    norad_cat_id: int = Field(..., ge=1, le=999_999_999)
    start_time_utc: datetime | None = None
    duration_minutes: float = Field(default=180.0, ge=10.0, le=1440.0)
    step_seconds: float = Field(default=60.0, ge=10.0, le=600.0)
    observer_lat_deg: float | None = Field(default=None, ge=-90.0, le=90.0)
    observer_lon_deg: float | None = Field(default=None, ge=-180.0, le=180.0)
    observer_alt_m: float = Field(default=0.0, ge=-500.0, le=10000.0)
    snapshot_id: int | None = None


class CompareOrbitsRequest(BaseModel):
    norad_cat_ids: list[int] = Field(..., min_length=2, max_length=6)
    timestamp_utc: datetime | None = None
    snapshot_id: int | None = None


class RefreshDataRequest(BaseModel):
    groups: list[str] | None = None
    include_satcat: bool = False
    include_socrates: bool = False
    clear_halt: bool = False


class EducationalConjunctionRequest(BaseModel):
    norad_cat_id_a: int = Field(..., ge=1, le=999_999_999)
    norad_cat_id_b: int = Field(..., ge=1, le=999_999_999)
    start_time_utc: datetime | None = None
    window_hours: float = Field(default=24.0, ge=0.25, le=168.0)
    coarse_step_seconds: float = Field(default=30.0, ge=5.0, le=120.0)
    snapshot_id: int | None = None


class SimulationOrbitRequest(BaseModel):
    label: str = Field(default="Hypothetical Orbit", max_length=80)
    altitude_km: float | None = Field(default=550.0, ge=120.0, le=120000.0)
    semi_major_axis_km: float | None = Field(default=None, ge=6500.0, le=150000.0)
    eccentricity: float = Field(default=0.001, ge=0.0, lt=0.95)
    inclination_deg: float = Field(default=53.0, ge=0.0, le=180.0)
    raan_deg: float = Field(default=45.0, ge=0.0, le=360.0)
    arg_perigee_deg: float = Field(default=0.0, ge=0.0, le=360.0)
    initial_anomaly_deg: float = Field(default=0.0, ge=0.0, le=360.0)
    steps: int = Field(default=180, ge=36, le=360)
    include_j2: bool = False
    include_drag: bool = False
    area_to_mass_m2_kg: float = Field(default=0.015, ge=0.001, le=2.0)


class ManeuverPlanRequest(BaseModel):
    initial_altitude_km: float = Field(default=420.0, ge=160.0, le=60000.0)
    target_altitude_km: float = Field(default=800.0, ge=160.0, le=60000.0)
    inclination_deg: float = Field(default=51.6, ge=0.0, le=180.0)
    plane_change_deg: float = Field(default=0.0, ge=-45.0, le=45.0)


class PassPredictionRequest(BaseModel):
    norad_cat_id: int = Field(..., ge=1, le=999_999_999)
    observer_lat_deg: float = Field(..., ge=-90.0, le=90.0)
    observer_lon_deg: float = Field(..., ge=-180.0, le=180.0)
    observer_alt_m: float = Field(default=0.0, ge=-500.0, le=10000.0)
    start_time_utc: datetime | None = None
    days: int = Field(default=5, ge=1, le=7)
    min_elevation_deg: float = Field(default=10.0, ge=0.0, le=60.0)
    snapshot_id: int | None = None


class CatalogScreeningRequest(BaseModel):
    target_norad_cat_id: int = Field(..., ge=1, le=999_999_999)
    start_time_utc: datetime | None = None
    window_hours: float = Field(default=24.0, ge=1.0, le=72.0)
    threshold_km: float = Field(default=50.0, ge=2.0, le=500.0)
    max_candidates: int = Field(default=1200, ge=50, le=2000)
    snapshot_id: int | None = None


class CDMAnalyzeRequest(BaseModel):
    raw_text: str = Field(..., min_length=20, max_length=250_000)
    hard_body_radius_m: float = Field(default=15.0, ge=1.0, le=500.0)


class SimulationCompareRequest(BaseModel):
    orbit_a: SimulationOrbitRequest
    orbit_b: SimulationOrbitRequest


class SnapshotCompareRequest(BaseModel):
    snapshot_a_id: int
    snapshot_b_id: int


class MLClusterRequest(BaseModel):
    algorithm: Literal["kmeans", "dbscan", "isolation_forest"] = "kmeans"
    n_clusters: int = Field(default=5, ge=2, le=10)
    sample_limit: int = Field(default=1500, ge=50, le=3000)
    snapshot_id: int | None = None
    eps: float = Field(default=0.55, ge=0.1, le=5.0)
    min_samples: int = Field(default=12, ge=3, le=50)
    contamination: float = Field(default=0.03, ge=0.01, le=0.2)


class AssistantChatRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=1200)
    norad_cat_id: int | None = Field(default=None, ge=1, le=999_999_999)
    snapshot_id: int | None = None


class ReportGenerateRequest(BaseModel):
    report_type: Literal["catalog_overview", "debris_intelligence", "object_profile"] = "catalog_overview"
    export_format: Literal["pdf", "csv", "json"] = "json"
    norad_cat_id: int | None = None
    snapshot_id: int | None = None
    simulation_summary: dict[str, Any] | None = None
    conjunction_summary: dict[str, Any] | None = None


class WatchlistCreateRequest(BaseModel):
    norad_cat_id: int = Field(..., ge=1, le=999_999_999)
    watchlist_name: str = Field(default="default", max_length=64)
    notes: str | None = Field(default=None, max_length=500)


class UpdateSettingsRequest(BaseModel):
    theme: Literal["dark", "light", "system"] | None = None
    color_palette: (
        Literal["golden-swarm", "standard", "deuteranopia", "high-contrast", "default", "colorblind_safe", "high_contrast"]
        | None
    ) = None
    time_format: Literal["UTC", "LOCAL"] | None = None
    default_quality: Literal["balanced", "high", "lite", "dense", "low_power"] | None = None
    max_visible_objects: int | None = Field(default=None, ge=100, le=50000)
    show_graticule: bool | None = None
    preferred_snapshot_id: int | None = Field(default=None, ge=1)
