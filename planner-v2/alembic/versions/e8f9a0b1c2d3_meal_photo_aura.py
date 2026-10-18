"""meal_log: photo, AURA analysis, tie to the planned meal

18.10 (решения/2026-10-18-питание-фото-aura.md): снимок еды — строка meal_log (source=photo),
ждёт разбора AURA на Mac (status=waiting), ставится к плановому месту дня по времени
(plan_id, extra). Только добавляет поля: меню и отметки на prod не меняются.

Revision ID: e8f9a0b1c2d3
Revises: d7e8f9a0b1c2
Create Date: 2026-10-18 20:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "e8f9a0b1c2d3"
down_revision: str | Sequence[str] | None = "d7e8f9a0b1c2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("meal_log") as b:
        b.add_column(
            sa.Column("source", sa.String(length=8), nullable=False, server_default="plan")
        )
        b.add_column(sa.Column("photo", sa.String(length=200), nullable=True))
        b.add_column(sa.Column("taken_at", sa.DateTime(timezone=True), nullable=True))
        b.add_column(sa.Column("plan_id", sa.Integer(), nullable=True))
        b.add_column(sa.Column("extra", sa.Boolean(), nullable=False, server_default=sa.false()))
        b.add_column(sa.Column("checked", sa.Boolean(), nullable=False, server_default=sa.false()))
        b.add_column(sa.Column("seen_at", sa.DateTime(timezone=True), nullable=True))
        b.add_column(sa.Column("seen_by", sa.String(length=40), nullable=True))
        b.create_foreign_key(
            "fk_meal_log_plan_id", "meal_log", ["plan_id"], ["id"], ondelete="SET NULL"
        )
    op.create_index("ix_meal_log_status", "meal_log", ["status"])


def downgrade() -> None:
    op.drop_index("ix_meal_log_status", table_name="meal_log")
    with op.batch_alter_table("meal_log") as b:
        b.drop_constraint("fk_meal_log_plan_id", type_="foreignkey")
        for col in (
            "seen_by",
            "seen_at",
            "checked",
            "extra",
            "plan_id",
            "taken_at",
            "photo",
            "source",
        ):
            b.drop_column(col)
