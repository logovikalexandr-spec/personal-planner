import { describe, it, expect } from "vitest";
import { pointerToMinutes, defaultRange, normalizeRange, hhmmss, createPayload, layoutColumns, layoutOverlap } from "./timelineLayout";

const snap = (m: number) => Math.round(m / 15) * 15;

describe("pointerToMinutes", () => {
  it("верх грида = offsetMin", () => {
    expect(pointerToMinutes(100, 100, 0, 300, 56 / 60)).toBeCloseTo(300);
  });
  it("учитывает scrollTop", () => {
    // 56px = 60мин; прокрутили на 56px → +60мин
    expect(pointerToMinutes(100, 100, 56, 300, 56 / 60)).toBeCloseTo(360);
  });
});

describe("defaultRange (тап)", () => {
  it("снап старта + 60мин", () => {
    expect(defaultRange(547, snap)).toEqual({ startMin: 540, endMin: 600 });
  });
});

describe("normalizeRange (протяжка)", () => {
  it("снап обоих концов", () => {
    expect(normalizeRange(544, 657, snap)).toEqual({ startMin: 540, endMin: 660 });
  });
  it("протяжка вверх → swap", () => {
    expect(normalizeRange(660, 540, snap)).toEqual({ startMin: 540, endMin: 660 });
  });
  it("длина < 15мин → 1ч (тап)", () => {
    expect(normalizeRange(540, 547, snap)).toEqual({ startMin: 540, endMin: 600 });
  });
});

describe("hhmmss / createPayload", () => {
  it("минуты → HH:MM:00", () => { expect(hhmmss(545)).toBe("09:05:00"); });
  it("payload без проекта/приоритета, дата=сегодня", () => {
    expect(createPayload(540, 600, "2026-06-09")).toEqual({
      due_date: "2026-06-09", due_time: "09:00:00", end_time: "10:00:00",
      project_id: null, priority: "none",
    });
  });
});

describe("layoutColumns", () => {
  const L = (id: number, s: number, e: number) => ({ id, startMin: s, endMin: e });
  it("нет блоков → пусто", () => { expect(layoutColumns([]).size).toBe(0); });
  it("один блок → 1 колонка", () => {
    const r = layoutColumns([L(1, 540, 600)]);
    expect(r.get(1)).toEqual({ colIndex: 0, colCount: 1 });
  });
  it("два пересекающихся → 2 колонки", () => {
    const r = layoutColumns([L(1, 540, 660), L(2, 600, 690)]);
    expect(r.get(1)).toEqual({ colIndex: 0, colCount: 2 });
    expect(r.get(2)).toEqual({ colIndex: 1, colCount: 2 });
  });
  it("A∩B, B∩C, A∌C → A и C делят колонку (colCount=2)", () => {
    const r = layoutColumns([L(1, 540, 630), L(2, 600, 720), L(3, 660, 750)]);
    expect(r.get(1)!.colCount).toBe(2);
    expect(r.get(1)!.colIndex).toBe(0);
    expect(r.get(2)!.colIndex).toBe(1);
    expect(r.get(3)!.colIndex).toBe(0);
  });
  it("непересекающиеся (большой зазор) → каждый 1 колонка", () => {
    const r = layoutColumns([L(1, 540, 600), L(2, 660, 720)]);
    expect(r.get(1)).toEqual({ colIndex: 0, colCount: 1 });
    expect(r.get(2)).toEqual({ colIndex: 0, colCount: 1 });
  });

  // визуальная раскладка: короткие встык-задачи занимают min-height-полосу → разводятся по колонкам
  it("короткие встык (5/10/15мин) → колонки, не наложение", () => {
    // Подъём 06:30–06:35, Душ 06:35–06:45, Медитация 06:45–07:00 (как ставит planner)
    const r = layoutColumns([L(1, 390, 395), L(2, 395, 405), L(3, 405, 420)]);
    expect(r.get(1)!.colCount).toBeGreaterThan(1);   // не одна колонка во всю ширину
    expect(r.get(1)!.colIndex).not.toBe(r.get(2)!.colIndex); // соседи в разных колонках
  });
  it("читаемые встык (30+30мин) НЕ дробятся на колонки", () => {
    const r = layoutColumns([L(1, 540, 570), L(2, 570, 600)]);
    expect(r.get(1)).toEqual({ colIndex: 0, colCount: 1 });
    expect(r.get(2)).toEqual({ colIndex: 0, colCount: 1 });
  });
});

describe("layoutOverlap (наложение вместо колонок)", () => {
  const L = (id: number, startMin: number, endMin: number) => ({ id, startMin, endMin });
  // случай владельца 14.10: «Работа» 10:00–19:00, внутри неё 11:00–12:00
  const day = [L(1, 600, 1140), L(2, 660, 720)];
  it("длинная — во всю ширину и снизу, поздняя — сверху", () => {
    const r = layoutOverlap(day, "stack", 28);
    expect(r.get(1)).toMatchObject({ f0: 0, p0: 0, f1: 1, p1: 0, level: 0 });
    expect(r.get(2)).toMatchObject({ f0: 0, p0: 28, f1: 1, p1: 0, level: 1 });
  });
  it("rail: поздняя — правее полосы, нижняя — host", () => {
    const r = layoutOverlap(day, "rail", 16);
    expect(r.get(1)).toMatchObject({ f0: 0, f1: 1, host: true });
    expect(r.get(2)).toMatchObject({ p0: 16, p1: 0, level: 1, host: false });
  });
  it("frame: нижняя — рамка, поздняя — внутри с отступом с обеих сторон", () => {
    const r = layoutOverlap(day, "frame", 12);
    expect(r.get(1)!.host).toBe(true);
    expect(r.get(2)).toMatchObject({ p0: 12, p1: -12, level: 1, host: false });
  });
  it("почти одновременный старт (< 30 мин) — рядом, пополам", () => {
    const r = layoutOverlap([L(1, 840, 900), L(2, 840, 885)], "stack", 28, 4);
    expect(r.get(1)).toMatchObject({ f0: 0, f1: 0.5, p1: -2, level: 0 });
    expect(r.get(2)).toMatchObject({ f0: 0.5, f1: 1, p0: 2, level: 0 });
  });
  it("рядом внутри длинной: пара делит место над длинной", () => {
    const r = layoutOverlap([L(1, 600, 1140), L(2, 840, 900), L(3, 840, 885)], "stack", 28, 4);
    expect(r.get(2)).toMatchObject({ f0: 0, p0: 28, level: 1 });
    expect(r.get(3)).toMatchObject({ f1: 1, p1: 0, level: 1 });
    expect(r.get(3)!.f0).toBe(0.5);
  });
  it("короткие встык (как Подъём/Душ/Медитация) — рядом, не друг на друге", () => {
    const r = layoutOverlap([L(1, 390, 395), L(2, 395, 405), L(3, 405, 420)], "stack", 28);
    expect(r.get(1)!.level).toBe(0);
    expect(r.get(2)!.level).toBe(0);
    expect(r.get(1)!.f1).toBeLessThan(1);
  });
  it("непересекающиеся — каждая во всю ширину", () => {
    const r = layoutOverlap([L(1, 540, 600), L(2, 660, 720)], "stack", 28);
    expect(r.get(1)).toMatchObject({ f0: 0, f1: 1, level: 0 });
    expect(r.get(2)).toMatchObject({ f0: 0, f1: 1, level: 0 });
  });
  it("три уровня: каждая следующая — над предыдущей", () => {
    const r = layoutOverlap([L(1, 600, 1140), L(2, 660, 840), L(3, 720, 780)], "stack", 28);
    expect(r.get(3)).toMatchObject({ p0: 56, level: 2 });
  });
});
