import { useEffect, useState } from "react";
import { Num } from "../components/TodayHero";
import type { ChangeItem, FitApi, Goal, Session } from "./api";
import { dayShort, dm, fmt, letterWait, plural } from "./logic";
import { Delta, DirMark, Head, Obj, Ring, Screen, statusColor, step } from "./ui";

// Итог после «Завершить» — сборка 18.10 (вариант 4; 1–3 — в git 442c6c8; Александр: «понравились два экрана, соединяем
// все эти элементы в один»): плитки, ниже письмо AURA. Новые веса ставит код по правилам программы сразу (changes),
// разбор пишет AURA на Mac (coach_note — придёт позже, экран спрашивает сам), цель пересчитывает код (GET …/goal).

const num = (v: number | null) => (v == null ? "" : fmt(v));

function ChangeRow({ c, i }: { c: ChangeItem; i: number }) {
  return (
    <div className="fx-chg fx-e" style={step(i)}>
      <DirMark dir={c.dir} />
      <div className="fx-chg-t">
        <div className="fx-row-n">{c.name}</div>
        <div className="fx-faint">{c.why}</div>
      </div>
      <div className="fx-chg-v num">
        {c.dir === "hold" ? <b>{num(c.to)}</b> : <><s>{num(c.from)}</s><b>{num(c.to)}</b></>}<small>{c.unit}</small>
      </div>
    </div>
  );
}

/** Плитки итога: цель кольцом с ▲▼, длительность, неделя, рекорд (нет рекорда — нет плитки). */
function Tiles({ s, goal }: { s: Session; goal: Goal | null }) {
  const work = s.sets.filter((x) => x.done && !x.is_warmup);
  const kg = new Set((s.plan?.exercises ?? []).filter((e) => e.load === "kg").map((e) => e.exercise_id));
  const tonnage = work.reduce((t, x) => t + (kg.has(x.exercise_id) ? x.weight * x.reps : 0), 0) / 1000;
  const rec = s.changes?.records?.[0];
  const train = goal?.parts.find((p) => p.id === "train");
  return (
    <div className="ah2-bento fx-bento">
      {goal && (
        <div className="aura-glass ah2-tile fx-wide fx-goal-t fx-e" style={step(0)}>
          <Ring pct={goal.pct} size={72} hole={82} color={statusColor(goal.pct)} />
          <div>
            <div className="ah2-lbl">Цель «{fmt(goal.milestone.kg)} кг к {dm(goal.milestone.date, goal.date)}»</div>
            <div className="fx-big md num">{goal.pct}<small>%</small> <Delta now={goal.pct} prev={goal.prev} /></div>
            {train?.value != null && (
              <div className="ah2-sub">
                {train.word} {train.prev != null && train.prev !== train.value ? `${fmt(train.prev)} → ` : ""}{fmt(train.value)} с этой тренировкой
              </div>
            )}
          </div>
        </div>
      )}
      <div className="aura-glass ah2-tile fx-e" style={step(1)}>
        <div className="ah2-lbl">Длилась</div>
        <div className="ah2-frac num">{s.duration_minutes != null ? <Num v={s.duration_minutes} /> : "·"}<small> мин</small></div>
        <div className="ah2-sub">{work.length} {plural(work.length, "подход", "подхода", "подходов")}{tonnage > 0 ? ` · ${fmt(Math.round(tonnage * 10) / 10)} т` : ""}</div>
      </div>
      {goal && (
        <div className="aura-glass ah2-tile ah2-next fx-e" style={step(2)}>
          <Obj m="week" className="ah2-obj" />
          <div className="ah2-lbl">Неделя</div>
          <div className="ah2-frac num">{goal.week.done}<small> / {goal.week.total}</small></div>
          <div className="ah2-sub">тренировки сделано</div>
        </div>
      )}
      {rec && (
        <div className="aura-glass ah2-tile ah2-next fx-wide fx-e" style={step(3)}>
          <Obj m="important" className="ah2-obj" />
          <div className="ah2-lbl">Рекорд</div>
          <div className="ah2-title">{rec.name} {fmt(rec.weight)} × {rec.reps}</div>
          <div className="ah2-sub">тяжелее прежнего на {fmt(Math.round((rec.weight - rec.prev) * 10) / 10)} {rec.unit}</div>
        </div>
      )}
    </div>
  );
}

/** Письмо AURA: разбор словами, веса на следующий раз внутри письма; письма ещё нет — честно, где оно. */
function Letter({ s, at }: { s: Session; at: number }) {
  const paras = (s.coach_note ?? "").split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const items = s.changes?.items ?? [];
  const same = Math.max(0, (s.plan?.exercises.length ?? 0) - items.length);
  return (
    <section className="aura-glass fx-card fx-letter fx-e" style={step(at)}>
      <div className="fx-letter-h"><Obj m="aura" className="fx-obj-in" /><div><div className="fx-row-n">AURA</div><div className="fx-faint">разбор тренировки</div></div></div>
      {paras.length ? paras.slice(0, 2).map((p, i) => <p key={i}>{p}</p>) : <p className="fx-wait" role="status">{letterWait(s.aura_at)}</p>}
      <div className="fx-in fx-chgs">
        <div className="fx-lbl0">Поставлено на следующий раз</div>
        {items.map((c, i) => <ChangeRow key={c.te_id} c={c} i={at + 1 + Math.min(i, 3)} />)}
        {same > 0 && <div className="fx-faint fx-more">{items.length ? "ещё " : ""}{same}: без изменений</div>}
      </div>
      {paras.slice(2).map((p, i) => <p key={i}>{p}</p>)}
    </section>
  );
}

export function WorkoutSummary({ api, session, onDone }: { api: FitApi; session: Session; onDone: () => void }) {
  const [s, setS] = useState(session);
  const [goal, setGoal] = useState<Goal | null>(null);
  useEffect(() => { api.goal().then(setGoal, () => setGoal(null)); }, [api]);
  useEffect(() => {
    // письмо пишет AURA на Mac: пока его нет — спрашиваем раз в 20 с (и после возврата на экран)
    if (s.coach_note) return;
    const ask = () => api.session(s.id).then(setS, () => undefined);
    const id = window.setInterval(ask, 20_000);
    const vis = () => { if (document.visibilityState === "visible") void ask(); };
    document.addEventListener("visibilitychange", vis);
    return () => { window.clearInterval(id); document.removeEventListener("visibilitychange", vis); };
  }, [api, s.id, s.coach_note]);
  const title = s.plan?.template.name ?? "Тренировка";
  return (
    <Screen>
      <Head title="Итог тренировки" sub={`${title} · ${dayShort(s.date)}`} onBack={onDone} />
      <Tiles s={s} goal={goal} />
      <Letter s={s} at={4} />
      <div className="fx-dock"><button className="fx-pill" onClick={onDone}>Готово</button></div>
    </Screen>
  );
}
