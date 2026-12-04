"""Add ON DELETE SET NULL policies for snapshot and data_source foreign keys.

Revision ID: 0002_fk_ondelete_policies
Revises: 0001_initial_schema
Create Date: 2026-12-01
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import context, op

revision = "0002_fk_ondelete_policies"
down_revision = "0001_initial_schema"
branch_labels = None
depends_on = None

_NAMING_CONVENTION = {
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
}

_FK_UPDATES: list[tuple[str, str, str, str]] = [
    ("space_objects", "source_id", "data_sources", "id"),
    ("orbital_elements", "source_id", "data_sources", "id"),
    ("dataset_snapshots", "source_id", "data_sources", "id"),
    ("ingestion_jobs", "snapshot_id", "dataset_snapshots", "id"),
    ("educational_analysis_runs", "snapshot_id", "dataset_snapshots", "id"),
    ("generated_reports", "snapshot_id", "dataset_snapshots", "id"),
]


def _apply_fk_policy(ondelete: str | None) -> None:
    bind = op.get_bind()
    if context.is_offline_mode() and bind.dialect.name == "postgresql":
        # 0001 uses PostgreSQL's default names; SQL-only migration runs cannot inspect a DB.
        for table_name, local_col, ref_table, ref_col in _FK_UPDATES:
            fk_name = f"fk_{table_name}_{local_col}_{ref_table}"
            old_name = f"{table_name}_{local_col}_fkey" if ondelete else fk_name
            op.drop_constraint(old_name, table_name, type_="foreignkey")
            op.create_foreign_key(fk_name, table_name, ref_table, [local_col], [ref_col], ondelete=ondelete)
        return
    inspector = sa.inspect(bind)
    for table_name, local_col, ref_table, ref_col in _FK_UPDATES:
        existing_fks = inspector.get_foreign_keys(table_name)
        matching_fk = next(
            (fk for fk in existing_fks if fk.get("constrained_columns") == [local_col]),
            None,
        )
        new_fk_name = f"fk_{table_name}_{local_col}_{ref_table}"
        drop_name = (matching_fk.get("name") if matching_fk else None) or new_fk_name
        with op.batch_alter_table(
            table_name,
            recreate="always" if bind.dialect.name == "sqlite" else "auto",
            naming_convention=_NAMING_CONVENTION,
        ) as batch_op:
            if matching_fk is not None:
                batch_op.drop_constraint(drop_name, type_="foreignkey")
            batch_op.create_foreign_key(
                new_fk_name,
                ref_table,
                [local_col],
                [ref_col],
                ondelete=ondelete,
            )


def upgrade() -> None:
    _apply_fk_policy("SET NULL")


def downgrade() -> None:
    _apply_fk_policy(None)
