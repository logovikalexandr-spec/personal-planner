import { useEffect, useRef, type RefObject } from "react";

/**
 * Шторка за пальцем — механика шторки AURA (~/alex-brain/runtime/mobile/src/home/controller.js; Александр 01.10: «шторка
 * по свайпу должна выезжать и закрываться … с любого положения пальца на экране»; Planner 14.10: «свайп с таймлайна не
 * работает или работает криво … как в ауре работает очень хорошо»).
 *
 * Вправо из любого места — выезжает, влево по открытой — уезжает; панель идёт за пальцем, отпустил — доезжает по скорости
 * (быстрее 0,4 px/мс) или по половине ширины. Жест не забирает у своих: поле ввода, шиты и меню, строка задачи со своим
 * свайпом ([data-noswipe]), то, что листается вбок (Гант — пока может вернуться влево), и удержание — палец стоял 200 мс
 * (подъём блока таймлайна — 220 мс, создание удержанием, перенос проекта): это не шторка. От самого края (24 px) шторка
 * берёт жест и у строк задач. Касания, не pointer: на iOS прокрутка отменяет pointer-события. Пока панель идёт за
 * пальцем, касание дальше не идёт — таймлайн под ним не прокручивается.
 */
const HARD = "input, textarea, select, [contenteditable], .sheet-backdrop, .datepop-backdrop, .detail-menu-backdrop, .pv";
const SOFT = "[data-noswipe]";
const EDGE = 24;        // от края — жест шторки и поверх своих свайпов
const SLOP = 10;        // сдвиг, после которого понятно, чей жест
const EDGE_SLOP = 6;    // у края — раньше, чем строка задачи (её порог 8)
const STILL = 6;        // палец «стоит», пока сдвиг меньше
const HOLD_MS = 200;    // стоял дольше — удержание, не шторка
const FLING = 0.4;      // px/мс

/** Под пальцем то, что листается вбок само; back — только если может вернуться влево (листали). */
function sideScroller(el: Element | null, back: boolean): boolean {
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    if (n.scrollWidth > n.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(n).overflowX) && (!back || n.scrollLeft > 0)) return true;
  }
  return false;
}

export interface DrawerSwipeOptions {
  root: RefObject<HTMLElement>;       // .drawer-root — data-open: true | false | drag
  panel: RefObject<HTMLElement>;      // .drawer
  backdrop: RefObject<HTMLElement>;   // .drawer-backdrop
  isOpen: () => boolean;
  /** Нет чужого оверлея (быстрое добавление, карточка задачи), не идёт перенос проекта. */
  allowed: () => boolean;
  /** Палец повёл закрытую шторку — обновить её данные. */
  onOpening: () => void;
  /** Отпустил — открыть или закрыть. */
  onEnd: (open: boolean) => void;
}

interface Drag { x0: number; y0: number; t0: number; moved: number; x: number; open: boolean; edge: boolean; live: boolean; w: number }

export function useDrawerSwipe(opts: DrawerSwipeOptions): void {
  const o = useRef(opts);
  o.current = opts;

  useEffect(() => {
    let d: Drag | null = null;
    let quietUntil = 0;   // после протяжки — глушим синтетический клик (не закрыть только что открытую)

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

    const start = (e: TouchEvent) => {
      d = null;
      if (e.touches.length > 1 || !o.current.allowed()) return;
      const t = e.touches[0], target = e.target as Element | null;
      const open = o.current.isOpen();
      if (target?.closest?.(HARD)) return;
      const edge = !open && t.clientX <= EDGE;
      if (!edge && (target?.closest?.(SOFT) || sideScroller(target, !open))) return;
      d = { x0: t.clientX, y0: t.clientY, t0: performance.now(), moved: 0, x: t.clientX, open, edge, live: false, w: 0 };
    };
    const move = (e: TouchEvent) => {
      if (!d) return;
      const t = e.touches[0], dx = t.clientX - d.x0, dy = t.clientY - d.y0;
      if (!d.live) {
        if (!d.moved && Math.max(Math.abs(dx), Math.abs(dy)) >= STILL) d.moved = performance.now();
        if (d.moved && d.moved - d.t0 > HOLD_MS) { d = null; return; }                                  // стоял — удержание
        if (Math.abs(dy) > SLOP && Math.abs(dy) > Math.abs(dx)) { d = null; return; }                    // прокрутка
        if (Math.abs(dx) < (d.edge ? EDGE_SLOP : SLOP)) return;
        if (Math.abs(dx) <= Math.abs(dy)) { d = null; return; }
        if (!d.open && dx < 0) { d = null; return; }                                                    // влево по закрытой — не шторка
        const { r, p } = els();
        if (!r || !p) { d = null; return; }
        d.live = true;
        d.w = p.offsetWidth || 320;
        if (!d.open) { r.dataset.open = "drag"; o.current.onOpening(); }
      }
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      d.x = t.clientX;
      follow(d.open ? d.w + Math.min(0, dx) : Math.max(0, dx), d.w);
    };
    const end = () => {
      if (!d) return;
      const g = d;
      d = null;
      if (!g.live) return;
      const dx = g.x - g.x0, v = dx / Math.max(1, performance.now() - g.t0);
      const shown = g.open ? g.w + Math.min(0, dx) : Math.max(0, dx);
      quietUntil = performance.now() + 400;
      release(v > FLING ? true : v < -FLING ? false : shown > g.w / 2);
    };
    const cancel = () => { if (d?.live) release(d.open); d = null; };
    const click = (e: MouseEvent) => { if (performance.now() < quietUntil) { e.stopPropagation(); e.preventDefault(); } };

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
