from __future__ import annotations

import asyncio
import os
from datetime import UTC, datetime
from pathlib import Path

import structlog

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


def touch_heartbeat() -> None:
    HEARTBEAT_PATH.parent.mkdir(parents=True, exist_ok=True)
    temporary = HEARTBEAT_PATH.with_name(f".{HEARTBEAT_PATH.name}.{os.getpid()}.tmp")
    temporary.write_text(datetime.now(UTC).isoformat(), encoding="ascii")
    temporary.replace(HEARTBEAT_PATH)


async def run_worker() -> None:
    startup_now = datetime.now(UTC)
    async with session_scope() as session:
        overdue_ready_count = await count_ready_reminders(session, startup_now)
    log.info("reminder worker started", overdue_ready_count=overdue_ready_count)

    while True:
        claim_token = datetime.now(UTC)
        async with session_scope() as session:
            reminder_ids = await claim_due_reminders(session, claim_token)
        for reminder_id in reminder_ids:
            try:
                await deliver_claimed_reminder(
                    reminder_id,
                    claim_token=claim_token,
                    now=datetime.now(UTC),
                    sender=notify_owner,
                )
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("reminder processing crashed", reminder_id=reminder_id)
        touch_heartbeat()
        await asyncio.sleep(15)
