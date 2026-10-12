import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DONE_DELAY_MS, TASK_STATUS_EVENT, cancelDone, commit, configureDone, doneLater, resetDoneForTests, undoDone,
  useUndoBatch,
} from "./doneUndo";
import { taskStatusOutbox } from "./taskStatusOutbox";
import { act, renderHook } from "@testing-library/react";

// 12.10, Александр: «Как засчитывается выполнение: случайный клик — всё улетело? Пауза отправки выполненной задачи —
// 1 минута». Галочка — сразу на экране, на сервер — через минуту; «Отменить» и снятая галочка — ничего не шлют.
describe("выполнено — минута на «Отменить»", () => {
  let sent: Array<[number, string]>;
  let fail: boolean;

  beforeEach(() => {
    vi.useFakeTimers();
    for (const p of taskStatusOutbox.pending()) taskStatusOutbox.acknowledge(p.taskId, p.status);
    resetDoneForTests();
    sent = [];
    fail = false;
    configureDone(async (id, status) => {
      if (fail) throw new Error("offline");
      sent.push([id, status]);
    });
  });
  afterEach(() => {
    resetDoneForTests();
    vi.useRealTimers();
  });

  it("галочка видна сразу, на сервер — через минуту", async () => {
    await doneLater(7, { title: "Купить хлеб", prev: "todo" });
    expect(taskStatusOutbox.overlay([{ id: 7, status: "todo" }])).toEqual([{ id: 7, status: "done" }]);
    await vi.advanceTimersByTimeAsync(DONE_DELAY_MS - 1000);
    expect(sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toEqual([[7, "done"]]);
    expect(taskStatusOutbox.pending()).toEqual([]);
  });

  it("«Отменить» — ничего не уходит, экраны получают статус до галочки", async () => {
    const got: Array<Map<number, string>> = [];
    const h = (e: Event) => got.push((e as CustomEvent<Map<number, string>>).detail);
    window.addEventListener(TASK_STATUS_EVENT, h);
    await doneLater(7, { title: "Купить хлеб", prev: "in_progress" });
    await vi.advanceTimersByTimeAsync(30_000);
    undoDone();
    await vi.advanceTimersByTimeAsync(DONE_DELAY_MS);
    window.removeEventListener(TASK_STATUS_EVENT, h);
    expect(sent).toEqual([]);
    expect(got).toEqual([new Map([[7, "in_progress"]])]);
    expect(taskStatusOutbox.overlay([{ id: 7, status: "in_progress" }])).toEqual([{ id: 7, status: "in_progress" }]);
  });

  it("пачка — одно «Отменить» на всех; новое действие — новая пачка", async () => {
    const { result, unmount } = renderHook(() => useUndoBatch());
    act(() => { void doneLater(1, { title: "А" }); void doneLater(2, { title: "Б" }); });
    expect(result.current?.items.map((i) => i.id)).toEqual([1, 2]);
    await vi.advanceTimersByTimeAsync(5_000);
    act(() => { void doneLater(3, { title: "В" }); });
    expect(result.current?.items.map((i) => i.id)).toEqual([3]);
    act(() => undoDone());  // отменяет последнее действие; 1 и 2 уходят в свой срок
    unmount();
    await vi.advanceTimersByTimeAsync(DONE_DELAY_MS);
    expect(sent.map(([id]) => id).sort()).toEqual([1, 2]);
  });

  it("снял галочку до отправки — ничего не уходит, статус до неё", async () => {
    await doneLater(7, { prev: "todo" });
    expect(cancelDone(7)).toBe("todo");
    expect(cancelDone(7)).toBeNull();  // уже нечего отменять — слать как обычно
    await vi.advanceTimersByTimeAsync(DONE_DELAY_MS * 2);
    expect(sent).toEqual([]);
  });

  it("свернул приложение — уходит сразу", async () => {
    await doneLater(7);
    await commit(true);
    expect(sent).toEqual([[7, "done"]]);
  });

  it("нет сети — не теряется и не стучит без конца; сеть вернулась — уходит", async () => {
    fail = true;
    await doneLater(7);
    await vi.advanceTimersByTimeAsync(DONE_DELAY_MS + 1000);
    expect(taskStatusOutbox.pending().map((p) => p.taskId)).toEqual([7]);
    expect(vi.getTimerCount()).toBe(1);  // один повтор через RETRY_MS, не цикл
    fail = false;
    await vi.advanceTimersByTimeAsync(15_000);
    expect(sent).toEqual([[7, "done"]]);
  });
});
