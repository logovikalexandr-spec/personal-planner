import "./theme.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ListView } from "./components/ListView";
import { ErrorBoundary } from "./components/ErrorBoundary";
import type { Project, Task } from "./types";

// ── Превью «Чьи задачи» (11.10, ALEX): значок «ALEX» в строке и «Все · Мои · ALEX» над списком проекта ──
// Утверждённый вид (вариант 2, 12.10): /app/preview-owner-mock.html (&f=mine|alex — фильтр, &none=1 — без задач ALEX).
const q = new URLSearchParams(location.search);
try { localStorage.setItem("planner.ownerFilter", q.get("f") ?? "all"); } catch { /* превью */ }

(window as unknown as { Telegram: unknown }).Telegram = {
  WebApp: {
    initData: "", initDataUnsafe: { user: { id: 1, first_name: "Test" } }, colorScheme: "dark", themeParams: {},
    isExpanded: true, viewportHeight: 844, viewportStableHeight: 844, ready() {}, expand() {}, close() {}, onEvent() {}, offEvent() {},
    MainButton: { show() {}, hide() {}, setText() {}, onClick() {}, offClick() {} },
    BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} },
    HapticFeedback: { impactOccurred() {}, notificationOccurred() {}, selectionChanged() {} },
    showConfirm(_m: string, cb: (v: boolean) => void) { cb && cb(true); }, showAlert(_m: string, cb: () => void) { cb && cb(); },
    setHeaderColor() {}, setBackgroundColor() {},
  },
};

const d = (n: number) => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const ALEX = [{ id: 2, name: "AURA", color: "#2DD47A" }];
const PROJECTS: Project[] = [
  { id: 25, name: "AI-система апгрейд", slug: "ai", is_inbox: false, parent_id: null, open_count: 6, color: "#5B8DEF", icon: null, pinned: false, order_index: 0 },
];
const t = (id: number, title: string, extra: Partial<Task> = {}): Task =>
  ({ id, title, status: "todo", priority: "none", project_id: 25, due_date: null, due_time: null, end_date: null, end_time: null, tags: [], ...extra }) as Task;
const OPEN: Task[] = [
  t(1, "Решить: Ledger — доступ на чтение для ALEX", { priority: "high", due_date: d(0) }),
  t(2, "Проверить вход Google через 7 дней", { priority: "medium", due_date: d(6), tags: ALEX }),
  t(3, "Открыть «Память» на iPhone и спросить Архивариуса", { priority: "medium", due_date: d(1), due_time: "19:00:00" }),
  t(4, "Сводка плана системы для приложения", { tags: ALEX, stage_label: "этап 2", stage_status: "current" }),
  t(5, "Перезагрузить Mac", { priority: "low" }),
  t(6, "Ночной прогон эталонов — разобрать плавающие", { due_date: d(0), due_time: "09:30:00", tags: ALEX }),
];
const DONE: Task[] = [
  t(7, "Опубликовать вход Google (Production)", { status: "done", done_at: new Date().toISOString() }),
  t(8, "Связь подзадач с Planner", { status: "done", done_at: new Date().toISOString(), tags: ALEX }),
];

const json = (v: unknown) => Promise.resolve(new Response(JSON.stringify(v), { status: 200, headers: { "Content-Type": "application/json" } }));
window.fetch = ((input: RequestInfo | URL) => {
  const url = String(typeof input === "string" ? input : (input as Request).url ?? input);
  if (url.includes("/api/projects")) return json(PROJECTS);
  if (url.includes("/api/tasks")) {
    if (url.includes("scope=done")) return json(DONE);
    if (url.includes("scope=cancelled")) return json([]);
    return json(q.get("none") ? OPEN.filter((x) => !x.tags?.length) : OPEN);
  }
  return json({ ok: true });
}) as typeof window.fetch;

createRoot(document.getElementById("root")!).render(
  <StrictMode><ErrorBoundary>
    <ListView active={{ kind: "project", id: 25, title: "AI-система апгрейд" }} reloadKey={0}
      onMenu={() => {}} onInboxChange={() => {}} onOpenTask={() => {}} />
  </ErrorBoundary></StrictMode>,
);
