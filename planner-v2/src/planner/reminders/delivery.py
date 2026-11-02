from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import structlog
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import contains_eager

from planner.config import get_settings
from planner.db.models import Project, Reminder, Task
from planner.db.session import session_scope
from planner.reminders.formatting import format_notification

log = structlog.get_logger()

ReminderSender = Callable[..., Awaitable[None]]
Clock = Callable[[], datetime]


def retry_delay(attempts: int) -> timedelta:
    seconds = (30, 120, 600)
    return timedelta(seconds=seconds[attempts - 1] if 1 <= attempts <= 3 else 3600)


def _ready_conditions(now: datetime):
    lease_cutoff = now - timedelta(minutes=5)
    return (
        Reminder.sent_at.is_(None),
        Reminder.fire_at.is_not(None),
        Reminder.fire_at <= now,
        or_(Reminder.next_attempt_at.is_(None), Reminder.next_attempt_at <= now),
        or_(Reminder.claimed_at.is_(None), Reminder.claimed_at <= lease_cutoff),
        Task.status.in_(("todo", "in_progress")),
    )


async def count_ready_reminders(session: AsyncSession, now: datetime) -> int:
    statement = (
        select(func.count(Reminder.id))
        .join(Reminder.task)
        .where(*_ready_conditions(now))
    )
    return int((await session.scalar(statement)) or 0)


async def claim_due_reminders(
    session: AsyncSession,
    now: datetime,
    limit: int = 50,
) -> list[int]:
    statement = (
        select(Reminder)
        .join(Reminder.task)
        .where(*_ready_conditions(now))
        .order_by(Reminder.fire_at, Reminder.id)
        .limit(limit)
        .with_for_update(skip_locked=True)
    )
    reminders = list((await session.scalars(statement)).all())
    for reminder in reminders:
        reminder.claimed_at = now
    await session.commit()
    return [reminder.id for reminder in reminders]


async def deliver_claimed_reminder(
    reminder_id: int,
    *,
    claim_token: datetime,
    now: datetime,
    sender: ReminderSender,
    clock: Clock | None = None,
) -> None:
    async with session_scope() as session:
        statement = (
            select(Reminder)
            .join(Reminder.task)
            .options(contains_eager(Reminder.task))
            .where(
                Reminder.id == reminder_id,
                Reminder.claimed_at == claim_token,
            )
            .with_for_update()
        )
        reminder = await session.scalar(statement)
        if reminder is None:
            return

        task = reminder.task
        if reminder.sent_at is not None or task.status not in ("todo", "in_progress"):
            reminder.claimed_at = None
            await session.commit()
            return

        try:
            settings = get_settings()
            project = await session.get(Project, task.project_id) if task.project_id else None
            notification = format_notification(
                reminder=reminder,
                task=task,
                now=now,
                timezone=ZoneInfo(settings.app_timezone),
                app_url=settings.pwa_app_url,
                project_name=None if project is None or project.is_inbox else project.name,
            )
            await sender(notification.text, reply_markup=notification.markup)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            completed_at = (clock or (lambda: datetime.now(UTC)))()
            reminder.attempts += 1
            reminder.last_error = str(exc)[:2000]
            reminder.next_attempt_at = completed_at + retry_delay(reminder.attempts)
            reminder.claimed_at = None
            log.warning(
                "reminder delivery failed",
                reminder_id=reminder.id,
                task_id=task.id,
                attempt=reminder.attempts,
            )
        else:
            reminder.sent_at = (clock or (lambda: datetime.now(UTC)))()
            reminder.last_error = None
            reminder.next_attempt_at = None
            reminder.claimed_at = None
            log.info(
                "reminder delivered",
                reminder_id=reminder.id,
                task_id=task.id,
                attempt=reminder.attempts + 1,
            )
        await session.commit()
