"""Create initial ORBIT database schema.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-11-30
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "data_sources",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("key", sa.String(length=64), nullable=False),
        sa.Column("name", sa.String(length=128), nullable=False),
        sa.Column("base_url", sa.String(length=512), nullable=False),
        sa.Column("license_notes", sa.Text(), nullable=True),
        sa.Column("min_refresh_hours", sa.Float(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("key"),
    )

    op.create_table(
        "space_objects",
        sa.Column("norad_cat_id", sa.BigInteger(), nullable=False),
        sa.Column("object_name", sa.String(length=160), nullable=False),
        sa.Column("object_id", sa.String(length=32), nullable=True),
        sa.Column("classification", sa.String(length=32), nullable=False),
        sa.Column("satcat_object_type", sa.String(length=16), nullable=True),
        sa.Column("ops_status_code", sa.String(length=8), nullable=True),
        sa.Column("owner", sa.String(length=32), nullable=True),
        sa.Column("launch_date", sa.String(length=16), nullable=True),
        sa.Column("launch_site", sa.String(length=32), nullable=True),
        sa.Column("decay_date", sa.String(length=16), nullable=True),
        sa.Column("rcs_m2", sa.Float(), nullable=True),
        sa.Column("orbit_center", sa.String(length=16), nullable=True),
        sa.Column("orbit_type", sa.String(length=16), nullable=True),
        sa.Column("primary_group", sa.String(length=64), nullable=True),
        sa.Column("source_id", sa.Integer(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["source_id"], ["data_sources.id"]),
        sa.PrimaryKeyConstraint("norad_cat_id"),
    )
    op.create_index("ix_space_objects_object_name", "space_objects", ["object_name"])
    op.create_index("ix_space_objects_object_id", "space_objects", ["object_id"])
    op.create_index("ix_space_objects_classification", "space_objects", ["classification"])
    op.create_index("ix_space_objects_owner", "space_objects", ["owner"])
    op.create_index("ix_space_objects_primary_group", "space_objects", ["primary_group"])

    op.create_table(
        "orbital_elements",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("norad_cat_id", sa.BigInteger(), nullable=False),
        sa.Column("source_id", sa.Integer(), nullable=True),
        sa.Column("epoch", sa.DateTime(timezone=True), nullable=False),
        sa.Column("mean_motion", sa.Float(), nullable=False),
        sa.Column("eccentricity", sa.Float(), nullable=False),
        sa.Column("inclination_deg", sa.Float(), nullable=False),
        sa.Column("ra_of_asc_node_deg", sa.Float(), nullable=False),
        sa.Column("arg_of_pericenter_deg", sa.Float(), nullable=False),
        sa.Column("mean_anomaly_deg", sa.Float(), nullable=False),
        sa.Column("bstar", sa.Float(), nullable=False),
        sa.Column("mean_motion_dot", sa.Float(), nullable=False),
        sa.Column("mean_motion_ddot", sa.Float(), nullable=False),
        sa.Column("ephemeris_type", sa.Integer(), nullable=False),
        sa.Column("classification_type", sa.String(length=8), nullable=False),
        sa.Column("element_set_no", sa.Integer(), nullable=False),
        sa.Column("rev_at_epoch", sa.Integer(), nullable=False),
        sa.Column("period_min", sa.Float(), nullable=False),
        sa.Column("semi_major_axis_km", sa.Float(), nullable=False),
        sa.Column("apogee_km", sa.Float(), nullable=False),
        sa.Column("perigee_km", sa.Float(), nullable=False),
        sa.Column("regime", sa.String(length=32), nullable=False),
        sa.Column("source_format", sa.String(length=32), nullable=False),
        sa.Column("record_hash", sa.String(length=64), nullable=False),
        sa.Column("raw_record_json", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["norad_cat_id"], ["space_objects.norad_cat_id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["source_id"], ["data_sources.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("record_hash"),
    )
    op.create_index("ix_orbital_elements_norad_cat_id", "orbital_elements", ["norad_cat_id"])
    op.create_index("ix_orbital_elements_epoch", "orbital_elements", ["epoch"])
    op.create_index("ix_orbital_elements_cat_epoch", "orbital_elements", ["norad_cat_id", "epoch"])
    op.create_index("ix_orbital_elements_regime", "orbital_elements", ["regime"])

    op.create_table(
        "dataset_snapshots",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("snapshot_label", sa.String(length=128), nullable=False),
        sa.Column("source_id", sa.Integer(), nullable=True),
        sa.Column("source_key", sa.String(length=64), nullable=False),
        sa.Column("is_fixture", sa.Boolean(), nullable=False),
        sa.Column("retrieved_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("source_updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("record_count", sa.Integer(), nullable=False),
        sa.Column("valid_count", sa.Integer(), nullable=False),
        sa.Column("rejected_count", sa.Integer(), nullable=False),
        sa.Column("content_checksum", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("validation_warnings", sa.JSON(), nullable=False),
        sa.Column("groups_included", sa.JSON(), nullable=False),
        sa.ForeignKeyConstraint(["source_id"], ["data_sources.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_dataset_snapshots_source_key", "dataset_snapshots", ["source_key"])
    op.create_index("ix_dataset_snapshots_retrieved_at", "dataset_snapshots", ["retrieved_at"])
    op.create_index("ix_dataset_snapshots_content_checksum", "dataset_snapshots", ["content_checksum"])

    op.create_table(
        "snapshot_memberships",
        sa.Column("snapshot_id", sa.Integer(), nullable=False),
        sa.Column("orbital_element_id", sa.Integer(), nullable=False),
        sa.Column("norad_cat_id", sa.BigInteger(), nullable=False),
        sa.Column("catalog_group", sa.String(length=64), nullable=False),
        sa.ForeignKeyConstraint(["orbital_element_id"], ["orbital_elements.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["snapshot_id"], ["dataset_snapshots.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("snapshot_id", "orbital_element_id"),
    )
    op.create_index("ix_snapshot_memberships_norad_cat_id", "snapshot_memberships", ["norad_cat_id"])
    op.create_index("ix_snapshot_memberships_snapshot_cat", "snapshot_memberships", ["snapshot_id", "norad_cat_id"])

    op.create_table(
        "ingestion_jobs",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("source_key", sa.String(length=64), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("trigger_type", sa.String(length=32), nullable=False),
        sa.Column("records_fetched", sa.Integer(), nullable=False),
        sa.Column("records_stored", sa.Integer(), nullable=False),
        sa.Column("records_rejected", sa.Integer(), nullable=False),
        sa.Column("snapshot_id", sa.Integer(), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(["snapshot_id"], ["dataset_snapshots.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_ingestion_jobs_source_key", "ingestion_jobs", ["source_key"])

    op.create_table(
        "source_refresh_state",
        sa.Column("source_key", sa.String(length=64), nullable=False),
        sa.Column("last_attempt_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_success_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_http_status", sa.Integer(), nullable=True),
        sa.Column("consecutive_failures", sa.Integer(), nullable=False),
        sa.Column("cooldown_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("automation_halted", sa.Boolean(), nullable=False),
        sa.Column("halted_reason", sa.Text(), nullable=True),
        sa.PrimaryKeyConstraint("source_key"),
    )

    op.create_table(
        "provider_reports",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("provider", sa.String(length=64), nullable=False),
        sa.Column("retrieved_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("norad_cat_id_1", sa.BigInteger(), nullable=False),
        sa.Column("object_name_1", sa.String(length=160), nullable=False),
        sa.Column("dse_1", sa.Float(), nullable=True),
        sa.Column("norad_cat_id_2", sa.BigInteger(), nullable=False),
        sa.Column("object_name_2", sa.String(length=160), nullable=False),
        sa.Column("dse_2", sa.Float(), nullable=True),
        sa.Column("tca_utc", sa.DateTime(timezone=True), nullable=False),
        sa.Column("tca_range_km", sa.Float(), nullable=False),
        sa.Column("tca_relative_speed_km_s", sa.Float(), nullable=True),
        sa.Column("max_prob", sa.Float(), nullable=True),
        sa.Column("dilution_km", sa.Float(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_provider_reports_norad_cat_id_1", "provider_reports", ["norad_cat_id_1"])
    op.create_index("ix_provider_reports_norad_cat_id_2", "provider_reports", ["norad_cat_id_2"])
    op.create_index("ix_provider_reports_tca_utc", "provider_reports", ["tca_utc"])

    op.create_table(
        "educational_analysis_runs",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("analysis_type", sa.String(length=64), nullable=False),
        sa.Column("snapshot_id", sa.Integer(), nullable=True),
        sa.Column("parameters_json", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("duration_ms", sa.Float(), nullable=False),
        sa.ForeignKeyConstraint(["snapshot_id"], ["dataset_snapshots.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_educational_analysis_runs_analysis_type", "educational_analysis_runs", ["analysis_type"])

    op.create_table(
        "analysis_results",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("run_id", sa.Integer(), nullable=False),
        sa.Column("summary_json", sa.JSON(), nullable=False),
        sa.Column("provenance_json", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["run_id"], ["educational_analysis_runs.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_analysis_results_run_id", "analysis_results", ["run_id"])

    op.create_table(
        "simulation_presets",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("slug", sa.String(length=64), nullable=False),
        sa.Column("title", sa.String(length=128), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("parameters_json", sa.JSON(), nullable=False),
        sa.Column("is_system_preset", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("slug"),
    )

    op.create_table(
        "watchlists",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("watchlist_name", sa.String(length=64), nullable=False),
        sa.Column("norad_cat_id", sa.BigInteger(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("watchlist_name", "norad_cat_id", name="uq_watchlist_object"),
    )
    op.create_index("ix_watchlists_norad_cat_id", "watchlists", ["norad_cat_id"])

    op.create_table(
        "historical_metrics",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("snapshot_id", sa.Integer(), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("total_objects", sa.Integer(), nullable=False),
        sa.Column("payload_count", sa.Integer(), nullable=False),
        sa.Column("debris_count", sa.Integer(), nullable=False),
        sa.Column("rocket_body_count", sa.Integer(), nullable=False),
        sa.Column("unknown_count", sa.Integer(), nullable=False),
        sa.Column("regime_counts_json", sa.JSON(), nullable=False),
        sa.ForeignKeyConstraint(["snapshot_id"], ["dataset_snapshots.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_historical_metrics_snapshot_id", "historical_metrics", ["snapshot_id"])

    op.create_table(
        "generated_reports",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("report_type", sa.String(length=64), nullable=False),
        sa.Column("export_format", sa.String(length=16), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("snapshot_id", sa.Integer(), nullable=True),
        sa.Column("metadata_json", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["snapshot_id"], ["dataset_snapshots.id"]),
        sa.PrimaryKeyConstraint("id"),
    )

    op.create_table(
        "application_settings",
        sa.Column("key", sa.String(length=64), nullable=False),
        sa.Column("value_json", sa.JSON(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("key"),
    )


def downgrade() -> None:
    for table in [
        "application_settings",
        "generated_reports",
        "historical_metrics",
        "watchlists",
        "simulation_presets",
        "analysis_results",
        "educational_analysis_runs",
        "provider_reports",
        "source_refresh_state",
        "ingestion_jobs",
        "snapshot_memberships",
        "dataset_snapshots",
        "orbital_elements",
        "space_objects",
        "data_sources",
    ]:
        op.drop_table(table)
