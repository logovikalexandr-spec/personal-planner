import { memo, useEffect, useMemo, useState, type SyntheticEvent } from "react";
import {
  DndContext, MouseSensor, TouchSensor, closestCenter,
  useSensor, useSensors,
  type DragEndEvent, type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import type { Project } from "../types";
import { childCountMap, flatten, indentFor, MAX_DEPTH, type FlatProject } from "../lib/projectTree";
import { goalLate, type ProjectHealth } from "../lib/projectHealth";
import { IcoChevron, IcoMore, IcoPin } from "./icons";
import { tg } from "../telegram";

export type { FlatProject };

/** Облик AURA: статусы проектов для колец и сегодняшняя дата (null — прежний облик). */
export interface TreeAura { health: Map<number, ProjectHealth>; today: string }

function arrayMoveLocal<T>(arr: T[], from: number, to: number): T[] {
  const copy = arr.slice();
  const [moved] = copy.splice(from, 1);
  copy.splice(to, 0, moved);
  return copy;
}

function Icon({ p }: { p: Project }) {
  // Эмодзи выбран через пикер → он; не выбран → 📁 (явный «нет эмодзи», единый фолбэк во всех 3 местах).
  return <span style={{ fontSize: 18, lineHeight: 1 }}>{p.icon ?? "📁"}</span>;
}

/* ── облик AURA: строка как в шторке «Жизни» (mobile/src/variants/a/el/lifedrawer.js) — каретка слева, кольцо статуса
   вокруг значка, имя и подпись (шанс цели, срок, просрочено), число открытых; линии дерева — по уровням ── */
export const AURA_STEP = 36;       // отступ уровня, px
export const AURA_LINE = 10;       // линия уровня — левее начала строки ребёнка
const FALLBACK = "var(--text-muted)";   // у проекта и предков нет цвета
const MON = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
const dmy = (iso: string) => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(iso); return m ? `${Number(m[3])} ${MON[Number(m[2]) - 1]}` : ""; };

interface RowAura { health?: ProjectHealth; today: string; color: string; last: boolean; rails: boolean[] }

/** Кольцо вокруг значка: налив — доля, цвет — статус (тепловая карта Planner); тихо — пунктирная дорожка. */
function Ring({ p, h, size }: { p: Project; h?: ProjectHealth; size: number }) {
  const st = 3, r = (size - st) / 2, c = size / 2;
  const len = h?.pct == null ? 0 : Math.max(4, h.pct);
  return (
    <span className="pdw-rg" data-tone={h?.tone ?? "calm"} title={h?.why} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="pdw-track" cx={c} cy={c} r={r} strokeWidth={st} />
        {len > 0 && (
          <circle className="pdw-arc" cx={c} cy={c} r={r} pathLength={100} strokeWidth={st} strokeLinecap="round"
            strokeDasharray={`${Math.max(len - 3, 0.5).toFixed(1)} 200`} transform={`rotate(-88.5 ${c} ${c})`} />
        )}
      </svg>
      <span className="pdw-emo"><i className="pdw-glow" /><span>{p.icon ?? "📁"}</span></span>
    </span>
  );
}

/** Подпись под именем: шанс цели и срок словами, просроченные по поддереву. */
function subLine(p: Project, h: ProjectHealth | undefined, today: string): JSX.Element[] {
  const out: JSX.Element[] = [];
  if (p.success_probability != null) out.push(<b key="ch" className="pdw-ch num">{Math.round(p.success_probability)}%</b>);
  if (p.target_date) {
    const wl = p.weeks_left;
    out.push(goalLate(p, today)
      ? <span key="t" className="pdw-late">срок прошёл</span>
      : <span key="t">{wl != null && wl > 0 ? `${wl} нед` : `до ${dmy(p.target_date)}`}</span>);
  }
  if (h?.late) out.push(<span key="l" className="pdw-late">{h.late} просрочено</span>);
  return out.flatMap((el, i) => (i ? [<span key={`s${i}`} aria-hidden="true">·</span>, el] : [el]));
}

/** Линии дерева: last — последний ребёнок у родителя (└), rails[k] — линия уровня k+1 идёт дальше вниз. */
export function treeGuides(flat: FlatProject[]): { last: boolean; rails: boolean[] }[] {
  const lastAt = new Map<number | null, number>();
  flat.forEach((p, i) => lastAt.set(p.parent_id ?? null, i));
  const stack: boolean[] = [];
  return flat.map((p, i) => {
    const last = lastAt.get(p.parent_id ?? null) === i;
    stack.length = p.depth;
    const rails = stack.slice(1).map((l) => !l);
    stack.push(last);
    return { last, rails };
  });
}

/** Цвет проекта: свой, иначе родителя (как в шторке «Жизни»). */
export function colorMap(projects: Project[]): Map<number, string> {
  const byId = new Map(projects.map((p) => [p.id, p]));
  const out = new Map<number, string>();
  for (const p of projects) {
    let cur: Project | undefined = p;
    const seen = new Set<number>();
    while (cur && !cur.color && cur.parent_id != null && !seen.has(cur.id)) { seen.add(cur.id); cur = byId.get(cur.parent_id); }
    out.set(p.id, cur?.color || FALLBACK);
  }
  return out;
}

const Row = memo(function Row({
  item, isActiveSelected, hasChildren, expanded, count, onSelect, onToggle, onMenu, aura,
}: {
  item: FlatProject;
  isActiveSelected: boolean;
  hasChildren: boolean;
  expanded: boolean;
  count: number;
  onSelect: (p: FlatProject) => void;
  onToggle: (id: number) => void;
  onMenu: (p: FlatProject) => void;
  aura?: RowAura;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.id });

  const translate = transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined;
  const style = {
    transform: isDragging && translate ? `${translate} scale(1.02)` : translate,
    transition,
    paddingLeft: indentFor(item.depth),
    zIndex: isDragging ? 50 : undefined,
  };

  const stop = (e: SyntheticEvent) => e.stopPropagation();
  const stopActivators = { onPointerDown: stop, onTouchStart: stop, onMouseDown: stop };

  if (aura) {
    const d = Math.min(item.depth, MAX_DEPTH);
    const sub = subLine(item, aura.health, aura.today);
    return (
      <div
        ref={setNodeRef}
        className={`tree-row pdw-row ${isActiveSelected ? "active" : ""} ${isDragging ? "lifted" : ""}`}
        data-depth={d}
        style={{ ...style, paddingLeft: d * AURA_STEP, ["--c" as string]: aura.color }}
        {...attributes}
        {...listeners}
        onClick={() => onSelect(item)}
      >
        {aura.rails.map((on, k) => (on ? <i key={k} className="pdw-rail" style={{ left: (k + 1) * AURA_STEP - AURA_LINE }} /> : null))}
        {d > 0 && <i className={`pdw-elbow ${aura.last ? "last" : ""}`} style={{ left: d * AURA_STEP - AURA_LINE }} />}
        {hasChildren ? (
          <button className="pdw-caret" {...stopActivators} onClick={(e) => { stop(e); onToggle(item.id); }}
            aria-expanded={expanded} aria-label={`${expanded ? "Свернуть" : "Развернуть"} ${item.name}`}>
            <IcoChevron />
          </button>
        ) : <i className="pdw-caret" />}
        <span className="pdw-main">
          <Ring p={item} h={aura.health} size={d ? 32 : 40} />
          <span className="pdw-tt">
            <b>{item.pinned && <span className="tree-pin"><IcoPin /></span>}{item.name}</b>
            {sub.length > 0 && <span className="pdw-sub">{sub}</span>}
          </span>
          {count > 0 && <b className="pdw-n num">{count}</b>}
        </span>
        <button className="pdw-more" {...stopActivators} onClick={(e) => { stop(e); onMenu(item); }} aria-label="Меню">
          <IcoMore />
        </button>
      </div>
    );
  }

  return (
    <div
      ref={setNodeRef}
      className={`drawer-row tree-row ${isActiveSelected ? "active" : ""} ${isDragging ? "lifted" : ""}`}
      style={style}
      {...attributes}
      {...listeners}
      onClick={() => onSelect(item)}
    >
      <span className="drawer-ico"><Icon p={item} /></span>
      <span className="drawer-label">
        {item.pinned && <span className="tree-pin"><IcoPin /></span>}
        {item.name}
      </span>
      {count > 0 && <span className="drawer-count">{count}</span>}
      {hasChildren && (
        <button className="tree-btn" {...stopActivators} onClick={(e) => { stop(e); onToggle(item.id); }}>
          <span className={`tree-chev ${expanded ? "open" : ""}`}><IcoChevron /></span>
        </button>
      )}
      <button className="tree-btn" {...stopActivators} onClick={(e) => { stop(e); onMenu(item); }} aria-label="Меню">
        <IcoMore />
      </button>
    </div>
  );
});

export type TreeLoadState = "loading" | "error" | "ready";

export function ProjectTree({
  projects, activeProjectId, expanded, subtreeCount, onSelect, onToggle, onMenu, onReorder, onDragActiveChange,
  state = "ready", onRetry, aura = null,
}: {
  projects: Project[];
  activeProjectId: number | null;
  expanded: Set<number>;
  subtreeCount: (id: number) => number;
  onSelect: (p: Project) => void;
  onToggle: (id: number) => void;
  onMenu: (p: Project) => void;
  onReorder: (items: { id: number; parent_id: number | null; order_index: number }[]) => void;
  onDragActiveChange?: (active: boolean) => void;
  /** Состояние загрузки дерева — скелетон/ошибка отличимы от пустого (PATTERNS §Состояния). */
  state?: TreeLoadState;
  /** Повтор загрузки в состоянии ошибки. */
  onRetry?: () => void;
  /** Облик AURA: кольца статуса и линии дерева (шторка как у «Жизни»). */
  aura?: TreeAura | null;
}) {
  const [activeId, setActiveId] = useState<number | null>(null);

  // ONE touch sensor only (Pointer+Touch together breaks on iOS WebView). Mouse for desktop.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 10 } }),
  );

  // While dragging, kill native scroll without touching touch-action (which would
  // cancel the active touch on iOS). Non-passive preventDefault leaves the gesture intact.
  useEffect(() => {
    if (activeId == null) return;
    const block = (e: TouchEvent) => e.preventDefault();
    document.addEventListener("touchmove", block, { passive: false });
    return () => document.removeEventListener("touchmove", block);
  }, [activeId]);

  const flat = useMemo(() => flatten(projects, { expanded }), [projects, expanded]);

  const childCount = useMemo(() => childCountMap(projects), [projects]);
  const guides = useMemo(() => (aura ? treeGuides(flat) : null), [aura, flat]);
  const colors = useMemo(() => (aura ? colorMap(projects) : null), [aura, projects]);

  const ids = flat.map((i) => i.id);

  function handleStart(e: DragStartEvent) {
    setActiveId(Number(e.active.id));
    onDragActiveChange?.(true);
    (tg() as { HapticFeedback?: { impactOccurred?: (s: string) => void } } | undefined)
      ?.HapticFeedback?.impactOccurred?.("medium");
  }

  function handleEnd(e: DragEndEvent) {
    const aId = activeId;
    setActiveId(null);
    onDragActiveChange?.(false);
    if (aId == null || !e.over) return;
    const overId = Number(e.over.id);
    if (overId === aId) return;

    const activeItem = flat.find((i) => i.id === aId);
    if (!activeItem) return;
    const parent = activeItem.parent_id ?? null;

    const aIdx = flat.findIndex((i) => i.id === aId);
    const oIdx = flat.findIndex((i) => i.id === overId);
    if (aIdx < 0 || oIdx < 0) return;

    // reorder within the SAME parent only — never reparent via drag
    const moved = arrayMoveLocal(flat, aIdx, oIdx);
    const siblings = moved.filter((i) => (i.parent_id ?? null) === parent);
    const payload = siblings.map((i, idx) => ({ id: i.id, parent_id: parent, order_index: idx }));
    onReorder(payload);
  }

  if (state === "loading") {
    return (
      <div aria-busy="true">
        {[0, 1, 2].map((i) => <div key={i} className="lists-skeleton-row" />)}
      </div>
    );
  }

  if (state === "error") {
    return (
      <div className="tree-state">
        <div className="muted">Не удалось загрузить проекты</div>
        <button className="btn btn-ghost" onClick={() => onRetry?.()}>Повторить</button>
      </div>
    );
  }

  return (
    <DndContext
      sensors={sensors}
      autoScroll={false}
      collisionDetection={closestCenter}
      onDragStart={handleStart}
      onDragEnd={handleEnd}
      onDragCancel={() => { setActiveId(null); onDragActiveChange?.(false); }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        {flat.map((item, i) => (
          <Row
            key={item.id}
            item={item}
            isActiveSelected={activeProjectId === item.id}
            hasChildren={(childCount.get(item.id) ?? 0) > 0}
            expanded={expanded.has(item.id)}
            count={subtreeCount(item.id)}
            onSelect={onSelect}
            onToggle={onToggle}
            onMenu={onMenu}
            aura={aura && guides && colors ? {
              health: aura.health.get(item.id), today: aura.today, color: colors.get(item.id) ?? FALLBACK, ...guides[i],
            } : undefined}
          />
        ))}
      </SortableContext>
    </DndContext>
  );
}
