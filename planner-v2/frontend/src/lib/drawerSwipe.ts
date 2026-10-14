import { useEffect, useRef, type RefObject } from "react";

/**
 * Свайп вправо: назад, если у экрана есть «‹», иначе — шторка (Александр 14.10: «выход по свайпу на предыдущий экран,
 * а если таймлайн то свай на шторку»).
 *
 * Шторка — механика шторки AURA (~/alex-brain/runtime/mobile/src/home/controller.js; Александр 01.10: «шторка по свайпу
 * должна выезжать и закрываться … с любого положения пальца на экране»; Planner 14.10: «свайп с таймлайна не работает или
 * работает криво … как в ауре работает очень хорошо»). Вправо из любого места — выезжает, влево по открытой — уезжает;
 * панель идёт за пальцем, отпустил — доезжает по скорости (быстрее 0,4 px/мс) или по половине ширины.
 *
 * Назад — как жест «назад» в iOS. «‹» экрана помечен [data-swipe-back], экран — [data-swipe-layer]; свайп делает то же,
 * что нажатие «‹». Слой поверх прежнего экрана (over: карточка задачи) уезжает вправо за пальцем, под ним — экран, откуда
 * пришли, в тени, которая светлеет; отпустил — уезжает по скорости последних касаний или с половины ширины, иначе
 * возвращается. Вид на месте (page: «Сегодня» списком — прежний вид не под ним) тянется с сопротивлением; отпустил после
 * 72 px или взмахом — прежний вид въезжает слева.
 *
 * Жест не забирает у своих: поле, в котором пишут, шиты и меню, строка задачи со своим свайпом ([data-noswipe]), то, что
 * листается вбок (Гант — пока может вернуться влево), и удержание — палец стоял 200 мс (подъём блока таймлайна — 220 мс,
 * создание удержанием, перенос проекта). От самого края (24 px) жест берёт и у строк задач. Касания, не pointer: на iOS
 * прокрутка отменяет pointer-события. Пока экран идёт за пальцем, касание дальше не идёт — под ним ничего не листается.
 */
const HARD = ".sheet-backdrop, .datepop-backdrop, .detail-menu-backdrop, .pv";
const FIELD = "input, textarea, select, [contenteditable]";   // мешает, только когда в нём пишут
const SOFT = "[data-noswipe]";
const EDGE = 24;        // от края — жест и поверх своих свайпов
const SLOP = 10;        // сдвиг, после которого понятно, чей жест
const EDGE_SLOP = 6;    // у края — раньше, чем строка задачи (её порог 8)
const STILL = 6;        // палец «стоит», пока сдвиг меньше
const HOLD_MS = 200;    // стоял дольше — удержание, не жест
const FLING = 0.4;      // px/мс
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";   // кривая шторки и листа
const SHADE = 0.42;     // тень над прежним экраном в начале жеста «назад»
const PAGE_GO = 72;     // вид на месте: столько пальцем — назад
const PAGE_MAX = 120;   // вид на месте: дальше не тянется

/** Под пальцем то, что листается вбок само; back — только если может вернуться влево (листали). */
function sideScroller(el: Element | null, back: boolean): boolean {
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    if (n.scrollWidth > n.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(n).overflowX) && (!back || n.scrollLeft > 0)) return true;
  }
  return false;
}

interface Back { btn: HTMLElement; layer: HTMLElement; over: boolean }

/** «‹» верхнего экрана: видимая [data-swipe-back], последняя в разметке (карточка задачи — после экранов). */
function backTarget(): Back | null {
  const all = document.querySelectorAll<HTMLElement>("[data-swipe-back]");
  for (let i = all.length - 1; i >= 0; i--) {
    const btn = all[i];
    if (!btn.getClientRects().length || btn.closest("[inert]")) continue;
    const layer = btn.closest<HTMLElement>("[data-swipe-layer]");
    if (layer) return { btn, layer, over: layer.dataset.swipeLayer === "over" };
  }
  return null;
}

const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** Вид на месте: палец ушёл на dx — вид на столько, с сопротивлением, не дальше PAGE_MAX. */
const rubber = (dx: number) => PAGE_MAX * (1 - 1 / (1 + Math.max(0, dx) / (PAGE_MAX * 1.6)));

export interface DrawerSwipeOptions {
  root: RefObject<HTMLElement>;       // .drawer-root — data-open: true | false | drag
  panel: RefObject<HTMLElement>;      // .drawer
  backdrop: RefObject<HTMLElement>;   // .drawer-backdrop
  isOpen: () => boolean;
  /** Нет чужого оверлея (быстрое добавление), не идёт перенос проекта. */
  allowed: () => boolean;
  /** Палец повёл закрытую шторку — обновить её данные. */
  onOpening: () => void;
  /** Отпустил — открыть или закрыть. */
  onEnd: (open: boolean) => void;
}

interface Drag {
  x0: number; y0: number; t0: number; moved: number; x: number; open: boolean; edge: boolean; live: boolean; w: number;
  back: Back | null;
  vx: number; lx: number; lt: number;   // скорость последних касаний — для «назад»
  shade: HTMLDivElement | null;
}

export function useDrawerSwipe(opts: DrawerSwipeOptions): void {
  const o = useRef(opts);
  o.current = opts;

  useEffect(() => {
    let d: Drag | null = null;
    let quietUntil = 0;   // после протяжки — глушим синтетический клик (не закрыть только что открытую)
    let busyUntil = 0;    // экран ещё уезжает — новый жест не начинать
    let own = false;      // наше нажатие «‹» — его не глушить

    const els = () => ({ r: o.current.root.current, p: o.current.panel.current, b: o.current.backdrop.current });
    const follow = (shown: number, w: number) => {   // shown — насколько панель выехала, 0…w
      const { p, b } = els();
      if (!p || !b) return;
      p.style.transition = b.style.transition = "none";
      p.style.transform = `translateX(${Math.min(0, shown - w)}px)`;
      b.style.opacity = String(Math.max(0, Math.min(1, shown / w)));
    };
    const release = (open: boolean) => {
      const { r, p, b } = els();
      if (p) { p.style.transition = ""; p.style.transform = ""; }
      if (b) { b.style.transition = ""; b.style.opacity = ""; }
      if (r) r.dataset.open = String(open);   // сразу, до перерисовки React: панель доезжает от пальца, без кадра назад
      o.current.onEnd(open);
    };

    // ── назад ──
    const backLive = (g: Drag) => {
      const { layer, over } = g.back!;
      g.w = layer.offsetWidth || window.innerWidth;
      layer.style.transition = "none";
      layer.style.willChange = "transform";
      if (!over) return;
      // тень над прежним экраном: сосед слоя с тем же z-index — под слоем, над всем остальным
      const s = document.createElement("div");
      s.className = "swipe-back-shade";
      s.style.zIndex = getComputedStyle(layer).zIndex;
      s.style.opacity = String(SHADE);
      layer.before(s);
      g.shade = s;
      layer.classList.add("swipe-back-live");
    };
    const backFollow = (g: Drag) => {
      const { layer, over } = g.back!;
      const dx = Math.max(0, g.x - g.x0);
      layer.style.transform = `translateX(${over ? dx : rubber(dx)}px)`;
      if (g.shade) g.shade.style.opacity = String(SHADE * (1 - Math.min(1, dx / g.w)));
    };
    const clean = (layer: HTMLElement, shade: HTMLDivElement | null) => {
      shade?.remove();
      layer.classList.remove("swipe-back-live");
      layer.style.transition = layer.style.transform = layer.style.willChange = layer.style.opacity = "";
    };
    const backEnd = (g: Drag) => {
      const { btn, layer, over } = g.back!;
      const dx = Math.max(0, g.x - g.x0);
      const go = g.vx > FLING || (g.vx > -FLING && (over ? dx > g.w / 2 : dx > PAGE_GO));
      const calm = reduced();
      const goBack = () => {
        (document.activeElement as HTMLElement | null)?.blur?.();   // заметка и название сохраняются на blur
        own = true;
        try { btn.click(); } finally { own = false; }
      };
      if (go && over) {
        // уезжает со скоростью пальца, но не дольше 300 мс; потом — то же, что «‹»
        const ms = calm ? 0 : Math.round(Math.max(160, Math.min(300, (g.w - dx) / Math.max(g.vx, 1.2))));
        layer.style.transition = `transform ${ms}ms ${EASE}`;
        layer.style.transform = `translateX(${g.w}px)`;
        if (g.shade) { g.shade.style.transition = `opacity ${ms}ms ${EASE}`; g.shade.style.opacity = "0"; }
        busyUntil = performance.now() + ms + 200;
        window.setTimeout(() => {
          goBack();
          requestAnimationFrame(() => clean(layer, g.shade));   // слой уже снят; если нет — встанет на место
        }, ms);
        return;
      }
      if (go) {
        // вид на месте: React меняет вид в том же узле — прежний въезжает слева
        goBack();
        busyUntil = performance.now() + 320;
        requestAnimationFrame(() => {
          clean(layer, null);
          if (calm || !layer.isConnected) return;
          layer.style.transition = "none";
          layer.style.transform = "translateX(-28px)";
          layer.style.opacity = "0";
          void layer.offsetWidth;
          layer.style.transition = `transform 300ms ${EASE}, opacity 200ms ease-out`;
          layer.style.transform = layer.style.opacity = "";
          window.setTimeout(() => { layer.style.transition = ""; }, 320);
        });
        return;
      }
      // не дотянул — на место
      const ms = calm ? 0 : 260;
      layer.style.transition = `transform ${ms}ms ${EASE}`;
      layer.style.transform = "translateX(0px)";
      if (g.shade) { g.shade.style.transition = `opacity ${ms}ms ${EASE}`; g.shade.style.opacity = String(SHADE); }
      busyUntil = performance.now() + ms;
      window.setTimeout(() => clean(layer, g.shade), ms);
    };

    const start = (e: TouchEvent) => {
      d = null;
      if (e.touches.length > 1 || !o.current.allowed() || performance.now() < busyUntil) return;
      const t = e.touches[0], target = e.target as Element | null;
      const open = o.current.isOpen();
      if (target?.closest?.(HARD)) return;
      const field = target?.closest?.(FIELD);
      if (field && field === document.activeElement) return;   // в нём пишут — палец его
      const back = open ? null : backTarget();
      const edge = !open && t.clientX <= EDGE;
      if (!edge && (target?.closest?.(SOFT) || sideScroller(target, !open))) return;
      const now = performance.now();
      d = { x0: t.clientX, y0: t.clientY, t0: now, moved: 0, x: t.clientX, open, edge, live: false, w: 0, back, vx: 0, lx: t.clientX, lt: now, shade: null };
    };
    const move = (e: TouchEvent) => {
      if (!d) return;
      const t = e.touches[0], dx = t.clientX - d.x0, dy = t.clientY - d.y0;
      const now = performance.now();
      if (now > d.lt) { d.vx = 0.7 * ((t.clientX - d.lx) / (now - d.lt)) + 0.3 * d.vx; d.lx = t.clientX; d.lt = now; }
      if (!d.live) {
        if (!d.moved && Math.max(Math.abs(dx), Math.abs(dy)) >= STILL) d.moved = now;
        if (d.moved && d.moved - d.t0 > HOLD_MS) { d = null; return; }                                  // стоял — удержание
        if (Math.abs(dy) > SLOP && Math.abs(dy) > Math.abs(dx)) { d = null; return; }                    // прокрутка
        if (Math.abs(dx) < (d.edge ? EDGE_SLOP : SLOP)) return;
        if (Math.abs(dx) <= Math.abs(dy)) { d = null; return; }
        if (!d.open && dx < 0) { d = null; return; }                                                    // влево — не наш
        d.live = true;
        if (d.back) backLive(d);
        else {
          const { r, p } = els();
          if (!r || !p) { d = null; return; }
          d.w = p.offsetWidth || 320;
          if (!d.open) { r.dataset.open = "drag"; o.current.onOpening(); }
        }
      }
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      d.x = t.clientX;
      if (d.back) backFollow(d);
      else follow(d.open ? d.w + Math.min(0, dx) : Math.max(0, dx), d.w);
    };
    const end = () => {
      if (!d) return;
      const g = d;
      d = null;
      if (!g.live) return;
      quietUntil = performance.now() + 400;
      if (performance.now() - g.lt > 80) g.vx = 0;   // палец остановился перед отпусканием — не взмах
      if (g.back) { backEnd(g); return; }
      const dx = g.x - g.x0, v = dx / Math.max(1, performance.now() - g.t0);
      const shown = g.open ? g.w + Math.min(0, dx) : Math.max(0, dx);
      release(v > FLING ? true : v < -FLING ? false : shown > g.w / 2);
    };
    const cancel = () => {
      const g = d;
      d = null;
      if (!g?.live) return;
      if (g.back) { g.x = g.x0; g.vx = 0; backEnd(g); } else release(g.open);
    };
    const click = (e: MouseEvent) => { if (!own && performance.now() < quietUntil) { e.stopPropagation(); e.preventDefault(); } };

    document.addEventListener("touchstart", start, { capture: true, passive: true });
    document.addEventListener("touchmove", move, { capture: true, passive: false });
    document.addEventListener("touchend", end, { capture: true });
    document.addEventListener("touchcancel", cancel, { capture: true });
    document.addEventListener("click", click, { capture: true });
    return () => {
      document.removeEventListener("touchstart", start, { capture: true });
      document.removeEventListener("touchmove", move, { capture: true });
      document.removeEventListener("touchend", end, { capture: true });
      document.removeEventListener("touchcancel", cancel, { capture: true });
      document.removeEventListener("click", click, { capture: true });
    };
  }, []);
}
