import type { Priority } from "../types";

export const HOUR_H = 96;   // высота часа в таймлайне. 96 (было 56): 15-мин слот = 24px ≥ min-height 22px →
                            // короткие задачи читаемы, без наложения «каши» (07:00 Подъём/Душ/Медитация/Валик).
                            // Все px-расчёты и now-линия/скролл производны от HOUR_H → масштабируются автоматически.
export const STEP_MIN = 15;
export const PX_PER_MIN = HOUR_H / 60;
export const DAY_END = 24 * 60;
export const MIN_BLOCK_PX = 22;   // мин. высота блока (короткий блок не схлопывается ниже читаемой строки)
/** Мин. высота в минутах: короткий блок ВИЗУАЛЬНО занимает столько, даже если реально короче.
 *  Раскладка по колонкам использует это → близкие короткие задачи разводятся бок-о-бок (Apple-стиль). */
export const MIN_BLOCK_MIN = Math.ceil(MIN_BLOCK_PX / PX_PER_MIN);

export function snap15(min: number): number { return Math.round(min / STEP_MIN) * STEP_MIN; }
export function clamp(v: number, lo: number, hi: number): number { return Math.max(lo, Math.min(hi, v)); }
export function parseMin(t: string | null): number | null {
  if (!t) return null;
  const [h, m] = t.split(":");
  return Number(h) * 60 + Number(m);
}
function pad(n: number): string { return `${n}`.padStart(2, "0"); }
export function hhmm(min: number): string { return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`; }
export function hhmmss(min: number): string { return `${hhmm(min)}:00`; }

/** Y в координатах вьюпорта → минуты дня (учитывает скролл контейнера). */
export function pointerToMinutes(clientY: number, gridTop: number, scrollTop: number, offsetMin: number, pxPerMin = PX_PER_MIN): number {
  const yInGrid = clientY - gridTop + scrollTop;
  return offsetMin + yInGrid / pxPerMin;
}

/** Тап → блок 1ч на снапнутом часе. */
export function defaultRange(tapMin: number, snap: (m: number) => number = snap15): { startMin: number; endMin: number } {
  const s = snap(tapMin);
  return { startMin: s, endMin: s + 60 };
}

/** Протяжка → нормализованный диапазон (swap при движении вверх, <15мин→1ч). */
export function normalizeRange(a: number, b: number, snap: (m: number) => number = snap15): { startMin: number; endMin: number } {
  const start = snap(Math.min(a, b));
  let end = snap(Math.max(a, b));
  if (end - start < STEP_MIN) end = start + 60;
  return { startMin: start, endMin: end };
}

export interface CreatePayload { due_date: string; due_time: string; end_time: string; project_id: null; priority: Priority; }
export function createPayload(startMin: number, endMin: number, todayIso: string): CreatePayload {
  return { due_date: todayIso, due_time: hhmmss(startMin), end_time: hhmmss(endMin), project_id: null, priority: "none" };
}

/** Раскладка пересекающихся блоков по колонкам (greedy lane assignment, Apple-стиль). */
export function layoutColumns(
  blocks: { id: number; startMin: number; endMin: number }[],
): Map<number, { colIndex: number; colCount: number }> {
  const res = new Map<number, { colIndex: number; colCount: number }>();
  // визуальный конец блока: реальный конец ИЛИ старт+мин-высота (короткий блок занимает min-height-полосу).
  // близкие короткие задачи по нему «пересекаются» → разводятся по колонкам, даже если по времени встык.
  const visEnd = (b: { startMin: number; endMin: number }) => Math.max(b.endMin, b.startMin + MIN_BLOCK_MIN);
  const sorted = [...blocks].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
  let cluster: typeof sorted = [];
  let clusterEnd = -1;
  const flush = (group: typeof sorted) => {
    const colEnds: number[] = []; // индекс колонки → визуальный конец последнего блока в ней
    const colOf = new Map<number, number>();
    for (const b of group) {
      let placed = -1;
      for (let c = 0; c < colEnds.length; c++) {
        if (colEnds[c] <= b.startMin) { colEnds[c] = visEnd(b); placed = c; break; }
      }
      if (placed === -1) { colEnds.push(visEnd(b)); placed = colEnds.length - 1; }
      colOf.set(b.id, placed);
    }
    const colCount = colEnds.length;
    for (const b of group) res.set(b.id, { colIndex: colOf.get(b.id)!, colCount });
  };
  for (const b of sorted) {
    if (cluster.length && b.startMin >= clusterEnd) { flush(cluster); cluster = []; clusterEnd = -1; }
    cluster.push(b);
    clusterEnd = Math.max(clusterEnd, visEnd(b));
  }
  if (cluster.length) flush(cluster);
  return res;
}

/** Наложение вместо колонок (владелец 14.10: «задача показывается вся целиком, а на нее накладывается другая»).
 *  Длинная задача — во всю ширину; начавшаяся позже внутри неё ложится сверху. Рядом (пополам) — только почти
 *  одновременный старт (< PARALLEL_MIN): иначе верхняя закрыла бы заголовок нижней.
 *  stack — «Внахлёст»: верхняя сдвинута на indent px, нижняя видна карточкой за ней; rail — «Шапка и полоса»: от
 *  нижней остаются шапка и полоса слева, верхняя — правее полосы; frame — «Рамка»: нижняя — рамка-период, верхняя —
 *  внутри неё с отступом indent px с обеих сторон. host — у блока есть лежащие сверху (rail/frame рисуют его иначе). */
export type OverlapMode = "stack" | "rail" | "frame";
export const PARALLEL_MIN = 30;

/** Место блока: край = доля ширины дорожки + px (left = f0·W + p0, right = f1·W + p1); level — над кем лежит. */
export interface BlockPlace { f0: number; p0: number; f1: number; p1: number; level: number; host: boolean }

export function layoutOverlap(
  blocks: { id: number; startMin: number; endMin: number }[],
  mode: OverlapMode,
  indent: number,
  gutter = 4,
): Map<number, BlockPlace> {
  const visEnd = (b: { startMin: number; endMin: number }) => Math.max(b.endMin, b.startMin + MIN_BLOCK_MIN);
  // по старту; при равном — длинная первой (она нижняя), потом id — порядок стабилен
  const sorted = [...blocks].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin || a.id - b.id);
  type Node = { b: (typeof sorted)[number]; level: number; parent: Node | null; group: Node[]; kids: number; place?: BlockPlace };
  const nodes: Node[] = [];
  for (const b of sorted) {
    const over = nodes.filter((n) => n.b.startMin < visEnd(b) && visEnd(n.b) > b.startMin);
    const top = (xs: Node[]) => xs.reduce<Node | null>((m, n) => (!m || n.level >= m.level ? n : m), null);
    const sib = top(over.filter((n) => b.startMin - n.b.startMin < PARALLEL_MIN));
    if (sib) {
      const node: Node = { b, level: sib.level, parent: sib.parent, group: sib.group, kids: 0 };
      sib.group.push(node);
      nodes.push(node);
      continue;
    }
    const parent = top(over);
    const node: Node = { b, level: parent ? parent.level + 1 : 0, parent, group: [], kids: 0 };
    node.group.push(node);
    if (parent) parent.kids++;
    nodes.push(node);
  }
  // места — в порядке старта: родитель всегда раньше ребёнка, его место уже посчитано
  const res = new Map<number, BlockPlace>();
  for (const n of nodes) {
    if (n.place) continue;
    const p = n.parent?.place;
    let base: Omit<BlockPlace, "level" | "host">;
    if (!p) base = { f0: 0, p0: 0, f1: 1, p1: 0 };
    else if (mode === "frame") base = { f0: p.f0, p0: p.p0 + indent, f1: p.f1, p1: p.p1 - indent };
    else base = { f0: p.f0, p0: p.p0 + indent, f1: p.f1, p1: p.p1 };
    const k = n.group.length;
    n.group.forEach((g, i) => {
      const at = (x: number, y: number, t: number) => x + (y - x) * t;
      g.place = {
        f0: at(base.f0, base.f1, i / k), p0: at(base.p0, base.p1, i / k) + (i ? gutter / 2 : 0),
        f1: at(base.f0, base.f1, (i + 1) / k), p1: at(base.p0, base.p1, (i + 1) / k) - (i < k - 1 ? gutter / 2 : 0),
        level: g.level, host: g.kids > 0,
      };
      res.set(g.b.id, g.place);
    });
  }
  return res;
}
