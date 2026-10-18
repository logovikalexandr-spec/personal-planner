import { useCallback, useEffect, useState } from "react";
import type { FitApi, Goal } from "./api";
import { chartRange, dm, fmt, plural } from "./logic";
import { Delta, Head, Screen, Spark, Status, statusColor, step } from "./ui";

// Цель с % — «График веса к вехе», выбор Александра 18.10 (вариант 2; 1 и 3 — в git 442c6c8; решение
// planner-goal-weight-chart: «2»). Процент к вехе считает код из действий (planner-goal-percent-from-actions): вес 40,
// тренировки 30, питание 30; ▲▼ — к прошлой записи, как у индекса жизни; ниже — вес по неделям: факт, план и темп.

const t = (s: string) => Date.parse(`${s.slice(0, 10)}T12:00:00`);

/** Факт — средний за 7 дней, «сейчас» — на сегодня; темп к вехе — по прогнозу кода (вес не растёт — ровно,
 *  прогноза нет — темпа нет). */
function series(g: Goal) {
  const fact = g.weeks.map((d, i) => ({ d, v: g.fact[i] })).filter((p): p is { d: string; v: number } => p.v != null && t(p.d) <= t(g.date));
  if (g.now.kg != null && !fact.some((p) => p.d === g.date)) fact.push({ d: g.date, v: g.now.kg });
  const now = fact[fact.length - 1];
  const end = g.milestone.date;
  let pace: number | null = null;
  if (now && g.forecast.date) {
    const slope = (g.milestone.kg - now.v) / Math.max(1, t(g.forecast.date) - t(now.d));
    pace = Math.round((now.v + slope * (t(end) - t(now.d))) * 10) / 10;
  } else if (now && /не взять/.test(g.forecast.text)) {
    pace = now.v;
  }
  return { fact, now, end, pace };
}

/** Вес по неделям: точки по датам (старт, понедельники, веха); факт, план и темп — series. */
function Chart({ g }: { g: Goal }) {
  const W = 326, H = 188, L = 8, R = 52, T = 18, B = 26;
  const d0 = t(g.weeks[0]), d1 = t(g.weeks[g.weeks.length - 1]);
  const x = (s: string) => L + ((t(s) - d0) / Math.max(1, d1 - d0)) * (W - L - R);
  const { fact, now, end, pace } = series(g);
  const { lo, hi, grid } = chartRange([...g.plan, ...fact.map((p) => p.v), g.milestone.kg, ...(pace != null ? [pace] : [])]);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const line = (pts: { d: string; v: number }[]) => pts.map((p, i) => `${i ? "L" : "M"}${x(p.d).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  const late = (g.forecast.late_days ?? 0) > 3 || (pace != null && !g.forecast.date);
  // подписи концов — в правом поле: значение на уровне точки, слово под ним; близко к вехе — темп ниже
  const yPace = pace != null ? Math.max(y(pace), Math.abs(y(pace) - y(g.milestone.kg)) < 28 ? y(g.milestone.kg) + 30 : 0) : 0;
  // дата «сейчас» на оси — только когда не налезает на края (подпись дд.мм ~30 px)
  const apart = (a: string, b: string) => Math.abs(x(a) - x(b)) >= 48;
  const axis = [g.weeks[0], ...(now && apart(now.d, g.weeks[0]) && apart(now.d, end) ? [now.d] : []), end];
  return (
    <svg className="fx-chart" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img"
      aria-label={`Вес по неделям: ${now ? `сейчас ${fmt(now.v)}` : "взвешиваний нет"} при плане ${fmt(g.now.plan)}, веха ${fmt(g.milestone.kg)} к ${dm(end)}`}>
      {grid.map((v) => <line key={v} x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="grid" />)}
      {grid.map((v) => <text key={`t${v}`} x={L} y={y(v) - 5} className="ax">{v}</text>)}
      <path d={line(g.weeks.map((d, i) => ({ d, v: g.plan[i] })))} className="plan" />
      {now && pace != null && <path d={`M${x(now.d)},${y(now.v)} L${x(end)},${y(pace)}`} className="pace" />}
      {fact.length > 1 && <path d={line(fact)} className="fact" />}
      {fact.map((p) => <circle key={p.d} cx={x(p.d)} cy={y(p.v)} r={p === now ? 4.5 : 2.5} className={p === now ? "now" : "pt"} />)}
      <circle cx={x(end)} cy={y(g.milestone.kg)} r="4" className="goal" />
      <text x={x(end) + 10} y={y(g.milestone.kg) + 4} className="lb">{fmt(g.milestone.kg)}<tspan className="w" x={x(end) + 10} dy="14">веха</tspan></text>
      {pace != null && <text x={x(end) + 10} y={yPace + 4} className={`lb${late ? " warn" : ""}`}>{fmt(pace)}<tspan className="w" x={x(end) + 10} dy="14">темп</tspan></text>}
      {now && <text x={Math.min(x(now.d) + 8, W - R - 70)} y={y(now.v) + 18} className="lb">{fmt(now.v)} сейчас</text>}
      {axis.map((d, i) => <text key={d} x={x(d)} y={H - 6} className={`ax${i === 0 ? "" : i === axis.length - 1 ? " end" : " mid"}`}>{dm(d)}</text>)}
    </svg>
  );
}

function View({ g, onBack }: { g: Goal; onBack: () => void }) {
  const formula = `${g.parts.map((p) => fmt(p.pts)).join(" + ")} = ${fmt(Math.round(g.parts.reduce((s, p) => s + p.pts, 0) * 10) / 10)} ≈ ${g.pct} %`;
  const f = g.forecast;
  const late = (f.late_days ?? 0) > 3 || (!f.date && !/^прогноз после/.test(f.text));
  const warn = f.date
    ? `По нынешнему темпу ${fmt(g.milestone.kg)} кг к ${dm(f.date, g.date)}: ${f.text}`
    : f.text.charAt(0).toUpperCase() + f.text.slice(1);
  return (
    <Screen>
      <Head title="Цель" sub={g.name} onBack={onBack} />
      <section className="aura-glass fx-card fx-goal2 fx-e" style={step(0)}>
        <div>
          <div className="fx-lbl0">к вехе {fmt(g.milestone.kg)} кг · {dm(g.milestone.date, g.date)}</div>
          <div className="fx-big num">{g.pct}<small>%</small></div>
          <div className="fx-goal2-d"><Delta now={g.pct} prev={g.prev} /><span className="fx-faint">к прошлой записи</span></div>
        </div>
        {g.spark.length > 1 && <div className="fx-goal2-s"><Spark values={g.spark} w={104} h={40} /><span className="fx-faint">{g.spark.length} {plural(g.spark.length, "запись", "записи", "записей")}</span></div>}
      </section>

      <section className="aura-glass fx-card fx-e" style={step(1)}>
        <div className="fx-meter-row"><span className="fx-row-n">Вес по неделям</span><span className="fx-legend"><i className="fact" />факт<i className="plan" />план{series(g).pace != null && <><i className="pace" />темп</>}</span></div>
        <Chart g={g} />
        <div className={`fx-warnline${late ? "" : " ok"}`}>{warn}</div>
      </section>

      <div className="fx-lbl fx-e" style={step(2)}>Из чего {g.pct} %</div>
      <section className="aura-glass fx-card fx-bullets">
        {g.parts.map((p, i) => (
          <div key={p.id} className="fx-bul fx-e" style={step(3 + i)}>
            <div className="fx-meter-row">
              <span>{p.word} <span className="fx-faint">· {p.share} %</span></span>
              <span className="num"><b>{fmt(p.value ?? 0)}</b> {p.value != null && <Delta now={p.value} prev={p.prev} />}</span>
            </div>
            <div className="fx-bar"><i style={{ width: `${p.value ?? 0}%`, background: statusColor(p.value ?? 0) }} /></div>
            <div className={`fx-faint${p.value == null ? " fx-warn" : ""}`}>{p.why}</div>
          </div>
        ))}
        <div className="fx-faint fx-formula num">{formula}</div>
      </section>
    </Screen>
  );
}

/** «Цель» цели: % кода, график веса, из чего процент. Нет вехи по весу — честно, что нужно. */
export function GoalChance({ api, onBack }: { api: FitApi; onBack: () => void }) {
  const [g, setG] = useState<Goal | null | undefined>(undefined);
  const [net, setNet] = useState(false);
  const load = useCallback(async () => {
    setNet(false);
    setG(undefined);
    try { setG(await api.goal()); } catch { setNet(true); }
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  if (net) return <Status title="Цель" kind="net" text="Процент цели не загрузился. Проверь интернет и повтори." onRetry={() => void load()} onBack={onBack} />;
  if (g === undefined) return <Status title="Цель" kind="load" onBack={onBack} />;
  if (g === null) {
    return <Status title="Цель" kind="empty" head="Нет вехи по весу" onBack={onBack}
      text="Процент считается к вехе вида «84 кг к 31.12»: у цели или её подпроекта нужно число килограммов и срок." />;
  }
  return <View g={g} onBack={onBack} />;
}
