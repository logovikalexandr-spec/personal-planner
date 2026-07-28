# Planner v2 — Prod (live)

Деплой MVP (Phase 0-2) на Hetzner VPS 188.245.42.4. Без emoji.

## Что развёрнуто
- Стек planner-v2 (prod compose) в `/root/planner-v2-src/planner-v2` (git worktree ветки planner-v2-phase0).
- Контейнеры: planner-postgres, planner-redis, planner-api, planner-bot,
  planner-reminders. planner-migrate отрабатывает один раз (alembic upgrade
  head -> таблицы + сид Inbox).
- planner-caddy НЕ запускается (gated профилем standalone-caddy). HTTPS отдаёт общий ledger-caddy.
- Бот: переиспользован токен v1 (тот же бот). v1 pp-bot ОСТАНОВЛЕН (token конфликтовал бы при polling).
- `.env` на VPS: `/root/planner-v2-src/planner-v2/.env` (TELEGRAM_BOT_TOKEN, OWNER_TELEGRAM_ID из v1 ADMIN_CHAT_ID, POSTGRES_PASSWORD, ANTHROPIC_API_KEY).

## HTTPS
- Хост: `https://planner.188.245.42.4.nip.io` (nip.io, т.к. sslip.io упёрся в Let's Encrypt rate limit 429).
- Mini App: `https://planner.188.245.42.4.nip.io/app/`
- API: `https://planner.188.245.42.4.nip.io/api/...`
- Кнопка Mini App у бота установлена через setChatMenuButton на `/app/`.

## Как ledger-caddy маршрутизирует planner (ВАЖНЫЙ НЮАНС)
- В `/root/ledger/Caddyfile` добавлен site-блок `planner.188.245.42.4.nip.io -> reverse_proxy planner-api:8000`. Бэкап: `/root/ledger/Caddyfile.bak-prephase`.
- `ledger-caddy` подключён к сети planner вручную: `docker network connect planner-v2_planner_net ledger-caddy`.
- ХРУПКОСТЬ: если ledger-caddy будет пересоздан (redeploy ledger через compose), это подключение к сети planner ПОТЕРЯЕТСЯ и planner перестанет отдаваться. Тогда повторить:
  `docker network connect planner-v2_planner_net ledger-caddy`
  (Caddyfile-блок переживает рестарт, т.к. это host-файл; теряется только network attach.)
- Долговременный фикс (на будущее): прикрепить planner-api к внешней сети ledger_ledger_net в planner prod compose, тогда ручной connect не нужен.

## Операции
- Логи: `docker logs planner-bot`, `docker logs planner-api`,
  `docker logs planner-reminders`.
- Рестарт активного релиза: `docker compose -p planner-v2 -f /root/planner-reminders-release-<SHA>/planner-v2/docker-compose.prod.yml restart`.
- Не выполнять `git pull` в `/root/planner-v2-src`: это сохранённый грязный checkout и
  rollback-источник. Каждый релиз разворачивается в отдельную чистую директорию по
  процедуре ниже.
- Откат бота к v1: `docker start pp-bot` ПОСЛЕ остановки planner-bot (иначе конфликт токена): `docker stop planner-bot && docker start pp-bot`.

## Деплой Telegram-напоминаний

Перед любыми миграциями сделать timestamped backup:

```bash
ssh root@188.245.42.4
mkdir -p /root/backups
docker exec planner-postgres pg_dump -U planner -d planner -Fc \
  > /root/backups/planner-before-reminders-$(date +%Y%m%d-%H%M%S).dump
ls -lh /root/backups/planner-before-reminders-*.dump
```

Затем собрать чистый release archive на доверенной машине и передать его по
одобренному private-source каналу. В примере используется SSH; archive не включает
неотслеживаемые файлы и секреты.

```bash
RELEASE_SHA=<verified-commit-sha>
git archive --format=tar "$RELEASE_SHA" planner-v2 | \
  ssh root@188.245.42.4 "set -eu; release=/root/planner-reminders-release-$RELEASE_SHA; \
    rm -rf \"\$release\"; mkdir -p \"\$release\"; tar -xf - -C \"\$release\""

ssh root@188.245.42.4 "set -eu; release=/root/planner-reminders-release-$RELEASE_SHA/planner-v2; \
  umask 077; cp /root/planner-v2-src/planner-v2/.env \"\$release/.env\"; chmod 600 \"\$release/.env\"; \
  docker compose -p planner-v2 -f \"\$release/docker-compose.prod.yml\" config >/dev/null; \
  docker compose -p planner-v2 -f \"\$release/docker-compose.prod.yml\" build; \
  docker compose -p planner-v2 -f \"\$release/docker-compose.prod.yml\" up -d; \
  docker compose -p planner-v2 -f \"\$release/docker-compose.prod.yml\" ps"
```

Команда копирует существующий `.env` с правами `0600` и ни разу не выводит его
содержимое. Нельзя передавать `.env` в `git archive`, чат или stdout.

Проверка worker, API, Mini App и отсутствия конфликта Telegram polling:

```bash
docker inspect --format '{{json .State.Health}}' planner-reminders
docker logs --since 10m planner-reminders
docker logs --since 10m planner-bot | grep -F TelegramConflictError
curl -fsS https://planner.188.245.42.4.nip.io/api/health
curl -fsSI https://planner.188.245.42.4.nip.io/app/
docker inspect --format \
  '{{.HostConfig.RestartPolicy.Name}} {{.State.Status}}' pp-bot
```

`grep` должен вернуть пустой результат, а архивный `pp-bot` — `no exited`.

Проверить, что все правила доставляемы. Для phase B колонка уже удалена, поэтому
не обращаться к `task.reminder_at`; вместо этого проверить схему и миграционную
голову текущего release:

```bash
docker exec planner-postgres psql -U planner -d planner -c \
  'SELECT count(*) AS unschedulable_rules FROM reminder WHERE fire_at IS NULL;'
docker exec planner-postgres psql -U planner -d planner -c \
  "SELECT EXISTS (
     SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'task' AND column_name = 'reminder_at'
   ) AS legacy_reminder_at_column_present;"
docker compose -p planner-v2 \
  -f /root/planner-reminders-release-$RELEASE_SHA/planner-v2/docker-compose.prod.yml \
  run --rm planner-migrate alembic current
```

`legacy_reminder_at_column_present` должен быть `f`, а `alembic current` —
текущей головой образа. Если `unschedulable_rules` не равен нулю, сначала вывести
`task_id`, поля правила и срок задачи, затем пересохранить правило через canonical
API. Пользовательские правила нельзя молча удалять.

Проверка фактических доставок:

```bash
docker exec planner-postgres psql -U planner -d planner -c \
  'SELECT id, task_id, fire_at, sent_at, attempts, last_error
   FROM reminder ORDER BY id DESC LIMIT 10;'
docker logs --since 20m planner-reminders
```

Проверить три сценария: обычное напоминание, перенос срока до отправки и
просроченная доставка после остановки/запуска `planner-reminders`. В каждом
сценарии сообщение должно прийти один раз, а кнопка `Открыть задачу` должна
открыть нужную карточку.

## Rollback release

Если health/API/Mini App проверка не проходит после phase B, нельзя сразу
запускать phase-A release поверх схемы `a3b4c5d6e7f8`: его код ожидает legacy
колонку. Никогда не использовать грязный `/root/planner-v2-src` как rollback.
Сначала миграционный образ **текущего чистого release** возвращает схему к
`f2a3b4c5d6e7`, затем проверяется revision, и только после этого запускается
предыдущий чистый archive release. Если downgrade не проходит или данные нельзя
терять, вместо него восстановить backup, созданный перед релизом.

```bash
CURRENT=/root/planner-reminders-release-$RELEASE_SHA/planner-v2
PREVIOUS=/root/planner-reminders-release-54f1888/planner-v2

docker compose -p planner-v2 -f "$CURRENT/docker-compose.prod.yml" \
  run --rm planner-migrate alembic downgrade f2a3b4c5d6e7
docker compose -p planner-v2 -f "$CURRENT/docker-compose.prod.yml" \
  run --rm planner-migrate alembic current

docker compose -p planner-v2 -f "$PREVIOUS/docker-compose.prod.yml" up -d --build
docker compose -p planner-v2 -f "$PREVIOUS/docker-compose.prod.yml" ps
```

`alembic current` обязан вывести `f2a3b4c5d6e7` до запуска `$PREVIOUS`.
Не удалять новую release-директорию до завершения проверки и подтверждённого
rollback/успеха: она нужна для воспроизводимости и разбора инцидента.

## Что НЕ сделано (следующие фазы)
- LLM/AI-копайлот (ANTHROPIC_API_KEY уже в .env, но код Phase 4 ещё не написан).
- Цели/привычки/заметки экраны (Phase 3), календарь-drag, экосистема Claude Code (Phase 5).
- Долговременный фикс сети caddy (см. выше).
