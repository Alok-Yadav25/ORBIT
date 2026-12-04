"""Index foreign keys used by joins and snapshot retention.

Revision ID: 0004_foreign_key_indexes
Revises: 55ec60d3cd1c
"""
from __future__ import annotations

from alembic import op

revision = "0004_foreign_key_indexes"
down_revision = "55ec60d3cd1c"
branch_labels = None
depends_on = None

_INDEXES = (
    ("space_objects", "source_id"),
    ("orbital_elements", "source_id"),
    ("dataset_snapshots", "source_id"),
    ("snapshot_memberships", "orbital_element_id"),
    ("ingestion_jobs", "snapshot_id"),
    ("educational_analysis_runs", "snapshot_id"),
    ("generated_reports", "snapshot_id"),
)


def upgrade() -> None:
    for table, column in _INDEXES:
        op.create_index(f"ix_{table}_{column}", table, [column])


def downgrade() -> None:
    for table, column in reversed(_INDEXES):
        op.drop_index(f"ix_{table}_{column}", table_name=table)
