# Planner Free Widget Companion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Бесплатно установить на личный iPhone маленький read-only WidgetKit-виджет «Прогресс дня», сохранив Planner PWA главным приложением и не открывая widget credential доступ к задачам.

**Architecture:** Сначала отдельный fixture-only Xcode proof проверяет Personal Team + WidgetKit + App Group на реальном iPhone без вызова Planner API. Если App Group работает, companion app получает агрегированный snapshot и делится им с extension. Если App Group недоступен, но WidgetKit работает, extension использует прямой HTTPS read-only aggregate endpoint и собственный cache. Если WidgetKit не устанавливается бесплатно, интеграция останавливается с отчётом; PWA/Web Push не меняются.

**Tech Stack:** Xcode, Swift 5.10+, SwiftUI, WidgetKit, iOS 17+, XcodeGen (MIT, `$0`), XCTest, FastAPI, SQLAlchemy async, PostgreSQL, Redis rate limit, Docker Compose.

**Design spec:** `docs/superpowers/specs/2026-08-25-planner-free-widget-companion-design.md`

## Global Constraints

- Бюджет строго `$0`: только Xcode Personal Team и бесплатные open-source инструменты.
- Первая реальная проверка — fixtures; Planner API, DB и PWA не трогать до принятого feasibility verdict.
- Host app и widget живут в sibling `planner-widget/`; это не нативный перенос Planner.
- Widget read-only: никакого create/edit/complete, task title, description, project name или общего PWA bearer token.
- Единственный network response — агрегаты текущего дня; widget token передаётся только в `Authorization` header.
- Token хранится на backend только как SHA-256 hash, отзывной и не принимается `require_owner`/CRUD routes.
- App Group используется только после успешной подписи и fixture round-trip на реальном iPhone.
- Refresh 15–30 минут — пожелание timeline, не гарантия iOS; timestamp всегда видим.
- Реальная Personal Team подпись живёт семь дней; еженедельная re-sign процедура — часть DoD.
- Никакого публичного endpoint, token в URL или «виджета» в виде web-ярлыка.

## Command Convention

Every command block starts from repository root `personal-planner/`. Commands scoped to a sibling use a subshell, so later repository-relative `git add` paths remain valid.

## Dependency Boundary

Fixture Tasks 0–3 независимы от Planner. Backend Tasks 5+ выполняются только после:

1. verdict `widgetkit-app-group` или `widgetkit-direct`;
2. появления `project_notification_setting` из Web Push schema, потому что widget и push обязаны одинаково исключать muted projects.

## File Map

### New iOS sibling

- Create: `planner-widget/project.yml`
- Create: `planner-widget/Config/App-Info.plist`
- Create: `planner-widget/Config/Widget-Info.plist`
- Create: `planner-widget/Config/App.entitlements`
- Create: `planner-widget/Config/Widget.entitlements`
- Create: `planner-widget/Config/Secrets.xcconfig.example`
- Ignore: `planner-widget/Config/Secrets.xcconfig`
- Create: `planner-widget/Sources/App/PlannerWidgetCompanionApp.swift`
- Create: `planner-widget/Sources/App/ContentView.swift`
- Create: `planner-widget/Sources/App/CompanionModel.swift`
- Create: `planner-widget/Sources/Shared/WidgetSnapshot.swift`
- Create: `planner-widget/Sources/Shared/WidgetState.swift`
- Create: `planner-widget/Sources/Shared/SnapshotStore.swift`
- Create: `planner-widget/Sources/Shared/WidgetAPIClient.swift`
- Create: `planner-widget/Sources/Widget/PlannerProgressWidget.swift`
- Create: `planner-widget/Sources/Widget/ProgressProvider.swift`
- Create: `planner-widget/Tests/WidgetSnapshotTests.swift`
- Create: `planner-widget/Tests/SnapshotStoreTests.swift`
- Create: `planner-widget/Tests/WidgetAPIClientTests.swift`
- Create: `planner-widget/Tests/ProgressProviderTests.swift`
- Create: `planner-widget/Scripts/test.sh`
- Create: `planner-widget/Scripts/resign.sh`
- Create: `planner-widget/FEASIBILITY.md`
- Create: `planner-widget/README.md`

### Planner backend after feasibility

- Modify: `planner-v2/src/planner/config.py`
- Modify: `planner-v2/src/planner/db/models.py`
- Modify: `planner-v2/src/planner/api/app.py`
- Modify: `planner-v2/src/planner/api/schemas.py`
- Create: `planner-v2/src/planner/api/routes/widget.py`
- Create: `planner-v2/src/planner/api/widget_auth.py`
- Create: `planner-v2/src/planner/services/widget.py`
- Create: `planner-v2/alembic/versions/e6f7a8b9c0d1_widget_access.py`
- Modify: `planner-v2/pyproject.toml`
- Modify: `planner-v2/uv.lock`
- Test: `planner-v2/tests/test_widget_service.py`
- Test: `planner-v2/tests/test_widget_auth.py`
- Test: `planner-v2/tests/test_widget_api.py`

## Data Contract

Swift `Codable` and FastAPI response match exactly:

```json
{
  "day": "2026-08-25",
  "completed_count": 5,
  "total_count": 11,
  "remaining_count": 6,
  "progress_percent": 45,
  "generated_at": "2026-08-25T13:05:00+02:00"
}
```

---

### Task 0: Reconfirm safe baseline and free toolchain

**Files:**
- Inspect only: repository/worktree state
- No Planner code changes

- [ ] **Step 1: Confirm the baseline tag and clean implementation worktree**

```bash
git show --no-patch --oneline planner-prod-baseline-2026-08-25
git status --short
```

Expected: baseline tag exists. If not, execute Web Push plan Task 0 first. Do not generate Xcode files into the dirty production worktree.

- [ ] **Step 2: Verify free prerequisites without modifying Planner**

```bash
xcodebuild -version
xcrun simctl list devices available
xcodebuild -showsdks
xcodegen --version
```

In Xcode Accounts confirm the owner Apple ID exposes a Personal Team. If XcodeGen is missing, install the MIT-licensed tool with `brew install xcodegen` after normal package-install approval. Do not enroll in any Apple program.

- [ ] **Step 3: Create a dedicated implementation worktree**

Use `superpowers:using-git-worktrees`; branch `feat/planner-widget-spike`. Keep it separate from Web Push implementation until the backend dependency is needed.

---

### Task 1: Generate a fixture-only host app and WidgetKit extension

**Files:**
- Create: `planner-widget/project.yml`
- Create: `planner-widget/Config/App-Info.plist`
- Create: `planner-widget/Config/Widget-Info.plist`
- Create: `planner-widget/Sources/App/PlannerWidgetCompanionApp.swift`
- Create: `planner-widget/Sources/App/ContentView.swift`
- Create: `planner-widget/Sources/Shared/WidgetSnapshot.swift`
- Create: `planner-widget/Sources/Widget/PlannerProgressWidget.swift`
- Create: `planner-widget/Sources/Widget/ProgressProvider.swift`
- Create: `planner-widget/Scripts/test.sh`
- Create: `planner-widget/Tests/WidgetSnapshotTests.swift`

- [ ] **Step 1: Write failing snapshot tests first**

```swift
import XCTest
@testable import PlannerWidgetCompanion

final class WidgetSnapshotTests: XCTestCase {
    func testZeroTotalProducesOneHundredPercent() {
        let value = WidgetSnapshot.normalized(
            day: "2026-08-25", completed: 0, total: 0,
            generatedAt: Date(timeIntervalSince1970: 0)
        )
        XCTAssertEqual(value.remainingCount, 0)
        XCTAssertEqual(value.progressPercent, 100)
    }

    func testCountsAreClampedToValidRange() {
        let value = WidgetSnapshot.normalized(
            day: "2026-08-25", completed: 12, total: 10,
            generatedAt: Date(timeIntervalSince1970: 0)
        )
        XCTAssertEqual(value.completedCount, 10)
        XCTAssertEqual(value.remainingCount, 0)
    }
}
```

- [ ] **Step 2: Add the minimal XcodeGen project**

```yaml
name: PlannerWidgetCompanion
options:
  bundleIdPrefix: cz.alexandr.planner
settings:
  base:
    IPHONEOS_DEPLOYMENT_TARGET: "17.0"
    SWIFT_VERSION: "5.10"
targets:
  PlannerWidgetCompanion:
    type: application
    platform: iOS
    sources: [Sources/App, Sources/Shared]
    info: { path: Config/App-Info.plist }
    dependencies:
      - target: PlannerProgressWidget
  PlannerProgressWidget:
    type: app-extension
    platform: iOS
    sources: [Sources/Widget, Sources/Shared]
    info: { path: Config/Widget-Info.plist }
  PlannerWidgetTests:
    type: bundle.unit-test
    platform: iOS
    sources: [Tests]
    dependencies:
      - target: PlannerWidgetCompanion
```

Keep automatic signing. Set `DEVELOPMENT_TEAM` in local Xcode UI, never in git.

- [ ] **Step 3: Implement fixture data only**

```swift
static let fixture = WidgetSnapshot(
    day: "2026-08-25",
    completedCount: 5,
    totalCount: 11,
    remainingCount: 6,
    progressPercent: 45,
    generatedAt: Date()
)
```

The provider returns one entry and `.after(Date().addingTimeInterval(30 * 60))`. No `URLSession`, Planner URL or token exists yet.

- [ ] **Step 4: Add a simulator-selection test script**

```bash
#!/usr/bin/env bash
set -euo pipefail
widget_sim_line="$(xcrun simctl list devices available | awk '/iPhone/{print; exit}')"
widget_sim_id="$(printf '%s' "$widget_sim_line" | sed -E 's/.*\(([0-9A-F-]{36})\).*/\1/')"
test -n "$widget_sim_id"
xcrun simctl boot "$widget_sim_id" 2>/dev/null || true
xcodebuild test \
  -project PlannerWidgetCompanion.xcodeproj \
  -scheme PlannerWidgetCompanion \
  -destination "platform=iOS Simulator,id=$widget_sim_id"
```

- [ ] **Step 5: Generate, verify RED, implement model, verify GREEN**

```bash
cd planner-widget
xcodegen generate
./Scripts/test.sh
```

First run fails before `WidgetSnapshot.normalized` exists. Implement minimal clamping/percentage logic, rerun and expect PASS.

- [ ] **Step 6: Build and commit the fixture**

```bash
(cd planner-widget && xcodebuild build -project PlannerWidgetCompanion.xcodeproj -scheme PlannerWidgetCompanion -destination 'generic/platform=iOS Simulator')
git diff --check
git add planner-widget
git commit -m "feat: add fixture Planner WidgetKit spike"
```

Do not commit `DEVELOPMENT_TEAM`, DerivedData or user-specific Xcode files.

---

### Task 2: Prove WidgetKit installation with Personal Team

**Files:**
- Modify: `planner-widget/FEASIBILITY.md`
- No Planner API/DB files

- [ ] **Step 1: Sign and install fixture on the real iPhone**

In Xcode select the host scheme, connected iPhone and Personal Team. Resolve only standard trust/developer-mode prompts. Build and run.

- [ ] **Step 2: Verify the WidgetKit extension**

On iPhone add `PlannerWidgetCompanion` from the widget gallery. Verify `45%`, `5 из 11`, `6 задач осталось` and timestamp. Reboot and verify again.

- [ ] **Step 3: Record evidence and hard stop**

Record Xcode/iOS version, Team type, bundle IDs, build time, gallery/reboot result and screenshot paths. If the extension cannot be installed or found:

```text
Verdict: widgetkit-unavailable
Action: STOP — no backend or Planner changes
```

Stop this plan. The fixture report is the completed safe outcome.

- [ ] **Step 4: Commit the result**

```bash
git add planner-widget/FEASIBILITY.md
git commit -m "docs: record free WidgetKit feasibility"
```

---

### Task 3: Test App Group with a fixture round-trip

**Files:**
- Create: `planner-widget/Config/App.entitlements`
- Create: `planner-widget/Config/Widget.entitlements`
- Create: `planner-widget/Sources/Shared/SnapshotStore.swift`
- Create: `planner-widget/Tests/SnapshotStoreTests.swift`
- Modify: `planner-widget/project.yml`
- Modify: `planner-widget/Sources/App/ContentView.swift`
- Modify: `planner-widget/Sources/Widget/ProgressProvider.swift`
- Modify: `planner-widget/FEASIBILITY.md`

- [ ] **Step 1: Write failing shared-store tests**

```swift
protocol SnapshotStore {
    func load() throws -> WidgetSnapshot?
    func save(_ snapshot: WidgetSnapshot) throws
}
```

Test Codable round-trip and corrupted-data recovery against injected `UserDefaults`.

- [ ] **Step 2: Add identical App Group entitlements**

```xml
<key>com.apple.security.application-groups</key>
<array>
  <string>group.cz.alexandr.planner.widget</string>
</array>
```

Wire `CODE_SIGN_ENTITLEMENTS` for both targets and regenerate.

- [ ] **Step 3: Implement and test fixture sharing**

Host button writes `67%` with a current timestamp to the suite and calls `WidgetCenter.shared.reloadAllTimelines()`. Provider reads the same suite. Build/run on iPhone, verify widget update and reboot persistence.

- [ ] **Step 4: Record exactly one verdict**

Successful signing and round-trip:

```text
Verdict: widgetkit-app-group
Data path: companion HTTPS fetch → App Group snapshot → widget
```

If App Group fails but Task 2 widget worked, remove both entitlements, regenerate and record:

```text
Verdict: widgetkit-direct
Data path: widget HTTPS fetch → extension-local cache
```

- [ ] **Step 5: Run tests and commit**

```bash
(cd planner-widget && ./Scripts/test.sh)
git diff --check
git add planner-widget
git commit -m "docs: select free widget data path"
```

---

### Task 4: Finalize shared snapshot and explicit states

**Files:**
- Modify: `planner-widget/Sources/Shared/WidgetSnapshot.swift`
- Modify: `planner-widget/Sources/Shared/SnapshotStore.swift`
- Create: `planner-widget/Sources/Shared/WidgetState.swift`
- Modify: `planner-widget/Tests/WidgetSnapshotTests.swift`
- Modify: `planner-widget/Tests/SnapshotStoreTests.swift`

- [ ] **Step 1: Write failing decode/state tests**

Cover exact snake_case JSON, Prague offset, `total=0 → 100%`, invalid counts, fresh/stale threshold, unauthorized, no-cache and last-good fallback.

```swift
XCTAssertEqual(WidgetState.resolve(snapshot: nil, error: .unauthorized), .unauthorized)
XCTAssertEqual(WidgetState.resolve(snapshot: nil, error: .offline), .errorWithoutCache)
```

- [ ] **Step 2: Implement one validated model**

Use explicit `CodingKeys`. Reject negative counts, `completed > total`, `remaining != total - completed` or percent outside `0–100`; never display contradictory server values.

- [ ] **Step 3: Define freshness honestly**

Newer than 45 minutes is `fresh`; older cached data is `stale` and rendered with its timestamp. Network failure never overwrites last-good data.

- [ ] **Step 4: Run tests and commit**

```bash
(cd planner-widget && ./Scripts/test.sh)
git add planner-widget/Sources/Shared planner-widget/Tests
git commit -m "feat: model Planner widget snapshots"
```

---

### Task 5: Add a hashed, revocable, rate-limited aggregate endpoint

**Precondition:** Task 3 verdict is `widgetkit-app-group` or `widgetkit-direct`, and Web Push schema supplied `project_notification_setting`.

**Files:**
- Modify: `planner-v2/src/planner/config.py`
- Modify: `planner-v2/src/planner/db/models.py`
- Modify: `planner-v2/src/planner/api/app.py`
- Modify: `planner-v2/src/planner/api/schemas.py`
- Create: `planner-v2/src/planner/api/routes/widget.py`
- Create: `planner-v2/src/planner/api/widget_auth.py`
- Create: `planner-v2/src/planner/services/widget.py`
- Create: `planner-v2/alembic/versions/e6f7a8b9c0d1_widget_access.py`
- Modify: `planner-v2/pyproject.toml`
- Modify: `planner-v2/uv.lock`
- Test: `planner-v2/tests/test_widget_service.py`
- Test: `planner-v2/tests/test_widget_auth.py`
- Test: `planner-v2/tests/test_widget_api.py`

- [ ] **Step 1: Write failing aggregate tests**

For Prague local day include `todo`, `in_progress`, `done`; exclude `wont_do`, `archived`, other days and muted projects. Assert the exact six-field response.

```py
assert result.model_dump(mode="json") == {
    "day": "2026-08-25",
    "completed_count": 5,
    "total_count": 11,
    "remaining_count": 6,
    "progress_percent": 45,
    "generated_at": "2026-08-25T13:05:00+02:00",
}
```

- [ ] **Step 2: Write failing credential isolation tests**

Cover missing/wrong/revoked token, `Bearer`, valid `Widget`, rate limit, Redis unavailable fail-closed, and prove valid widget auth gets 401 on task/project mutation routes.

- [ ] **Step 3: Run and verify RED**

```bash
cd planner-v2
uv run pytest tests/test_widget_service.py tests/test_widget_auth.py tests/test_widget_api.py -q
```

- [ ] **Step 4: Add hashed credential persistence**

Create `widget_access_credential`: `id`, unique `token_hash`, `label`, `enabled`, `created_at`, `revoked_at`, `last_used_at`.

```py
revision = "e6f7a8b9c0d1"
down_revision = "d5e6f7a8b9c0"
```

Store only `hashlib.sha256(raw_token.encode()).hexdigest()`. Owner-authenticated admin route or local CLI creates/revokes credentials.

- [ ] **Step 5: Implement custom auth and Redis rate limit**

Add `redis>=5,<7`. Parse only exact `Widget` scheme, constant-time compare hashes, and enforce 30 requests/minute:

```py
key = f"planner:widget-rate:{credential.id}:{now:%Y%m%d%H%M}"
count = await redis.incr(key)
if count == 1:
    await redis.expire(key, 90)
if count > 30:
    raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "rate limit")
```

Redis failure returns 503 from widget routes only.

- [ ] **Step 6: Implement fixed current-day endpoint**

`GET /api/widget/today` accepts no day/owner/project parameters. Calculate Prague day, return only approved fields, and set `Cache-Control: private, no-store`.

- [ ] **Step 7: Run security/regression tests and commit**

```bash
(cd planner-v2 && uv run pytest tests/test_widget_service.py tests/test_widget_auth.py tests/test_widget_api.py tests/test_auth_pwa_token.py tests/test_api_tasks.py -q)
(cd planner-v2 && uv run ruff check src/planner/api/routes/widget.py src/planner/api/widget_auth.py src/planner/services/widget.py tests/test_widget_service.py tests/test_widget_auth.py tests/test_widget_api.py)
git add planner-v2/src/planner planner-v2/alembic/versions/e6f7a8b9c0d1_widget_access.py planner-v2/pyproject.toml planner-v2/uv.lock planner-v2/tests/test_widget_service.py planner-v2/tests/test_widget_auth.py planner-v2/tests/test_widget_api.py
git commit -m "feat: add read-only Planner widget endpoint"
```

---

### Task 6: Implement the authenticated Swift API client

**Files:**
- Create: `planner-widget/Config/Secrets.xcconfig.example`
- Ignore: `planner-widget/Config/Secrets.xcconfig`
- Create: `planner-widget/Sources/Shared/WidgetAPIClient.swift`
- Create: `planner-widget/Tests/WidgetAPIClientTests.swift`
- Modify: `planner-widget/project.yml`

- [ ] **Step 1: Write failing URLProtocol tests**

Assert exact URL `/api/widget/today`, a `Widget` authorization header carrying the fixture credential, no query item, success decode, 401, 429, timeout/offline and last-good preservation.

- [ ] **Step 2: Implement injectable async client**

```swift
struct WidgetAPIClient {
    let baseURL: URL
    let token: String
    let session: URLSession

    func fetchToday() async throws -> WidgetSnapshot {
        var request = URLRequest(url: baseURL.appending(path: "api/widget/today"))
        request.setValue("Widget \(token)", forHTTPHeaderField: "Authorization")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        let (data, response) = try await session.data(for: request)
        return try decode(data: data, response: response)
    }
}
```

No request/body logging. Example config contains empty token and production HTTPS base URL; real secrets file stays ignored.

- [ ] **Step 3: Generate a credential and prove it is not tracked**

Use the backend credential command from README and paste the raw token only into local `Secrets.xcconfig`.

```bash
git check-ignore -v planner-widget/Config/Secrets.xcconfig
git grep -n "PLANNER_WIDGET_TOKEN" -- ':!planner-widget/Config/Secrets.xcconfig.example'
```

- [ ] **Step 4: Run tests and commit**

```bash
(cd planner-widget && ./Scripts/test.sh)
git add planner-widget/Config/Secrets.xcconfig.example planner-widget/project.yml planner-widget/Sources/Shared/WidgetAPIClient.swift planner-widget/Tests/WidgetAPIClientTests.swift .gitignore
git commit -m "feat: connect widget to aggregate API"
```

---

### Task 7A: Integrate the proven App Group path

**Condition:** Execute only for verdict `widgetkit-app-group`; skip Task 7B.

**Files:**
- Modify: `planner-widget/Sources/App/CompanionModel.swift`
- Modify: `planner-widget/Sources/App/ContentView.swift`
- Modify: `planner-widget/Sources/Widget/ProgressProvider.swift`
- Test: `planner-widget/Tests/ProgressProviderTests.swift`

- [ ] **Step 1: Write failing host/store/provider tests**

Assert companion fetches, validates, stores in App Group and requests reload. Provider reads only shared store, uses stale fallback and performs no network call.

- [ ] **Step 2: Implement host refresh**

```swift
@MainActor
func refresh() async {
    state = .loading
    do {
        let snapshot = try await client.fetchToday()
        try store.save(snapshot)
        state = .fresh(snapshot)
        WidgetCenter.shared.reloadAllTimelines()
    } catch {
        state = resolveWithCache(error)
    }
}
```

- [ ] **Step 3: Implement cache-only provider and commit**

Return stored entry and `.after(Date().addingTimeInterval(30 * 60))`; companion `Обновить сейчас` is the manual refresh.

```bash
(cd planner-widget && ./Scripts/test.sh)
git add planner-widget/Sources planner-widget/Tests
git commit -m "feat: share Planner snapshot with WidgetKit"
```

---

### Task 7B: Integrate the proven direct-fetch fallback

**Condition:** Execute only for verdict `widgetkit-direct`; skip Task 7A.

**Files:**
- Modify: `planner-widget/Sources/App/CompanionModel.swift`
- Modify: `planner-widget/Sources/App/ContentView.swift`
- Modify: `planner-widget/Sources/Widget/ProgressProvider.swift`
- Modify: `planner-widget/Sources/Shared/SnapshotStore.swift`
- Test: `planner-widget/Tests/ProgressProviderTests.swift`

- [ ] **Step 1: Write failing direct-provider tests**

Assert fetch success, extension-local cache, offline stale fallback, 401 unauthorized, no-cache error and 15–30 minute next refresh request.

- [ ] **Step 2: Implement async timeline fetch**

```swift
func timeline(for configuration: ProgressIntent, in context: Context) async -> Timeline<Entry> {
    do {
        let snapshot = try await client.fetchToday()
        try store.save(snapshot)
        return Timeline(entries: [.snapshot(snapshot)], policy: .after(Date().addingTimeInterval(20 * 60)))
    } catch {
        return fallbackTimeline(for: error)
    }
}
```

No App Group/Keychain access-group entitlement remains. Host button is labeled `Проверить данные сейчас`; it does not claim to force widget refresh.

- [ ] **Step 3: Run tests and commit**

```bash
(cd planner-widget && ./Scripts/test.sh)
git add planner-widget/Sources planner-widget/Tests
git commit -m "feat: fetch Planner progress in WidgetKit"
```

---

### Task 8: Build approved small widget and companion states

**Files:**
- Modify: `planner-widget/Sources/Widget/PlannerProgressWidget.swift`
- Modify: `planner-widget/Sources/App/ContentView.swift`
- Modify: `planner-widget/Sources/App/PlannerWidgetCompanionApp.swift`
- Modify: `planner-widget/Tests/ProgressProviderTests.swift`

- [ ] **Step 1: Add preview/state fixtures**

Create previews for `fresh`, `stale`, `empty`, `unauthorized`, `errorWithoutCache`. Support small only:

```swift
.supportedFamilies([.systemSmall])
```

- [ ] **Step 2: Implement visual contract**

Onyx/Smoke background, Ember `#EE8A3C` only accent, large percent, `5 из 11 выполнено`, `6 задач осталось`, compact progress bar and `обновлено 13:05`. No names, emoji, glow or animation.

- [ ] **Step 3: Implement honest states**

- `total_count == 0`: `100%` and `На сегодня всё`.
- stale: last snapshot plus old timestamp.
- unauthorized: `Открой Planner Widget` / `Переподключи доступ`.
- no cache: `Открой Planner Widget для обновления`.

No infinite spinner in the widget.

- [ ] **Step 4: Implement tap routing and record real behavior**

First use:

```swift
.widgetURL(URL(string: "https://planner.188.245.42.4.nip.io/app/")!)
```

If iPhone opens Safari instead of installed PWA, switch to `plannerwidget://open-planner`, register it in host, and show a companion button opening the HTTPS Planner URL.

- [ ] **Step 5: Add signing-age guidance**

Host computes and shows `Переподпиши через Xcode до 1 сентября` from the recorded 25 August sign date. README explains that after actual expiry iOS may refuse to launch the app/widget, so a post-expiry in-app screen is not guaranteed.

- [ ] **Step 6: Build/test and commit**

```bash
(cd planner-widget && ./Scripts/test.sh)
(cd planner-widget && xcodebuild build -project PlannerWidgetCompanion.xcodeproj -scheme PlannerWidgetCompanion -destination 'generic/platform=iOS Simulator')
git diff --check
git add planner-widget
git commit -m "feat: finish Planner progress widget"
```

---

### Task 9: Production security and real-device acceptance

**Files:**
- Modify: `planner-widget/README.md`
- Modify: `planner-widget/FEASIBILITY.md`

- [ ] **Step 1: Run complete Planner regression gate**

```bash
cd planner-v2
uv run pytest
uv run ruff check src tests
cd frontend && npm test -- --run
npm run lint:tokens
npm run build
```

- [ ] **Step 2: Run credential containment checks**

```bash
git grep -nE 'Authorization: Widget|PLANNER_WIDGET_TOKEN'
git grep -n 'api/widget/today?'
```

Expected: no raw token and no token query. Verify widget token gets 401 on POST/PATCH/DELETE task/project routes; revoked token gets 401; rate limit gets 429 without affecting normal API.

- [ ] **Step 3: Install integrated build on iPhone**

Verify fresh counts, completion change, muted-project exclusion, timestamp, offline stale display, revoked state, reboot and tap routing. Observe actual refresh delay for one normal day.

- [ ] **Step 4: Verify rollback**

Revoke credential, remove companion/widget and confirm PWA/Web Push still work. No task/project rollback is needed.

- [ ] **Step 5: Commit acceptance evidence**

Update `FEASIBILITY.md` with chosen mode, device/iOS/Xcode versions, refresh observations, tap behavior and security results.

```bash
git add planner-widget/FEASIBILITY.md planner-widget/README.md
git commit -m "docs: verify Planner widget on iPhone"
```

---

### Task 10: Make weekly Personal Team re-sign repeatable

**Files:**
- Create: `planner-widget/Scripts/resign.sh`
- Modify: `planner-widget/README.md`

- [ ] **Step 1: Add non-destructive build helper**

Script regenerates project, verifies ignored secrets file, and invokes `xcodebuild` for connected device without deleting data or touching backend. It must not echo build settings containing token.

- [ ] **Step 2: Document owner procedure**

1. Connect iPhone.
2. Open generated project in Xcode.
3. Select Personal Team and iPhone.
4. Build/run host.
5. Confirm widget remains and refreshes.
6. If iOS removed it after expiry, add small widget again.

- [ ] **Step 3: Rehearse re-sign before expiry**

Reinstall over the existing app and record whether iOS preserved placement/cache.

- [ ] **Step 4: Final test and commit**

```bash
(cd planner-widget && ./Scripts/test.sh)
git diff --check
git status --short
git add planner-widget/Scripts/resign.sh planner-widget/README.md planner-widget/FEASIBILITY.md
git commit -m "docs: add free weekly widget re-sign runbook"
```

## Definition of Done

- Personal Team installs host and small WidgetKit extension on real iPhone for `$0`.
- `FEASIBILITY.md` proves App Group/direct mode; if WidgetKit fails, it records a safe stop with no backend changes.
- Widget shows approved progress/counts/timestamp and truthful fresh/stale/error states.
- Response/cache contain no task content; widget token cannot access or mutate CRUD API.
- Revocation/rate limit work without affecting Planner PWA/Web Push.
- Real-device reboot, tap, offline and observed refresh behavior are recorded.
- Weekly re-sign has been rehearsed and documented.
