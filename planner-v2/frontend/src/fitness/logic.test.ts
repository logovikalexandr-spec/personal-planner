import { describe, expect, it } from "vitest";
import type { MealOut, PlanEx, SetOut } from "./api";
import {
  chartRange, dayCards, dayShort, dm, exState, letterWait, macOnline, plural, restLeft, restMax, rirOf, rpeOf, scale,
  scheme, seenItems, setsIn, target, waitText,
} from "./logic";
import { STAND, mockApi } from "./mockApi";

const ex = (o: Partial<PlanEx> = {}): PlanEx => ({
  te_id: 1, exercise_id: 1, code: "B1", role: "strength", load: "kg", unit: "кг", sets: 3, lo: 8, hi: 10,
  weight: 80, step: 2.5, rest_s: 180, note: null, hold: false, name: "Присед со штангой", why: null, ...o,
});
const done = (o: Partial<SetOut>): SetOut =>
  ({ exercise_id: 1, set_index: 0, weight: 80, reps: 8, rpe: 8, is_warmup: false, done: true, ...o });
const meal = (o: Partial<MealOut>): MealOut => ({
  id: 1, order_index: 0, time: null, name: "", status: "planned", kcal: 0, protein: 0, fat: 0, carb: 0, items: [],
  source: "plan", has_photo: false, taken_at: null, plan_id: null, extra: false, checked: false, seen_at: null,
  seen_by: null, slot: "", dish: "", closed: false, created_at: null, ...o,
});
const MIN = 60_000;

describe("тренировка: схема и цель подхода", () => {
  it("схема: подходы × повторы, диапазон; hold — вес держится, не секунды", () => {
    expect(scheme(ex({ sets: 5, lo: 4, hi: 4 }))).toBe("5 × 4");
    expect(scheme(ex())).toBe("3 × 8–10");
    expect(scheme(ex({ sets: 5, lo: 3, hi: 3, hold: true }))).toBe("5 × 3");
  });
  it("цель словом по виду нагрузки", () => {
    expect(target(ex({ weight: 82.5 }))).toBe("82,5 кг");
    expect(target(ex({ weight: null }))).toBe("подбери вес");
    expect(target(ex({ load: "added", weight: 10 }))).toBe("+10 кг");
    expect(target(ex({ load: "added", weight: 0 }))).toBe("свой вес");
    expect(target(ex({ load: "body", weight: null }))).toBe("свой вес");
    expect(target(ex({ load: "cm", weight: 240, unit: "см" }))).toBe("240 см");
    expect(target(ex({ load: "none" }))).toBe("");
  });
  it("запас ↔ RPE и верх отдыха программы", () => {
    expect(rpeOf(2)).toBe(8);
    expect([rirOf(8), rirOf(10), rirOf(6), rirOf(null)]).toEqual([2, 0, 3, null]);
    expect(restMax(ex())).toBe(240);
    expect(restMax(ex({ role: "core", rest_s: 150 }))).toBe(150);
  });
});

describe("тренировка: подходы с сервера и обратно", () => {
  it("записанные по номеру, остальные из плана; вес дальше — от последнего", () => {
    const saved = [done({ set_index: 1, weight: 82.5, rpe: 9 }), done({ set_index: 0 }), done({ is_warmup: true, set_index: 5 }), done({ exercise_id: 2 })];
    const s = exState(ex(), saved);
    expect(s.sets).toEqual([
      { w: 80, r: 8, rir: 2, done: true },
      { w: 82.5, r: 8, rir: 1, done: true },
      { w: 80, r: 8, rir: null, done: false },
    ]);
    expect(s.w).toBe(82.5);
  });
  it("подходов больше плана — все видны; скорость взрыва сохраняется", () => {
    const s = exState(ex({ sets: 1, role: "power" }), [done({ rpe: null, speed: "fast" }), done({ set_index: 1, rpe: null, speed: "slow" })]);
    expect(s.sets.map((x) => x.speed)).toEqual(["fast", "slow"]);
  });
  it("на сервер — только отмеченные; без веса — 0", () => {
    const plan = { exercises: [ex(), ex({ exercise_id: 2, load: "body", weight: null })] };
    const out = setsIn(plan, [
      { sets: [{ w: 80, r: 8, rir: 2, done: true }, { w: 80, r: 8, rir: null, done: false }], w: 80, r: 8 },
      { sets: [{ w: 5, r: 12, rir: null, done: true }], w: 0, r: 12 },
    ]);
    expect(out).toEqual([
      { exercise_id: 1, set_index: 0, weight: 80, reps: 8, rpe: 8, is_warmup: false, done: true, speed: null },
      { exercise_id: 2, set_index: 0, weight: 0, reps: 12, rpe: null, is_warmup: false, done: true, speed: null },
    ]);
  });
  it("отдых — от нажатия по часам сервера", () => {
    const since = 1_000_000;
    expect(restLeft(since, 180, 0, since + 46_000)).toBe(134);
    expect(restLeft(since, 180, 5_000, since + 46_000)).toBe(129); // устройство отстаёт на 5 с
    expect(restLeft(since, 90, 0, since + 100_000)).toBeLessThan(0);
  });
});

describe("даты и слова", () => {
  it("дд.мм, дальше полугода — мм.гггг", () => {
    expect(dm("2026-12-31")).toBe("31.12");
    expect(dm("2026-12-31", STAND)).toBe("31.12");
    expect(dm("2027-10-01", STAND)).toBe("10.2027");
    expect(dayShort(STAND)).toBe("пн 16.11");
  });
  it("числа по-русски", () => {
    expect([1, 3, 11, 21, 25].map((n) => plural(n, "запись", "записи", "записей"))).toEqual(["запись", "записи", "записей", "запись", "записей"]);
  });
});

describe("AURA на Mac: что сказать, пока ждём", () => {
  const now = Date.parse("2026-11-16T13:10:00Z");
  const iso = (ms: number) => new Date(now - ms).toISOString();
  it("Mac молчит дольше 10 минут — выключен", () => {
    expect(macOnline(iso(2 * MIN), now)).toBe(true);
    expect(macOnline(iso(11 * MIN), now)).toBe(false);
    expect(waitText({ created_at: iso(MIN), taken_at: null }, null, now)).toMatch(/^Mac сейчас выключен/);
    expect(letterWait(iso(11 * MIN), now)).toMatch(/Веса на следующий раз уже поставлены/);
  });
  it("Mac включён: разбирает, не разобрала с первого раза, не разобрала", () => {
    const on = iso(MIN);
    expect(waitText({ created_at: iso(3 * MIN), taken_at: null }, on, now)).toMatch(/^AURA разбирает фото/);
    expect(waitText({ created_at: iso(30 * MIN), taken_at: null }, on, now)).toMatch(/с первого раза/);
    expect(waitText({ created_at: iso(120 * MIN), taken_at: null }, on, now)).toMatch(/^AURA не разобрала это фото/);
    expect(letterWait(on, now)).toMatch(/^AURA пишет разбор/);
  });
});

describe("питание: граммы и день", () => {
  it("ползунок пересчитывает от того, что увидела AURA", () => {
    const [it0] = seenItems([{ n: "Паста", g: 300, kcal: 470, p: 17, f: 3, c: 88, b: [300, 470, 17, 3, 88] }]);
    expect(it0).toMatchObject({ name: "Паста", g: 300, base: 300, max: 600 });
    expect(scale(it0, 150)).toEqual({ kcal: 235, p: 9, f: 2, c: 44 });
    const [it1] = seenItems([{ n: "Тунец", g: 180, kcal: 240, p: 51, f: 3, c: 0, b: [120, 160, 34, 2, 0] }]);
    expect(it1.max).toBe(300); // запас от большего: 1,5 × 180 = 270 → 300
    expect(scale(it1, 180).kcal).toBe(240);
  });
  it("лента: съеденное с местом плана, сверх плана, ждущее; в плане — только незакрытое", () => {
    const items = [{ n: "Овсянка", g: 100, kcal: 371, p: 15, f: 7, c: 60, b: [100, 371, 15, 7, 60] }];
    const day = {
      meals: [
        meal({ id: 1, time: "08:30", slot: "Завтрак", dish: "Овсянка на ночь", kcal: 830, protein: 44, closed: true }),
        meal({ id: 2, time: "12:30", slot: "Обед", dish: "Дал", kcal: 745, protein: 31 }),
        meal({ id: 3, time: "19:30", slot: "Ужин", dish: "Чили", status: "done", kcal: 845, protein: 45 }),
        meal({ id: 10, time: "08:40", name: "Овсянка", source: "photo", has_photo: true, status: "done", checked: true, plan_id: 1, kcal: 371, protein: 15, items }),
        meal({ id: 11, time: "15:10", name: "Фото", source: "photo", has_photo: true, status: "waiting", extra: true }),
        meal({ id: 12, time: "11:00", name: "Батончик", source: "manual", status: "done", checked: true, extra: true, kcal: 200 }),
      ],
    };
    const { eaten, plan } = dayCards(day);
    expect(eaten.map((c) => [c.id, c.slot, c.state, c.extra])).toEqual([
      [10, "Завтрак", "ok", false],
      [12, "Сверх плана", "ok", true],
      [11, "Сверх плана", "wait", true],
      [3, "Ужин", "ok", false],
    ]);
    expect(eaten[0]).toMatchObject({ editable: true, plan: { id: 1, slot: "Завтрак", name: "Овсянка на ночь", kcal: 830, p: 44 } });
    expect(eaten[1].editable).toBe(false);
    expect(plan.map((p) => p.id)).toEqual([2]);
  });
  it("AURA разобрала, граммы не проверены — «проверь граммы»", () => {
    const { eaten } = dayCards({ meals: [meal({ id: 5, source: "photo", has_photo: true, status: "done", checked: false, items: [] })] });
    expect(eaten[0].state).toBe("seen");
    expect(eaten[0].editable).toBe(false); // без продуктов ползунков нет
  });
});

describe("цель: шкала графика веса", () => {
  it("полкило запаса, сетка — чётные килограммы, на широкой — через 4", () => {
    expect(chartRange([78.8, 84])).toEqual({ lo: 78.5, hi: 84.5, grid: [80, 82, 84] });
    expect(chartRange([70, 88]).grid).toEqual([72, 76, 80, 84, 88]);
  });
});

describe("стенд: мок-API в форме ответов сервера", () => {
  it("день стенда: завтрак записан, обед ждёт проверки, дальше три приёма плана", async () => {
    const day = await mockApi().day(STAND);
    const { eaten, plan } = dayCards(day);
    expect(eaten.map((c) => c.state)).toEqual(["ok", "seen"]);
    expect(plan.map((p) => p.slot)).toEqual(["Коктейль", "Ужин", "Перед сном"]);
    expect(day.totals.kcal).toBe(820 + 795);
  });
  it("Mac выключен: обед ждёт и в день не входит", async () => {
    const day = await mockApi({ state: "macoff" }).day(STAND);
    expect(dayCards(day).eaten[1].state).toBe("wait");
    expect(day.totals.kcal).toBe(820);
    expect(macOnline(day.aura_at)).toBe(false);
  });
  it("граммы: записать — приём записан, ккал пересчитаны", async () => {
    const api = mockApi();
    const lunch = dayCards(await api.day(STAND)).eaten[1];
    const m = await api.grams(lunch.id, lunch.items.map((i) => ({ n: i.name, g: i.name === "Паста варёная" ? 150 : i.g })), true);
    expect(m.checked).toBe(true);
    expect(m.kcal).toBe(795 - 235);
  });
});
