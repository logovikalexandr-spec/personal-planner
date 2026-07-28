from __future__ import annotations

import asyncio
import os
import sys
from datetime import UTC, datetime
from pathlib import Path

import structlog
from sqlalchemy import text

from planner.bot.utils import notify_owner
from planner.db.session import session_scope
from planner.reminders.delivery import (
    claim_due_reminders,
    count_ready_reminders,
    deliver_claimed_reminder,
)

HEARTBEAT_PATH = Path(
    os.getenv("REMINDER_HEARTBEAT_PATH", "/tmp/planner-reminders-heartbeat")
)
log = structlog.get_logger()
HEARTBEAT_MAX_AGE_SECONDS = 60


def touch_heartbeat() -> None:
    HEARTBEAT_PATH.parent.mkdir(parents=True, exist_ok=True)
    temporary = HEARTBEAT_PATH.with_name(f".{HEARTBEAT_PATH.name}.{os.getpid()}.tmp")
    temporary.write_text(datetime.now(UTC).isoformat(), encoding="ascii")
    temporary.replace(HEARTBEAT_PATH)


async def database_is_ready() -> bool:
    try:
        async with session_scope() as session:
            await session.execute(text("SELECT 1"))
    except Exception:
        return False
    return True


async def healthcheck(*, now: datetime | None = None) -> int:
    current_time = now or datetime.now(UTC)
    try:
        heartbeat = datetime.fromisoformat(HEARTBEAT_PATH.read_text(encoding="ascii").strip())
        if heartbeat.tzinfo is None:
            return 1
        if (current_time - heartbeat).total_seconds() > HEARTBEAT_MAX_AGE_SECONDS:
            return 1
    except (OSError, ValueError):
        return 1

    return 0 if await database_is_ready() else 1


async def run_worker() -> None:
    startup_now = datetime.now(UTC)
    async with session_scope() as session:
        overdue_ready_count = await count_ready_reminders(session, startup_now)
    log.info("reminder worker started", overdue_ready_count=overdue_ready_count)

    while True:
        claim_token = datetime.now(UTC)
        async with session_scope() as session:
            reminder_ids = await claim_due_reminders(session, claim_token)
        touch_heartbeat()
        for reminder_id in reminder_ids:
            try:
                await deliver_claimed_reminder(
                    reminder_id,
                    claim_token=claim_token,
                    now=datetime.now(UTC),
                    sender=notify_owner,
                    clock=lambda: datetime.now(UTC),
                )
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("reminder processing crashed", reminder_id=reminder_id)
        await asyncio.sleep(15)


if __name__ == "__main__":
    if "--healthcheck" in sys.argv:
        raise SystemExit(asyncio.run(healthcheck()))
    asyncio.run(run_worker())
