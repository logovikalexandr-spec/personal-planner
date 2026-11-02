import asyncio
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

    assert note.text == "⚪ Подготовить документы\n⏰ Через 30 минут · в 18:00"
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
        "⚪ Подготовить документы\n⚠️ Опоздало: должно было прийти в 17:30 · срок в 18:00"
    )


@pytest.mark.parametrize(
    ("offset_minutes", "expected"),
    [
        (0, "▶️ Начинается сейчас"),
        (1, "⏰ Через 1 минуту"),
        (2, "⏰ Через 2 минуты"),
        (5, "⏰ Через 5 минут"),
        (10, "⏰ Через 10 минут"),
        (60, "⏰ Через 1 час"),
        (120, "⏰ Через 2 часа"),
        (300, "⏰ Через 5 часов"),
        (1440, "⏰ Через 1 день"),
        (2880, "⏰ Через 2 дня"),
        (7200, "⏰ Через 5 дней"),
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
    assert "завтра в 18:00" in note.text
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

    assert note.text == "⚪ Документы\n⏰ Напоминание на 09:05 · срок 29.07.2026"


@pytest.mark.parametrize(
    ("priority", "mark"),
    [("high", "🔴"), ("medium", "🟠"), ("low", "🔵"), ("none", "⚪")],
)
def test_first_line_is_priority_color_and_title_then_project(priority, mark):
    """Владелец 02.11.2026: цвета важности, как в Planner; первая строка — то, что видно
    на экране блокировки."""
    from planner.reminders.formatting import format_notification

    t = task(title="Оплатить VZP", due_date=date(2026, 7, 27), due_time=time(18))
    t.priority = priority
    start = format_notification(
        reminder=relative_reminder(offset_minutes=0, fire_at=utc(2026, 7, 27, 16)),
        task=t,
        now=utc(2026, 7, 27, 16, 0, 5),
        timezone=ZoneInfo("Europe/Prague"),
        app_url="https://planner.example/app/",
        project_name="Финансы",
    )
    assert start.text == f"{mark} Оплатить VZP\n▶️ Начинается сейчас · в 18:00 · Финансы"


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
    from planner.reminders.delivery import claim_due_reminders, count_ready_reminders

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

    assert await count_ready_reminders(db_session, now) == 2
    claimed = await claim_due_reminders(db_session, now)

    assert claimed == [reminders[1].id, reminders[0].id]
    assert await count_ready_reminders(db_session, now) == 0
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
    await delivery.deliver_claimed_reminder(
        due_reminder.id,
        claim_token=now,
        now=now,
        sender=sender,
        clock=lambda: now,
    )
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

    await delivery.deliver_claimed_reminder(
        first.id,
        claim_token=now,
        now=now,
        sender=sender,
        clock=lambda: now,
    )
    await delivery.deliver_claimed_reminder(
        second.id,
        claim_token=now,
        now=now,
        sender=sender,
        clock=lambda: now,
    )
    await db_session.refresh(first)
    await db_session.refresh(second)

    assert first.sent_at is None
    assert first.attempts == 1
    assert first.last_error == "telegram unavailable"
    assert as_utc(first.next_attempt_at) == now + timedelta(seconds=30)
    assert first.claimed_at is None
    assert as_utc(second.sent_at) == now
    assert second.claimed_at is None


async def test_delivery_uses_completion_clock_after_slow_sender(
    db_session, due_reminder, monkeypatch
):
    from planner.reminders import delivery

    claim_token = utc(2026, 7, 27, 15, 30)
    completed_at = claim_token + timedelta(seconds=7)
    sender_finished = False

    @asynccontextmanager
    async def same_session():
        yield db_session

    monkeypatch.setattr(delivery, "session_scope", same_session)

    async def slow_sender(text, *, reply_markup=None):
        nonlocal sender_finished
        await asyncio.sleep(0)
        sender_finished = True

    def clock():
        assert sender_finished
        return completed_at

    await delivery.deliver_claimed_reminder(
        due_reminder.id,
        claim_token=claim_token,
        now=claim_token,
        sender=slow_sender,
        clock=clock,
    )
    await db_session.refresh(due_reminder)
    assert as_utc(due_reminder.sent_at) == completed_at


async def test_delivery_backoff_starts_when_slow_sender_fails(
    db_session, due_reminder, monkeypatch
):
    from planner.reminders import delivery

    claim_token = utc(2026, 7, 27, 15, 30)
    failed_at = claim_token + timedelta(seconds=11)
    sender_finished = False

    @asynccontextmanager
    async def same_session():
        yield db_session

    monkeypatch.setattr(delivery, "session_scope", same_session)

    async def slow_sender(text, *, reply_markup=None):
        nonlocal sender_finished
        await asyncio.sleep(0)
        sender_finished = True
        raise RuntimeError("telegram unavailable")

    def clock():
        assert sender_finished
        return failed_at

    await delivery.deliver_claimed_reminder(
        due_reminder.id,
        claim_token=claim_token,
        now=claim_token,
        sender=slow_sender,
        clock=clock,
    )
    await db_session.refresh(due_reminder)
    assert as_utc(due_reminder.next_attempt_at) == failed_at + timedelta(seconds=30)


async def test_malformed_reminder_retries_and_next_reminder_sends(db_session, monkeypatch):
    from planner.reminders import delivery

    claim_token = utc(2026, 7, 27, 15, 30)
    owner_tasks = [
        Task(
            title=title,
            due_date=date(2026, 7, 27),
            due_time=time(18),
            status="todo",
        )
        for title in ("Некорректная", "Корректная")
    ]
    db_session.add_all(owner_tasks)
    await db_session.flush()
    malformed = Reminder(
        task_id=owner_tasks[0].id,
        kind="broken",
        fire_at=claim_token,
        claimed_at=claim_token,
    )
    valid = Reminder(
        task_id=owner_tasks[1].id,
        kind="relative",
        offset_minutes=30,
        fire_at=claim_token,
        claimed_at=claim_token,
    )
    db_session.add_all([malformed, valid])
    await db_session.commit()

    @asynccontextmanager
    async def same_session():
        yield db_session

    monkeypatch.setattr(delivery, "session_scope", same_session)
    sent = []

    async def sender(text, *, reply_markup=None):
        sent.append(text)

    for reminder in (malformed, valid):
        await delivery.deliver_claimed_reminder(
            reminder.id,
            claim_token=claim_token,
            now=claim_token,
            sender=sender,
            clock=lambda: claim_token,
        )

    await db_session.refresh(malformed)
    await db_session.refresh(valid)
    assert sent == ["⚪ Корректная\n⏰ Через 30 минут · в 18:00"]
    assert malformed.sent_at is None
    assert malformed.attempts == 1
    assert malformed.last_error == "invalid reminder rule"
    assert as_utc(malformed.next_attempt_at) == claim_token + timedelta(seconds=30)
    assert malformed.claimed_at is None
    assert as_utc(valid.sent_at) == claim_token


async def test_delivery_preserves_cancellation(db_session, due_reminder, monkeypatch):
    from planner.reminders import delivery

    claim_token = utc(2026, 7, 27, 15, 30)

    @asynccontextmanager
    async def same_session():
        yield db_session

    monkeypatch.setattr(delivery, "session_scope", same_session)

    async def cancelled_sender(text, *, reply_markup=None):
        raise asyncio.CancelledError

    with pytest.raises(asyncio.CancelledError):
        await delivery.deliver_claimed_reminder(
            due_reminder.id,
            claim_token=claim_token,
            now=claim_token,
            sender=cancelled_sender,
        )
    await db_session.refresh(due_reminder)
    assert due_reminder.attempts == 0
    assert as_utc(due_reminder.claimed_at) == claim_token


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

    await delivery.deliver_claimed_reminder(
        reminder.id,
        claim_token=now,
        now=now,
        sender=sender,
        clock=lambda: now,
    )
    await db_session.refresh(reminder)
    assert reminder.sent_at is None
    assert reminder.claimed_at is None


async def test_worker_polls_and_delivers_each_claim(monkeypatch):
    from planner.reminders import worker

    delivered = []
    heartbeat = []
    events = []
    logged = []

    @asynccontextmanager
    async def fake_scope():
        yield object()

    async def fake_claim(session, now):
        events.append("poll")
        return [7, 8]

    async def fake_count(session, now):
        return 3

    async def fake_deliver(reminder_id, *, claim_token, now, sender, clock):
        events.append(f"deliver:{reminder_id}")
        delivered.append((reminder_id, claim_token, sender))

    async def stop_after_one_poll(seconds):
        assert seconds == 15
        events.append("sleep")
        raise StopAsyncIteration

    def record_heartbeat():
        events.append("heartbeat")
        heartbeat.append(True)

    monkeypatch.setattr(worker, "session_scope", fake_scope)
    monkeypatch.setattr(worker, "claim_due_reminders", fake_claim)
    monkeypatch.setattr(worker, "count_ready_reminders", fake_count)
    monkeypatch.setattr(worker, "deliver_claimed_reminder", fake_deliver)
    monkeypatch.setattr(worker, "touch_heartbeat", record_heartbeat)
    monkeypatch.setattr(worker.asyncio, "sleep", stop_after_one_poll)
    monkeypatch.setattr(
        worker.log,
        "info",
        lambda event, **fields: logged.append((event, fields)),
    )

    with pytest.raises(StopAsyncIteration):
        await worker.run_worker()

    assert [item[0] for item in delivered] == [7, 8]
    assert delivered[0][1] == delivered[1][1]
    assert delivered[0][2] is worker.notify_owner
    assert heartbeat == [True]
    assert events == ["poll", "heartbeat", "deliver:7", "deliver:8", "sleep"]
    assert logged == [
        ("reminder worker started", {"overdue_ready_count": 3}),
    ]


async def test_worker_heartbeats_before_slow_delivery_completes(monkeypatch):
    from planner.reminders import worker

    delivery_started = asyncio.Event()
    release_delivery = asyncio.Event()
    heartbeat_written = asyncio.Event()

    @asynccontextmanager
    async def fake_scope():
        yield object()

    async def fake_count(session, now):
        return 0

    async def fake_claim(session, now):
        return [7]

    async def slow_delivery(reminder_id, *, claim_token, now, sender, clock):
        delivery_started.set()
        await release_delivery.wait()

    async def stop_after_one_poll(seconds):
        raise StopAsyncIteration

    monkeypatch.setattr(worker, "session_scope", fake_scope)
    monkeypatch.setattr(worker, "count_ready_reminders", fake_count)
    monkeypatch.setattr(worker, "claim_due_reminders", fake_claim)
    monkeypatch.setattr(worker, "deliver_claimed_reminder", slow_delivery)
    monkeypatch.setattr(worker, "touch_heartbeat", heartbeat_written.set)
    monkeypatch.setattr(worker.asyncio, "sleep", stop_after_one_poll)

    worker_task = asyncio.create_task(worker.run_worker())
    try:
        await asyncio.wait_for(delivery_started.wait(), timeout=1)
        assert not worker_task.done()
        assert heartbeat_written.is_set()
    finally:
        release_delivery.set()
        with pytest.raises(StopAsyncIteration):
            await worker_task


async def test_worker_isolates_unexpected_delivery_failure(monkeypatch):
    from planner.reminders import worker

    attempted = []
    logged = []

    @asynccontextmanager
    async def fake_scope():
        yield object()

    async def fake_count(session, now):
        return 0

    async def fake_claim(session, now):
        return [7, 8]

    async def fake_deliver(reminder_id, *, claim_token, now, sender, clock):
        attempted.append(reminder_id)
        if reminder_id == 7:
            raise RuntimeError("database connection reset")

    async def stop_after_one_poll(seconds):
        raise StopAsyncIteration

    monkeypatch.setattr(worker, "session_scope", fake_scope)
    monkeypatch.setattr(worker, "count_ready_reminders", fake_count)
    monkeypatch.setattr(worker, "claim_due_reminders", fake_claim)
    monkeypatch.setattr(worker, "deliver_claimed_reminder", fake_deliver)
    monkeypatch.setattr(worker, "touch_heartbeat", lambda: None)
    monkeypatch.setattr(worker.asyncio, "sleep", stop_after_one_poll)
    monkeypatch.setattr(
        worker.log,
        "exception",
        lambda event, **fields: logged.append((event, fields)),
    )

    with pytest.raises(StopAsyncIteration):
        await worker.run_worker()

    assert attempted == [7, 8]
    assert logged == [
        ("reminder processing crashed", {"reminder_id": 7}),
    ]


async def async_true():
    return True


async def async_false():
    return False


async def test_healthcheck_rejects_missing_heartbeat(tmp_path, monkeypatch):
    from planner.reminders import worker

    monkeypatch.setattr(worker, "HEARTBEAT_PATH", tmp_path / "heartbeat")
    monkeypatch.setattr(worker, "database_is_ready", async_true)

    assert await worker.healthcheck(now=utc(2026, 7, 27, 10)) == 1


async def test_healthcheck_rejects_stale_heartbeat(tmp_path, monkeypatch):
    from planner.reminders import worker

    path = tmp_path / "heartbeat"
    path.write_text("2026-07-27T10:00:00+00:00")
    monkeypatch.setattr(worker, "HEARTBEAT_PATH", path)
    monkeypatch.setattr(worker, "database_is_ready", async_true)

    assert await worker.healthcheck(now=utc(2026, 7, 27, 10, 2)) == 1


async def test_healthcheck_requires_fresh_heartbeat_and_database(tmp_path, monkeypatch):
    from planner.reminders import worker

    path = tmp_path / "heartbeat"
    path.write_text("2026-07-27T10:00:00+00:00")
    monkeypatch.setattr(worker, "HEARTBEAT_PATH", path)
    monkeypatch.setattr(worker, "database_is_ready", async_true)

    assert await worker.healthcheck(now=utc(2026, 7, 27, 10, 0, 30)) == 0

    monkeypatch.setattr(worker, "database_is_ready", async_false)
    assert await worker.healthcheck(now=utc(2026, 7, 27, 10, 0, 30)) == 1


async def test_db_session_scope_is_reusable(db_engine, monkeypatch):
    from planner.db import session as db

    maker = db.async_sessionmaker(db_engine, expire_on_commit=False, class_=db.AsyncSession)
    monkeypatch.setattr(db, "_engine", db_engine)
    monkeypatch.setattr(db, "_sessionmaker", maker)

    async with db.session_scope() as session:
        assert (await session.scalars(select(Task))).all() == []


async def test_moved_task_rearms_sent_reminder_and_keeps_past_sent(db_session):
    """Задачу перенесли после «за 10 минут» — на новом времени оно придёт снова;
    в прошлое — не трогается."""
    from planner.services.reminders import rearm_moved_reminders

    owner_task = Task(title="Перенос", due_date=date(2026, 7, 27), due_time=time(18), status="todo")
    db_session.add(owner_task)
    await db_session.flush()
    sent = Reminder(task_id=owner_task.id, kind="relative", offset_minutes=10,
                    fire_at=utc(2026, 7, 27, 15, 50), sent_at=utc(2026, 7, 27, 15, 50), attempts=1)
    db_session.add(sent)
    await db_session.flush()

    owner_task.due_date = date(2026, 7, 28)
    prague, now = ZoneInfo("Europe/Prague"), utc(2026, 7, 27, 16)
    rearmed = await rearm_moved_reminders(db_session, owner_task, prague, now=now)
    assert [r.id for r in rearmed] == [sent.id]
    assert sent.sent_at is None and sent.attempts == 0
    assert as_utc(sent.fire_at) == utc(2026, 7, 28, 15, 50)

    owner_task.due_date = date(2026, 7, 20)
    sent.sent_at = utc(2026, 7, 27, 16)
    assert await rearm_moved_reminders(db_session, owner_task, prague, now=now) == []
    assert sent.sent_at is not None
