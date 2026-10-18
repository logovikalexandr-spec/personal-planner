import "./theme.css";
import "./skins/aura.css";
import "./fitness/fitness.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { NDay, NWeekDay } from "./api";
import { Nutrition } from "./components/Nutrition";
import { WorkoutLog, type WorkoutApi, type WSession, type WTemplate } from "./components/WorkoutLog";
import { applySkinFromUrl } from "./lib/skin";

// Стенд главных «Тренировок» и «Питания» (выбор 19.10: вид 2 и вид 3): живые WorkoutLog и Nutrition в оверлее «Целей» на
// мок-данных (компонент = мокап). /app/preview-main-mock.html?skin=2&page=workouts|food[&state=empty]
// Даты — от «сегодня» стенда: тренировки и меню недели раскладываются от её понедельника. state=empty — ничего не
// отмечено и истории нет.
applySkinFromUrl();

const q = new URLSearchParams(location.search);
const page = q.get("page") ?? "workouts";
const empty = q.get("state") === "empty";

const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const now = new Date();
const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
const shift = (days: number) => isoOf(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + days));
const back = () => undefined;

/* ── тренировки: программа тренера A/B/C и история с августа ── */
const ex = (n: number, base: number) =>
  Array.from({ length: n }, (_, i) => ({ exercise_id: base + i, target_sets: 3, rep_low: 6, rep_high: 10 }));
const templates: WTemplate[] = [
  { id: 1, name: "Низ · Сила (A)", exercises: ex(13, 100) },
  { id: 2, name: "Верх · Сила (B)", exercises: ex(13, 200) },
  { id: 3, name: "Мощность (C)", exercises: ex(15, 300) },
];
const NOTE: Record<number, string> = {
  0: "Присед +2,5 кг к прошлой неделе. На последнем подходе держи спину — RIR 1, не ноль.",
  [-3]: "Прыжки выше, чем в сентябре. В толчке на следующей неделе добавим 2,5 кг.",
  [-12]: "Жим просел на третьем подходе — сон 5 часов. Вес оставляем.",
  [-31]: "Неделя закрыта целиком — так и держим.",
};
const PLAN: [number, number, number, number][] = [
  [0, 0, 33, 72],
  [-7, 0, 33, 70], [-5, 1, 31, 66], [-3, 2, 34, 61],
  [-14, 0, 32, 74], [-12, 1, 29, 63],
  [-21, 0, 33, 71], [-19, 1, 31, 68], [-17, 2, 33, 60],
  [-28, 0, 30, 69], [-24, 2, 32, 58],
  [-35, 0, 31, 73], [-33, 1, 30, 65], [-31, 2, 34, 62],
  [-42, 1, 28, 64],
  [-49, 0, 30, 70], [-47, 1, 29, 67], [-45, 2, 31, 59],
  [-56, 0, 28, 75], [-54, 2, 30, 61],
];
const sessions: WSession[] = empty ? [] : PLAN.map(([d, t, sets, min], i) => ({
  id: 500 + i, date: shift(d), template_name: templates[t].name, duration_minutes: min, set_count: sets,
  review_note: null, coach_note: NOTE[d] ?? null,
}));
const workoutApi: WorkoutApi = {
  getTemplates: async () => templates,
  getExercises: async () => templates.flatMap((t) => t.exercises.map((e) => ({ id: e.exercise_id, name: `Упражнение ${e.exercise_id}`, muscle_group: "" }))),
  getWorkouts: async () => sessions,
  getWorkoutSets: async () => [],
  getHistory: async () => [],
  lastSets: async () => [],
  completeSession: async () => ({ coach_note: "" }),
};

/* ── питание: меню тренера на 3 250 ккал; пн — всё съедено, вт — без последнего, сегодня — три первых: завтрак и обед
   сняты на фото (обед ждёт проверки граммов), перекус отмечен по плану ── */
const target = { kcal: 3250, protein: 185, fat: 80, carb: 445 };
const MENU: [string, string, string, number, number, number, number][] = [
  ["08:00", "Завтрак", "Овсянка с бананом", 650, 35, 18, 85],
  ["11:00", "Перекус", "Творог с мёдом", 400, 25, 12, 48],
  ["14:00", "Обед", "Паста с тунцом", 750, 45, 20, 95],
  ["17:00", "Гейнер", "Гейнер на молоке", 700, 40, 10, 112],
  ["20:00", "Ужин", "Чили с рисом", 500, 30, 14, 62],
  ["22:00", "Перед сном", "Скир с ягодами", 250, 10, 6, 43],
];
// снимки сегодняшнего дня: к какому приёму плана, что увидела AURA, проверено ли
const SHOTS: [number, string, string, number, number, number, number, boolean, string][] = [
  [0, "08:12", "Овсянка на ночь с бананом и черникой", 820, 42, 24, 110, true, "oats.jpg"],
  [2, "14:05", "Паста с тунцом в томате", 795, 54, 20, 98, false, "pasta.jpg"],
];
const PHOTO: Record<number, string> = {};
const today = isoOf(now);
function doneCount(iso: string): number {
  if (empty || iso > today) return 0;
  if (iso === today) return 3;
  return iso === shift(1) ? 5 : 6;
}
// ответ /nutrition/day — как у сервера (поля плана и фото экран дня читает и на главной)
const meal = (o: Record<string, unknown>) => ({
  items: [], source: "plan", has_photo: false, taken_at: null, plan_id: null, extra: false, checked: false,
  seen_at: null, seen_by: null, closed: false, created_at: null, ...o,
});
function dayOf(iso: string): NDay {
  const n = doneCount(iso);
  const base = Number(iso.replace(/-/g, "")) * 10;
  const shots = iso === today && !empty ? SHOTS : [];
  const plan = MENU.map(([time, slot, dish, kcal, protein, fat, carb], i) => meal({
    id: base + i, order_index: i, time, name: slot, slot, dish, kcal, protein, fat, carb,
    status: i < n && !shots.some((x) => x[0] === i) ? "done" : "planned", closed: shots.some((x) => x[0] === i),
  }));
  const photos = shots.map(([at, time, name, kcal, protein, fat, carb, checked, file], j) => {
    PHOTO[base + 7 + j] = file;
    return meal({
      id: base + 7 + j, order_index: 10 + j, time, name, slot: "", dish: "", kcal, protein, fat, carb, status: "done",
      source: "photo", has_photo: true, plan_id: base + at, checked, taken_at: `${iso}T${time}:00`,
    });
  });
  return { date: iso, target, meals: [...plan, ...photos] as unknown as NDay["meals"] };
}
function weekOf(mon: string): NWeekDay[] {
  const m = new Date(mon + "T00:00:00");
  return Array.from({ length: 7 }, (_, i) => {
    const d = dayOf(isoOf(new Date(m.getFullYear(), m.getMonth(), m.getDate() + i)));
    const done = d.meals.filter((x) => x.status === "done");
    const sum = (k: "kcal" | "protein" | "fat" | "carb") => done.reduce((a, x) => a + x[k], 0);
    return { date: d.date, kcal: sum("kcal"), protein: sum("protein"), fat: sum("fat"), carb: sum("carb"), done: done.length, total: d.meals.length };
  });
}
const realFetch = window.fetch.bind(window);
const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
window.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const day = url.match(/\/nutrition\/day\/(\d{4}-\d{2}-\d{2})/);
  if (day) return json(dayOf(day[1]));
  const week = url.match(/\/nutrition\/week\/(\d{4}-\d{2}-\d{2})/);
  if (week) return json(weekOf(week[1]));
  const photo = url.match(/\/api\/meals\/(\d+)\/photo/);
  if (photo && PHOTO[Number(photo[1])]) return realFetch(`/app/_mock/food/${PHOTO[Number(photo[1])]}`);
  return realFetch(input, init);
};

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <div className="wl-overlay" data-testid={page === "food" ? "nutrition-overlay" : "workout-overlay"}>
      {page === "food"
        ? <Nutrition goalId={1} goalName="Набор массы" onBack={back} onOpenDay={(iso) => console.log("open day", iso)} />
        : <WorkoutLog goalId={1} goalName="Набор массы" onBack={back} api={workoutApi} onStart={(t) => console.log("start", t.name)} />}
    </div>
  </StrictMode>,
);
