from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

import pytest

from planner.api.schemas import ReminderIn
from planner.db.models import CheckItem, Project, Reminder, Task
from planner.services import reminders as reminder_svc
from planner.services import tasks as svc


async def _inbox(db):
    inbox = Project(name="Inbox", slug="inbox", is_inbox=True)
    db.add(inbox)
    await db.flush()
    return inbox


# --- recompute_progress ---------------------------------------------------- #

@pytest.mark.asyncio
async def test_recompute_progress_from_checkitems(db_session):
    await _inbox(db_session)
    t = await svc.create_task(db_session, title="task")
    await svc.add_checkitem(db_session, t.id, title="a")
    await svc.add_checkitem(db_session, t.id, title="b")
    await svc.add_checkitem(db_session, t.id, title="c")
    assert t.progress == 0
    items = (await db_session.execute(
        CheckItem.__table__.select().where(CheckItem.task_id == t.id)
    )).all()
    first_id = items[0].id
    await svc.update_checkitem(db_session, first_id, done=True)
    # 1/3 -> 33
    assert t.progress == 33
    second_id = items[1].id
    await svc.update_checkitem(db_session, second_id, done=True)
    assert t.progress == 67  # round(2/3*100)


@pytest.mark.asyncio
async def test_progress_manual_kept_when_no_checkitems(db_session):
    await _inbox(db_session)
    t = await svc.create_task(db_session, title="task")
    t.progress = 50
    await db_session.flush()
    await svc.recompute_progress(db_session, t)
    assert t.progress == 50  # no checkitems -> untouched


@pytest.mark.asyncio
async def test_delete_checkitem_recomputes(db_session):
    await _inbox(db_session)
    t = await svc.create_task(db_session, title="task")
    i1 = await svc.add_checkitem(db_session, t.id, title="a")
    i2 = await svc.add_checkitem(db_session, t.id, title="b")
    await svc.update_checkitem(db_session, i1.id, done=True)
    assert t.progress == 50
    await svc.delete_checkitem(db_session, i2.id)
    # now 1/1 done -> 100
    assert t.progress == 100


@pytest.mark.asyncio
async def test_add_checkitem_order_increments(db_session):
    await _inbox(db_session)
    t = await svc.create_task(db_session, title="task")
    i1 = await svc.add_checkitem(db_session, t.id, title="a")
    i2 = await svc.add_checkitem(db_session, t.id, title="b")
    assert i1.order_index == 0
    assert i2.order_index == 1


# --- complete_task --------------------------------------------------------- #

@pytest.mark.asyncio
async def test_complete_task_no_recurrence(db_session):
    await _inbox(db_session)
    t = await svc.create_task(db_session, title="one-off", due_date=date(2026, 6, 2))
    closed, nxt = await svc.complete_task(db_session, t.id)
    assert closed.status == "done"
    assert closed.done_at is not None
    assert nxt is None


@pytest.mark.asyncio
async def test_complete_task_with_recurrence_generates_next(db_session):
    await _inbox(db_session)
    rec = {"freq": "daily", "interval": 1, "base": "due", "end": {"type": "never"}}
    t = await svc.create_task(
        db_session, title="daily", due_date=date(2026, 6, 2), recurrence_json=rec
    )
    closed, nxt = await svc.complete_task(db_session, t.id)
    assert closed.status == "done"
    assert nxt is not None
    assert nxt.status == "todo"
    assert nxt.due_date == date.today() + timedelta(days=1)
    assert nxt.title == "daily"
    assert nxt.progress == 0


@pytest.mark.asyncio
async def test_replayed_recurring_completion_does_not_create_duplicate(db_session):
    await _inbox(db_session)
    rec = {"freq": "daily", "interval": 1, "base": "due", "end": {"type": "never"}}
    task = await svc.create_task(
        db_session, title="daily", due_date=date(2026, 6, 2), recurrence_json=rec
    )

    closed, first_next = await svc.complete_task(db_session, task.id)
    replayed, replay_next = await svc.complete_task(db_session, task.id)
    rows = (await db_session.execute(Task.__table__.select())).all()

    assert closed.status == "done"
    assert replayed.status == "done"
    assert first_next is not None
    assert replay_next is None
    assert len(rows) == 2


@pytest.mark.asyncio
async def test_overdue_recurrence_skips_missed_dates(db_session):
    await _inbox(db_session)
    rec = {"freq": "daily", "interval": 1, "base": "due", "end": {"type": "never"}}
    task = await svc.create_task(
        db_session,
        title="overdue daily",
        due_date=date.today().fromordinal(date.today().toordinal() - 10),
        recurrence_json=rec,
    )

    _, next_task = await svc.complete_task(db_session, task.id)

    assert next_task is not None
    assert next_task.due_date > date.today()


@pytest.mark.asyncio
async def test_generate_next_copies_rules_with_fresh_delivery_state(db_session):
    current = Task(
        title="Еженедельный отчёт",
        due_date=date(2026, 7, 27),
        due_time=time(18, 0),
        status="todo",
        recurrence="weekly",
        recurrence_json={
            "freq": "weekly",
            "interval": 1,
            "base": "due",
            "end": {"type": "never", "value": None},
        },
    )
    db_session.add(current)
    await db_session.flush()
    db_session.add_all([
        Reminder(
            task_id=current.id,
            kind="relative",
            offset_minutes=30,
            fire_at=datetime(2026, 7, 27, 15, 30, tzinfo=UTC),
            sent_at=datetime(2026, 7, 27, 15, 30, tzinfo=UTC),
            attempts=2,
        ),
        Reminder(
            task_id=current.id,
            kind="relative",
            offset_minutes=1440,
            fire_at=datetime(2026, 7, 26, 16, 0, tzinfo=UTC),
        ),
    ])
    await db_session.flush()
    await db_session.refresh(current, ["reminders"])

    next_task = await svc.generate_next(db_session, current)

    assert next_task is not None
    assert [(r.kind, r.offset_minutes) for r in next_task.reminders] == [
        ("relative", 30),
        ("relative", 1440),
    ]
    assert all(r.sent_at is None and r.attempts == 0 for r in next_task.reminders)
    assert all(r.fire_at.date() > current.reminders[0].fire_at.date() for r in next_task.reminders)


@pytest.mark.asyncio
async def test_generate_next_exhausted_recurrence_creates_no_reminders(db_session):
    current = Task(
        title="Последний отчёт",
        due_date=date(2026, 7, 27),
        due_time=time(18, 0),
        status="todo",
        recurrence="weekly",
        recurrence_json={
            "freq": "weekly",
            "interval": 1,
            "base": "due",
            "end": {"type": "count", "value": 0},
        },
    )
    db_session.add(current)
    await db_session.flush()
    db_session.add(
        Reminder(
            task_id=current.id,
            kind="relative",
            offset_minutes=30,
            fire_at=datetime(2026, 7, 27, 15, 30, tzinfo=UTC),
        )
    )
    await db_session.flush()

    next_task = await svc.generate_next(db_session, current)

    assert next_task is None
    rows = await db_session.execute(Reminder.__table__.select())
    assert len(rows.all()) == 1


@pytest.mark.asyncio
async def test_complete_recurrence_base_completion(db_session):
    await _inbox(db_session)
    rec = {"freq": "daily", "interval": 1, "base": "completion", "end": {"type": "never"}}
    # due far in past; base=completion -> next is from today
    t = await svc.create_task(
        db_session, title="x", due_date=date(2020, 1, 1), recurrence_json=rec
    )
    _, nxt = await svc.complete_task(db_session, t.id)
    assert nxt is not None
    assert nxt.due_date == date.today().fromordinal(date.today().toordinal() + 1)


@pytest.mark.asyncio
async def test_complete_recurrence_count_decrements_and_stops(db_session):
    await _inbox(db_session)
    rec = {"freq": "daily", "interval": 1, "base": "due", "end": {"type": "count", "value": 1}}
    t = await svc.create_task(
        db_session, title="x", due_date=date(2026, 6, 2), recurrence_json=rec
    )
    _, nxt = await svc.complete_task(db_session, t.id)
    assert nxt is not None
    # new instance has count decremented to 0
    assert nxt.recurrence_json["end"]["value"] == 0
    # completing it again should NOT generate (count exhausted)
    _, nxt2 = await svc.complete_task(db_session, nxt.id)
    assert nxt2 is None


@pytest.mark.asyncio
async def test_complete_recurrence_end_date_stops(db_session):
    await _inbox(db_session)
    rec = {"freq": "daily", "base": "due", "end": {"type": "date", "value": "2026-06-02"}}
    t = await svc.create_task(
        db_session, title="x", due_date=date(2026, 6, 2), recurrence_json=rec
    )
    _, nxt = await svc.complete_task(db_session, t.id)
    assert nxt is None  # next would be 2026-06-03 > end date


# --- reminders ------------------------------------------------------------- #

@pytest.mark.asyncio
async def test_replace_reminders(db_session):
    await _inbox(db_session)
    t = await svc.create_task(
        db_session, title="x", due_date=date(2026, 7, 28), due_time=time(18)
    )
    await reminder_svc.replace_reminders(
        db_session,
        t,
        [
            ReminderIn(kind="relative", offset_minutes=30),
            ReminderIn(kind="absolute", at_time=time(9, 0)),
        ],
        ZoneInfo("Europe/Prague"),
    )
    rows = (await db_session.execute(
        Reminder.__table__.select().where(Reminder.task_id == t.id)
    )).all()
    assert len(rows) == 2
    # replacing again with a single reminder wipes the old set
    await reminder_svc.replace_reminders(
        db_session,
        t,
        [ReminderIn(kind="relative", offset_minutes=1440)],
        ZoneInfo("Europe/Prague"),
    )
    rows = (await db_session.execute(
        Reminder.__table__.select().where(Reminder.task_id == t.id)
    )).all()
    assert len(rows) == 1
    assert rows[0].offset_minutes == 1440


@pytest.mark.asyncio
async def test_replace_reminders_empty_clears(db_session):
    await _inbox(db_session)
    t = await svc.create_task(
        db_session, title="x", due_date=date(2026, 7, 28), due_time=time(18)
    )
    await reminder_svc.replace_reminders(
        db_session,
        t,
        [ReminderIn(kind="relative", offset_minutes=30)],
        ZoneInfo("Europe/Prague"),
    )
    await reminder_svc.replace_reminders(db_session, t, [], ZoneInfo("Europe/Prague"))
    rows = (await db_session.execute(
        Reminder.__table__.select().where(Reminder.task_id == t.id)
    )).all()
    assert rows == []


@pytest.mark.asyncio
async def test_replace_reminders_preserves_sent_rule_on_noop_save(db_session):
    await _inbox(db_session)
    t = await svc.create_task(
        db_session, title="x", due_date=date(2026, 7, 28), due_time=time(18)
    )
    reminders = await reminder_svc.replace_reminders(
        db_session, t, [ReminderIn(kind="relative", offset_minutes=30)], ZoneInfo("Europe/Prague")
    )
    sent = reminders[0]
    sent.sent_at = datetime(2026, 7, 27, 16, tzinfo=UTC)
    sent.attempts = 2
    sent.next_attempt_at = datetime(2026, 7, 27, 17, tzinfo=UTC)
    await db_session.flush()

    again = await reminder_svc.replace_reminders(
        db_session, t, [ReminderIn(kind="relative", offset_minutes=30)], ZoneInfo("Europe/Prague")
    )

    assert again == [sent]
    assert sent.sent_at == datetime(2026, 7, 27, 16, tzinfo=UTC)
    assert sent.attempts == 2
    assert sent.next_attempt_at == datetime(2026, 7, 27, 17, tzinfo=UTC)


@pytest.mark.asyncio
async def test_replace_reminders_reschedules_matching_unsent_rule(db_session):
    await _inbox(db_session)
    t = await svc.create_task(
        db_session, title="x", due_date=date(2026, 7, 28), due_time=time(18)
    )
    reminder = (await reminder_svc.replace_reminders(
        db_session, t, [ReminderIn(kind="relative", offset_minutes=30)], ZoneInfo("Europe/Prague")
    ))[0]
    before = reminder.fire_at
    reminder.claimed_at = datetime(2026, 7, 27, 16, tzinfo=UTC)
    reminder.next_attempt_at = datetime(2026, 7, 27, 17, tzinfo=UTC)
    reminder.last_error = "old failure"
    t.due_time = time(20)

    again = await reminder_svc.replace_reminders(
        db_session, t, [ReminderIn(kind="relative", offset_minutes=30)], ZoneInfo("Europe/Prague")
    )

    assert again == [reminder]
    assert reminder.fire_at != before
    assert reminder.claimed_at is None
    assert reminder.next_attempt_at is None
    assert reminder.last_error is None


@pytest.mark.asyncio
async def test_replace_reminders_reorders_rules_without_crossing_delivery_state(db_session):
    await _inbox(db_session)
    t = await svc.create_task(
        db_session, title="x", due_date=date(2026, 7, 28), due_time=time(18)
    )
    relative, absolute = await reminder_svc.replace_reminders(
        db_session,
        t,
        [
            ReminderIn(kind="relative", offset_minutes=30),
            ReminderIn(kind="absolute", at_time=time(9)),
        ],
        ZoneInfo("Europe/Prague"),
    )
    relative.sent_at = datetime(2026, 7, 27, 16, tzinfo=UTC)
    relative.attempts = 1
    await db_session.flush()

    reordered = await reminder_svc.replace_reminders(
        db_session,
        t,
        [
            ReminderIn(kind="absolute", at_time=time(9)),
            ReminderIn(kind="relative", offset_minutes=30),
        ],
        ZoneInfo("Europe/Prague"),
    )

    assert reordered == [absolute, relative]
    assert reordered[1].sent_at == datetime(2026, 7, 27, 16, tzinfo=UTC)
    assert reordered[1].attempts == 1


@pytest.mark.asyncio
async def test_reschedule_unsent_reminders_skips_sent_reminders(db_session):
    await _inbox(db_session)
    t = await svc.create_task(
        db_session, title="x", due_date=date(2026, 7, 28), due_time=time(18)
    )
    reminders = await reminder_svc.replace_reminders(
        db_session,
        t,
        [
            ReminderIn(kind="relative", offset_minutes=30),
            ReminderIn(kind="absolute", at_time=time(9)),
        ],
        ZoneInfo("Europe/Prague"),
    )
    sent = reminders[1]
    sent.sent_at = datetime(2026, 7, 27, tzinfo=UTC)
    sent_before = sent.fire_at
    unsent_before = reminders[0].fire_at
    t.due_time = time(20)

    await reminder_svc.reschedule_unsent_reminders(
        db_session, t, ZoneInfo("Europe/Prague")
    )

    assert reminders[0].fire_at != unsent_before
    assert sent.fire_at == sent_before


# --- wont_do --------------------------------------------------------------- #

@pytest.mark.asyncio
async def test_set_status_wont_do_sets_done_at(db_session):
    await _inbox(db_session)
    t = await svc.create_task(db_session, title="x")
    await svc.set_status(db_session, t.id, "wont_do")
    assert t.status == "wont_do"
    assert t.done_at is not None
