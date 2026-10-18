import { useRef, type CSSProperties, type ReactNode } from "react";
import { sense, useObj3d } from "../lib/aura3d";
import { useAuraEnter } from "../components/TodayHero";
import type { Dir } from "./api";
import { fmt } from "./logic";

export { fmt };

// Общие детали экранов «Тренер и питание» в облике AURA «Бенто»: экран-оверлей с шапкой из круглых стеклянных кнопок,
// кольцо из грамматики .ah-ring, стрелка тренда как у индекса жизни, линия хода, значки (SVG — emoji в хроме нет, DESIGN.md §7).
// Свечение — только у 3D-предмета: у колец, линий и точек тени нет.

export type IconName = "back" | "more" | "camera" | "check" | "timer" | "plus" | "minus" | "chev" | "image" | "pen" | "gear";

const PATHS: Record<IconName, ReactNode> = {
  back: <path d="M15 5l-7 7 7 7" />,
  more: <><circle cx="5" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="19" cy="12" r="1.2" /></>,
  camera: <><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.2l1.4-2h5.8l1.4 2h2.2A1.5 1.5 0 0 1 20 8.5v9A1.5 1.5 0 0 1 18.5 19h-13A1.5 1.5 0 0 1 4 17.5z" /><circle cx="12" cy="13" r="3.4" /></>,
  check: <path d="M5 12.5l4.2 4.2L19 7" />,
  timer: <><circle cx="12" cy="13.5" r="7" /><path d="M12 10v3.5l2.2 1.6M10 3.5h4" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  chev: <path d="M9 5l7 7-7 7" />,
  image: <><rect x="4" y="5" width="16" height="14" rx="2.5" /><circle cx="9" cy="10" r="1.6" /><path d="M5 17l4.5-4 3.5 3 2.5-2 3.5 3" /></>,
  pen: <path d="M5 19l1-4L15.5 5.5a2.1 2.1 0 0 1 3 3L9 18z" />,
  gear: <><circle cx="12" cy="12" r="2.8" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></>,
};

export function Icon({ n, size = 20 }: { n: IconName; size?: number }) {
  return (
    <svg className="fx-ico" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[n]}
    </svg>
  );
}

/** Экран-оверлей (тренировка, итог, питание, цель): земля AURA, вход ступенями, 3D-слоты оживают. */
export function Screen({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useObj3d(ref, true);
  useAuraEnter(ref);
  return <div ref={ref} className={`screen fx ${className}`}>{children}</div>;
}

/** Шапка: круглая стеклянная «‹», заголовок с подписью, круглая «⋯» справа — только когда за ней есть действие
 *  (иначе место пустое, заголовок остаётся по центру). */
export function Head({ title, sub, onBack, onMore, more = "more", moreLabel = "Ещё" }: {
  title: string; sub?: string; onBack?: () => void; onMore?: () => void; more?: IconName; moreLabel?: string;
}) {
  return (
    <header className="fx-head">
      <button className="fx-round" aria-label="Назад" onClick={onBack}><Icon n="back" /></button>
      <div className="fx-head-c">
        <div className="fx-head-t">{title}</div>
        {sub && <div className="fx-head-s">{sub}</div>}
      </div>
      {onMore ? <button className="fx-round" aria-label={moreLabel} onClick={onMore}><Icon n={more} /></button> : <span aria-hidden="true" />}
    </header>
  );
}

/** Экран, пока данных нет: загрузка — пустые плитки без спиннера; нет сети, пусто — словом и «Повторить». */
export function Status({ title, sub, onBack, kind, head, text, onRetry }: {
  title: string; sub?: string; onBack?: () => void; kind: "load" | "net" | "empty";
  head?: string; text?: string; onRetry?: () => void;
}) {
  return (
    <Screen>
      <Head title={title} sub={sub} onBack={onBack} />
      {kind === "load" ? (
        <div aria-busy="true" aria-label="Загрузка">
          {[0, 1, 2].map((i) => (
            <section key={i} className="aura-glass fx-card fx-e" style={step(i)}><div className="fx-skel"><i /><i /><i /></div></section>
          ))}
        </div>
      ) : (
        <section className="aura-glass fx-card fx-status fx-e" style={step(0)} role={kind === "net" ? "alert" : undefined}>
          <div className="fx-next-t">{head ?? (kind === "net" ? "Нет связи с сервером" : "Пока пусто")}</div>
          {text && <p className="fx-wait">{text}</p>}
          {onRetry && <button className="fx-pill ghost" onClick={onRetry}>Повторить</button>}
        </section>
      )}
    </Screen>
  );
}

/** Число шагом: «−» и «+» по краям, значение с единицей; ниже min не уходит. */
export function Stepper({ value, unit, step: d, min = 0, onChange, label }: {
  value: number; unit: string; step: number; min?: number; onChange: (v: number) => void; label: string;
}) {
  const set = (v: number) => onChange(Math.max(min, Math.round(v * 100) / 100));
  return (
    <div className="fx-step" aria-label={label}>
      <button className="fx-round sm" aria-label={`${label} меньше`} onClick={() => set(value - d)} disabled={value - d < min}><Icon n="minus" size={18} /></button>
      <div className="fx-step-v"><b className="num">{fmt(value)}</b><span>{unit}</span></div>
      <button className="fx-round sm" aria-label={`${label} больше`} onClick={() => set(value + d)}><Icon n="plus" size={18} /></button>
    </div>
  );
}

/** Ступень входа блока: --i задаёт задержку (70 мс на ступень, как у «Задач»). */
export const step = (i: number) => ({ "--i": i }) as CSSProperties;

/** Кольцо доли — та же грамматика, что .ah-ring «Задач»: conic с наливом от бледного к полному, дырка — радиальным.
 *  Цвет — по смыслу (ember — сделано и сейчас, статус — зелёный/янтарь/красный), hole — толщина. */
export function Ring({ pct, size = 48, color = "var(--accent)", hole = 80, children, label }: {
  pct: number; size?: number; color?: string; hole?: number; children?: ReactNode; label?: string;
}) {
  const style = { "--p": Math.max(0, Math.min(100, pct)), "--rc": color, "--hole": `${hole}%`, width: size, height: size } as CSSProperties;
  return <div className="fx-ring" style={style} role={label ? "img" : undefined} aria-label={label}>{children}</div>;
}

/** Кольцо из частей цели: дуга части — её доля (40/30/30), налив дуги — её значение; цвет — статус части. */
export function PartsRing({ parts, size, children, only }: {
  parts: { share: number; value: number }[]; size: number; children?: ReactNode; only?: number;
}) {
  const gap = only == null ? 4 : 10;
  let a = 0;
  const stops: string[] = [];
  parts.forEach((p, i) => {
    const len = (p.share / 100) * 360 - gap;
    const track = "rgba(255,255,255,.1)";
    if (only != null) {
      // значок части в легенде: та же дуга на том же месте, остальные — дорожкой
      stops.push(`${i === only ? statusColor(p.value) : track} ${a}deg ${a + len}deg`, `transparent ${a + len}deg ${a + len + gap}deg`);
    } else {
      const fill = `calc(${a}deg + ${(len * p.value) / 100}deg * var(--aura-pf) / 100)`;
      stops.push(`${statusColor(p.value)} ${a}deg ${fill}`, `${track} ${fill} ${a + len}deg`, `transparent ${a + len}deg ${a + len + gap}deg`);
    }
    a += len + gap;
  });
  const style = { width: size, height: size, "--p": 100, "--hole": only == null ? "84%" : "52%",
    "--parts": `conic-gradient(from ${gap / 2}deg, ${stops.join(", ")})` } as CSSProperties;
  return <div className={`fx-ring fx-parts${only != null ? " mini" : ""}`} style={style} aria-hidden={only != null || undefined}>{children}</div>;
}

/** Стрелка тренда, как у индекса жизни AURA: ▲ зелёным, ▼ красным, = тихо. */
export function Delta({ now, prev, unit = "" }: { now: number; prev: number | null; unit?: string }) {
  if (prev == null) return null;
  const d = Math.round((now - prev) * 10) / 10;
  const dir: Dir = d > 0 ? "up" : d < 0 ? "down" : "hold";
  return (
    <span className={`fx-delta ${dir}`}>
      {dir === "up" ? "▲" : dir === "down" ? "▼" : "="}
      {dir !== "hold" && <>{fmt(Math.abs(d))}{unit}</>}
    </span>
  );
}

/** Знак изменения веса на следующий раз: стрелка и форма маркера, не только цвет. */
export function DirMark({ dir }: { dir: Dir }) {
  return <span className={`fx-dir ${dir}`} aria-label={dir === "up" ? "растёт" : dir === "down" ? "снижается" : "держим"}>
    {dir === "up" ? "▲" : dir === "down" ? "▼" : "="}
  </span>;
}

/** Линия хода за 7 записей (как у индекса жизни): тонкая линия, последняя точка — ember «сейчас». */
export function Spark({ values, w = 96, h = 30 }: { values: number[]; w?: number; h?: number }) {
  const lo = Math.min(...values) - 1;
  const hi = Math.max(...values) + 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * (w - 8) + 4, h - 4 - ((v - lo) / (hi - lo)) * (h - 8)]);
  const last = pts[pts.length - 1];
  return (
    <svg className="fx-spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke="var(--aura-ink)" strokeOpacity=".5"
        strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r="3" fill="var(--accent)" />
    </svg>
  );
}

/** Слот 3D-предмета AURA по смыслу (sense.js) — «один смысл — один предмет»; AURA сама — кольца. */
export function Obj({ m, className = "" }: { m: Parameters<typeof sense>[0] | "aura"; className?: string }) {
  const attrs = m === "aura" ? { "data-obj3d": "rings", "data-hue": "violet" } : sense(m);
  return <span className={`fx-obj ${className}`} {...attrs} aria-hidden="true" />;
}

/** Цвет статуса по формуле колец «Жизни» (projectHealth): ≥ 70 / 40–69 / < 40. */
export const statusColor = (v: number) => (v >= 70 ? "var(--success)" : v >= 40 ? "var(--warning)" : "var(--danger)");

/** м:сс для таймера отдыха. */
export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
