import asyncio
import os
from contextlib import asynccontextmanager
from datetime import UTC, date, datetime, time, timedelta
from uuid import uuid4

import pytest
import pytest_asyncio
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from planner.db.base import Base
from planner.db.models import Reminder, Task

pytestmark = pytest.mark.postgres


@pytest_asyncio.fixture
async def postgres_engine():
    url = os.getenv("TEST_POSTGRES_URL")
    if not url:
        pytest.skip("TEST_POSTGRES_URL is not configured")

    schema = f"planner_reminder_{uuid4().hex}"
    admin_engine = create_async_engine(url)
    async with admin_engine.begin() as connection:
        await connection.execute(text(f'CREATE SCHEMA "{schema}"'))
    await admin_engine.dispose()

    engine = create_async_engine(
        url,
        connect_args={"server_settings": {"search_path": f"{schema},public"}},
    )
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)

    try:
        yield engine
    finally:
        await engine.dispose()
        cleanup_engine = create_async_engine(url)
        async with cleanup_engine.begin() as connection:
            await connection.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        await cleanup_engine.dispose()


async def test_two_workers_claim_one_due_reminder_exactly_once(postgres_engine):
    from planner.reminders.delivery import claim_due_reminders

    maker = async_sessionmaker(postgres_engine, expire_on_commit=False, class_=AsyncSession)
    now = datetime(2026, 7, 27, 15, 30, tzinfo=UTC)
    async with maker() as setup:
        owner_task = Task(
            title="Документы",
            due_date=date(2026, 7, 27),
            due_time=time(18),
            status="todo",
        )
        setup.add(owner_task)
        await setup.flush()
        reminder = Reminder(
            task_id=owner_task.id,
            kind="relative",
            offset_minutes=30,
            fire_at=now,
        )
        setup.add(reminder)
        await setup.commit()
        reminder_id = reminder.id

    async def claim():
        async with maker() as session:
            return await claim_due_reminders(session, now)

    claimed = await asyncio.gather(claim(), claim())

    assert sorted(reminder_id for batch in claimed for reminder_id in batch) == [reminder_id]


async def test_stale_owner_cannot_send_after_reclaim(postgres_engine, monkeypatch):
    from planner.reminders import delivery

    maker = async_sessionmaker(postgres_engine, expire_on_commit=False, class_=AsyncSession)
    reclaimed_at = datetime(2026, 7, 27, 15, 30, tzinfo=UTC)
    stale_claim = reclaimed_at - timedelta(minutes=5)
    async with maker() as setup:
        owner_task = Task(
            title="Документы",
            due_date=date(2026, 7, 27),
            due_time=time(18),
            status="todo",
        )
        setup.add(owner_task)
        await setup.flush()
        reminder = Reminder(
            task_id=owner_task.id,
            kind="relative",
            offset_minutes=30,
            fire_at=reclaimed_at - timedelta(hours=1),
            claimed_at=stale_claim,
        )
        setup.add(reminder)
        await setup.commit()
        reminder_id = reminder.id

    async with maker() as reclaim_session:
        assert await delivery.claim_due_reminders(reclaim_session, reclaimed_at) == [reminder_id]

    @asynccontextmanager
    async def live_session():
        async with maker() as session:
            yield session

    monkeypatch.setattr(delivery, "session_scope", live_session)
    sent = []

    async def sender(text, *, reply_markup=None):
        sent.append(text)

    await asyncio.gather(
        delivery.deliver_claimed_reminder(
            reminder_id,
            claim_token=stale_claim,
            now=reclaimed_at,
            sender=sender,
            clock=lambda: reclaimed_at,
        ),
        delivery.deliver_claimed_reminder(
            reminder_id,
            claim_token=reclaimed_at,
            now=reclaimed_at,
            sender=sender,
            clock=lambda: reclaimed_at,
        ),
    )

    assert len(sent) == 1
    async with maker() as verify:
        stored = await verify.get(Reminder, reminder_id)
        assert stored is not None
        assert stored.sent_at == reclaimed_at


async def test_reclaim_skips_row_locked_during_delivery(postgres_engine, monkeypatch):
    from planner.reminders import delivery

    maker = async_sessionmaker(postgres_engine, expire_on_commit=False, class_=AsyncSession)
    claim_token = datetime(2026, 7, 27, 15, 24, tzinfo=UTC)
    reclaim_at = claim_token + timedelta(minutes=5)
    async with maker() as setup:
        owner_task = Task(
            title="Документы",
            due_date=date(2026, 7, 27),
            due_time=time(18),
            status="todo",
        )
        setup.add(owner_task)
        await setup.flush()
        reminder = Reminder(
            task_id=owner_task.id,
            kind="relative",
            offset_minutes=30,
            fire_at=claim_token,
            claimed_at=claim_token,
        )
        setup.add(reminder)
        await setup.commit()
        reminder_id = reminder.id

    @asynccontextmanager
    async def live_session():
        async with maker() as session:
            yield session

    monkeypatch.setattr(delivery, "session_scope", live_session)
    sender_started = asyncio.Event()
    release_sender = asyncio.Event()

    async def waiting_sender(text, *, reply_markup=None):
        sender_started.set()
        await release_sender.wait()

    delivery_task = asyncio.create_task(
        delivery.deliver_claimed_reminder(
            reminder_id,
            claim_token=claim_token,
            now=reclaim_at,
            sender=waiting_sender,
            clock=lambda: reclaim_at,
        )
    )
    await asyncio.wait_for(sender_started.wait(), timeout=2)
    try:
        async with maker() as reclaim_session:
            assert await delivery.claim_due_reminders(reclaim_session, reclaim_at) == []
    finally:
        release_sender.set()
        await delivery_task
