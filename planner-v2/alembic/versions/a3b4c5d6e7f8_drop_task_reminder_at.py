"""drop legacy task reminder timestamp

Revision ID: a3b4c5d6e7f8
Revises: f2a3b4c5d6e7
Create Date: 2026-07-28 00:00:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "a3b4c5d6e7f8"
down_revision: str | Sequence[str] | None = "f2a3b4c5d6e7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.alter_column(
        "reminder",
        "fire_at",
        existing_type=sa.DateTime(timezone=True),
        nullable=False,
    )
    op.drop_column("task", "reminder_at")


def downgrade() -> None:
    op.add_column(
        "task",
        sa.Column("reminder_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.alter_column(
        "reminder",
        "fire_at",
        existing_type=sa.DateTime(timezone=True),
        nullable=True,
    )
