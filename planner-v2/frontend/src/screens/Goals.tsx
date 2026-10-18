import { useCallback, useEffect, useMemo, useState } from "react";
import { getDayTasks, getProjects, getStages, getTasksRange } from "../api";
import { useRefreshSignal } from "../lib/refreshSignal";
import { localISO, weekDays } from "../lib/calDates";
import type { AiNote, Project, Stage } from "../types";
import { tg } from "../telegram";
import { WorkoutLog } from "../components/WorkoutLog";
import { makeWorkoutApi } from "../components/workoutApi";
import { Nutrition } from "../components/Nutrition";
import "../components/workout-log.css";
import { GoalsHero } from "../components/AuraHeroes";
import { currentSkin } from "../lib/skin";
import { getGoal, httpApi, type Goal } from "../fitness/api";
import { dm, fmt } from "../fitness/logic";
import { FoodDay, type Shot } from "../fitness/FoodDay";
import { GoalChance } from "../fitness/GoalChance";
import { WorkoutRun } from "../fitness/WorkoutRun";
import "../fitness/fitness.css";

// ── T4 «Цели» (мокап база-проекта-v3/pages/T4-celi.html) ──
// Список проектов-целей: A1 пульс · A2-A7 карточка (имя→деталь·кольцо%шанс·полоски
// этапов·веха·AI-заметка) · A8 новый проект. Пульс/статус — derive client-side
// из projects+stages+tasks (ZERO-AFK: бэк LLM не зовёт, AI-поля пишет Claude).

const MONTHS_ABBR = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

function fmtTargetShort(iso?: string | null): string | null {
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return null;
  return `${d} ${MONTHS_ABBR[m - 1]}`;
}

function latestNote(p: Project): AiNote | null {
  const notes = p.ai_notes;
  if (!notes || notes.length === 0) return null;
  return [...notes].sort((a, b) => (a.date < b.date ? 1 : -1))[0];
}

// проект «отстаёт», если последняя AI-заметка = risk ИЛИ есть просроченный этап
function isBehind(p: Project, stages: Stage[]): boolean {
  const note = latestNote(p);
  return note?.type === "risk" || stages.some((s) => s.status === "late");
}

// активный этап = тот, что в работе ИЛИ просрочен (late = блокирующий, тоже «текущий»)
function activeIdx(stages: Stage[]): number {
  return stages.findIndex((s) => s.status === "current" || s.status === "late");
}

// «этап N / M»: N = позиция активного этапа (current|late), иначе число закрытых
function stagePosition(stages: Stage[]): { pos: number; total: number } {
  const total = stages.length;
  const ai = activeIdx(stages);
  const done = stages.filter((s) => s.status === "done").length;
  return { pos: ai >= 0 ? ai + 1 : done, total };
}

// следующая веха = активный этап (current|late), иначе первый будущий
function nextStage(stages: Stage[]): Stage | null {
  const ai = activeIdx(stages);
  if (ai >= 0) return stages[ai];
  return stages.find((s) => s.status === "future") ?? null;
}

const IcoBolt = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round">
    <path d="M13 2L4 14h7l-1 8 9-12h-7z" />
  </svg>
);
const IcoWarn = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3L2 20h20L12 3z" />
    <path d="M12 10v4M12 17h.01" />
  </svg>
);

// «Тренер и питание» (18.10): у цели с вехой по весу и программой — % к вехе кодом (вес 40, тренировки 30,
// питание 30; решение planner-goal-percent-from-actions) вместо шанса ИИ и три входа в экраны AURA. Без облика
// AURA — прежние «Тренировки» и «Питание».
type Fit = "workout" | "food" | "goal";

const FIT: { k: Fit; word: string; ico: JSX.Element }[] = [
  { k: "workout", word: "Тренировки", ico: <path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11" /> },
  { k: "food", word: "Питание", ico: <path d="M7 3v7a2 2 0 0 0 2 2v9M7 3v4M11 3v4a2 2 0 0 1-2 2M17 21V3c-2 .8-3 3-3 6v4h3" /> },
  { k: "goal", word: "Цель", ico: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" /><circle cx="12" cy="12" r="0.8" /></> },
];

const IcoChev = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
);

function ProjectCard({ p, stages, goal, onFit, onOpenWorkout, onOpenNutrition }: {
  p: Project; stages: Stage[]; goal?: Goal | null; onFit?: (s: Fit) => void; onOpenWorkout: () => void; onOpenNutrition: () => void;
}) {
  const c = p.color || "var(--accent)";
  const { pos, total } = stagePosition(stages);
  const target = fmtTargetShort(p.target_date);
  const veha = nextStage(stages);
  const note = latestNote(p);
  const meta = [
    goal ? `веха ${fmt(goal.milestone.kg)} кг к ${dm(goal.milestone.date, goal.date)}` : target ? `срок ИИ: до ${target}` : null,
    goal?.forecast.date ? `прогноз ${dm(goal.forecast.date, goal.date)}` : null,
    total > 0 ? `этап ${pos} / ${total}` : null,
  ].filter(Boolean).join(" · ");
  const cur = goal ? goal.pct : p.success_probability;
  const prev = goal ? goal.prev : p.success_probability_prev;

  return (
    <div
      className="t4-card"
      style={{ ["--c" as string]: c }}
      data-testid={`goal-card-${p.id}`}
      role="button"
      tabIndex={0}
    >
      <div className="t4-top">
        <div className="t4-name" data-testid={`goal-name-${p.id}`}>{p.name}</div>
        <div className="t4-ring" data-testid={`goal-ring-${p.id}`}>
          <div className="v">{cur}%</div>
          <div className="l">{goal ? "К ВЕХЕ" : "ШАНС"}</div>
          {(() => {
            if (prev == null || cur == null || cur === prev) return null;
            const up = cur > prev;
            return (
              <div
                className="t4-trend"
                data-testid={`goal-trend-${p.id}`}
                style={{ color: up ? "var(--success)" : "var(--danger)" }}
              >
                {up ? "▲" : "▼"} {Math.abs(cur - prev)}
              </div>
            );
          })()}
        </div>
      </div>

      {meta && <div className="t4-meta">{meta}</div>}

      {total > 0 && (
        <div className="t4-stages" data-testid={`goal-stages-${p.id}`}>
          {stages.map((s) => (
            <i key={s.id} className={s.status === "done" || s.status === "current" || s.status === "late" ? "on" : ""} />
          ))}
        </div>
      )}

      {veha && (
        <div className="t4-next">
          След. веха: <b>{veha.name}</b>
        </div>
      )}

      {note && (note.type === "accelerate" || note.type === "risk") && (
        <div className={`t4-ai ${note.type === "risk" ? "risk" : "fast"}`} data-testid={`goal-ai-${p.id}`}>
          <span className="t4-ai-ic">{note.type === "risk" ? <IcoWarn /> : <IcoBolt />}</span>
          <span>{note.text}</span>
        </div>
      )}

      {onFit ? (goal && FIT.map((f) => (
        <button key={f.k} className="t4-workout" data-testid={`goal-fit-${f.k}-${p.id}`}
          onClick={(e) => { e.stopPropagation(); onFit(f.k); }}>
          <span className="t4-fit">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{f.ico}</svg>
            {f.word}
          </span>
          <IcoChev />
        </button>
      ))) : (
        <>
          <button
            className="t4-workout"
            data-testid={`goal-workout-${p.id}`}
            onClick={(e) => { e.stopPropagation(); onOpenWorkout(); }}
          >
            <span>🏋 Тренировки</span>
            <IcoChev />
          </button>

          <button
            className="t4-workout"
            data-testid={`goal-nutrition-${p.id}`}
            onClick={(e) => { e.stopPropagation(); onOpenNutrition(); }}
          >
            <span>🍽 Питание</span>
            <IcoChev />
          </button>
        </>
      )}
    </div>
  );
}

export function Goals() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [stagesByProject, setStagesByProject] = useState<Record<number, Stage[]>>({});
  const [todayN, setTodayN] = useState(0);
  const [week, setWeek] = useState({ done: 0, total: 0 });
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [workoutGoalId, setWorkoutGoalId] = useState<number | null>(null);
  const workoutApi = useMemo(() => (workoutGoalId == null ? null : makeWorkoutApi(workoutGoalId)), [workoutGoalId]);
  const workoutGoalName = projects.find((p) => p.id === workoutGoalId)?.name ?? "Цель";
  const [nutritionGoalId, setNutritionGoalId] = useState<number | null>(null);
  const nutritionGoalName = projects.find((p) => p.id === nutritionGoalId)?.name ?? "Цель";
  const [goalOf, setGoalOf] = useState<Record<number, Goal | null>>({});
  // облик AURA: «Тренировки» и «Питание» — прежние главные (неделя, A/B/C, история; неделя питания),
  // из них — экраны тренера и дня (fit); «Цель» — сразу экран цели
  const [fit, setFit] = useState<{ pid: number; screen: Fit; templateId?: number; on?: string; shot?: Shot } | null>(null);
  const [stamp, setStamp] = useState(0);
  const fitPid = fit?.pid;
  const fitApi = useMemo(() => (fitPid == null ? null : httpApi(fitPid)), [fitPid]);

  // Оверлей трени: CSS height:100dvh (полный экран). Действие «Завершить» — обычный элемент
  // в конце скролла .wl-body (НЕ прижато к низу вьюпорта), поэтому отслеживать клаву/ужимать
  // оверлей под visualViewport больше НЕ нужно: нет элемента у низа экрана → нечему всплывать
  // при клаве. Весь vv-эффект .wl-kb-open удалён как источник остаточных дёрганий.

  // Пока открыта трень — прячем общий нижний таб-бар (Задачи/Календарь/Гант/Цели/Привычки) и FAB:
  // трень = полноэкранный оверлей, таб-бар (fixed bottom, в App вне оверлея) иначе просвечивал бы
  // снизу. Класс на body.
  useEffect(() => {
    document.body.classList.toggle("wl-active", workoutGoalId != null || nutritionGoalId != null || fit != null);
    return () => document.body.classList.remove("wl-active");
  }, [workoutGoalId, nutritionGoalId, fit]);

  // quiet — после экранов AURA: % цели и подходы могли измениться, скелет не нужен
  const load = useCallback(async (quiet = false) => {
    if (!quiet) setState("loading");
    try {
      const ps = await getProjects();
      const goals = ps.filter((p) => p.success_probability != null && !p.is_inbox);
      const [stagesArr, goalArr] = await Promise.all([
        Promise.all(goals.map((g) => getStages(g.id))),
        Promise.all(goals.map((g) => getGoal(g.id))),
      ]);
      const map: Record<number, Stage[]> = {};
      goals.forEach((g, i) => (map[g.id] = stagesArr[i]));
      const gm: Record<number, Goal | null> = {};
      goals.forEach((g, i) => (gm[g.id] = goalArr[i]));

      const goalIds = new Set(goals.map((g) => g.id));
      const wd = weekDays(new Date());
      const [todayTasks, weekTasks] = await Promise.all([
        getDayTasks(localISO(new Date())),
        getTasksRange(localISO(wd[0]), localISO(wd[6])),
      ]);
      const tN = todayTasks.filter((t) => t.project_id != null && goalIds.has(t.project_id)).length;
      const wt = weekTasks.filter((t) => t.project_id != null && goalIds.has(t.project_id));

      setProjects(goals);
      setStagesByProject(map);
      setGoalOf(gm);
      setTodayN(tN);
      setWeek({ done: wt.filter((t) => t.status === "done").length, total: wt.length });
      setState("ready");
    } catch {
      if (!quiet) setState("error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useRefreshSignal(load); // pull-to-refresh
  const closeFit = useCallback(() => { setFit(null); setStamp((n) => n + 1); void load(true); }, [load]);

  const skin = currentSkin();
  const pulse = useMemo(() => {
    const behind = projects.filter((p) => isBehind(p, stagesByProject[p.id] ?? [])).length;
    return { count: projects.length, onTrack: projects.length - behind, behind };
  }, [projects, stagesByProject]);

  const onNew = useCallback(() => {
    const t = tg();
    const msg = "Новый проект-цель разбирается с ИИ в Claude Code: вероятность, срок, этапы. Карточка появится заполненной.";
    if (t?.showPopup) t.showPopup({ title: "Новый проект", message: msg, buttons: [{ type: "ok" }] });
    else if (t?.showAlert) t.showAlert(msg);
  }, []);

  if (state === "loading") {
    return (
      <div className="screen t4" data-testid="goals-loading">
        <h1>Цели</h1>
        <div className="sub">Большие намерения. Разобраны с ИИ, прогресс растёт от задач.</div>
        <div className="t4-pulse skeleton" />
        <div className="t4-card skeleton" />
        <div className="t4-card skeleton" />
      </div>
    );
  }

  if (state === "error") {
    return (
      <div className="screen t4" data-testid="goals-error">
        <h1>Цели</h1>
        <div className="state-stub">
          <div className="state-ico"><IcoWarn /></div>
          <div className="state-title">Не удалось загрузить</div>
          <button className="lnk" style={{ marginTop: 10 }} onClick={() => void load()}>Повторить</button>
        </div>
      </div>
    );
  }

  return (
    <div className="screen t4" data-testid="goals-ready">
      <h1>Цели</h1>
      <div className="sub">Большие намерения. Разобраны с ИИ, прогресс растёт от задач.</div>

      {/* облик AURA («Бенто», 14.10): пульс — теми же плитками, что «Задачи»; без облика — прежняя карточка */}
      {skin ? (
        <GoalsHero count={pulse.count} onTrack={pulse.onTrack} behind={pulse.behind} today={todayN}
          weekDone={week.done} weekTotal={week.total} />
      ) : (
      <div className="t4-pulse" data-testid="goals-pulse">
        <div className="t4-pulse-lbl">ПУЛЬС · ОБЗОР</div>
        <div className="t4-pulse-big">
          <b>{pulse.count}</b> {plural(pulse.count, "проект", "проекта", "проектов")}
          {pulse.onTrack > 0 && (
            <>
              {" · "}
              <span className="t4-ok"><span className="t4-dot ok" />{pulse.onTrack} в графике</span>
            </>
          )}
          {pulse.behind > 0 && (
            <>
              {" · "}
              <span className="t4-bad"><span className="t4-dot bad" />{pulse.behind} отстаёт</span>
            </>
          )}
        </div>
        <div className="t4-pulse-small">
          сегодня {todayN} {plural(todayN, "задача", "задачи", "задач")} по целям · неделя {week.done}/{week.total} закрыто
        </div>
      </div>
      )}

      {projects.length === 0 ? (
        <div className="state-stub" data-testid="goals-empty">
          <div className="state-ico"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /></svg></div>
          <div className="state-title">Пока нет целей</div>
          <div className="state-sub">Разбери первый проект с ИИ — появится карточка с шансом, сроком и этапами.</div>
        </div>
      ) : (
        <>
          <div className="seclbl">Активные</div>
          {projects.map((p) => (
            <ProjectCard key={p.id} p={p} stages={stagesByProject[p.id] ?? []} goal={skin ? goalOf[p.id] : null}
              onFit={skin ? (screen) => (screen === "workout" ? setWorkoutGoalId(p.id)
                : screen === "food" ? setNutritionGoalId(p.id) : setFit({ pid: p.id, screen })) : undefined}
              onOpenWorkout={() => setWorkoutGoalId(p.id)} onOpenNutrition={() => setNutritionGoalId(p.id)} />
          ))}
        </>
      )}

      <button className="t4-newbtn" data-testid="goal-new" onClick={onNew}>
        + Новый проект — разобрать с ИИ
      </button>

      {workoutGoalId != null && workoutApi && (
        <div className="wl-overlay" data-testid="workout-overlay">
          <WorkoutLog
            goalId={workoutGoalId}
            goalName={workoutGoalName}
            api={workoutApi}
            onBack={() => setWorkoutGoalId(null)}
            onStart={skin ? (t) => setFit({ pid: workoutGoalId, screen: "workout", templateId: t.id }) : undefined}
            stamp={stamp}
          />
        </div>
      )}

      {nutritionGoalId != null && (
        <div className="wl-overlay" data-testid="nutrition-overlay">
          <Nutrition
            goalId={nutritionGoalId}
            goalName={nutritionGoalName}
            onBack={() => setNutritionGoalId(null)}
            onOpenDay={skin ? (iso, shot) => setFit({ pid: nutritionGoalId, screen: "food", on: iso, shot }) : undefined}
            stamp={stamp}
          />
        </div>
      )}

      {/* после главных: экран тренера и дня ложится поверх них */}
      {fit && fitApi && (
        <div className="fx-overlay" data-testid={`fit-overlay-${fit.screen}`}>
          {fit.screen === "workout" ? <WorkoutRun api={fitApi} onBack={closeFit} templateId={fit.templateId} />
            : fit.screen === "food" ? <FoodDay api={fitApi} onBack={closeFit} on={fit.on} shot={fit.shot} />
            : <GoalChance api={fitApi} onBack={closeFit} />}
        </div>
      )}
    </div>
  );
}

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}
