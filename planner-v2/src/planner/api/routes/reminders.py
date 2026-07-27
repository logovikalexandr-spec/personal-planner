from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from planner.api.auth import TelegramUser, require_owner
from planner.api.deps import get_db
from planner.api.schemas import ReminderOut, RemindersPut
from planner.config import Settings, get_settings
from planner.db.models import Task
from planner.services import reminders as reminder_svc
from planner.services.reminders import ReminderRuleError

router = APIRouter(prefix="/api")


@router.put("/tasks/{task_id}/reminders", response_model=list[ReminderOut])
async def put_reminders(
    task_id: int,
    payload: RemindersPut,
    _: Annotated[TelegramUser, Depends(require_owner)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
):
    task = await db.get(Task, task_id)
    if task is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "task not found")
    try:
        reminders = await reminder_svc.replace_reminders(
            db, task, payload.reminders, ZoneInfo(settings.app_timezone)
        )
    except ReminderRuleError as exc:
        await db.rollback()
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    await db.commit()
    return reminders
