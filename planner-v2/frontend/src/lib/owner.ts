import type { Task } from "../types";

// Владелец задачи (11.10, ALEX): метка «AURA» — задачу делает AURA (её очередь берёт задачи с этой меткой);
// без неё — твоя. Задачи AURA живут в своих проектах — отдельного проекта нет. Видимое имя ALEX → AURA (12.10):
// прежнее имя метки «ALEX» тоже узнаётся (кэш и переход).
export const ALEX_TAGS = ["aura", "alex"];
export const isAlexTask = (t: Task): boolean =>
  (t.tags ?? []).some((g) => ALEX_TAGS.includes(g.name.trim().toLowerCase()));

export type OwnerFilter = "all" | "mine" | "alex";
export const ownerMatch = (t: Task, f: OwnerFilter): boolean => f === "all" || (f === "alex") === isAlexTask(t);

const KEY = "planner.ownerFilter";
export function loadOwnerFilter(): OwnerFilter {
  try {
    const v = localStorage.getItem(KEY);
    return v === "mine" || v === "alex" ? v : "all";
  } catch { return "all"; }
}
/** Счёт открытых по владельцу — для сегментов (закрытые и «не буду делать» не считаются). */
export function ownerCounts(tasks: Task[]): Record<OwnerFilter, number> {
  const open = tasks.filter((t) => t.status !== "done" && t.status !== "wont_do");
  const alex = open.filter(isAlexTask).length;
  return { all: open.length, mine: open.length - alex, alex };
}
export function saveOwnerFilter(f: OwnerFilter) {
  try { localStorage.setItem(KEY, f); } catch { /* приватный режим — фильтр живёт до перезагрузки */ }
}
