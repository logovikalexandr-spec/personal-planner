import { Fragment, useState, type ReactNode } from "react";
import type { MonthGroup, WSession, WTemplate } from "../components/WorkoutLog";
import type { MainVariant } from "../lib/skin";
import { plural } from "./logic";
import { Head, Icon, Obj, Ring, Screen, step } from "./ui";

// Главная «Тренировок» в облике AURA (Александр 18.10: «нет главных страниц. у тренера как было раньше тренировка А Б В
// или как там история тренировок»). Три вида на выбор номером — ?main=1|2|3 (стенд preview-main-mock):
// 1 «Следующая» — крупная карточка следующей тренировки с белой «Начать», ниже A/B/C строками и история по месяцам;
// 2 «Неделя» — лента дней недели с буквами сделанных, A/B/C плитками, история по неделям;
// 3 «Бенто» — счёт недели крупно, плитка следующей и сводки, история месяцами со столбиками недель.
// Неделя — пн–вс; «следующая» — первая из A/B/C, ещё не сделанная на этой неделе. День истории открывает прежнюю запись.

const WD = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const WD_UP = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
const MON = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

const at = (iso: string) => new Date(iso + "T00:00:00");
const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dm = (iso: string) => `${at(iso).getDate()} ${MON[at(iso).getMonth()]}`;
const wdm = (iso: string) => `${WD[at(iso).getDay()]} ${dm(iso)}`;

const exN = (n: number) => `${n} ${plural(n, "упражнение", "упражнения", "упражнений")}`;

/** «Низ · Сила (A)» → A и «Низ · Сила»; без буквы в имени — по месту в программе, вне программы — первая буква. */
function split(name: string, i: number): { code: string; title: string } {
  const m = name.match(/^(.*?)\s*\(([A-ZА-Я])\)\s*$/);
  if (m) return { code: m[2], title: m[1] };
  return { code: i >= 0 ? String.fromCharCode(65 + i) : (name.trim()[0] ?? "·").toUpperCase(), title: name };
}

type Props = {
  variant: MainVariant; goalName: string; templates: WTemplate[]; sessions: WSession[]; groups: MonthGroup[];
  monday: Date; range: string; onBack: () => void; onStart: (t: WTemplate) => void; onOpen: (s: WSession) => void;
};

/** Неделя и очередь — общие для трёх видов. */
function weekOf(p: Props) {
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(p.monday); d.setDate(d.getDate() + i); return isoOf(d); });
  const week = p.sessions.filter((s) => s.date >= days[0] && s.date <= days[6]);
  const doneBy = new Map(week.map((s) => [s.template_name, s]));
  const byDate = new Map(week.map((s) => [s.date, s]));
  const next = p.templates.find((t) => !doneBy.has(t.name)) ?? null;
  const total = p.templates.length;
  const done = doneBy.size;
  const ix = (name: string) => p.templates.findIndex((t) => t.name === name);
  const avg = (name: string) => {
    const xs = p.sessions.filter((s) => s.template_name === name && s.duration_minutes).map((s) => s.duration_minutes as number);
    return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
  };
  return {
    days, byDate, doneBy, next, total, done, pct: total ? Math.min(100, Math.round((done / total) * 100)) : 0,
    today: isoOf(new Date()), split: (name: string) => split(name, ix(name)), avg,
  };
}
type Week = ReturnType<typeof weekOf>;
type Part = { p: Props; w: Week; open: Set<string>; toggle: (k: string) => void };

export function MainWorkouts(p: Props) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const w = weekOf(p);
  const part = { p, w, open, toggle };
  return (
    <Screen className={`fx-main fx-mw${p.variant}`}>
      <Head title="Тренировки" sub={p.goalName} onBack={p.onBack} />
      {p.templates.length === 0 && (
        <section className="aura-glass fx-card fx-status fx-e" style={step(0)}>
          <div className="fx-next-t">Программы пока нет</div>
          <p className="fx-wait">Тренировки A, B, C ставит тренер AURA вместе с планом цели.</p>
        </section>
      )}
      {p.templates.length > 0 && (p.variant === "1" ? <V1 {...part} /> : p.variant === "2" ? <V2 {...part} /> : <V3 {...part} />)}
    </Screen>
  );
}

/* ── общее: строка дня истории и раскрывашка ── */

function SessionRow({ s, w, onOpen }: { s: WSession; w: Week; onOpen: (s: WSession) => void }) {
  const { code, title } = w.split(s.template_name);
  return (
    <button className="fx-row fx-tap fx-sess" onClick={() => onOpen(s)}>
      <span className="fx-code">{code}</span>
      <span className="fx-row-t">
        <span className="fx-row-n">{WD_UP[at(s.date).getDay()]} {dm(s.date)} · {title}</span>
        <span className="fx-faint">
          {s.set_count} {plural(s.set_count, "подход", "подхода", "подходов")}{s.duration_minutes ? ` · ${s.duration_minutes} мин` : ""}
        </span>
        {s.coach_note && <span className="fx-coach"><span><b>Тренер</b>{s.coach_note}</span></span>}
      </span>
      <span className="fx-chev"><Icon n="chev" size={18} /></span>
    </button>
  );
}

function AccHead({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button className="fx-mon-h" aria-expanded={on} onClick={onClick}>
      {children}
      <span className={"fx-acc-c" + (on ? " up" : "")}><Icon n="chev" size={16} /></span>
    </button>
  );
}

const Empty = () => <p className="fx-empty fx-dim">Пока пусто — начни первую тренировку.</p>;

/* ── 1 «Следующая» ── */

function V1({ p, w, open, toggle }: Part) {
  const nx = w.next && w.split(w.next.name);
  const avg = w.next && w.avg(w.next.name);
  return (
    <>
      <section className="aura-glass fx-card fx-hero fx-e" style={step(0)}>
        {w.next && nx ? (
          <>
            <Obj m="next" className="fx-obj-r lg" />
            <div className="fx-lbl0">Следующая · неделя {p.range}</div>
            <div className="fx-title">{nx.title}</div>
            <div className="fx-dim">Тренировка {nx.code} · {exN(w.next.exercises.length)}{avg ? ` · около ${avg} мин` : ""}</div>
          </>
        ) : (
          <>
            <Obj m="done" className="fx-obj-r lg" />
            <div className="fx-lbl0">Неделя {p.range}</div>
            <div className="fx-title">Неделя закрыта</div>
            <div className="fx-dim">Все {w.total} {plural(w.total, "тренировка", "тренировки", "тренировок")} сделаны, новая — с понедельника</div>
          </>
        )}
        <div className="fx-meter fx-hero-m">
          <div className="fx-meter-row"><span className="fx-dim">Эта неделя</span><span><b className="num">{w.done}</b> из {w.total}</span></div>
          <div className="fx-bar lg"><i style={{ width: `${w.pct}%` }} /></div>
        </div>
        {w.next && <button className="fx-pill fx-full" onClick={() => p.onStart(w.next as WTemplate)}>Начать</button>}
      </section>

      <div className="fx-lbl">Тренировки недели</div>
      <div className="fx-list">
        {p.templates.map((t, i) => {
          const { code, title } = split(t.name, i);
          const s = w.doneBy.get(t.name);
          const isNext = w.next?.id === t.id;
          return (
            <button key={t.id} className={"fx-row fx-tap fx-e" + (s ? " done" : "")} style={step(1 + i)} onClick={() => p.onStart(t)}>
              <span className={"fx-code" + (isNext ? " on" : "")}>{code}</span>
              <span className="fx-row-t">
                <span className="fx-row-n">{title}</span>
                <span className="fx-faint">{s ? `сделана · ${wdm(s.date)}` : isNext ? `следующая · ${exN(t.exercises.length)}` : exN(t.exercises.length)}</span>
              </span>
              {s ? <span className="fx-tick"><Icon n="check" size={14} /></span> : <span className="fx-chev"><Icon n="chev" size={18} /></span>}
            </button>
          );
        })}
      </div>

      <div className="fx-lbl">История</div>
      {p.groups.length === 0 ? <Empty /> : p.groups.map((mon) => {
        const on = open.has(mon.key);
        const cnt = mon.weeks.reduce((a, x) => a + x.items.length, 0);
        return (
          <section key={mon.key} className="aura-glass fx-card sm fx-mon">
            <AccHead on={on} onClick={() => toggle(mon.key)}>
              <span className="fx-row-n fx-grow">{mon.label}</span>
              <span className="fx-dim num">{cnt} {plural(cnt, "тренировка", "тренировки", "тренировок")}</span>
            </AccHead>
            {on && (
              <div className="fx-mon-b">
                {mon.weeks.map((wk) => (
                  <div key={wk.key} className="fx-wkgrp">
                    <div className="fx-lbl0">{wk.label}</div>
                    <div className="fx-list">{wk.items.map((s) => <SessionRow key={s.id} s={s} w={w} onOpen={p.onOpen} />)}</div>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}

/* ── 2 «Неделя» ── */

function V2({ p, w, open, toggle }: Part) {
  const [all, setAll] = useState(false);
  const nx = w.next && w.split(w.next.name);
  const codes = p.templates.map((t, i) => split(t.name, i).code);
  // неделя на стыке месяцев лежит в обоих месяцах — здесь одной строкой, под более поздним месяцем
  const weeks: (MonthGroup["weeks"][number] & { month: string })[] = [];
  for (const m of p.groups) for (const wk of m.weeks) {
    const had = weeks.find((x) => x.key === wk.key);
    if (had) had.items = [...had.items, ...wk.items];
    else weeks.push({ ...wk, month: m.label });
  }
  const shown = all ? weeks : weeks.slice(0, 6);
  return (
    <>
      <section className="aura-glass fx-card fx-e" style={step(0)}>
        <div className="fx-wk-top">
          <div>
            <div className="fx-lbl0">Эта неделя · {p.range}</div>
            <div className="ah2-frac num">{w.done}<small> / {w.total}</small></div>
            <div className="fx-faint">сделано за неделю</div>
          </div>
          <Ring pct={w.pct} size={64} hole={82} label={`Неделя: ${w.pct}%`}><b className="num">{w.pct}%</b></Ring>
        </div>
        <div className="fx-strip">
          {w.days.map((d) => {
            const s = w.byDate.get(d);
            const cls = s ? " done" : d === w.today ? " now" : d < w.today ? " past" : "";
            return (
              <div key={d} className={"fx-sd" + cls} aria-label={`${WD_UP[at(d).getDay()]} ${dm(d)}${s ? ` · ${s.template_name}` : ""}`}>
                <span>{WD_UP[at(d).getDay()]}</span>
                <i className="num">{s ? w.split(s.template_name).code : at(d).getDate()}</i>
              </div>
            );
          })}
        </div>
      </section>

      <div className="fx-tpl3">
        {p.templates.map((t, i) => {
          const { code, title } = split(t.name, i);
          const s = w.doneBy.get(t.name);
          const isNext = w.next?.id === t.id;
          return (
            <button key={t.id} className={"aura-glass ah2-tile fx-t3 fx-e" + (isNext ? " next" : "") + (s ? " done" : "")}
              style={step(1 + i)} onClick={() => p.onStart(t)}>
              <b className="fx-t3-c">{code}</b>
              <span className="ah2-title">{title}</span>
              <span className="ah2-sub">
                {s ? <><Icon n="check" size={12} /> {wdm(s.date)}</> : isNext ? "следующая" : `${t.exercises.length} упр.`}
              </span>
            </button>
          );
        })}
      </div>
      {w.next && nx && (
        <button className="fx-pill fx-full fx-e" style={step(4)} onClick={() => p.onStart(w.next as WTemplate)}>
          Начать {nx.code} · {nx.title}
        </button>
      )}

      <div className="fx-lbl">История</div>
      {weeks.length === 0 && <Empty />}
      {shown.map((wk, i) => {
        const on = open.has(wk.key);
        const had = new Set(wk.items.map((s) => w.split(s.template_name).code));
        const head = i === 0 || shown[i - 1].month !== wk.month;
        return (
          <Fragment key={wk.key}>
            {head && <div className="fx-lbl0 fx-mlbl">{wk.month}</div>}
            <section className="aura-glass fx-card sm fx-mon">
              <AccHead on={on} onClick={() => toggle(wk.key)}>
                <span className="fx-row-n fx-grow">{wk.label.replace("Неделя ", "")}</span>
                <span className="fx-codes" aria-label={`${wk.items.length} из ${w.total}`}>
                  {codes.map((c) => <span key={c} className={"fx-code" + (had.has(c) ? " on" : "")}>{c}</span>)}
                </span>
              </AccHead>
              {on && (
                <div className="fx-mon-b fx-list">{wk.items.map((s) => <SessionRow key={s.id} s={s} w={w} onOpen={p.onOpen} />)}</div>
              )}
            </section>
          </Fragment>
        );
      })}
      {weeks.length > 6 && (
        <button className="fx-link" onClick={() => setAll(!all)}>
          {all ? "Свернуть" : `Ещё ${weeks.length - 6} ${plural(weeks.length - 6, "неделя", "недели", "недель")}`}
        </button>
      )}
    </>
  );
}

/* ── 3 «Бенто» ── */

function V3({ p, w, open, toggle }: Part) {
  const nx = w.next && w.split(w.next.name);
  const avg = w.next && w.avg(w.next.name);
  const others = p.templates.filter((t) => t.id !== w.next?.id);
  const now = new Date();
  const mon = p.groups.find((g) => g.key === `${now.getFullYear()}-${now.getMonth()}`);
  const monList = mon ? mon.weeks.flatMap((x) => x.items) : [];
  const durs = p.sessions.filter((s) => s.duration_minutes).map((s) => s.duration_minutes as number);
  const avgAll = durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null;
  const stats = others.length % 2 === 0 ? 2 : 1;
  return (
    <>
      <div className="fx-hero3 fx-e" style={step(0)}>
        <div className="fx-big num">{w.done}<small> из {w.total}</small></div>
        <div className="fx-dim">{plural(w.total, "тренировка", "тренировки", "тренировок")} на неделе {p.range}</div>
      </div>

      <div className="ah2-bento fx-bento">
        {w.next && nx ? (
          <button className="aura-glass ah2-tile ah2-next fx-wide fx-nx fx-e" style={step(1)} onClick={() => p.onStart(w.next as WTemplate)}>
            <Obj m="next" className="ah2-obj" />
            <span className="ah2-lbl">Следующая</span>
            <span className="fx-nx-t"><span className="fx-code on">{nx.code}</span><span className="fx-nx-n">{nx.title}</span></span>
            <span className="ah2-sub">{exN(w.next.exercises.length)}{avg ? ` · около ${avg} мин` : ""}</span>
            <span className="fx-pill sm fx-nx-b" aria-hidden="true">Начать</span>
          </button>
        ) : (
          <div className="aura-glass ah2-tile ah2-next fx-wide fx-e" style={step(1)}>
            <Obj m="done" className="ah2-obj" />
            <span className="ah2-lbl">Неделя закрыта</span>
            <span className="ah2-title">Все {w.total} сделаны</span>
            <span className="ah2-sub">новая неделя — с понедельника</span>
          </div>
        )}
        {others.map((t, i) => {
          const { code, title } = w.split(t.name);
          const s = w.doneBy.get(t.name);
          return (
            <button key={t.id} className={"aura-glass ah2-tile fx-e" + (s ? " fx-tdone" : "")} style={step(2 + i)} onClick={() => p.onStart(t)}>
              <span className="ah2-lbl fx-tl"><span className={"fx-code" + (s ? " on" : "")}>{code}</span>{s && <span className="fx-tick"><Icon n="check" size={12} /></span>}</span>
              <span className="ah2-title">{title}</span>
              <span className="ah2-sub">{s ? `сделана · ${wdm(s.date)}` : exN(t.exercises.length)}</span>
            </button>
          );
        })}
        <div className="aura-glass ah2-tile fx-e" style={step(2 + others.length)}>
          <span className="ah2-lbl">{mon ? mon.label.split(" ")[0] : "Этот месяц"}</span>
          <span className="ah2-frac num">{monList.length}</span>
          <span className="ah2-sub">{plural(monList.length, "тренировка", "тренировки", "тренировок")} · {monList.reduce((a, s) => a + s.set_count, 0)} подх.</span>
        </div>
        {stats === 2 && (
          <div className="aura-glass ah2-tile fx-e" style={step(3 + others.length)}>
            <span className="ah2-lbl">В среднем</span>
            <span className="ah2-frac num">{avgAll ?? "·"}<small> мин</small></span>
            <span className="ah2-sub">на тренировку</span>
          </div>
        )}
      </div>

      <div className="fx-lbl">История</div>
      {p.groups.length === 0 ? <Empty /> : p.groups.map((m) => {
        const on = open.has(m.key);
        const list = m.weeks.flatMap((x) => x.items);
        return (
          <section key={m.key} className="aura-glass fx-card sm fx-mon">
            <AccHead on={on} onClick={() => toggle(m.key)}>
              <span className="fx-grow fx-mon-t">
                <span className="fx-row-n">{m.label}</span>
                <span className="fx-faint">{list.length} {plural(list.length, "тренировка", "тренировки", "тренировок")} · {list.reduce((a, s) => a + s.set_count, 0)} подх.</span>
              </span>
              <span className="fx-mbars" aria-hidden="true">
                {[...m.weeks].reverse().map((x) => <i key={x.key} style={{ height: `${Math.max(14, Math.min(100, (x.items.length / Math.max(1, w.total)) * 100))}%` }} />)}
              </span>
            </AccHead>
            {on && (
              <div className="fx-mon-b">
                {m.weeks.map((wk) => (
                  <div key={wk.key} className="fx-wkgrp">
                    <div className="fx-lbl0">{wk.label}</div>
                    <div className="fx-list">{wk.items.map((s) => <SessionRow key={s.id} s={s} w={w} onOpen={p.onOpen} />)}</div>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}
