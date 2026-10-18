"""Программа тренера в базу: блоки по датам и места упражнений в шаблонах цели.

Запуск на prod (после миграции f9a0b1c2d3e4): `python -m planner.db.seed_program --project 23`.
Повтор безвреден (services/workouts.apply_program); `--dry-run` — показать отчёт без записи.
"""
from __future__ import annotations

import argparse
import asyncio
import json

from planner.db.session import session_scope
from planner.services.workouts import apply_program


async def run(project_id: int, dry_run: bool) -> dict:
    async with session_scope() as session:
        report = await apply_program(session, project_id)
        if dry_run:
            await session.rollback()
        else:
            await session.commit()
    return report


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", type=int, required=True)
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    print(json.dumps(asyncio.run(run(a.project, a.dry_run)), ensure_ascii=False))
