import type { ChangeItem, Day, DayPlan, FitApi, Goal, MealItem, MealOut, PlanEx, Role, Session, SetIn } from "./api";
import { FOOD, GOAL, SUMMARY, WARMUP, WORKOUT, type Exercise, type SeenItem } from "./mock";

// Стенд «Тренер и питание»: FitApi из мок-данных в форме ответов сервера — те же экраны, что в приложении
// (компонент = мокап). День стенда — пн 16.11. state: wait — фото и письмо ждут AURA; macoff — Mac выключен;
// net — нет связи; empty — программы, вехи и приёмов нет; load — ответа нет совсем.

export type MockState = "" | "wait" | "macoff" | "net" | "empty" | "load";
export type MockPhase = "run" | "warm" | "speed";

export const STAND = "2026-11-16";
const IMG = "/app/_mock/food/";
const MIN = 60_000;
const at = (hm: string) => new Date(`${STAND}T${hm}:00`).toISOString();
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const iso = (dm: string) => `2026-${dm.slice(3)}-${dm.slice(0, 2)}`; // недели стенда — 19.10 … 31.12

// ── цель ──

function goal(): Goal {
  const g = GOAL;
  const n = (s: string) => Number(s.replace(",", "."));
  return {
    project_id: 23, name: g.name, date: STAND, pct: g.pct, prev: g.prev, spark: g.spark,
    milestone: { kg: g.milestone.kg, date: "2026-12-31", days: g.milestone.days, left: n(g.milestone.left) },
    next: { kg: n(g.next.kg), date: "2027-10-01" },
    start: { kg: n(g.start.kg), date: "2026-10-19" },
    now: { kg: n(g.now.kg), plan: n(g.now.plan), date: STAND, weighed: 6 },
    forecast: { date: "2027-01-24", late_days: 24, text: g.forecast.late },
    parts: g.parts.map((p) => ({ id: p.id as "weight", word: p.word, share: p.share, value: p.value, prev: p.prev, pts: n(p.pts), why: p.why })),
    week: SUMMARY.week,
    weeks: g.weeks.map(iso), plan: g.plan, fact: g.weeks.map((_, i) => g.fact[i] ?? null),
  };
}

// ── тренировка ──

const ROLE: Record<string, Role> = { A: "power", B: "strength", C: "mass", D: "core" };
const REST: Record<Role, number> = { warmup: 0, power: 120, strength: 180, mass: 90, core: 90 };

function planEx(e: Exercise, i: number): PlanEx {
  const [sets, reps] = e.scheme.split(" × ");
  const [lo, hi = lo] = reps.split("–").map(Number);
  const kg = /^([\d,]+) кг$/.exec(e.target);
  const role = ROLE[e.code[0]] ?? "mass";
  return {
    te_id: 100 + i, exercise_id: 10 + i, code: e.code, role, load: kg ? "kg" : "body", unit: kg ? "кг" : "",
    sets: Number(sets), lo, hi, weight: kg ? Number(kg[1].replace(",", ".")) : null, step: e.step ?? 2.5,
    rest_s: REST[role], note: null, hold: false, name: e.name, why: i === 1 ? WORKOUT.why : null,
  };
}

const EX = WORKOUT.exercises.map(planEx);

function dayPlan(sessionId: number | null): DayPlan {
  return {
    template: { id: 2, name: WORKOUT.title }, date: STAND,
    block: { num: 2, name: "Сила", kind: "strength", week: 1, label: WORKOUT.block },
    factor: 1, factor_why: "", last: { date: "2026-11-13", template_id: 1 }, too_soon: false,
    warmup: WARMUP.map((w) => ({ name: w.name, how: w.how, min: w.min })), exercises: EX, session_id: sessionId,
  };
}

const set = (k: number, i: number, o: Partial<SetIn> = {}): SetIn => ({
  exercise_id: EX[k].exercise_id, set_index: i, weight: EX[k].weight ?? 0, reps: EX[k].lo,
  rpe: EX[k].role === "power" ? null : 8, is_warmup: false, done: true, speed: EX[k].role === "power" ? "fast" : null, ...o,
});

function session(phase: MockPhase, state: MockState): Session | null {
  if (phase === "warm") return null;
  const speed = phase === "speed";
  const sets = speed ? [set(0, 0)] : [...[0, 1, 2, 3].map((i) => set(0, i)), set(1, 0), set(1, 1)];
  const k = speed ? 0 : 1;
  return {
    id: 7, project_id: 23, template_id: 2, date: STAND, coach_note: null, duration_minutes: null, completed: false,
    sets: sets.map((s) => ({ ...s, done_at: ago(MIN) })), plan: dayPlan(7), changes: null, completed_at: null, auto_closed: false,
    rest: { since: ago(speed ? 15_000 : 46_000), rest_s: EX[k].rest_s, exercise_id: EX[k].exercise_id },
    server_now: new Date().toISOString(), created_at: ago((speed ? 12 : 34) * MIN), aura_at: auraAt(state),
  };
}

const auraAt = (state: MockState) => (state === "macoff" ? ago(3 * 60 * MIN) : ago(2 * MIN));
const num = (s: string) => Number(s.replace(",", "."));

/** Итог тренировки стенда: все подходы по плану, новые веса кодом, письмо AURA (wait и macoff — письма ещё нет). */
export function summary(state: MockState = ""): Session {
  const sets = EX.flatMap((e, k) => Array.from({ length: e.sets }, (_, i) => set(k, i)));
  const items: ChangeItem[] = SUMMARY.changes.map((c) => {
    const e = EX.find((x) => x.name.startsWith(c.name.slice(0, 10))) ?? EX[0];
    return { te_id: e.te_id, exercise_id: e.exercise_id, code: e.code, name: c.name, from: num(c.from), to: num(c.to), unit: c.unit, dir: c.dir, why: c.why };
  });
  return {
    id: 7, project_id: 23, template_id: 2, date: STAND,
    coach_note: state === "wait" || state === "macoff" ? null : SUMMARY.aura.join("\n"),
    duration_minutes: SUMMARY.minutes, completed: true, sets: sets.map((s) => ({ ...s, done_at: ago(MIN) })), plan: dayPlan(7),
    changes: { items, records: [{ exercise_id: EX[1].exercise_id, name: "Присед", weight: 85, reps: 4, prev: 80, unit: "кг" }] },
    completed_at: ago(MIN), auto_closed: false, rest: null, server_now: new Date().toISOString(),
    created_at: ago(80 * MIN), aura_at: auraAt(state),
  };
}

// ── питание ──

let seq = 200;
function meal(o: Partial<MealOut> & Pick<MealOut, "name">): MealOut {
  return {
    id: ++seq, order_index: 0, time: null, status: "planned", kcal: 0, protein: 0, fat: 0, carb: 0, items: [],
    source: "plan", has_photo: false, taken_at: null, plan_id: null, extra: false, checked: false, seen_at: null,
    seen_by: null, slot: "", dish: "", closed: false, created_at: null, ...o,
  };
}

const items = (xs: SeenItem[]): MealItem[] => xs.map((x) => ({ n: x.name, g: x.g, kcal: x.kcal, p: x.p, f: x.f, c: x.c, b: [x.g, x.kcal, x.p, x.f, x.c] }));
const PLAN: [string, string, string, number, number, number, number][] = [
  ["08:30", "Завтрак", "Овсянка на ночь", 830, 44, 24, 112],
  ["12:30", "Обед", "Дал из красной чечевицы", 745, 31, 18, 110],
  ...FOOD.meals.filter((m) => m.state === "plan").map((m): [string, string, string, number, number, number, number] => [m.time, m.slot, m.name, m.kcal, m.p, m.f, m.c]),
];

function food(state: MockState): MealOut[] {
  if (state === "empty") return [];
  const plan = PLAN.map(([time, slot, dish, kcal, protein, fat, carb], i) =>
    meal({ order_index: i, time, name: `${slot}: ${dish}`, slot, dish, kcal, protein, fat, carb }));
  const [oats, pasta] = FOOD.meals;
  const shot = (m: typeof oats, planId: number, wait: boolean, checked: boolean) => meal({
    time: m.time, name: m.name, source: "photo", has_photo: true, taken_at: at(m.time), plan_id: planId,
    status: wait ? "waiting" : "done", checked, seen_by: wait ? null : "aura", seen_at: wait ? null : at(m.time),
    created_at: wait ? ago(3 * MIN) : at(m.time), ...(wait ? {} : { kcal: m.kcal, protein: m.p, fat: m.f, carb: m.c, items: items(m.items ?? []) }),
  });
  const wait = state === "wait" || state === "macoff";
  return [...plan, shot(oats, plan[0].id, false, true), shot(pasta, plan[1].id, wait, false)];
}

const IMGS: Record<string, string> = { Овсянка: "oats", Паста: "pasta" };

function dayOut(meals: MealOut[], state: MockState): Day {
  const closed = new Set(meals.filter((m) => m.source !== "plan" && m.plan_id != null && !m.extra && m.status !== "planned").map((m) => m.plan_id));
  const done = meals.filter((m) => m.status === "done");
  const sum = (k: "kcal" | "protein" | "fat" | "carb") => done.reduce((t, m) => t + m[k], 0);
  const t = FOOD.target;
  return {
    date: STAND, target: { kcal: t.kcal, protein: t.p, fat: t.f, carb: t.c },
    meals: meals.map((m) => ({ ...m, closed: closed.has(m.id) })),
    totals: { kcal: sum("kcal"), protein: sum("protein"), fat: sum("fat"), carb: sum("carb") },
    in_norm: false, aura_at: auraAt(state),
  };
}

// ── FitApi стенда ──

export function mockApi({ phase = "run", state = "" }: { phase?: MockPhase; state?: MockState } = {}): FitApi {
  let s = session(phase, state);
  const done: Session[] = [];
  let meals = food(state);
  const blobs = new Map<number, string>();
  const ok = <T,>(v: T): Promise<T> =>
    state === "load" ? new Promise<T>(() => undefined)
      : state === "net" ? Promise.reject(new Error("нет связи"))
      : new Promise<T>((r) => window.setTimeout(() => r(structuredClone(v)), 120));
  const find = (id: number) => {
    const m = meals.find((x) => x.id === id);
    if (!m) throw new Error("нет приёма");
    return m;
  };
  const edit = (id: number, o: Partial<MealOut>) => { const m = { ...find(id), ...o }; meals = meals.map((x) => (x.id === id ? m : x)); return ok(m); };
  const fresh = (x: Session): Session => ({ ...x, server_now: new Date().toISOString() });
  return {
    goal: () => ok(state === "empty" ? null : goal()),
    next: () => ok(state === "empty" ? null : dayPlan(s?.id ?? null)),
    sessions: () => ok(done),
    session: (id) => ok(fresh(done.find((x) => x.id === id) ?? s ?? summary(state))),
    start: () => {
      s ??= { ...summary(state), id: 7, completed: false, sets: [], changes: null, coach_note: null, duration_minutes: null,
        completed_at: null, created_at: new Date().toISOString() };
      return ok(fresh(s));
    },
    sets: (_, sets) => {
      if (!s) throw new Error("нет тренировки");
      const prev = new Map(s.sets.map((x) => [`${x.exercise_id}:${x.set_index}`, x.done_at]));
      const now = new Date().toISOString();
      const out = sets.map((x) => ({ ...x, done_at: prev.get(`${x.exercise_id}:${x.set_index}`) ?? now }));
      const last = [...out].sort((a, b) => (a.done_at ?? "").localeCompare(b.done_at ?? "")).pop();
      const e = last && EX.find((x) => x.exercise_id === last.exercise_id);
      s = { ...s, sets: out, rest: last && e ? { since: last.done_at ?? now, rest_s: e.rest_s, exercise_id: e.exercise_id } : null };
      return ok(fresh(s));
    },
    complete: (_, minutes) => {
      const x = { ...summary(state), sets: s?.sets ?? [], duration_minutes: minutes };
      done.unshift(x);
      s = null;
      return ok(fresh(x));
    },
    day: () => ok(dayOut(meals, state)),
    photo: (_, file, takenAt, planId) => {
      const hm = takenAt.toTimeString().slice(0, 5);
      const m = meal({ time: hm, name: "Фото", source: "photo", has_photo: true, status: "waiting", taken_at: takenAt.toISOString(),
        created_at: new Date().toISOString(), plan_id: planId ?? null, extra: planId == null });
      blobs.set(m.id, URL.createObjectURL(file));
      meals = [...meals, m];
      return ok(m);
    },
    photoUrl: (id) => {
      const b = blobs.get(id);
      if (b) return ok(b);
      const m = meals.find((x) => x.id === id);
      const key = m && Object.keys(IMGS).find((k) => m.name.startsWith(k));
      return key ? ok(`${IMG}${IMGS[key]}.jpg`) : Promise.reject(new Error("нет снимка"));
    },
    tie: (id, extra) => edit(id, { extra }),
    grams: (id, gs, checked) => {
      const m = find(id);
      const its = m.items.map((it) => {
        const g = gs.find((x) => x.n === it.n)?.g ?? it.g;
        const [g0, k0, p0, f0, c0] = it.b ?? [it.g, it.kcal, it.p, it.f, it.c];
        const k = g0 ? g / g0 : 0;
        return { ...it, g, kcal: Math.round(k0 * k), p: Math.round(p0 * k), f: Math.round(f0 * k), c: Math.round(c0 * k) };
      });
      const t = (f: "kcal" | "p" | "f" | "c") => its.reduce((a, x) => a + x[f], 0);
      return edit(id, { items: its, checked, status: "done", kcal: t("kcal"), protein: t("p"), fat: t("f"), carb: t("c") });
    },
    manual: (id, b) => {
      const m = find(id);
      const p = b.as_plan ? meals.find((x) => x.id === m.plan_id) : undefined;
      return edit(id, p ? { status: "done", checked: true, seen_by: "manual", name: p.dish, kcal: p.kcal, protein: p.protein, fat: p.fat, carb: p.carb, items: [] }
        : { status: "done", checked: true, seen_by: "manual", name: b.name || "Записано вручную", kcal: b.kcal ?? 0, protein: b.protein ?? 0, fat: b.fat ?? 0, carb: b.carb ?? 0, items: [] });
    },
    remove: (id) => { meals = meals.filter((x) => x.id !== id); return ok(undefined); },
  };
}
