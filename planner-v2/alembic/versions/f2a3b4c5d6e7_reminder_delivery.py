"""reminder delivery schedule

Revision ID: f2a3b4c5d6e7
Revises: e1f2a3b4c5d6
Create Date: 2026-07-27 00:00:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "f2a3b4c5d6e7"
down_revision: str | Sequence[str] | None = "e1f2a3b4c5d6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("reminder", sa.Column("fire_at", sa.DateTime(timezone=True)))
    op.add_column("reminder", sa.Column("sent_at", sa.DateTime(timezone=True)))
    op.add_column(
        "reminder",
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column("reminder", sa.Column("last_error", sa.Text()))
    op.add_column("reminder", sa.Column("claimed_at", sa.DateTime(timezone=True)))
    op.add_column("reminder", sa.Column("next_attempt_at", sa.DateTime(timezone=True)))
    op.create_index(
        "ix_reminder_delivery_due",
        "reminder",
        ["sent_at", "fire_at", "next_attempt_at"],
    )

    op.execute(
        """
        INSERT INTO reminder (task_id, kind, at_time, fire_at, attempts, created_at)
        SELECT
            t.id,
            'absolute',
            (t.reminder_at AT TIME ZONE 'Europe/Prague')::time,
            t.reminder_at,
            0,
            now()
        FROM task AS t
        WHERE t.reminder_at IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM reminder AS r WHERE r.task_id = t.id);
        """
    )
    op.execute(
        """
        UPDATE reminder AS r
        SET fire_at = CASE
            WHEN r.kind = 'relative'
              AND t.due_date IS NOT NULL
              AND t.due_time IS NOT NULL
              AND r.offset_minutes IS NOT NULL
            THEN ((t.due_date + t.due_time) AT TIME ZONE 'Europe/Prague')
                 - make_interval(mins => r.offset_minutes)
            WHEN r.kind = 'absolute'
              AND t.due_date IS NOT NULL
              AND r.at_time IS NOT NULL
            THEN ((t.due_date + r.at_time) AT TIME ZONE 'Europe/Prague')
            ELSE r.fire_at
        END
        FROM task AS t
        WHERE r.task_id = t.id AND r.fire_at IS NULL;
        """
    )


def downgrade() -> None:
    op.drop_index("ix_reminder_delivery_due", table_name="reminder")
    op.drop_column("reminder", "next_attempt_at")
    op.drop_column("reminder", "claimed_at")
    op.drop_column("reminder", "last_error")
    op.drop_column("reminder", "attempts")
    op.drop_column("reminder", "sent_at")
    op.drop_column("reminder", "fire_at")
