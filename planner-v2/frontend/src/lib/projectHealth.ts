import type { Project } from "../types";

/**
 * Статус проекта для кольца в шторке (облик AURA «Бенто»). Формула — та же, что у колец шторки «Жизни» в AURA
 * (~/alex-brain/runtime/mobile/src/variants/a/el/lifedrawer.js; выбор владельца 12.10 «Шторка жизни 1 с кольцами»):
 * у цели — её шанс (срок прошёл — 0); у остальных — среднее шанса целей поддерева и доли открытых задач в срок.
 * ≥ 70 — в порядке, 40–69 — внимание, < 40 — горит; ни целей, ни открытых задач — тихо.
 * Цвета — смысловые Planner (тепловая карта g/y/r): success · warning · danger.
 */
export type HealthTone = "good" | "mid" | "low" | "calm";

export interface ProjectHealth {
  /** Доля кольца 0–100; null — тихо (одна дорожка). */
  pct: number | null;
  tone: HealthTone;
  /** Почему так — подпись кольца для чтения экрана. */
  why: string;
  /** Шанс цели самого проекта (срок прошёл — 0); null — не цель. */
  own: number | null;
  /** Открыто и просрочено по поддереву. */
  open: number;
  late: number;
}

const NB = " ";
const toneOf = (pct: number): HealthTone => (pct >= 70 ? "good" : pct >= 40 ? "mid" : "low");

/** Срок цели прошёл: по weeks_left с бэка, без него — по target_date. */
export function goalLate(p: Project, today: string): boolean {
  if (p.weeks_left != null) return p.weeks_left < 0;
  return !!(p.target_date && p.target_date < today);
}

function goalScore(p: Project, today: string): number | null {
  if (goalLate(p, today)) return 0;
  return p.success_probability == null ? null : Math.max(0, Math.min(100, p.success_probability));
}

/** Статус каждого проекта дерева. lateByProject — просроченные задачи по project_id (сам проект, без детей). */
export function projectHealthMap(
  projects: Project[], lateByProject: Map<number, number>, today: string,
): Map<number, ProjectHealth> {
  const nodes = projects.filter((p) => !p.is_inbox);
  const kids = new Map<number | null, Project[]>();
  for (const p of nodes) {
    const k = p.parent_id ?? null;
    if (!kids.has(k)) kids.set(k, []);
    kids.get(k)!.push(p);
  }
  const out = new Map<number, ProjectHealth>();
  const walk = (p: Project, seen: Set<number>): { goals: number[]; open: number; late: number } => {
    const own = goalScore(p, today);
    const goals = own != null ? [own] : [];
    let open = Math.max(0, p.open_count || 0);
    let late = Math.min(open, lateByProject.get(p.id) ?? 0);
    for (const k of kids.get(p.id) ?? []) {
      if (seen.has(k.id)) continue;   // защита от петли parent → …
      seen.add(k.id);
      const s = walk(k, seen);
      goals.push(...s.goals); open += s.open; late += s.late;
    }
    let h: ProjectHealth;
    if (own != null) {
      h = { pct: own, tone: toneOf(own), why: own === 0 && p.target_date ? "срок прошёл" : `шанс ${own}${NB}%`, own, open, late };
    } else {
      const parts: number[] = [];
      const why: string[] = [];
      if (goals.length) {
        const g = goals.reduce((a, b) => a + b, 0) / goals.length;
        const out0 = goals.filter((x) => x === 0).length;
        parts.push(g); why.push(`цели ${Math.round(g)}${NB}%${out0 ? `, вне срока ${out0}` : ""}`);
      }
      if (open) {
        parts.push(((open - late) / open) * 100); why.push(`в срок ${open - late} из ${open}`);
      }
      if (!parts.length) h = { pct: null, tone: "calm", why: "целей и открытых задач нет", own, open, late };
      else {
        const pct = Math.round(parts.reduce((a, b) => a + b, 0) / parts.length);
        h = { pct, tone: toneOf(pct), why: why.join(" · "), own, open, late };
      }
    }
    out.set(p.id, h);
    return { goals, open, late };
  };
  for (const r of kids.get(null) ?? []) walk(r, new Set([r.id]));
  // узлы с родителем вне списка — сами по себе
  for (const p of nodes) if (!out.has(p.id)) walk(p, new Set([p.id]));
  return out;
}

/** Просроченные задачи по проекту — из списка «Просрочено». */
export function lateCounts(tasks: { project_id: number | null }[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const t of tasks) if (t.project_id != null) m.set(t.project_id, (m.get(t.project_id) ?? 0) + 1);
  return m;
}
