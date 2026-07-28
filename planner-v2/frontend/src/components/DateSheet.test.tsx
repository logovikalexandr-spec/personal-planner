import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DateSheet, type DateValue } from "./DateSheet";

vi.mock("../api", () => ({
  getDensity: vi.fn(() => new Promise(() => {})),
}));

afterEach(cleanup);

const base: DateValue = {
  due_date: "2026-07-28",
  due_time: null,
  end_date: null,
  end_time: null,
  reminders: [],
  recurrence: null,
};

function applyDate(initial: DateValue) {
  const onApply = vi.fn();
  render(<DateSheet initial={initial} onApply={onApply} onClose={() => {}} />);
  return onApply;
}

describe("DateSheet reminder payload", () => {
  it("emits an absolute 09:00 reminder when the task has no time", () => {
    const onApply = applyDate(base);

    fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "Готово" }));

    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({
      due_time: null,
      reminders: [{ kind: "absolute", at_time: "09:00:00" }],
    }));
  });

  it("preserves an absolute reminder when an all-day task is reopened", () => {
    const onApply = applyDate({
      ...base,
      reminders: [{ kind: "absolute", at_time: "09:00:00" }],
    });

    expect(screen.getByTestId("allday-toggle").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Готово" }));

    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({
      due_time: null,
      reminders: [{ kind: "absolute", at_time: "09:00:00" }],
    }));
  });
});
