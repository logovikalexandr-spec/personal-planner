import { describe, expect, it } from "vitest";
import { formatTaskDay } from "./taskDate";

describe("formatTaskDay", () => {
  it("не добавляет год для даты текущего года", () => {
    expect(formatTaskDay("2026-06-22", 2026)).toBe("22 июн");
  });

  it("показывает год для будущего экземпляра повторяющейся задачи", () => {
    expect(formatTaskDay("2033-06-22", 2026)).toBe("22 июн 2033");
  });

  it("возвращает null для некорректной даты", () => {
    expect(formatTaskDay("не-дата", 2026)).toBeNull();
  });
});
