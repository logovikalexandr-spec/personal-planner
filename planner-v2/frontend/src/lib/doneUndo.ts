import { useEffect, useRef, useSyncExternalStore } from "react";
import { taskStatusOutbox } from "./taskStatusOutbox";

// «Выполнено» — с минутой на «Отменить» (Александр 12.10: «Как засчитывается выполнение: случайный клик — всё улетело?
// Пауза отправки выполненной задачи — 1 минута»). Галочка видна сразу (overlay outbox), на сервер — через минуту;
// свернул или закрыл приложение — уходит сразу, чтобы ALEX, напоминания и бот видели правду. Снял галочку до отправки —
// на сервер ничего не идёт.
export const DONE_DELAY_MS = 60_000;
export const TASK_STATUS_EVENT = "planner:task-status";
const BATCH_MS = 400;      // «Выполнить» пачкой (выбор, свайп) — одно «Отменить» на всех
const RETRY_MS = 15_000;   // сеть не ответила — повтор, без частого стука

type Sender = (taskId: number, status: string) => Promise<unknown>;
export interface DoneMeta { title?: string; prev?: string }
export interface UndoItem { id: number; title?: string; prev: string }
export interface UndoBatch { key: number; items: UndoItem[]; started: number; until: number }

let batch: UndoBatch | null = null;
let seq = 0;
let sender: Sender | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function configureDone(send: Sender): void {
  sender = send;
}

function arm(now = Date.now()): void {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
  const next = taskStatusOutbox.nextAt();
  if (next !== null) timer = setTimeout(() => { void commit(); }, next > now ? next - now : RETRY_MS);
}

/** Отправить «выполнено», чьё время пришло (all — всё сразу: уход из приложения). → сколько ушло. */
export async function commit(all = false): Promise<number> {
  const sent = sender ? await taskStatusOutbox.flush(sender, { all }) : 0;
  const left = new Set(taskStatusOutbox.pending().filter((p) => p.at !== undefined).map((p) => p.taskId));
  if (batch && (Date.now() >= batch.until || !batch.items.some((i) => left.has(i.id)))) {
    batch = null;
    emit();
  }
  arm();
  return sent;
}

/** Задача выполнена — отправка через DONE_DELAY_MS, до этого «Отменить». */
export function doneLater(id: number, meta?: DoneMeta): Promise<null> {
  const now = Date.now();
  const prev = meta?.prev && meta.prev !== "done" ? meta.prev : "todo";
  taskStatusOutbox.defer(id, "done", now + DONE_DELAY_MS, prev);
  const item: UndoItem = { id, title: meta?.title, prev };
  batch = batch && now - batch.started < BATCH_MS
    ? { ...batch, items: [...batch.items.filter((i) => i.id !== id), item], until: now + DONE_DELAY_MS }
    : { key: ++seq, items: [item], started: now, until: now + DONE_DELAY_MS };
  emit();
  arm(now);
  return Promise.resolve(null);
}

/** Снял галочку, пока «выполнено» не ушло: на сервер ничего → статус до него; null — уже ушло, слать как обычно. */
export function cancelDone(id: number): string | null {
  const hit = taskStatusOutbox.cancel(id);
  if (!hit) return null;
  if (batch?.items.some((i) => i.id === id)) {
    const items = batch.items.filter((i) => i.id !== id);
    batch = items.length ? { ...batch, items } : null;
    emit();
  }
  arm();
  return hit.prev ?? "todo";
}

/** «Отменить» — вся последняя пачка возвращается к прежнему статусу; экраны правят строки на месте. */
export function undoDone(): void {
  if (!batch) return;
  const back = new Map<number, string>();
  for (const i of batch.items) {
    const hit = taskStatusOutbox.cancel(i.id);
    if (hit) back.set(i.id, hit.prev ?? i.prev);
  }
  batch = null;
  emit();
  arm();
  if (back.size) window.dispatchEvent(new CustomEvent(TASK_STATUS_EVENT, { detail: back }));
}

export function useUndoBatch(): UndoBatch | null {
  return useSyncExternalStore(
    (f) => { subs.add(f); return () => { subs.delete(f); }; },
    () => batch,
  );
}

/** Экран со своей копией задач возвращает статус после «Отменить» на месте — без перезагрузки и скачка скролла. */
export function useTaskStatusEvent(apply: (statuses: Map<number, string>) => void): void {
  const ref = useRef(apply);
  ref.current = apply;
  useEffect(() => {
    const h = (e: Event) => ref.current((e as CustomEvent<Map<number, string>>).detail);
    window.addEventListener(TASK_STATUS_EVENT, h);
    return () => window.removeEventListener(TASK_STATUS_EVENT, h);
  }, []);
}

export const withStatus = (statuses: Map<number, string>) =>
  <T extends { id: number; status: string }>(list: T[]): T[] =>
    list.map((t) => (statuses.has(t.id) ? { ...t, status: statuses.get(t.id)! } : t));

/** Свернул или закрыл приложение — всё «выполнено» уходит сразу (keepalive). → снять. */
export function installDoneFlushOnHide(): () => void {
  const onVis = () => { if (document.visibilityState === "hidden") void commit(true); };
  const onHide = () => { void commit(true); };
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("pagehide", onHide);
  return () => {
    document.removeEventListener("visibilitychange", onVis);
    window.removeEventListener("pagehide", onHide);
  };
}

/** Для тестов: сбросить пачку и таймер. */
export function resetDoneForTests(): void {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
  batch = null;
  sender = null;
}
