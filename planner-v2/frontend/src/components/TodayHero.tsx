import { useEffect, useRef, useState } from "react";
import { sense, useObj3d } from "../lib/aura3d";
import type { Skin } from "../lib/skin";
import type { Task } from "../types";

// Герой дня «Задач» в облике AURA (редизайн 14.10, варианты до выбора Александра). Логика экрана не меняется:
// герой только показывает то, что уже есть на экране, — сколько задач, сколько просрочено и закрыто, что дальше.
//   1 «Форма дня» — как главная AURA: 3D-предмет, фраза, три счётчика;
//   2 «Бенто» — как «Жизнь» AURA: стеклянные плитки — кольцо дня и «Дальше»;
//   3 «Свет» — таймлайн сам главный: строка счётчиков с маркерами формой, панель дня под лучом.

const NUM_F = ["", "Одна", "Две", "Три", "Четыре"];
function plural(n: number, one: string, few: string, many: string): string {
  const d = n % 10, h = n % 100;
  if (d === 1 && h !== 11) return one;
  if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return few;
  return many;
}
const minOf = (t: string | null | undefined) => (t ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : -1);
const hhmm = (m: number) => `${`${Math.floor(m / 60)}`.padStart(2, "0")}:${`${m % 60}`.padStart(2, "0")}`;
const FMT_DAY = new Intl.DateTimeFormat("ru-RU", { weekday: "long", day: "numeric", month: "long" });

/** Ближайшая задача дня: идущая сейчас, иначе первая впереди (не сегодня — первая по времени). */
function nextTask(timed: Task[], isToday: boolean, nowMin: number): { task: Task; start: number; now: boolean } | null {
  const open = timed
    .filter((t) => t.status !== "done" && t.status !== "wont_do")
    .map((t) => ({ task: t, start: minOf(t.due_time), end: Math.max(minOf(t.end_time), minOf(t.due_time) + 1) }))
    .sort((a, b) => a.start - b.start);
  if (!isToday) return open[0] ? { task: open[0].task, start: open[0].start, now: false } : null;
  const cur = open.find((x) => x.start <= nowMin && nowMin < x.end);
  if (cur) return { task: cur.task, start: cur.start, now: true };
  const ahead = open.find((x) => x.start > nowMin);
  return ahead ? { task: ahead.task, start: ahead.start, now: false } : null;
}

function inWords(mins: number): string {
  if (mins < 60) return `через ${mins} мин`;
  const h = Math.round(mins / 60);
  return `через ${h} ${plural(h, "час", "часа", "часов")}`;
}

/** Счёт числа от нуля при первом показе (900 мс, ease-out кубом); дальше — сразу новое значение. */
function useCountUp(value: number): number {
  const first = useRef(true);
  const [shown, setShown] = useState(() =>
    matchMedia("(prefers-reduced-motion: reduce)").matches ? value : 0);
  useEffect(() => {
    if (!first.current || matchMedia("(prefers-reduced-motion: reduce)").matches) { setShown(value); return; }
    first.current = false;
    let raf = 0;
    const t0 = performance.now() + 140;
    const step = (now: number) => {
      const k = Math.min(Math.max((now - t0) / 900, 0), 1);
      setShown(Math.round(value * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return shown;
}

function Num({ v }: { v: number }) {
  return <>{useCountUp(v)}</>;
}

export function TodayHero({
  skin, iso, isToday, shown, closed, timed, overdue, onOpenTask,
}: {
  skin: Skin;
  iso: string;
  isToday: boolean;
  shown: Task[];
  closed: Task[];
  timed: Task[];
  overdue: Task[];
  onOpenTask?: (t: Task) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useObj3d(ref, true);

  // вход экрана: блоки снизу ступенями — один раз при появлении «Задач», не на каждой перерисовке
  useEffect(() => {
    const screen = ref.current?.closest(".screen");
    if (!screen || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    screen.classList.add("aura-enter");
    const id = window.setTimeout(() => screen.classList.remove("aura-enter"), 1700);
    return () => window.clearTimeout(id);
  }, []);

  // свет по кромке стекла — один обход, когда данные дня поменялись (не таймер)
  const sig = `${iso}|${shown.length}|${closed.length}|${overdue.length}`;
  const prevSig = useRef(sig);
  useEffect(() => {
    if (prevSig.current === sig) return;
    prevSig.current = sig;
    const glass = ref.current?.querySelectorAll(".aura-glass") ?? [];
    glass.forEach((g) => { g.classList.remove("aura-fresh"); void (g as HTMLElement).offsetWidth; g.classList.add("aura-fresh"); });
  }, [sig]);

  const [nowMin, setNowMin] = useState(() => new Date().getHours() * 60 + new Date().getMinutes());
  useEffect(() => {
    const id = window.setInterval(() => setNowMin(new Date().getHours() * 60 + new Date().getMinutes()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const total = shown.length;
  const closedN = closed.length;
  const openN = total - closedN;
  const overdueN = overdue.length;
  const pct = total ? Math.round((closedN / total) * 100) : 0;
  const next = nextTask(timed, isToday, nowMin);

  if (skin === "1") {
    const line1 = total === 0 ? "День свободен." : `${total} ${plural(total, "задача", "задачи", "задач")} ${isToday ? "сегодня" : "в этот день"}.`;
    const line2 = total === 0 && overdueN === 0 ? "Можно выдохнуть."
      : overdueN > 0 ? `${NUM_F[overdueN] ?? overdueN} ${plural(overdueN, "просрочена", "просрочены", "просрочено")}.`
      : openN === 0 ? "Всё закрыто."
      : `Закрыто ${closedN} из ${total}.`;
    return (
      <div ref={ref} className="ah ah1" data-testid="today-hero">
        <div className="ah-aura" aria-hidden="true" />
        <div className="ah1-row">
          <div className="ah1-obj" {...sense(total === 0 ? "quiet" : "day")} aria-hidden="true" />
          <p className="ah1-phrase">{line1}<br /><em>{line2}</em></p>
        </div>
        <div className="ah1-stats">
          <div><b className="num"><Num v={openN} /></b><span>открыто</span></div>
          <div><b className="num" data-tone={overdueN ? "warm" : undefined}><Num v={overdueN} /></b><span>просрочено</span></div>
          <div><b className="num"><Num v={closedN} /></b><span>закрыто</span></div>
        </div>
      </div>
    );
  }

  if (skin === "2") {
    return (
      <div ref={ref} className="ah ah2" data-testid="today-hero">
        <div className="ah-aura" aria-hidden="true" />
        <div className="ah2-bento">
          <div className="aura-glass ah2-tile ah2-day" style={{ ["--i" as string]: 0 }}>
            {overdueN > 0 && <span className="ah-badge" aria-label={`просрочено: ${overdueN}`}>{overdueN}</span>}
            <span className="ah2-lbl">{isToday ? "Сегодня" : FMT_DAY.format(new Date(iso + "T00:00:00")).split(",")[0]}</span>
            <div className="ah2-day-row">
              <b className="ah2-frac num"><Num v={closedN} /><small>/{total}</small></b>
              <div className="ah-ring" style={{ ["--p" as string]: pct }} role="img" aria-label={`закрыто ${pct}%`}>
                <b className="num"><Num v={pct} /><small>%</small></b>
              </div>
            </div>
            <span className="ah2-sub">закрыто</span>
          </div>
          {next ? (
            <button className="aura-glass ah2-tile ah2-next" style={{ ["--i" as string]: 1 }} onClick={() => onOpenTask?.(next.task)}>
              <span className="ah2-obj" {...sense("next")} aria-hidden="true" />
              <span className="ah2-lbl">{next.now ? "Идёт сейчас" : `Дальше · ${hhmm(next.start)}`}</span>
              <b className="ah2-title">{next.task.title}</b>
              <span className="ah2-sub">{next.now ? `с ${hhmm(next.start)}` : isToday ? inWords(next.start - nowMin) : "первая в этот день"}</span>
              <span className="ah-play" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14"><path d="M8 5.5v13l10-6.5z" fill="currentColor" /></svg></span>
            </button>
          ) : (
            <div className="aura-glass ah2-tile ah2-next" style={{ ["--i" as string]: 1 }}>
              <span className="ah2-obj" {...sense("quiet")} aria-hidden="true" />
              <span className="ah2-lbl">Дальше</span>
              <b className="ah2-title">Свободно</b>
              <span className="ah2-sub">{isToday ? "до конца дня" : "задач со временем нет"}</span>
            </div>
          )}
        </div>
      </div>
    );
  }

  // 3 «Свет»: счётчики строкой — маркер формой и цветом (● открыто, ▲ просрочено, ★ закрыто), стопка задач в луче
  return (
    <div ref={ref} className="ah ah3" data-testid="today-hero">
      <div className="ah3-stats">
        <span className="ah3-st" data-tone="open"><i aria-hidden="true">●</i><b className="num"><Num v={openN} /></b> открыто</span>
        <span className="ah3-st" data-tone={overdueN ? "late" : "off"}><i aria-hidden="true">▲</i><b className="num"><Num v={overdueN} /></b> просрочено</span>
        <span className="ah3-st" data-tone="done"><i aria-hidden="true">★</i><b className="num"><Num v={closedN} /></b> закрыто</span>
      </div>
      <div className="ah3-obj" {...sense("tasks")} aria-hidden="true" />
    </div>
  );
}
