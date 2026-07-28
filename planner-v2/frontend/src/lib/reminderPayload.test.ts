import { describe, expect, it } from "vitest";
import { toReminderInputs } from "./reminderPayload";

describe("toReminderInputs", () => {
  it("emits a relative rule for a timed task", () => {
    expect(toReminderInputs({ allDay: false, offsetMinutes: 30 })).toEqual([
      { kind: "relative", offset_minutes: 30 },
    ]);
  });

  it("emits a 09:00 absolute rule for an all-day task", () => {
    expect(toReminderInputs({ allDay: true, atTime: "09:00" })).toEqual([
      { kind: "absolute", at_time: "09:00:00" },
    ]);
  });
});
