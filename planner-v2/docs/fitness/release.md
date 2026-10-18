# Выкладка тренера и питания на prod

> 18.10.2026 · проект ALEX p-20261018-192407-1673, узел n8 (критерий C8) · ветка `feat/aura-fitness` `3d0020c`.
> Только по «да» владельца. Задача в Planner — #409.

## Что едет

- Бэкенд: хранилище питания с фото и разбором AURA, тренер кодом по программе, % цели (`GET /api/projects/{pid}/goal`).
- Миграции `e8f9a0b1c2d3` (питание) и `f9a0b1c2d3e4` (программа) — только добавляют таблицы и поля, с
  умолчаниями. Прежний код с ними работает, поэтому откат образа без отката базы безопасен.
- Блоки программы в базу: `python -m planner.db.seed_program --project 23` (повтор безвреден).
- Фронт: 4 экрана в «Цели → Набор массы» (тренировка, итог, цель, питание).

## До выкладки

- prod: образ `planner-app:latest` `2a7dbd501b18`; его `src/` и `alembic/` совпадают с `83b5f35` (база ветки) по md5
  всех файлов; Alembic `d7e8f9a0b1c2`; бандл `index-PsBgDnBu.js`; health 200.
- Зависимости (`pyproject.toml`, `package.json`), `alembic.ini` и compose не менялись. Удалённых файлов в `src/` нет.
- Ветка: pytest 337 passed, vitest 175/175, tsc 0, `vite build` PASS.
- Фронт собран локально из чистой выгрузки `3d0020c` (`git archive`): в рабочем дереве лежит неотслеживаемый
  `public/_mock/`, он попал бы в `dist/` и в кэш PWA. Итог: `index-CfwX3pVO.js`, `index-DjawOC6k.css`, `_mock` нет.

## Порядок

1. `free -m`; дамп `pg_dump -Fc` из `planner-postgres` → `/root/backups/planner-before-fitness-20261018.dump`.
2. `docker tag planner-app:latest planner-app:rollback-before-fitness`.
3. Папка `/root/planner-hotfix-fitness-20261018/`: `src/`, `alembic/`, `dist/` и тонкий образ
   `FROM planner-app:latest` (замена `src/`, `alembic/`, `/app/frontend/dist`) → `docker build -t planner-app:latest`.
4. Из `/root/planner-hotfix-today-owner-20261012-1750/planner-v2` (там `.env`, проект compose `planner-v2`):
   `docker compose -f docker-compose.prod.yml up planner-migrate` → exit 0, Alembic `f9a0b1c2d3e4`.
5. `seed_program --project 23 --dry-run` → отчёт; затем без `--dry-run`.
6. `up -d --force-recreate planner-api planner-bot planner-reminders`.
7. Снаружи: health 200, отдаётся `index-CfwX3pVO.js`; в логах API, бота и напоминаний ошибок 0.
8. Экраны на данных владельца — WebKit по prod, снимки.

## Production — сделано 18.10, 23:14–23:20 по «да» владельца («Да, выкладывай»)

- Дамп `/root/backups/planner-before-fitness-20261018.dump`, 129 637 байт, 23 таблицы с данными, читается
  `pg_restore -l`. Тег отката `planner-app:rollback-before-fitness` = `2a7dbd501b18`.
- Образ `planner-app:latest` = `2ed6845fed39` из `/root/planner-hotfix-fitness-20261018/` (`free -m` перед сборкой —
  778 МБ доступно; сборка — только COPY).
- `planner-migrate` exit 0: `d7e8f9a0b1c2 → e8f9a0b1c2d3 → f9a0b1c2d3e4`.
- Прыжки в шаблонах. Пробный `seed_program` показал `missing`: «Низ · Сила (A): Прыжки на тумбу», «Мощность (C):
  Прыжки в длину с места». По программе (решение владельца 18.10 `coach-no-jumps`) это места A1 «Броски медбола
  вверх» 4×3 и A2 «Броски медбола назад через голову» 3×3. Заведены упражнения #47 «Броски медбола вверх» и #48
  «Броски медбола назад». Строки шаблонов #50 и #77 переставлены с #32 и #44 на них одной транзакцией, кодом
  приложения, с проверкой прежнего упражнения. Схемы, порядок и вес не менялись. История по прыжкам — 0 подходов.
  Сами упражнения #32 и #44 не удалены.
- `seed_program --project 23`: пробный прогон — `{"blocks_added": 6, "set": 41, "missing": []}`, запись — то же,
  повтор — `blocks_added 0`. Блоки: База 19.10–08.11, Разгрузка 09–15.11, Сила 16.11–06.12, Разгрузка 07–13.12,
  Мощность 14–27.12, Тест 28–31.12.
- `planner-api`, `planner-bot`, `planner-reminders` пересозданы на `2ed6845fed39`, reminders — healthy. Снаружи
  health 200, отдаётся `index-CfwX3pVO.js` / `index-DjawOC6k.css`. В логах трёх контейнеров ошибок 0, конфликтов бота 0.
- Новые чтения на prod ключом владельца (клиент Planner на Mac): `GET /api/projects/23/goal` — 60 %, веха 84 кг к
  31.12; `/nutrition/target` — 3250 / 185 / 80 / 445; очереди фото и тренировок для Mac — пусто.

## Экраны на его данных

Войти в prod-интерфейс без ключа владельца нельзя, а ключ в сессию не выдаётся. Поэтому снимал на копии:

- свежий дамп prod сразу после выкладки (только чтение);
- временный PostgreSQL 17 в папке сессии;
- тот же код `3d0020c` и тот же бандл `index-CfwX3pVO.js`;
- вход по ключу стенда, Telegram — ненастоящий токен.

Копия отвечает так же, как prod: % цели 60. Результат — WebKit 390×844, ошибок 0:

- «Цели»: карточка «Набор массы → 88,5 кг» — 60 % к вехе, кнопки «Тренировки», «Питание», «Цель».
- Тренировка: «Низ · Сила (A)», разминка из 4 шагов, A1 «Броски медбола вверх · 4 × 3 · подбери вес», B1 присед
  4 × 6 · 70 кг. Сегодня подписано «вне блоков программы»: блок 1 начинается 19.10.
- Цель: 60 %, график веса к вехе 84 кг. «Нет взвешиваний за 7 дней, прогноза нет» — последнее взвешивание 30.08.
- Питание: 0 из 3250 ккал, «Сними тарелку», план дня из 5 приёмов.

«Итог тренировки» не снимал: по программе ещё нет ни одной тренировки, первая — 19.10. Снимки и скрипт —
`~/alex-brain/runtime/runs/fitness-release-20261018/` (`shots/`, `shots.cjs`), в git их нет.

## Откат

`docker tag planner-app:rollback-before-fitness planner-app:latest` и `docker compose -f docker-compose.prod.yml up -d
--force-recreate planner-api planner-bot planner-reminders` из `/root/planner-hotfix-today-owner-20261012-1750/planner-v2`.
Миграции только добавляют, прежний код с ними работает. Вернуть прыжки в шаблоны: строки #50 и #77 →
`exercise_id` 32 и 44. База целиком — из дампа.

## Проверка владельцем

На iPhone: потянуть экран вниз (подтянется новая версия) или закрыть и открыть Planner → «Цели» → «Набор массы».

## Итог: PASS — health 200

Не сделано: `planner-v2-phase0` не обновлена. В основном дереве лежат чужие незакоммиченные правки `memory/*.md`
(сессия «Набор массы»), а ветка меняет `memory/project-state.md`. Пока `feat/aura-fitness` не влита, следующая
выкладка из `phase0` откатит тренера и питание.

## Вторая выкладка — главные «Тренировок» и «Питания», 18.10, ~00:15, по «да» владельца

Дефект первой выкладки: в облике AURA кнопки цели вели мимо главных страниц `WorkoutLog` и `Nutrition`. Исправлено
в `5c4f1ef`. Миграций нет.

- Перед выкладкой: `free -m` — 775 МБ доступно. Дамп `/root/backups/planner-before-mainpages-20261018.dump`,
  144 865 байт, 24 таблицы с данными. Тег отката `planner-app:rollback-before-mainpages` = `2ed6845fed39`.
- Образ `planner-app:latest` = `328c8f36ba83`, собран из `/root/planner-hotfix-mainpages-20261018/`. Внутри `src/`,
  `alembic/` и `dist/` из `git archive 5c4f1ef`; `_mock` нет.
- `planner-api`, `planner-bot`, `planner-reminders` пересозданы. Снаружи health 200, отдаётся `index-BOpho5Lb.js` /
  `index-DjawOC6k.css`. В логах ошибок 0, конфликтов бота 0.
- Выбор тренировки на prod проверен сервисом в контейнере, без записи: на 19.10 без выбора → A, 8 → A, 9 → B,
  10 → C; блок 1 «База» · неделя 1.
- Экраны — на копии prod: WebKit 390×844, ошибок 0. Снимки — `~/alex-brain/runtime/runs/fitness-mainpages-20261018/`.
- Меню 19–25.10 внесено отдельно: `meal_log` #172–206, 35 приёмов. Откат — удалить эти id.

Откат образа: `docker tag planner-app:rollback-before-mainpages planner-app:latest`, затем `up -d --force-recreate`
трёх сервисов. Каталог и команда — как выше.

## Третья выкладка — выбранные виды главных, 19.10, ~01:10, по слову владельца («сделай работу»)

Выбор владельца 19.10: «тренировки вид 2, питание вид 3 с большими карточками завтрак и бла бла как делали». Коммит
`3088d43`; бэкенд и миграции с `5c4f1ef` не менялись — едет только фронт.

- Сборка локально из рабочего дерева `3088d43` (незакоммиченных правок нет); `_mock` при отправке исключён, в кэше PWA
  его нет. Бандл `index-CYignF24.js` / `index-2hWEGMGl.css`.
- `free -m` — 784 МБ доступно. Тег отката `planner-app:rollback-before-mainpages-choice` = `328c8f36ba83`.
- Образ `planner-app:latest` = `ab384c53b4a4` из `/root/planner-hotfix-mainpages-choice-20261019/`: `FROM planner-app:latest`
  + `COPY dist/` поверх (старые файлы сборки с другими хешами остаются, на работу не влияют).
- `up -d planner-api planner-bot planner-reminders`. Снаружи health 200, `/app/` 200, отдаётся `index-CYignF24.js`;
  ошибок в логах API 0, конфликтов бота 0, reminders healthy.
- Экраны — на копии prod (дамп 19.10 01:15, PG17, тот же код и бандл): WebKit 390×844, ширина 390, ошибок 0. Снимки и
  сценарий — `~/alex-brain/runtime/runs/fitness-mainpages-20261019/` (`shots/prod-*`, `prod-copy.cjs`, `board-prod.jpg`).

Откат: `docker tag planner-app:rollback-before-mainpages-choice planner-app:latest`, затем `up -d --force-recreate`
трёх сервисов из `/root/planner-hotfix-today-owner-20261012-1750/planner-v2`.
