"""training program: blocks by date, exercise roles, set time, code progression

18.10 (тренер/программа.md, services/program.py): блоки и разгрузки по датам, роль и шаг
упражнения в шаблоне, план дня и изменения по «Завершить», время подхода (отдых от нажатия),
скорость во взрыве. Только добавляет: история тренировок на prod не меняется.

Revision ID: f9a0b1c2d3e4
Revises: e8f9a0b1c2d3
Create Date: 2026-10-18 22:00:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "f9a0b1c2d3e4"
down_revision: str | Sequence[str] | None = "e8f9a0b1c2d3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "training_block",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "project_id",
            sa.Integer(),
            sa.ForeignKey("project.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("num", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=40), nullable=False),
        sa.Column("kind", sa.String(length=8), nullable=False, server_default="block"),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=False),
        sa.Column("rir_min", sa.Integer(), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    )
    op.create_index("ix_training_block_project", "training_block", ["project_id", "start_date"])
    with op.batch_alter_table("template_exercise") as b:
        b.add_column(sa.Column("code", sa.String(length=4), nullable=True))
        b.add_column(sa.Column("role", sa.String(length=10), nullable=True))
        b.add_column(sa.Column("load", sa.String(length=6), nullable=True))
        b.add_column(sa.Column("step", sa.Float(), nullable=True))
        b.add_column(sa.Column("by_block", sa.JSON(), nullable=True))
        b.add_column(sa.Column("misses", sa.Integer(), nullable=False, server_default="0"))
        b.add_column(sa.Column("drops", sa.Integer(), nullable=False, server_default="0"))
        b.add_column(sa.Column("target_block", sa.Integer(), nullable=True))
    with op.batch_alter_table("workout_session") as b:
        b.add_column(sa.Column("plan", sa.JSON(), nullable=True))
        b.add_column(sa.Column("changes", sa.JSON(), nullable=True))
        b.add_column(sa.Column("factor", sa.Float(), nullable=True))
        b.add_column(sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True))
        b.add_column(
            sa.Column("auto_closed", sa.Boolean(), nullable=False, server_default=sa.false())
        )
        b.add_column(sa.Column("noted_at", sa.DateTime(timezone=True), nullable=True))
    with op.batch_alter_table("set_log") as b:
        b.add_column(sa.Column("done_at", sa.DateTime(timezone=True), nullable=True))
        b.add_column(sa.Column("speed", sa.String(length=4), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("set_log") as b:
        for col in ("speed", "done_at"):
            b.drop_column(col)
    with op.batch_alter_table("workout_session") as b:
        for col in ("noted_at", "auto_closed", "completed_at", "factor", "changes", "plan"):
            b.drop_column(col)
    with op.batch_alter_table("template_exercise") as b:
        for col in ("target_block", "drops", "misses", "by_block", "step", "load", "role", "code"):
            b.drop_column(col)
    op.drop_index("ix_training_block_project", table_name="training_block")
    op.drop_table("training_block")
