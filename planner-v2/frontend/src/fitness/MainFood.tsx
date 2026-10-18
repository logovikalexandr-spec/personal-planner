import { useEffect, useState, type ReactNode } from "react";
import type { NDay, NMeal, NWeekDay } from "../api";
import type { MainVariant } from "../lib/skin";
import { Camera, type Shot } from "./FoodDay";
import { plural } from "./logic";
import { Head, Icon, Obj, Ring, Screen, fmt, step } from "./ui";

// Главная «Питания» в облике AURA (Александр 18.10: «где меню которое мы составили … А в трекере калорий тоже недельное
// расписание»). Три вида на выбор номером — ?main=1|2|3 (стенд preview-main-mock):
// 1 «Кольцо дня» — съеденное кольцом с БЖУ, карточка «Сними тарелку», меню дня, неделя кольцами;
// 2 «Бенто» — плитки «Сегодня» и белок/углеводы/жиры, «Сними тарелку», меню дня, неделя столбиками;
// 3 «Лента дней» — дни недели лентой, выбранный день кольцом и его меню (сегодня — с «Сними тарелку»); неделя — плитками.
// «Сними тарелку» — карточка экрана дня (выбор 18.10 «Сборка»), снимок уходит туда же и отправляется там.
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
  { k: "protein", word: "Белок", cls: "p" },
  { k: "carb", word: "Углеводы", cls: "c" },
  { k: "fat", word: "Жиры", cls: "f" },
] as const;
const mealsN = (n: number) => `${n} ${plural(n, "приём", "приёма", "приёмов")}`;

type Kind = "now" | "plan" | "done" | "miss";
type Props = {
  variant: MainVariant; goalName: string; today: string; monday: string; day: NDay; week: NWeekDay[];
  view: "over" | "week"; onView: (v: "over" | "week") => void; onBack: () => void; onOpenDay: (iso: string, shot?: Shot) => void;
  onTarget: () => void; loadDay: (iso: string) => Promise<NDay>; children?: ReactNode;
};

/** Неделя — общая для трёх видов. */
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
      <Screen key={p.view} className={`fx-main fx-mf${p.variant}`}>
        <Head title={week ? "Неделя" : "Питание"} sub={week ? w.range : p.goalName} onBack={week ? () => p.onView("over") : p.onBack}
          onMore={week ? undefined : p.onTarget} more="gear" moreLabel="Цель питания" />
        {week
          ? (p.variant === "3" ? <Week3 p={p} w={w} /> : <WeekRows p={p} w={w} chart={p.variant === "2"} />)
          : p.variant === "1" ? <V1 p={p} w={w} /> : p.variant === "2" ? <V2 p={p} w={w} /> : <V3 p={p} w={w} />}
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

/** Меню дня строками: время, приём, БЖУ, ккал, отметка. Сегодня — следующий по плану обведён, дальше — бледнее. */
function Menu({ meals, when, from, onOpen }: { meals: NMeal[]; when: Kind; from: number; onOpen: () => void }) {
  if (!meals.length) return <p className="fx-empty fx-dim">Меню на этот день пока нет: его составляет тренер AURA вместе с планом питания.</p>;
  const next = when === "now" ? meals.find((m) => m.status !== "done") : undefined;
  return (
    <div className="fx-list">
      {meals.map((m, i) => {
        const done = m.status === "done";
        const cls = done ? " ok" : m === next ? " next" : when === "plan" ? "" : " plan";
        return (
          <button key={m.id} className={"fx-row fx-tap fx-menu fx-e" + cls} style={step(from + i)} onClick={onOpen}>
            <span className="fx-mt num">{m.time ?? ""}</span>
            <span className="fx-row-t">
              <span className="fx-row-n">{m.name}</span>
              <span className="fx-faint num">Б {fmt(m.protein)} · У {fmt(m.carb)} · Ж {fmt(m.fat)}</span>
            </span>
            <span className="fx-meal-k num">{fmt(m.kcal)}<small> ккал</small></span>
            {done ? <span className="fx-tick"><Icon n="check" size={14} /></span> : <span className="fx-tick o" />}
          </button>
        );
      })}
    </div>
  );
}

/** Неделя столбиками: высота — % нормы (пунктир — 100 %), сегодня — ember, будущее — пустой пунктир. */
function WeekBars({ p, w, i, big }: Part & { i: number; big?: boolean }) {
  const inner = (
    <>
      <span className="fx-wkc-h">
        <span className="fx-row-n">{big ? "Калории по дням" : w.range}</span>
        <span className="fx-dim num">{w.rec.length} из 7 дней</span>
      </span>
      <span className={"fx-bars" + (big ? " lg" : "")}>
        {w.days.map((d) => {
          const x = w.by.get(d), k = w.kind(d), pc = x ? pctOf(x.kcal, w.t.kcal) : 0;
          return (
            <span key={d} className={"fx-bc " + k}>
              {big && <em className="num">{k === "plan" ? "" : `${pc}%`}</em>}
              <span className="fx-bc-c"><i style={{ height: `${k === "plan" ? 0 : Math.min(120, pc) / 1.2}%` }} /></span>
              <span className="fx-bc-d">{WD[at(d).getDay()]}</span>
            </span>
          );
        })}
      </span>
      {big
        ? <span className="fx-faint num">В среднем {fmt(w.avg)} ккал · {pctOf(w.avg, w.t.kcal)}% нормы</span>
        : <span className="fx-wkc-f">Все дни недели <Icon n="chev" size={14} /></span>}
    </>
  );
  return big
    ? <section className="aura-glass fx-card fx-wkc fx-e" style={step(i)}>{inner}</section>
    : <button className="aura-glass fx-card fx-tap fx-wkc fx-e" style={step(i)} onClick={() => p.onView("week")}>{inner}</button>;
}

/** Неделя строками (виды 1 и 2): кольцо % нормы, день, съедено и БЖУ. */
function WeekRows({ p, w, chart }: Part & { chart: boolean }) {
  return (
    <>
      {chart ? <WeekBars p={p} w={w} i={0} big /> : (
        <section className="aura-glass fx-card fx-wsum fx-e" style={step(0)}>
          <div><div className="fx-lbl0">Записано</div><div className="ah2-frac num">{w.rec.length}<small> из 7 дней</small></div></div>
          <div>
            <div className="fx-lbl0">В среднем</div>
            <div className="ah2-frac num">{fmt(w.avg)}<small> ккал</small></div>
            <div className="fx-faint num">{pctOf(w.avg, w.t.kcal)}% нормы</div>
          </div>
        </section>
      )}
      <div className="fx-list">
        {w.days.map((d, i) => {
          const x = w.by.get(d), k = w.kind(d), pc = x ? pctOf(x.kcal, w.t.kcal) : 0;
          const sub = k === "plan" ? [`по плану · ${mealsN(x?.total ?? 0)}`]
            : x && x.done ? [`${fmt(x.kcal)} из ${fmt(w.t.kcal)} ккал`, `Б ${fmt(x.protein)} · У ${fmt(x.carb)} · Ж ${fmt(x.fat)}`]
              : [k === "now" ? "пока ничего не отмечено" : "нет данных"];
          return (
            <button key={d} className={"fx-row fx-tap fx-wrow fx-e " + k} style={step(1 + i)} onClick={() => p.onOpenDay(d)}>
              <Ring pct={k === "plan" ? 0 : pc} size={44} hole={78}><b className="num">{k === "plan" ? "" : pc}</b></Ring>
              <span className="fx-row-t">
                <span className="fx-row-n">{WD_FULL[at(d).getDay()]} · {dm(d)}{k === "now" ? " · сегодня" : ""}</span>
                {sub.map((s) => <span key={s} className="fx-faint num">{s}</span>)}
              </span>
              <span className="fx-chev"><Icon n="chev" size={18} /></span>
            </button>
          );
        })}
      </div>
    </>
  );
}

/* ── 1 «Кольцо дня» ── */

function V1({ p, w }: Part) {
  const { t, eaten } = w;
  const leftK = Math.max(0, t.kcal - eaten.kcal), leftP = Math.max(0, t.protein - eaten.protein);
  return (
    <>
      {t.kcal ? (
        <section className="aura-glass fx-card fx-e" style={step(0)}>
          <div className="fx-day">
            <Ring pct={pctOf(eaten.kcal, t.kcal)} size={148} hole={86} label={`Съедено ${eaten.kcal} из ${t.kcal} ккал`}>
              <div className="fx-ring-c"><b className="num">{fmt(eaten.kcal)}</b><span>из {fmt(t.kcal)} ккал</span></div>
            </Ring>
            <div className="fx-macros rings">
              {MACRO.map((m) => {
                const v = eaten[m.k], g = t[m.k];
                return (
                  <div key={m.k} className="fx-macro">
                    <Ring pct={pctOf(v, g)} size={44} hole={76}><b className="num">{pctOf(v, g)}</b></Ring>
                    <div><div className="fx-row-n">{m.word}</div><div className="fx-faint num">{fmt(v)} из {fmt(g)} г</div></div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="fx-sep" />
          <div className="fx-dim num">{leftK ? `До нормы: ${fmt(leftP)} г белка · ≈ ${fmt(leftK)} ккал` : "Норма дня набрана"}</div>
        </section>
      ) : <NoTarget i={0} kcal={eaten.kcal} />}
      <Snap p={p} i={1} />

      <div className="fx-lbl">Меню на сегодня</div>
      <Menu meals={p.day.meals} when="now" from={2} onOpen={() => p.onOpenDay(p.today)} />

      <div className="fx-lbl">Неделя</div>
      <button className="aura-glass fx-card fx-tap fx-wkc fx-e" style={step(8)} onClick={() => p.onView("week")}>
        <span className="fx-wkc-h"><span className="fx-row-n">{w.range}</span><span className="fx-dim num">{w.rec.length} из 7 дней</span></span>
        <span className="fx-wk7">
          {w.days.map((d) => {
            const x = w.by.get(d), k = w.kind(d), pc = x ? pctOf(x.kcal, t.kcal) : 0;
            return (
              <span key={d} className={"fx-wd " + k}>
                <span>{WD[at(d).getDay()]}</span>
                <Ring pct={k === "plan" ? 0 : pc} size={38} hole={74}><b className="num">{k === "plan" ? "" : pc}</b></Ring>
              </span>
            );
          })}
        </span>
        <span className="fx-wkc-f">Все дни недели <Icon n="chev" size={14} /></span>
      </button>
    </>
  );
}

/* ── 2 «Бенто» ── */

function V2({ p, w }: Part) {
  const { t, eaten } = w;
  const pc = pctOf(eaten.kcal, t.kcal);
  return (
    <>
      {t.kcal ? (
        <div className="ah2-bento fx-bento">
          <button className="aura-glass ah2-tile ah2-next fx-wide fx-today fx-e" style={step(0)} onClick={() => p.onOpenDay(p.today)}>
            <Obj m="day" className="ah2-obj" />
            <span className="ah2-lbl">Сегодня · {dm(p.today)}</span>
            <span className="ah2-frac num">{fmt(eaten.kcal)}<small> / {fmt(t.kcal)} ккал</small></span>
            <span className="fx-bar lg"><i style={{ width: `${Math.min(100, pc)}%` }} /></span>
            <span className="ah2-sub num">{pc}% · {eaten.kcal < t.kcal ? `осталось ≈ ${fmt(t.kcal - eaten.kcal)} ккал` : "норма набрана"}</span>
          </button>
        </div>
      ) : <NoTarget i={0} kcal={eaten.kcal} />}
      {t.kcal > 0 && (
        <div className="fx-tri">
          {MACRO.map((m, i) => {
            const v = eaten[m.k], g = t[m.k];
            return (
              <div key={m.k} className={`aura-glass ah2-tile fx-mac ${m.cls} fx-e`} style={step(1 + i)}>
                <span className="ah2-lbl">{m.word}</span>
                <span className="fx-mac-v num">{fmt(v)}<small>из {fmt(g)} г</small></span>
                <span className="fx-bar"><i style={{ width: `${Math.min(100, pctOf(v, g))}%` }} /></span>
                <span className="ah2-sub num">{v < g ? `ещё ${fmt(g - v)} г` : "набрано"}</span>
              </div>
            );
          })}
        </div>
      )}

      <Snap p={p} i={4} />

      <div className="fx-lbl">Меню на сегодня</div>
      <Menu meals={p.day.meals} when="now" from={5} onOpen={() => p.onOpenDay(p.today)} />

      <div className="fx-lbl">Неделя</div>
      <WeekBars p={p} w={w} i={11} />
    </>
  );
}

/* ── 3 «Лента дней» ── */

function V3({ p, w }: Part) {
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
  const word = sel === p.today ? "сегодня" : `${WD[at(sel).getDay()].toLowerCase()} ${dm(sel)}`;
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
      {sel === p.today && <Snap p={p} i={2} />}

      <div className="fx-lbl">Меню · {word}</div>
      {d && <Menu key={"m" + sel} meals={d.meals} when={k} from={3} onOpen={() => p.onOpenDay(sel)} />}

      <div className={"fx-dock" + (sel === p.today ? " one" : "")}>
        {sel !== p.today && <button className="fx-pill" onClick={() => p.onOpenDay(sel)}>Открыть день</button>}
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

function Week3({ p, w }: Part) {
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
