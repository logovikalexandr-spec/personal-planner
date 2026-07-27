from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo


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
