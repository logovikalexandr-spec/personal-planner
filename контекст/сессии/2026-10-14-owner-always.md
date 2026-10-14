# 2026-10-14 — «Все · Мне · AURA» на таймлайне всегда, и в день без задач AURA

Сессия ALEX. Слова владельца 14.10: «в планнере баг на вкладке таймлан там где стоит сегодня долджны быть переключатели
всем мне и ауре»; выкладка — по его «Да».

## Что и зачем

- **Причина.** `OwnerFilter` прятался, когда у задач дня нет метки AURA (`counts.alex === 0 && value === "all"`) —
  правило «Списков» 11.10. В день без задач AURA на таймлайне вместо сегментов оставалась кнопка «Сегодня» словом.
- **Правка (`7f62541`).** У `OwnerFilter` проп `always`; таймлайн «Задач» передаёт его — сегменты в строке даты всегда,
  дата короткая (`FMT_SHORT`), «Сегодня» на другом дне — иконкой. «Списки» и вид «Список» — как было (прячутся).
  Тесты: `Today.owner.test.tsx` (день без AURA — сегменты в `.t1-daterow`), `Owner.test.tsx` (`always`).

## Гейты

- vitest 145/145, `tsc -b` + `vite build` — PASS.
- Превью `preview-today-owner-mock.html?none=1` в WebKit, кадр 390 px: дата 16–162, сегменты 216–374, без переполнения;
  то же при задачах AURA и при выбранном «AURA».

## Production

- Релиз `/root/planner-hotfix-owner-always-20261014-1807`: `prebuilt/Dockerfile` — `FROM
  planner-app:rollback-before-owner-always` + `COPY dist/`; фронт собран локально: `index-DX9kwZVC.js`,
  `index-CX3y3h6P.css` (CSS не менялся). `up -d` — из `/root/planner-hotfix-today-owner-20261012-1750/planner-v2`.
  Перед сборкой: load 0,14, доступно ~760 МБ.
- migrate exit 0, health 200, reminders healthy, в логах API, бота и напоминаний за 3 мин — ни error, ни conflict.
  Отдаётся `index-DX9kwZVC.js`; в `sw.js` нет `index.html`.
- Визуальная проверка: прод-бандл в WebKit iPhone 13 с подменённым API (ключ — пустышка, записей перехвачено — 0): день
  без задач AURA — «Все · Мне · AURA» в строке даты (216–374), дата «Ср, 14 окт.».
- Откат: `docker tag planner-app:rollback-before-owner-always planner-app:latest` и `docker compose -f
  docker-compose.prod.yml up -d` из `/root/planner-hotfix-today-owner-20261012-1750/planner-v2`.

## Проверка владельцем

На iPhone — Planner, «Задачи»: в строке даты «Все · Мне · AURA» в любой день, и когда задач AURA нет.
