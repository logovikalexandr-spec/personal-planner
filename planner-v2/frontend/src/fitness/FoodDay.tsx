import { useCallback, useEffect, useRef, useState, type ChangeEvent, type CSSProperties } from "react";
import { clientToday } from "../lib/clientDate";
import { confirmDialog } from "../lib/confirm";
import type { Day, FitApi } from "./api";
import { dayCards, dayTitle, fmt, scale, waitText, type Card, type PlanRef, type SeenItem } from "./logic";
import { Head, Icon, Ring, Screen, Status, Stepper, step } from "./ui";

// Питание с фото — «Сборка», выбор Александра 18.10 (вариант 4; 1–3 — в git 442c6c8; «Все по порядку. Карточка
// раскрывается»): кольцо дня, съёмка, лента фото; нажал на фото — под ним разбор «AURA видит». Фото разбирает AURA по
// подписке на Mac (решение 18.10: не по ключу API): снимок ждёт, граммы приходят сюда, экран спрашивает сам. Граммы
// правятся ползунком, ккал и БЖУ пересчитываются сразу. К плановому приёму фото ставит сервер по времени (±90 мин) или
// камера места; «вместо / сверх плана» — одно нажатие. Не разобрала — «Записать вручную»: как в плане или числами.

const MACRO = [
  { k: "protein", word: "Белок" },
  { k: "fat", word: "Жиры" },
  { k: "carb", word: "Углеводы" },
] as const;

/** Снимок к отправке: длинная сторона до 1600, JPEG 0,85 (сервер берёт JPEG, PNG, WebP до 10 МБ; HEIC с iPhone браузер
 *  открывает и перекодирует здесь). Не открылся — уходит как есть, сервер скажет честно. */
function shrink(file: File, side = 1600): Promise<Blob> {
  return new Promise((done) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob((b) => done(b ?? file), "image/jpeg", 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); done(file); };
    img.src = url;
  });
}

/** Снимок под заголовками API — blob-адрес; пока не пришёл — место без картинки. */
function usePhoto(api: FitApi, id: number, has: boolean) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!has) return;
    let on = true;
    api.photoUrl(id).then((u) => { if (on) setUrl(u); }, () => undefined);
    return () => { on = false; };
  }, [api, id, has]);
  return url;
}

function Thumb({ api, id, has }: { api: FitApi; id: number; has: boolean }) {
  const url = usePhoto(api, id, has);
  return url ? <img className="fx-thumb" src={url} alt="" /> : <span className="fx-thumb empty"><Icon n="image" size={18} /></span>;
}

function Macros({ day }: { day: Day }) {
  return (
    <div className="fx-macros rings">
      {MACRO.map((m) => {
        const v = day.totals[m.k], t = day.target[m.k], pct = t ? (v / t) * 100 : 0;
        return (
          <div key={m.k} className="fx-macro">
            <Ring pct={pct} size={44} hole={76}><b className="num">{Math.round(pct)}</b></Ring>
            <div><div className="fx-row-n">{m.word}</div><div className="fx-faint num">{fmt(v)} из {fmt(t)} г</div></div>
          </div>
        );
      })}
    </div>
  );
}

/** День кольцом: ккал в центре, справа БЖУ. Снимок, который ждёт AURA, в день не входит, пока не разобран (сервер
 *  считает только записанное). Нормы нет — словом, без кольца. */
function DayRing({ day, i }: { day: Day; i: number }) {
  const t = day.target.kcal, e = day.totals.kcal;
  if (!t) {
    return (
      <section className="aura-glass fx-card fx-status fx-e" style={step(i)}>
        <div className="fx-next-t">{fmt(e)} ккал за день</div>
        <p className="fx-wait">Нормы на день пока нет: её ставит тренер AURA вместе с планом питания.</p>
      </section>
    );
  }
  return (
    <section className="aura-glass fx-card fx-day fx-e" style={step(i)}>
      <Ring pct={(e / t) * 100} size={156} hole={86} label={`Съедено ${e} из ${t} ккал`}>
        <div className="fx-ring-c"><b className="num">{fmt(e)}</b><span>из {fmt(t)} ккал</span></div>
      </Ring>
      <Macros day={day} />
    </section>
  );
}

/** Снимок, сделанный на главной «Питания»: уходит сюда и отправляется, как с кнопки этого экрана (planId — с карточки
 *  планового приёма). */
export type Shot = { file: File; at: Date; planId?: number };

/** Съёмка: рамка видоискателя, белая «Сфотографировать» (единственная белая на экране) и галерея. Камера телефона —
 *  время снимка «сейчас»; из галереи — время файла (по нему сервер ставит фото к приёму плана). Та же карточка — на
 *  главной «Питания» (Александр 19.10: «мы делали карточку большую разве нет?»). */
export function Camera({ i, busy, onShot }: { i: number; busy: boolean; onShot: (f: File, at: Date) => void }) {
  const cam = useRef<HTMLInputElement>(null);
  const gal = useRef<HTMLInputElement>(null);
  const pick = (fromCam: boolean) => (ev: ChangeEvent<HTMLInputElement>) => {
    const f = ev.target.files?.[0];
    ev.target.value = "";
    if (f) onShot(f, fromCam || !f.lastModified ? new Date() : new Date(f.lastModified));
  };
  return (
    <section className="aura-glass fx-card fx-cam fx-e" style={step(i)}>
      <div className="fx-cam-frame" aria-hidden="true"><i /><i /><i /><i /><Icon n="camera" size={30} /></div>
      <div className="fx-cam-t">
        <div className="fx-next-t">Сними тарелку</div>
        <div className="fx-faint">AURA посчитает граммы, ккал и БЖУ</div>
      </div>
      <div className="fx-cam-a">
        <button className="fx-pill" disabled={busy} onClick={() => cam.current?.click()}>
          <Icon n="camera" size={18} />{busy ? "Отправляю фото" : "Сфотографировать"}
        </button>
        <button className="fx-round" aria-label="Из галереи" disabled={busy} onClick={() => gal.current?.click()}><Icon n="image" /></button>
      </div>
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={pick(true)} />
      <input ref={gal} type="file" accept="image/*" hidden onChange={pick(false)} />
    </section>
  );
}

/** Плановый приём — пустое место под снимок: время, что по плану, ккал и белок, своя камера (фото встанет сюда). Без
 *  onShot — без камеры (главная: не сегодняшний день). */
export function PlanSlot({ m, i, busy, onShot }: { m: PlanRef; i: number; busy: boolean; onShot?: (f: File, at: Date, planId: number) => void }) {
  const cam = useRef<HTMLInputElement>(null);
  return (
    <div className="fx-slot fx-e" style={step(i)}>
      <span className="fx-thumb empty"><Icon n="image" size={18} /></span>
      <div className="fx-row-t">
        <div className="fx-faint num">{m.time} · {m.slot} · по плану</div>
        <div className="fx-row-n">{m.name}</div>
        <div className="fx-faint num">{fmt(m.kcal)} ккал · Б {fmt(m.p)}</div>
      </div>
      {onShot && <>
        <button className="fx-round" aria-label={`Снять: ${m.slot}`} disabled={busy} onClick={() => cam.current?.click()}><Icon n="camera" /></button>
        <input ref={cam} type="file" accept="image/*" capture="environment" hidden
          onChange={(ev) => { const f = ev.target.files?.[0]; ev.target.value = ""; if (f) onShot(f, new Date(), m.id); }} />
      </>}
    </div>
  );
}

const capState = (c: Card) =>
  c.state === "wait" ? "ждёт AURA" : c.state === "ok" ? <><Icon n="check" size={13} />записано</> : "проверь граммы";

/** Приём большим фото с подписью на стекле; нажатие раскрывает под ним разбор. */
export function PhotoCard({ api, c, i, open, onToggle }: { api: FitApi; c: Card; i: number; open: boolean; onToggle: () => void }) {
  const url = usePhoto(api, c.id, c.photo);
  const wait = c.state === "wait";
  return (
    <figure className={`fx-photo tap fx-e${url ? "" : " fx-photo-0"}`} style={step(i)}>
      {url ? <img src={url} alt={wait ? `${c.slot}, фото ждёт AURA` : c.name} /> : <span className="fx-photo-ph" aria-hidden="true"><Icon n="image" size={30} /></span>}
      <figcaption className="fx-cap">
        <div className="fx-cap-h">
          <span className="fx-faint num">{c.time} · {c.extra ? "сверх плана" : c.slot}</span>
          <span className={`fx-state ${wait ? "seen" : c.state}`}>{capState(c)}</span>
        </div>
        <div className="fx-row-n">{wait ? "Фото сохранено" : c.name}</div>
        {!wait && <div className="num fx-cap-k"><b>{fmt(c.kcal)}</b> ккал · Б {fmt(c.p)} · Ж {fmt(c.f)} · У {fmt(c.c)}</div>}
      </figcaption>
      <button className="fx-photo-hit" aria-expanded={open} aria-label={`${c.slot} ${c.time}: ${open ? "свернуть" : "показать"} разбор`} onClick={onToggle} />
    </figure>
  );
}

/** Приём без снимка (записан вручную или отмечен по плану) — строкой. */
export function MealRow({ api, c, i }: { api: FitApi; c: Card; i: number }) {
  return (
    <div className="fx-row fx-meal ok fx-e" style={step(i)}>
      <Thumb api={api} id={c.id} has={c.photo} />
      <div className="fx-row-t">
        <div className="fx-row-n">{c.name}</div>
        <div className="fx-faint num">{c.time} · {c.extra ? "сверх плана" : c.slot}{c.meal.source === "manual" ? " · вручную" : ""}</div>
      </div>
      <div className="fx-meal-k num">{fmt(c.kcal)}<small> ккал</small></div>
    </div>
  );
}

/** К плану: фото встало вместо планового приёма или сверх плана; ошиблась AURA — одно нажатие. Ниже — что это значит
 *  для дня: что было в плане и разница по белку, или «плюс к дню, приём по плану остаётся». */
function TieRow({ c, total, onTie }: { c: Card; total: { kcal: number; p: number }; onTie: (extra: boolean) => void }) {
  const { plan, extra } = c;
  const same = plan && c.name.toLowerCase().startsWith(plan.name.toLowerCase());
  const dp = plan ? total.p - plan.p : 0;
  const slot = plan?.slot.toLowerCase() ?? "";
  return (
    <div className="fx-tie">
      {plan && (
        <div className="fx-seg" role="radiogroup" aria-label="Как записать к плану">
          <button role="radio" aria-checked={!extra} onClick={() => extra && onTie(false)}>{same ? "По плану" : "Вместо"}: {slot}</button>
          <button role="radio" aria-checked={extra} onClick={() => !extra && onTie(true)}>Сверх плана</button>
        </div>
      )}
      <div className="fx-faint num">
        {!plan ? `Сверх плана: плюс ${fmt(total.kcal)} ккал к дню.`
          : extra ? `Плюс ${fmt(total.kcal)} ккал к дню; ${slot} по плану остаётся ниже, в плане дня.`
          : same ? `Как в плане: ${plan.name.toLowerCase()}.`
          : `В плане на ${slot}: ${plan.name.toLowerCase()} · ${fmt(plan.kcal)} ккал · Б ${fmt(plan.p)}. Здесь белка ${dp >= 0 ? `на ${fmt(dp)} г больше` : `на ${fmt(-dp)} г меньше: AURA подскажет, чем добрать до вечера`}.`}
      </div>
    </div>
  );
}

/** «Записать вручную», пока фото ждёт AURA: как в плане (если фото стоит к приёму плана) или ккал и белок числами. */
function Manual({ c, busy, onSave }: { c: Card; busy: boolean; onSave: (b: { as_plan: boolean; kcal?: number; protein?: number }) => void }) {
  const [kcal, setKcal] = useState(c.plan?.kcal ? Math.round(c.plan.kcal / 50) * 50 : 600);
  const [p, setP] = useState(c.plan?.p ? Math.round(c.plan.p / 5) * 5 : 30);
  return (
    <div className="fx-in fx-manual">
      {c.plan && !c.extra && (
        <button className="fx-pill ghost" disabled={busy} onClick={() => onSave({ as_plan: true })}>
          <Icon n="check" size={18} />Как в плане: {fmt(c.plan.kcal)} ккал
        </button>
      )}
      <div className="fx-lbl0">{c.plan && !c.extra ? "Или своими числами" : "Своими числами"}</div>
      <Stepper label="Ккал" value={kcal} unit="ккал" step={50} min={0} onChange={setKcal} />
      <Stepper label="Белок" value={p} unit="г белка" step={5} min={0} onChange={setP} />
      <button className="fx-pill ghost" disabled={busy || kcal <= 0} onClick={() => onSave({ as_plan: false, kcal, protein: p })}>
        <Icon n="pen" size={18} />Записать {fmt(kcal)} ккал
      </button>
    </div>
  );
}

/** Разбор под фото. AURA разобрала — продукты ползунками, «Верно, записать»; записано — граммы можно поправить
 *  («Сохранить»); ждёт — честно, где фото, и «Записать вручную». Внизу — «Удалить фото». */
function Seen({ c, auraAt, busy, act }: {
  c: Card; auraAt: string | null; busy: boolean;
  act: {
    grams: (items: { n: string; g: number }[]) => void; tie: (extra: boolean) => void;
    manual: (b: { as_plan: boolean; kcal?: number; protein?: number }) => void; remove: () => void;
  };
}) {
  const [g, setG] = useState(c.items.map((i) => i.g));
  const [hand, setHand] = useState(false);
  const rows = c.items.map((it: SeenItem, k) => ({ ...it, g: g[k], ...scale(it, g[k]) }));
  const total = c.editable
    ? rows.reduce((t, r) => ({ kcal: t.kcal + r.kcal, p: t.p + r.p }), { kcal: 0, p: 0 })
    : { kcal: c.kcal, p: c.p };
  const wait = c.state === "wait";
  const changed = rows.some((r, k) => r.g !== c.items[k].g);
  return (
    <section className="aura-glass fx-card fx-seen">
      <div className="fx-lbl0">{wait ? "Ждёт AURA" : c.state === "seen" ? "AURA видит на фото: проверь граммы" : c.editable ? "Записано: граммы можно поправить" : "Записано"}</div>
      {!wait && <TieRow c={c} total={total} onTie={act.tie} />}
      {wait ? (
        <>
          <p className="fx-wait" role="status">{waitText(c.meal, auraAt)}</p>
          {hand ? <Manual c={c} busy={busy} onSave={act.manual} /> : (
            <>
              <div className="fx-skel" aria-hidden="true"><i /><i /><i /></div>
              <button className="fx-pill ghost" onClick={() => setHand(true)}><Icon n="pen" size={18} />Записать вручную</button>
            </>
          )}
        </>
      ) : c.editable ? (
        <>
          <div className="fx-items">
            {rows.map((r, k) => (
              <label key={r.name + k} className="fx-item fx-e" style={step(1 + Math.min(k, 4))}>
                <div className="fx-item-h"><span>{r.name}</span><span className="num"><b>{fmt(r.g)}</b> г · <em>{fmt(r.kcal)} ккал</em></span></div>
                <input type="range" min={0} max={r.max} step={5} value={r.g}
                  onChange={(e) => { const v = Number(e.target.value); setG((a) => a.map((x, i) => (i === k ? v : x))); }}
                  aria-label={`${r.name}, граммы`} style={{ "--v": `${(r.g / r.max) * 100}%` } as CSSProperties} />
              </label>
            ))}
          </div>
          {(c.state === "seen" || changed) && (
            <button className="fx-pill ghost" disabled={busy} onClick={() => act.grams(rows.map((r) => ({ n: r.name, g: r.g })))}>
              <Icon n="check" size={18} />{c.state === "seen" ? "Верно, записать" : "Сохранить"} {fmt(total.kcal)} ккал
            </button>
          )}
        </>
      ) : null}
      <button className="fx-link fx-del" disabled={busy} onClick={act.remove}>Удалить фото</button>
    </section>
  );
}

function View({ api, day, shot, onBack, reload }: { api: FitApi; day: Day; shot?: Shot; onBack: () => void; reload: () => Promise<void> }) {
  const { eaten, plan } = dayCards(day);
  const [open, setOpen] = useState<number | null>(() => eaten.find((c) => c.state === "seen")?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const prev = useRef(open);
  useEffect(() => {
    // к раскрытому — только когда раскрытое сменилось (не при загрузке)
    if (open && open !== prev.current) card.current?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest" });
    prev.current = open;
  }, [open]);

  const run = async (what: () => Promise<unknown>, fail: string, after?: () => void) => {
    setBusy(true);
    setErr(null);
    try {
      await what();
      after?.();
      await reload();
    } catch {
      setErr(fail);
    } finally {
      setBusy(false);
    }
  };
  const shoot = (f: File, at: Date, planId?: number) => {
    let id: number | null = null;
    void run(async () => { id = (await api.photo(day.date, await shrink(f), at, planId)).id; },
      "Фото не ушло: нет связи. Сними ещё раз, когда связь вернётся.", () => setOpen(id));
  };
  // снимок с главной — один раз (ref держит и двойной запуск эффекта в StrictMode)
  const first = useRef(shot);
  useEffect(() => {
    const s = first.current;
    first.current = undefined;
    if (s) shoot(s.file, s.at, s.planId);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const act = (c: Card) => ({
    grams: (items: { n: string; g: number }[]) => void run(() => api.grams(c.id, items, true), "Не записалось: нет связи. Попробуй ещё раз.", () => setOpen(null)),
    tie: (extra: boolean) => void run(() => api.tie(c.id, extra), "Не переключилось: нет связи. Попробуй ещё раз."),
    manual: (b: { as_plan: boolean; kcal?: number; protein?: number }) =>
      void run(() => api.manual(c.id, b), "Не записалось: нет связи. Попробуй ещё раз.", () => setOpen(null)),
    remove: async () => {
      const ok = await confirmDialog("Удалить фото?", { body: "Приём уйдёт из дня вместе со снимком.", confirmText: "Удалить", danger: true });
      if (ok) void run(() => api.remove(c.id), "Не удалилось: нет связи. Попробуй ещё раз.", () => setOpen(null));
    },
  });

  const at = 2 + eaten.length;
  return (
    <Screen>
      <Head title="Питание" sub={dayTitle(day.date)} onBack={onBack} />
      <DayRing day={day} i={0} />
      <Camera i={1} busy={busy} onShot={(f, t) => shoot(f, t)} />
      {err && <div className="fx-faint fx-warn fx-sync" role="alert">{err}</div>}
      {eaten.map((c, k) => c.photo || c.state !== "ok" ? (
        <div key={c.id}>
          <PhotoCard api={api} c={c} i={2 + Math.min(k, 4)} open={open === c.id} onToggle={() => setOpen((o) => (o === c.id ? null : c.id))} />
          {open === c.id && (
            <div ref={card} className="fx-seen-open">
              <Seen key={`${c.id}:${c.meal.status}:${c.kcal}`} c={c} auraAt={day.aura_at} busy={busy} act={act(c)} />
            </div>
          )}
        </div>
      ) : <MealRow key={c.id} api={api} c={c} i={2 + Math.min(k, 4)} />)}
      {!eaten.length && !plan.length && (
        <p className="fx-faint fx-empty fx-e" style={step(2)}>Сегодня пока пусто: сними первый приём. План питания на день ставит тренер AURA.</p>
      )}
      {plan.length > 0 && <div className="fx-lbl fx-e" style={step(Math.min(at, 6))}>Дальше по плану</div>}
      {plan.map((m, k) => <PlanSlot key={m.id} m={m} i={Math.min(at + 1 + k, 7)} busy={busy} onShot={shoot} />)}
    </Screen>
  );
}

/** Питание дня: кольцо, съёмка, лента фото и план. Пока фото ждёт AURA — спрашивает раз в 15 с и при возврате. */
export function FoodDay({ api, onBack, on, shot }: { api: FitApi; onBack: () => void; on?: string; shot?: Shot }) {
  const [day, setDay] = useState<Day | null>(null);
  const [net, setNet] = useState(false);
  const date = on ?? clientToday();
  const reload = useCallback(async () => { setDay(await api.day(date)); setNet(false); }, [api, date]);
  const load = useCallback(() => { setNet(false); setDay(null); reload().catch(() => setNet(true)); }, [reload]);
  useEffect(load, [load]);
  const waiting = !!day?.meals.some((m) => m.status === "waiting");
  useEffect(() => {
    const quiet = () => { reload().catch(() => undefined); };
    const vis = () => { if (document.visibilityState === "visible") quiet(); };
    document.addEventListener("visibilitychange", vis);
    const id = waiting ? window.setInterval(quiet, 15_000) : 0;
    return () => { document.removeEventListener("visibilitychange", vis); if (id) window.clearInterval(id); };
  }, [reload, waiting]);
  if (net) return <Status title="Питание" sub={dayTitle(date)} kind="net" text="День питания не загрузился. Проверь интернет и повтори." onRetry={load} onBack={onBack} />;
  if (!day) return <Status title="Питание" sub={dayTitle(date)} kind="load" onBack={onBack} />;
  return <View api={api} day={day} shot={shot} onBack={onBack} reload={reload} />;
}
