import type { Day, DayPlan, MealItem, MealOut, PlanEx, Role, SetIn, SetOut, Speed } from "./api";

// Чистые правила экранов «Тренер и питание»: что показать из ответа API. Без React — проверяются тестами (logic.test.ts).

export const fmt = (n: number) => n.toLocaleString("ru-RU", { maximumFractionDigits: 1 });

export function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}

// ── тренировка ──

/** «5 × 4», «3 × 8–10» (hold в плане — вес держится блоком техники, не секунды: program.scheme). */
export function scheme(e: Pick<PlanEx, "sets" | "lo" | "hi">): string {
  const reps = e.lo === e.hi ? `${e.lo}` : `${e.lo}–${e.hi}`;
  return `${e.sets} × ${reps}`;
}

/** Вес можно править шагом: штанга и гантели, отягощение, сантиметры. */
export const weighted = (e: Pick<PlanEx, "load">) => e.load === "kg" || e.load === "added" || e.load === "cm";

/** Цель подхода словом: «85 кг», «+10 кг», «свой вес», «240 см»; веса ещё нет — «подбери вес». */
export function target(e: Pick<PlanEx, "load" | "weight" | "unit">): string {
  if (e.load === "none") return "";
  if (e.load === "body" || (e.load === "added" && !e.weight)) return "свой вес";
  if (e.weight == null) return "подбери вес";
  return e.load === "added" ? `+${fmt(e.weight)} кг` : `${fmt(e.weight)} ${e.unit}`;
}

/** Верх отдыха по программе (тренер/программа.md): A 2–3 мин, B 3–4, C и пресс 1,5–2; низ — rest_s из плана. */
const REST_MAX: Record<Role, number> = { warmup: 0, power: 180, strength: 240, mass: 120, core: 120 };
export const restMax = (e: Pick<PlanEx, "role" | "rest_s">) => Math.max(REST_MAX[e.role] ?? 120, e.rest_s);

/** Запас «сколько ещё мог» ↔ RPE: 3+ → 7, 2 → 8, 1 → 9, отказ → 10. */
export const rpeOf = (rir: number) => 10 - rir;
export const rirOf = (rpe: number | null | undefined) => (rpe == null ? null : Math.max(0, Math.min(3, Math.round(10 - rpe))));

/** Подход на экране; speed — у взрыва (A) вместо запаса. */
export type SetRow = { w: number; r: number; rir: number | null; done: boolean; speed?: Speed };
export type ExState = { sets: SetRow[]; w: number; r: number };

/** Подходы упражнения: записанные с сервера, остальные — из плана дня. */
export function exState(e: PlanEx, saved: SetOut[]): ExState {
  const w0 = weighted(e) ? (e.weight ?? 0) : 0;
  const mine = saved.filter((s) => s.exercise_id === e.exercise_id && !s.is_warmup && s.done)
    .sort((a, b) => a.set_index - b.set_index);
  const n = Math.max(e.sets, mine.length);
  const sets: SetRow[] = Array.from({ length: n }, (_, i) => {
    const s = mine[i];
    return s ? { w: s.weight, r: s.reps, rir: rirOf(s.rpe), done: true, ...(s.speed ? { speed: s.speed } : {}) }
      : { w: w0, r: e.lo, rir: null, done: false };
  });
  const last = mine[mine.length - 1];
  return { sets, w: last?.weight ?? w0, r: e.lo };
}

/** Все отмеченные подходы — для PUT /workouts/{id}/sets (список целиком, время отметки сервер сохраняет). */
export function setsIn(plan: Pick<DayPlan, "exercises">, ex: ExState[]): SetIn[] {
  return plan.exercises.flatMap((e, k) => ex[k].sets.flatMap((s, i): SetIn[] => (s.done ? [{
    exercise_id: e.exercise_id, set_index: i, weight: weighted(e) ? s.w : 0, reps: s.r,
    rpe: s.rir == null ? null : rpeOf(s.rir), is_warmup: false, done: true, speed: s.speed ?? null,
  }] : [])));
}

/** Осталось отдыха, с: от нажатия по часам сервера (skew = сервер − устройство). */
export const restLeft = (since: number, total: number, skew: number, now = Date.now()) =>
  Math.ceil(total - (now + skew - since) / 1000);

/** Короткое имя шага разминки для капсул: первое слово («Дыхание», «Ходьба»). */
export const short = (name: string) => name.split(/[\s,]/)[0];

// ── даты ──

const iso = (s: string) => new Date(`${s.slice(0, 10)}T12:00:00`);

/** «31.12»; дальше полугода — «10.2027». */
export function dm(s: string, from?: string): string {
  const d = iso(s);
  const far = from ? Math.abs(d.getTime() - iso(from).getTime()) > 183 * 864e5 : false;
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return far ? `${mm}.${d.getFullYear()}` : `${String(d.getDate()).padStart(2, "0")}.${mm}`;
}

/** «пн 16.11». */
export function dayShort(s: string): string {
  const d = iso(s);
  return `${d.toLocaleDateString("ru-RU", { weekday: "short" })} ${dm(s)}`;
}

/** «Пн, 16 нояб.» — шапка питания. */
export function dayTitle(s: string): string {
  const t = iso(s).toLocaleDateString("ru-RU", { weekday: "short", day: "numeric", month: "short" });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export const hhmm = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }) : "";

// ── AURA на Mac ──

const MIN = 60_000;
/** Mac забирает очередь раз в 4 мин; молчит дольше 10 мин — выключен (services/aura.py). */
export const macOnline = (auraAt: string | null | undefined, now = Date.now()) =>
  !!auraAt && now - Date.parse(auraAt) < 10 * MIN;

/** Что сказать про фото, которое ждёт AURA: Mac выключен, разбирает, не разобрала с первого раза, не разобрала. */
export function waitText(m: Pick<MealOut, "created_at" | "taken_at">, auraAt: string | null, now = Date.now()): string {
  if (!macOnline(auraAt, now)) return "Mac сейчас выключен. AURA разберёт фото, когда он включится, и пришлёт граммы сюда.";
  const at = Date.parse(m.created_at ?? m.taken_at ?? "") || now;
  const age = now - at;
  if (age < 10 * MIN) return "AURA разбирает фото: граммы придут сюда через минуту или две.";
  if (age < 90 * MIN) return "AURA не разобрала фото с первого раза и попробует ещё. Можно не ждать и записать вручную.";
  return "AURA не разобрала это фото. Запиши вручную: как в плане или своими числами.";
}

/** Письмо после тренировки ещё не пришло. */
export const letterWait = (auraAt: string | null, now = Date.now()) =>
  macOnline(auraAt, now)
    ? "AURA пишет разбор. Письмо придёт сюда и в Telegram через пару минут."
    : "Mac сейчас выключен. AURA напишет разбор, когда он включится: письмо придёт сюда и в Telegram. Веса на следующий раз уже поставлены.";

// ── питание ──

/** Продукт для ползунка: база — что увидела AURA (b), g — граммы сейчас; max — с запасом вдвое. */
export type SeenItem = { name: string; g: number; base: number; max: number; kcal: number; p: number; f: number; c: number };

export function seenItems(items: MealItem[]): SeenItem[] {
  return items.map((it) => {
    const [g0, k0, p0, f0, c0] = it.b ?? [it.g, it.kcal, it.p, it.f, it.c];
    const max = Math.max(50, Math.ceil((Math.max(g0 * 2, it.g * 1.5)) / 50) * 50);
    return { name: it.n, g: it.g, base: g0, max, kcal: k0, p: p0, f: f0, c: c0 };
  });
}

export function scale(it: SeenItem, g: number) {
  const m = it.base ? g / it.base : 0;
  return { kcal: Math.round(it.kcal * m), p: Math.round(it.p * m), f: Math.round(it.f * m), c: Math.round(it.c * m) };
}

export type PlanRef = { id: number; slot: string; time: string; name: string; kcal: number; p: number };
export type Card = {
  id: number; time: string; slot: string; name: string; kcal: number; p: number; f: number; c: number;
  state: "ok" | "seen" | "wait"; photo: boolean; items: SeenItem[]; editable: boolean;
  plan?: PlanRef; extra: boolean; meal: MealOut;
};

const planRef = (m: MealOut): PlanRef =>
  ({ id: m.id, slot: m.slot || m.name, time: m.time ?? "", name: m.dish || m.name, kcal: m.kcal, p: m.protein });

/** День ленты: съеденное (снимки, ручные записи, отмеченные по плану) и «дальше по плану» — места без снимка. */
export function dayCards(day: Pick<Day, "meals">): { eaten: Card[]; plan: PlanRef[] } {
  const byId = new Map(day.meals.map((m) => [m.id, m]));
  const eaten = day.meals
    .filter((m) => m.source !== "plan" || m.status === "done")
    .map((m): Card => {
      const pm = m.plan_id != null ? byId.get(m.plan_id) : undefined;
      const items = seenItems(m.items ?? []);
      return {
        id: m.id, time: m.time || hhmm(m.taken_at), slot: m.source === "plan" ? (m.slot || m.name) : pm?.slot || "Сверх плана",
        name: m.source === "plan" ? (m.dish || m.name) : m.name, kcal: m.kcal, p: m.protein, f: m.fat, c: m.carb,
        state: m.status === "waiting" ? "wait" : m.checked || m.source === "plan" ? "ok" : "seen",
        photo: m.has_photo, items, editable: m.status === "done" && items.length > 0 && (m.items ?? []).every((i) => i.b),
        plan: pm ? planRef(pm) : undefined, extra: m.source !== "plan" && (m.extra || !pm), meal: m,
      };
    })
    .sort((a, b) => a.time.localeCompare(b.time));
  const plan = day.meals
    .filter((m) => m.source === "plan" && m.status === "planned" && !m.closed)
    .map(planRef)
    .sort((a, b) => a.time.localeCompare(b.time));
  return { eaten, plan };
}

// ── цель ──

/** Шкала графика веса: полкило запаса вокруг данных, сетка — чётные килограммы (на широкой шкале — через 4). */
export function chartRange(values: number[]) {
  const lo = Math.floor((Math.min(...values) - 0.3) * 2) / 2;
  const hi = Math.ceil((Math.max(...values) + 0.3) * 2) / 2;
  const every = hi - lo > 12 ? 4 : 2;
  const grid: number[] = [];
  for (let v = Math.ceil(lo); v <= Math.floor(hi); v++) if (v % every === 0) grid.push(v);
  return { lo, hi, grid };
}
