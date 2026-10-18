import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { FOOD, type Meal, type SeenItem } from "./mock";
import { Head, Icon, Obj, Ring, Screen, fmt, step } from "./ui";

// Питание с фото (варианты 18.10). Снял еду — AURA по подписке разбирает фото на продукты с граммами (решение
// Александра 18.10: не по ключу API); граммы правятся ползунком, ккал и БЖУ пересчитываются сразу, без анимации.
// Mac выключен — фото ждёт, это сказано словом, без спиннера (?state=wait). 1 «Камера первым»; 2 «Кольцо дня» —
// день кольцом и линия дня со «сейчас»; 3 «Лента фото» — приёмы большими фото, план — пустыми местами; 4 — сборка.

const F = FOOD;
const wait = new URLSearchParams(location.search).get("state") === "wait";
const MACRO = [
  { k: "p", word: "Белок" },
  { k: "f", word: "Жиры" },
  { k: "c", word: "Углеводы" },
] as const;

type Shot = { photo?: string; time: string; slot: string; title: string; items: SeenItem[] };

function useSeen(items: SeenItem[]) {
  const [g, setG] = useState(items.map((i) => i.g));
  const rows = items.map((it, k) => ({ ...it, g: g[k], ...scale(it, g[k]) }));
  const total = useMemo(() => rows.reduce((t, r) => ({ kcal: t.kcal + r.kcal, p: t.p + r.p, f: t.f + r.f, c: t.c + r.c }), { kcal: 0, p: 0, f: 0, c: 0 }), [rows]);
  return { rows, total, set: (k: number, v: number) => setG((a) => a.map((x, i) => (i === k ? v : x))) };
}
function scale(it: SeenItem, g: number) {
  const m = g / it.g;
  return { kcal: Math.round(it.kcal * m), p: Math.round(it.p * m), f: Math.round(it.f * m), c: Math.round(it.c * m) };
}

/** Карточка «AURA видит»: продукты с граммами, ползунок — граммы, справа — ккал продукта; ждёт — честным словом.
 *  Белая пилюля на экране одна — съёмка; «Верно, записать» — стеклом. saved — приём уже записан: граммы можно
 *  поправить, кнопка — «Сохранить». */
type Tie = { plan?: Meal["plan"]; extra: boolean; set: (extra: boolean) => void };

function Seen({ head = true, shot = F.seen, pending = wait, saved = false, onSave, className = "fx-e", i = 2, tie }: {
  head?: boolean; shot?: Shot; pending?: boolean; saved?: boolean; onSave?: () => void; className?: string; i?: number; tie?: Tie;
}) {
  const s = useSeen(shot.items);
  return (
    <section className={`aura-glass fx-card fx-seen ${className}`} style={step(i)}>
      {head ? (
        <div className="fx-seen-h">
          <img className="fx-thumb lg" src={shot.photo} alt={shot.title} />
          <div>
            <div className="fx-lbl0">{pending ? "Фото сохранено" : saved ? "Записано" : "AURA видит"} · {shot.slot} {shot.time}</div>
            <div className="fx-next-t">{pending ? "Ждёт AURA" : shot.title}</div>
            {!pending && <div className="fx-faint num">{fmt(s.total.kcal)} ккал · Б {s.total.p} · Ж {s.total.f} · У {s.total.c}</div>}
          </div>
        </div>
      ) : (
        // под фото с подписью: шапка не повторяется, только что делать
        <div className="fx-lbl0">{pending ? "Ждёт AURA" : "AURA видит на фото: проверь граммы"}</div>
      )}
      {tie && !pending && <TieRow tie={tie} title={shot.title} total={s.total} />}
      {pending ? (
        <>
          <p className="fx-wait">Mac сейчас выключен. AURA разберёт фото, когда он включится, и пришлёт граммы сюда.</p>
          <div className="fx-skel" aria-hidden="true"><i /><i /><i /></div>
          <button className="fx-pill ghost"><Icon n="pen" size={18} />Записать вручную</button>
        </>
      ) : (
        <>
          <div className="fx-items">
            {s.rows.map((r, k) => (
              <label key={r.name} className="fx-item fx-e" style={step(3 + k)}>
                <div className="fx-item-h"><span>{r.name}</span><span className="num"><b>{r.g}</b> г · <em>{r.kcal} ккал</em></span></div>
                <input type="range" min={0} max={r.max} step={5} value={r.g}
                  onChange={(e) => s.set(k, Number(e.target.value))} aria-label={`${r.name}, граммы`}
                  style={{ "--v": `${(r.g / r.max) * 100}%` } as CSSProperties} />
              </label>
            ))}
          </div>
          <button className="fx-pill ghost" onClick={onSave}><Icon n="check" size={18} />{saved ? "Сохранить" : "Верно, записать"} {fmt(s.total.kcal)} ккал</button>
        </>
      )}
    </section>
  );
}

/** К плану: фото встало вместо планового приёма (снято в его окне) или сверх плана; ошиблась AURA — одно нажатие.
 *  Ниже — что это значит для дня: что было в плане и разница по белку, или «плюс к дню, приём по плану остаётся». */
function TieRow({ tie, title, total }: { tie: Tie; title: string; total: { kcal: number; p: number } }) {
  const { plan, extra } = tie;
  const same = plan && title.startsWith(plan.name);
  const dp = plan ? total.p - plan.p : 0;
  return (
    <div className="fx-tie">
      {plan && (
        <div className="fx-seg" role="radiogroup" aria-label="Как записать к плану">
          <button role="radio" aria-checked={!extra} onClick={() => tie.set(false)}>{same ? "По плану" : "Вместо"}: {plan.slot.toLowerCase()}</button>
          <button role="radio" aria-checked={extra} onClick={() => tie.set(true)}>Сверх плана</button>
        </div>
      )}
      <div className="fx-faint num">
        {!plan ? `Сверх плана: плюс ${fmt(total.kcal)}\u00a0ккал к дню.`
          : extra ? `Плюс ${fmt(total.kcal)}\u00a0ккал к дню; ${plan.slot.toLowerCase()} по плану остаётся ниже, в плане дня.`
          : same ? `Как в плане: ${plan.name.toLowerCase()}.`
          : `В плане на ${plan.slot.toLowerCase()}: ${plan.name.toLowerCase()} · ${fmt(plan.kcal)}\u00a0ккал · Б\u00a0${plan.p}. Здесь белка ${dp >= 0 ? `на ${dp}\u00a0г больше` : `на ${-dp}\u00a0г меньше: AURA подскажет, чем добрать до вечера`}.`}
      </div>
    </div>
  );
}

function Macros({ rings = false, eaten = F.eaten }: { rings?: boolean; eaten?: typeof F.eaten }) {
  return (
    <div className={rings ? "fx-macros rings" : "fx-macros"}>
      {MACRO.map((m) => {
        const v = eaten[m.k], t = F.target[m.k], pct = (v / t) * 100;
        return rings ? (
          <div key={m.k} className="fx-macro">
            <Ring pct={pct} size={44} hole={76}><b className="num">{Math.round(pct)}</b></Ring>
            <div><div className="fx-row-n">{m.word}</div><div className="fx-faint num">{v} из {t} г</div></div>
          </div>
        ) : (
          <div key={m.k} className="fx-macro">
            <div className="fx-meter-row"><span>{m.word}</span><span className="fx-faint num">{v} / {t} г</span></div>
            <div className="fx-bar"><i style={{ width: `${pct}%` }} /></div>
          </div>
        );
      })}
    </div>
  );
}

function MealRow({ m, i }: { m: Meal; i: number }) {
  return (
    <div className={`fx-row fx-meal ${m.state} fx-e`} style={step(i)}>
      {m.photo ? <img className="fx-thumb" src={m.photo} alt="" /> : <span className="fx-thumb empty"><Icon n="image" size={18} /></span>}
      <div className="fx-row-t">
        <div className="fx-row-n">{m.name}</div>
        <div className="fx-faint num">{m.time} · {m.slot}{m.state === "plan" ? " · по плану" : m.state === "seen" ? " · проверь граммы" : ""}</div>
      </div>
      <div className="fx-meal-k num">{fmt(m.kcal)}<small> ккал</small></div>
    </div>
  );
}

/** Съёмка: рамка видоискателя, белая «Сфотографировать» (единственная белая на экране) и галерея. */
function Camera({ i }: { i: number }) {
  return (
    <section className="aura-glass fx-card fx-cam fx-e" style={step(i)}>
      <div className="fx-cam-frame" aria-hidden="true"><i /><i /><i /><i /><Icon n="camera" size={30} /></div>
      <div className="fx-cam-t">
        <div className="fx-next-t">Сними тарелку</div>
        <div className="fx-faint">AURA посчитает граммы, ккал и БЖУ</div>
      </div>
      <div className="fx-cam-a">
        <button className="fx-pill"><Icon n="camera" size={18} />Сфотографировать</button>
        <button className="fx-round" aria-label="Из галереи"><Icon n="image" /></button>
      </div>
    </section>
  );
}

/** День кольцом: ккал в центре, справа БЖУ тремя кольцами с процентом. skip — фото, которое ещё ждёт AURA: в день
 *  не входит, пока не разобрано. */
function DayRing({ i, skip }: { i: number; skip?: Meal }) {
  const e = skip ? { kcal: F.eaten.kcal - skip.kcal, p: F.eaten.p - skip.p, f: F.eaten.f - skip.f, c: F.eaten.c - skip.c } : F.eaten;
  const pct = (e.kcal / F.target.kcal) * 100;
  return (
    <section className="aura-glass fx-card fx-day fx-e" style={step(i)}>
      <Ring pct={pct} size={156} hole={86} label={`Съедено ${e.kcal} из ${F.target.kcal} ккал`}>
        <div className="fx-ring-c"><b className="num">{fmt(e.kcal)}</b><span>из {fmt(F.target.kcal)} ккал</span></div>
      </Ring>
      <Macros rings eaten={e} />
    </section>
  );
}

/* ── 1 · Камера первым: съёмка сверху, день полосами, разбор фото, приёмы списком ── */
function V1() {
  const pct = (F.eaten.kcal / F.target.kcal) * 100;
  return (
    <Screen>
      <Head title="Питание" sub={F.day} />
      <Camera i={0} />

      <section className="aura-glass fx-card sm fx-e" style={step(1)}>
        <div className="fx-meter-row"><span><b className="num fx-kcal">{fmt(F.eaten.kcal)}</b> из {fmt(F.target.kcal)} ккал</span><span className="fx-faint num">осталось {fmt(F.target.kcal - F.eaten.kcal)}</span></div>
        <div className="fx-bar lg"><i style={{ width: `${pct}%` }} /></div>
        <Macros />
      </section>

      <Seen />

      <div className="fx-lbl fx-e" style={step(4)}>Приёмы · {F.meals.length}</div>
      <div className="fx-list">{F.meals.map((m, i) => <MealRow key={m.time} m={m} i={5 + Math.min(i, 3)} />)}</div>
    </Screen>
  );
}

/* ── 2 · Кольцо дня: ккал кольцом, БЖУ кольцами, совет; день линией с отметкой «сейчас» ── */
function V2() {
  const nowAt = F.meals.findIndex((m) => m.state === "plan");
  return (
    <Screen>
      <Head title="Питание" sub={F.day} />
      <DayRing i={0} />

      <section className="fx-in fx-why fx-e" style={step(1)}>
        <Obj m="advice" className="fx-obj-r" />
        <div className="fx-lbl0">Совет AURA</div>
        <p>{F.advice}</p>
      </section>

      <Seen />

      <div className="fx-lbl fx-e" style={step(4)}>День</div>
      <div className="fx-line">
        {F.meals.map((m, i) => (
          <div key={m.time}>
            {i === nowAt && <div className="fx-now"><span className="num">{F.now}</span></div>}
            <MealRow m={m} i={5 + Math.min(i, 3)} />
          </div>
        ))}
      </div>
      <button className="fab fx-fab" aria-label="Сфотографировать еду"><Icon n="camera" size={24} /></button>
    </Screen>
  );
}

/* ── 3 · Лента фото: каждый приём большим фото с подписью на стекле; план — пустые места под снимок ── */
function V3() {
  return (
    <Screen>
      <Head title="Питание" sub={F.day} />
      <section className="aura-glass fx-card sm fx-sum fx-e" style={step(0)}>
        <div className="fx-sum-k">
          <div className="fx-lbl0">Съедено</div>
          <div className="num"><b className="fx-kcal">{fmt(F.eaten.kcal)}</b><span className="fx-faint"> / {fmt(F.target.kcal)} ккал</span></div>
          <div className="fx-bar"><i style={{ width: `${(F.eaten.kcal / F.target.kcal) * 100}%` }} /></div>
        </div>
        {MACRO.map((m) => (
          <div key={m.k} className="fx-sum-m">
            <div className="fx-lbl0">{m.word[0]}</div>
            <div className="num">{F.eaten[m.k]}<span className="fx-faint">/{F.target[m.k]}</span></div>
            <div className="fx-bar"><i style={{ width: `${(F.eaten[m.k] / F.target[m.k]) * 100}%` }} /></div>
          </div>
        ))}
      </section>

      {F.meals.map((m, i) =>
        m.state === "seen" ? (
          <div key={m.time} className="fx-photo-wrap">
            <PhotoCard m={m} i={1 + i} />
            <Seen head={false} />
          </div>
        ) : m.state === "plan" ? (
          <PlanSlot key={m.time} m={m} i={Math.min(1 + i, 6)} />
        ) : (
          <PhotoCard key={m.time} m={m} i={1 + i} />
        ),
      )}
      <div className="fx-dock"><button className="fx-pill"><Icon n="camera" size={18} />Сфотографировать</button></div>
    </Screen>
  );
}

/** Приём большим фото с подписью на стекле. С onToggle фото — кнопка: раскрывает под собой разбор. */
/** Плановый приём — пустое место под снимок: время, что по плану, ккал и белок, своя камера. */
function PlanSlot({ m, i }: { m: Pick<Meal, "time" | "slot" | "name" | "kcal" | "p" | "photo">; i: number }) {
  return (
    <div className="fx-slot fx-e" style={step(i)}>
      {m.photo ? <img className="fx-thumb" src={m.photo} alt="" /> : <span className="fx-thumb empty"><Icon n="image" size={18} /></span>}
      <div className="fx-row-t">
        <div className="fx-faint num">{m.time} · {m.slot} · по плану</div>
        <div className="fx-row-n">{m.name}</div>
        <div className="fx-faint num">{fmt(m.kcal)} ккал · Б {m.p}</div>
      </div>
      <button className="fx-round" aria-label={`Снять: ${m.slot}`}><Icon n="camera" /></button>
    </div>
  );
}

function PhotoCard({ m, i, state = m.state, pending = false, open, onToggle, extra = false }: {
  m: Meal; i: number; state?: Meal["state"]; pending?: boolean; open?: boolean; onToggle?: () => void; extra?: boolean;
}) {
  return (
    <figure className={`fx-photo fx-e${onToggle ? " tap" : ""}`} style={step(i)}>
      <img src={m.photo} alt={pending ? `${m.slot}, фото ждёт AURA` : m.name} />
      <figcaption className="fx-cap">
        {/* метка — в строке со временем: поверх подписи она налезала на длинное название */}
        <div className="fx-cap-h">
          <span className="fx-faint num">{m.time} · {extra ? "сверх плана" : m.slot}</span>
          <span className={`fx-state ${pending ? "seen" : state}`}>{pending ? "ждёт AURA" : state === "ok" ? <><Icon n="check" size={13} />записано</> : "проверь граммы"}</span>
        </div>
        <div className="fx-row-n">{pending ? "Фото сохранено" : m.name}</div>
        {!pending && <div className="num fx-cap-k"><b>{fmt(m.kcal)}</b> ккал · Б {m.p} · Ж {m.f} · У {m.c}</div>}
      </figcaption>
      {onToggle && <button className="fx-photo-hit" aria-expanded={open} aria-label={`${m.slot} ${m.time}: ${open ? "свернуть" : "показать"} разбор`} onClick={onToggle} />}
    </figure>
  );
}

/* ── 4 · Сборка 18.10 (Александр: «Все по порядку. Карточка раскрывается»): кольцо дня из 2, съёмка из 1, лента фото
   из 3; нажал на фото — под ним раскрывается разбор «AURA видит» с шапкой. Сразу открыт приём, который ждёт проверки;
   «Верно, записать» — приём записан, разбор сворачивается. Съел вместо или сверх плана (Александр 18.10: «да» на
   предложение): AURA ставит фото к плановому приёму по времени — «вместо», вне окна — «сверх», в разборе это
   переключается одним нажатием; ниже ленты — план дня пустыми местами, приём «сверх» план не закрывает. ── */
function V4() {
  const eaten = F.meals.filter((m) => m.state !== "plan" && m.items);
  const [ok, setOk] = useState<string[]>([]);
  const [extra, setExtra] = useState<string[]>(eaten.filter((m) => !m.plan).map((m) => m.time));
  // план дня: плановые приёмы и те, что фото не закрыло (снято «сверх»), по времени
  const plan = [
    ...F.meals.filter((m) => m.state === "plan"),
    ...eaten.filter((m) => m.plan && extra.includes(m.time)).map((m) => ({ ...m.plan!, photo: undefined })),
  ].sort((a, b) => a.time.localeCompare(b.time));
  const [open, setOpen] = useState<string | null>(eaten.find((m) => m.state === "seen")?.time ?? null);
  const card = useRef<HTMLDivElement>(null);
  const prev = useRef(open);
  useEffect(() => {
    // к раскрытому — только когда раскрытое сменилось (не при загрузке)
    if (open && open !== prev.current) card.current?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest" });
    prev.current = open;
  }, [open]);
  return (
    <Screen>
      <Head title="Питание" sub={F.day} />
      <DayRing i={0} skip={wait ? eaten.find((m) => m.state === "seen" && !ok.includes(m.time)) : undefined} />
      <Camera i={1} />
      {eaten.map((m, k) => {
        const state = ok.includes(m.time) ? "ok" : m.state;
        const pending = wait && state === "seen";
        const shot = { photo: m.photo, time: m.time, slot: m.slot, title: m.name, items: m.items! };
        return (
          <div key={m.time}>
            <PhotoCard m={m} i={2 + k} state={state} pending={pending} open={open === m.time} extra={extra.includes(m.time)}
              onToggle={() => setOpen((o) => (o === m.time ? null : m.time))} />
            {open === m.time && (
              <div ref={card} className="fx-seen-open">
                <Seen shot={shot} pending={pending} saved={state === "ok"} className="" i={0}
                  tie={{ plan: m.plan, extra: extra.includes(m.time), set: (x) => setExtra((a) => (x ? [...a, m.time] : a.filter((t) => t !== m.time))) }}
                  onSave={() => { setOk((a) => (a.includes(m.time) ? a : [...a, m.time])); setOpen(null); }} />
              </div>
            )}
          </div>
        );
      })}
      <div className="fx-lbl fx-e" style={step(2 + eaten.length)}>Дальше по плану</div>
      {plan.map((m, k) => <PlanSlot key={m.time + m.slot} m={m} i={3 + eaten.length + Math.min(k, 3)} />)}
    </Screen>
  );
}

export function FoodDay({ v }: { v: 1 | 2 | 3 | 4 }) {
  return v === 4 ? <V4 /> : v === 2 ? <V2 /> : v === 3 ? <V3 /> : <V1 />;
}
