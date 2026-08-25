import { describe, expect, it, vi } from "vitest";
import { PwaUpdateGate } from "./pwaUpdate";

describe("PwaUpdateGate", () => {
  it("сразу сообщает о уже готовом обновлении", async () => {
    const gate = new PwaUpdateGate();
    gate.markReady();

    await expect(gate.wait(100)).resolves.toBe(true);
  });

  it("дожидается обновления, найденного после ручной проверки", async () => {
    vi.useFakeTimers();
    const gate = new PwaUpdateGate();
    const waiting = gate.wait(2_500);

    gate.markReady();
    await expect(waiting).resolves.toBe(true);
    vi.useRealTimers();
  });

  it("возвращает false, если нового service worker нет", async () => {
    vi.useFakeTimers();
    const gate = new PwaUpdateGate();
    const waiting = gate.wait(2_500);

    await vi.advanceTimersByTimeAsync(2_500);
    await expect(waiting).resolves.toBe(false);
    vi.useRealTimers();
  });
});
