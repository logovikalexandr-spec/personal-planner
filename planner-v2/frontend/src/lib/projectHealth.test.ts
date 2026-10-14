import { describe, expect, it } from "vitest";
import { lateCounts, projectHealthMap } from "./projectHealth";
import type { Project } from "../types";

const P = (id: number, parent: number | null, open: number, extra: Partial<Project> = {}): Project =>
  ({ id, name: `p${id}`, slug: `p${id}`, is_inbox: false, parent_id: parent, open_count: open, color: null, icon: null,
     pinned: false, order_index: 0, ...extra } as Project);
const DAY = "2026-10-14";

describe("projectHealthMap — кольца шторки (формула колец «Жизни»)", () => {
  it("цель — её шанс; срок прошёл — 0", () => {
    const m = projectHealthMap([P(1, null, 0, { success_probability: 65, weeks_left: 32 }),
                                P(2, null, 0, { success_probability: 80, target_date: "2026-10-01", weeks_left: -2 })], new Map(), DAY);
    expect(m.get(1)).toMatchObject({ pct: 65, tone: "mid" });
    expect(m.get(2)).toMatchObject({ pct: 0, tone: "low", why: "срок прошёл" });
  });

  it("сфера — среднее шанса целей поддерева и доли задач в срок", () => {
    // родитель: 4 открыто, 1 просрочено (75 % в срок) + цель-ребёнок 65 % → (65 + 75) / 2 = 70
    const m = projectHealthMap([P(1, null, 2), P(2, 1, 2, { success_probability: 65 })], new Map([[1, 1]]), DAY);
    expect(m.get(1)).toMatchObject({ pct: 70, tone: "good", open: 4, late: 1 });
  });

  it("ни целей, ни открытых задач — тихо", () => {
    const m = projectHealthMap([P(1, null, 0)], new Map(), DAY);
    expect(m.get(1)).toMatchObject({ pct: null, tone: "calm" });
  });

  it("просроченных не больше открытых; входящие не в дереве; петля parent не вешает", () => {
    const m = projectHealthMap([P(1, null, 1), P(9, null, 3, { is_inbox: true }), P(3, 4, 1), P(4, 3, 1)], new Map([[1, 5]]), DAY);
    expect(m.get(1)).toMatchObject({ pct: 0, late: 1 });
    expect(m.has(9)).toBe(false);
    expect(m.has(3) && m.has(4)).toBe(true);
  });

  it("lateCounts — по project_id, без проекта не считает", () => {
    expect([...lateCounts([{ project_id: 1 }, { project_id: 1 }, { project_id: null }, { project_id: 2 }])]).toEqual([[1, 2], [2, 1]]);
  });
});
