# Planner Web Push Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Добавить в установленную Planner PWA системные iOS Web Push-уведомления: ручные reminders, автоматическое «Сейчас», сводки 13:00/18:00, project mute, dedupe и безопасный переход с Telegram без переноса интерфейса.

**Architecture:** Существующая PWA и task API остаются каноническими. FastAPI хранит push subscriptions, настройки и отдельную идемпотентную очередь `push_delivery`; task/reminder mutations атомарно reconcилируют будущие доставки. Отдельный `planner-webpush` worker отправляет VAPID Web Push и никак не блокирует API/Telegram worker. Сгенерированный Workbox service worker импортирует только push/click handlers, сохраняя текущую cache/update-модель.

**Tech Stack:** Python 3.12, FastAPI, SQLAlchemy 2 async, Alembic, PostgreSQL 16, `pywebpush`, React 18, TypeScript, Vite PWA/Workbox, Vitest, Pytest, Docker Compose.

**Design spec:** `docs/superpowers/specs/2026-08-25-planner-web-push-design.md`

## Global Constraints

- Не переписывать PWA и не менять её URL, manifest identity, auth token или ежедневный UX.
- Все schema changes только additive; rollback функции — feature flag + остановка нового worker.
- `WEB_PUSH_ENABLED=false` по умолчанию до реального iPhone canary.
- Ручной reminder доставляется даже при project mute; global auto toggle выключает только `task_start` и digests.
- Telegram остаётся включён в canary и выключается только после доказанной Planner-доставки.
- Один logical event на subscription имеет один `dedupe_key`; совпавшие manual/start события дают одно уведомление.
- В одной минуте несколько start-событий для одной subscription объединяются в одну отправку.
- Все времена хранятся в UTC, policy считается в `Europe/Prague`, включая DST.
- Ни endpoint, ни structured logs не выводят `endpoint`, `p256dh`, `auth` или VAPID private key.
- Существующие app-shell cache, pull-to-refresh, deep link `?task=ID` и Telegram reminder tables не ломаются.

## Command Convention

Task 0 starts from repository root `personal-planner/`. After the isolated worktree is created, every command block starts from its `planner-v2/` directory unless that block explicitly changes into `frontend/`.

## File Map

### Backend

- Modify: `src/planner/config.py`
- Modify: `src/planner/db/models.py`
- Modify: `src/planner/api/app.py`
- Modify: `src/planner/api/schemas.py`
- Modify: `src/planner/api/routes/tasks.py`
- Modify: `src/planner/api/routes/reminders.py`
- Modify: `src/planner/api/routes/projects.py`
- Modify: `src/planner/reminders/worker.py`
- Create: `src/planner/api/routes/push.py`
- Create: `src/planner/push/__init__.py`
- Create: `src/planner/push/policy.py`
- Create: `src/planner/push/reconcile.py`
- Create: `src/planner/push/client.py`
- Create: `src/planner/push/delivery.py`
- Create: `src/planner/push/worker.py`
- Create: `alembic/versions/d5e6f7a8b9c0_web_push_notifications.py`
- Modify: `pyproject.toml`
- Modify: `uv.lock`
- Modify: `.env.example`
- Modify: `docker-compose.yml`
- Modify: `docker-compose.prod.yml`

### Frontend

- Modify: `frontend/src/types.ts`
- Modify: `frontend/src/api.ts`
- Modify: `frontend/src/lib/pwa.ts`
- Modify: `frontend/vite.config.ts`
- Modify: `frontend/src/components/ProjectTreePanel.tsx`
- Modify: `frontend/src/components/ProjectSheet.tsx`
- Modify: `frontend/src/theme.css`
- Create: `frontend/public/push-sw.js`
- Create: `frontend/src/lib/push.ts`
- Create: `frontend/src/components/NotificationSettingsSheet.tsx`

### Tests and runbook

- Create: `tests/test_push_models.py`
- Create: `tests/test_push_api.py`
- Create: `tests/test_push_policy.py`
- Create: `tests/test_push_reconcile.py`
- Create: `tests/test_push_delivery.py`
- Create: `tests/test_push_mutations.py`
- Create: `tests/test_push_worker_postgres.py`
- Create: `frontend/src/lib/push.test.ts`
- Create: `frontend/src/components/NotificationSettingsSheet.test.tsx`
- Create: `frontend/src/components/ProjectSheet.notifications.test.tsx`
- Create: `frontend/tests-e2e/push-settings.spec.ts`
- Create: `docs/runbooks/planner-web-push.md`

## Contracts to Keep Consistent

```py
PushEventType = Literal["manual_reminder", "task_start", "digest"]
ReminderChannel = Literal["telegram", "both", "planner"]
DeliveryStatus = Literal["pending", "claimed", "sent", "failed", "cancelled"]
```

```ts
export type NotificationPreferences = {
  auto_enabled: boolean;
  digest_13_enabled: boolean;
  digest_18_enabled: boolean;
  reminder_channel: "telegram" | "both" | "planner";
};
```

---

### Task 0: Зафиксировать канонический production baseline

**Files:**
- Inspect: все текущие modified/untracked файлы под `planner-v2/`
- Read: `контекст/сессии/2026-08-25-planner-push-widget-design.md`
- Create only after verification: baseline commit and annotated tag

- [ ] **Step 1: Record the exact dirty tree before touching feature files**

Run from repository root `personal-planner/`:

```bash
git status --short
git diff -- planner-v2
git ls-files --others --exclude-standard planner-v2
```

Expected: current production hotfix work is visible; the two approved specs and this plan are already committed. Do not stage `planner-handoff*`, root memory/reference files or unrelated session logs.

- [ ] **Step 2: Prove the current code baseline is green**

Run:

```bash
cd planner-v2 && uv run pytest
cd frontend && npm test -- --run
npm run lint:tokens
npm run build
```

Expected: backend suite PASS with only documented PostgreSQL deselections; frontend tests, token lint and production build PASS. If not, stop and diagnose baseline before Web Push.

- [ ] **Step 3: Stage only the deployed Planner hotfix baseline**

Use explicit paths from the reviewed diff, then verify:

```bash
git diff --cached --stat
git diff --cached --check
git diff --cached
```

Expected: staged diff matches the working production code described by existing session logs. If provenance is uncertain, stop for owner confirmation; do not guess.

- [ ] **Step 4: Create a recoverable baseline commit and tag**

```bash
git commit -m "chore: capture current Planner production baseline"
git tag -a planner-prod-baseline-2026-08-25 -m "Planner production baseline before Web Push"
git status --short
```

Expected: feature-relevant `planner-v2` source is clean; unrelated owner files remain untouched.

- [ ] **Step 5: Create an isolated implementation worktree**

Use `superpowers:using-git-worktrees` and base it on the baseline commit. Run all following tasks there. Do not implement Web Push in the dirty production worktree.

---

### Task 1: Additive schema, settings and dependency

**Files:**
- Modify: `src/planner/config.py`
- Modify: `src/planner/db/models.py`
- Modify: `src/planner/api/schemas.py`
- Create: `alembic/versions/d5e6f7a8b9c0_web_push_notifications.py`
- Modify: `pyproject.toml`
- Modify: `uv.lock`
- Modify: `.env.example`
- Test: `tests/test_push_models.py`
- Test: `tests/test_config.py`

- [ ] **Step 1: Write failing model/default tests**

```py
from planner.db.models import NotificationPreferences, ProjectNotificationSetting


def test_notification_defaults_are_safe():
    prefs = NotificationPreferences()
    project = ProjectNotificationSetting(project_id=7)
    assert prefs.auto_enabled is True
    assert prefs.digest_13_enabled is True
    assert prefs.digest_18_enabled is True
    assert prefs.reminder_channel == "telegram"
    assert project.auto_enabled is True
```

Add a config test asserting `web_push_enabled is False`, `telegram_reminders_enabled is True`, and VAPID values default to `None`.

- [ ] **Step 2: Run focused tests and verify RED**

```bash
uv run pytest tests/test_push_models.py tests/test_config.py -q
```

Expected: FAIL because the models/settings do not exist.

- [ ] **Step 3: Add exact settings and data models**

Add to `Settings`:

```py
web_push_enabled: bool = False
vapid_public_key: str | None = None
vapid_private_key: str | None = None
vapid_subject: str = "mailto:planner@localhost"
web_push_heartbeat_path: str = "/tmp/planner-webpush-heartbeat"
telegram_reminders_enabled: bool = True
```

Create the four tables from the design. `PushDelivery` must have:

```py
__table_args__ = (
    UniqueConstraint("dedupe_key", name="uq_push_delivery_dedupe_key"),
    Index("ix_push_delivery_due", "status", "scheduled_for", "next_attempt_at"),
)
```

Use `ondelete="CASCADE"` for subscription/task/reminder/project references where deletion should cancel the row; keep digest references nullable. Store only JSON primitives in `payload`.

- [ ] **Step 4: Create and inspect the additive migration**

Set:

```py
revision = "d5e6f7a8b9c0"
down_revision = "c4d5e6f7a8b9"
```

`upgrade()` creates only the four new tables/indexes. `downgrade()` drops only those tables in reverse dependency order. Run:

```bash
uv run alembic upgrade head
uv run alembic downgrade c4d5e6f7a8b9
uv run alembic upgrade head
```

Expected: all three commands succeed on a disposable database.

- [ ] **Step 5: Add the maintained Web Push dependency**

```bash
uv add 'pywebpush>=2.4,<3'
uv lock --check
```

Update `.env.example` with feature flags and empty VAPID keys; never add real keys.

- [ ] **Step 6: Run tests and commit**

```bash
uv run pytest tests/test_push_models.py tests/test_config.py -q
uv run ruff check src/planner/config.py src/planner/db/models.py tests/test_push_models.py
git add src/planner/config.py src/planner/db/models.py src/planner/api/schemas.py alembic/versions/d5e6f7a8b9c0_web_push_notifications.py pyproject.toml uv.lock .env.example tests/test_push_models.py tests/test_config.py
git commit -m "feat: add Web Push persistence"
```

---

### Task 2: Subscription and notification settings API

**Files:**
- Create: `src/planner/api/routes/push.py`
- Modify: `src/planner/api/app.py`
- Modify: `src/planner/api/schemas.py`
- Modify: `src/planner/api/routes/projects.py`
- Test: `tests/test_push_api.py`

**API:**

```text
GET    /api/push/config
POST   /api/push/subscriptions
DELETE /api/push/subscriptions/{id}
POST   /api/push/test
GET    /api/notification-preferences
PATCH  /api/notification-preferences
GET    /api/projects/{id}/notification-settings
PATCH  /api/projects/{id}/notification-settings
```

- [ ] **Step 1: Write failing API tests**

Cover authenticated config, idempotent upsert by endpoint, deletion owned by the single owner, safe defaults, partial preference patch, project 404 and project-setting default `true`.

```py
async def test_subscription_upsert_reuses_endpoint(client, owner_headers):
    body = {
        "endpoint": "https://push.example/sub/one",
        "keys": {"p256dh": "public-key", "auth": "auth-key"},
        "device_label": "iPhone",
    }
    first = await client.post("/api/push/subscriptions", json=body, headers=owner_headers)
    second = await client.post("/api/push/subscriptions", json=body, headers=owner_headers)
    assert first.status_code == 201
    assert second.status_code == 200
    assert first.json()["id"] == second.json()["id"]
```

- [ ] **Step 2: Run tests and verify RED**

```bash
uv run pytest tests/test_push_api.py -q
```

Expected: 404/missing schema failures.

- [ ] **Step 3: Implement schemas and owner-authenticated routes**

Use `require_owner` for every route, including config. Return only the public VAPID key:

```py
class PushConfigOut(BaseModel):
    enabled: bool
    vapid_public_key: str | None


class PushSubscriptionIn(BaseModel):
    endpoint: str = Field(min_length=20, max_length=4096)
    keys: PushKeysIn
    device_label: str = Field(default="iPhone", max_length=100)
```

Validate `endpoint` as `https://`; never echo key material. Create the singleton preferences row on first GET with `id=1`.

- [ ] **Step 4: Queue a test event without calling the provider in the request**

`POST /api/push/test` inserts a `pending` delivery for the selected enabled subscription with payload:

```py
{
    "title": "Planner",
    "body": "Тестовое уведомление работает",
    "url": "/app/",
    "tag": f"test:{subscription.id}:{nonce}",
}
```

Return `202 Accepted`; the HTTP request never performs external Web Push I/O.

- [ ] **Step 5: Register router, run tests and commit**

```bash
uv run pytest tests/test_push_api.py -q
uv run ruff check src/planner/api/routes/push.py src/planner/api/schemas.py tests/test_push_api.py
git add src/planner/api/routes/push.py src/planner/api/app.py src/planner/api/schemas.py src/planner/api/routes/projects.py tests/test_push_api.py
git commit -m "feat: add Planner notification settings API"
```

---

### Task 3: Pure timing, summary and dedupe policy

**Files:**
- Create: `src/planner/push/policy.py`
- Test: `tests/test_push_policy.py`

**Interfaces:**

```py
TaskStartPolicy = Callable[[Task, ZoneInfo], datetime | None]
ManualCollisionPolicy = Callable[[Reminder, datetime | None], Literal["manual", "now"]]
DigestPolicy = Callable[
    [Sequence[Task], datetime, ZoneInfo, set[int]],
    DigestCounts,
]
GroupingPolicy = Callable[[Sequence[PushDelivery]], list[DeliveryGroup]]
```

- [ ] **Step 1: Write failing timezone and collision tests**

```py
def test_manual_at_start_collapses_to_now():
    start = datetime(2026, 8, 25, 13, 0, tzinfo=UTC)
    reminder = SimpleNamespace(fire_at=start)
    assert classify_manual(reminder, start) == "now"


def test_all_day_today_is_remaining_but_not_overdue(prague_now, today_all_day):
    counts = digest_counts([today_all_day], prague_now, ZoneInfo("Europe/Prague"), set())
    assert counts.remaining == 1
    assert counts.overdue == 0
```

Also cover winter/summer offsets, nonexistent Prague wall time, past-day tasks, today timed overdue, muted projects, zero rows, and 2+ simultaneous starts.

- [ ] **Step 2: Run and verify RED**

```bash
uv run pytest tests/test_push_policy.py -q
```

- [ ] **Step 3: Implement deterministic pure policy**

Use the existing strict-localization behavior from `services/reminders.py`; extract a shared public helper only if tests prove no behavior change. Open statuses are exactly `todo` and `in_progress`.

Digest rule:

```py
is_overdue = task.due_date < local_day or (
    task.due_date == local_day
    and task.due_time is not None
    and task.due_time < local_now.timetz().replace(tzinfo=None)
)
```

Do not count tasks without a due date. Exclude muted projects before both totals.

- [ ] **Step 4: Implement grouping semantics**

Group by `(subscription_id, scheduled_for truncated to minute)`. One `now` item keeps its task title/deep link; two or more `now` items produce:

```py
{
    "title": "Planner",
    "body": f"Сейчас начинаются {len(items)} задач",
    "url": "/app/",
    "tag": f"starts:{minute.isoformat()}",
}
```

Manual reminders at other times remain individual. Digest is never grouped with task events.

- [ ] **Step 5: Run tests and commit**

```bash
uv run pytest tests/test_push_policy.py tests/test_reminder_scheduling.py -q
uv run ruff check src/planner/push/policy.py tests/test_push_policy.py
git add src/planner/push/__init__.py src/planner/push/policy.py tests/test_push_policy.py
git commit -m "feat: define Planner notification policy"
```

---

### Task 4: Idempotent reconciliation

**Files:**
- Create: `src/planner/push/reconcile.py`
- Test: `tests/test_push_reconcile.py`

**Interfaces:**

```py
ReconcileTask = Callable[[AsyncSession, Task, ZoneInfo], Awaitable[None]]
ReconcileProject = Callable[[AsyncSession, int, ZoneInfo], Awaitable[None]]
ReconcileAll = Callable[[AsyncSession, ZoneInfo], Awaitable[None]]
EnsureDigests = Callable[[AsyncSession, datetime, ZoneInfo], Awaitable[None]]
CancelTaskDeliveries = Callable[[AsyncSession, int], Awaitable[None]]
```

- [ ] **Step 1: Write failing reconciliation tests**

Cover create, no-op repeat, time edit, completion, deletion cancellation, project mute, manual override, manual/start collision, subscription registration backfill, recurring successor and daily digest dedupe.

```py
async def test_reconcile_is_idempotent(db_session, push_subscription, timed_task):
    await reconcile_task(db_session, timed_task, ZoneInfo("Europe/Prague"))
    await reconcile_task(db_session, timed_task, ZoneInfo("Europe/Prague"))
    rows = (await db_session.scalars(select(PushDelivery))).all()
    assert len(rows) == 1
    assert rows[0].dedupe_key.startswith(f"task-start:{push_subscription.id}:{timed_task.id}:")
```

- [ ] **Step 2: Run and verify RED**

```bash
uv run pytest tests/test_push_reconcile.py -q
```

- [ ] **Step 3: Implement event-set reconciliation**

For each enabled subscription, build desired future logical events in memory. Use stable keys:

```py
task-start:{subscription_id}:{task_id}:{scheduled_for_iso}
manual:{subscription_id}:{reminder_id}:{fire_at_iso}
digest:{subscription_id}:{local_day}:{hour}
```

When a manual reminder equals start time, create only the manual delivery and set payload `render_kind="now"`; do not create the start row. Cancel stale pending/claimed rows, never rewrite sent history.

- [ ] **Step 4: Make digests idempotent and calculate counts at send time**

`ensure_due_digests()` creates a row only at/after enabled local 13:00 or 18:00, with local day/hour in the key. The delivery worker calculates fresh counts immediately before send and marks a zero-count digest `cancelled` without provider I/O.

- [ ] **Step 5: Run tests and commit**

```bash
uv run pytest tests/test_push_reconcile.py tests/test_push_policy.py -q
uv run ruff check src/planner/push/reconcile.py tests/test_push_reconcile.py
git add src/planner/push/reconcile.py tests/test_push_reconcile.py
git commit -m "feat: reconcile Planner push deliveries"
```

---

### Task 5: Wire reconciliation into mutations atomically

**Files:**
- Modify: `src/planner/api/routes/tasks.py`
- Modify: `src/planner/api/routes/reminders.py`
- Modify: `src/planner/api/routes/push.py`
- Test: `tests/test_push_mutations.py`

- [ ] **Step 1: Write failing mutation integration tests**

For create/patch/status/delete/reminder replace, assert task data and push-delivery changes commit together. Include recurring completion and a simulated reconciliation exception that leaves neither task mutation nor queue mutation committed.

- [ ] **Step 2: Run and verify RED**

```bash
uv run pytest tests/test_push_mutations.py -q
```

- [ ] **Step 3: Reconcile before the existing commit boundary**

In create/patch routes, call:

```py
if settings.web_push_enabled:
    await reconcile_task(db, t, ZoneInfo(settings.app_timezone))
    if next_task is not None:
        await reconcile_task(db, next_task, ZoneInfo(settings.app_timezone))
```

Call `cancel_task_deliveries()` before deleting a task. Do not commit inside reconciliation helpers.

- [ ] **Step 4: Backfill on subscription/settings changes**

After subscription upsert or re-enable, call `reconcile_all()`. Project setting changes call `reconcile_project()`. Preference changes cancel or restore only automatic deliveries; manual rows remain when auto is off.

- [ ] **Step 5: Run route and regression tests, then commit**

```bash
uv run pytest tests/test_push_mutations.py tests/test_api_tasks.py tests/test_reminder_scheduling.py -q
uv run ruff check src/planner/api/routes/tasks.py src/planner/api/routes/reminders.py src/planner/api/routes/push.py tests/test_push_mutations.py
git add src/planner/api/routes/tasks.py src/planner/api/routes/reminders.py src/planner/api/routes/push.py tests/test_push_mutations.py
git commit -m "feat: sync push queue with Planner tasks"
```

---

### Task 6: Web Push client, delivery worker, retry and health

**Files:**
- Create: `src/planner/push/client.py`
- Create: `src/planner/push/delivery.py`
- Create: `src/planner/push/worker.py`
- Modify: `src/planner/reminders/worker.py`
- Test: `tests/test_push_delivery.py`
- Test: `tests/test_push_worker_postgres.py`

- [ ] **Step 1: Write failing delivery tests with a fake sender**

Cover lease claim/reclaim, transient retry, 404/410 subscription disable, payload JSON, grouping, digest zero cancellation, late-event expiry and success marking all rows in a group sent.

```py
@pytest.mark.parametrize(("attempt", "seconds"), [(1, 30), (2, 120), (3, 600), (4, 3600)])
def test_push_retry_delay(attempt, seconds):
    assert retry_delay(attempt) == timedelta(seconds=seconds)
```

- [ ] **Step 2: Run and verify RED**

```bash
uv run pytest tests/test_push_delivery.py -q
```

- [ ] **Step 3: Implement the provider adapter**

```py
async def send_web_push(subscription: PushSubscription, payload: dict, settings: Settings) -> None:
    await webpush_async(
        subscription_info={
            "endpoint": subscription.endpoint,
            "keys": {"p256dh": subscription.p256dh_key, "auth": subscription.auth_key},
        },
        data=json.dumps(payload, ensure_ascii=False),
        vapid_private_key=settings.vapid_private_key,
        vapid_claims={"sub": settings.vapid_subject},
    )
```

Fail fast at worker startup when Web Push is enabled but any VAPID setting is absent. Redact provider exception bodies before logging.

- [ ] **Step 4: Implement claim/deliver with bounded lateness**

Claim with `FOR UPDATE SKIP LOCKED`, five-minute lease and batches ordered by minute. Expire `task_start` after 15 minutes and manual reminders after 24 hours; do not send stale starts after a long outage. Treat 404/410 as permanent subscription invalidation; other provider/network errors use bounded backoff.

- [ ] **Step 5: Implement worker loop and Telegram channel gate**

Worker sequence every 15 seconds:

```py
await ensure_due_digests(session, now, timezone)
groups = await claim_due_delivery_groups(session, now)
touch_heartbeat()
for group in groups:
    await deliver_claimed_group(group, claim_token=now, sender=send_web_push)
```

In the Telegram reminder worker, skip claims when `TELEGRAM_REMINDERS_ENABLED=false` or singleton preference is `planner`. Default remains current behavior.

- [ ] **Step 6: Add PostgreSQL concurrency proof**

Two concurrent claimers must receive disjoint IDs; an expired lease must be reclaimable. Mark this test `@pytest.mark.postgres` and use the existing temporary-schema fixture pattern.

- [ ] **Step 7: Run tests and commit**

```bash
uv run pytest tests/test_push_delivery.py tests/test_reminder_worker.py -q
TEST_POSTGRES_URL="$TEST_POSTGRES_URL" uv run pytest tests/test_push_worker_postgres.py -q
uv run ruff check src/planner/push src/planner/reminders/worker.py tests/test_push_delivery.py tests/test_push_worker_postgres.py
git add src/planner/push src/planner/reminders/worker.py tests/test_push_delivery.py tests/test_push_worker_postgres.py
git commit -m "feat: deliver Planner Web Push notifications"
```

---

### Task 7: PWA subscription client and push service-worker handlers

**Files:**
- Create: `frontend/src/lib/push.ts`
- Create: `frontend/src/lib/push.test.ts`
- Create: `frontend/public/push-sw.js`
- Modify: `frontend/src/api.ts`
- Modify: `frontend/src/types.ts`
- Modify: `frontend/src/lib/pwa.ts`
- Modify: `frontend/vite.config.ts`

- [ ] **Step 1: Write failing client capability/permission tests**

Cover unsupported browser, non-standalone iOS, `default`, `granted`, `denied`, base64url VAPID conversion, subscribe, idempotent existing subscription and unsubscribe.

```ts
it("does not request permission before an explicit call", async () => {
  await getPushStatus();
  expect(Notification.requestPermission).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run and verify RED**

```bash
cd frontend && npm test -- --run src/lib/push.test.ts
```

- [ ] **Step 3: Implement explicit subscription flow**

Expose:

```ts
export type PushUiStatus = "unsupported" | "needs-install" | "prompt" | "granted" | "denied";
export async function getPushStatus(): Promise<PushUiStatus>;
export async function enablePush(deviceLabel?: string): Promise<void>;
export async function disablePush(): Promise<void>;
```

`enablePush()` alone calls `Notification.requestPermission()`, then uses the registration captured by `initPwa()` and posts `subscription.toJSON()` to the API.

- [ ] **Step 4: Add push/click handlers without replacing Workbox generation**

In `vite.config.ts`:

```ts
workbox: {
  importScripts: ["push-sw.js"],
  navigateFallbackDenylist: [/^\/api/],
  // keep the existing globPatterns and runtimeCaching unchanged
}
```

In `push-sw.js`, parse JSON defensively, call `showNotification`, set a stable `tag`, and on click focus/open only URLs under `/app/`. Feature-detect app badge APIs; failure must not reject the push event.

- [ ] **Step 5: Build generated SW and inspect imports**

```bash
cd frontend && npm test -- --run src/lib/push.test.ts
npm run build
rg -n "push-sw|importScripts" dist/sw.js dist/push-sw.js
```

Expected: generated `sw.js` imports `push-sw.js`; existing NetworkFirst/app-shell code is still present.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/lib/push.ts frontend/src/lib/push.test.ts frontend/public/push-sw.js frontend/src/api.ts frontend/src/types.ts frontend/src/lib/pwa.ts frontend/vite.config.ts
git commit -m "feat: subscribe Planner PWA to Web Push"
```

---

### Task 8: Global notification settings UI

**Files:**
- Create: `frontend/src/components/NotificationSettingsSheet.tsx`
- Create: `frontend/src/components/NotificationSettingsSheet.test.tsx`
- Modify: `frontend/src/components/ProjectTreePanel.tsx`
- Modify: `frontend/src/theme.css`

- [ ] **Step 1: Write failing UI state tests**

Test prompt/granted/denied/unsupported/needs-install states, explicit enable, test notification, automatic toggle, 13:00/18:00 toggles, network error and disabled feature flag.

- [ ] **Step 2: Run and verify RED**

```bash
cd frontend && npm test -- --run src/components/NotificationSettingsSheet.test.tsx
```

- [ ] **Step 3: Implement the settings sheet**

Add one drawer/screen row after projects labeled `Уведомления`. The sheet must show:

```text
Уведомления Planner
Статус: Включены | Не включены | Запрещены в iPhone | Доступны после «На экран Домой»
[Включить уведомления]
[Отправить тест]
Автоматические «Сейчас»       [switch]
Сводка в 13:00                [switch]
Сводка в 18:00                [switch]
```

For `denied`, do not call the permission prompt again; show a short Settings → Notifications → Planner instruction.

- [ ] **Step 4: Run focused and navigation tests**

```bash
cd frontend && npm test -- --run src/components/NotificationSettingsSheet.test.tsx src/lib/push.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/NotificationSettingsSheet.tsx frontend/src/components/NotificationSettingsSheet.test.tsx frontend/src/components/ProjectTreePanel.tsx frontend/src/theme.css
git commit -m "feat: add Planner notification controls"
```

---

### Task 9: Project mute UI with manual-reminder override

**Files:**
- Modify: `frontend/src/components/ProjectSheet.tsx`
- Modify: `frontend/src/api.ts`
- Modify: `frontend/src/types.ts`
- Test: `frontend/src/components/ProjectSheet.notifications.test.tsx`

- [ ] **Step 1: Write failing edit-mode tests**

Assert edit mode loads current setting, defaults to checked, saves separately from project metadata, error leaves sheet open, and create mode does not need a setting call.

- [ ] **Step 2: Run and verify RED**

```bash
cd frontend && npm test -- --run src/components/ProjectSheet.notifications.test.tsx
```

- [ ] **Step 3: Add the project switch and explanatory copy**

Render only for an existing project:

```tsx
<SwitchRow
  label="Автоматические уведомления"
  checked={autoEnabled}
  onChange={setAutoEnabled}
/>
<div className="muted">Ручные напоминания задачи продолжат приходить.</div>
```

Persist metadata and notification setting in a deliberate sequence; if either fails, show an error and reload server truth before retry.

- [ ] **Step 4: Run tests and commit**

```bash
cd frontend && npm test -- --run src/components/ProjectSheet.notifications.test.tsx
git add frontend/src/components/ProjectSheet.tsx frontend/src/components/ProjectSheet.notifications.test.tsx frontend/src/api.ts frontend/src/types.ts
git commit -m "feat: add project notification mute"
```

---

### Task 10: Compose service, runbook, full verification and canary

**Files:**
- Modify: `docker-compose.yml`
- Modify: `docker-compose.prod.yml`
- Create: `docs/runbooks/planner-web-push.md`
- Create: `frontend/tests-e2e/push-settings.spec.ts`

- [ ] **Step 1: Add the isolated worker service behind the flag**

Mirror the reminder worker health pattern:

```yaml
planner-webpush:
  image: planner-app:latest
  container_name: planner-webpush
  restart: unless-stopped
  command: ["python", "-m", "planner.push.worker"]
  env_file: .env
  environment:
    DATABASE_URL: postgresql+asyncpg://planner:${POSTGRES_PASSWORD:-planner}@planner-postgres:5432/planner
    APP_TIMEZONE: Europe/Prague
    WEB_PUSH_HEARTBEAT_PATH: /tmp/planner-webpush-heartbeat
  depends_on:
    planner-migrate: { condition: service_completed_successfully }
  healthcheck:
    test: ["CMD", "python", "-m", "planner.push.worker", "--healthcheck"]
    interval: 30s
    timeout: 10s
    retries: 3
    start_period: 20s
```

When `WEB_PUSH_ENABLED=false`, worker stays healthy and idle.

- [ ] **Step 2: Add an E2E settings proof**

Mock the push config/settings/subscription APIs and permission boundary. Verify the drawer entry, explicit enable behavior and project mute explanatory copy. Browser automation does not claim real iOS delivery.

- [ ] **Step 3: Write the operational runbook**

Include exact VAPID generation, env placement, deploy with flag off, migration check, worker health, owner canary, channel switch, revoke, rollback and log-redaction checks. Generate VAPID keys locally; never paste private key into the document.

- [ ] **Step 4: Run the complete local gate**

```bash
uv run pytest
uv run ruff check src tests
cd frontend && npm test -- --run
npm run lint:tokens
npm run build
npm run e2e -- push-settings.spec.ts
docker compose -f docker-compose.prod.yml config
git diff --check
```

Expected: all green; PostgreSQL-only tests either pass with configured URL or are explicitly reported as deselected.

- [ ] **Step 5: Deploy dark and verify no regression**

Deploy with `WEB_PUSH_ENABLED=false` and `TELEGRAM_REMINDERS_ENABLED=true`. Verify `/api/health`, PWA cold start, task create/edit/complete, existing Telegram reminder and both worker healthchecks. Do not request notification permission yet.

- [ ] **Step 6: Run the real iPhone canary**

On the installed Home Screen PWA:

1. Open `Уведомления` and explicitly enable permission.
2. Send a test while PWA is backgrounded, then fully closed.
3. Verify a task with `за 2 часа`, a coincident manual/start case and two simultaneous starts.
4. Verify project mute still allows the manual reminder.
5. Verify 13:00 and 18:00 summaries and deep links.
6. Reboot iPhone and repeat one test.

Record timestamps/screenshots in the session log.

- [ ] **Step 7: Switch off Telegram duplicates only after canary passes**

Patch `reminder_channel` from `both` to `planner` or set the default-compatible Telegram flag false. Verify one subsequent reminder arrives only from Planner. Rollback is to set `telegram`/`both`, disable Web Push flag and stop `planner-webpush`—no schema downgrade required.

- [ ] **Step 8: Final commit and verification report**

```bash
git add docker-compose.yml docker-compose.prod.yml docs/runbooks/planner-web-push.md frontend/tests-e2e/push-settings.spec.ts
git commit -m "docs: operationalize Planner Web Push"
git status --short
git log --oneline --decorate -12
```

## Definition of Done

- Closed/backgrounded Home Screen PWA receives a system notification from Planner.
- Manual `за 2 часа` and automatic `Сейчас` follow the approved collision/dedupe rule.
- Project mute suppresses starts/digests but never an explicit manual reminder.
- 13:00/18:00 counts match the approved today/past/all-day semantics.
- Notification click opens the correct task or Today fallback.
- Telegram duplicates are disabled only after a recorded real-device success.
- Stopping `planner-webpush` leaves API, PWA, bot and reminder data intact.
- Backend/frontend/E2E/build/health and real-iPhone gates are recorded green.
