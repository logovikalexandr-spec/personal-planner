from __future__ import annotations

from datetime import date as date_cls
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from planner.api.auth import TelegramUser, require_owner
from planner.api.deps import get_db
from planner.services import goal as svc

router = APIRouter(prefix="/api")
Owner = Annotated[TelegramUser, Depends(require_owner)]
Db = Annotated[AsyncSession, Depends(get_db)]


@router.get("/projects/{project_id}/goal")
async def get_goal(project_id: int, _: Owner, db: Db, on: date_cls | None = None):
    """% цели кодом и всё для экрана «Цель» (services/goal.py).

    404 — нет вехи по весу или блоков программы."""
    g = await svc.goal_view(db, project_id, on)
    if g is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="no weight milestone")
    return g
