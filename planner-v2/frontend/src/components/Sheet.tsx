import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// Видимая зона = visualViewport (ИСКЛЮЧАЕТ клавиатуру на iOS). Бэкдроп/лист привязываем
// к ней, иначе при клаве (≈40% экрана) лист высотой 85dvh уезжает верхом за экран.
function vpRect(): { top: number; height: number } {
  const vv = window.visualViewport;
  return vv ? { top: vv.offsetTop, height: vv.height } : { top: 0, height: window.innerHeight };
}

/**
 * Лист за пальцем (владелец 14.10: «шторка должна плавно выезжать и по моему свайпу плавно уезжать»; параметры — как у
 * листа iOS и vaul). Выезжает снизу 420 мс той же кривой, что шторка. Вниз его ведут за ползунок всегда, за содержимое —
 * когда оно прокручено к началу; лист идёт за пальцем, затемнение тает; отпустил — уезжает по скорости (быстрее 0,4 px/мс)
 * или пройдя четверть высоты, иначе возвращается. Родители размонтируют лист сразу (выбор строки, «Готово») — тогда
 * уезжает его копия. Ползунок не листается с содержимым, верх листа — ниже статус-бара.
 */
const IN_MS = 420;
const OUT_MS = 300;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const FLING = 0.4;      // px/мс
const SHARE = 0.25;     // доля высоты листа
const OFF = "translate3d(0, calc(100% + 80px), 0)";   // + тень над листом
const NO_DRAG = "input, textarea, select, [contenteditable], [data-noswipe]";

const still = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

function slideOut(dim: HTMLElement | null, sh: HTMLElement | null, ms: number, done: () => void) {
  if (still() || ms <= 0 || !sh?.offsetHeight) { done(); return; }   // нечем двигать (jsdom, скрыт)
  const tr = `${ms}ms ${EASE}`;
  if (dim) { dim.style.transition = `opacity ${tr}`; dim.style.opacity = "0"; }
  if (sh) { sh.style.transition = `transform ${tr}`; sh.style.transform = OFF; }
  window.setTimeout(done, ms + 20);
}

/** Лист уже размонтирован — уезжает его копия (без React, касания сквозь). */
function ghostOut(bd: HTMLElement, scrollTop: number) {
  const g = bd.cloneNode(true) as HTMLElement;
  g.setAttribute("aria-hidden", "true");
  g.setAttribute("inert", "");
  g.style.pointerEvents = "none";
  const from = bd.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
  g.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea").forEach((el, i) => { el.value = from[i]?.value ?? el.value; });
  document.body.appendChild(g);
  const body = g.querySelector<HTMLElement>(".sheet-body");
  if (body) body.scrollTop = scrollTop;
  void g.offsetHeight;
  slideOut(g.querySelector(".sheet-dim"), g.querySelector(".sheet"), OUT_MS, () => g.remove());
}

export function Sheet({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const bdRef = useRef<HTMLDivElement>(null);
  const dimRef = useRef<HTMLDivElement>(null);
  const shRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const leaving = useRef(false);   // уезжает сам — копия не нужна
  const mounted = useRef(true);
  const dismiss = useRef<(v: number) => void>(() => {});

  // Считаем ДО первой отрисовки (инициализатор useState), чтобы лист сразу был на месте.
  const [vp, setVp] = useState<{ top: number; height: number }>(vpRect);
  useLayoutEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const place = () => setVp(vpRect());
    place();
    vv.addEventListener("resize", place);
    vv.addEventListener("scroll", place);
    return () => {
      vv.removeEventListener("resize", place);
      vv.removeEventListener("scroll", place);
    };
  }, []);

  // Выезд: первый кадр — за нижним краем (нет data-open), сразу — открыт, переход в CSS.
  // Уход без нас (родитель размонтировал) — копия уезжает вниз; в StrictMode пробное размонтирование оставляет узел в DOM.
  useLayoutEffect(() => {
    const bd = bdRef.current;
    const body = bodyRef.current;
    if (!bd) return;
    void bd.offsetHeight;
    bd.dataset.open = "true";
    return () => {
      if (leaving.current || still()) return;
      const top = body?.scrollTop ?? 0;
      const h = shRef.current?.offsetHeight ?? 0;
      if (!h) return;   // нечего показывать (jsdom, скрыт)
      queueMicrotask(() => { if (!bd.isConnected) ghostOut(bd, top); });
    };
  }, []);

  useEffect(() => {
    mounted.current = true;
    const sh = shRef.current, dim = dimRef.current, body = bodyRef.current;
    if (!sh || !dim || !body) return;

    const back = () => {
      sh.style.transition = `transform ${IN_MS}ms ${EASE}`;
      dim.style.transition = `opacity ${IN_MS}ms ${EASE}`;
      sh.style.transform = dim.style.opacity = "";
    };
    dismiss.current = (v: number) => {
      if (leaving.current) return;
      leaving.current = true;
      const h = sh.offsetHeight || 1;
      const y = typeof DOMMatrixReadOnly === "undefined" ? 0 : new DOMMatrixReadOnly(getComputedStyle(sh).transform).f;
      const ms = v > 0 ? Math.max(160, Math.min(OUT_MS, (h - y) / v)) : OUT_MS;
      slideOut(dim, sh, ms, () => {
        close.current();
        // родитель не закрыл (подтверждение, ошибка) — лист возвращается
        window.setTimeout(() => { if (mounted.current) { leaving.current = false; back(); } }, 200);
      });
    };

    type Drag = { x0: number; y0: number; grip: boolean; live: boolean; side: boolean; x: number; dy: number; h: number; pts: [number, number][] };
    let d: Drag | null = null;

    const follow = (y: number, h: number) => {
      sh.style.transition = dim.style.transition = "none";
      sh.style.transform = `translate3d(0, ${y}px, 0)`;
      dim.style.opacity = String(Math.max(0, 1 - y / h));
    };
    const start = (e: TouchEvent) => {
      d = null;
      if (e.touches.length !== 1 || leaving.current) return;
      const t = e.touches[0], target = e.target as Element;
      const grip = !!target.closest?.(".sheet-grab");
      if (!grip && (target.closest?.(NO_DRAG) || body.scrollTop > 0)) return;
      d = { x0: t.clientX, y0: t.clientY, grip, live: false, side: false, x: t.clientX, dy: 0, h: 0, pts: [[performance.now(), t.clientY]] };
    };
    const move = (e: TouchEvent) => {
      if (!d) return;
      const t = e.touches[0], dx = t.clientX - d.x0, dy = t.clientY - d.y0;
      if (!d.live) {
        if (!dx && !dy) return;
        // с ползунка вбок — прежний «шаг назад» (вправо > 60 px)
        if (d.grip && Math.abs(dx) > Math.abs(dy)) { d.side = true; d.x = t.clientX; return; }
        // за содержимое — только вниз и с самого начала прокрутки; вверх и вбок — листать
        if (dy <= 0 || Math.abs(dx) > dy || (!d.grip && body.scrollTop > 0)) { d = null; return; }
        d.live = true;
        d.h = sh.offsetHeight || 1;
      }
      if (e.cancelable) e.preventDefault();
      const now = performance.now();
      d.pts.push([now, t.clientY]);
      while (d.pts.length > 2 && now - d.pts[0][0] > 100) d.pts.shift();
      d.dy = Math.max(0, dy);
      follow(d.dy, d.h);
    };
    const end = () => {
      if (!d) return;
      const g = d;
      d = null;
      if (!g.live) {
        if (g.side && g.x - g.x0 > 60) dismiss.current(0);
        return;
      }
      const [t0, y0] = g.pts[0], [t1, y1] = g.pts[g.pts.length - 1];
      const v = t1 > t0 ? (y1 - y0) / (t1 - t0) : 0;
      if (v > FLING || (v > -0.1 && g.dy > g.h * SHARE)) dismiss.current(Math.max(v, 0));
      else back();
    };
    const cancel = () => { if (d?.live) back(); d = null; };

    sh.addEventListener("touchstart", start, { passive: true });
    sh.addEventListener("touchmove", move, { passive: false });
    sh.addEventListener("touchend", end);
    sh.addEventListener("touchcancel", cancel);
    return () => {
      mounted.current = false;
      sh.removeEventListener("touchstart", start);
      sh.removeEventListener("touchmove", move);
      sh.removeEventListener("touchend", end);
      sh.removeEventListener("touchcancel", cancel);
    };
  }, []);

  // Портал в body: иначе шит, отрендеренный внутри Drawer (у .drawer transform+
  // will-change → containing block для position:fixed), позиционируется относительно
  // шторки = «висит в воздухе», drag/backdrop ломаются. В body — fixed резолвится к вьюпорту.
  return createPortal(
    <div className="sheet-backdrop" ref={bdRef} style={{ top: vp.top, height: vp.height }} onClick={() => dismiss.current(0)}>
      <div className="sheet-dim" ref={dimRef} />
      <div
        className="sheet"
        ref={shRef}
        style={{ maxHeight: `calc(${vp.height}px - env(safe-area-inset-top) - 10px)` }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-grab"><div className="sheet-grip" /></div>
        <div className="sheet-body" ref={bodyRef}>{children}</div>
      </div>
    </div>,
    document.body,
  );
}
