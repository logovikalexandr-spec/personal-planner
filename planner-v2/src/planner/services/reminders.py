from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession

from planner.api.schemas import ReminderIn
from planner.db.models import Reminder, Task


class ReminderRuleError(ValueError):
    pass


def _localize_strict(value: datetime, timezone: ZoneInfo) -> datetime:
    aware = value.replace(tzinfo=timezone, fold=0)
    roundtrip = aware.astimezone(UTC).astimezone(timezone).replace(tzinfo=None)
    if roundtrip != value:
        raise ReminderRuleError("local reminder time does not exist")
    return aware


def calculate_fire_at(
    *,
    due_date: date | None,
    due_time: time | None,
    kind: str,
    offset_minutes: int | None,
    at_time: time | None,
    timezone: ZoneInfo,
) -> datetime:
    if due_date is None:
        raise ReminderRuleError("due_date is required for a reminder")
    if kind == "relative":
        if due_time is None:
            raise ReminderRuleError("due_time is required for a relative reminder")
        if offset_minutes is None or offset_minutes < 0 or at_time is not None:
            raise ReminderRuleError("relative reminder requires non-negative offset_minutes only")
        due = _localize_strict(datetime.combine(due_date, due_time), timezone)
        return due.astimezone(UTC) - timedelta(minutes=offset_minutes)
    if kind == "absolute":
        if at_time is None or offset_minutes is not None:
            raise ReminderRuleError("absolute reminder requires at_time only")
        return _localize_strict(datetime.combine(due_date, at_time), timezone).astimezone(UTC)
    raise ReminderRuleError("kind must be relative or absolute")


async def replace_reminders(
    session: AsyncSession,
    task: Task,
    rules: list[ReminderIn],
    timezone: ZoneInfo,
) -> list[Reminder]:
    await session.flush()
    await session.refresh(task, ["reminders"])

    # Consume each matching row once. This preserves delivery state across the
    # unconditional TaskDetail PATCH while still supporting duplicate rules.
    existing_by_rule: dict[tuple[str, int | None, time | None], list[Reminder]] = {}
    for reminder in task.reminders:
        key = (reminder.kind, reminder.offset_minutes, reminder.at_time)
        existing_by_rule.setdefault(key, []).append(reminder)

    reconciled: list[Reminder] = []
    for rule in rules:
        key = (rule.kind, rule.offset_minutes, rule.at_time)
        matching = existing_by_rule.get(key, [])
        if matching:
            reminder = matching.pop(0)
            # Schedule edits affect unsent matching rules only. A no-op PATCH
            # leaves all delivery fields (including an active lease) intact.
            if reminder.sent_at is None:
                fire_at = calculate_fire_at(
                    due_date=task.due_date,
                    due_time=task.due_time,
                    kind=rule.kind,
                    offset_minutes=rule.offset_minutes,
                    at_time=rule.at_time,
                    timezone=timezone,
                )
                if reminder.fire_at != fire_at:
                    reminder.fire_at = fire_at
                    reminder.claimed_at = None
                    reminder.next_attempt_at = None
                    reminder.last_error = None
        else:
            reminder = Reminder(
                task_id=task.id,
                kind=rule.kind,
                offset_minutes=rule.offset_minutes,
                at_time=rule.at_time,
                fire_at=calculate_fire_at(
                    due_date=task.due_date,
                    due_time=task.due_time,
                    kind=rule.kind,
                    offset_minutes=rule.offset_minutes,
                    at_time=rule.at_time,
                    timezone=timezone,
                ),
            )
            session.add(reminder)
        reconciled.append(reminder)

    for remaining in existing_by_rule.values():
        for reminder in remaining:
            await session.delete(reminder)
    await session.flush()
    return reconciled


async def clone_reminder_rules(
    session: AsyncSession,
    source: Task,
    target: Task,
    timezone: ZoneInfo,
) -> list[Reminder]:
    rules = [
        ReminderIn(
            kind=reminder.kind,
            offset_minutes=reminder.offset_minutes,
            at_time=reminder.at_time,
        )
        for reminder in source.reminders
    ]
    return await replace_reminders(session, target, rules, timezone)


async def reschedule_unsent_reminders(
    session: AsyncSession,
    task: Task,
    timezone: ZoneInfo,
) -> list[Reminder]:
    await session.flush()
    await session.refresh(task, ["reminders"])
    for reminder in list(task.reminders):
        if (reminder.sent_at is None and reminder.kind == "relative" and task.due_time is None
                and reminder.offset_minutes in DEFAULT_OFFSETS):
            # Время сняли (весь день): «за 10 минут» и «в начало» по умолчанию больше не к чему —
            # уходят, а не роняют правку 422 (с 02.11 они у каждой задачи со временем);
            # своё правило — 422, как раньше.
            task.reminders.remove(reminder)
            await session.delete(reminder)
            continue
        if reminder.sent_at is None:
            reminder.fire_at = calculate_fire_at(
                due_date=task.due_date,
                due_time=task.due_time,
                kind=reminder.kind,
                offset_minutes=reminder.offset_minutes,
                at_time=reminder.at_time,
                timezone=timezone,
            )
            reminder.claimed_at = None
            reminder.next_attempt_at = None
            reminder.last_error = None
    await session.flush()
    return task.reminders


# Владелец 02.11.2026: «если я тебе говорю поставить какое-то напоминание, мне обязательно
# минимально хотя бы за 10 минут до начала этой задачи предупредить и во время начала задачи
# тоже». Задача со сроком и временем без напоминаний получает оба — откуда бы она ни пришла
# (Planner, AURA, бот, следующий повтор).
DEFAULT_OFFSETS = (10, 0)


async def ensure_default_reminders(
    session: AsyncSession,
    task: Task,
    timezone: ZoneInfo,
    now: datetime | None = None,
) -> list[Reminder]:
    """Открытая задача со временем и без напоминаний — «за 10 минут» и «в начало»; уже прошедшие
    не ставятся (иначе сразу пришло бы «просроченное»). → добавленные."""
    if task.due_date is None or task.due_time is None or task.status not in ("todo", "in_progress"):
        return []
    await session.flush()
    await session.refresh(task, ["reminders"])
    if task.reminders:
        return []
    now = now or datetime.now(UTC)
    added: list[Reminder] = []
    for offset in DEFAULT_OFFSETS:
        try:
            fire_at = calculate_fire_at(
                due_date=task.due_date,
                due_time=task.due_time,
                kind="relative",
                offset_minutes=offset,
                at_time=None,
                timezone=timezone,
            )
        except ReminderRuleError:  # время, которого нет (перевод часов)
            continue
        if fire_at <= now:
            continue
        reminder = Reminder(
            task_id=task.id, kind="relative", offset_minutes=offset, fire_at=fire_at
        )
        session.add(reminder)
        added.append(reminder)
    await session.flush()
    if added:
        await session.refresh(task, ["reminders"])
    return added


async def rearm_moved_reminders(
    session: AsyncSession,
    task: Task,
    timezone: ZoneInfo,
    now: datetime | None = None,
) -> list[Reminder]:
    """Срок перенесли — уже отправленное напоминание с новым временем в будущем придёт снова
    (задачи часто переносят: без этого после переноса приходило бы только неотправленное).
    → перевзведённые."""
    await session.flush()
    await session.refresh(task, ["reminders"])
    now = now or datetime.now(UTC)
    rearmed: list[Reminder] = []
    for reminder in task.reminders:
        if reminder.sent_at is None:
            continue
        try:
            fire_at = calculate_fire_at(
                due_date=task.due_date,
                due_time=task.due_time,
                kind=reminder.kind,
                offset_minutes=reminder.offset_minutes,
                at_time=reminder.at_time,
                timezone=timezone,
            )
        except ReminderRuleError:
            continue
        if fire_at > now:
            reminder.fire_at = fire_at
            reminder.sent_at = None
            reminder.attempts = 0
            reminder.claimed_at = None
            reminder.next_attempt_at = None
            reminder.last_error = None
            rearmed.append(reminder)
    await session.flush()
    return rearmed
