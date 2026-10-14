import { useRef } from "react";
import { sense, useObj3d } from "../lib/aura3d";
import { Num, plural, useAuraEnter, useAuraGlint } from "./TodayHero";

// Плитки «Бенто» для «Целей» и «Привычек» в облике AURA — та же пара, что у «Задач» (выбор Александра 14.10: «2
// нравится», доска board-v2b — «мне нравится»): слева число с кольцом, справа — плитка с 3D-предметом. Новых данных нет:
// плитки показывают крупно то, что экран уже знает. Без облика их нет.

function Ring({ pct }: { pct: number }) {
  return (
    <div className="ah-ring" style={{ ["--p" as string]: pct }} role="img" aria-label={`${pct}%`}>
      <b className="num"><Num v={pct} /><small>%</small></b>
    </div>
  );
}

/** «Цели»: неделя по целям — закрыто из плана, кольцом (слева, как «Сегодня» у «Задач»); сколько целей — в графике и
 *  отстаёт цветами Planner, с мишенью. */
export function GoalsHero({ count, onTrack, behind, today, weekDone, weekTotal }: {
  count: number; onTrack: number; behind: number; today: number; weekDone: number; weekTotal: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useObj3d(ref, true);
  useAuraEnter(ref);
  useAuraGlint(ref, `${count}|${behind}|${weekDone}|${weekTotal}`);
  const pct = weekTotal ? Math.round((weekDone / weekTotal) * 100) : 0;
  return (
    <div ref={ref} className="ah ah2" data-testid="goals-hero">
      <div className="ah-aura" aria-hidden="true" />
      <div className="ah2-bento">
        <div className="aura-glass ah2-tile ah2-day" style={{ ["--i" as string]: 0 }}>
          <span className="ah2-lbl">Неделя</span>
          <div className="ah2-day-row">
            <b className="ah2-frac num"><Num v={weekDone} /><small>/{weekTotal}</small></b>
            <Ring pct={pct} />
          </div>
          <span className="ah2-sub">сегодня {today} {plural(today, "задача", "задачи", "задач")} по целям</span>
        </div>
        <div className="aura-glass ah2-tile ah2-next" style={{ ["--i" as string]: 1 }}>
          <span className="ah2-obj" {...sense("goal")} aria-hidden="true" />
          <span className="ah2-lbl">Цели</span>
          <b className="ah2-frac num"><Num v={count} /></b>
          <span className="ah2-sub ah2-split">
            {onTrack > 0 && <span className="t4-ok"><span className="t4-dot ok" />{onTrack} в графике</span>}
            {behind > 0 && <span className="t4-bad"><span className="t4-dot bad" />{behind} отстаёт</span>}
            {count === 0 && "пока нет"}
          </span>
        </div>
      </div>
    </div>
  );
}

/** «Привычки»: сколько отмечено сегодня — кольцом, и лучшая идущая серия — ростком. */
export function HabitsHero({ done, total, streak, streakName }: {
  done: number; total: number; streak: number; streakName: string | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useObj3d(ref, true);
  useAuraEnter(ref);
  useAuraGlint(ref, `${done}|${total}|${streak}`);
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div ref={ref} className="ah ah2" data-testid="habits-hero">
      <div className="ah-aura" aria-hidden="true" />
      <div className="ah2-bento">
        <div className="aura-glass ah2-tile ah2-day" style={{ ["--i" as string]: 0 }}>
          <span className="ah2-lbl">Сегодня</span>
          <div className="ah2-day-row">
            <b className="ah2-frac num"><Num v={done} /><small>/{total}</small></b>
            <Ring pct={pct} />
          </div>
          <span className="ah2-sub">отмечено</span>
        </div>
        <div className="aura-glass ah2-tile ah2-next" style={{ ["--i" as string]: 1 }}>
          <span className="ah2-obj" {...sense("habit")} aria-hidden="true" />
          <span className="ah2-lbl">Серия</span>
          <b className="ah2-frac num"><Num v={streak} /><small> {plural(streak, "день", "дня", "дней")}</small></b>
          <span className="ah2-sub ah2-one">{streakName ?? "начнётся с отметки"}</span>
        </div>
      </div>
    </div>
  );
}
