from contextlib import asynccontextmanager
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import select

from planner.db.models import Reminder, Task


def utc(year: int, month: int, day: int, hour: int, minute: int = 0, second: int = 0):
    return datetime(year, month, day, hour, minute, second, tzinfo=UTC)


def as_utc(value: datetime | None) -> datetime | None:
    if value is None or value.tzinfo is not None:
        return value
    return value.replace(tzinfo=UTC)


def task(*, title: str, due_date: date, due_time: time | None) -> Task:
    return Task(id=42, title=title, due_date=due_date, due_time=due_time, status="todo")


def relative_reminder(*, fire_at: datetime, offset_minutes: int = 30) -> Reminder:
    return Reminder(
        id=7,
        task_id=42,
        kind="relative",
        offset_minutes=offset_minutes,
        fire_at=fire_at,
    )


def test_formats_relative_notification():
    from planner.reminders.formatting import format_notification

    note = format_notification(
        reminder=relative_reminder(offset_minutes=30, fire_at=utc(2026, 7, 27, 15, 30)),
        task=task(
            title="Подготовить документы",
            due_date=date(2026, 7, 27),
            due_time=time(18),
        ),
        now=utc(2026, 7, 27, 15, 30, 10),
        timezone=ZoneInfo("Europe/Prague"),
        app_url="https://planner.example/app/",
    )

    assert note.text == (
        "⏰ Напоминание\n\n"
        "Подготовить документы\n"
        "Срок: сегодня в 18:00\n"
        "Напомнили за 30 минут"
    )
    button = note.markup.inline_keyboard[0][0]
    assert button.text == "Открыть задачу"
    assert button.web_app is not None
    assert button.web_app.url.endswith("/app/?task=42")


def test_formats_overdue_notification_after_one_minute():
    from planner.reminders.formatting import format_notification

    note = format_notification(
        reminder=relative_reminder(fire_at=utc(2026, 7, 27, 15, 30)),
        task=task(
            title="Подготовить документы",
            due_date=date(2026, 7, 27),
            due_time=time(18),
        ),
        now=utc(2026, 7, 27, 16),
        timezone=ZoneInfo("Europe/Prague"),
        app_url="https://planner.example/app/",
    )

    assert note.text == (
        "⚠️ Просроченное напоминание\n\n"
        "Подготовить документы\n"
        "Срок: сегодня в 18:00\n"
        "Должно было прийти в 17:30"
    )


@pytest.mark.parametrize(
    ("offset_minutes", "expected"),
    [
        (0, "Напомнили за 0 минут"),
        (1, "Напомнили за 1 минуту"),
        (2, "Напомнили за 2 минуты"),
        (5, "Напомнили за 5 минут"),
        (60, "Напомнили за 1 час"),
        (120, "Напомнили за 2 часа"),
        (300, "Напомнили за 5 часов"),
        (1440, "Напомнили за 1 день"),
        (2880, "Напомнили за 2 дня"),
        (7200, "Напомнили за 5 дней"),
    ],
)
def test_formats_relative_offset_with_russian_units(offset_minutes, expected):
    from planner.reminders.formatting import format_notification

    note = format_notification(
        reminder=relative_reminder(
            offset_minutes=offset_minutes,
            fire_at=utc(2026, 7, 27, 15, 30),
        ),
        task=task(title="<b>Документы</b>", due_date=date(2026, 7, 28), due_time=time(18)),
        now=utc(2026, 7, 27, 15, 30, 10),
        timezone=ZoneInfo("Europe/Prague"),
        app_url="https://planner.example/app/?",
    )

    assert expected in note.text
    assert "Срок: завтра в 18:00" in note.text
    assert "<b>Документы</b>" in note.text
    assert note.markup.inline_keyboard[0][0].web_app.url.count("?") == 1


def test_formats_absolute_rule_and_calendar_date():
    from planner.reminders.formatting import format_notification

    note = format_notification(
        reminder=Reminder(
            id=7,
            task_id=42,
            kind="absolute",
            at_time=time(9, 5),
            fire_at=utc(2026, 7, 29, 7, 5),
        ),
        task=task(title="Документы", due_date=date(2026, 7, 29), due_time=None),
        now=utc(2026, 7, 27, 15, 30),
        timezone=ZoneInfo("Europe/Prague"),
        app_url="https://planner.example/app/",
    )

    assert "Срок: 29.07.2026" in note.text
    assert note.text.endswith("Напоминание на 09:05")


@pytest.mark.parametrize(
    ("attempts", "seconds"),
    [(1, 30), (2, 120), (3, 600), (4, 3600), (9, 3600)],
)
def test_retry_schedule(attempts, seconds):
    from planner.reminders.delivery import retry_delay

    assert retry_delay(attempts) == timedelta(seconds=seconds)


@pytest.fixture
async def due_reminder(db_session):
    now = utc(2026, 7, 27, 15, 30)
    owner_task = Task(
        title="Документы",
        due_date=date(2026, 7, 27),
        due_time=time(18),
        status="todo",
    )
    db_session.add(owner_task)
    await db_session.flush()
    reminder = Reminder(
        task_id=owner_task.id,
        kind="relative",
        offset_minutes=30,
        fire_at=now,
        claimed_at=now,
    )
    db_session.add(reminder)
    await db_session.commit()
    return reminder


async def test_claim_due_reminders_filters_and_leases_rows(db_session):
    from planner.reminders.delivery import claim_due_reminders

    now = utc(2026, 7, 27, 15, 30)
    tasks = [
        Task(title=title, due_date=date(2026, 7, 27), due_time=time(18), status=status)
        for title, status in [
            ("due", "todo"),
            ("retry", "in_progress"),
            ("future", "todo"),
            ("closed", "done"),
            ("leased", "todo"),
            ("sent", "todo"),
        ]
    ]
    db_session.add_all(tasks)
    await db_session.flush()
    reminders = [
        Reminder(task_id=tasks[0].id, kind="relative", offset_minutes=30, fire_at=now),
        Reminder(
            task_id=tasks[1].id,
            kind="relative",
            offset_minutes=30,
            fire_at=now - timedelta(hours=1),
            next_attempt_at=now,
        ),
        Reminder(
            task_id=tasks[2].id,
            kind="relative",
            offset_minutes=30,
            fire_at=now + timedelta(minutes=1),
        ),
        Reminder(task_id=tasks[3].id, kind="relative", offset_minutes=30, fire_at=now),
        Reminder(
            task_id=tasks[4].id,
            kind="relative",
            offset_minutes=30,
            fire_at=now,
            claimed_at=now - timedelta(minutes=4),
        ),
        Reminder(
            task_id=tasks[5].id,
            kind="relative",
            offset_minutes=30,
            fire_at=now,
            sent_at=now,
        ),
    ]
    db_session.add_all(reminders)
    await db_session.commit()

    claimed = await claim_due_reminders(db_session, now)

    assert claimed == [reminders[1].id, reminders[0].id]
    await db_session.refresh(reminders[0])
    await db_session.refresh(reminders[1])
    assert as_utc(reminders[0].claimed_at) == now
    assert as_utc(reminders[1].claimed_at) == now


async def test_claim_due_reminders_reclaims_expired_lease(db_session):
    from planner.reminders.delivery import claim_due_reminders

    now = utc(2026, 7, 27, 15, 30)
    owner_task = Task(
        title="Документы",
        due_date=date(2026, 7, 27),
        due_time=time(18),
        status="todo",
    )
    db_session.add(owner_task)
    await db_session.flush()
    reminder = Reminder(
        task_id=owner_task.id,
        kind="relative",
        offset_minutes=30,
        fire_at=now,
        claimed_at=now - timedelta(minutes=5),
    )
    db_session.add(reminder)
    await db_session.commit()

    assert await claim_due_reminders(db_session, now) == [reminder.id]


async def test_success_marks_sent_and_clears_claim(db_session, due_reminder, monkeypatch):
    from planner.reminders import delivery

    sent = []

    @asynccontextmanager
    async def same_session():
        yield db_session

    monkeypatch.setattr(delivery, "session_scope", same_session)

    async def sender(text, *, reply_markup=None):
        sent.append((text, reply_markup))

    now = utc(2026, 7, 27, 15, 30)
    await delivery.deliver_claimed_reminder(due_reminder.id, now=now, sender=sender)
    await db_session.refresh(due_reminder)
    assert len(sent) == 1
    assert sent[0][1] is not None
    assert as_utc(due_reminder.sent_at) == now
    assert due_reminder.claimed_at is None
    assert due_reminder.last_error is None


async def test_failure_schedules_retry_and_batch_continues(db_session, monkeypatch):
    from planner.reminders import delivery

    now = utc(2026, 7, 27, 15, 30)
    first_task = Task(
        title="Первая",
        due_date=date(2026, 7, 27),
        due_time=time(18),
        status="todo",
    )
    second_task = Task(
        title="Вторая",
        due_date=date(2026, 7, 27),
        due_time=time(18),
        status="todo",
    )
    db_session.add_all([first_task, second_task])
    await db_session.flush()
    first = Reminder(
        task_id=first_task.id,
        kind="relative",
        offset_minutes=30,
        fire_at=now,
        claimed_at=now,
    )
    second = Reminder(
        task_id=second_task.id,
        kind="relative",
        offset_minutes=30,
        fire_at=now,
        claimed_at=now,
    )
    db_session.add_all([first, second])
    await db_session.commit()

    @asynccontextmanager
    async def same_session():
        yield db_session

    monkeypatch.setattr(delivery, "session_scope", same_session)

    async def sender(text, *, reply_markup=None):
        if "Первая" in text:
            raise RuntimeError("telegram unavailable")

    await delivery.deliver_claimed_reminder(first.id, now=now, sender=sender)
    await delivery.deliver_claimed_reminder(second.id, now=now, sender=sender)
    await db_session.refresh(first)
    await db_session.refresh(second)

    assert first.sent_at is None
    assert first.attempts == 1
    assert first.last_error == "telegram unavailable"
    assert as_utc(first.next_attempt_at) == now + timedelta(seconds=30)
    assert first.claimed_at is None
    assert as_utc(second.sent_at) == now
    assert second.claimed_at is None


async def test_delivery_skips_unclaimed_or_closed_task(db_session, monkeypatch):
    from planner.reminders import delivery

    now = utc(2026, 7, 27, 15, 30)
    owner_task = Task(
        title="Закрытая",
        due_date=date(2026, 7, 27),
        due_time=time(18),
        status="done",
    )
    db_session.add(owner_task)
    await db_session.flush()
    reminder = Reminder(
        task_id=owner_task.id,
        kind="relative",
        offset_minutes=30,
        fire_at=now,
        claimed_at=now,
    )
    db_session.add(reminder)
    await db_session.commit()

    @asynccontextmanager
    async def same_session():
        yield db_session

    monkeypatch.setattr(delivery, "session_scope", same_session)

    async def sender(text, *, reply_markup=None):
        pytest.fail("closed task must not be delivered")

    await delivery.deliver_claimed_reminder(reminder.id, now=now, sender=sender)
    await db_session.refresh(reminder)
    assert reminder.sent_at is None
    assert reminder.claimed_at is None


async def test_worker_polls_and_delivers_each_claim(monkeypatch):
    from planner.reminders import worker

    delivered = []
    heartbeat = []

    @asynccontextmanager
    async def fake_scope():
        yield object()

    async def fake_claim(session, now):
        return [7, 8]

    async def fake_deliver(reminder_id, *, now, sender):
        delivered.append((reminder_id, sender))

    async def stop_after_one_poll(seconds):
        assert seconds == 15
        raise StopAsyncIteration

    monkeypatch.setattr(worker, "session_scope", fake_scope)
    monkeypatch.setattr(worker, "claim_due_reminders", fake_claim)
    monkeypatch.setattr(worker, "deliver_claimed_reminder", fake_deliver)
    monkeypatch.setattr(worker, "touch_heartbeat", lambda: heartbeat.append(True))
    monkeypatch.setattr(worker.asyncio, "sleep", stop_after_one_poll)

    with pytest.raises(StopAsyncIteration):
        await worker.run_worker()

    assert [item[0] for item in delivered] == [7, 8]
    assert delivered[0][1] is worker.notify_owner
    assert heartbeat == [True]


async def test_db_session_scope_is_reusable(db_engine, monkeypatch):
    from planner.db import session as db

    maker = db.async_sessionmaker(db_engine, expire_on_commit=False, class_=db.AsyncSession)
    monkeypatch.setattr(db, "_engine", db_engine)
    monkeypatch.setattr(db, "_sessionmaker", maker)

    async with db.session_scope() as session:
        assert (await session.scalars(select(Task))).all() == []
