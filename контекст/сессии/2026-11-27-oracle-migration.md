# 2026-11-27 — Planner переехал на Oracle Cloud Free (Hetzner удалён)

## Сделано
- Hetzner 188.245.42.4 удалён вместе с базой (слово владельца 27.11). Новый прод: Oracle Cloud Always Free, Frankfurt,
  VM.Standard.A1.Flex 2 OCPU / 12 ГБ, Ubuntu 24.04, IP 158.180.37.40 (эфемерный), `ssh planner-oracle` (ключ
  ~/.ssh/alex_oracle_planner, пользователь ubuntu). Адрес: https://planner.158.180.37.40.nip.io/app/
- Код прода — ветка `prod-oracle-20261127` (метка `prod` 4d55f04 + напоминания a4f86f1 02.11 — то, что работало на
  Hetzner 02–04.11; файлы напоминаний сверены с a4f86f1). Метка `prod` → 7f2986d. В GitHub.
- База: дамп 19.10 (pg_dump 16.14) + 19 задач #537–581 из снимков AURA (today.json 04.11, tasksync 09.11, очередь);
  475 задач, max id 581; медиа 03.10 (23 файла). Данные 19.10–04.11 вне снимков потеряны — владелец: «будем заводить заново».
- Стек: свой Caddy (profile standalone-caddy), образ `planner-app:latest` из Dockerfile.prebuilt (фронт собирается на
  Mac — он берёт модули AURA из ~/alex-brain/runtime/mobile; стадия node в Docker на сервере падает). Сценарий:
  `~/alex-brain/runtime/runs/planner-oracle-20261127/deploy.py <IP> sync|env|image|restore|up|status`.
- .env: токен @planner_logos_bot (Keychain alex.planner-bot), PWA_TOKEN тот же, что у AURA (alex.planner).
- Бэкап: каждую ночь 03:30 `alex/backup.py planner` → iCloud ALEX/backup/planner-*.dump, хранятся 14.

## Доделано 27.11 15:50–16:00
- Кнопка меню @planner_logos_bot → новый адрес (по слову владельца «продолжи восстанавливать планнер»).
- Напоминания: 12 шт. шести задачам со временем впереди (`backfill_reminders.py`); проба #582 — «за 10 минут» доставлено 15:52:12.
- Забор простаивающего A1: контейнер `oracle-keepalive` держит ~2,6 ГБ (память 32 % > 20 %).

## Открыто
- IP эфемерный: смена IP = новый адрес nip.io (owner.json, PWA_APP_URL, Caddyfile, кнопка бота).
- Ledger не поднят (слово владельца 27.11).

## ── HANDOFF ──
Прод живой, health 200. Дальше — по слову владельца: кнопка бота, зачистка просроченных задач.
