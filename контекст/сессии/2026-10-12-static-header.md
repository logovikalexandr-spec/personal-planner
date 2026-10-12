# 2026-10-12 — шапка «Задач» не сворачивается; новое видно при открытии, без pull-to-refresh

Сессия ALEX, правка Planner по разрешению владельца 11.10 (`planner-edits-allowed`). Его слова 12.10: «нет никаких
изменений в planner уже все было утверждено и проверено» и «при скролле вниз задачи исчезают, при скролле вверх
появляется. идея неплохая была, но нихера неудобно».

## Что и зачем

- **Шапка (`263e7b8`).** Свёртка шапки таймлайна убрана целиком (`lib/collapsibleHeader.ts` с 30.07: вниз — сжатие
  сразу, раскрытие — двумя свайпами вверх). Прятались заголовок, счёт и чипы «весь день» — задачи без времени. Теперь
  `Today.tsx` без состояния свёртки, `theme.css` без `.is-collapsed`; `DayTimeline.onUserScroll` остался (опционален,
  свой тест). Unit `Today.header.test.tsx` и E2E «скролл таймлайна не прячет шапку и «весь день»» держат обратное.
- **Кэш PWA (`4034574`).** Почему владелец не видел выкладок: в `sw.js` маршрут precache (directoryIndex: `/app/` →
  `index.html`) и `NavigationRoute(index.html)` стояли раньше `NetworkFirst` — навигация шла из кэша, старый
  `index.html` грузил старый бандл; новый SW в режиме prompt ждал жеста pull-to-refresh. Комментарий «Навигация =
  NetworkFirst» не выполнялся. `index.html` убран из precache (`globPatterns` без html), `navigateFallback: null`.
  Офлайн — копия из `app-shell` (NetworkFirst кладёт её при каждом открытии).

## Гейты

- vitest 145/145, `tsc -b` + `vite build`, lint:tokens — PASS.
- E2E `T1-full` Chromium + WebKit: 29 прошли; упали 3, все — не от правки: «тап пустого часа» (оба браузера, падал и
  до правки — см. `2026-10-12-today-owner.md`) и эталон «Сегодня полный · happy» (эталон старый: в нём «Сейчас» и
  «свайп — другой день»; шапка в диффе совпадает; эталоны обновляет человек, плейбук п. 8).
- SW, `vite preview` + Playwright (подмена `index.html` на диске = выкладка, страница под SW): новая сборка — свежий
  `index.html` в Chromium и WebKit; прод-сборка `index-DdWZ8Llj` тем же тестом — старый.

## Production

- Релиз `/root/planner-hotfix-static-header-20261012-2006`: `prebuilt/Dockerfile` — `FROM
  planner-app:rollback-before-static-header` + `COPY dist/`; фронт собран локально: `index-Dc2UMuJ5.js`,
  `index-CX3y3h6P.css`. `up -d` — из `/root/planner-hotfix-today-owner-20261012-1750/planner-v2` (рабочая папка
  compose прошлого релиза, тот же `.env`). Перед сборкой: свободно ~270 МБ, load 0,4.
- migrate exit 0, health 200, reminders healthy, в логах бота и API за 2 мин — ни conflict, ни error. Отдаётся
  `index-Dc2UMuJ5.js`; в `sw.js` нет `index.html` и `NavigationRoute`.
- Визуальная проверка: прод-бандл в WebKit iPhone 13 с подменённым API (ключ — пустышка, записи перехвачены — 0): после
  двух прокруток вниз (таймлайн до 22:00–00:00) шапка той же высоты 229 px, «Задачи», счёт и «весь день» видны. Тот же
  прогон на прежнем проде: шапка 78 px, заголовок и «весь день» скрыты.
- Откат: `docker tag planner-app:rollback-before-static-header planner-app:latest` и `docker compose -f
  docker-compose.prod.yml up -d` из `/root/planner-hotfix-today-owner-20261012-1750/planner-v2`.

## Проверка владельцем

На iPhone один раз — Planner, «Задачи», потянуть вниз от самого верха (старый SW ещё держит старую копию; жест
меняет его на новый). Дальше новые выкладки видны просто при открытии. Видно: «Все · Мне · AURA» в строке даты,
«Отменить» после отметки, шапка и «весь день» не прячутся при прокрутке.
