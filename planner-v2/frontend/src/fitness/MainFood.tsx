import { useEffect, useState, type ReactNode } from "react";
import type { NDay, NMeal, NWeekDay } from "../api";
import type { Day, FitApi } from "./api";
import { Camera, MealRow, PhotoCard, PlanSlot, type Shot } from "./FoodDay";
import { dayCards, plural } from "./logic";
import { Head, Ring, Screen, fmt, step } from "./ui";

// Главная «Питания» в облике AURA (Александр 18.10: «где меню которое мы составили … А в трекере калорий тоже недельное
// расписание»; выбор 19.10 — вид 3 «Лента дней» «с большими карточками завтрак и бла бла как делали», виды 1 и 2 — в
// git a383ffa): дни недели лентой, выбранный день кольцом с БЖУ; сегодня — «Сними тарелку» экрана дня (выбор 18.10
// «Сборка»), снимок уходит туда же; меню дня — карточками экрана дня: съеденное фото или строкой, дальше — «по плану»
// (сегодня — со своей камерой). Неделя — плитками дней (стенд preview-main-mock).
// Съедено — только отмеченные приёмы (как считает сервер); прошедший день без отметок — «нет данных», будущий — по плану.

const WD = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
const WD_FULL = ["Воскресенье", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота"];
const MON = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

const at = (iso: string) => new Date(iso + "T00:00:00");
const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const add = (iso: string, n: number) => { const d = at(iso); d.setDate(d.getDate() + n); return isoOf(d); };
const dm = (iso: string) => `${at(iso).getDate()} ${MON[at(iso).getMonth()]}`;
const pctOf = (v: number, t: number) => (t > 0 ? Math.round((v / t) * 100) : 0);

type Tot = { kcal: number; protein: number; fat: number; carb: number };
const sumDone = (ms: NMeal[]): Tot => ms.filter((m) => m.status === "done").reduce(
  (a, m) => ({ kcal: a.kcal + m.kcal, protein: a.protein + m.protein, fat: a.fat + m.fat, carb: a.carb + m.carb }),
  { kcal: 0, protein: 0, fat: 0, carb: 0 });
const sumAll = (ms: NMeal[]): Tot => sumDone(ms.map((m) => ({ ...m, status: "done" })));
const MACRO = [
  { k: "protein", word: "Белок" },
  { k: "carb", word: "Углеводы" },
  { k: "fat", word: "Жиры" },
] as const;
const mealsN = (n: number) => `${n} ${plural(n, "приём", "приёма", "приёмов")}`;

type Kind = "now" | "plan" | "done" | "miss";
type Props = {
  api: FitApi; goalName: string; today: string; monday: string; day: NDay; week: NWeekDay[];
  view: "over" | "week"; onView: (v: "over" | "week") => void; onBack: () => void; onOpenDay: (iso: string, shot?: Shot) => void;
  onTarget: () => void; loadDay: (iso: string) => Promise<NDay>; children?: ReactNode;
};

/** Неделя: дни, что с каждым (сделано, сегодня, план, пропуск), средняя за записанные. */
function weekOf(p: Props) {
  const days = Array.from({ length: 7 }, (_, i) => add(p.monday, i));
  const by = new Map(p.week.map((w) => [w.date, w]));
  const kind = (iso: string): Kind =>
    iso === p.today ? "now" : iso > p.today ? "plan" : (by.get(iso)?.done ?? 0) > 0 ? "done" : "miss";
  const rec = days.filter((d) => (by.get(d)?.done ?? 0) > 0);
  const avg = rec.length ? Math.round(rec.reduce((s, d) => s + (by.get(d)?.kcal ?? 0), 0) / rec.length) : 0;
  const a = at(days[0]), b = at(days[6]);
  const range = a.getMonth() === b.getMonth() ? `${a.getDate()}–${dm(days[6])}` : `${dm(days[0])} – ${dm(days[6])}`;
  return { days, by, kind, rec, avg, range, t: p.day.target, eaten: sumDone(p.day.meals) };
}
type Week = ReturnType<typeof weekOf>;
type Part = { p: Props; w: Week };

export function MainFood(p: Props) {
  const w = weekOf(p);
  const week = p.view === "week";
  // неделя и обзор — один оверлей: на смену вида — к началу
  useEffect(() => { document.querySelector(".wl-overlay")?.scrollTo(0, 0); }, [p.view]);
  return (
    <>
      <Screen key={p.view} className="fx-main fx-mf">
        <Head title={week ? "Неделя" : "Питание"} sub={week ? w.range : p.goalName} onBack={week ? () => p.onView("over") : p.onBack}
          onMore={week ? undefined : p.onTarget} more="gear" moreLabel="Цель питания" />
        {week ? <WeekTiles p={p} w={w} /> : <Body p={p} w={w} />}
      </Screen>
      {p.children}
    </>
  );
}

/* ── общее ── */

function NoTarget({ i, kcal }: { i: number; kcal: number }) {
  return (
    <section className="aura-glass fx-card fx-status fx-e" style={step(i)}>
      <div className="fx-next-t">{fmt(kcal)} ккал за день</div>
      <p className="fx-wait">Нормы на день пока нет: её ставит тренер AURA вместе с планом питания.</p>
    </section>
  );
}

/** «Сними тарелку» с главной: снимок открывает сегодняшний день и отправляется там. */
function Snap({ p, i }: { p: Props; i: number }) {
  return <Camera i={i} busy={false} onShot={(file, at) => p.onOpenDay(p.today, { file, at })} />;
}

/** Меню дня карточками экрана дня: съеденное — фото с подписью или строкой, дальше — «по плану»; сегодня у плана своя
 *  камера (снимок встанет к этому приёму). Нажатие на фото — экран дня с разбором. */
function Meals({ p, d, iso, now, from }: { p: Props; d: NDay; iso: string; now: boolean; from: number }) {
  // тот же ответ сервера (/nutrition/day), что у экрана дня: поля плана и фото в типе главной просто не описаны
  const { eaten, plan } = dayCards(d as unknown as Day);
  if (!eaten.length && !plan.length) return <p className="fx-empty fx-dim">Меню на этот день пока нет: его составляет тренер AURA вместе с планом питания.</p>;
  const shoot = (file: File, at: Date, planId: number) => p.onOpenDay(iso, { file, at, planId });
  return (
    <>
      {eaten.map((c, k) => c.photo || c.state !== "ok"
        ? <PhotoCard key={c.id} api={p.api} c={c} i={from + Math.min(k, 4)} open={false} onToggle={() => p.onOpenDay(iso)} />
        : <MealRow key={c.id} api={p.api} c={c} i={from + Math.min(k, 4)} />)}
      {eaten.length > 0 && plan.length > 0 && <div className="fx-lbl">Дальше по плану</div>}
      {plan.map((m, k) => <PlanSlot key={m.id} m={m} i={Math.min(from + eaten.length + k, 8)} busy={false} onShot={now ? shoot : undefined} />)}
    </>
  );
}

/* ── обзор: лента дней, выбранный день, меню ── */

function Body({ p, w }: Part) {
  const [sel, setSel] = useState(p.today);
  const [got, setGot] = useState<Record<string, NDay>>({});
  const d = sel === p.today ? p.day : got[sel];
  const { loadDay } = p;
  useEffect(() => {
    if (sel === p.today || got[sel]) return;
    let on = true;
    loadDay(sel).then((x) => { if (on) setGot((g) => ({ ...g, [sel]: x })); }, () => undefined);
    return () => { on = false; };
  }, [sel, p.today, got, loadDay]);
  const k = w.kind(sel);
  const now = sel === p.today;
  const word = now ? "сегодня" : `${WD[at(sel).getDay()].toLowerCase()} ${dm(sel)}`;
  return (
    <>
      <div className="fx-days7 fx-e" style={step(0)} role="tablist" aria-label="Дни недели">
        {w.days.map((x) => {
          const rec = w.kind(x) === "done" || (x === p.today && w.eaten.kcal > 0);
          return (
            <button key={x} role="tab" aria-selected={x === sel} className={"fx-dd" + (x === sel ? " on" : "") + (x === p.today ? " now" : "")}
              onClick={() => setSel(x)}>
              <span>{WD[at(x).getDay()]}</span>
              <b className="num">{at(x).getDate()}</b>
              <i className={rec ? "rec" : ""} />
            </button>
          );
        })}
      </div>
      {d ? <Day3 key={"d" + sel} d={d} k={k} /> : <section className="aura-glass fx-card"><div className="fx-skel"><i /><i /><i /></div></section>}
      {now && <Snap p={p} i={2} />}

      <div className="fx-lbl">Меню · {word}</div>
      {d && <Meals key={"m" + sel} p={p} d={d} iso={sel} now={now} from={3} />}

      <div className={"fx-dock" + (now ? " one" : "")}>
        {!now && <button className="fx-pill" onClick={() => p.onOpenDay(sel)}>Открыть день</button>}
        <button className="fx-pill ghost" onClick={() => p.onView("week")}>Неделя</button>
      </div>
    </>
  );
}

function Day3({ d, k }: { d: NDay; k: Kind }) {
  const t = d.target, e = sumDone(d.meals);
  if (!t.kcal) return <NoTarget i={1} kcal={e.kcal} />;
  const plan = k === "plan";
  const src = plan ? sumAll(d.meals) : e;
  const pc = pctOf(src.kcal, t.kcal);
  const doneN = d.meals.filter((m) => m.status === "done").length;
  const lines = plan ? [`${mealsN(d.meals.length)} по меню`]
    : k === "now" ? (src.kcal < t.kcal ? [`До нормы ≈ ${fmt(t.kcal - src.kcal)} ккал`, `и ${fmt(Math.max(0, t.protein - src.protein))} г белка`] : ["Норма дня набрана"])
      : [doneN ? `Отмечено ${doneN} из ${mealsN(d.meals.length)}` : "Ничего не отмечено"];
  return (
    <section className={"aura-glass fx-card fx-d3 fx-e" + (plan ? " plan" : "")} style={step(1)}>
      <div className="fx-d3-top">
        <Ring pct={pc} size={104} hole={84} color={plan ? "var(--aura-lav)" : undefined} label={`${plan ? "По меню" : "Съедено"} ${src.kcal} из ${t.kcal} ккал`}>
          <div className="fx-ring-c"><b className={"num" + (pc >= 100 ? " sm" : "")}>{pc}<small>%</small></b></div>
        </Ring>
        <div className="fx-d3-k">
          <div className="fx-lbl0">{plan ? "По меню" : "Съедено"}</div>
          <div className="fx-kcal num">{fmt(src.kcal)} <small>из {fmt(t.kcal)} ккал</small></div>
          {lines.map((s, i) => <div key={s} className={"fx-faint num" + (i ? " fx-l2" : "")}>{s}</div>)}
        </div>
      </div>
      <div className="fx-macros">
        {MACRO.map((m) => (
          <div key={m.k}>
            <div className="fx-meter-row"><span>{m.word}</span><span className="num">{fmt(src[m.k])} из {fmt(t[m.k])} г</span></div>
            <div className="fx-bar"><i style={{ width: `${Math.min(100, pctOf(src[m.k], t[m.k]))}%` }} /></div>
          </div>
        ))}
      </div>
    </section>
  );
}

function WeekTiles({ p, w }: Part) {
  return (
    <div className="ah2-bento fx-bento">
      {w.days.map((d, i) => {
        const x = w.by.get(d), k = w.kind(d), pc = x ? pctOf(x.kcal, w.t.kcal) : 0;
        return (
          <button key={d} className={`aura-glass ah2-tile fx-dt ${k} fx-e`} style={step(i)} onClick={() => p.onOpenDay(d)}>
            <span className="ah2-lbl">{k === "now" ? "Сегодня" : `${WD[at(d).getDay()]} ${dm(d)}`}</span>
            {k === "plan" ? (
              <><span className="ah2-frac fx-dt-v num">{x?.total ?? 0}</span><span className="ah2-sub">{plural(x?.total ?? 0, "приём", "приёма", "приёмов")} по плану</span></>
            ) : (
              <>
                <span className="ah2-frac fx-dt-v num">{fmt(x?.kcal ?? 0)}</span>
                <span className="ah2-sub num">{x && x.done ? `Б ${fmt(x.protein)} · У ${fmt(x.carb)} · Ж ${fmt(x.fat)}` : k === "now" ? "пока ничего" : "нет данных"}</span>
                <span className="fx-dt-r"><Ring pct={pc} size={40} hole={76}><b className="num">{pc}</b></Ring></span>
              </>
            )}
          </button>
        );
      })}
      <div className="aura-glass ah2-tile fx-e" style={step(7)}>
        <span className="ah2-lbl">В среднем</span>
        <span className="ah2-frac fx-dt-v num">{fmt(w.avg)}</span>
        <span className="ah2-sub num">ккал · {pctOf(w.avg, w.t.kcal)}% нормы</span>
        <span className="ah2-sub num">записано {w.rec.length} из 7 дней</span>
      </div>
    </div>
  );
}
