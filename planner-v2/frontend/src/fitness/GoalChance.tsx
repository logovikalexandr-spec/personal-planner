import { GOAL } from "./mock";
import { Delta, Head, Obj, PartsRing, Ring, Screen, Spark, fmt, statusColor, step } from "./ui";

// Цель с % (решение Александра 18.10): процент к вехе считает код из действий: вес 40, тренировки 30, питание 30;
// стрелка ▲▼ к прошлой записи, как у индекса жизни. 1 «Кольцо из трёх частей» — дуга части = её доля, налив = значение;
// 2 «График веса к вехе» — факт, план и темп по неделям; 3 «Путь к вехе» — старт, сейчас, веха, дальше на одной линии.

const G = GOAL;
const sum = G.parts.reduce((t, p) => t + Number(p.pts.replace(",", ".")), 0);
const formula = `${G.parts.map((p) => p.pts).join(" + ")} = ${fmt(sum)} ≈ ${G.pct} %`;

function PartRow({ p, i }: { p: (typeof G.parts)[number]; i: number }) {
  return (
    <div className="fx-part fx-e" style={step(1 + i)}>
      <PartsRing parts={G.parts} size={26} only={i} />
      <div className="fx-chg-t">
        <div className="fx-row-n">{p.word} <span className="fx-faint">· доля {p.share} %</span></div>
        <div className="fx-faint">{p.why}</div>
      </div>
      <div className="fx-part-v">
        <b className="num">{p.value}</b><Delta now={p.value} prev={p.prev} />
        <div className="fx-faint num">{p.pts} из {p.share}</div>
      </div>
    </div>
  );
}

function Milestone({ i }: { i: number }) {
  return (
    <section className="fx-in fx-rec fx-e" style={step(i)}>
      <Obj m="goal" className="fx-obj-r" />
      <div className="fx-lbl0">Веха</div>
      <div className="fx-next-t num">{G.milestone.kg} кг к {G.milestone.date}</div>
      <div className="fx-faint num">осталось {G.milestone.left} кг за {G.milestone.days} дней · сейчас {G.now.kg} при плане {G.now.plan}</div>
    </section>
  );
}

/* ── 1 · Кольцо из трёх частей: процент в центре, части по кругу и списком ── */
function V1() {
  return (
    <Screen>
      <Head title="Цель" sub={G.name} />
      <section className="aura-glass fx-card fx-goal1 fx-e" style={step(0)}>
        <PartsRing parts={G.parts} size={232}>
          <div className="fx-ring-c">
            <span className="fx-faint">к вехе {G.milestone.kg} кг</span>
            <b className="fx-big num">{G.pct}<small>%</small></b>
            <Delta now={G.pct} prev={G.prev} />
          </div>
        </PartsRing>
        <div className="fx-parts-l">{G.parts.map((p, i) => <PartRow key={p.id} p={p} i={i} />)}</div>
        <div className="fx-faint fx-formula num">{formula}: баллы частей по их долям</div>
      </section>
      <Milestone i={4} />
    </Screen>
  );
}

/* ── 2 · График веса к вехе: процент и ход за 7 записей, ниже вес по неделям против плана ── */
function Chart() {
  const W = 326, H = 188, L = 8, R = 52, T = 18, B = 26;
  const lo = 78.5, hi = 84.5;
  const x = (i: number) => L + (i / (G.weeks.length - 1)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const path = (vals: number[], from = 0) => vals.map((v, i) => `${i ? "L" : "M"}${x(i + from).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const n = G.fact.length - 1;
  const rate = (G.fact[n] - G.fact[0]) / n;
  const end = G.weeks.length - 1;
  const fc = G.fact[n] + rate * (end - n);
  return (
    <svg className="fx-chart" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img"
      aria-label={`Вес по неделям: сейчас ${G.now.kg} при плане ${G.now.plan}, веха ${G.milestone.kg} к ${G.milestone.date}`}>
      {[80, 82, 84].map((v) => <line key={v} x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="grid" />)}
      {[80, 82, 84].map((v) => <text key={v} x={L} y={y(v) - 5} className="ax">{v}</text>)}
      <path d={path(G.plan)} className="plan" />
      <path d={`M${x(n)},${y(G.fact[n])} L${x(end)},${y(fc)}`} className="pace" />
      <path d={path(G.fact)} className="fact" />
      {G.fact.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={i === n ? 4.5 : 2.5} className={i === n ? "now" : "pt"} />)}
      <circle cx={x(end)} cy={y(G.milestone.kg)} r="4" className="goal" />
      {/* подписи концов — в правом поле, вне линий: значение на уровне точки, слово под ним */}
      <text x={x(end) + 10} y={y(G.milestone.kg) + 4} className="lb">{G.milestone.kg}<tspan className="w" x={x(end) + 10} dy="14">веха</tspan></text>
      <text x={x(end) + 10} y={y(fc) + 4} className="lb warn">{fmt(Math.round(fc * 10) / 10)}<tspan className="w" x={x(end) + 10} dy="14">темп</tspan></text>
      <text x={x(n) + 8} y={y(G.fact[n]) + 18} className="lb">{G.now.kg} сейчас</text>
      {[0, n, end].map((i) => <text key={i} x={x(i)} y={H - 6} className={`ax${i === 0 ? "" : i === end ? " end" : " mid"}`}>{G.weeks[i]}</text>)}
    </svg>
  );
}

function V2() {
  return (
    <Screen>
      <Head title="Цель" sub={G.name} />
      <section className="aura-glass fx-card fx-goal2 fx-e" style={step(0)}>
        <div>
          <div className="fx-lbl0">к вехе {G.milestone.kg} кг · {G.milestone.date}</div>
          <div className="fx-big num">{G.pct}<small>%</small></div>
          <div className="fx-goal2-d"><Delta now={G.pct} prev={G.prev} /><span className="fx-faint">к прошлой записи</span></div>
        </div>
        <div className="fx-goal2-s"><Spark values={G.spark} w={104} h={40} /><span className="fx-faint">7 записей</span></div>
      </section>

      <section className="aura-glass fx-card fx-e" style={step(1)}>
        <div className="fx-meter-row"><span className="fx-row-n">Вес по неделям</span><span className="fx-legend"><i className="fact" />факт<i className="plan" />план<i className="pace" />темп</span></div>
        <Chart />
        <div className="fx-warnline">По нынешнему темпу {G.milestone.kg} кг к {G.forecast.date}: {G.forecast.late}</div>
      </section>

      <div className="fx-lbl fx-e" style={step(2)}>Из чего {G.pct} %</div>
      <section className="aura-glass fx-card fx-bullets">
        {G.parts.map((p, i) => (
          <div key={p.id} className="fx-bul fx-e" style={step(3 + i)}>
            <div className="fx-meter-row"><span>{p.word} <span className="fx-faint">· {p.share} %</span></span><span className="num"><b>{p.value}</b> <Delta now={p.value} prev={p.prev} /></span></div>
            <div className="fx-bar"><i style={{ width: `${p.value}%`, background: statusColor(p.value) }} /></div>
            <div className="fx-faint">{p.why}</div>
          </div>
        ))}
        <div className="fx-faint fx-formula num">{formula}</div>
      </section>
    </Screen>
  );
}

/* ── 3 · Путь к вехе: линия старт → сейчас → веха → дальше; части плитками ── */
function V3() {
  const s = 78.8, e = 88.5;
  const at = (v: number) => `${((v - s) / (e - s)) * 100}%`;
  const stops = [
    { v: 78.8, kg: G.start.kg, d: G.start.date, w: "старт" },
    { v: 80.3, kg: G.now.kg, d: G.now.date, w: "сейчас" },
    { v: 84, kg: String(G.milestone.kg), d: G.milestone.date, w: "веха" },
    { v: 88.5, kg: G.next.kg, d: G.next.date, w: "дальше" },
  ];
  return (
    <Screen>
      <Head title="Цель" sub={G.name} />
      <section className="aura-glass fx-card fx-goal3 fx-e" style={step(0)}>
        <Obj m="goal" className="fx-obj-r lg" />
        <div className="fx-lbl0">к вехе {G.milestone.kg} кг · {G.milestone.date}</div>
        <div className="fx-goal2-d"><b className="fx-big num">{G.pct}<small>%</small></b><Delta now={G.pct} prev={G.prev} /></div>
        <div className="fx-path" aria-label={`Старт ${G.start.kg}, сейчас ${G.now.kg}, веха ${G.milestone.kg}, дальше ${G.next.kg}`}>
          <div className="fx-path-l"><i style={{ width: at(80.3) }} /><b className="plan" style={{ left: at(80.8) }} /></div>
          {stops.map((p) => (
            <div key={p.w} className={`fx-path-s ${p.w === "сейчас" ? "now" : p.w === "веха" ? "goal" : ""}`} style={{ left: at(p.v) }}>
              <i /><b className="num">{p.kg}</b><span className="num">{p.w} · {p.d}</span>
            </div>
          ))}
        </div>
        <div className="fx-faint num">план на сегодня {G.now.plan} · осталось {G.milestone.left} кг за {G.milestone.days} дней</div>
      </section>

      <div className="ah2-bento fx-bento">
        {G.parts.map((p, i) => (
          <div key={p.id} className="aura-glass ah2-tile fx-e" style={step(1 + i)}>
            <div className="ah2-lbl">{p.word} · {p.share} %</div>
            <div className="ah2-day-row"><div className="ah2-frac num">{p.value}</div><Ring pct={p.value} size={44} hole={76} color={statusColor(p.value)} /></div>
            <div className="ah2-sub"><Delta now={p.value} prev={p.prev} /> {p.pts} из {p.share} баллов</div>
          </div>
        ))}
        <div className="aura-glass ah2-tile fx-e" style={step(4)}>
          <div className="ah2-lbl">Темп</div>
          <div className="ah2-frac num fx-warn">{G.forecast.date}</div>
          <div className="ah2-sub">{G.milestone.kg} кг по нынешнему темпу, {G.forecast.late}</div>
        </div>
      </div>
      <div className="fx-faint fx-formula num fx-e" style={step(5)}>{formula}: баллы частей по их долям</div>
    </Screen>
  );
}

export function GoalChance({ v }: { v: 1 | 2 | 3 }) {
  return v === 2 ? <V2 /> : v === 3 ? <V3 /> : <V1 />;
}
