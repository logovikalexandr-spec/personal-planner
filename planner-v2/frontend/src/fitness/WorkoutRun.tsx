import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { clientToday } from "../lib/clientDate";
import { confirmDialog } from "../lib/confirm";
import type { DayPlan, FitApi, PlanEx, Session, Speed, WarmStep } from "./api";
import { exState, plural, restLeft, restMax, scheme, setsIn, short, target, weighted, type ExState, type SetRow } from "./logic";
import { Head, Icon, Ring, Screen, Status, Stepper, fmt, mmss, step } from "./ui";
import { WorkoutSummary } from "./WorkoutSummary";

// Тренировка идёт — «Сборка», выбор Александра 18.10 (вариант 4; 1–3 — в git 442c6c8): список гармошкой («Б1 нажал,
// раскрыл — видишь упражнение, потом нажимаешь на следующий»), под раскрытым — «Отдых» и «Подходы». Подход
// записывается одним нажатием «сколько ещё мог»: запас 3+ · 2 · 1 · отказ (решение 18.10: RPE — кнопками); у взрыва A —
// «Быстро / Просела» (n5). Разминка — «Шаг» (n5). План дня, веса и отдых — от сервера (программа кодом); отдых — от
// нажатия: время подхода хранит сервер, после перезагрузки остаток тот же; «СТАРТ» — на нижней границе отдыха программы.

/** «Сколько ещё мог?» — запас повторов; нажатие записывает подход (RPE: 3+ → 7, 2 → 8, 1 → 9, отказ → 10). */
const RESERVE = [
  { v: 3, label: "3+", sub: "легко" },
  { v: 2, label: "2", sub: "норм" },
  { v: 1, label: "1", sub: "тяжело" },
  { v: 0, label: "0", sub: "отказ" },
];

const haptic = () => (window as any).Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.("success");
const mins = (s: number) => fmt(s / 60);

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
          <span>{s.done ? (s.speed ? (s.speed === "fast" ? "быстро" : "просела") : s.rir == null ? "записан" : `запас ${s.rir === 3 ? "3+" : s.rir}`) : i === cur ? "сейчас" : "подход"}</span>
        </div>
      ))}
    </div>
  );
}

/* ── n5 (18.10): взрыв A — подход отмечается скоростью, не запасом (программа: «каждое — на максимальной скорости;
   скорость упала — подход закончен», вес растёт, только пока скорость не падает — services/program.py). ── */
function SpeedAsk({ n, onLog }: { n: number; onLog: (s: Speed) => void }) {
  return (
    <>
      <div className="fx-ask">Сделал подход {n}? Как шла скорость: нажатие запишет подход и включит отдых</div>
      <div className="fx-rir tall fx-spd" role="group" aria-label="Как шла скорость">
        <button className="fx-rir-b" onClick={() => onLog("fast")}><b>Быстро</b><span>скорость держалась</span></button>
        <button className="fx-rir-b" onClick={() => onLog("slow")}><b>Просела</b><span>подход закончен</span></button>
      </div>
      <div className="fx-faint fx-spd-n">Просела хоть раз: вес держим, пока скорость не вернётся</div>
    </>
  );
}

/* ── отдых: от нажатия по часам сервера ── */
type Rest = { since: number; total: number; max: number; at: number };

/** Плитка «Отдых»: идёт — обратный счёт и «Пропустить»; кончился — «СТАРТ» (Александр 18.10: «хватит сигнала на экране»,
 *  без сообщений бота) и сколько отдыхал; до подхода — ждёт. */
function RestTile({ rest, idle, left, onSkip }: { rest: Rest | null; idle: number; left: number; onSkip: () => void }) {
  const rested = rest ? rest.total - left : 0;
  const st = !rest ? "idle" : left > 0 ? "run" : "end";
  const total = rest?.total ?? idle, max = rest?.max ?? idle;
  return (
    <div className={`aura-glass ah2-tile fx-rtile ${st}`} aria-live="polite">
      <div className="ah2-lbl">{st === "end" ? "Отдых закончился" : "Отдых"}</div>
      <div className="ah2-day-row">
        <div className={`ah2-frac num${st === "end" ? " fx-start" : ""}`}>{st === "run" ? mmss(left) : st === "end" ? "СТАРТ" : mmss(idle)}</div>
        <Ring pct={st === "idle" ? 0 : Math.min(100, (rested / total) * 100)} size={44} hole={76} label={`Отдых ${st === "run" ? mmss(left) : ""}`} />
      </div>
      <div className={`ah2-sub${st === "end" && rested > max ? " fx-warn" : ""}`}>
        {st === "run" ? `по программе ${mins(total)}–${mins(max)} мин` : st === "end" ? `отдых ${mmss(rested)}${rested > max ? ", дольше программы" : ` · можно до ${mmss(max)}`}` : "начнётся после подхода"}
      </div>
      {st === "run" && <button className="fx-pill ghost sm fx-tile-b" onClick={onSkip}>Пропустить</button>}
    </div>
  );
}

/* ── n5 (18.10): разминка программы, 10 мин (plan.warmup): шаги с минутами идут по таймеру, отметка — «Готово»;
   последний шаг раскрывает A1. Отметки и начало шага — на устройстве (переживают перезагрузку). ── */
type WarmSaved = { done: boolean[]; at: number };

function useWarm(key: string, steps: WarmStep[], started: boolean, now: number, onTick: () => void, onDone: () => void) {
  const [w, setW] = useState<WarmSaved>(() => {
    if (started) return { done: steps.map(() => true), at: 0 };
    try {
      const v = JSON.parse(localStorage.getItem(key) ?? "null") as WarmSaved | null;
      if (v && Array.isArray(v.done) && v.done.length === steps.length) return v;
    } catch { /* нет сохранённого — с начала */ }
    return { done: steps.map(() => false), at: Date.now() };
  });
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(w)); } catch { /* приватный режим */ } }, [key, w]);
  const cur = w.done.findIndex((d) => !d);
  const s = cur >= 0 ? steps[cur] : undefined;
  const left = s?.min ? Math.max(0, Math.ceil(s.min * 60 - (now - w.at) / 1000)) : 0;
  const rang = useRef(-1);
  useEffect(() => {
    if (s?.min && left === 0 && rang.current !== cur) { rang.current = cur; haptic(); }
  }, [left, cur, s?.min]);
  const tick = (i: number) => {
    const done = w.done.map((d, j) => (j === i ? !d : d));
    const c = done.findIndex((d) => !d);
    setW({ done, at: c !== cur ? Date.now() : w.at });
    onTick();
    if (c < 0) window.setTimeout(onDone, 700);
  };
  return { steps, done: w.done, cur, left, tick, n: w.done.filter(Boolean).length };
}
type Warm = ReturnType<typeof useWarm>;

function WarmRow({ w, onOpen, k }: { w: Warm; onOpen: () => void; k: number }) {
  const all = w.cur < 0;
  return (
    <button className={`fx-row fx-acc-r fx-e${all ? " done" : ""}`} style={step(k)} onClick={onOpen} aria-expanded="false">
      {all ? <i className="fx-tick lg"><Icon n="check" size={15} /></i> : <span className={`fx-code${w.n ? " on" : ""}`}>W</span>}
      <span className="fx-row-t">
        <span className="fx-row-n">Разминка</span>
        <span className="fx-faint">10 мин · {all ? "сделана" : `шаг ${w.cur + 1}: ${short(w.steps[w.cur].name)}`}</span>
      </span>
      <span className="fx-faint num">{w.n && !all ? `${w.n}/${w.steps.length}` : ""}</span>
      <i className="fx-acc-c"><Icon n="chev" size={16} /></i>
    </button>
  );
}

/** Один шаг крупно, «Готово» — следующий; под ним таймер шага и вся разминка. */
function WarmCard({ w, onClose, first }: { w: Warm; onClose: () => void; first: PlanEx }) {
  const i = Math.max(w.cur, 0), s = w.steps[i], nx = w.steps[i + 1];
  const pct = s.min ? ((s.min * 60 - w.left) / (s.min * 60)) * 100 : 0;
  const all = w.cur < 0;
  return (
    <>
      <section className="aura-glass fx-card fx-acc fx-e" style={step(1)}>
        <button className="fx-acc-h" onClick={onClose} aria-expanded="true">
          <span className={`fx-code${all ? "" : " on"}`}>W</span>
          <span className="fx-dim">Разминка · шаг {i + 1} из {w.steps.length}</span>
          <i className="fx-acc-c up"><Icon n="chev" size={16} /></i>
        </button>
        <h2 className="fx-title">{s.name}</h2>
        {s.how && <p className="fx-whow">{s.how}</p>}
        <div className="fx-sets" style={{ gridTemplateColumns: `repeat(${w.steps.length}, 1fr)` }}>
          {w.steps.map((x, j) => (
            <div key={x.name} className={`fx-set${w.done[j] ? " done" : j === w.cur ? " now" : ""}`}>
              <b className="num">{j + 1}</b><span>{short(x.name)}</span>
            </div>
          ))}
        </div>
        <button className="fx-rir-b fx-spd-main" onClick={() => w.tick(i)}>
          <b>{w.done[i] ? "Вернуть" : "Готово"}</b><span>{nx ? `дальше: ${short(nx.name)}` : `дальше: ${first.code} ${first.name}`}</span>
        </button>
      </section>
      <div className="ah2-bento fx-bento fx-e" style={step(2)}>
        <div className={`aura-glass ah2-tile fx-rtile${s.min && w.left === 0 ? " end" : ""}`} aria-live="polite">
          <div className="ah2-lbl">{s.min ? (w.left ? short(s.name) : `${short(s.name)}: время`) : "Без таймера"}</div>
          <div className="ah2-day-row">
            <div className={`ah2-frac num${s.min && !w.left ? " fx-start" : ""}`}>{s.min ? (w.left ? mmss(w.left) : "ГОТОВО") : "·"}</div>
            {s.min ? <Ring pct={pct} size={44} hole={76} label={`${short(s.name)} ${mmss(w.left)}`} /> : null}
          </div>
          <div className="ah2-sub">{s.min ? `из ${s.min} мин по программе` : "отметь, когда сделал"}</div>
        </div>
        <div className="aura-glass ah2-tile">
          <div className="ah2-lbl">Разминка</div>
          <div className="ah2-frac num">{w.n}<small> / {w.steps.length}</small></div>
          <div className="ah2-sub">потом {first.code} · {first.name}</div>
          <div className="fx-bar fx-tile-bar"><i style={{ width: `${(w.n / w.steps.length) * 100}%` }} /></div>
        </div>
      </div>
    </>
  );
}

/** Тренировка на данных: подходы — сразу на экране, на сервер — списком целиком; нет сети — повтор, пока не уйдёт. */
function Run({ api, plan, session, onBack, onFinish, onSummary }: {
  api: FitApi; plan: DayPlan; session: Session | null; onBack: () => void;
  onFinish: (s: Session) => void; onSummary: () => void;
}) {
  const list = plan.exercises;
  const [ex, setEx] = useState<ExState[]>(() => list.map((e) => exState(e, session?.sets ?? [])));
  const started = ex.some((x) => x.sets.some((s) => s.done));
  const [skew, setSkew] = useState(() => (session?.server_now ? Date.parse(session.server_now) - Date.now() : 0));
  const [created, setCreated] = useState(() => (session?.created_at ? Date.parse(session.created_at) : null));
  const [rest, setRest] = useState<Rest | null>(() => {
    const r = session?.rest;
    const at = r ? list.findIndex((e) => e.exercise_id === r.exercise_id) : -1;
    return r && at >= 0 ? { since: Date.parse(r.since), total: r.rest_s, max: restMax(list[at]), at } : null;
  });
  const [skipped, setSkipped] = useState(false);
  const [open, setOpen] = useState(() => (started ? ex.findIndex((x) => x.sets.some((s) => !s.done)) : -1));
  const [fresh, setFresh] = useState<[number, number]>([-1, -1]);
  const [sync, setSync] = useState<"ok" | "wait">("ok");
  const [finishing, setFinishing] = useState(false);
  const [err, setErr] = useState("");
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // сессия — с первого действия (отметка разминки или подход): открыть экран — ещё не тренировка
  const sid = useRef<number | null>(session?.id ?? null);
  const starting = useRef<Promise<number> | null>(null);
  const take = (s: Session) => {
    if (s.server_now) setSkew(Date.parse(s.server_now) - Date.now());
    if (s.created_at) setCreated(Date.parse(s.created_at));
  };
  const ensure = useCallback(() => {
    if (sid.current != null) return Promise.resolve(sid.current);
    if (!starting.current) {
      starting.current = api.start(plan.date, plan.template.id).then((s) => { sid.current = s.id; take(s); return s.id; });
      starting.current.catch(() => { starting.current = null; });
    }
    return starting.current;
  }, [api, plan.date, plan.template.id]);

  const latest = useRef(setsIn(plan, ex));
  const busy = useRef(false), dirty = useRef(false), retry = useRef<number>();
  const push = useCallback(async (): Promise<boolean> => {
    if (busy.current) { dirty.current = true; return false; }
    busy.current = true;
    window.clearTimeout(retry.current);
    try {
      do {
        dirty.current = false;
        const s = await api.sets(await ensure(), latest.current);
        take(s);
        if (s.rest) {
          const r = s.rest;
          setRest((cur) => (cur && list[cur.at]?.exercise_id === r.exercise_id ? { ...cur, since: Date.parse(r.since), total: r.rest_s } : cur));
        }
      } while (dirty.current);
      setSync("ok");
      return true;
    } catch {
      setSync("wait");
      retry.current = window.setTimeout(() => void push(), 5000);
      return false;
    } finally {
      busy.current = false;
    }
  }, [api, ensure, list]);
  useEffect(() => () => window.clearTimeout(retry.current), []);

  const left = rest ? restLeft(rest.since, rest.total, skew, now) : 0;
  const shown = rest && !skipped && rest.total - left < 30 * 60 ? rest : null; // через полчаса отдых не показываем
  const rang = useRef(0);
  useEffect(() => {
    if (shown && left <= 0 && rang.current !== shown.since) { rang.current = shown.since; haptic(); }
  }, [shown, left]);

  const log = (k: number, rir: number | null, speed?: Speed) => {
    const x = ex[k], cur = x.sets.findIndex((s) => !s.done);
    if (cur < 0) return;
    const sets = x.sets.map((s, i) => (i === cur ? { w: x.w, r: x.r, rir, done: true, ...(speed ? { speed } : {}) } : s));
    const next = ex.map((y, i) => (i === k ? { ...y, sets } : y));
    setEx(next);
    setFresh([k, cur]);
    setRest({ since: Date.now() + skew, total: list[k].rest_s, max: restMax(list[k]), at: k });
    setSkipped(false);
    setErr("");
    latest.current = setsIn(plan, next);
    void push();
    if (sets.every((s) => s.done) && k + 1 < ex.length) window.setTimeout(() => setOpen(k + 1), 700);
  };
  const patch = (k: number, p: { w?: number; r?: number }) => setEx((all) => all.map((y, i) => (i === k ? { ...y, ...p } : y)));
  const done = ex.reduce((t, x) => t + x.sets.filter((s) => s.done).length, 0);
  const total = ex.reduce((t, x) => t + x.sets.length, 0);
  const elapsed = created != null ? Math.max(0, Math.floor((now + skew - created) / 60000)) : null;

  const finish = async () => {
    if (!done) return onBack();
    if (done < total && !(await confirmDialog("Завершить тренировку?", {
      body: `Записано ${done} из ${total} ${plural(total, "подхода", "подходов", "подходов")}. Веса на следующий раз посчитаются по записанным.`,
      confirmText: "Завершить", danger: false,
    }))) return;
    setFinishing(true);
    setErr("");
    try {
      if (sync === "wait" || busy.current) {
        while (busy.current) await new Promise((r) => window.setTimeout(r, 150));
        if (!(await push())) throw new Error("sets");
      }
      const minutes = created != null ? Math.max(1, Math.round((Date.now() + skew - created) / 60000)) : null;
      onFinish(await api.complete(await ensure(), minutes));
    } catch {
      setErr("Нет связи: тренировка не завершена. Подходы на экране целы, нажми ещё раз.");
    } finally {
      setFinishing(false);
    }
  };

  const key = `fx-warm:${plan.template.id}:${plan.date}`;
  const [wOpen, setWOpen] = useState(!started && plan.warmup.length > 0);
  const w = useWarm(key, plan.warmup, started, now, () => void ensure().catch(() => setSync("wait")), () => { setWOpen(false); setOpen(0); });
  const was = useRef(open); // прокрутка — только когда раскрытое сменилось (StrictMode дважды зовёт эффект)
  useEffect(() => {
    if (was.current === open) return;
    was.current = open;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.querySelector(`[data-ex="${open}"]`)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [open]);

  const todayDone = plan.last?.date === plan.date;
  const notes = [
    todayDone ? { t: "Сегодня тренировка уже была", p: "Программа: не два дня подряд. Ниже следующая по кругу, если всё же нужно." }
      : plan.too_soon ? { t: "Вчера была тренировка", p: "Программа просит день отдыха между тренировками." } : null,
    plan.factor_why ? { t: "После перерыва", p: plan.factor_why } : null,
  ].filter(Boolean) as { t: string; p: string }[];

  return (
    <Screen>
      <Head title={plan.template.name} sub={plan.block?.label ?? "вне блоков программы"} onBack={onBack} />
      {notes.length > 0 && (
        <section className="fx-in fx-why fx-e" style={step(0)}>
          {notes.map((n) => <Fragment key={n.t}><div className="fx-lbl0">{n.t}</div><p>{n.p}</p></Fragment>)}
          {todayDone && <button className="fx-link" onClick={onSummary}>Открыть итог</button>}
        </section>
      )}
      <div className="fx-list">
        {plan.warmup.length > 0 && list.length > 0 && (wOpen && open < 0
          ? <WarmCard w={w} onClose={() => setWOpen(false)} first={list[0]} />
          : <WarmRow w={w} k={1} onOpen={() => { setWOpen(true); setOpen(-1); }} />)}
        {list.map((e, k) => {
          const x = ex[k], n = x.sets.filter((s) => s.done).length, all = n === x.sets.length;
          const cur = x.sets.findIndex((s) => !s.done), goal = target(e);
          const head = `${scheme(e)}${goal ? ` · цель ${goal}` : ""}`;
          const how = [e.note, e.why].filter(Boolean).join(" · ");
          return k === open ? (
            <Fragment key={e.te_id}>
              <section data-ex={k} className="aura-glass fx-card fx-acc fx-e" style={step(2 + Math.min(k, 4))}>
                <button className="fx-acc-h" onClick={() => setOpen(-1)} aria-expanded="true">
                  <span className={`fx-code${all ? "" : " on"}`}>{e.code}</span>
                  <span className="fx-dim">{head}</span>
                  <i className="fx-acc-c up"><Icon n="chev" size={16} /></i>
                </button>
                <h2 className="fx-title">{e.name}</h2>
                {how && <p className="fx-whow">{how}</p>}
                <SetChips sets={x.sets} cur={cur} fresh={fresh[0] === k ? fresh[1] : -1} cols={Math.max(x.sets.length, 3)} />
                {all ? (
                  <div className="fx-faint">Все подходы записаны: {x.sets.length}</div>
                ) : (
                  <>
                    <div className="fx-steps" style={weighted(e) ? undefined : { gridTemplateColumns: "1fr" }}>
                      {weighted(e) && <Stepper label="Вес" value={x.w} unit={e.unit} step={e.step} onChange={(v) => patch(k, { w: v })} />}
                      <Stepper label="Повторы" value={x.r} unit="повт." step={1} min={1} onChange={(v) => patch(k, { r: v })} />
                    </div>
                    {e.role === "power" ? (
                      <SpeedAsk n={cur + 1} onLog={(s) => log(k, null, s)} />
                    ) : (
                      <>
                        <div className="fx-ask">Сделал подход {cur + 1}? Нажми, сколько ещё мог: это запишет подход и включит отдых</div>
                        <Reserve onLog={(rir) => log(k, rir)} tall />
                      </>
                    )}
                  </>
                )}
              </section>
              <div className="ah2-bento fx-bento fx-e" style={step(3 + Math.min(k, 4))}>
                <RestTile rest={shown} idle={e.rest_s} left={left} onSkip={() => setSkipped(true)} />
                <div className="aura-glass ah2-tile">
                  <div className="ah2-lbl">Подходы</div>
                  <div className="ah2-frac num">{done}<small> / {total}</small></div>
                  <div className="ah2-sub">{elapsed != null ? `${elapsed} мин идёт` : "начнётся с разминки"}</div>
                  <div className="fx-bar fx-tile-bar"><i style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>
                </div>
              </div>
              {sync === "wait" && <div className="fx-faint fx-warn fx-sync" role="status">Нет связи: подходы записаны здесь и уйдут на сервер, когда она вернётся</div>}
            </Fragment>
          ) : (
            <button key={e.te_id} data-ex={k} className={`fx-row fx-acc-r fx-e${all ? " done" : ""}`} style={step(2 + Math.min(k, 4))}
              onClick={() => setOpen(k)} aria-expanded="false">
              {all ? <i className="fx-tick lg"><Icon n="check" size={15} /></i> : <span className={`fx-code${n ? " on" : ""}`}>{e.code}</span>}
              <span className="fx-row-t">
                <span className="fx-row-n">{e.name}</span>
                <span className="fx-faint">{scheme(e)}{goal ? ` · ${goal}` : ""}{e.note ? ` · ${e.note}` : ""}</span>
              </span>
              <span className="fx-faint num">{n ? `${n}/${x.sets.length}` : ""}</span>
              <i className="fx-acc-c"><Icon n="chev" size={16} /></i>
            </button>
          );
        })}
        {open < 0 && sync === "wait" && <div className="fx-faint fx-warn fx-sync" role="status">Нет связи: отметки уйдут на сервер, когда она вернётся</div>}
        {err && <div className="fx-faint fx-warn fx-sync" role="alert">{err}</div>}
      </div>
      <div className="fx-dock">
        <button className={`fx-pill${done && done === total ? "" : " ghost"}`} onClick={() => void finish()} disabled={finishing}>
          {finishing ? "Завершаю" : done ? "Завершить тренировку" : "Закрыть"}
        </button>
      </div>
    </Screen>
  );
}

type View =
  | { kind: "load" } | { kind: "net" } | { kind: "none" }
  | { kind: "run"; plan: DayPlan; session: Session | null }
  | { kind: "sum"; session: Session };

/** Тренировка цели: план дня с сервера → тренировка → «Завершить» → итог с письмом AURA.
 *  templateId — тренировка, выбранная на главной «Тренировок»; без него — следующая по кругу. */
export function WorkoutRun({ api, onBack, templateId }: { api: FitApi; onBack: () => void; templateId?: number }) {
  const [v, setV] = useState<View>({ kind: "load" });
  const load = useCallback(async () => {
    setV({ kind: "load" });
    try {
      const plan = await api.next(clientToday(), templateId);
      if (!plan) return setV({ kind: "none" });
      const session = plan.session_id ? await api.session(plan.session_id) : null;
      setV({ kind: "run", plan, session });
    } catch {
      setV({ kind: "net" });
    }
  }, [api, templateId]);
  useEffect(() => { void load(); }, [load]);

  const today = async (date: string) => {
    try {
      const s = (await api.sessions()).find((x) => x.completed && x.date === date);
      if (s) setV({ kind: "sum", session: s });
    } catch { /* нет связи — остаёмся на плане */ }
  };

  if (v.kind === "load") return <Status title="Тренировка" kind="load" onBack={onBack} />;
  if (v.kind === "net") {
    return <Status title="Тренировка" kind="net" text="План тренировки не загрузился. Проверь интернет и повтори." onRetry={() => void load()} onBack={onBack} />;
  }
  if (v.kind === "none") {
    return <Status title="Тренировка" kind="empty" head="Программы нет" text="У цели нет тренировок программы. Программу ставит тренер AURA." onBack={onBack} />;
  }
  if (v.kind === "sum") return <WorkoutSummary api={api} session={v.session} onDone={onBack} />;
  return <Run api={api} plan={v.plan} session={v.session} onBack={onBack}
    onFinish={(s) => setV({ kind: "sum", session: s })} onSummary={() => void today(v.plan.date)} />;
}
