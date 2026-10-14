import { useEffect, useRef, useState, type RefObject } from "react";
import { sense, useObj3d } from "../lib/aura3d";
import type { Task } from "../types";

// Герой дня «Задач» в облике AURA — «Бенто», как «Жизнь» AURA (выбор Александра 14.10: «2 нравится»; варианты 1 «Форма
// дня» и 3 «Свет» — в git, 1eee71f). Логика экрана не меняется: плитки показывают то, что уже есть, — сколько закрыто,
// сколько просрочено, что идёт или дальше; тап по «Дальше» открывает задачу.

export function plural(n: number, one: string, few: string, many: string): string {
  const d = n % 10, h = n % 100;
  if (d === 1 && h !== 11) return one;
  if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return few;
  return many;
}
const minOf = (t: string | null | undefined) => (t ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : -1);
const hhmm = (m: number) => `${`${Math.floor(m / 60)}`.padStart(2, "0")}:${`${m % 60}`.padStart(2, "0")}`;
const FMT_WEEKDAY = new Intl.DateTimeFormat("ru-RU", { weekday: "long" });
const weekday = (iso: string) => { const d = FMT_WEEKDAY.format(new Date(iso + "T00:00:00")); return d[0].toUpperCase() + d.slice(1); };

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

export function Num({ v }: { v: number }) {
  return <>{useCountUp(v)}</>;
}

/** Вход экрана: блоки снизу ступенями — один раз при появлении экрана, не на каждой перерисовке. */
export function useAuraEnter(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const screen = ref.current?.closest(".screen, .cal2");
    if (!screen || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    screen.classList.add("aura-enter");
    const id = window.setTimeout(() => screen.classList.remove("aura-enter"), 1700);
    return () => window.clearTimeout(id);
  }, [ref]);
}

/** Свет по кромке стекла — один обход, когда данные поменялись (sig), не таймер. */
export function useAuraGlint(ref: RefObject<HTMLElement | null>, sig: string): void {
  const prevSig = useRef(sig);
  useEffect(() => {
    if (prevSig.current === sig) return;
    prevSig.current = sig;
    const glass = ref.current?.querySelectorAll(".aura-glass") ?? [];
    glass.forEach((g) => { g.classList.remove("aura-fresh"); void (g as HTMLElement).offsetWidth; g.classList.add("aura-fresh"); });
  }, [ref, sig]);
}

export function TodayHero({
  iso, isToday, shown, closed, timed, overdue, onOpenTask, onOpenDay,
}: {
  iso: string;
  isToday: boolean;
  shown: Task[];
  closed: Task[];
  timed: Task[];
  overdue: Task[];
  onOpenTask?: (t: Task) => void;
  /** Тап по плитке дня — список дня (Александр 15.10: «не работает кнопка сегодня»). */
  onOpenDay?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useObj3d(ref, true);

  useAuraEnter(ref);
  useAuraGlint(ref, `${iso}|${shown.length}|${closed.length}|${overdue.length}`);

  const [nowMin, setNowMin] = useState(() => new Date().getHours() * 60 + new Date().getMinutes());
  useEffect(() => {
    const id = window.setInterval(() => setNowMin(new Date().getHours() * 60 + new Date().getMinutes()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const total = shown.length;
  const closedN = closed.length;
  const overdueN = overdue.length;
  const pct = total ? Math.round((closedN / total) * 100) : 0;
  const next = nextTask(timed, isToday, nowMin);
  const dayLbl = isToday ? "Сегодня" : weekday(iso);

  return (
    <div ref={ref} className="ah ah2" data-testid="today-hero">
      <div className="ah-aura" aria-hidden="true" />
      <div className="ah2-bento">
        {/* плитка дня — кнопка: тап открывает список дня; красная цифра — просроченные с прошлых дней, там они раскрыты */}
        <button className="aura-glass ah2-tile ah2-day" style={{ ["--i" as string]: 0 }} data-testid="hero-day" onClick={onOpenDay}
          aria-label={`${dayLbl}: закрыто ${closedN} из ${total}${overdueN > 0 ? `, просрочено ${overdueN}` : ""} — открыть список`}>
          {overdueN > 0 && <span className="ah-badge" aria-hidden="true">{overdueN}</span>}
          <span className="ah2-lbl">{dayLbl}</span>
          <span className="ah2-day-row">
            <b className="ah2-frac num"><Num v={closedN} /><small>/{total}</small></b>
            <span className="ah-ring" style={{ ["--p" as string]: pct }} aria-hidden="true">
              <b className="num"><Num v={pct} /><small>%</small></b>
            </span>
          </span>
          <span className="ah2-sub">закрыто</span>
        </button>
        {next ? (
          <button className="aura-glass ah2-tile ah2-next" style={{ ["--i" as string]: 1 }} onClick={() => onOpenTask?.(next.task)}>
            <span className="ah2-obj" {...sense("next")} aria-hidden="true" />
            <span className="ah2-lbl">{next.now ? "Идёт сейчас" : `Дальше · ${hhmm(next.start)}`}</span>
            <b className="ah2-title">{next.task.title}</b>
            <span className="ah2-sub">{next.now ? `с ${hhmm(next.start)}` : isToday ? inWords(next.start - nowMin) : "первая за день"}</span>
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
