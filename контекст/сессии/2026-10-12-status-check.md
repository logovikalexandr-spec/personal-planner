# 2026-10-12 — статус и важность задач: только известные значения

Сессия ALEX (аудит 12.10, находка F042), по «да» владельца 12.10 («3. Да» — обновление Planner на сервере).

## Что и зачем

Задача #152 «ZIMA: План 2 nav-admin + умные залоги» со статусом `open` (создана 28.06 записью прямо в базу) пропала
со всех экранов: выборки берут только `todo|in_progress`. Ещё 16 задач — с важностью `med`. API принимал любой текст.

- Данные: 16 задач исправлены через API (`open` → `todo`, `med` → `medium`), неверных значений в базе — 0 из 261.
- Код `64467ca`: `TaskCreate`/`TaskPatch` — `Literal` статуса и важности (иначе 422); `ck_task_status`,
  `ck_task_priority` в модели; миграция `d7e8f9a0b1c2` (старые значения → действующие, затем CHECK).
- Гейты: pytest 274 passed, 3 skipped; новые тесты — 422 на `open`/`med`/`urgent`, отказ базы на запись мимо API.

## Production

- Сверка до выкладки: `schemas.py` и `models.py` в контейнере байт в байт = коммит до правки.
- Релиз `/root/planner-hotfix-status-check-20261012-0910/planner-v2` (копия предыдущего + три файла бэкенда).
  Образ `planner-app:latest` — тонкий слой поверх `planner-app:rollback-before-status-check`
  (`prebuilt-src/Dockerfile`), без сборки node на сервере (урок 12.10). Фронт не менялся.
- migrate exit 0 (`c4d5e6f7a8b9 → d7e8f9a0b1c2`), health 200, reminders healthy, bot conflicts 0.
- Откат: `docker tag planner-app:rollback-before-status-check planner-app:latest`, в контейнере
  `alembic downgrade c4d5e6f7a8b9`, `docker compose -f docker-compose.prod.yml up -d` из
  `/root/planner-hotfix-alex-owner-filter-20261012-0115/planner-v2`.

## Проверено отдельно

Журнал запросов общего `ledger-caddy` для сайта Planner не ведётся (лог только у Ledger): ключ PWA в адресах
картинок (`attachmentSrc`, `?token=`) в журнал сервера не попадал — смена ключа не нужна; замена ключа в адресе на
короткую подпись — отдельной задачей (фронт + бэкенд).

## Проверка владельцем

Проект «ZIMA» → задача «ZIMA: План 2 nav-admin + умные залоги» снова в списке (без срока, средняя важность).
