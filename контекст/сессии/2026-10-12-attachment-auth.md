# 2026-10-12 — картинки вложений: ключ владельца больше не в адресе

Сессия ALEX (аудит 12.10, находка F043), по «да» владельца 12.10 («2. да» — подпись ссылок на вложения и выкладка).

## Что и зачем

`attachmentSrc` строил адрес картинки `/api/attachments/{id}/file?token=<PWA-ключ>&init=<initData>`: вечный ключ
владельца (тот же, которым ALEX пишет в Planner) уходил в адрес — историю браузера, кэш, «Скачать», любой журнал прокси.

- Фронт `1e37138`: `attachmentUrl(id)` — `fetch` с `authHeaders()` → `blob:` (кэш на сессию страницы: превью и просмотр
  качают байты один раз); `useAttachmentUrl` в `AttachmentThumb` и `PhotoViewer`; «Скачать» — тот же `blob:`.
- Бэкенд `1e37138`: `/api/attachments/{id}/file` — `require_owner` (заголовки, как весь API); `?token=` и `?init=` не
  принимаются (401).
- Вместо предложенной подписи на 10 минут — загрузка с заголовками: в адресе нет ничего секретного, новой криптографии нет.
- Гейты: vitest 136 (новый — ключ в заголовке, не в адресе; повтор не качает), pytest 276 passed, 3 skipped (новые — 401
  на `?token=`/`?init=`, заголовок проходит).

## Production

- Сверка до выкладки: `attachments.py` и `schemas.py` в контейнере байт в байт = коммит до правки.
- Релиз `/root/planner-hotfix-attachment-auth-20261012-1135/planner-v2` (копия предыдущего + два файла бэкенда).
  Образ `planner-app:latest` — тонкий слой поверх `planner-app:rollback-before-attachment-auth` (`prebuilt/Dockerfile`:
  новый `dist` + два файла), фронт собран локально (`index-BBYsm5ug.js`), без node на сервере (урок 12.10).
- migrate exit 0 (миграций нет), health 200, reminders healthy, bot conflicts 0, отдаётся `index-BBYsm5ug.js`.
- Проверка: `?token=` → 401; фото #20 с заголовком → 200 image/png 332 КБ, без заголовка → 401; прод в безголовом Chrome
  (PWA, «Входящие»): 5 картинок `blob:` загружены, запросов с `token=`/`init=` — 0.
- Откат: `docker tag planner-app:rollback-before-attachment-auth planner-app:latest`, `docker compose -f
  docker-compose.prod.yml up -d` из `/root/planner-hotfix-status-check-20261012-0910/planner-v2`.

## Проверка владельцем

Открыть Planner на iPhone → «Входящие» или задачу с фото: превью и полный экран показываются. Если вместо фото значок 🖼️ —
старая версия из кэша PWA строит адрес с ключом (теперь 401): закрыть и открыть приложение (или очистить данные сайта).
