import type { Task } from "../types";

// Владелец задачи (11.10, ALEX): метка «ALEX» — задачу делает ALEX (его очередь берёт задачи с этой меткой);
// без неё — твоя. Задачи ALEX живут в своих проектах — отдельного проекта нет.
export const ALEX_TAG = "alex";
export const isAlexTask = (t: Task): boolean =>
  (t.tags ?? []).some((g) => g.name.trim().toLowerCase() === ALEX_TAG);

export type OwnerFilter = "all" | "mine" | "alex";
export const ownerMatch = (t: Task, f: OwnerFilter): boolean => f === "all" || (f === "alex") === isAlexTask(t);

const KEY = "planner.ownerFilter";
export function loadOwnerFilter(): OwnerFilter {
  try {
    const v = localStorage.getItem(KEY);
    return v === "mine" || v === "alex" ? v : "all";
  } catch { return "all"; }
}
export function saveOwnerFilter(f: OwnerFilter) {
  try { localStorage.setItem(KEY, f); } catch { /* приватный режим — фильтр живёт до перезагрузки */ }
}
