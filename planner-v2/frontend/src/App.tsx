import { useCallback, useEffect, useRef, useState } from "react";
import "./skins/aura.css";
import { BottomTabs, type TabKey } from "./components/BottomTabs";
import { Fab } from "./components/Fab";
import { TaskDetail } from "./components/TaskDetail";
import { QuickAddBar, type QuickManual } from "./components/QuickAddBar";
import { ListView } from "./components/ListView";
import { Drawer } from "./components/Drawer";
import { DoneUndoToast } from "./components/DoneUndoToast";
import { Today } from "./screens/Today";
import { Gantt } from "./screens/Gantt";
import { Calendar } from "./screens/Calendar";
import { Goals } from "./screens/Goals";
import { useBottomAnchor } from "./lib/viewportAnchor";
import { Tracking } from "./screens/Tracking";
import {
  createTag,
  createTask,
  flushPendingTaskStatuses,
  getCounts,
  getMe,
  getProjects,
  getTags,
} from "./api";
import type { ActiveList, Task } from "./types";
import type { ParseResult } from "./lib/quickParse";
import { applyTelegramTheme } from "./telegram";
import { PickerHarness } from "./harness/PickerHarness";
import { PullToRefresh } from "./components/PullToRefresh";
import { taskIdFromSearch } from "./lib/taskDeepLink";
import { useDrawerSwipe } from "./lib/drawerSwipe";
import { installDoneFlushOnHide } from "./lib/doneUndo";

// dev behavior-proof: ?harness=picker рендерит harness вместо App (без сети/tg-auth)
const HARNESS = typeof location !== "undefined" && location.search.includes("harness=picker");

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, "0")}-${`${d.getDate()}`.padStart(2, "0")}`;
}

export default function App() {
  if (HARNESS) return <PickerHarness />;
  return <AppMain />;
}

const TAB_KEYS: TabKey[] = ["today", "calendar", "gantt", "goals", "tracking"];
// pull-to-refresh = location.reload(); чтобы остаться на той же странице — храним таб/вид
// в sessionStorage (переживает reload, сбрасывается при закрытии PWA → холодный старт = Today).
function savedTab(): TabKey {
  try { const t = sessionStorage.getItem("planner.tab") as TabKey; if (t && TAB_KEYS.includes(t)) return t; } catch { /* private mode */ }
  return "today";
}
function savedTodayView(): "timeline" | "tasks" {
  try { return sessionStorage.getItem("planner.todayView") === "tasks" ? "tasks" : "timeline"; } catch { return "timeline"; }
}

function AppMain() {
  const [tab, setTab] = useState<TabKey>(savedTab);
  // Перф: keep-alive экранов — таб монтируется при первом визите и остаётся (show/hide),
  // переключение = без remount/refetch dnd-дерева. mount платится один раз, не каждый switch.
  const [mountedTabs, setMountedTabs] = useState<Set<TabKey>>(() => new Set<TabKey>(["today", savedTab()]));
  const [viewing, setViewing] = useState<ActiveList | null>(null); // открытый список из Lists / Inbox из Today
  const [quickOpen, setQuickOpen] = useState(false);
  const [qaText, setQaText] = useState(""); // текст quick-add (контролируемо)
  const [todayView, setTodayView] = useState<"timeline" | "tasks">(savedTodayView); // вид внутри таба «Сегодня»
  const [reloadKey, setReloadKey] = useState(0);
  const [inboxCount, setInboxCount] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerSeq, setDrawerSeq] = useState(0);   // номер открытия шторки — свежие данные в ней
  const [openTaskId, setOpenTaskId] = useState<number | null>(
    () => taskIdFromSearch(window.location.search),
  ); // открытая TaskDetail (Волна 2)
  const [notice, setNotice] = useState<string | null>(null);
  // тап дня в Календаре («Дни») → перейти на таб «Задачи» с этой датой. nonce = повторный тап той же даты.
  const [gotoDay, setGotoDay] = useState<{ iso: string; n: number } | null>(null);

  function bump() { setReloadKey((k) => k + 1); }

  // Волна 2: быстрый ввод из QuickAddBar — резолвим имя проекта/тегов в id, создаём задачу.
  async function quickAdd(p: ParseResult, manual?: QuickManual) {
    const title = (p.title || p.source).trim();
    if (!title) return;
    // проект: выбранный чипом перекрывает распознанный из текста по имени
    let project_id: number | null = manual?.projectId ?? null;
    if (project_id == null && p.projectName) {
      const ps = await getProjects().catch(() => []);
      const m = ps.find((x) => x.name.toLowerCase() === p.projectName!.toLowerCase());
      project_id = m ? m.id : null;
    }
    // теги: выбранные чипом (id) + распознанные из текста (по имени, find-or-create)
    const idSet = new Set<number>(manual?.tagIds ?? []);
    if (p.tagNames.length) {
      const existing = await getTags().catch(() => []);
      for (const name of p.tagNames) {
        const hit = existing.find((t) => t.name.toLowerCase() === name.toLowerCase());
        if (hit) idSet.add(hit.id);
        else { const created = await createTag(name).catch(() => null); if (created) idSet.add(created.id); }
      }
    }
    const tag_ids = idSet.size ? [...idSet] : undefined;
    // дата/приоритет: выбранное чипом перекрывает распознанное из текста
    const d = manual?.date;
    await createTask(title, {
      due_date: d?.due_date ?? p.due_date ?? null,
      due_time: d?.due_time ?? p.due_time ?? null,
      end_date: d?.end_date ?? null,
      end_time: d?.end_time ?? null,
      reminders: d?.reminders ?? [],
      recurrence: d?.recurrence ?? null,
      priority: manual?.priority ?? p.priority ?? "none",
      project_id,
      tag_ids,
    });
    bump();
  }

  // Перф: стабильные колбэки — чтобы memo(TaskItem)/экраны не ре-рендерились от каждого рендера App.
  const openTask = useCallback((t: Task) => setOpenTaskId(t.id), []);
  const openTaskById = useCallback((id: number) => setOpenTaskId(id), []);
  const openInbox = useCallback(() => setViewing({ kind: "smart", key: "inbox", title: "Входящие" }), []);
  // Календарь «Дни»: тап дня → таб «Задачи» (timeline) на эту дату.
  const openDayInTasks = useCallback((iso: string) => {
    setGotoDay((p) => ({ iso, n: (p?.n ?? 0) + 1 }));
    setTodayView("timeline");
    setViewing(null);
    setTab("today");
    setMountedTabs((prev) => (prev.has("today") ? prev : new Set(prev).add("today")));
  }, []);

  function openDrawer() { setDrawerSeq((n) => n + 1); setDrawerOpen(true); }
  function closeDrawer() { setDrawerOpen(false); }

  useEffect(() => {
    applyTelegramTheme();
    getCounts().then((c) => setInboxCount(c.inbox)).catch(() => {});
  }, [reloadKey]);

  useEffect(() => {
    getMe().catch(() => {}); // валидация сессии (имя в шапке шторки убрано)
  }, []);

  useEffect(() => {
    flushPendingTaskStatuses().then((flushed) => {
      if (flushed > 0) bump();
    });
  }, []);

  // «выполнено» ждёт минуту с «Отменить»; свернул или закрыл приложение — уходит сразу (lib/doneUndo, 12.10)
  useEffect(() => installDoneFlushOnHide(), []);

  useEffect(() => {
    if (taskIdFromSearch(window.location.search) == null) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("task");
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // запоминаем текущий таб/вид → pull-to-refresh (reload) остаётся на той же странице
  useEffect(() => { try { sessionStorage.setItem("planner.tab", tab); } catch { /* noop */ } }, [tab]);
  useEffect(() => { try { sessionStorage.setItem("planner.todayView", todayView); } catch { /* noop */ } }, [todayView]);

  function onTabChange(k: TabKey) {
    setTab(k);
    setViewing(null); // сброс открытого списка при смене таба
    setMountedTabs((prev) => (prev.has(k) ? prev : new Set(prev).add(k)));
  }

  // выбор списка/проекта из Drawer: сменить активный список (Drawer закроется через onAfterSelect)
  function selectFromDrawer(a: ActiveList) {
    const same =
      viewing &&
      ((a.kind === "smart" && viewing.kind === "smart" && a.key === viewing.key) ||
        (a.kind === "project" && viewing.kind === "project" && a.id === viewing.id));
    if (!same) setViewing(a); // тот же = просто закрыть (no-op перезагрузки), закрытие делает Drawer
  }

  // Свайп вправо (lib/drawerSwipe.ts): у экрана есть «‹» — назад (карточка задачи уезжает за пальцем, «Сегодня» списком —
  // к таймлайну), нет — шторка, как в AURA; влево — уезжает. Выкл при быстром добавлении и во время переноса проекта.
  const drawerRootRef = useRef<HTMLDivElement>(null);
  const drawerPanelRef = useRef<HTMLDivElement>(null);
  const drawerBackdropRef = useRef<HTMLDivElement>(null);
  const projDragRef = useRef(false);
  const swipeGate = useRef({ open: false, blocked: false });
  swipeGate.current = { open: drawerOpen, blocked: quickOpen };
  useDrawerSwipe({
    root: drawerRootRef, panel: drawerPanelRef, backdrop: drawerBackdropRef,
    isOpen: () => swipeGate.current.open,
    allowed: () => !swipeGate.current.blocked && !projDragRef.current,
    onOpening: () => setDrawerSeq((n) => n + 1),
    onEnd: (open) => setDrawerOpen(open),
  });
  // quick-add-оверлей прижимаем к низу видимого вьюпорта (тот же iOS-fixed-баг, что и бар «Готово»)
  const qaRef = useRef<HTMLDivElement>(null);
  useBottomAnchor(qaRef, quickOpen);

  const anyOverlay = quickOpen || drawerOpen || openTaskId != null;

  // Блокируем скролл фона при открытом оверлее.
  // Оверлеи с autoFocus-инпутом (composer/деталь) → position:fixed на body (фикс «экран улетает»
  // при фокусе инпута). Шторка (без инпута) → ЛЁГКИЙ lock overflow:hidden БЕЗ сдвига: position:fixed
  // на body в iOS standalone сбивает fixed-оверлеи (шторка/бэкдроп позиционируются от сдвинутого body)
  // → снизу чёрный провал ≈scrollY + навбар фона уезжает вверх.
  useEffect(() => {
    if (!anyOverlay) return;
    const b = document.body.style;
    const inputOverlay = quickOpen || openTaskId != null;
    if (inputOverlay) {
      const y = window.scrollY;
      b.position = "fixed"; b.top = `-${y}px`; b.left = "0"; b.right = "0"; b.width = "100%";
      return () => {
        b.position = ""; b.top = ""; b.left = ""; b.right = ""; b.width = "";
        window.scrollTo(0, y);
      };
    }
    const prevOverflow = b.overflow;
    b.overflow = "hidden";
    return () => { b.overflow = prevOverflow; };
  }, [anyOverlay, quickOpen, openTaskId]);
  // keep-alive: все посещённые табы остаются смонтированными, неактивные скрыты (hidden=display:none).
  // Открытый список (viewing) показывается поверх — табы при этом скрыты, но НЕ размонтированы.
  const tabHidden = (k: TabKey) => !!viewing || tab !== k;
  const tabScreens = (
    <>
      <div className="screen-host" data-tab="today" hidden={tabHidden("today")}>
        {mountedTabs.has("today") && (
          <Today
            reloadKey={reloadKey}
            hidden={tabHidden("today")}
            onOpenTask={openTask}
            view={todayView}
            onViewChange={setTodayView}
            onOpenInbox={openInbox}
            onQuickAdd={quickAdd}
            inboxCount={inboxCount}
            onOpenDrawer={openDrawer}
            gotoDay={gotoDay}
          />
        )}
      </div>
      <div className="screen-host" data-tab="calendar" hidden={tabHidden("calendar")}>
        {mountedTabs.has("calendar") && <Calendar onOpenDay={openDayInTasks} />}
      </div>
      <div className="screen-host" data-tab="gantt" hidden={tabHidden("gantt")}>
        {mountedTabs.has("gantt") && <Gantt />}
      </div>
      <div className="screen-host" data-tab="goals" hidden={tabHidden("goals")}>
        {mountedTabs.has("goals") && <Goals />}
      </div>
      <div className="screen-host" data-tab="tracking" hidden={tabHidden("tracking")}>
        {mountedTabs.has("tracking") && <Tracking />}
      </div>
    </>
  );

  const showFab = (tab === "today" || tab === "calendar") && !viewing;

  const drawerActive: ActiveList = viewing ?? { kind: "smart", key: "all", title: "Все" };

  return (
    <div className="app">
      <PullToRefresh />
      {viewing && (
        <ListView active={viewing} reloadKey={reloadKey} onMenu={openDrawer} onInboxChange={bump} onOpenTask={openTask} />
      )}
      {tabScreens}
      <Drawer
        open={drawerOpen}
        seq={drawerSeq}
        active={drawerActive}
        onSelect={selectFromDrawer}
        onClose={closeDrawer}
        onDragActiveChange={(a) => { projDragRef.current = a; }}
        rootRef={drawerRootRef}
        panelRef={drawerPanelRef}
        backdropRef={drawerBackdropRef}
      />
      {showFab && (
        <Fab
          onAdd={() => { setQaText(""); setQuickOpen(true); }}
          secondary={
            tab === "today" && todayView === "timeline"
              ? { label: "Список", onClick: () => setTodayView("tasks") }
              : undefined
          }
        />
      )}
      {quickOpen && (
        <>
          <div className="qa-scrim" onClick={() => setQuickOpen(false)} />
          <div className="qa-overlay" ref={qaRef}>
            <div className="qa-overlay-head">
              <span className="t">Быстрая задача</span>
            </div>
            <QuickAddBar value={qaText} onChange={setQaText} onAdd={(p, manual) => { quickAdd(p, manual); setQuickOpen(false); }} />
          </div>
        </>
      )}
      <BottomTabs active={tab} onChange={onTabChange} />
      {openTaskId != null && (
        <div className="detail-overlay" data-swipe-layer="over">
          <TaskDetail
            taskId={openTaskId}
            onClose={() => setOpenTaskId(null)}
            onChanged={bump}
            onOpenTask={openTaskById}
            onUnavailable={() => {
              setOpenTaskId(null);
              setNotice("Задача больше недоступна");
            }}
          />
        </div>
      )}
      {notice && <div className="app-notice" role="status">{notice}</div>}
      <DoneUndoToast />
    </div>
  );
}
