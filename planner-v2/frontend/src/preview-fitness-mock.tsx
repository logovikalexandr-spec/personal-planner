import "./theme.css";
import "./skins/aura.css";
import "./fitness/fitness.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { applySkinFromUrl } from "./lib/skin";
import { FoodDay } from "./fitness/FoodDay";
import { GoalChance } from "./fitness/GoalChance";
import { WorkoutRun } from "./fitness/WorkoutRun";
import { WorkoutSummary } from "./fitness/WorkoutSummary";

// Стенд «Тренер и питание» (варианты 18.10, метод интерфейса: по 3 варианта картинками → выбор номером → сборка).
// /app/preview-fitness-mock.html?skin=2&screen=workout|summary|food|goal&v=1|2|3 (тренировка, итог и питание — и 4) — живые компоненты с мок-данными
// screen=warm|speed&v=1|2|3 — n5: разминка и «быстро / просела» у взрыва внутри выбранной «Сборки» (тренировка 4)
// (компонент = мокап): выбранный вариант остаётся и подключается к данным, остальные — в git.
applySkinFromUrl();

const q = new URLSearchParams(location.search);
const screen = q.get("screen") ?? "workout";
const v = (Number(q.get("v")) || 1) as 1 | 2 | 3 | 4;

const SCREENS = { workout: WorkoutRun, summary: WorkoutSummary, food: FoodDay, goal: GoalChance } as const;
const Screen = SCREENS[screen as keyof typeof SCREENS] ?? WorkoutRun;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {screen === "warm" || screen === "speed" ? <WorkoutRun v={4} {...{ [screen]: Math.min(v, 3) as 1 | 2 | 3 }} />
      : screen === "workout" || !(screen in SCREENS) ? <WorkoutRun v={v} /> : screen === "summary" ? <WorkoutSummary v={v} /> : screen === "food" ? <FoodDay v={v} /> : <Screen v={v as 1 | 2 | 3} />}
  </StrictMode>,
);
