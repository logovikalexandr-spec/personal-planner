# Сессия 2026-08-25 — Planner Web Push и бесплатный виджет

## Запрос

Владелец хотел превратить Planner в полноценное iOS-приложение, но после
проверки выяснилось, что текущая версия уже установлена на iPhone как PWA и
полностью работает в standalone-режиме. Реальная потребность — системные
уведомления от Planner и виджеты, без риска сломать текущий продукт и без
платной подписки Apple.

## Принятые решения

- Полного переноса Planner в SwiftUI нет.
- Текущая PWA остаётся главным приложением и production fallback.
- Системные уведомления реализуются бесплатным Web Push внутри PWA.
- Автоматическое «Сейчас» отправляется для задач со временем.
- Автоматические уведомления можно отключать для отдельных проектов.
- Явно выбранное reminder («за 2 часа» и аналогичные) приходит независимо от
  mute проекта.
- Сводки приходят в 13:00 и 18:00 и показывают оставшиеся и просроченные задачи.
- После успешной проверки уведомления приходят только от Planner, без дублей в
  Telegram.
- Web Push работает отдельным worker и отдельной delivery queue.
- Первый виджет — маленький read-only «Прогресс дня».
- Бюджет строго `$0`; используется Xcode Personal Team с принятой еженедельной
  переподписью.
- Виджет начинается с изолированного fixture-only feasibility spike на реальном
  iPhone. App Group используется только если бесплатная подпись доказанно его
  поддерживает; иначе проверяется строго read-only aggregate endpoint.
- Обновление виджета может запаздывать по бюджету WidgetKit; timestamp свежести
  обязателен.

## Артефакты

- `planner-v2/docs/superpowers/specs/2026-08-25-planner-web-push-design.md`
- `planner-v2/docs/superpowers/specs/2026-08-25-planner-free-widget-companion-design.md`
- Commit: `fdb1314 docs: design Planner push notifications and free widget`
- `planner-v2/docs/superpowers/plans/2026-08-25-planner-web-push.md`
- `planner-v2/docs/superpowers/plans/2026-08-25-planner-free-widget-companion.md`
- Commit: `7522634 docs: plan Planner push and free widget rollout`

Визуальный companion использовался для выбора концепции и размера виджета.
Владелец выбрал «Прогресс дня» и маленький размер. Сервер companion после
согласования остановлен.

## Проверки

- Проведён read-only аудит текущей архитектуры Planner.
- Backend baseline аудита: 272 tests passed, 3 PostgreSQL-only deselected.
- Frontend baseline аудита: 127 tests passed.
- Design-token lint baseline: PASS.
- Спецификации проверены на placeholders, противоречия и whitespace.
- Оба implementation-плана сверены со спецификациями, проверены на placeholders,
  согласованность API/types, whitespace и безопасные stop/rollback gates.
- Код и production не менялись.

## Риск перед реализацией

Рабочее дерево Planner содержит значительный объём актуальных незакоммиченных
hotfix. Перед созданием implementation-ветки нужно сначала зафиксировать
канонический production baseline, не потеряв существующие правки. Новую функцию
нельзя строить поверх неясного release-состояния.

## Прогресс инициативы

- Продуктовый и архитектурный дизайн: 100%.
- Исполнимое планирование: 100%.
- Реализация: 0%.
- Общий прогресс инициативы «Planner notifications + widget»: **30% из 100%**.

## Следующий гейт

1. Владелец выбирает режим исполнения: subagent-driven или inline.
2. P0 реализации — канонический production baseline и rollback-tag; при
   неясном происхождении hotfix работа останавливается до подтверждения.
3. После baseline реализуется Web Push за выключенным feature flag.
4. WidgetKit начинается с fixture-only spike и не касается Planner API до
   доказанного результата Personal Team на реальном iPhone.

## Роли следующей сессии

- **AI:** безопасная фиксация baseline, TDD-реализация, автоматические проверки,
  dark deploy и подготовка real-device чеклистов.
- **Александр:** подтверждение staged baseline при любом сомнении; одно явное
  разрешение уведомлений и canary на iPhone; подключение iPhone к Xcode для
  бесплатного WidgetKit spike.

Задачи в personal-planner tracker пока не создавались: письменные спецификации
и планы утверждены, но сначала владелец выбирает режим исполнения; после этого
трек формируется по приоритетам P0/P1.
