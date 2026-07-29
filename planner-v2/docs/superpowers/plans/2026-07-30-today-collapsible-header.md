# Today Collapsible Header Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Закрепить шапку таймлайна «Задачи» ниже iOS safe area и плавно оставлять только строку даты при прокрутке вниз, раскрывая полную шапку при прокрутке вверх.

**Architecture:** Чистый reducer преобразует реальные scroll delta в два устойчивых состояния шапки. `DayTimeline` сообщает только пользовательское изменение собственного GPU-offset, `Today` объединяет его с резервным document scroll и управляет доступностью/классом шапки, а CSS отвечает за переход и safe area. `ResizeObserver` синхронизирует высоту клипа таймлайна с меняющейся высотой шапки.

**Tech Stack:** React 18, TypeScript, Vitest, Testing Library, CSS transitions, ResizeObserver, Vite PWA.

## Global Constraints

- Функция применяется только к `Today` → `timeline`.
- В сжатом состоянии остаются строка даты и кнопка «Сейчас»/«Сегодня».
- Бургер, «Задачи», статистика и all-day карточки скрываются.
- Сжать после накопленных `24px` вниз; раскрыть после `12px` вверх.
- Смена направления сбрасывает накопление; offset `0` всегда раскрывает.
- Анимация `200ms`, ease-out, без пружины; reduced motion отключает переход.
- Шапка не может заходить под `env(safe-area-inset-top)`.
- Программный прыжок к текущему часу не должен сам сжимать шапку.
- Не менять жесты создания, переноса и resize задач.

---

### Task 1: Чистая машина состояний направления скролла

**Files:**
- Create: `frontend/src/lib/collapsibleHeader.ts`
- Test: `frontend/src/lib/collapsibleHeader.test.ts`

**Interfaces:**
- Produces:
  - `type HeaderScrollDirection = "down" | "up" | null`
  - `interface HeaderScrollState { collapsed: boolean; travel: number; direction: HeaderScrollDirection }`
  - `const INITIAL_HEADER_SCROLL_STATE`
  - `reduceHeaderScroll(state: HeaderScrollState, delta: number, offset: number): HeaderScrollState`
- Delta больше нуля означает, что внутренний offset таймлайна увеличился — пользователь листает к более поздним часам.

- [ ] **Step 1: Write the failing reducer tests**

```ts
import { describe, expect, it } from "vitest";
import { INITIAL_HEADER_SCROLL_STATE, reduceHeaderScroll } from "./collapsibleHeader";

describe("reduceHeaderScroll", () => {
  it("сжимает только после накопленных 24px вниз", () => {
    const a = reduceHeaderScroll(INITIAL_HEADER_SCROLL_STATE, 10, 10);
    const b = reduceHeaderScroll(a, 13, 23);
    const c = reduceHeaderScroll(b, 1, 24);
    expect(a.collapsed).toBe(false);
    expect(b.collapsed).toBe(false);
    expect(c.collapsed).toBe(true);
  });

  it("раскрывает после 12px вверх на любой глубине", () => {
    const collapsed = { collapsed: true, travel: 0, direction: null } as const;
    const a = reduceHeaderScroll(collapsed, -5, 195);
    const b = reduceHeaderScroll(a, -7, 188);
    expect(a.collapsed).toBe(true);
    expect(b.collapsed).toBe(false);
  });

  it("сбрасывает накопление при смене направления", () => {
    const down = reduceHeaderScroll(INITIAL_HEADER_SCROLL_STATE, 20, 20);
    const up = reduceHeaderScroll(down, -4, 16);
    const downAgain = reduceHeaderScroll(up, 5, 21);
    expect(downAgain.collapsed).toBe(false);
    expect(downAgain.travel).toBe(5);
  });

  it("на offset 0 всегда раскрывает и сбрасывает накопление", () => {
    expect(reduceHeaderScroll(
      { collapsed: true, travel: 8, direction: "up" },
      -30,
      0,
    )).toEqual(INITIAL_HEADER_SCROLL_STATE);
  });
});
```

- [ ] **Step 2: Run the reducer test and verify RED**

Run:

```bash
cd frontend && npm test -- --run src/lib/collapsibleHeader.test.ts
```

Expected: FAIL because `./collapsibleHeader` does not exist.

- [ ] **Step 3: Implement the minimal reducer**

```ts
export type HeaderScrollDirection = "down" | "up" | null;

export interface HeaderScrollState {
  collapsed: boolean;
  travel: number;
  direction: HeaderScrollDirection;
}

export const INITIAL_HEADER_SCROLL_STATE: HeaderScrollState = {
  collapsed: false,
  travel: 0,
  direction: null,
};

const COLLAPSE_DISTANCE = 24;
const EXPAND_DISTANCE = 12;

export function reduceHeaderScroll(
  state: HeaderScrollState,
  delta: number,
  offset: number,
): HeaderScrollState {
  if (offset <= 0) return INITIAL_HEADER_SCROLL_STATE;
  if (delta === 0) return state;
  const direction: HeaderScrollDirection = delta > 0 ? "down" : "up";
  const travel = state.direction === direction ? state.travel + Math.abs(delta) : Math.abs(delta);
  if (!state.collapsed && direction === "down" && travel >= COLLAPSE_DISTANCE) {
    return { collapsed: true, travel: 0, direction };
  }
  if (state.collapsed && direction === "up" && travel >= EXPAND_DISTANCE) {
    return { collapsed: false, travel: 0, direction };
  }
  return { ...state, travel, direction };
}
```

- [ ] **Step 4: Run the reducer test and verify GREEN**

Run:

```bash
cd frontend && npm test -- --run src/lib/collapsibleHeader.test.ts
```

Expected: 4 tests PASS.

- [ ] **Step 5: Commit the reducer cycle**

```bash
git add frontend/src/lib/collapsibleHeader.ts frontend/src/lib/collapsibleHeader.test.ts
git commit -m "feat: add Today header scroll state"
```

### Task 2: Передать пользовательский GPU-scroll из DayTimeline

**Files:**
- Modify: `frontend/src/components/DayTimeline.tsx`
- Test: `frontend/src/components/DayTimeline.scroll.test.tsx`

**Interfaces:**
- Consumes: существующий внутренний `offsetRef`.
- Produces:
  - prop `onUserScroll?: (offset: number, delta: number) => void`
  - prop `layoutAnchorRef?: React.RefObject<HTMLElement>`
- Программные `scrollNowRef` и `scrollHourRef` меняют offset без вызова `onUserScroll`.

- [ ] **Step 1: Write a failing component test for the scroll boundary**

Render a minimal static `DayTimeline` with an empty task list, a real grid and
`onUserScroll={spy}`. Fire `touchStart` at `clientY=220`, then `touchMove` at
`clientY=190`. Assert that the last call has a positive delta and positive
offset. Re-render with a non-zero `scrollToNowKey`; assert that this
programmatic jump does not add a call.

```tsx
const onUserScroll = vi.fn();
const timelineProps = {
  tasks: [],
  byId: new Map(),
  isToday: false,
  autoScroll: false,
  onCreateDraft: () => {},
  onUserScroll,
};
const { rerender } = render(
  <DayTimeline {...timelineProps} />,
);
const grid = screen.getByTestId("cal-grid");
const viewport = grid.parentElement!;
Object.defineProperty(grid, "scrollHeight", { configurable: true, value: 2000 });
Object.defineProperty(viewport, "clientHeight", { configurable: true, value: 400 });
fireEvent.touchStart(grid, { touches: [{ clientY: 220 }] });
fireEvent.touchMove(grid, { touches: [{ clientY: 190 }] });
expect(onUserScroll).toHaveBeenCalled();
const [offset, delta] = onUserScroll.mock.calls.at(-1)!;
expect(offset).toBeGreaterThan(0);
expect(delta).toBeGreaterThan(0);
const calls = onUserScroll.mock.calls.length;
rerender(<DayTimeline {...timelineProps} scrollToNowKey={1} />);
expect(onUserScroll).toHaveBeenCalledTimes(calls);
```

- [ ] **Step 2: Run the focused test and verify RED**

Run:

```bash
cd frontend && npm test -- --run src/components/DayTimeline.scroll.test.tsx
```

Expected: FAIL because `onUserScroll` is not a `DayTimeline` prop and no callback fires.

- [ ] **Step 3: Add the prop and notify only user-driven movement**

Extend `DayTimelineProps`:

```ts
onUserScroll?: (offset: number, delta: number) => void;
layoutAnchorRef?: React.RefObject<HTMLElement>;
```

Inside the static-scroll effect, replace direct user offset writes with:

```ts
const setOff = (value: number, notify = false) => {
  const previous = offsetRef.current;
  const next = Math.max(0, Math.min(value, maxOff));
  offsetRef.current = next;
  apply();
  if (notify && next !== previous) onUserScroll?.(next, next - previous);
};
```

Use `setOff(next, true)` in `onTM` and the inertia `step`. Keep
`scrollNowRef`, `scrollHourRef` and `scrollDraftRef` on `setOff(value)` so
programmatic navigation cannot collapse the header.

- [ ] **Step 4: Observe the header height for viewport refit**

In the same effect, after initial `fitHeight()`:

```ts
const resizeObserver = layoutAnchorRef?.current && typeof ResizeObserver !== "undefined"
  ? new ResizeObserver(fitHeight)
  : null;
if (layoutAnchorRef?.current) resizeObserver?.observe(layoutAnchorRef.current);
```

Disconnect it in cleanup. Include `onUserScroll` and `layoutAnchorRef` in the
effect dependencies; callers must provide stable callbacks/refs.

- [ ] **Step 5: Run focused tests and existing timeline tests**

Run:

```bash
cd frontend && npm test -- --run src/components/DayTimeline.scroll.test.tsx src/lib/timelineLayout.test.ts
```

Expected: all PASS.

- [ ] **Step 6: Commit the DayTimeline boundary**

```bash
git add frontend/src/components/DayTimeline.tsx frontend/src/components/DayTimeline.scroll.test.tsx
git commit -m "feat: expose Today timeline scroll intent"
```

### Task 3: Управлять состоянием шапки в Today

**Files:**
- Modify: `frontend/src/screens/Today.tsx`
- Create: `frontend/src/screens/Today.header.test.tsx`

**Interfaces:**
- Consumes:
  - `reduceHeaderScroll`
  - `INITIAL_HEADER_SCROLL_STATE`
  - `DayTimeline.onUserScroll`
  - `DayTimeline.layoutAnchorRef`
- Produces:
  - `.today-head.is-collapsed`
  - `aria-hidden=true` на скрытых секциях.

- [ ] **Step 1: Write a failing accessibility-focused Today test**

Mock only external API calls and the `DayTimeline` boundary. The mock timeline
renders two controls that invoke `onUserScroll(30, 30)` and
`onUserScroll(18, -12)`. Return one all-day task from `getDayTasks` so the
summary and all-day section exist.

Assert:

1. heading «Задачи», date button, summary and all-day are initially exposed;
2. after down control: heading is absent from the accessibility tree, date
   remains, summary/all-day have `aria-hidden="true"`;
3. after up control: heading and sections are exposed again.

```tsx
fireEvent.click(await screen.findByRole("button", { name: "mock-scroll-down" }));
expect(screen.queryByRole("heading", { name: "Задачи" })).toBeNull();
expect(screen.getByTestId("btn-date")).not.toBeNull();
expect(screen.getByTestId("text-summary").getAttribute("aria-hidden")).toBe("true");
expect(screen.getByTestId("allday").getAttribute("aria-hidden")).toBe("true");

fireEvent.click(screen.getByRole("button", { name: "mock-scroll-up" }));
expect(screen.getByRole("heading", { name: "Задачи" })).not.toBeNull();
```

- [ ] **Step 2: Run the Today header test and verify RED**

Run:

```bash
cd frontend && npm test -- --run src/screens/Today.header.test.tsx
```

Expected: FAIL because `Today` does not pass `onUserScroll` and hidden sections
never receive `aria-hidden`.

- [ ] **Step 3: Add stable state wiring**

In `Today`:

```ts
const headerRef = useRef<HTMLDivElement>(null);
const headerScrollRef = useRef(INITIAL_HEADER_SCROLL_STATE);
const [headerCollapsed, setHeaderCollapsed] = useState(false);

const handleHeaderScroll = useCallback((offset: number, delta: number) => {
  const next = reduceHeaderScroll(headerScrollRef.current, delta, offset);
  headerScrollRef.current = next;
  setHeaderCollapsed(next.collapsed);
}, []);
```

Add a passive `window.scroll` fallback. Store the last `window.scrollY`; pass
its delta and current offset to `handleHeaderScroll`. Reset the tracker when
the screen becomes hidden or the selected day changes.

- [ ] **Step 4: Mark the actual header sections**

Apply:

```tsx
<div
  ref={headerRef}
  className={`today-head ${headerCollapsed ? "is-collapsed" : ""}`}
>
```

Wrap the burger/title row in `.today-head-primary`, add
`aria-hidden={headerCollapsed}` to that wrapper, the summary and all-day
section. Keep `.t1-daterow` outside all collapsing wrappers.

Pass:

```tsx
onUserScroll={handleHeaderScroll}
layoutAnchorRef={headerRef}
```

When `view !== "timeline"`, `hidden`, or `selectedISO` changes, restore
`INITIAL_HEADER_SCROLL_STATE` and `headerCollapsed=false`.

- [ ] **Step 5: Run Today/reducer/timeline tests**

Run:

```bash
cd frontend && npm test -- --run \
  src/screens/Today.header.test.tsx \
  src/lib/collapsibleHeader.test.ts \
  src/components/DayTimeline.scroll.test.tsx
```

Expected: all PASS.

- [ ] **Step 6: Commit the Today behavior**

```bash
git add frontend/src/screens/Today.tsx frontend/src/screens/Today.header.test.tsx
git commit -m "feat: collapse Today header on scroll"
```

### Task 4: Добавить safe-area и motion CSS

**Files:**
- Modify: `frontend/src/theme.css`
- Test: covered by `Today.header.test.tsx`, build, token lint and visual gate.

**Interfaces:**
- Consumes: `.today-head.is-collapsed`, `.today-head-primary`,
  `.today-summary[aria-hidden=true]`, `.cal-allday[aria-hidden=true]`.
- Produces: `200ms` height/opacity/transform transition and safe sticky top.

- [ ] **Step 1: Add the CSS transition**

```css
.today-head {
  top: env(safe-area-inset-top);
  transition: padding 200ms cubic-bezier(0.22, 1, 0.36, 1);
}
.today-head-primary,
.today-summary,
.today-head .cal-allday {
  overflow: hidden;
  transition:
    max-height 200ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 160ms ease-out,
    transform 200ms cubic-bezier(0.22, 1, 0.36, 1),
    margin 200ms cubic-bezier(0.22, 1, 0.36, 1),
    padding 200ms cubic-bezier(0.22, 1, 0.36, 1);
}
.today-head-primary { max-height: 44px; }
.today-summary { max-height: 24px; }
.today-head .cal-allday { max-height: 320px; }
.today-head.is-collapsed .today-head-primary,
.today-head.is-collapsed .today-summary,
.today-head.is-collapsed .cal-allday {
  max-height: 0;
  opacity: 0;
  transform: translateY(-8px);
  margin-top: 0;
  margin-bottom: 0;
  padding-top: 0;
  padding-bottom: 0;
  pointer-events: none;
  visibility: hidden;
}
.today-head.is-collapsed .t1-daterow { margin-top: 0; }

@media (prefers-reduced-motion: reduce) {
  .today-head,
  .today-head-primary,
  .today-summary,
  .today-head .cal-allday,
  .t1-daterow {
    transition: none;
  }
}
```

Use existing color/spacing tokens only; do not introduce raw theme colors.

- [ ] **Step 2: Run build and token lint**

Run:

```bash
cd frontend && npm run build && npm run lint:tokens
```

Expected: TypeScript/Vite build PASS and token lint PASS.

- [ ] **Step 3: Run the full frontend regression**

Run:

```bash
cd frontend && npm test
```

Expected: 0 failing tests.

- [ ] **Step 4: Commit styling**

```bash
git add frontend/src/theme.css
git commit -m "style: animate Today header collapse"
```

### Task 5: Visual gate and production rollout

**Files:**
- Modify after verification: `контекст/сессии/2026-07-30-today-collapsible-header.md`
- Modify after verification: `memory/project-state.md`
- Modify after verification: `MEMORY.md`

**Interfaces:**
- Consumes: tested frontend source and immutable release deployment flow.
- Produces: active production release with recorded bundle hash and rollback path.

- [ ] **Step 1: Verify the focused interaction locally**

At iPhone viewport or authenticated browser session:

1. open Today timeline;
2. move toward later hours by more than 24px;
3. verify only date row remains and it is below status bar;
4. move upward by more than 12px;
5. verify full header returns;
6. verify long-press create, task move/resize and «Сейчас» still work.

- [ ] **Step 2: Run final pre-deploy gates**

```bash
git diff --check
cd frontend
npm test
npm run build
npm run lint:tokens
```

Expected: all exit 0.

- [ ] **Step 3: Deploy an immutable release**

Create a new `/root/planner-hotfix-today-collapsible-header-<timestamp>/planner-v2`,
copy the exact validated `planner-v2/` source excluding `.env`, `.venv`,
`node_modules`, `dist` and caches, copy the protected production `.env`, validate
`docker-compose.prod.yml`, then:

```bash
docker compose -p planner-v2 -f "$release/docker-compose.prod.yml" build
docker compose -p planner-v2 -f "$release/docker-compose.prod.yml" up -d
```

- [ ] **Step 4: Verify production**

Require all of:

- public `/api/health` returns `{"status":"ok"}`;
- `/app/` references the new local bundle hash;
- `planner-api` working directory equals the new release;
- Alembic remains `c4d5e6f7a8b9 (head)`;
- reminders become healthy;
- Telegram bot logs contain zero polling conflicts;
- previous immutable release remains available for rollback.

- [ ] **Step 5: Save session memory and report roadmap progress**

Record implementation, tests, release, bundle, production checks and the
remaining owner-only iPhone visual confirmation. The official core-roadmap
remains `40% из 100%` unless the roadmap document itself is explicitly updated.
