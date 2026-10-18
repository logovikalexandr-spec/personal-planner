import { Num } from "../components/TodayHero";
import { SUMMARY, type Change, type Dir } from "./mock";
import { Delta, DirMark, Head, Obj, Ring, Screen, fmt, statusColor, step } from "./ui";

// Итог после «Завершить» (решение Александра 18.10). Новые веса ставит тренер по правилам программы (код), разбор пишет
// AURA, цель пересчитывается из действий. 1 «Отчёт» — документ сверху вниз; 2 «Плитки» — бенто, изменения по группам;
// 3 «Письмо AURA» — сначала слово AURA, изменения внутри письма; 4 — сборка: плитки из 2 и письмо из 3 на одном экране.

const S = SUMMARY;
const GROUP: Record<Dir, string> = { up: "Растёт", hold: "Держим", down: "Снижаем" };

function ChangeRow({ c, i }: { c: Change; i: number }) {
  return (
    <div className="fx-chg fx-e" style={step(i)}>
      <DirMark dir={c.dir} />
      <div className="fx-chg-t">
        <div className="fx-row-n">{c.name}</div>
        <div className="fx-faint">{c.why}</div>
      </div>
      <div className="fx-chg-v num">
        {c.dir === "hold" ? <b>{c.to}</b> : <><s>{c.from}</s><b>{c.to}</b></>}<small>{c.unit}</small>
      </div>
    </div>
  );
}

function Done() {
  return <div className="fx-dock"><button className="fx-pill">Готово</button></div>;
}

/** Плитки итога: цель кольцом с ▲▼, длительность, неделя, рекорд. */
function Tiles() {
  return (
    <div className="ah2-bento fx-bento">
      <div className="aura-glass ah2-tile fx-wide fx-goal-t fx-e" style={step(0)}>
        <Ring pct={S.goal.pct} size={72} hole={82} color={statusColor(S.goal.pct)} />
        <div>
          <div className="ah2-lbl">Цель «84 кг к 31.12»</div>
          <div className="fx-big md num">{S.goal.pct}<small>%</small> <Delta now={S.goal.pct} prev={S.goal.prev} /></div>
          <div className="ah2-sub">{S.goal.part} после этой тренировки</div>
        </div>
      </div>
      <div className="aura-glass ah2-tile fx-e" style={step(1)}>
        <div className="ah2-lbl">Длилась</div>
        <div className="ah2-frac num"><Num v={S.minutes} /><small> мин</small></div>
        <div className="ah2-sub">{S.sets} подхода · {fmt(S.tonnage)} т</div>
      </div>
      <div className="aura-glass ah2-tile ah2-next fx-e" style={step(2)}>
        <Obj m="week" className="ah2-obj" />
        <div className="ah2-lbl">Неделя</div>
        <div className="ah2-frac num">{S.week.done}<small> / {S.week.total}</small></div>
        <div className="ah2-sub">тренировки сделано</div>
      </div>
      <div className="aura-glass ah2-tile ah2-next fx-wide fx-e" style={step(3)}>
        <Obj m="important" className="ah2-obj" />
        <div className="ah2-lbl">Рекорд</div>
        <div className="ah2-title">{S.record.what}</div>
        <div className="ah2-sub">{S.record.why}</div>
      </div>
    </div>
  );
}

/** Письмо AURA: разбор словами, веса на следующий раз внутри письма; at — ступень входа. */
function Letter({ at }: { at: number }) {
  return (
    <section className="aura-glass fx-card fx-letter fx-e" style={step(at)}>
      <div className="fx-letter-h"><Obj m="aura" className="fx-obj-in" /><div><div className="fx-row-n">AURA</div><div className="fx-faint">разбор тренировки</div></div></div>
      <p>{S.aura[0]}</p>
      <p>{S.aura[1]}</p>
      <div className="fx-in fx-chgs">
        <div className="fx-lbl0">Поставлено на следующий раз</div>
        {S.changes.map((c, i) => <ChangeRow key={c.name} c={c} i={at + 1 + Math.min(i, 3)} />)}
        <div className="fx-faint fx-more">ещё {S.same}: без изменений</div>
      </div>
      <p>{S.aura[2]}</p>
    </section>
  );
}

/* ── 1 · Отчёт: числа тренировки, рекорд, веса на следующий раз, слово AURA, цель ── */
function V1() {
  return (
    <Screen>
      <Head title="Итог тренировки" sub={`${S.date} · ${S.block}`} />
      <h1 className="fx-h1 fx-e" style={step(0)}>{S.title}</h1>

      <section className="aura-glass fx-card fx-stats fx-e" style={step(1)}>
        <div><b className="num"><Num v={S.minutes} /></b><span>минут длилась</span></div>
        <div><b className="num"><Num v={S.sets} /></b><span>подхода сделано</span></div>
        <div><b className="num">{fmt(S.tonnage)}</b><span>тонны поднято</span></div>
      </section>

      <section className="fx-in fx-rec fx-e" style={step(2)}>
        <Obj m="important" className="fx-obj-r" />
        <div className="fx-lbl0">Рекорд</div>
        <div className="fx-next-t">{S.record.what}</div>
        <div className="fx-faint">{S.record.why}</div>
      </section>

      <div className="fx-lbl fx-e" style={step(3)}>На следующий раз</div>
      <section className="aura-glass fx-card fx-chgs">
        {S.changes.map((c, i) => <ChangeRow key={c.name} c={c} i={3 + i} />)}
        <div className="fx-faint fx-more">ещё {S.same}: без изменений</div>
      </section>

      <section className="aura-glass fx-card fx-aura fx-e" style={step(6)}>
        <Obj m="aura" className="fx-obj-r" />
        <div className="fx-lbl0">AURA о тренировке</div>
        {S.aura.map((p) => <p key={p}>{p}</p>)}
      </section>

      <section className="fx-in fx-goalrow fx-e" style={step(7)}>
        <Ring pct={S.goal.pct} size={48} color={statusColor(S.goal.pct)}><b className="num">{S.goal.pct}</b></Ring>
        <div className="fx-chg-t">
          <div className="fx-row-n">Цель «84 кг к 31.12» · <span className="num">{S.goal.pct} %</span> <Delta now={S.goal.pct} prev={S.goal.prev} /></div>
          <div className="fx-faint">{S.goal.part} после этой тренировки</div>
        </div>
      </section>
      <Done />
    </Screen>
  );
}

/* ── 2 · Плитки: цель и числа бенто-сеткой, изменения тремя группами ── */
function V2() {
  const groups = (["up", "hold", "down"] as Dir[]).map((d) => ({ d, list: S.changes.filter((c) => c.dir === d) }));
  return (
    <Screen>
      <Head title="Итог тренировки" sub={`${S.title} · ${S.date}`} />
      <Tiles />

      <div className="fx-lbl fx-e" style={step(4)}>Веса на следующий раз</div>
      {groups.map((g, k) => (
        <section key={g.d} className={`aura-glass fx-card sm fx-grp ${g.d} fx-e`} style={step(5 + k)}>
          <div className="fx-grp-h"><DirMark dir={g.d} /><span>{GROUP[g.d]}</span><span className="fx-faint num">{g.list.length}</span></div>
          {g.list.map((c) => (
            <div key={c.name} className="fx-grp-r">
              <span>{c.name}</span>
              <span className="num">{c.dir === "hold" ? `${c.to} ${c.unit}` : `${c.from} → ${c.to} ${c.unit}`}</span>
            </div>
          ))}
        </section>
      ))}
      <div className="fx-faint fx-more fx-e" style={step(8)}>ещё {S.same} упражнения без изменений</div>

      <section className="fx-in fx-aura fx-e" style={step(8)}>
        <Obj m="aura" className="fx-obj-r" />
        <div className="fx-lbl0">AURA о тренировке</div>
        <p className="fx-clamp">{S.aura.join(" ")}</p>
        <button className="fx-link">Читать целиком</button>
      </section>
      <Done />
    </Screen>
  );
}

/* ── 3 · Письмо AURA: слово AURA первым, изменения внутри письма, ниже цель и следующая тренировка ── */
function V3() {
  return (
    <Screen>
      <Head title="Итог тренировки" sub={`${S.title} · ${S.date}`} />
      <div className="fx-chips fx-e" style={step(0)}>
        <span className="fx-chip"><b className="num">{S.minutes}</b> мин</span>
        <span className="fx-chip"><b className="num">{S.sets}</b> подхода</span>
        <span className="fx-chip"><b className="num">{fmt(S.tonnage)}</b> т</span>
        <span className="fx-chip">рекорд · {S.record.what}</span>
      </div>

      <Letter at={1} />

      <div className="ah2-bento fx-bento">
        <div className="aura-glass ah2-tile fx-e" style={step(4)}>
          <div className="ah2-lbl">Цель</div>
          <div className="ah2-day-row"><div className="ah2-frac num">{S.goal.pct}<small>%</small></div><Delta now={S.goal.pct} prev={S.goal.prev} /></div>
          <div className="ah2-sub">{S.goal.part}</div>
        </div>
        <div className="aura-glass ah2-tile ah2-next fx-e" style={step(5)}>
          <Obj m="next" className="ah2-obj" />
          <div className="ah2-lbl">Дальше</div>
          <div className="ah2-title">{S.next.what}</div>
          <div className="ah2-sub">{S.next.when}</div>
        </div>
      </div>
      <Done />
    </Screen>
  );
}

/* ── 4 · Сборка 18.10 (Александр: «понравились два экрана, соединяем все эти элементы в один»): плитки из 2, ниже
   письмо AURA из 3. Капсулы чисел и плитка «Цель» из 3 повторяли плитки — сняты. ── */
function V4() {
  return (
    <Screen>
      <Head title="Итог тренировки" sub={`${S.title} · ${S.date}`} />
      <Tiles />
      <Letter at={4} />
      <Done />
    </Screen>
  );
}

export function WorkoutSummary({ v }: { v: 1 | 2 | 3 | 4 }) {
  return v === 4 ? <V4 /> : v === 2 ? <V2 /> : v === 3 ? <V3 /> : <V1 />;
}
