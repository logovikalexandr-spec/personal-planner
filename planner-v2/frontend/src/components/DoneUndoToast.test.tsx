import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { DoneUndoToast } from "./DoneUndoToast";
import { DONE_DELAY_MS, configureDone, doneLater, resetDoneForTests } from "../lib/doneUndo";
import { taskStatusOutbox } from "../lib/taskStatusOutbox";

// Тост «Выполнено · Отменить», вид «Полоса» (выбор владельца 12.10): что выполнено, «Отменить», полоса; минута
// прошла — уходит сам; «Отменить» — уходит, на сервер ничего.
describe("DoneUndoToast", () => {
  const sent: number[] = [];
  beforeEach(() => {
    vi.useFakeTimers();
    for (const p of taskStatusOutbox.pending()) taskStatusOutbox.acknowledge(p.taskId, p.status);
    resetDoneForTests();
    sent.length = 0;
    configureDone(async (id) => { sent.push(id); });
  });
  afterEach(() => { resetDoneForTests(); vi.useRealTimers(); });

  it("показывает выполненное с полосой; «Отменить» — тост уходит, на сервер ничего", async () => {
    render(<DoneUndoToast />);
    act(() => { void doneLater(7, { title: "Штраф из Германии оплатить" }); });
    expect(screen.getByTestId("undo-toast").textContent).toContain("Штраф из Германии оплатить");
    expect(document.querySelector(".undo-toast__bar")).not.toBeNull();
    fireEvent.click(screen.getByText("Отменить"));
    expect(screen.queryByTestId("undo-toast")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(DONE_DELAY_MS * 2); });
    expect(sent).toEqual([]);
  });

  it("пачка — «Выполнено: 3 задачи»; минута прошла — уходит сам, задачи на сервере", async () => {
    render(<DoneUndoToast />);
    act(() => { for (const id of [1, 2, 3]) void doneLater(id, { title: `t${id}` }); });
    expect(screen.getByText("Выполнено: 3 задачи")).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(DONE_DELAY_MS + 10); });
    expect(screen.queryByTestId("undo-toast")).toBeNull();
    expect(sent.sort()).toEqual([1, 2, 3]);
  });
});
