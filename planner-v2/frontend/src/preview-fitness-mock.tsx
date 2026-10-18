import "./theme.css";
import "./skins/aura.css";
import "./fitness/fitness.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ConfirmHost } from "./lib/confirm";
import { applySkinFromUrl } from "./lib/skin";
import { FoodDay } from "./fitness/FoodDay";
import { GoalChance } from "./fitness/GoalChance";
import { STAND, mockApi, summary, type MockPhase, type MockState } from "./fitness/mockApi";
import { WorkoutRun } from "./fitness/WorkoutRun";
import { WorkoutSummary } from "./fitness/WorkoutSummary";

// Стенд «Тренер и питание»: те же экраны, что в «Цели → Набор массы», на мок-API (компонент = мокап; варианты 1–3 —
// в git 442c6c8). /app/preview-fitness-mock.html?skin=2&screen=workout|warm|speed|summary|food|goal&state=…
// warm — разминка идёт (шаг 2 по таймеру); speed — идёт взрыв A1, «Быстро / Просела»;
// state: wait — фото и письмо ждут AURA; macoff — Mac выключен; net — нет связи; empty — пусто; load — загрузка.
applySkinFromUrl();

const q = new URLSearchParams(location.search);
const screen = q.get("screen") ?? "workout";
const state = (q.get("state") ?? "") as MockState;
const phase: MockPhase = screen === "warm" || screen === "speed" ? screen : "run";
if (phase === "warm") {
  // разминка стенда: первый шаг сделан, второй (ходьба, 5 мин) идёт вторую минуту
  localStorage.setItem(`fx-warm:2:${STAND}`, JSON.stringify({ done: [true, false, false, false], at: Date.now() - 100_000 }));
}
const api = mockApi({ phase, state });
const back = () => undefined;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {screen === "summary" ? <WorkoutSummary api={api} session={summary(state)} onDone={back} />
      : screen === "food" ? <FoodDay api={api} on={STAND} onBack={back} />
      : screen === "goal" ? <GoalChance api={api} onBack={back} />
      : <WorkoutRun api={api} onBack={back} />}
    <ConfirmHost />
  </StrictMode>,
);
