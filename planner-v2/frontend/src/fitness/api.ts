import { ApiError } from "../api";
import { authHeaders } from "../lib/auth";

// API экранов «Тренер и питание» (18.10): тренировка по программе, итог с письмом AURA, питание с фото, % цели кодом.
// Экраны получают FitApi, а не fetch: в приложении — httpApi(цель), на стенде — mockApi из мок-данных (компонент = мокап).

export type Dir = "up" | "hold" | "down";
export type Speed = "fast" | "slow";

// ── цель (GET /api/projects/{pid}/goal, services/goal.py) ──
export type GoalPart = {
  id: "weight" | "train" | "food"; word: string; share: number;
  value: number | null; prev: number | null; pts: number; why: string;
};
export type Goal = {
  project_id: number; name: string; date: string; pct: number; prev: number | null; spark: number[];
  milestone: { kg: number; date: string; days: number; left: number | null };
  next: { kg: number; date: string } | null;
  start: { kg: number; date: string };
  now: { kg: number | null; plan: number; date: string; weighed: number };
  forecast: { date: string | null; late_days: number | null; text: string };
  parts: GoalPart[];
  week: { done: number; total: number };
  weeks: string[]; plan: number[]; fact: (number | null)[];
};

// ── тренировка (services/workouts.py _plan, program.prescribe) ──
export type Load = "kg" | "added" | "body" | "none" | "cm";
export type Role = "warmup" | "power" | "strength" | "mass" | "core";
export type PlanEx = {
  te_id: number; exercise_id: number; code: string; role: Role; load: Load; unit: string;
  sets: number; lo: number; hi: number; weight: number | null; step: number; rest_s: number;
  note: string | null; hold: boolean; name: string; why: string | null;
};
export type WarmStep = { name: string; how: string; min: number | null };
export type DayPlan = {
  template: { id: number; name: string }; date: string;
  block: { num: number; name: string; kind: string; week: number; label: string } | null;
  factor: number; factor_why: string; last: { date: string; template_id: number } | null;
  too_soon: boolean; warmup: WarmStep[]; exercises: PlanEx[]; session_id?: number | null;
};
export type SetOut = {
  id?: number; exercise_id: number; set_index: number; weight: number; reps: number; rpe: number | null;
  is_warmup: boolean; done: boolean; note?: string | null; speed?: Speed | null; done_at?: string | null;
};
export type SetIn = Omit<SetOut, "id" | "done_at">;
export type ChangeItem = {
  te_id: number; exercise_id: number; code: string; name: string; from: number | null; to: number | null;
  unit: string; dir: Dir; why: string;
};
export type Best = { exercise_id: number; name: string; weight: number; reps: number; prev: number; unit: string };
export type Session = {
  id: number; project_id: number; template_id: number | null; date: string; coach_note: string | null;
  duration_minutes: number | null; completed: boolean; sets: SetOut[]; plan: DayPlan | null;
  changes: { items: ChangeItem[]; records: Best[] } | null; completed_at: string | null; auto_closed: boolean;
  rest: { since: string; rest_s: number; exercise_id: number } | null;
  server_now: string | null; created_at: string | null; aura_at: string | null;
};

// ── питание (routes/nutrition.py, решения/2026-10-18-питание-фото-aura.md) ──
/** Продукт снимка: g — граммы сейчас, b — что увидела AURA [г, ккал, Б, Ж, У] (база пересчёта). */
export type MealItem = { n: string; g: number; kcal: number; p: number; f: number; c: number; b?: number[] };
export type MealOut = {
  id: number; order_index: number; time: string | null; name: string;
  status: "planned" | "done" | "waiting" | string;
  kcal: number; protein: number; fat: number; carb: number; items: MealItem[];
  source: "plan" | "photo" | "manual" | string; has_photo: boolean; taken_at: string | null;
  plan_id: number | null; extra: boolean; checked: boolean; seen_at: string | null; seen_by: string | null;
  slot: string; dish: string; closed: boolean; created_at: string | null;
};
export type Day = {
  date: string; target: { kcal: number; protein: number; fat: number; carb: number };
  meals: MealOut[]; totals: { kcal: number; protein: number; fat: number; carb: number };
  in_norm: boolean; aura_at: string | null;
};
export type Manual = { as_plan: boolean; name?: string; kcal?: number; protein?: number; fat?: number; carb?: number };

export interface FitApi {
  /** % цели; нет вехи по весу или программы — null. */
  goal(): Promise<Goal | null>;
  /** Что сегодня по программе (или выбранная тренировка); программы нет — null. */
  next(on: string, templateId?: number): Promise<DayPlan | null>;
  sessions(): Promise<Session[]>;
  session(id: number): Promise<Session>;
  start(on: string, templateId: number): Promise<Session>;
  sets(id: number, sets: SetIn[]): Promise<Session>;
  complete(id: number, minutes: number | null): Promise<Session>;
  day(on: string): Promise<Day>;
  photo(on: string, file: Blob, takenAt: Date, planId?: number): Promise<MealOut>;
  /** Снимок под заголовками API — blob-адрес (ключ в адрес не кладётся, урок F043). */
  photoUrl(mealId: number): Promise<string>;
  tie(mealId: number, extra: boolean): Promise<MealOut>;
  grams(mealId: number, items: { n: string; g: number }[], checked: boolean): Promise<MealOut>;
  manual(mealId: number, body: Manual): Promise<MealOut>;
  remove(mealId: number): Promise<void>;
}

async function call<T>(path: string, init?: RequestInit, json = true): Promise<T> {
  const headers: Record<string, string> = { ...authHeaders() };
  if (json && init?.body) headers["Content-Type"] = "application/json";
  const r = await fetch(path, { ...init, headers: { ...headers, ...(init?.headers as Record<string, string> ?? {}) } });
  if (!r.ok) throw new ApiError(r.status, path);
  return (r.status === 204 ? undefined : await r.json()) as T;
}

const nullOn404 = <T,>(p: Promise<T>): Promise<T | null> =>
  p.catch((e) => { if (e instanceof ApiError && e.status === 404) return null; throw e; });

const photos = new Map<number, Promise<string>>();

export function httpApi(pid: number): FitApi {
  const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body) });
  return {
    goal: () => nullOn404(call<Goal>(`/api/projects/${pid}/goal`)),
    next: (on, templateId) => nullOn404(call<DayPlan>(
      `/api/projects/${pid}/workouts/next?on=${on}${templateId ? `&template_id=${templateId}` : ""}`)),
    sessions: () => call<Session[]>(`/api/projects/${pid}/workouts`),
    session: (id) => call<Session>(`/api/workouts/${id}`),
    start: (on, templateId) => call<Session>(`/api/projects/${pid}/workouts/start`, post({ date: on, template_id: templateId })),
    sets: (id, sets) => call<Session>(`/api/workouts/${id}/sets`, { method: "PUT", body: JSON.stringify({ sets }) }),
    complete: (id, minutes) => call<Session>(`/api/workouts/${id}/complete`, post({ duration_minutes: minutes })),
    day: (on) => call<Day>(`/api/projects/${pid}/nutrition/day/${on}`),
    photo: (on, file, takenAt, planId) => {
      const fd = new FormData();
      fd.append("file", file, "photo.jpg");
      fd.append("taken_at", takenAt.toISOString());
      if (planId != null) fd.append("plan_id", String(planId));
      return call<MealOut>(`/api/projects/${pid}/nutrition/day/${on}/photo`, { method: "POST", body: fd }, false);
    },
    photoUrl: (id) => {
      let p = photos.get(id);
      if (!p) {
        p = fetch(`/api/meals/${id}/photo`, { headers: { ...authHeaders() } }).then(async (r) => {
          if (!r.ok) throw new ApiError(r.status, `/api/meals/${id}/photo`);
          return URL.createObjectURL(await r.blob());
        });
        p.catch(() => photos.delete(id)); // не вышло — следующий показ спросит снова
        photos.set(id, p);
      }
      return p;
    },
    tie: (id, extra) => call<MealOut>(`/api/meals/${id}/tie`, { method: "PATCH", body: JSON.stringify({ extra }) }),
    grams: (id, items, checked) =>
      call<MealOut>(`/api/meals/${id}/grams`, { method: "PATCH", body: JSON.stringify({ items, checked }) }),
    manual: (id, body) => call<MealOut>(`/api/meals/${id}/manual`, post(body)),
    remove: async (id) => { await call<void>(`/api/meals/${id}`, { method: "DELETE" }); photos.delete(id); },
  };
}

/** Карточка цели в «Целях»: % кода; нет вехи по весу — null, сбой — тоже null (список целей живёт без него). */
export const getGoal = (pid: number) => httpApi(pid).goal().catch(() => null);
