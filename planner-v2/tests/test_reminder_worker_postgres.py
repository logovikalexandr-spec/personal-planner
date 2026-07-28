import asyncio
import os
from datetime import UTC, date, datetime, time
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
