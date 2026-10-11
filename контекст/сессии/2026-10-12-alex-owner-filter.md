# 2026-10-12 — чьи задачи: пилюля «ALEX» и сегменты «Все · Мои · ALEX»

Сессия ALEX (сессия А рантайма), правка Planner по разрешению владельца 11.10 («даю тебе право вносить правки в сам
планнер при необходимости»).

## Что и зачем

Задачи ALEX живут в проектах владельца с меткой «ALEX»; в строке метки не видны — задачи не отличить. Три варианта
живым компонентом (`preview-owner-mock.html`, доска), выбор владельца — №2: сегменты во всю ширину под заголовком
списка (`OwnerFilter`), серая пилюля справа в строке (`TaskItem`, `.own-pill`), `lib/owner.ts` (метка без регистра,
фильтр в localStorage). Без второго акцента (§2). Коммит `2119fc9`.

## Гейты

- vitest 134/134 (новые — `Owner.test.tsx`: метка, фильтр, хранилище, пилюля, «не буду делать», сегменты, скрытие);
  tsc, lint:tokens — PASS; кадры 390×844: Все / Мои / ALEX / без задач ALEX.
- E2E chromium: 88 passed, 13 failed. Те же 13 падают и на версии без правки (= прод, 87/14): 12 визуальных
  эталонов (Today, Calendar, Gantt, Goals — экраны не тронуты) и плавающий таймаут «тап пустого часа». Эталоны
  обновляет человек (плейбук, п. 8) — не тронуты. Для прогона поставлен Chrome Headless Shell 1223
  (`node_modules/.bin/playwright install chromium`).

## Production

- Сверка до выкладки: локальная сборка HEAD дала ровно прод-бандл `index-Ct0X1694.js`, бэкенд в контейнере
  байт в байт = HEAD. `/root/planner-v2-src` — июньский код (не прод!).
- Релиз `/root/planner-hotfix-alex-owner-filter-20261012-0115/planner-v2` (копия предыдущего + фронт), образ
  `planner-app:latest` = тонкий слой поверх `planner-app:rollback-before-owner-filter` с новым `dist`
  (`prebuilt-dist/Dockerfile` в папке релиза). JS `index-BBNaZRvT.js`, CSS `index-BDEO8FGs.css`.
- Health 200, migrate exit 0, reminders healthy, bot conflicts 0.
- Инцидент: первая попытка — `docker compose build` на сервере (2 ядра, 3,8 ГБ, без подкачки) — загнала сервер в
  трэшинг: load до 85, health молчал ~5 мин. Сборка остановлена до `up`, контейнеры не перезапускались, OOM-kill
  нет. Вывод — фронт собирать локально.
- Откат: `docker tag planner-app:rollback-before-owner-filter planner-app:latest` → `up -d` из
  `/root/planner-hotfix-today-header-two-up-swipes-20260730-013014/planner-v2`.

## Проверка владельцем

Потянуть вниз (pull-to-refresh) → проекты «Недвижимость», «Глобальные цели», «Отдых» (там задачи с меткой «ALEX»):
сегменты над списком и пилюля «ALEX» у задачи.
