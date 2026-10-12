import "./theme.css";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ListView } from "./components/ListView";
import { BottomTabs } from "./components/BottomTabs";
import { Fab } from "./components/Fab";
import { DoneUndoToast, type UndoLook } from "./components/DoneUndoToast";
import { ErrorBoundary } from "./components/ErrorBoundary";
import type { Project, Task } from "./types";

// ── Превью «Выполнено · Отменить» (12.10, идеи Александра п. 6: «случайный клик — всё улетело? Пауза отправки
// выполненной задачи — 1 минута») ── три вида рядом на живом ListView и настоящем пути patchTask → lib/doneUndo:
// галочка в любом телефоне — тост во всех трёх; «Отменить» — задача снова открыта; PATCH на сервер — через минуту,
// строкой внизу. /app/preview-undo-mock.html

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
const PROJECTS: Project[] = [
  { id: 25, name: "Финансы", slug: "fin", is_inbox: false, parent_id: null, open_count: 5, color: "#5B8DEF", icon: null, pinned: false, order_index: 0 },
];
const t = (id: number, title: string, extra: Partial<Task> = {}): Task =>
  ({ id, title, status: "todo", priority: "none", project_id: 25, due_date: null, due_time: null, end_date: null, end_time: null, tags: [], ...extra }) as Task;
const OPEN: Task[] = [
  t(1, "Штраф из Германии оплатить", { priority: "high", due_date: d(0), due_time: "16:00:00" }),
  t(2, "Посчитать финансы", { priority: "high", due_date: d(1), due_time: "13:00:00" }),
  t(3, "Написать по продаже сайта", { priority: "medium", due_date: d(2) }),
  t(4, "Созвон с Люком", { priority: "medium", due_date: d(3), due_time: "10:00:00" }),
  t(5, "Отправить предсудебное письмо", { priority: "low", due_date: d(3) }),
];

const sent: string[] = [];
const ping = () => window.dispatchEvent(new Event("undo-preview:sent"));
const json = (v: unknown) => Promise.resolve(new Response(JSON.stringify(v), { status: 200, headers: { "Content-Type": "application/json" } }));
window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(typeof input === "string" ? input : (input as Request).url ?? input);
  if (init?.method === "PATCH") {
    const id = Number(url.split("/").pop());
    sent.push(`${new Date().toLocaleTimeString("ru-RU")} — на сервер ушло «выполнено»: ${OPEN.find((x) => x.id === id)?.title ?? id}`);
    ping();
    return json({ task: { ...OPEN.find((x) => x.id === id), status: "done" } });
  }
  if (url.includes("/api/projects")) return json(PROJECTS);
  if (url.includes("/api/tasks")) return url.includes("scope=") && !url.includes("scope=all") ? json([]) : json(OPEN);
  return json({ ok: true });
}) as typeof window.fetch;

const LOOKS: Array<[UndoLook, string, string]> = [
  [1, "1 · Строка", "галочка, что выполнено, секунды числом"],
  [2, "2 · Полоса", "без чисел — полоса времени тает снизу"],
  [3, "3 · Кольцо", "кольцо таймера с секундами, «Отменить» чипом"],
];

function Log() {
  const [, set] = useState(0);
  useEffect(() => { const h = () => set((n) => n + 1); window.addEventListener("undo-preview:sent", h); return () => window.removeEventListener("undo-preview:sent", h); }, []);
  return (
    <div style={{ color: "#8a8b91", font: "13px var(--font-mono)", padding: "16px 0 0", minHeight: 40 }}>
      {sent.length ? sent.map((s, i) => <div key={i}>{s}</div>) : "Ничего не ушло: «выполнено» уходит через минуту или когда сворачиваешь приложение."}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode><ErrorBoundary>
    <div style={{ padding: 24, fontFamily: "var(--font)", color: "#f4f4f5" }}>
      <div style={{ fontSize: 15, marginBottom: 16, maxWidth: 1230, lineHeight: 1.45 }}>
        Отметь задачу выполненной в любом телефоне — внизу появится «Отменить» во всех трёх видах. Минута на передумать:
        «Отменить» — задача снова открыта, на сервер ничего не ушло. Отметь сразу две подряд — одно «Отменить» на последнюю.
      </div>
      <div style={{ display: "flex", gap: 24, alignItems: "flex-start" }}>
        {LOOKS.map(([look, name, about]) => (
          <div key={look}>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>{name}</div>
            <div style={{ color: "#8a8b91", fontSize: 13, marginBottom: 10 }}>{about}</div>
            {/* transform — рамка становится опорой для position: fixed: тост, [+] и таб-бар живут внутри телефона */}
            <div data-testid={`phone-${look}`} style={{ width: 390, height: 844, background: "var(--bg)", overflow: "auto", position: "relative", transform: "translateZ(0)", borderRadius: 28 }}>
              <ListView active={{ kind: "project", id: 25, title: "Финансы" }} reloadKey={0}
                onMenu={() => {}} onInboxChange={() => {}} onOpenTask={() => {}} />
              <Fab onAdd={() => {}} />
              <BottomTabs active="today" onChange={() => {}} />
              <DoneUndoToast look={look} />
            </div>
          </div>
        ))}
      </div>
      <Log />
    </div>
  </ErrorBoundary></StrictMode>,
);
