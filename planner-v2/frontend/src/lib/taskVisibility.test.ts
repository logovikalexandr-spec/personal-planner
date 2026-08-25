import { describe, expect, it } from "vitest";
import { visibleInAll } from "./taskVisibility";

const recurrence = {
  freq: "yearly",
  interval: 1,
  base: "due",
  end: { type: "never", value: null },
} as const;

describe("visibleInAll", () => {
  it("hides a future recurring occurrence", () => {
    expect(visibleInAll({
      due_date: "2032-06-22",
      recurrence_json: recurrence,
    }, "2026-07-29")).toBe(false);
  });

  it("keeps non-recurring and currently due tasks visible", () => {
    expect(visibleInAll({
      due_date: "2032-06-22",
      recurrence_json: null,
    }, "2026-07-29")).toBe(true);
    expect(visibleInAll({
      due_date: "2026-07-29",
      recurrence_json: recurrence,
    }, "2026-07-29")).toBe(true);
  });
});
