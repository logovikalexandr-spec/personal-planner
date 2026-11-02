from datetime import date
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from planner.api.auth import TelegramUser, require_owner
from planner.api.deps import get_db
from planner.api.schemas import (
    TaskCreate,
    TaskDetailOut,
    TaskOut,
    TaskPatch,
    TaskPatchResult,
)
from planner.config import Settings, get_settings
from planner.db.models import Task
from planner.services import reminders as reminder_svc
from planner.services import tasks as svc
from planner.services.reminders import ReminderRuleError

router = APIRouter(prefix="/api/tasks")

# Plain scalar fields a PATCH may set directly on the Task model.
_TASK_FIELDS = (
    "title", "priority", "project_id", "due_date", "due_time", "end_date", "end_time",
    "description", "recurrence", "recurrence_json", "progress",
    "pinned", "parent_task_id", "stage_id", "impact",
)


async def _build_detail(db: AsyncSession, task: Task) -> TaskDetailOut:
    """Serialize a Task into TaskDetailOut, including its subtasks."""
    subtasks = await svc.list_subtasks(db, task.id)
    detail = TaskDetailOut.model_validate(task)
    detail.subtasks = [TaskOut.model_validate(s) for s in subtasks]
    return detail


@router.get("", response_model=list[TaskOut])
async def list_tasks(
    _: Annotated[TelegramUser, Depends(require_owner)],
    db: Annotated[AsyncSession, Depends(get_db)],
    scope: str = "all",
    project_id: int | None = None,
    include_children: bool = False,
    on_date: date | None = None,
    from_: date | None = Query(None, alias="from"),
    to: date | None = None,
    parent_task_id: int | None = None,
    today: date | None = None,   # дата клиента (его TZ) для scope today/overdue/week/planned
):
    if project_id is not None and include_children:
        from planner.services.tasks import descendant_project_ids
        project_ids = await descendant_project_ids(db, project_id)
        return await svc.list_tasks(
            db, scope=scope, project_ids=project_ids, on_date=on_date,
            from_date=from_, to_date=to, ref_date=today,
        )
    return await svc.list_tasks(
        db, scope=scope, project_id=project_id, on_date=on_date,
        from_date=from_, to_date=to, parent_task_id=parent_task_id, ref_date=today,
    )


@router.get("/density", response_model=dict[str, str])
async def task_density(
    _: Annotated[TelegramUser, Depends(require_owner)],
    db: Annotated[AsyncSession, Depends(get_db)],
    from_: date = Query(..., alias="from"),
    to: date = Query(...),
):
    """Тепло-нагрузка дней окна для датапикера T1·B: {iso: 'g'|'y'|'r'}."""
    return await svc.day_density(db, from_, to)


@router.get("/{task_id}", response_model=TaskDetailOut)
async def get_task(
    task_id: int,
    _: Annotated[TelegramUser, Depends(require_owner)],
    db: Annotated[AsyncSession, Depends(get_db)],
):
    task = await db.get(Task, task_id)
    if task is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "task not found")
    return await _build_detail(db, task)


@router.post("", response_model=TaskOut, status_code=status.HTTP_201_CREATED)
async def create_task(
    payload: TaskCreate,
    _: Annotated[TelegramUser, Depends(require_owner)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
):
    fields = payload.model_dump(
        exclude_unset=True,
        exclude={"title", "project_id", "tag_ids", "reminders"},
    )
    t = await svc.create_task(db, title=payload.title, project_id=payload.project_id, **fields)
    try:
        if payload.tag_ids is not None:
            await svc.set_task_tags(db, t.id, payload.tag_ids)
        await reminder_svc.replace_reminders(
            db, t, payload.reminders, ZoneInfo(settings.app_timezone)
        )
        await reminder_svc.ensure_default_reminders(db, t, ZoneInfo(settings.app_timezone))
    except ReminderRuleError as exc:
        await db.rollback()
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    await db.commit()
    # tags + attachments: у свежесозданного объекта связи не загружены (selectin срабатывает
    # на SELECT, не на конструировании) → грузим явно, иначе TaskOut сериализация лезет лениво
    # в async вне greenlet → MissingGreenlet 500.
    await db.refresh(t, ["tags", "attachments", "reminders"])
    return t


@router.patch("/{task_id}", response_model=TaskPatchResult)
async def patch_task(
    task_id: int,
    payload: TaskPatch,
    _: Annotated[TelegramUser, Depends(require_owner)],
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
):
    t = await db.get(Task, task_id)
    if t is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "task not found")

    fields = payload.model_dump(exclude_unset=True, exclude={"reminders"})
    was_when = (t.due_date, t.due_time)

    # Apply plain scalar fields first (recurrence_json may be needed for completion).
    for key in _TASK_FIELDS:
        if key in fields:
            value = fields[key]
            if key == "recurrence_json" and value is not None:
                # store the validated dict (model_dump already gave us a dict)
                setattr(t, key, value)
            else:
                setattr(t, key, value)

    if "due_date" in fields:
        await svc.release_internal_inbox_project(db, t)

    try:
        if payload.tag_ids is not None:
            await svc.set_task_tags(db, task_id, payload.tag_ids)

        timezone = ZoneInfo(settings.app_timezone)
        if "reminders" in payload.model_fields_set:
            await reminder_svc.replace_reminders(db, t, payload.reminders or [], timezone)
        elif {"due_date", "due_time"} & payload.model_fields_set:
            await reminder_svc.reschedule_unsent_reminders(db, t, timezone)
        # Срок перенесли — напоминания на новое время; снятые без переноса — его выбор, остаются.
        if (t.due_date, t.due_time) != was_when:
            await reminder_svc.rearm_moved_reminders(db, t, timezone)
            await reminder_svc.ensure_default_reminders(db, t, timezone)
    except ReminderRuleError as exc:
        await db.rollback()
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc

    next_task = None
    if payload.status is not None:
        if payload.status == "done" and t.recurrence_json:
            # complete-with-recurrence: close current + generate next instance
            _, next_task = await svc.complete_task(db, task_id)
        else:
            await svc.set_status(db, task_id, payload.status)

    await db.flush()
    await db.commit()
    await db.refresh(t, ["reminders"])

    result = TaskPatchResult(task=await _build_detail(db, t))
    if next_task is not None:
        await db.refresh(next_task)
        result.next_task = await _build_detail(db, next_task)
    return result


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_task(
    task_id: int,
    _: Annotated[TelegramUser, Depends(require_owner)],
    db: Annotated[AsyncSession, Depends(get_db)],
):
    ok = await svc.delete_task(db, task_id)
    if not ok:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "task not found")
    await db.commit()
