from __future__ import annotations

import asyncio
import os
from datetime import UTC, datetime
from pathlib import Path

from planner.bot.utils import notify_owner
from planner.db.session import session_scope
from planner.reminders.delivery import claim_due_reminders, deliver_claimed_reminder

HEARTBEAT_PATH = Path(
    os.getenv("REMINDER_HEARTBEAT_PATH", "/tmp/planner-reminders-heartbeat")
)


def touch_heartbeat() -> None:
    HEARTBEAT_PATH.parent.mkdir(parents=True, exist_ok=True)
    temporary = HEARTBEAT_PATH.with_name(f".{HEARTBEAT_PATH.name}.{os.getpid()}.tmp")
    temporary.write_text(datetime.now(UTC).isoformat(), encoding="ascii")
    temporary.replace(HEARTBEAT_PATH)


async def run_worker() -> None:
    while True:
        now = datetime.now(UTC)
        async with session_scope() as session:
            reminder_ids = await claim_due_reminders(session, now)
        for reminder_id in reminder_ids:
            await deliver_claimed_reminder(
                reminder_id,
                now=datetime.now(UTC),
                sender=notify_owner,
            )
        touch_heartbeat()
        await asyncio.sleep(15)
