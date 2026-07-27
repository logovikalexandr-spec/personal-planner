from datetime import UTC, date, datetime, time
from zoneinfo import ZoneInfo

import pytest

from planner.services.reminders import ReminderRuleError, calculate_fire_at


def fire(**overrides):
    data = {
        "due_date": date(2026, 1, 15),
        "due_time": time(18, 0),
        "kind": "relative",
        "offset_minutes": 30,
        "at_time": None,
        "timezone": ZoneInfo("Europe/Prague"),
    }
    data.update(overrides)
    return calculate_fire_at(**data)


def test_relative_winter_is_stored_as_utc():
    assert fire() == datetime(2026, 1, 15, 16, 30, tzinfo=UTC)


def test_relative_summer_uses_dst():
    assert fire(due_date=date(2026, 7, 15)) == datetime(2026, 7, 15, 15, 30, tzinfo=UTC)


def test_absolute_all_day_time_uses_due_date():
    assert fire(
        due_date=date(2026, 7, 27),
        due_time=None,
        kind="absolute",
        offset_minutes=None,
        at_time=time(9, 0),
    ) == datetime(2026, 7, 27, 7, 0, tzinfo=UTC)


def test_relative_requires_due_time():
    with pytest.raises(ReminderRuleError, match="due_time"):
        fire(due_time=None)


def test_nonexistent_prague_wall_time_is_rejected():
    with pytest.raises(ReminderRuleError, match="does not exist"):
        fire(due_date=date(2026, 3, 29), due_time=time(2, 30), offset_minutes=0)


def test_ambiguous_prague_wall_time_uses_first_occurrence():
    assert fire(
        due_date=date(2026, 10, 25),
        due_time=time(2, 30),
        offset_minutes=0,
    ) == datetime(2026, 10, 25, 0, 30, tzinfo=UTC)
