# Telegram Reminder Delivery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Доставлять владельцу Planner Telegram-сообщение в момент, рассчитанный из напоминания задачи, включая повторы, переносы срока и восстановление после простоя.

**Architecture:** Таблица `reminder` хранит правило, рассчитанный UTC-момент и состояние доставки. Отдельный Compose-процесс `planner-reminders` атомарно забирает готовые записи из PostgreSQL, отправляет их через существующий aiogram-клиент и сохраняет результат; frontend и API прекращают использовать legacy `Task.reminder_at`.

**Tech Stack:** Python 3.12, FastAPI, Pydantic 2, SQLAlchemy asyncio 2, Alembic, PostgreSQL 16, aiogram 3, React 18, TypeScript 5, Vite 5, Vitest, Playwright, Docker Compose.

## Global Constraints

- Активный код находится только в `planner-v2/`; архивный `planner-bot/` не изменять и не запускать.
- Приложение остаётся single-user и отправляет сообщения только `OWNER_TELEGRAM_ID`.
- Пользовательская зона: `APP_TIMEZONE=Europe/Prague`; в PostgreSQL хранить aware UTC timestamps.
- Redis/Celery/APScheduler не добавлять: источник расписания и состояния — PostgreSQL.
- Worker работает отдельным процессом и не встраивается в Telegram long polling.
- Обычный интервал опроса — 15 секунд; аренда claim истекает через 5 минут.
- Закрытые статусы `done`, `wont_do`, `archived` не доставляются.
- Просроченное открытое напоминание отправляется сразу и отдельным сообщением.
- Кнопка `Открыть задачу` использует private-chat `WebAppInfo` и URL `PWA_APP_URL?task=<id>`.
- Символы `⏰` и `⚠️` разрешены только в Telegram-сообщениях; запрет emoji в Mini App остаётся.
- Доставка имеет семантику at-least-once: claim исключает конкурентные дубли, но Telegram не даёт idempotency key для устранения аварийного окна между `send_message` и commit `sent_at`.
- Не менять визуальный стиль существующих экранов; переиспользовать текущие `DateSheet`, `RemindersSheet` и `TaskDetail`.
- Каждая задача выполняется через TDD и заканчивается отдельным коммитом.

## File Map

**Создать:**

- `planner-v2/src/planner/services/reminders.py` — валидация правил, расчёт `fire_at`, replace/reschedule/clone.
- `planner-v2/src/planner/reminders/__init__.py` — пакет worker.
- `planner-v2/src/planner/reminders/formatting.py` — Telegram-текст и inline-кнопка.
- `planner-v2/src/planner/reminders/delivery.py` — claim, success/retry и доставка одной записи.
- `planner-v2/src/planner/reminders/worker.py` — polling loop, heartbeat и healthcheck CLI.
- `planner-v2/alembic/versions/f2a3b4c5d6e7_reminder_delivery.py` — delivery columns и безопасный backfill.
- `planner-v2/tests/test_reminder_scheduling.py` — время, DST, валидация и lifecycle.
- `planner-v2/tests/test_reminder_worker.py` — claim/retry/formatting/health.
- `planner-v2/tests/test_reminder_worker_postgres.py` — реальная конкуренция `SKIP LOCKED`.
- `planner-v2/frontend/src/lib/taskDeepLink.ts` — безопасный разбор `?task=`.
- `planner-v2/frontend/src/lib/taskDeepLink.test.ts` — unit-тест deep-link.
- `planner-v2/frontend/src/lib/reminderPayload.test.ts` — canonical quick-create payload.
- `planner-v2/frontend/tests-e2e/reminder-deeplink.spec.ts` — открытие TaskDetail по кнопочному URL.

**Изменить:**

- `planner-v2/src/planner/config.py`
- `planner-v2/src/planner/db/models.py`
- `planner-v2/src/planner/db/session.py`
- `planner-v2/src/planner/api/schemas.py`
- `planner-v2/src/planner/api/routes/tasks.py`
- `planner-v2/src/planner/api/routes/reminders.py`
- `planner-v2/src/planner/services/tasks.py`
- `planner-v2/src/planner/bot/utils.py`
- `planner-v2/tests/conftest.py`
- `planner-v2/tests/test_config.py`
- `planner-v2/tests/test_models.py`
- `planner-v2/tests/test_api_tasks.py`
- `planner-v2/tests/test_wave2_api.py`
- `planner-v2/tests/test_wave2_service.py`
- `planner-v2/tests/test_coach.py`
- `planner-v2/frontend/src/types.ts`
- `planner-v2/frontend/src/api.ts`
- `planner-v2/frontend/src/App.tsx`
- `planner-v2/frontend/src/components/DateSheet.tsx`
- `planner-v2/frontend/src/components/TaskComposer.tsx`
- `planner-v2/frontend/src/components/QuickAddBar.tsx`
- `planner-v2/frontend/src/components/TaskDetail.tsx`
- `planner-v2/frontend/src/components/DayTimeline.tsx`
- `planner-v2/docker-compose.prod.yml`
- `planner-v2/docker-compose.yml`
- `planner-v2/docs/runbooks/prod-live.md`

## Dependency Order

```text
Task 1 -> Task 2 -> Task 3
                 -> Task 4 -> Task 6
                 -> Task 5
Task 3 + Task 5 + Task 6 -> Task 7
```

---

### Task 1: Delivery Schema, Timezone and Pure Scheduling

**Files:**

- Create: `planner-v2/src/planner/services/reminders.py`
- Create: `planner-v2/alembic/versions/f2a3b4c5d6e7_reminder_delivery.py`
- Create: `planner-v2/tests/test_reminder_scheduling.py`
- Modify: `planner-v2/src/planner/config.py`
- Modify: `planner-v2/src/planner/db/models.py`
- Modify: `planner-v2/tests/test_config.py`
- Modify: `planner-v2/tests/test_models.py`

**Interfaces:**

- Produces: `ReminderRuleError`.
- Produces: `calculate_fire_at(*, due_date, due_time, kind, offset_minutes, at_time, timezone) -> datetime`.
- Produces model fields `fire_at`, `sent_at`, `attempts`, `last_error`, `claimed_at`, `next_attempt_at`.
- Produces setting `Settings.app_timezone: str = "Europe/Prague"`.

- [ ] **Step 1: Write failing scheduling tests**

```python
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
```

- [ ] **Step 2: Run the focused test and confirm the missing module failure**

Run:

```bash
cd planner-v2
pytest -q tests/test_reminder_scheduling.py
```

Expected: collection fails because `planner.services.reminders` does not exist.

- [ ] **Step 3: Implement strict local-time conversion and rule calculation**

```python
# src/planner/services/reminders.py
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
```

- [ ] **Step 4: Add timezone configuration tests and setting**

```python
def test_default_app_timezone(monkeypatch):
    monkeypatch.delenv("APP_TIMEZONE", raising=False)
    get_settings.cache_clear()
    assert get_settings().app_timezone == "Europe/Prague"
```

Add to `Settings`:

```python
app_timezone: str = "Europe/Prague"
```

Ensure every test that mutates settings calls `get_settings.cache_clear()` before and after the assertion.

- [ ] **Step 5: Add delivery columns and model index**

```python
class Reminder(Base):
    __tablename__ = "reminder"
    __table_args__ = (
        Index("ix_reminder_delivery_due", "sent_at", "fire_at", "next_attempt_at"),
    )

    # existing rule fields remain unchanged
    fire_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_error: Mapped[str | None] = mapped_column(String, default=None)
    claimed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    next_attempt_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
```

`fire_at` is nullable only during the staged legacy migration. Task 2 prevents new null values; Task 7 audits legacy nulls before the follow-up `NOT NULL` migration.

- [ ] **Step 6: Write the Alembic migration with the verified current head**

Use:

```python
revision = "f2a3b4c5d6e7"
down_revision = "e1f2a3b4c5d6"
```

The upgrade must:

```python
op.add_column("reminder", sa.Column("fire_at", sa.DateTime(timezone=True)))
op.add_column("reminder", sa.Column("sent_at", sa.DateTime(timezone=True)))
op.add_column("reminder", sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"))
op.add_column("reminder", sa.Column("last_error", sa.Text()))
op.add_column("reminder", sa.Column("claimed_at", sa.DateTime(timezone=True)))
op.add_column("reminder", sa.Column("next_attempt_at", sa.DateTime(timezone=True)))
op.create_index(
    "ix_reminder_delivery_due",
    "reminder",
    ["sent_at", "fire_at", "next_attempt_at"],
)
```

Backfill exact legacy timestamps first:

```sql
INSERT INTO reminder (task_id, kind, at_time, fire_at, attempts, created_at)
SELECT
    t.id,
    'absolute',
    (t.reminder_at AT TIME ZONE 'Europe/Prague')::time,
    t.reminder_at,
    0,
    now()
FROM task AS t
WHERE t.reminder_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM reminder AS r WHERE r.task_id = t.id);
```

Then calculate valid existing rows:

```sql
UPDATE reminder AS r
SET fire_at = CASE
    WHEN r.kind = 'relative'
      AND t.due_date IS NOT NULL
      AND t.due_time IS NOT NULL
      AND r.offset_minutes IS NOT NULL
    THEN ((t.due_date + t.due_time) AT TIME ZONE 'Europe/Prague')
         - make_interval(mins => r.offset_minutes)
    WHEN r.kind = 'absolute'
      AND t.due_date IS NOT NULL
      AND r.at_time IS NOT NULL
    THEN ((t.due_date + r.at_time) AT TIME ZONE 'Europe/Prague')
    ELSE r.fire_at
END
FROM task AS t
WHERE r.task_id = t.id AND r.fire_at IS NULL;
```

Downgrade drops the index and all six delivery columns without changing rule fields.

- [ ] **Step 7: Run scheduling, config, model and migration checks**

Run:

```bash
pytest -q tests/test_reminder_scheduling.py tests/test_config.py tests/test_models.py
ruff check src/planner/services/reminders.py src/planner/config.py src/planner/db/models.py tests/test_reminder_scheduling.py
```

Expected: all focused tests pass and Ruff reports no errors.

- [ ] **Step 8: Commit Task 1**

```bash
git add \
  alembic/versions/f2a3b4c5d6e7_reminder_delivery.py \
  src/planner/config.py src/planner/db/models.py src/planner/services/reminders.py \
  tests/test_reminder_scheduling.py tests/test_config.py tests/test_models.py
git commit -m "feat: add reminder delivery schedule"
```

---

### Task 2: Canonical Reminder API and Task Lifecycle

**Files:**

- Modify: `planner-v2/src/planner/api/schemas.py`
- Modify: `planner-v2/src/planner/api/routes/tasks.py`
- Modify: `planner-v2/src/planner/api/routes/reminders.py`
- Modify: `planner-v2/src/planner/db/models.py`
- Modify: `planner-v2/src/planner/services/reminders.py`
- Modify: `planner-v2/src/planner/services/tasks.py`
- Modify: `planner-v2/tests/test_api_tasks.py`
- Modify: `planner-v2/tests/test_wave2_api.py`
- Modify: `planner-v2/tests/test_wave2_service.py`

**Interfaces:**

- Consumes: `calculate_fire_at(*, due_date, due_time, kind, offset_minutes, at_time, timezone) -> datetime`.
- Produces: `replace_reminders(session, task, rules, timezone) -> list[Reminder]`.
- Produces: `reschedule_unsent_reminders(session, task, timezone) -> list[Reminder]`.
- Produces request fields `TaskCreate.reminders` and `TaskPatch.reminders`.
- Produces response field `TaskOut.has_reminders`.

- [ ] **Step 1: Write failing schema validation tests**

```python
import pytest
from pydantic import ValidationError

from planner.api.schemas import ReminderIn


def test_relative_rule_accepts_zero_offset():
    assert ReminderIn(kind="relative", offset_minutes=0).offset_minutes == 0


@pytest.mark.parametrize(
    "payload",
    [
        {"kind": "relative", "at_time": "09:00:00"},
        {"kind": "relative", "offset_minutes": -1},
        {"kind": "absolute", "offset_minutes": 30},
        {"kind": "absolute"},
        {"kind": "other", "offset_minutes": 5},
    ],
)
def test_invalid_rule_shapes_are_rejected(payload):
    with pytest.raises(ValidationError):
        ReminderIn(**payload)
```

- [ ] **Step 2: Add canonical API lifecycle tests**

Add tests that prove:

```python
import pytest

from planner.db.models import Task


@pytest.fixture
async def task_with_reminder(client, auth_headers, db_session):
    response = await client.post(
        "/api/tasks",
        headers=auth_headers,
        json={
            "title": "Встреча",
            "due_date": "2026-07-28",
            "due_time": "18:00:00",
            "reminders": [{"kind": "relative", "offset_minutes": 30}],
        },
    )
    task = await db_session.get(Task, response.json()["id"])
    await db_session.refresh(task, ["reminders"])
    return task


async def test_create_task_persists_reminders_atomically(client, auth_headers):
    response = await client.post(
        "/api/tasks",
        headers=auth_headers,
        json={
            "title": "Встреча",
            "due_date": "2026-07-28",
            "due_time": "18:00:00",
            "reminders": [{"kind": "relative", "offset_minutes": 30}],
        },
    )
    assert response.status_code == 201
    assert response.json()["has_reminders"] is True


async def test_patch_due_time_recalculates_unsent_reminder(client, auth_headers, task_with_reminder):
    before = task_with_reminder.reminders[0].fire_at
    response = await client.patch(
        f"/api/tasks/{task_with_reminder.id}",
        headers=auth_headers,
        json={"due_time": "20:00:00"},
    )
    assert response.status_code == 200
    assert task_with_reminder.reminders[0].fire_at != before


async def test_atomic_patch_can_clear_date_and_reminders(client, auth_headers, task_with_reminder):
    response = await client.patch(
        f"/api/tasks/{task_with_reminder.id}",
        headers=auth_headers,
        json={"due_date": None, "due_time": None, "reminders": []},
    )
    assert response.status_code == 200
    assert response.json()["task"]["reminders"] == []


async def test_clearing_required_due_time_without_removing_rule_is_rejected(
    client, auth_headers, task_with_reminder
):
    response = await client.patch(
        f"/api/tasks/{task_with_reminder.id}",
        headers=auth_headers,
        json={"due_time": None},
    )
    assert response.status_code == 422
```

Also assert that a reminder with non-null `sent_at` is not recalculated.

- [ ] **Step 3: Run the focused tests and confirm failures**

```bash
pytest -q \
  tests/test_wave2_api.py \
  tests/test_wave2_service.py \
  tests/test_api_tasks.py
```

Expected: failures show missing `reminders`, `has_reminders`, validation and rescheduling.

- [ ] **Step 4: Make `ReminderIn` discriminated by validated fields**

Move `ReminderIn` above `TaskCreate` and implement:

```python
from typing import Literal

from pydantic import BaseModel, Field, model_validator


class ReminderIn(BaseModel):
    kind: Literal["relative", "absolute"]
    offset_minutes: int | None = Field(default=None, ge=0)
    at_time: time | None = None

    @model_validator(mode="after")
    def validate_shape(self):
        if self.kind == "relative" and (
            self.offset_minutes is None or self.at_time is not None
        ):
            raise ValueError("relative reminder requires offset_minutes only")
        if self.kind == "absolute" and (
            self.at_time is None or self.offset_minutes is not None
        ):
            raise ValueError("absolute reminder requires at_time only")
        return self
```

Add:

```python
class TaskCreate(BaseModel):
    # existing fields
    reminders: list[ReminderIn] = Field(default_factory=list)


class TaskPatch(BaseModel):
    # existing fields
    reminders: list[ReminderIn] | None = None


class TaskOut(BaseModel):
    # existing fields
    has_reminders: bool = False
```

Remove `reminder_at` from `TaskCreate`, `TaskPatch` and `TaskOut`. Keep the database column until Task 7 phase B.

- [ ] **Step 5: Implement canonical service functions**

```python
async def replace_reminders(
    session: AsyncSession,
    task: Task,
    rules: list[ReminderIn],
    timezone: ZoneInfo,
) -> list[Reminder]:
    await session.execute(delete(Reminder).where(Reminder.task_id == task.id))
    created = []
    for rule in rules:
        reminder = Reminder(
            task_id=task.id,
            kind=rule.kind,
            offset_minutes=rule.offset_minutes,
            at_time=rule.at_time,
            fire_at=calculate_fire_at(
                due_date=task.due_date,
                due_time=task.due_time,
                kind=rule.kind,
                offset_minutes=rule.offset_minutes,
                at_time=rule.at_time,
                timezone=timezone,
            ),
        )
        session.add(reminder)
        created.append(reminder)
    await session.flush()
    return created


async def reschedule_unsent_reminders(
    session: AsyncSession,
    task: Task,
    timezone: ZoneInfo,
) -> list[Reminder]:
    for reminder in task.reminders:
        if reminder.sent_at is None:
            reminder.fire_at = calculate_fire_at(
                due_date=task.due_date,
                due_time=task.due_time,
                kind=reminder.kind,
                offset_minutes=reminder.offset_minutes,
                at_time=reminder.at_time,
                timezone=timezone,
            )
            reminder.claimed_at = None
            reminder.next_attempt_at = None
            reminder.last_error = None
    await session.flush()
    return task.reminders
```

Convert `ReminderRuleError` to HTTP 422 and roll back before returning the error.

- [ ] **Step 6: Make create and patch atomic**

For create:

```python
fields = payload.model_dump(
    exclude_unset=True,
    exclude={"title", "project_id", "tag_ids", "reminders"},
)
t = await svc.create_task(db, title=payload.title, project_id=payload.project_id, **fields)
await reminder_svc.replace_reminders(
    db, t, payload.reminders, ZoneInfo(settings.app_timezone)
)
```

For patch:

```python
fields = payload.model_dump(exclude_unset=True, exclude={"reminders"})
# apply scalar schedule fields without reminder_at
if "reminders" in payload.model_fields_set:
    await reminder_svc.replace_reminders(db, t, payload.reminders or [], timezone)
elif {"due_date", "due_time"} & payload.model_fields_set:
    await reminder_svc.reschedule_unsent_reminders(db, t, timezone)
```

Remove `reminder_at` from `_TASK_FIELDS`. Update `put_reminders` to load `Task`, call the same `replace_reminders`, commit once and return public rule fields only.

- [ ] **Step 7: Expose `has_reminders` without delivery internals**

Add:

```python
@property
def has_reminders(self) -> bool:
    return bool(self.reminders)
```

Keep `ReminderOut` limited to `id`, `task_id`, `kind`, `offset_minutes` and `at_time`; do not expose `fire_at`, attempts or errors to Mini App.

- [ ] **Step 8: Run API and service regression**

```bash
pytest -q tests/test_api_tasks.py tests/test_wave2_api.py tests/test_wave2_service.py
ruff check src/planner/api src/planner/services/reminders.py tests/test_api_tasks.py tests/test_wave2_api.py tests/test_wave2_service.py
```

Expected: canonical create, replace, reschedule, clear and validation tests pass.

- [ ] **Step 9: Commit Task 2**

```bash
git add \
  src/planner/api/schemas.py src/planner/api/routes/tasks.py \
  src/planner/api/routes/reminders.py src/planner/db/models.py \
  src/planner/services/reminders.py src/planner/services/tasks.py \
  tests/test_api_tasks.py tests/test_wave2_api.py tests/test_wave2_service.py
git commit -m "feat: unify task reminder lifecycle"
```

---

### Task 3: Recurring Task Reminder Rules

**Files:**

- Modify: `planner-v2/src/planner/services/reminders.py`
- Modify: `planner-v2/src/planner/services/tasks.py`
- Modify: `planner-v2/tests/test_wave2_service.py`
- Modify: `planner-v2/tests/test_wave2_api.py`

**Interfaces:**

- Consumes: `calculate_fire_at(*, due_date, due_time, kind, offset_minutes, at_time, timezone) -> datetime`.
- Produces: `clone_reminder_rules(session, source, target, timezone) -> list[Reminder]`.

- [ ] **Step 1: Write failing recurrence tests**

```python
from datetime import UTC, date, datetime, time

from planner.db.models import Reminder, Task
from planner.services.tasks import generate_next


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
    current.reminders = [
        Reminder(
            kind="relative",
            offset_minutes=30,
            fire_at=datetime(2026, 7, 27, 15, 30, tzinfo=UTC),
            sent_at=datetime(2026, 7, 27, 15, 30, tzinfo=UTC),
            attempts=2,
        ),
        Reminder(
            kind="relative",
            offset_minutes=1440,
            fire_at=datetime(2026, 7, 26, 16, 0, tzinfo=UTC),
        ),
    ]
    await db_session.flush()

    next_task = await generate_next(db_session, current)

    assert next_task is not None
    assert [(r.kind, r.offset_minutes) for r in next_task.reminders] == [
        ("relative", 30),
        ("relative", 1440),
    ]
    assert all(r.sent_at is None and r.attempts == 0 for r in next_task.reminders)
    assert all(r.fire_at.date() > current.reminders[0].fire_at.date() for r in next_task.reminders)
```

Add a second test proving recurrence exhaustion returns no task and creates no reminder rows.

- [ ] **Step 2: Run the tests and confirm rules are currently absent**

```bash
pytest -q \
  tests/test_wave2_service.py::test_generate_next_copies_rules_with_fresh_delivery_state \
  tests/test_wave2_api.py::test_patch_done_with_recurrence_generates_next
```

Expected: the new task has an empty `reminders` collection.

- [ ] **Step 3: Implement rule cloning**

```python
async def clone_reminder_rules(
    session: AsyncSession,
    source: Task,
    target: Task,
    timezone: ZoneInfo,
) -> list[Reminder]:
    rules = [
        ReminderIn(
            kind=reminder.kind,
            offset_minutes=reminder.offset_minutes,
            at_time=reminder.at_time,
        )
        for reminder in source.reminders
    ]
    return await replace_reminders(session, target, rules, timezone)
```

Call it in `generate_next` after `new_task` has been flushed. Pass the configured `ZoneInfo` into `generate_next` through an optional argument defaulting to `get_settings().app_timezone`, so existing call sites remain valid.

- [ ] **Step 4: Run recurrence and API regression**

```bash
pytest -q tests/test_recurrence.py tests/test_wave2_service.py tests/test_wave2_api.py
ruff check src/planner/services/tasks.py src/planner/services/reminders.py tests/test_wave2_service.py
```

- [ ] **Step 5: Commit Task 3**

```bash
git add src/planner/services/tasks.py src/planner/services/reminders.py \
  tests/test_wave2_service.py tests/test_wave2_api.py
git commit -m "feat: carry reminders into recurring tasks"
```

---

### Task 4: Telegram Formatting, Claim, Retry and Worker Loop

**Files:**

- Create: `planner-v2/src/planner/reminders/__init__.py`
- Create: `planner-v2/src/planner/reminders/formatting.py`
- Create: `planner-v2/src/planner/reminders/delivery.py`
- Create: `planner-v2/src/planner/reminders/worker.py`
- Create: `planner-v2/tests/test_reminder_worker.py`
- Create: `planner-v2/tests/test_reminder_worker_postgres.py`
- Modify: `planner-v2/src/planner/bot/utils.py`
- Modify: `planner-v2/src/planner/db/session.py`
- Modify: `planner-v2/tests/test_coach.py`
- Modify: `planner-v2/pyproject.toml`

**Interfaces:**

- Produces: `ReminderNotification(text: str, markup: InlineKeyboardMarkup)`.
- Produces: `format_notification(reminder, task, now, timezone, app_url)`.
- Produces: `retry_delay(attempts: int) -> timedelta`.
- Produces: `claim_due_reminders(session, now, limit=50) -> list[int]`.
- Produces: `deliver_claimed_reminder(reminder_id, *, now, sender) -> None`.
- Extends: `notify_owner(text, *, reply_markup=None)`.
- Produces: `session_scope() -> AsyncContextManager[AsyncSession]`.

- [ ] **Step 1: Write exact message formatting tests**

```python
from datetime import UTC, date, datetime, time
from zoneinfo import ZoneInfo

from planner.db.models import Reminder, Task


def utc(year, month, day, hour, minute=0, second=0):
    return datetime(year, month, day, hour, minute, second, tzinfo=UTC)


def task(*, title, due_date, due_time):
    return Task(id=42, title=title, due_date=due_date, due_time=due_time, status="todo")


def relative_reminder(*, fire_at, offset_minutes=30):
    return Reminder(
        id=7,
        task_id=42,
        kind="relative",
        offset_minutes=offset_minutes,
        fire_at=fire_at,
    )


def test_formats_relative_notification():
    note = format_notification(
        reminder=relative_reminder(offset_minutes=30, fire_at=utc(2026, 7, 27, 15, 30)),
        task=task(title="Подготовить документы", due_date=date(2026, 7, 27), due_time=time(18)),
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
    assert note.markup.inline_keyboard[0][0].text == "Открыть задачу"
    assert note.markup.inline_keyboard[0][0].web_app.url.endswith("/app/?task=42")


def test_formats_overdue_notification_after_one_minute():
    note = format_notification(
        reminder=relative_reminder(fire_at=utc(2026, 7, 27, 15, 30)),
        task=task(title="Подготовить документы", due_date=date(2026, 7, 27), due_time=time(18)),
        now=utc(2026, 7, 27, 16, 0),
        timezone=ZoneInfo("Europe/Prague"),
        app_url="https://planner.example/app/",
    )
    assert note.text == (
        "⚠️ Просроченное напоминание\n\n"
        "Подготовить документы\n"
        "Срок: сегодня в 18:00\n"
        "Должно было прийти в 17:30"
    )
```

Normal polling delay under one minute uses the ordinary format.

- [ ] **Step 2: Write failing retry and state-transition tests**

```python
from contextlib import asynccontextmanager

import pytest

from planner.db.models import Reminder, Task
from planner.reminders import delivery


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


@pytest.mark.parametrize(
    ("attempts", "seconds"),
    [(1, 30), (2, 120), (3, 600), (4, 3600), (9, 3600)],
)
def test_retry_schedule(attempts, seconds):
    assert retry_delay(attempts) == timedelta(seconds=seconds)


async def test_success_marks_sent_and_clears_claim(db_session, due_reminder, monkeypatch):
    sent = []

    @asynccontextmanager
    async def same_session():
        yield db_session

    monkeypatch.setattr(delivery, "session_scope", same_session)

    async def sender(text, *, reply_markup=None):
        sent.append((text, reply_markup))

    await delivery.deliver_claimed_reminder(
        due_reminder.id,
        now=utc(2026, 7, 27, 15, 30),
        sender=sender,
    )
    await db_session.refresh(due_reminder)
    assert len(sent) == 1
    assert due_reminder.sent_at is not None
    assert due_reminder.claimed_at is None
    assert due_reminder.last_error is None


async def test_failure_schedules_retry_and_batch_continues(db_session, monkeypatch):
    now = utc(2026, 7, 27, 15, 30)
    first_task = Task(title="Первая", due_date=date(2026, 7, 27),
                      due_time=time(18), status="todo")
    second_task = Task(title="Вторая", due_date=date(2026, 7, 27),
                       due_time=time(18), status="todo")
    db_session.add_all([first_task, second_task])
    await db_session.flush()
    first = Reminder(task_id=first_task.id, kind="relative", offset_minutes=30,
                     fire_at=now, claimed_at=now)
    second = Reminder(task_id=second_task.id, kind="relative", offset_minutes=30,
                      fire_at=now, claimed_at=now)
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
    assert first.next_attempt_at == now + timedelta(seconds=30)
    assert first.claimed_at is None
    assert second.sent_at == now
    assert second.claimed_at is None
```

- [ ] **Step 3: Run worker tests and confirm missing package failures**

```bash
pytest -q tests/test_reminder_worker.py tests/test_coach.py
```

- [ ] **Step 4: Extend the Telegram primitive without breaking coach**

```python
from aiogram.types import InlineKeyboardMarkup


async def notify_owner(
    text: str,
    *,
    reply_markup: InlineKeyboardMarkup | None = None,
) -> None:
    settings = get_settings()
    bot = Bot(token=settings.telegram_bot_token)
    try:
        await bot.send_message(
            chat_id=settings.owner_telegram_id,
            text=text,
            reply_markup=reply_markup,
        )
    finally:
        await bot.session.close()
```

Update `FakeBot.send_message` in `tests/test_coach.py` to accept and assert `reply_markup=None` for the coach path.

- [ ] **Step 5: Add a reusable database session context**

```python
from contextlib import asynccontextmanager


@asynccontextmanager
async def session_scope():
    _init()
    assert _sessionmaker is not None
    async with _sessionmaker() as session:
        yield session


async def get_session():
    async with session_scope() as session:
        yield session
```

- [ ] **Step 6: Implement formatter and retry policy**

`formatting.py` must:

- escape or use plain Telegram text so task titles cannot inject markup;
- render due dates as `сегодня`, `завтра` or `DD.MM.YYYY`;
- render relative offset with correct Russian units;
- render absolute rule as `Напоминание на HH:MM`;
- mark overdue only when `now - fire_at >= 1 minute`;
- construct `InlineKeyboardMarkup` with `WebAppInfo(url=f"{app_url}?task={task.id}")`, preserving one `?`.

`retry_delay`:

```python
def retry_delay(attempts: int) -> timedelta:
    seconds = (30, 120, 600)
    return timedelta(seconds=seconds[attempts - 1] if attempts <= 3 else 3600)
```

- [ ] **Step 7: Implement atomic claim**

```python
async def claim_due_reminders(
    session: AsyncSession,
    now: datetime,
    limit: int = 50,
) -> list[int]:
    lease_cutoff = now - timedelta(minutes=5)
    statement = (
        select(Reminder)
        .join(Reminder.task)
        .where(
            Reminder.sent_at.is_(None),
            Reminder.fire_at.is_not(None),
            Reminder.fire_at <= now,
            or_(Reminder.next_attempt_at.is_(None), Reminder.next_attempt_at <= now),
            or_(Reminder.claimed_at.is_(None), Reminder.claimed_at <= lease_cutoff),
            Task.status.in_(("todo", "in_progress")),
        )
        .order_by(Reminder.fire_at, Reminder.id)
        .limit(limit)
        .with_for_update(skip_locked=True)
    )
    reminders = list((await session.scalars(statement)).all())
    for reminder in reminders:
        reminder.claimed_at = now
    await session.commit()
    return [reminder.id for reminder in reminders]
```

SQLite unit tests may verify filters and state, but the two-worker guarantee belongs to the PostgreSQL test.

- [ ] **Step 8: Implement isolated delivery**

For each claimed ID, open a fresh `session_scope`, reload `Reminder` with `Task`, re-check open status and claim, format, send, then:

```python
try:
    await sender(notification.text, reply_markup=notification.markup)
except Exception as exc:
    reminder.attempts += 1
    reminder.last_error = str(exc)[:2000]
    reminder.next_attempt_at = now + retry_delay(reminder.attempts)
    reminder.claimed_at = None
else:
    reminder.sent_at = now
    reminder.last_error = None
    reminder.next_attempt_at = None
    reminder.claimed_at = None
await session.commit()
```

Log only `reminder_id`, `task_id`, attempt and outcome. Never log token, owner ID or full message.

- [ ] **Step 9: Implement worker loop and PostgreSQL concurrency test**

Worker loop:

```python
async def run_worker() -> None:
    while True:
        now = datetime.now(UTC)
        async with session_scope() as session:
            ids = await claim_due_reminders(session, now)
        for reminder_id in ids:
            await deliver_claimed_reminder(
                reminder_id,
                now=datetime.now(UTC),
                sender=notify_owner,
            )
        touch_heartbeat()
        await asyncio.sleep(15)
```

`tests/test_reminder_worker_postgres.py` must skip unless `TEST_POSTGRES_URL` is present and run two `claim_due_reminders` calls concurrently against separate sessions. Given one due row, the combined returned IDs must equal `[reminder_id]` exactly once.

Register the marker in `pyproject.toml`:

```toml
markers = [
  "postgres: requires TEST_POSTGRES_URL backed by PostgreSQL",
]
```

- [ ] **Step 10: Run worker unit and real PostgreSQL gates**

Unit:

```bash
pytest -q tests/test_reminder_worker.py tests/test_coach.py
```

PostgreSQL:

```bash
docker run --rm -d --name planner-reminder-test-pg \
  -e POSTGRES_PASSWORD=planner \
  -e POSTGRES_DB=planner_test \
  -p 55432:5432 postgres:16
TEST_POSTGRES_URL=postgresql+asyncpg://postgres:planner@127.0.0.1:55432/planner_test \
  pytest -q -m postgres tests/test_reminder_worker_postgres.py
docker stop planner-reminder-test-pg
```

Expected: both suites pass; the concurrent test claims one row once.

- [ ] **Step 11: Commit Task 4**

```bash
git add \
  src/planner/reminders src/planner/bot/utils.py src/planner/db/session.py \
  tests/test_reminder_worker.py tests/test_reminder_worker_postgres.py \
  tests/test_coach.py pyproject.toml
git commit -m "feat: deliver due reminders through Telegram"
```

---

### Task 5: Frontend Canonical Payload and Task Deep-Link

**Files:**

- Create: `planner-v2/frontend/src/lib/taskDeepLink.ts`
- Create: `planner-v2/frontend/src/lib/taskDeepLink.test.ts`
- Create: `planner-v2/frontend/src/lib/reminderPayload.test.ts`
- Create: `planner-v2/frontend/tests-e2e/reminder-deeplink.spec.ts`
- Modify: `planner-v2/frontend/src/types.ts`
- Modify: `planner-v2/frontend/src/api.ts`
- Modify: `planner-v2/frontend/src/App.tsx`
- Modify: `planner-v2/frontend/src/components/DateSheet.tsx`
- Modify: `planner-v2/frontend/src/components/TaskComposer.tsx`
- Modify: `planner-v2/frontend/src/components/QuickAddBar.tsx`
- Modify: `planner-v2/frontend/src/components/TaskDetail.tsx`
- Modify: `planner-v2/frontend/src/components/DayTimeline.tsx`

**Interfaces:**

- Consumes API fields `reminders` and `has_reminders`.
- Produces: `taskIdFromSearch(search: string) -> number | null`.
- Produces: `ApiError.status`.
- Changes: `patchTask(id: number, patch: TaskPatchInput) -> Promise<TaskPatchResult>`.

- [ ] **Step 1: Write failing pure frontend tests**

```typescript
import { describe, expect, it } from "vitest";
import { taskIdFromSearch } from "./taskDeepLink";

describe("taskIdFromSearch", () => {
  it("accepts one positive integer", () => {
    expect(taskIdFromSearch("?task=42")).toBe(42);
  });

  it.each(["", "?task=0", "?task=-1", "?task=abc", "?task=4.2"])(
    "rejects invalid query %s",
    (search) => expect(taskIdFromSearch(search)).toBeNull(),
  );
});
```

Add a reminder payload test proving timed quick input emits:

```typescript
expect(toReminderInputs({ allDay: false, offsetMinutes: 30 })).toEqual([
  { kind: "relative", offset_minutes: 30 },
]);
```

and all-day quick input emits:

```typescript
expect(toReminderInputs({ allDay: true, atTime: "09:00" })).toEqual([
  { kind: "absolute", at_time: "09:00:00" },
]);
```

- [ ] **Step 2: Run Vitest and confirm missing helpers**

```bash
cd frontend
npm run test -- src/lib/taskDeepLink.test.ts src/lib/reminderPayload.test.ts
```

- [ ] **Step 3: Change public TypeScript contracts**

```typescript
export interface Task {
  // existing fields
  has_reminders: boolean;
}

export interface TaskInput {
  // existing fields without reminder_at
  reminders?: ReminderInput[];
}

export type TaskPatchResult = {
  task: TaskDetail;
  next_task?: TaskDetail | null;
};

export const patchTask = (id: number, patch: TaskPatchInput) =>
  req<TaskPatchResult>(`/api/tasks/${id}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
```

Add:

```typescript
export class ApiError extends Error {
  constructor(public readonly status: number, path: string) {
    super(`${path} -> ${status}`);
  }
}
```

Both `req` and `reqVoid` throw `new ApiError(r.status, path)`.

- [ ] **Step 4: Replace quick-create legacy timestamp with rule inputs**

Change `DateValue.reminder_at` to `DateValue.reminders: ReminderInput[]`. Keep the existing select UI, but its `apply()` emits a relative rule for timed tasks and an absolute `09:00` rule for all-day tasks.

`App.quickAdd` sends:

```typescript
await createTask(title, {
  due_date: d?.due_date ?? p.due_date ?? null,
  due_time: d?.due_time ?? p.due_time ?? null,
  end_date: d?.end_date ?? null,
  end_time: d?.end_time ?? null,
  reminders: d?.reminders ?? [],
  recurrence: d?.recurrence ?? null,
  priority: manual?.priority ?? p.priority ?? "none",
  project_id,
  tag_ids,
});
```

Update empty initial values, active-chip checks and summary helpers in `TaskComposer` and `QuickAddBar` to use `reminders.length`.

- [ ] **Step 5: Make TaskDetail schedule update atomic**

Replace the current PATCH-then-PUT sequence with:

```typescript
const result = await patchTask(task.id, {
  due_date: v.due_date,
  due_time: v.due_time,
  end_time: v.end_time,
  recurrence_json: v.recurrence_json,
  reminders: v.reminders,
});
setTask(result.task);
```

Keep `putReminders` exported only while compatibility tests need it; new UI call sites must not use it.

- [ ] **Step 6: Switch list indicator to canonical field**

In `DayTimeline.tsx`:

```tsx
{t.has_reminders ? <IcoBellMicro /> : null}
```

Remove `reminder_at` from frontend types, previews and mock fixtures touched by the build.

- [ ] **Step 7: Implement query deep-link and missing-task fallback**

```typescript
export function taskIdFromSearch(search: string): number | null {
  const raw = new URLSearchParams(search).get("task");
  if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}
```

Initialize:

```typescript
const [openTaskId, setOpenTaskId] = useState<number | null>(
  () => taskIdFromSearch(window.location.search),
);
const [notice, setNotice] = useState<string | null>(null);
```

Extend `TaskDetail` with `onUnavailable?: () => void`. Catch `ApiError` with status 404, call `onUnavailable`, close the overlay and show `Задача больше недоступна` in the app’s existing notice/toast pattern. Other errors retain the retry state.

- [ ] **Step 8: Add Playwright deep-link coverage**

Mock `GET /api/tasks/42` and navigate to:

```typescript
await page.goto("/app/?task=42");
await expect(page.getByText("Подготовить документы")).toBeVisible();
```

For a mocked 404, assert the TaskDetail overlay closes and `Задача больше недоступна` appears without hiding the main app.

- [ ] **Step 9: Run frontend gates**

```bash
cd frontend
npm run test
npm run lint:tokens
npm run build
npm run e2e -- reminder-deeplink.spec.ts
```

Expected: unit tests, tokens, TypeScript build and deep-link E2E pass.

- [ ] **Step 10: Commit Task 5**

```bash
git add frontend/src frontend/tests-e2e/reminder-deeplink.spec.ts
git commit -m "feat: connect reminder UI to Telegram delivery"
```

---

### Task 6: Compose Service and Meaningful Worker Health

**Files:**

- Modify: `planner-v2/src/planner/reminders/worker.py`
- Modify: `planner-v2/tests/test_reminder_worker.py`
- Modify: `planner-v2/docker-compose.prod.yml`
- Modify: `planner-v2/docker-compose.yml`

**Interfaces:**

- Produces CLI: `python -m planner.reminders.worker`.
- Produces health CLI: `python -m planner.reminders.worker --healthcheck`.
- Produces heartbeat path setting `REMINDER_HEARTBEAT_PATH`.

- [ ] **Step 1: Write failing heartbeat health tests**

```python
from datetime import UTC, datetime

from planner.reminders import worker


def utc(year, month, day, hour, minute=0, second=0):
    return datetime(year, month, day, hour, minute, second, tzinfo=UTC)


async def async_true():
    return True


async def test_healthcheck_rejects_stale_heartbeat(tmp_path, monkeypatch):
    path = tmp_path / "heartbeat"
    path.write_text("2026-07-27T10:00:00+00:00")
    monkeypatch.setattr(worker, "HEARTBEAT_PATH", path)
    assert await worker.healthcheck(now=utc(2026, 7, 27, 10, 2)) == 1


async def test_healthcheck_requires_fresh_heartbeat_and_database(tmp_path, monkeypatch):
    path = tmp_path / "heartbeat"
    path.write_text("2026-07-27T10:00:00+00:00")
    monkeypatch.setattr(worker, "HEARTBEAT_PATH", path)
    monkeypatch.setattr(worker, "database_is_ready", async_true)
    assert await worker.healthcheck(now=utc(2026, 7, 27, 10, 0, 30)) == 0
```

- [ ] **Step 2: Implement heartbeat and CLI**

After every successful database poll, atomically write current UTC ISO time to the heartbeat file. `--healthcheck` must:

1. return nonzero if the file is missing;
2. return nonzero if its timestamp is older than 60 seconds;
3. execute `SELECT 1` through `session_scope`;
4. return zero only when both checks pass.

Use:

```python
if __name__ == "__main__":
    if "--healthcheck" in sys.argv:
        raise SystemExit(asyncio.run(healthcheck()))
    asyncio.run(run_worker())
```

- [ ] **Step 3: Add the production service**

```yaml
planner-reminders:
  image: planner-app:latest
  container_name: planner-reminders
  restart: unless-stopped
  command: ["python", "-m", "planner.reminders.worker"]
  env_file: .env
  environment:
    DATABASE_URL: postgresql+asyncpg://planner:${POSTGRES_PASSWORD:-planner}@planner-postgres:5432/planner
    APP_TIMEZONE: Europe/Prague
    REMINDER_HEARTBEAT_PATH: /tmp/planner-reminders-heartbeat
  depends_on:
    planner-migrate: { condition: service_completed_successfully }
  healthcheck:
    test: ["CMD", "python", "-m", "planner.reminders.worker", "--healthcheck"]
    interval: 30s
    timeout: 10s
    retries: 3
    start_period: 20s
  networks: [planner_net]
```

Mirror the service in development Compose using its existing database host and env conventions.

- [ ] **Step 4: Run unit, Compose and image smoke gates**

```bash
pytest -q tests/test_reminder_worker.py
docker compose -f docker-compose.prod.yml config
docker compose -f docker-compose.yml config
docker build -t planner-app:reminder-test .
```

Expected: tests pass, both Compose files validate, and the module is present in the built image:

```bash
docker run --rm --entrypoint python planner-app:reminder-test \
  -c "import planner.reminders.worker"
```

- [ ] **Step 5: Commit Task 6**

```bash
git add src/planner/reminders/worker.py tests/test_reminder_worker.py \
  docker-compose.prod.yml docker-compose.yml
git commit -m "ops: run reminder delivery as a service"
```

---

### Task 7: Full Regression, Staged Legacy Removal and Production Proof

**Files:**

- Modify: `planner-v2/docs/runbooks/prod-live.md`
- Create after production audit: `planner-v2/alembic/versions/a3b4c5d6e7f8_drop_task_reminder_at.py`
- Modify after production audit: `planner-v2/src/planner/db/models.py`
- Modify after production audit: `planner-v2/tests/test_models.py`
- Update during session close: `personal-planner/memory/project-state.md`
- Create during session close: `personal-planner/контекст/сессии/2026-07-27-telegram-reminders.md`

**Interfaces:**

- Consumes all prior tasks.
- Produces production proof: one ordinary push, one rescheduled push and one overdue recovery push.

- [ ] **Step 1: Run complete local regression**

```bash
cd planner-v2
pytest -q
ruff check src tests
cd frontend
npm run test
npm run lint:tokens
npm run build
npm run e2e
cd ..
docker compose -f docker-compose.prod.yml config
```

Expected: all commands exit zero. Fix only regressions caused by this feature; preserve unrelated user changes.

- [ ] **Step 2: Add exact production runbook commands**

Document backup:

```bash
ssh root@188.245.42.4
docker exec planner-postgres pg_dump -U planner -d planner -Fc \
  > /root/backups/planner-before-reminders-$(date +%Y%m%d-%H%M%S).dump
```

Document deploy:

```bash
cd /root/planner-v2-src/planner-v2
git pull --ff-only
docker compose -f docker-compose.prod.yml build
docker compose -f docker-compose.prod.yml up -d
docker compose -f docker-compose.prod.yml ps
```

Document worker verification:

```bash
docker inspect --format '{{json .State.Health}}' planner-reminders
docker logs --since 10m planner-reminders
docker logs --since 10m planner-bot | grep -F TelegramConflictError
curl -fsS https://planner.188.245.42.4.nip.io/api/health
curl -fsSI https://planner.188.245.42.4.nip.io/app/
```

The conflict grep must return no lines. Confirm archival `pp-bot` remains:

```bash
docker inspect --format '{{.HostConfig.RestartPolicy.Name}} {{.State.Status}}' pp-bot
```

Expected: `no exited`.

- [ ] **Step 3: Audit the staged legacy migration before deployment**

Run after migration:

```sql
SELECT count(*) AS unschedulable_rules
FROM reminder
WHERE fire_at IS NULL;

SELECT count(*) AS remaining_legacy_values
FROM task
WHERE reminder_at IS NOT NULL;
```

For any `fire_at IS NULL`, inspect `task_id`, rule fields and due fields, repair the rule through the canonical API, then repeat until `unschedulable_rules = 0`. Do not delete a user rule silently.

- [ ] **Step 4: Perform three production behavior proofs**

1. Create a timed task due in 3 minutes with a reminder 2 minutes before.
2. Confirm exactly one ordinary Telegram message arrives and `Открыть задачу` opens that TaskDetail.
3. Create another task, move its due time before delivery, and confirm it arrives only at the recalculated time.
4. Create a third task due in 2 minutes, stop `planner-reminders` before `fire_at`, wait past it, start worker and confirm exactly one `⚠️ Просроченное напоминание`.

Capture worker logs and database rows:

```sql
SELECT id, task_id, fire_at, sent_at, attempts, last_error
FROM reminder
ORDER BY id DESC
LIMIT 10;
```

- [ ] **Step 5: Remove the legacy column in phase B**

Only after the production proof and zero legacy writers, create:

```python
revision = "a3b4c5d6e7f8"
down_revision = "f2a3b4c5d6e7"


def upgrade():
    op.alter_column("reminder", "fire_at", nullable=False)
    op.drop_column("task", "reminder_at")


def downgrade():
    op.add_column(
        "task",
        sa.Column("reminder_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.alter_column("reminder", "fire_at", nullable=True)
```

Remove `Task.reminder_at` from the SQLAlchemy model and add a model test asserting `fire_at` is non-nullable.

- [ ] **Step 6: Re-run focused migration and model gates**

```bash
pytest -q tests/test_models.py tests/test_reminder_scheduling.py tests/test_api_tasks.py
ruff check src tests
```

- [ ] **Step 7: Commit runbook and phase-B cleanup**

```bash
git add docs/runbooks/prod-live.md \
  alembic/versions/a3b4c5d6e7f8_drop_task_reminder_at.py \
  src/planner/db/models.py tests/test_models.py
git commit -m "chore: retire legacy reminder timestamps"
```

- [ ] **Step 8: Save the session and update project progress**

Record:

- deployed commit IDs;
- migration results;
- Docker health;
- three behavior proofs;
- any rare delivery duplicate observed;
- global five-wave roadmap progress.

Update only the Planner project memory and session log, then commit those documentation changes separately if they live in the same repository.

## Completion Gate

The feature is complete only when:

- backend, frontend and E2E suites pass;
- PostgreSQL concurrent claim test passes;
- worker is healthy in production;
- API and Mini App return HTTP 200;
- ordinary, rescheduled and overdue pushes are observed in Telegram;
- the button opens the correct task;
- `pp-bot` remains stopped with restart policy `no`;
- active `planner-bot` has no `TelegramConflictError`;
- the session log and project progress are saved.
