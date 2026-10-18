import { Fragment, useEffect, useRef, useState } from "react";
import { RESERVE, WARMUP, WORKOUT, type Exercise, type SetRow, type Speed } from "./mock";
import { Head, Icon, Obj, Ring, Screen, fmt, mmss, step } from "./ui";

// Тренировка идёт (варианты 18.10). Подход записывается одним нажатием «сколько ещё мог»: запас 3+ · 2 · 1 · отказ
// (решение Александра 18.10: RPE — кнопками); вес и повторы стоят из программы, правятся шагом. После записи — отдых
// по программе. 1 «Фокус» — одно упражнение крупно; 2 «Лента» — вся тренировка, текущее раскрыто; 3 «Бенто» — плитки;
// 4 «Сборка» — выбор Александра 18.10: список гармошкой, раскрытое — как в 1, под ним «Отдых» и «Подходы» из 3.
// Внутри 4 — варианты n5 (18.10): разминка (warm 1–3) и «быстро / просела» у взрыва A (speed 1–3).

const now = WORKOUT.exercises.find((e) => e.state === "now")!;
const nextEx = WORKOUT.exercises.find((e) => e.state === "next")!;

/** Живой подход на стенде: нажатие записывает подход и запускает отдых. */
function useRun() {
  const [sets, setSets] = useState<SetRow[]>(now.sets!);
  const [w, setW] = useState(85);
  const [r, setR] = useState(4);
  const [left, setLeft] = useState(WORKOUT.rest.left);
  const [fresh, setFresh] = useState(-1);
  useEffect(() => {
    const id = window.setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(id);
  }, []);
  const cur = sets.findIndex((s) => !s.done);
  const log = (rir: number) => {
    if (cur < 0) return;
    setSets((all) => all.map((s, i) => (i === cur ? { w, r, rir, done: true } : s)));
    setFresh(cur);
    setLeft(WORKOUT.rest.total);
  };
  const done = WORKOUT.setsDone + sets.filter((s) => s.done).length - 2;
  return { sets, cur, w, r, setW, setR, left, log, fresh, done };
}
type Run = ReturnType<typeof useRun>;

function Reserve({ onLog, off = false, tall = false }: { onLog: (rir: number) => void; off?: boolean; tall?: boolean }) {
  return (
    <div className={`fx-rir${tall ? " tall" : ""}`} role="group" aria-label="Сколько ещё мог">
      {RESERVE.map((o) => (
        <button key={o.v} className="fx-rir-b" onClick={() => onLog(o.v)} disabled={off}>
          <b>{o.label}</b><span>{o.sub}</span>
        </button>
      ))}
    </div>
  );
}

function SetChips({ sets, cur, fresh, cols }: { sets: SetRow[]; cur: number; fresh: number; cols?: number }) {
  return (
    <div className="fx-sets" style={cols ? { gridTemplateColumns: `repeat(${cols}, 1fr)` } : undefined}>
      {sets.map((s, i) => (
        <div key={i} className={`fx-set${s.done ? " done" : i === cur ? " now" : ""}${i === fresh ? " fresh" : ""}`}>
          <b className="num">{s.done ? (s.w ? `${fmt(s.w)} × ${s.r}` : `× ${s.r}`) : i + 1}</b>
          <span>{s.done ? (s.speed ? (s.speed === "fast" ? "быстро" : "просела") : `запас ${s.rir === 3 ? "3+" : s.rir}`) : i === cur ? "сейчас" : "подход"}</span>
        </div>
      ))}
    </div>
  );
}

function Stepper({ value, unit, step: d, onChange, label }: {
  value: number; unit: string; step: number; onChange: (v: number) => void; label: string;
}) {
  return (
    <div className="fx-step" aria-label={label}>
      <button className="fx-round sm" aria-label={`${label} меньше`} onClick={() => onChange(value - d)}><Icon n="minus" size={18} /></button>
      <div className="fx-step-v"><b className="num">{String(value).replace(".", ",")}</b><span>{unit}</span></div>
      <button className="fx-round sm" aria-label={`${label} больше`} onClick={() => onChange(value + d)}><Icon n="plus" size={18} /></button>
    </div>
  );
}

function Rest({ run, compact = false }: { run: Run; compact?: boolean }) {
  const pct = (run.left / WORKOUT.rest.total) * 100;
  return (
    <div className={`fx-rest${compact ? " compact" : ""}`}>
      <Ring pct={pct} size={compact ? 40 : 52} hole={compact ? 76 : 80} label={`Отдых ${mmss(run.left)}`}>
        <Icon n="timer" size={compact ? 16 : 18} />
      </Ring>
      <div className="fx-rest-t">
        <div className="fx-lbl0">{run.left > 0 ? "Отдых" : "Отдых закончился"}</div>
        <div className="fx-rest-v"><b className="num">{mmss(run.left)}</b><span> из {mmss(WORKOUT.rest.total)}</span></div>
      </div>
      <button className="fx-pill ghost sm" onClick={() => undefined}>Пропустить</button>
    </div>
  );
}

function Dock() {
  return (
    <div className="fx-dock">
      <button className="fx-pill ghost">Завершить тренировку</button>
    </div>
  );
}

/* ── 1 · Фокус: одно упражнение крупно, ниже отдых, почему этот вес и что дальше ── */
function V1() {
  const run = useRun();
  return (
    <Screen>
      <Head title={WORKOUT.title} sub={WORKOUT.block} />
      <div className="fx-chips fx-e" style={step(0)}>
        <span className="fx-chip"><b className="num">{run.done}</b> из {WORKOUT.setsTotal} подходов</span>
        <span className="fx-chip"><b className="num">{WORKOUT.elapsed}</b> мин идёт</span>
      </div>

      <section className="aura-glass fx-card fx-e" style={step(1)}>
        <div className="fx-ex-top"><span className="fx-code">{now.code}</span><span className="fx-dim">{now.scheme} · цель {now.target}</span></div>
        <h2 className="fx-title">{now.name}</h2>
        <SetChips sets={run.sets} cur={run.cur} fresh={run.fresh} />
        <div className="fx-steps">
          <Stepper label="Вес" value={run.w} unit="кг" step={2.5} onChange={run.setW} />
          <Stepper label="Повторы" value={run.r} unit="повт." step={1} onChange={run.setR} />
        </div>
        <div className="fx-ask">Сколько ещё мог? Нажатие запишет подход {run.cur + 1}</div>
        <Reserve onLog={run.log} off={run.cur < 0} tall />
      </section>

      <section className="aura-glass fx-card sm fx-e" style={step(2)}><Rest run={run} /></section>

      <section className="fx-in fx-why fx-e" style={step(3)}>
        <Obj m="advice" className="fx-obj-r" />
        <div className="fx-lbl0">Почему {now.target}</div>
        <p>{WORKOUT.why}</p>
      </section>

      <section className="fx-in fx-next fx-e" style={step(4)}>
        <Obj m="next" className="fx-obj-r" />
        <div className="fx-lbl0">Дальше · {nextEx.code}</div>
        <div className="fx-next-t">{nextEx.name}</div>
        <div className="fx-faint">{nextEx.scheme} · {nextEx.target}</div>
      </section>
      <Dock />
    </Screen>
  );
}

/* ── 2 · Лента: вся тренировка списком; сделанное свёрнуто, текущее раскрыто с подходами ── */
function V2() {
  const run = useRun();
  const pct = (run.done / WORKOUT.setsTotal) * 100;
  return (
    <Screen>
      <Head title={WORKOUT.title} sub={WORKOUT.block} />
      <div className="fx-meter fx-e" style={step(0)}>
        <div className="fx-meter-row"><span><b className="num">{run.done}</b> из {WORKOUT.setsTotal} подходов</span><span className="fx-faint num">{WORKOUT.elapsed} мин</span></div>
        <div className="fx-bar"><i style={{ width: `${pct}%` }} /></div>
      </div>

      <div className="fx-list">
        {WORKOUT.exercises.map((e, k) =>
          e.state === "now" ? (
            <section key={e.code} className="aura-glass fx-card fx-e" style={step(1 + Math.min(k, 4))}>
              <div className="fx-ex-top"><span className="fx-code on">{e.code}</span><span className="fx-dim">{e.scheme} · цель {e.target}</span></div>
              <h2 className="fx-title sm">{e.name}</h2>
              <div className="fx-table" role="table">
                <div className="fx-tr th" role="row"><span>подход</span><span>кг</span><span>повт.</span><span>запас</span></div>
                {run.sets.map((s, i) => (
                  <div key={i} role="row" className={`fx-tr${s.done ? " done" : i === run.cur ? " now" : ""}${i === run.fresh ? " fresh" : ""}`}>
                    <span>{s.done ? <i className="fx-tick"><Icon n="check" size={13} /></i> : i + 1}</span>
                    <span className="num">{i === run.cur ? run.w : s.w}</span>
                    <span className="num">{i === run.cur ? run.r : s.r}</span>
                    <span className="num">{s.done ? (s.rir === 3 ? "3+" : s.rir) : i === run.cur ? "?" : ""}</span>
                  </div>
                ))}
              </div>
              {run.cur >= 0 && <><div className="fx-ask">Подход {run.cur + 1}: сколько ещё мог?</div><Reserve onLog={run.log} off={run.cur < 0} /></>}
              <div className="fx-sep" />
              <Rest run={run} compact />
            </section>
          ) : (
            <div key={e.code} className={`fx-row fx-e${e.state === "done" ? " done" : ""}`} style={step(1 + Math.min(k, 4))}>
              {e.state === "done" ? <i className="fx-tick lg"><Icon n="check" size={15} /></i> : <span className="fx-code">{e.code}</span>}
              <div className="fx-row-t">
                <div className="fx-row-n">{e.name}</div>
                <div className="fx-faint">{e.scheme} · {e.target}{e.note ? ` · ${e.note}` : ""}</div>
              </div>
            </div>
          ),
        )}
      </div>
      <Dock />
    </Screen>
  );
}

/* ── 3 · Бенто: подход широкой плиткой, вокруг плитки отдыха, счёта, «почему» и «дальше», ниже карта тренировки ── */
function V3() {
  const run = useRun();
  const pct = (run.left / WORKOUT.rest.total) * 100;
  return (
    <Screen>
      <Head title={WORKOUT.title} sub={WORKOUT.block} />
      <section className="aura-glass fx-card fx-e" style={step(0)}>
        <div className="fx-ex-top"><span className="fx-code on">{now.code}</span><span className="fx-dim">подход {run.cur + 1} из {run.sets.length}</span></div>
        <h2 className="fx-title sm">{now.name}</h2>
        <div className="fx-hero-num"><b className="num">{run.w}</b><small>кг</small><em>×</em><b className="num">{run.r}</b><small>повт.</small></div>
        <SetChips sets={run.sets} cur={run.cur} fresh={run.fresh} />
        <div className="fx-ask">Сколько ещё мог?</div>
        <Reserve onLog={run.log} off={run.cur < 0} />
      </section>

      <div className="ah2-bento fx-bento">
        <div className="aura-glass ah2-tile fx-e" style={step(1)}>
          <div className="ah2-lbl">Отдых</div>
          <div className="ah2-day-row"><div className="ah2-frac num">{mmss(run.left)}</div><Ring pct={pct} size={44} hole={76} /></div>
          <div className="ah2-sub">из {mmss(WORKOUT.rest.total)} по программе</div>
        </div>
        <div className="aura-glass ah2-tile fx-e" style={step(2)}>
          <div className="ah2-lbl">Подходы</div>
          <div className="ah2-frac num">{run.done}<small> / {WORKOUT.setsTotal}</small></div>
          <div className="ah2-sub">{WORKOUT.elapsed} мин идёт</div>
        </div>
        <div className="aura-glass ah2-tile ah2-next fx-wide fx-e" style={step(3)}>
          <Obj m="advice" className="ah2-obj" />
          <div className="ah2-lbl">Почему {now.target}</div>
          <div className="fx-tile-p">{WORKOUT.why}</div>
        </div>
      </div>

      <div className="fx-lbl fx-e" style={step(4)}>Дальше: {nextEx.name} · {nextEx.target}</div>
      <div className="fx-map fx-e" style={step(5)}>
        {WORKOUT.exercises.map((e) => (
          <span key={e.code} className={`fx-mapc ${e.state}`}>
            {e.state === "done" ? <Icon n="check" size={13} /> : null}<b>{e.code}</b>{e.short ?? e.name}
          </span>
        ))}
      </div>
      <Dock />
    </Screen>
  );
}

/* ── 4 · Сборка (Александр 18.10): «должен быть список… Б1 нажал, раскрыл — видишь упражнение, потом нажимаешь на
   следующий»; раскрытое — как в «Фокусе», ниже отдых и подходы — из «Бенто». Отдых — по блоку программы
   (тренер/программа.md): A 2–3 мин, B 3–4, C 1,5–2; у D в программе отдыха нет — как у C. Нажатие «сколько ещё мог»
   записывает подход и запускает отдых; кольцо наливается до нижней границы, на ней — «СТАРТ» и вибрация Telegram;
   последний подход упражнения раскрывает следующее. ── */

const REST: Record<string, [number, number]> = { A: [120, 180], B: [180, 240], C: [90, 120], D: [90, 120] };
const restOf = (code: string) => REST[code[0]] ?? REST.C;
const mins = (s: number) => fmt(s / 60);

function load(target: string) {
  const m = target.match(/^([\d,.]+)\s*(кг|см)/);
  return m ? { w: Number(m[1].replace(",", ".")), unit: m[2], d: m[2] === "см" ? 5 : 2.5 } : { w: 0, unit: "", d: 0 };
}
function plan(scheme: string) {
  const m = scheme.match(/(\d+)\s*×\s*(\d+)/);
  return { n: Number(m?.[1] ?? 3), r: Number(m?.[2] ?? 8) };
}

type Start = { list: Exercise[]; open: number; rest: { at: number; left: number; total: number; on: boolean }; elapsed: number };
const START: Start = {
  list: WORKOUT.exercises, open: WORKOUT.exercises.findIndex((e) => e.state === "now"),
  rest: { at: WORKOUT.exercises.findIndex((e) => e.state === "now"), left: WORKOUT.rest.left, total: WORKOUT.rest.total, on: true },
  elapsed: WORKOUT.elapsed,
};

function useWorkout(start: Start = START) {
  const list = start.list;
  const [ex, setEx] = useState(() =>
    list.map((e) => {
      const u = load(e.target), p = plan(e.scheme);
      const sets: SetRow[] = e.sets ?? Array.from({ length: p.n }, () => ({ w: u.w, r: p.r, rir: e.state === "done" ? 2 : null, done: e.state === "done" }));
      const next = sets.find((s) => !s.done);
      return { sets, w: next?.w ?? u.w, r: next?.r ?? p.r };
    }),
  );
  const [open, setOpen] = useState(start.open);
  const [rest, setRest] = useState(start.rest);
  const [fresh, setFresh] = useState<[number, number]>([-1, -1]);
  useEffect(() => {
    const id = window.setInterval(() => setRest((s) => (s.on ? { ...s, left: s.left - 1 } : s)), 1000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    // отдых кончился — вибрация Telegram (работает, пока Mini App на экране)
    if (rest.on && rest.left === 0) (window as any).Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.("success");
  }, [rest.on, rest.left]);
  const log = (k: number, rir: number | null, speed?: Speed, reps?: number) => {
    const x = ex[k], cur = x.sets.findIndex((s) => !s.done);
    if (cur < 0) return;
    const sets = x.sets.map((s, i) => (i === cur ? { w: x.w, r: reps ?? x.r, rir, done: true, ...(speed ? { speed } : {}) } : s));
    setEx((all) => all.map((y, i) => (i === k ? { ...y, sets } : y)));
    setFresh([k, cur]);
    const [min] = restOf(list[k].code);
    setRest({ at: k, left: min, total: min, on: true });
    if (sets.every((s) => s.done) && k + 1 < ex.length) window.setTimeout(() => setOpen(k + 1), 700);
  };
  const patch = (k: number, p: { w?: number; r?: number }) => setEx((all) => all.map((y, i) => (i === k ? { ...y, ...p } : y)));
  const done = ex.reduce((t, x) => t + x.sets.filter((s) => s.done).length, 0);
  const total = ex.reduce((t, x) => t + x.sets.length, 0);
  return { list, elapsed: start.elapsed, ex, open, setOpen, rest, skip: () => setRest((s) => ({ ...s, on: false })), log, patch, fresh, done, total };
}
type Wk = ReturnType<typeof useWorkout>;

/** Плитка «Отдых» из «Бенто»: идёт — обратный счёт и «Пропустить»; кончился — «СТАРТ» (Александр 18.10: «хватит сигнала
 *  на экране», без сообщений бота) и сколько отдыхал; до подхода — ждёт. */
function RestTile({ wk }: { wk: Wk }) {
  const r = wk.rest;
  const [min, max] = restOf(wk.list[r.at].code);
  const rested = r.total - r.left;
  const st = !r.on ? "idle" : r.left > 0 ? "run" : "end";
  return (
    <div className={`aura-glass ah2-tile fx-rtile ${st}`} aria-live="polite">
      <div className="ah2-lbl">{st === "end" ? "Отдых закончился" : "Отдых"}</div>
      <div className="ah2-day-row">
        <div className={`ah2-frac num${st === "end" ? " fx-start" : ""}`}>{st === "run" ? mmss(r.left) : st === "end" ? "СТАРТ" : mmss(min)}</div>
        <Ring pct={st === "idle" ? 0 : Math.min(100, (rested / r.total) * 100)} size={44} hole={76} label={`Отдых ${st === "run" ? mmss(r.left) : ""}`} />
      </div>
      <div className={`ah2-sub${st === "end" && rested > max ? " fx-warn" : ""}`}>
        {st === "run" ? `по программе ${mins(min)}–${mins(max)} мин` : st === "end" ? `отдых ${mmss(rested)}${rested > max ? ", дольше программы" : ` · можно до ${mmss(max)}`}` : "начнётся после подхода"}
      </div>
      {st === "run" && <button className="fx-pill ghost sm fx-tile-b" onClick={wk.skip}>Пропустить</button>}
    </div>
  );
}

/* ── n5 (18.10): взрыв A — подход отмечается скоростью, не запасом (программа: «каждое — на максимальной скорости;
   скорость упала — подход закончен», вес и высота растут, только пока скорость не падает — services/program.py).
   1 «Две кнопки» — быстро и просела поровну; 2 «Главная» — быстро крупно (обычный случай), просела — запасной; 3 «Повторы» —
   все быстро или нажать повтор, на котором скорость упала: подход кончается на нём. ── */
type Lv = 1 | 2 | 3;

function SpeedAsk({ v, n, reps, hold, onLog }: { v: Lv; n: number; reps: number; hold: string; onLog: (s: Speed, r?: number) => void }) {
  if (v === 1)
    return (
      <>
        <div className="fx-ask">Сделал подход {n}? Как шла скорость: нажатие запишет подход и включит отдых</div>
        <div className="fx-rir tall fx-spd" role="group" aria-label="Как шла скорость">
          <button className="fx-rir-b" onClick={() => onLog("fast")}><b>Быстро</b><span>скорость держалась</span></button>
          <button className="fx-rir-b" onClick={() => onLog("slow")}><b>Просела</b><span>подход закончен</span></button>
        </div>
        <div className="fx-faint fx-spd-n">Просела хоть раз: {hold} держим, пока скорость не вернётся</div>
      </>
    );
  if (v === 2)
    return (
      <>
        <div className="fx-ask">Подход {n} шёл быстро? Нажатие запишет его и включит отдых</div>
        <button className="fx-rir-b fx-spd-main" onClick={() => onLog("fast")}><b>Быстро</b><span>все {reps} на скорости</span></button>
        <button className="fx-pill ghost sm fx-spd-alt" onClick={() => onLog("slow")}>Скорость просела</button>
      </>
    );
  return (
    <>
      <div className="fx-ask">Подход {n}: скорость упала? Нажми повтор, на котором упала, подход закончится на нём</div>
      <div className="fx-sets fx-reps" style={{ gridTemplateColumns: `repeat(${reps}, 1fr)` }} role="group" aria-label="Повтор, на котором упала скорость">
        {Array.from({ length: reps }, (_, i) => (
          <button key={i} className="fx-set fx-rep" onClick={() => onLog("slow", i + 1)}><b className="num">{i + 1}</b><span>упала тут</span></button>
        ))}
      </div>
      <button className="fx-rir-b fx-spd-main" onClick={() => onLog("fast")}><b>Все быстро</b><span>записать подход {n}</span></button>
    </>
  );
}

/* ── n5 (18.10): разминка программы, 10 мин (WARMUP): шаги с минутами идут по таймеру, отметка — нажатием; последний
   шаг раскрывает A1, как последний подход раскрывает следующее упражнение. 1 «Список» — W первой строкой гармошки,
   внутри шаги с таймером в строке; 2 «Шаг» — как «Фокус»: один шаг крупно, под ним плитки таймера и разминки;
   3 «Полоса» — над списком полоса шагов-капсул, список свёрнут; сделана — полоса становится строкой, раскрывается A1. ── */
function useWarm(onDone: () => void) {
  const [done, setDone] = useState(() => WARMUP.map((_, i) => i === 0));
  const [left, setLeft] = useState(192); // стенд: скакалка идёт, 3:12 из 5:00
  const cur = done.findIndex((d) => !d);
  useEffect(() => {
    const id = window.setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    if (left === 0 && cur >= 0 && WARMUP[cur].min) (window as any).Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.("success");
  }, [left, cur]);
  const tick = (i: number) => {
    const next = done.map((d, j) => (j === i ? !d : d));
    const c = next.findIndex((d) => !d);
    setDone(next);
    if (c >= 0 && c !== cur) setLeft((WARMUP[c].min ?? 0) * 60);
    if (c < 0) window.setTimeout(onDone, 700);
  };
  return { done, cur, left, tick, n: done.filter(Boolean).length };
}
type Warm = ReturnType<typeof useWarm>;

const stepTime = (w: Warm, i: number) => {
  const m = WARMUP[i].min;
  return m ? (i === w.cur ? mmss(w.left) : `${m} мин`) : "";
};

function WarmRow({ w, onOpen, k }: { w: Warm; onOpen: () => void; k: number }) {
  const all = w.cur < 0;
  return (
    <button className={`fx-row fx-acc-r fx-e${all ? " done" : ""}`} style={step(k)} onClick={onOpen} aria-expanded="false">
      {all ? <i className="fx-tick lg"><Icon n="check" size={15} /></i> : <span className={`fx-code${w.n ? " on" : ""}`}>W</span>}
      <span className="fx-row-t">
        <span className="fx-row-n">Разминка</span>
        <span className="fx-faint">10 мин · {all ? "сделана" : `шаг ${w.cur + 1}: ${WARMUP[w.cur].short}`}</span>
      </span>
      <span className="fx-faint num">{w.n && !all ? `${w.n}/${WARMUP.length}` : ""}</span>
      <i className="fx-acc-c"><Icon n="chev" size={16} /></i>
    </button>
  );
}

function WarmHead({ w, onClose, sub }: { w: Warm; onClose: () => void; sub: string }) {
  return (
    <button className="fx-acc-h" onClick={onClose} aria-expanded="true">
      <span className={`fx-code${w.cur < 0 ? "" : " on"}`}>W</span>
      <span className="fx-dim">{sub}</span>
      <i className="fx-acc-c up"><Icon n="chev" size={16} /></i>
    </button>
  );
}

/** 1 «Список»: шаги строками, у идущего — таймер. */
function Warm1({ w, onClose }: { w: Warm; onClose: () => void }) {
  return (
    <section className="aura-glass fx-card fx-acc fx-e" style={step(1)}>
      <WarmHead w={w} onClose={onClose} sub="10 мин · без усталости" />
      <h2 className="fx-title">Разминка</h2>
      <div className="fx-wsteps">
        {WARMUP.map((s, i) => (
          <button key={s.name} className={`fx-wstep${w.done[i] ? " done" : i === w.cur ? " now" : ""}`} onClick={() => w.tick(i)} aria-pressed={w.done[i]}>
            {w.done[i] ? <i className="fx-tick"><Icon n="check" size={13} /></i> : <span className="fx-wnum num">{i + 1}</span>}
            <span className="fx-row-t">
              <span className="fx-row-n">{s.name}</span>
              {s.how && i === w.cur && <span className="fx-faint">{s.how}</span>}
            </span>
            <span className={`fx-wmin num${i === w.cur && s.min ? " on" : ""}`}>{stepTime(w, i)}</span>
          </button>
        ))}
      </div>
      <div className="fx-faint">Сделал шаг, нажми его. После последнего откроется A1</div>
    </section>
  );
}

/** 2 «Шаг»: один шаг крупно, «Готово» — следующий; под ним таймер шага и вся разминка. */
function Warm2({ w, onClose, first }: { w: Warm; onClose: () => void; first: Exercise }) {
  const i = Math.max(w.cur, 0), s = WARMUP[i], nx = WARMUP[i + 1];
  const pct = s.min ? ((s.min * 60 - w.left) / (s.min * 60)) * 100 : 0;
  return (
    <>
      <section className="aura-glass fx-card fx-acc fx-e" style={step(1)}>
        <WarmHead w={w} onClose={onClose} sub={`Разминка · шаг ${i + 1} из ${WARMUP.length}`} />
        <h2 className="fx-title">{s.name}</h2>
        {s.how && <p className="fx-whow">{s.how}</p>}
        <div className="fx-sets" style={{ gridTemplateColumns: `repeat(${WARMUP.length}, 1fr)` }}>
          {WARMUP.map((x, j) => (
            <div key={x.name} className={`fx-set${w.done[j] ? " done" : j === w.cur ? " now" : ""}`}>
              <b className="num">{j + 1}</b><span>{x.short}</span>
            </div>
          ))}
        </div>
        <button className="fx-rir-b fx-spd-main" onClick={() => w.tick(i)}>
          <b>Готово</b><span>{nx ? `дальше: ${nx.short}` : `дальше: ${first.code} ${first.name}`}</span>
        </button>
      </section>
      <div className="ah2-bento fx-bento fx-e" style={step(2)}>
        <div className={`aura-glass ah2-tile fx-rtile${s.min && w.left === 0 ? " end" : ""}`} aria-live="polite">
          <div className="ah2-lbl">{s.min ? (w.left ? s.short : `${s.short}: время`) : "Без таймера"}</div>
          <div className="ah2-day-row">
            <div className={`ah2-frac num${s.min && !w.left ? " fx-start" : ""}`}>{s.min ? (w.left ? mmss(w.left) : "ГОТОВО") : "·"}</div>
            {s.min ? <Ring pct={pct} size={44} hole={76} label={`${s.short} ${mmss(w.left)}`} /> : null}
          </div>
          <div className="ah2-sub">{s.min ? `из ${s.min} мин по программе` : "отметь, когда сделал"}</div>
        </div>
        <div className="aura-glass ah2-tile">
          <div className="ah2-lbl">Разминка</div>
          <div className="ah2-frac num">{w.n}<small> / {WARMUP.length}</small></div>
          <div className="ah2-sub">потом {first.code} · {first.short ?? first.name}</div>
          <div className="fx-bar fx-tile-bar"><i style={{ width: `${(w.n / WARMUP.length) * 100}%` }} /></div>
        </div>
      </div>
    </>
  );
}

/** 3 «Полоса»: шаги капсулами над списком; сделана — строкой. */
function Warm3({ w }: { w: Warm }) {
  if (w.cur < 0)
    return (
      <div className="fx-row done fx-warm3 fx-e" style={step(0)}>
        <i className="fx-tick lg"><Icon n="check" size={15} /></i>
        <span className="fx-row-t"><span className="fx-row-n">Разминка</span><span className="fx-faint">10 мин · сделана</span></span>
      </div>
    );
  return (
    <section className="aura-glass fx-card sm fx-warm3 fx-e" style={step(0)}>
      <div className="fx-ex-top"><span className="fx-lbl0">Разминка · 10 мин</span><span className="fx-faint num">{w.n} / {WARMUP.length}</span></div>
      <div className="fx-map">
        {WARMUP.map((s, i) => (
          <button key={s.name} className={`fx-mapc fx-wchip ${w.done[i] ? "done" : i === w.cur ? "now" : ""}`} onClick={() => w.tick(i)} aria-pressed={w.done[i]}>
            {w.done[i] ? <Icon n="check" size={13} /> : null}{s.short}{stepTime(w, i) ? <b className="num">{stepTime(w, i)}</b> : null}
          </button>
        ))}
      </div>
    </section>
  );
}

/** Стенд n5: та же тренировка до начала — разминка идёт (warm) или идёт A1 после первого быстрого подхода (speed). */
function startFor(warm: number, speed: number): Start {
  if (!warm && !speed) return START;
  const list: Exercise[] = WORKOUT.exercises.map((e, k) => ({
    ...e, note: undefined, sets: undefined, state: k === 0 && speed ? "now" : "next",
  }));
  if (speed) {
    const a = list[0];
    a.sets = Array.from({ length: 4 }, (_, i) => ({ w: 65, r: 3, rir: null, done: i === 0, ...(i === 0 ? { speed: "fast" as const } : {}) }));
    return { list, open: 0, rest: { at: 0, left: 94, total: 120, on: true }, elapsed: 14 };
  }
  return { list, open: -1, rest: { at: 0, left: 120, total: 120, on: false }, elapsed: 4 };  // пока разминка, ниже всё свёрнуто
}

function V4({ warm = 0, speed = 0 }: { warm?: 0 | Lv; speed?: 0 | Lv }) {
  const wk = useWorkout(startFor(warm, speed));
  const [wOpen, setWOpen] = useState(warm === 1 || warm === 2);
  const w = useWarm(() => { setWOpen(false); wk.setOpen(0); });
  const was = useRef(wk.open);   // прокрутка — только когда раскрытое сменилось (StrictMode дважды зовёт эффект)
  useEffect(() => {
    if (was.current === wk.open) return;
    was.current = wk.open;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.querySelector(`[data-ex="${wk.open}"]`)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [wk.open]);
  const warmOpen = (warm === 1 || warm === 2) && wOpen && wk.open < 0;
  const shift = warm === 1 || warm === 2 ? 1 : 0;
  return (
    <Screen>
      <Head title={WORKOUT.title} sub={WORKOUT.block} />
      {warm === 3 && <Warm3 w={w} />}
      <div className="fx-list">
        {(warm === 1 || warm === 2) && (warmOpen
          ? (warm === 1 ? <Warm1 w={w} onClose={() => setWOpen(false)} /> : <Warm2 w={w} onClose={() => setWOpen(false)} first={wk.list[0]} />)
          : <WarmRow w={w} k={1} onOpen={() => { setWOpen(true); wk.setOpen(-1); }} />)}
        {wk.list.map((e, k) => {
          const x = wk.ex[k], n = x.sets.filter((s) => s.done).length, all = n === x.sets.length;
          const cur = x.sets.findIndex((s) => !s.done), u = load(e.target);
          const power = speed > 0 && e.code.startsWith("A");
          return k === wk.open ? (
            <Fragment key={e.code}>
              <section data-ex={k} className="aura-glass fx-card fx-acc fx-e" style={step(1 + shift + Math.min(k, 4))}>
                <button className="fx-acc-h" onClick={() => wk.setOpen(-1)} aria-expanded="true">
                  <span className={`fx-code${all ? "" : " on"}`}>{e.code}</span>
                  <span className="fx-dim">{e.scheme} · цель {e.target}</span>
                  <i className="fx-acc-c up"><Icon n="chev" size={16} /></i>
                </button>
                <h2 className="fx-title">{e.name}</h2>
                <SetChips sets={x.sets} cur={cur} fresh={wk.fresh[0] === k ? wk.fresh[1] : -1} cols={Math.max(x.sets.length, 3)} />
                {all ? (
                  <div className="fx-faint">Все подходы записаны: {x.sets.length}{e.note ? ` · ${e.note}` : ""}</div>
                ) : (
                  <>
                    <div className="fx-steps" style={u.d ? undefined : { gridTemplateColumns: "1fr" }}>
                      {u.d > 0 && <Stepper label="Вес" value={x.w} unit={u.unit} step={u.d} onChange={(w) => wk.patch(k, { w })} />}
                      <Stepper label="Повторы" value={x.r} unit="повт." step={1} onChange={(r) => wk.patch(k, { r })} />
                    </div>
                    {power ? (
                      <SpeedAsk v={speed as Lv} n={cur + 1} reps={x.r} hold={u.unit === "см" ? "высоту" : "вес"} onLog={(s, r) => wk.log(k, null, s, r)} />
                    ) : (
                      <>
                        <div className="fx-ask">Сделал подход {cur + 1}? Нажми, сколько ещё мог: это запишет подход и включит отдых</div>
                        <Reserve onLog={(rir) => wk.log(k, rir)} tall />
                      </>
                    )}
                  </>
                )}
              </section>
              <div className="ah2-bento fx-bento fx-e" style={step(2 + shift + Math.min(k, 4))}>
                <RestTile wk={wk} />
                <div className="aura-glass ah2-tile">
                  <div className="ah2-lbl">Подходы</div>
                  <div className="ah2-frac num">{wk.done}<small> / {wk.total}</small></div>
                  <div className="ah2-sub">{wk.elapsed} мин идёт</div>
                  <div className="fx-bar fx-tile-bar"><i style={{ width: `${(wk.done / wk.total) * 100}%` }} /></div>
                </div>
              </div>
            </Fragment>
          ) : (
            <button key={e.code} data-ex={k} className={`fx-row fx-acc-r fx-e${all ? " done" : ""}`} style={step(1 + shift + Math.min(k, 4))}
              onClick={() => wk.setOpen(k)} aria-expanded="false">
              {all ? <i className="fx-tick lg"><Icon n="check" size={15} /></i> : <span className={`fx-code${n ? " on" : ""}`}>{e.code}</span>}
              <span className="fx-row-t">
                <span className="fx-row-n">{e.name}</span>
                <span className="fx-faint">{e.scheme} · {e.target}{e.note ? ` · ${e.note}` : ""}</span>
              </span>
              <span className="fx-faint num">{n ? `${n}/${x.sets.length}` : ""}</span>
              <i className="fx-acc-c"><Icon n="chev" size={16} /></i>
            </button>
          );
        })}
      </div>
      <Dock />
    </Screen>
  );
}

export function WorkoutRun({ v, warm = 0, speed = 0 }: { v: 1 | 2 | 3 | 4; warm?: 0 | Lv; speed?: 0 | Lv }) {
  return v === 4 ? <V4 warm={warm} speed={speed} /> : v === 2 ? <V2 /> : v === 3 ? <V3 /> : <V1 />;
}
