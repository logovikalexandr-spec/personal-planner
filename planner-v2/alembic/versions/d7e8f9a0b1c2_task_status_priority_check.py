"""task status and priority — only known values (CHECK)

12.10 (аудит ALEX F042): задача со статусом «open» и 16 задач с важностью «med» были записаны в базу мимо API; «open»
выпала со всех экранов. Сначала старые значения переводятся в действующие (open → todo, med → medium), потом ограничение.

Revision ID: d7e8f9a0b1c2
Revises: c4d5e6f7a8b9
Create Date: 2026-10-12 10:00:00.000000

"""
from collections.abc import Sequence

from alembic import op

revision: str = "d7e8f9a0b1c2"
down_revision: str | Sequence[str] | None = "c4d5e6f7a8b9"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("UPDATE task SET status = 'todo' WHERE status = 'open'")
    op.execute("UPDATE task SET priority = 'medium' WHERE priority = 'med'")
    op.create_check_constraint("ck_task_status", "task",
                               "status IN ('todo','in_progress','done','wont_do','archived')")
    op.create_check_constraint("ck_task_priority", "task", "priority IN ('none','low','medium','high')")


def downgrade() -> None:
    op.drop_constraint("ck_task_priority", "task", type_="check")
    op.drop_constraint("ck_task_status", "task", type_="check")
