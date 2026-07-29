# Сессия 2026-07-27–29: Telegram-напоминания Planner

## Результат

Связана настройка напоминания в Mini App с Telegram push от Planner. Фича реализована, проверена и задеплоена в production.

## Что сделано

- Канонические reminder-правила в API и всех frontend-потоках создания/редактирования.
- Расчёт `fire_at` в UTC с timezone `Europe/Prague`.
- Отдельный PostgreSQL polling-worker `planner-reminders`.
- `FOR UPDATE SKIP LOCKED`, claim ownership, retry/backoff и защита от poison-row.
- Сохранение delivery-state при no-op PATCH: уже отправленное напоминание не ставится в очередь повторно.
- Обычный и overdue-формат Telegram, кнопка `Открыть задачу`.
- Deep-link `?task=<id>` с одноразовым consume и 404 fallback.
- Перенос reminder-правил в следующую recurring-задачу с чистым delivery-state.
- Heartbeat и Docker healthcheck; worker стартует после успешной миграции.
- All-day нормализация на `09:00` и возможность удалить all-day reminder.
- Phase B: удалён legacy `task.reminder_at`, `reminder.fire_at` стал `NOT NULL`.
- Production runbook переведён на clean release directories с schema-safe rollback.

## Проверки

- Backend: `262 passed, 3 skipped`.
- Frontend: `97 passed`.
- Design tokens и production build: PASS.
- Reminder deep-link E2E: `4 passed`, Chromium + WebKit.
- PostgreSQL concurrency/reclaim и migration upgrade/downgrade/re-upgrade: PASS.
- Финальное независимое review: Approved.

## Production

- Финальный commit/release: `d246a07`.
- Alembic: `a3b4c5d6e7f8`.
- Backup: `/root/backups/planner-before-reminders-20260728-110254.dump`.
- `planner-reminders`: `running healthy`.
- API health: OK; Mini App: HTTP 200.
- `planner-bot`: без `TelegramConflictError`.
- `pp-bot`: `restart=no`, `exited`.
- Обычная доставка, перенос времени и recovery после простоя проверены на production.
- Тестовые задачи `245–248` удалены штатным API; связанных reminder-строк нет.

## Прогресс roadmap

Официальный core-roadmap TickTick: выполнено **40% из 100%** — полностью закрыты волны 1 и 2 из пяти core-волн 1–5. Более поздние календарные/Today/Tracking-функции частично реализованы, но целые следующие волны формально не закрыты.

## Дальше

Обязательных задач по этой фиче не осталось.
