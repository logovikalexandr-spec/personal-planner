import "./theme.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { applySkinFromUrl } from "./lib/skin";
import type { Project, Task } from "./types";

// облик AURA на стенде: ?skin=1|2|3 (редизайн 14.10), ?skin=0 — прежний
applySkinFromUrl();

// ── Весь App с мок-сетью (для аудита дрейфа: все экраны/табы рендерятся с данными) ──
// Не зависит от бэкенда/Telegram. Открой /app/preview-app-mock.html, ходи по табам.

const localISO = (d = new Date()) =>
  `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, "0")}-${`${d.getDate()}`.padStart(2, "0")}`;
const TODAY = localISO();

// Telegram-стаб (tg() безопасен и так, но тема/initData нужны кое-где)
(window as unknown as { Telegram: unknown }).Telegram = {
  WebApp: {
    initData: "", initDataUnsafe: { user: { id: 1, first_name: "Test" } },
    colorScheme: "dark", themeParams: {}, isExpanded: true,
    viewportHeight: 844, viewportStableHeight: 844,
    ready() {}, expand() {}, close() {}, onEvent() {}, offEvent() {},
    MainButton: { show() {}, hide() {}, setText() {}, onClick() {}, offClick() {} },
    BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} },
    HapticFeedback: { impactOccurred() {}, notificationOccurred() {}, selectionChanged() {} },
    showConfirm(_m: string, cb: (v: boolean) => void) { cb && cb(true); },
    showAlert(_m: string, cb: () => void) { cb && cb(); },
    setHeaderColor() {}, setBackgroundColor() {},
  },
};

const PROJECTS: Project[] = [
  { id: 1, name: "ZIMA", slug: "zima", is_inbox: false, parent_id: null, open_count: 3, color: "#3FB68B", icon: null, pinned: true, order_index: 0 },
  { id: 2, name: "Здоровье", slug: "health", is_inbox: false, parent_id: null, open_count: 2, color: "#5B8DEF", icon: null, pinned: false, order_index: 1 },
  { id: 3, name: "Финансы", slug: "fin", is_inbox: false, parent_id: null, open_count: 1, color: "#E0B341", icon: null, pinned: false, order_index: 2 },
  { id: 4, name: "Духовность", slug: "spirit", is_inbox: false, parent_id: null, open_count: 9, color: "#9B6BE0", icon: "🕉️", pinned: false, order_index: 3 },
  { id: 5, name: "Внутренняя работа", slug: "inner", is_inbox: false, parent_id: 4, open_count: 8, color: "#4FB477", icon: "🧩", pinned: false, order_index: 0 },
  { id: 99, name: "Входящие", slug: "inbox", is_inbox: true, parent_id: null, open_count: 1, color: null, icon: null, pinned: false, order_index: 99 },
];

const DAY_TASKS: Task[] = [
  { id: 1, title: "Созвон с командой ZIMA", status: "todo", priority: "medium", project_id: 1, due_date: TODAY, due_time: "09:00:00", end_time: "10:00:00", stage_label: "этап 3", stage_status: "current", impact: 80 } as Task,
  { id: 2, title: "Анализы — сдать кровь", status: "todo", priority: "high", project_id: 2, due_date: TODAY, due_time: "11:00:00", end_time: "11:30:00", stage_label: "этап 1", stage_status: "late", impact: 45 } as Task,
  { id: 3, title: "Оплатить аренду", status: "todo", priority: "high", project_id: 1, due_date: TODAY, due_time: null, end_time: null } as Task,
  { id: 4, title: "Позвонить маме", status: "todo", priority: "none", project_id: 2, due_date: TODAY, due_time: null, end_time: null } as Task,
  { id: 5, title: "Встреча (отменена)", status: "wont_do", priority: "low", project_id: 1, due_date: TODAY, due_time: "13:00:00", end_time: "14:00:00" } as Task,
];
// Облик AURA (?skin): таймлайн открывается на «сейчас» — кладём задачи вокруг текущего часа (одна идёт, одна дальше,
// одна закрыта), чтобы варианты было видно с данными. Без облика мок прежний — снимки e2e не трогаем.
if (document.documentElement.dataset.skin) {
  const at = (m: number) => { const x = Math.min(Math.max(m, 0), 23 * 60 + 45); return `${`${Math.floor(x / 60)}`.padStart(2, "0")}:${`${x % 60}`.padStart(2, "0")}:00`; };
  const n = new Date().getHours() * 60 + Math.floor(new Date().getMinutes() / 15) * 15;
  DAY_TASKS.push(
    { id: 6, title: "Разобрать почту ZIMA", status: "done", priority: "medium", project_id: 1, due_date: TODAY, due_time: at(n - 120), end_time: at(n - 75) } as Task,
    { id: 7, title: "Тренировка — спина и плечи", status: "todo", priority: "medium", project_id: 2, due_date: TODAY, due_time: at(n - 30), end_time: at(n + 45), stage_label: "этап 2", stage_status: "current", impact: 30 } as Task,
    { id: 8, title: "Сверка счетов с Ledger", status: "todo", priority: "high", project_id: 3, due_date: TODAY, due_time: at(n + 90), end_time: at(n + 150), impact: 60 } as Task,
  );
}
// ?day=overlap (с &projects=life) — день владельца 14.10 для вариантов наложения (?tl=1|2|3): длинная «Работа»
// 10:00–19:00, внутри неё задачи позже, две — с одним стартом (14:00)
if (new URLSearchParams(location.search).get("day") === "overlap") {
  const t = (id: number, title: string, project_id: number, priority: string, a: string | null, b: string | null, status = "todo") =>
    ({ id, title, status, priority, project_id, due_date: TODAY, due_time: a, end_time: b } as Task);
  DAY_TASKS.splice(0, DAY_TASKS.length,
    t(201, "Долг Michael Bartak — сумма и срок по Mahnbescheid", 7, "high", null, null),
    t(202, "Работа над ALEX: Planner и Ledger в облике AURA", 25, "high", "10:00:00", "19:00:00"),
    t(203, "Карточка задачи — проверить на iPhone", 25, "medium", "11:00:00", "12:00:00", "done"),
    t(204, "Позвонить в Amtsgericht Wedding", 7, "high", "12:30:00", "13:15:00"),
    t(205, "Тренировка — спина и плечи", 4, "medium", "14:00:00", "15:00:00"),
    t(206, "Ответить мастерам ZIMA", 8, "medium", "14:00:00", "14:45:00"),
    t(207, "Сверка кассы ZIMA", 8, "low", "16:00:00", "16:30:00"),
  );
}
// ?day=1510 (с &projects=life) — день владельца 15.10 со снимков: шапка «Зала» короче своего текста (верхняя
// начинается через 30 мин), полосы «Уборки» и «Поставить планы» под началом верхних
if (new URLSearchParams(location.search).get("day") === "1510") {
  const t = (id: number, title: string, project_id: number, priority: string, a: string, b: string) =>
    ({ id, title, status: "todo", priority, project_id, due_date: TODAY, due_time: a, end_time: b } as Task);
  DAY_TASKS.splice(0, DAY_TASKS.length,
    t(301, "Зал", 4, "none", "09:30:00", "10:30:00"),   // на снимке — без канта (приоритет «нет»)
    t(302, "Суд с Галиной: распечатать, подписать, скрепить и отправить Mahnantrag заказным", 22, "high", "10:00:00", "11:00:00"),
    t(303, "Уборка дома", 3, "medium", "12:00:00", "14:00:00"),
    t(304, "Поставить планы. Сделать выводы", 2, "high", "13:30:00", "16:30:00"),
    t(305, "Распределить финансы", 7, "high", "16:15:00", "17:15:00"),
  );
}
// ?day=1510e (с &projects=life) — вечер владельца 15.10 со снимка (варианты «Внахлёст», ?ov=1|2|3): «Финансы» 18–20,
// на ней «Зал» 19–20:30, на нём «Работа» 20–21
if (new URLSearchParams(location.search).get("day") === "1510e") {
  const t = (id: number, title: string, project_id: number, priority: string, a: string, b: string | null) =>
    ({ id, title, status: "todo", priority, project_id, due_date: TODAY, due_time: a, end_time: b } as Task);
  DAY_TASKS.splice(0, DAY_TASKS.length,
    t(356, "Покупка одежды", 6, "medium", "13:00:00", null),
    t(243, "Поставить планы. Сделать выводы", 2, "high", "15:00:00", "18:00:00"),
    t(242, "Распределить финансы", 7, "high", "18:00:00", "20:00:00"),
    t(341, "Зал", 4, "high", "19:00:00", "20:30:00"),
    t(241, "Работа над planner и ledger", 25, "high", "20:00:00", "21:00:00"),
  );
}
const OVERDUE: Task[] = [
  { id: 90, title: "Просроченный отчёт", status: "todo", priority: "high", project_id: 3, due_date: "2026-06-01", due_time: null, end_date: null, end_time: null, has_reminders: false, days_late: 9 } as Task,
];
const HEAT: Record<string, "g" | "y" | "r"> = {
  [TODAY]: "g", "2026-06-04": "r", "2026-06-09": "y", "2026-06-11": "g", "2026-06-12": "r", "2026-06-18": "r",
};

// Этапы проектов (Форк 0) — для Гант (T3) + Цели (T4) в app-навигации.
const STAGES: Record<number, unknown[]> = {
  1: [
    { id: 11, project_id: 1, name: "Подготовка", order_index: 0, start_date: "2026-06-01", end_date: "2026-06-15", status: "done", progress: 100, is_milestone: false, milestone_date: null, depends_on_ids: [] },
    { id: 12, project_id: 1, name: "Переговоры", order_index: 1, start_date: "2026-06-15", end_date: "2026-07-10", status: "current", progress: 60, is_milestone: false, milestone_date: null, depends_on_ids: [11] },
    { id: 13, project_id: 1, name: "Сделка", order_index: 2, start_date: "2026-07-10", end_date: "2026-08-15", status: "future", progress: 0, is_milestone: true, milestone_date: "2026-08-15", depends_on_ids: [12] },
  ],
  2: [
    { id: 21, project_id: 2, name: "Анализы", order_index: 0, start_date: "2026-06-05", end_date: "2026-06-22", status: "late", progress: 30, is_milestone: false, milestone_date: "2026-06-22", depends_on_ids: [] },
  ],
  3: [],
};
// Облик AURA (?skin): Гант и Цели с данными вокруг сегодняшнего дня — линия «сегодня» в кадре, у целей шанс, срок и
// заметка ИИ (без облика мок прежний).
if (document.documentElement.dataset.skin) {
  const d = (n: number) => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
  const st = (id: number, pid: number, name: string, a: number, b: number, status: string, progress: number, deps: number[] = [], mile = false) =>
    ({ id, project_id: pid, name, order_index: id % 10, start_date: d(a), end_date: d(b), status, progress, is_milestone: mile, milestone_date: mile ? d(b) : null, depends_on_ids: deps });
  STAGES[1] = [st(11, 1, "Подготовка", -60, -30, "done", 100), st(12, 1, "Переговоры", -30, 20, "current", 60, [11]), st(13, 1, "Сделка", 20, 60, "future", 0, [12], true)];
  STAGES[2] = [st(21, 2, "Анализы", -40, -5, "late", 30), st(22, 2, "Протокол добавок", -5, 35, "future", 0, [21])];
  STAGES[3] = [st(31, 3, "Долги", -20, 10, "current", 45), st(32, 3, "Подушка", 10, 70, "future", 0, [31], true)];
  Object.assign(PROJECTS[0], { success_probability: 72, success_probability_prev: 66, target_date: d(60), weeks_left: 9,
    ai_notes: [{ date: d(-1), type: "accelerate", text: "Ускорить: параллелить юр. проверку — выигрыш ~2 недели" }] });
  Object.assign(PROJECTS[1], { success_probability: 64, success_probability_prev: 70, target_date: d(35), weeks_left: 5,
    ai_notes: [{ date: d(-1), type: "risk", text: "Отстаёшь: анализы не сданы — блокируют этап 2" }] });
  Object.assign(PROJECTS[2], { success_probability: 85, target_date: d(70), weeks_left: 10, ai_notes: [] });
}
// ?projects=life — дерево проектов как в проде (снимок 14.10 из /api/life AURA), чтобы шторку сверять со шторкой «Жизни»;
// просроченные — выдуманные (2 у ZIMA, 1 у «Финансов»): показать красное состояние
if (new URLSearchParams(location.search).get("projects") === "life") {
  type L = [number, string, number | null, number, string | null, string | null, number, number | null, string | null, number | null];
  const LIFE: L[] = [
    [21, "Семья", null, 0, "#d4499a", "🧑‍🧑‍🧒‍🧒", 1, null, null, null],
    [3, "Здоровье", null, 1, "#4FB477", "💚", 2, null, null, null],
    [2, "Глобальные цели", null, 2, "#E5564B", "🎯", 5, null, null, null],
    [10, "Духовность", null, 3, "#7249d4", "🕉️", 0, null, null, null],
    [11, "Интеллект", null, 4, "#E5564B", "🧠", 1, null, null, null],
    [12, "Социум", null, 5, "#9B6BE0", "🎭", 0, null, null, null],
    [20, "Отдых", null, 6, "#c7d449", "💆🏻‍♂️", 0, null, null, null],
    [9, "Недвижимость", null, 7, "#9B6BE0", "🏛️", 1, null, null, null],
    [7, "Финансы", null, 8, "#E0B341", "💰", 9, null, null, null],
    [28, "EmployEx", null, 9, "#4974d4", "🌎", 1, null, null, null],
    [27, "Gorilla Business", null, 10, "#49d464", "🦍", 0, null, null, null],
    [8, "ZIMA", null, 11, "#3C8EEE", "🧊", 7, null, "2026-09-30", -2],
    [22, "Ctok", null, 12, "#d48e49", "📦", 1, null, null, null],
    [14, "Личный бренд", null, 13, "#E0B341", "⭐", 0, null, null, null],
    [15, "Прочее", null, 14, "#7C8794", "📋", 0, null, null, null],
    [25, "AI-система апгрейд", null, 15, "#EE8A3C", "🤖", 10, null, null, null],
    [5, "Физическое", 3, 0, "#63d449", "🔋", 4, null, null, null],
    [6, "Внешнее", 3, 1, null, "💆", 0, null, null, null],
    [4, "Спорт", 3, 2, null, "🏋️", 2, null, null, null],
    [23, "Набор массы → 95 кг", 4, 0, "#EE8A3C", "💪", 0, 65, "2027-06-01", 32],
    [16, "Бухгалтерия", 8, 0, "#E5564B", "🔥", 0, null, null, null],
    [17, "Внутренняя работа", 10, 0, "#C77DA8", "🧩", 0, null, null, null],
    [13, "Курсы", 11, 13, "#3C8EEE", "📚", 0, null, null, null],
    [29, "Личные отношения", 12, 0, "#cd49d4", "💕", 0, null, null, null],
    [26, "Веха: 85 кг к осени", 23, 1, null, null, 0, null, "2026-10-01", -2],
  ];
  PROJECTS.splice(0, PROJECTS.length,
    ...LIFE.map(([id, name, parent_id, order_index, color, icon, open_count, success_probability, target_date, weeks_left]) =>
      ({ id, name, slug: `p${id}`, is_inbox: false, parent_id, open_count, color, icon, pinned: false, order_index,
         success_probability, target_date, weeks_left } as Project)),
    { id: 1, name: "Входящие", slug: "inbox", is_inbox: true, parent_id: null, open_count: 2, color: null, icon: null, pinned: false, order_index: 99 });
  const late = (id: number, project_id: number, title: string, days_late: number) =>
    ({ id, title, status: "todo", priority: "high", project_id, due_date: "2026-10-10", due_time: null, end_date: null, end_time: null, has_reminders: false, days_late } as Task);
  OVERDUE.splice(0, OVERDUE.length, late(91, 8, "Сверить кассу ZIMA", 4), late(92, 8, "Ответить мастерам", 3), late(93, 7, "Оплатить счёт", 2));
}

const HABITS = [
  { id: 1, name: "Зарядка + валик", color: "#5B8DEF", mark_type: "check", target: null, unit: null, step: null, done_today: true, streak: 12, week: [true, true, true, true, true, false, false], week_done: 5, today_value: 1, heat_level: 4, heat7: [4, 4, 3, 4, 4, 0, 0] },
  { id: 2, name: "Вода 2л", color: "#3FB68B", mark_type: "count", target: 2, unit: "л", step: 0.5, done_today: false, streak: 4, week: [true, true, true, false, true, false, false], week_done: 4, today_value: 1, heat_level: 2, heat7: [2, 3, 2, 0, 2, 0, 0] },
];
const METRICS = [
  { id: 1, name: "Вес", unit: "кг", good_direction: "down", color: "#3FB68B", archived: false, order_index: 0, last_value: 78, last_date: TODAY, week_delta: -0.5 },
  { id: 2, name: "Сон", unit: "ч", good_direction: "up", color: "#5B8DEF", archived: false, order_index: 1, last_value: 7, last_date: TODAY, week_delta: 0.3 },
];
const RETRO = {
  week_start: "2026-06-08", week_end: TODAY,
  tasks: { done: 12, planned: 18, impact_sum: 240, by_project: [{ project_id: 1, name: "ZIMA", color: "#3FB68B", done: 5, total: 7 }], overdue: [], top_task: { title: "Созвон ZIMA", impact: 80, project: "ZIMA" } },
  habits: { done_days: 5, total_days: 7, count: 2, items: HABITS.map((h) => ({ id: h.id, name: h.name, color: h.color, week: h.week, week_done: h.week_done, streak: h.streak, tag: null })) },
};
const INBOX = [
  { id: 1, kind: "note", source: "manual", raw_content: "Купить подарок маме", status: "pending" },
  { id: 2, kind: "note", source: "session", raw_content: "Идея: автосводка недели в боте", status: "pending" },
];

const json = (data: unknown) =>
  Promise.resolve(new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } }));

const orig = window.fetch;
window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(typeof input === "string" ? input : (input as Request).url ?? input);
  const m = (init?.method ?? "GET").toUpperCase();
  if (url.includes("/api/me")) return json({ id: 1, first_name: "Test" });
  if (url.includes("/api/projects")) return json(PROJECTS);
  if (url.includes("/api/counts")) return json({ all: 42, inbox: INBOX.length, today: DAY_TASKS.length + OVERDUE.length, tomorrow: 0, next7: DAY_TASKS.length, overdue: OVERDUE.length });
  if (url.includes("/api/tags")) return json([]);
  if (url.includes("/api/tasks/density")) return json(HEAT);
  if (url.includes("/api/stages")) {
    const pid = Number(new URL(url, "http://x").searchParams.get("project_id"));
    return json(STAGES[pid] ?? []);
  }
  if (url.includes("/api/milestones")) return json([]);
  if (url.includes("/api/inbox")) return json(INBOX);
  if (url.includes("/api/habits")) return json(HABITS);
  if (url.includes("/api/metrics")) return json(METRICS);
  if (url.includes("/api/tracking/retro")) return json(RETRO);
  // detail: GET /api/tasks/{id} → один объект TaskDetailOut (вложенные массивы).
  // КРИТИЧНО: ДО общего /api/tasks, иначе catch-all вернёт массив → DETAIL.map краш.
  const detailMatch = url.match(/\/api\/tasks\/(\d+)(\?|$)/);
  if (detailMatch && m === "GET") {
    const id = Number(detailMatch[1]);
    const base = [...DAY_TASKS, ...OVERDUE].find((t) => t.id === id) ?? DAY_TASKS[0];
    return json({
      ...base,
      description: "Купить абонемент в бассейн на 3 месяца, уточнить расписание дорожек, взять справку от врача, не забыть шапочку и очки, проверить акции на сайте, сравнить с соседним клубом, спросить про заморозку абонемента.",
      checkitems: [
        { id: 501, task_id: id, title: "Шапочка", done: true, order_index: 0 },
        { id: 502, task_id: id, title: "Очки", done: false, order_index: 1 },
      ],
      // облик: напоминание у задачи — карточка показывает его (без облика мок прежний, эталоны e2e не трогаем)
      reminders: document.documentElement.dataset.skin ? [{ id: 701, kind: "relative", offset_minutes: 15, at_time: null }] : [],
      subtasks: [
        { id: 601, title: "Купить абонемент", status: "todo", priority: "medium", project_id: base.project_id, due_date: TODAY, due_time: null },
        { id: 602, title: "Взять справку у врача", status: "todo", priority: "low", project_id: base.project_id, due_date: null, due_time: null },
      ],
      tags: [],
    });
  }
  if (detailMatch && m === "PATCH") {
    const id = Number(detailMatch[1]);
    const base = [...DAY_TASKS, ...OVERDUE].find((t) => t.id === id) ?? DAY_TASKS[0];
    const patch = JSON.parse(String(init?.body ?? "{}"));
    const reminders = Array.isArray(patch.reminders) ? patch.reminders : [];
    return json({
      task: {
        ...base,
        ...patch,
        has_reminders: reminders.length > 0,
        checkitems: [],
        reminders,
        subtasks: [],
        tags: [],
      },
      next_task: null,
    });
  }
  if (url.includes("/api/tasks")) {
    if (url.includes("scope=overdue")) return json(OVERDUE);
    if (url.includes("on_date=") || url.includes("from=") || url.includes("scope=")) return json(DAY_TASKS);
    return json(DAY_TASKS);
  }
  if (m !== "GET") return json({ ok: true }); // мутации — заглушка
  return orig(input as RequestInfo, init);
}) as typeof window.fetch;

createRoot(document.getElementById("root")!).render(
  <StrictMode><ErrorBoundary><App /></ErrorBoundary></StrictMode>,
);
