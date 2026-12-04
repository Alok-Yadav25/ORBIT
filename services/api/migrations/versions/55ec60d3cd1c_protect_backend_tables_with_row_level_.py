"""protect backend tables with row level security

Revision ID: 55ec60d3cd1c
Revises: 0002_fk_ondelete_policies
Create Date: 2026-12-04 16:31:24.621655
"""
from __future__ import annotations

from alembic import op

revision = '55ec60d3cd1c'
down_revision = '0002_fk_ondelete_policies'
branch_labels = None
depends_on = None

_TABLES = (
    "data_sources", "space_objects", "orbital_elements", "dataset_snapshots",
    "snapshot_memberships", "ingestion_jobs", "source_refresh_state", "provider_reports",
    "educational_analysis_runs", "analysis_results", "simulation_presets", "watchlists",
    "historical_metrics", "generated_reports", "application_settings", "alembic_version",
)


def upgrade() -> None:
    if op.get_bind().dialect.name != "postgresql":
        return
    # ORBIT uses SQLAlchemy through its table-owning server role. Browser Data API
    # roles must never bypass the API's workspace ownership checks.
    for table in _TABLES:
        op.execute(f'ALTER TABLE public."{table}" ENABLE ROW LEVEL SECURITY')
        op.execute(f'REVOKE ALL ON TABLE public."{table}" FROM PUBLIC')
        for role in ("anon", "authenticated"):
            op.execute(f"""DO $$ BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{role}') THEN
                    EXECUTE 'REVOKE ALL ON TABLE public."{table}" FROM {role}';
                END IF;
            END $$""")


def downgrade() -> None:
    if op.get_bind().dialect.name != "postgresql":
        return
    for table in _TABLES:
        op.execute(f'ALTER TABLE public."{table}" DISABLE ROW LEVEL SECURITY')
    # Do not restore broad client privileges automatically during a rollback.
