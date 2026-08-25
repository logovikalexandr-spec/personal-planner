"""persist Inbox origin independently from task project

Revision ID: c4d5e6f7a8b9
Revises: a3b4c5d6e7f8
Create Date: 2026-07-29 23:46:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c4d5e6f7a8b9"
down_revision: str | Sequence[str] | None = "a3b4c5d6e7f8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "task",
        sa.Column(
            "inbox_origin",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.execute(
        """
        UPDATE task
        SET inbox_origin = TRUE
        WHERE project_id IN (
            SELECT id FROM project WHERE is_inbox IS TRUE
        )
        """
    )
    op.execute(
        """
        UPDATE task
        SET project_id = NULL
        WHERE inbox_origin IS TRUE
          AND due_date IS NOT NULL
          AND project_id IN (
              SELECT id FROM project WHERE is_inbox IS TRUE
          )
        """
    )


def downgrade() -> None:
    op.drop_column("task", "inbox_origin")
