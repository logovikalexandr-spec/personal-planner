import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RemindersSheet } from "./RemindersSheet";

afterEach(cleanup);

describe("RemindersSheet all-day", () => {
  it("allows deleting the only all-day reminder", () => {
    const onApply = vi.fn();
    render(<RemindersSheet
      allDay
      initial={[{ kind: "absolute", at_time: "09:00:00" }]}
      onApply={onApply}
      onClose={() => {}}
    />);

    fireEvent.click(screen.getByRole("button", { name: "Напоминание" }));
    fireEvent.click(screen.getByRole("button", { name: "Готово" }));
    expect(onApply).toHaveBeenCalledWith([]);
  });
});
