import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DateDurationSheet, type DateDurationValue } from "./DateDurationSheet";

afterEach(cleanup);

const timed: DateDurationValue = {
  due_date: "2026-07-28",
  due_time: "18:00:00",
  end_time: null,
  all_day: false,
  recurrence_json: null,
  reminders: [{ kind: "relative", offset_minutes: 30 }],
};

describe("DateDurationSheet all-day reminders", () => {
  it("converts a timed relative reminder before clearing due_time", () => {
    const onApply = vi.fn();
    render(<DateDurationSheet initial={timed} onApply={onApply} onClose={() => {}} />);

    fireEvent.click(screen.getByRole("switch", { name: "Весь день" }));
    fireEvent.click(screen.getByRole("button", { name: "Готово" }));

    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({
      all_day: true,
      due_time: null,
      reminders: [{ kind: "absolute", at_time: "09:00:00" }],
    }));
  });

  it("keeps the canonical all-day reminder after reopening", () => {
    const onApply = vi.fn();
    render(<DateDurationSheet initial={{
      ...timed,
      due_time: null,
      all_day: true,
      reminders: [{ kind: "absolute", at_time: "09:00:00" }],
    }} onApply={onApply} onClose={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Готово" }));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({
      reminders: [{ kind: "absolute", at_time: "09:00:00" }],
    }));
  });
});
