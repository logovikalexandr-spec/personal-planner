from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup, WebAppInfo

from planner.db.models import Reminder, Task


@dataclass(frozen=True, slots=True)
class ReminderNotification:
    text: str
    markup: InlineKeyboardMarkup


def _aware_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def _date_label(due_date: date, today: date) -> str:
    if due_date == today:
        return "сегодня"
    if due_date == today + timedelta(days=1):
        return "завтра"
    return due_date.strftime("%d.%m.%Y")


def _due_label(task: Task, today: date) -> str:
    if task.due_date is None:
        return "не указан"
    result = _date_label(task.due_date, today)
    if task.due_time is not None:
        result += f" в {_format_time(task.due_time)}"
    return result


def _format_time(value: time) -> str:
    return value.strftime("%H:%M")


def _plural(value: int, one: str, few: str, many: str) -> str:
    last_two = value % 100
    if 11 <= last_two <= 14:
        return many
    last = value % 10
    if last == 1:
        return one
    if 2 <= last <= 4:
        return few
    return many


def _relative_offset(offset_minutes: int) -> str:
    if offset_minutes == 0:
        return "▶️ Начинается сейчас"
    if offset_minutes % (24 * 60) == 0:
        value = offset_minutes // (24 * 60)
        unit = _plural(value, "день", "дня", "дней")
    elif offset_minutes % 60 == 0:
        value = offset_minutes // 60
        unit = _plural(value, "час", "часа", "часов")
    else:
        value = offset_minutes
        unit = _plural(value, "минуту", "минуты", "минут")
    return f"⏰ Через {value} {unit}"


# Цвет важности — как полоса задачи в Planner (theme.css: high --danger, medium --accent,
# low --blue, none прозрачная);
# владелец 02.11.2026: «хочу видеть именно цвета приоритетов … красный, жёлтый, синий и прозрачный».
PRIORITY_MARK = {"high": "🔴", "medium": "🟠", "low": "🔵", "none": "⚪"}


def _task_url(app_url: str, task_id: int) -> str:
    base = app_url.rstrip("?&")
    separator = "&" if "?" in base else "?"
    return f"{base}{separator}task={task_id}"


def format_notification(
    reminder: Reminder,
    task: Task,
    now: datetime,
    timezone: ZoneInfo,
    app_url: str,
    project_name: str | None = None,
) -> ReminderNotification:
    if reminder.fire_at is None:
        raise ValueError("reminder.fire_at is required")

    now_utc = _aware_utc(now)
    fire_at_utc = _aware_utc(reminder.fire_at)
    local_now = now_utc.astimezone(timezone)
    local_fire_at = fire_at_utc.astimezone(timezone)
    overdue = now_utc - fire_at_utc >= timedelta(minutes=1)

    today = local_now.date()
    when = (
        f"в {_format_time(task.due_time)}"
        if task.due_date == today and task.due_time is not None
        else _due_label(task, today)
    )
    if overdue:
        lead = f"⚠️ Опоздало: должно было прийти в {local_fire_at:%H:%M}"
        when = f"срок {when}"
    elif reminder.kind == "relative" and reminder.offset_minutes is not None:
        lead = _relative_offset(reminder.offset_minutes)
    elif reminder.kind == "absolute" and reminder.at_time is not None:
        lead = f"⏰ Напоминание на {_format_time(reminder.at_time)}"
        when = f"срок {when}"
    else:
        raise ValueError("invalid reminder rule")

    # Первая строка — то, что видно на экране блокировки: цвет важности и задача.
    mark = PRIORITY_MARK.get(task.priority or "none", PRIORITY_MARK["none"])
    text = f"{mark} {task.title}\n" + " · ".join(x for x in (lead, when, project_name) if x)
    markup = InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(
                    text="Открыть задачу",
                    web_app=WebAppInfo(url=_task_url(app_url, task.id)),
                )
            ]
        ]
    )
    return ReminderNotification(text=text, markup=markup)
