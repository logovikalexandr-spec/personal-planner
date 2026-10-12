import "./theme.css";
import { createRoot } from "react-dom/client";
import { Today } from "./screens/Today";
import type { Project, Task } from "./types";

// ── Превью «Задачи» (12.10, идеи Александра п. 6): «Сейчас» → «Все · Мне · AURA», пилюля AURA на таймлайне ──
// Три места сегментов живым Today (ownerLook 1|2|3): верхний ряд — сегодня, нижний — другой день (с «Сегодня»).
// /app/preview-today-owner-mock.html  (&f=mine|alex — фильтр, &none=1 — день без задач AURA)
const q = new URLSearchParams(location.search);
try { localStorage.setItem("planner.ownerFilter", q.get("f") ?? "all"); } catch { /* превью */ }

const iso = (n = 0) => { const d = new Date(); d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, "0")}-${`${d.getDate()}`.padStart(2, "0")}`; };
const TODAY = iso();
const AURA = [{ id: 2, name: "AURA", color: "#2DD47A" }] as Task["tags"];
const PROJECTS: Project[] = [
  { id: 1, name: "AI-система", slug: "ai", is_inbox: false, parent_id: null, open_count: 4, color: "#5B8DEF", icon: null, pinned: false, order_index: 0 },
  { id: 2, name: "Здоровье", slug: "health", is_inbox: false, parent_id: null, open_count: 2, color: "#3FB68B", icon: null, pinned: false, order_index: 1 },
];
const t = (id: number, title: string, x: Partial<Task>): Task =>
  ({ id, title, status: "todo", priority: "none", project_id: 1, due_date: TODAY, due_time: null, end_time: null, end_date: null, tags: [], ...x }) as Task;
const ALL: Task[] = [
  t(1, "Сводка почты и календаря на утро", { due_time: "08:00:00", end_time: "08:30:00", tags: AURA }),
  t(2, "Созвон с бухгалтером Линой", { due_time: "09:00:00", end_time: "10:00:00", priority: "high", project_id: 2 }),
  t(3, "Разобрать входящие и подготовить черновики ответов людям", { due_time: "10:00:00", end_time: "11:30:00", tags: AURA, priority: "medium" }),
  t(4, "Тренировка", { due_time: "12:00:00", end_time: "13:00:00", project_id: 2 }),
  t(5, "Проверить вход Google", { due_time: "13:00:00", end_time: "13:15:00", tags: AURA }),
  t(6, "Оплатить аренду", { priority: "high" }),
  t(7, "Стратегия дохода с недвижимости — черновик", { tags: AURA }),
  t(8, "Позвонить маме", { project_id: 2 }),
  t(9, "Ночной прогон эталонов", { status: "done", due_time: "07:00:00", end_time: "07:30:00", tags: AURA }),
];
const tasks = q.get("none") ? ALL.filter((x) => !x.tags?.length) : ALL;

const json = (v: unknown) => Promise.resolve(new Response(JSON.stringify(v), { status: 200, headers: { "Content-Type": "application/json" } }));
window.fetch = ((input: RequestInfo | URL) => {
  const url = String(typeof input === "string" ? input : (input as Request).url ?? input);
  if (url.includes("/api/projects")) return json(PROJECTS);
  if (url.includes("/api/tasks/density")) return json({});
  if (url.includes("scope=overdue")) return json([]);
  if (url.includes("/api/tasks")) return json(tasks); // любой день — тот же набор: превью раскладки шапки
  return json({ ok: true });
}) as typeof window.fetch;

const LOOKS: [1 | 2 | 3, string][] = [[1, "1 · Строкой под датой"], [2, "2 · В строке даты"], [3, "3 · В строке заголовка"]];
const phone = (look: 1 | 2 | 3, day: string | null) => (
  <div data-testid={`look-${look}-${day ? "other" : "today"}`}
    style={{ width: 390, height: 700, background: "var(--bg)", overflow: "hidden", display: "flex", flexDirection: "column", position: "relative", borderRadius: 18 }}>
    <Today reloadKey={0} view="timeline" onViewChange={() => {}} onOpenInbox={() => {}} onQuickAdd={() => {}}
      inboxCount={0} onOpenDrawer={() => {}} ownerLook={look} gotoDay={day ? { iso: day, n: 1 } : null} />
  </div>
);
createRoot(document.getElementById("root")!).render(
  <div style={{ padding: 24 }}>
    {[null, iso(1)].map((day) => (
      <div key={day ?? "today"} style={{ marginBottom: 28 }}>
        <div style={{ fontSize: 15, marginBottom: 10 }}>{day ? "Другой день (есть «Сегодня»)" : "Сегодня (было «Сейчас»)"}</div>
        <div style={{ display: "flex", gap: 24 }}>
          {LOOKS.map(([look, name]) => (
            <div key={look}><div style={{ fontSize: 14, fontWeight: 600, margin: "0 0 8px 4px" }}>{name}</div>{phone(look, day)}</div>
          ))}
        </div>
      </div>
    ))}
  </div>,
);
