import { describe, expect, it } from "vitest";
import {
  beginHeaderScrollGesture,
  finishHeaderScrollGesture,
  INITIAL_HEADER_SCROLL_STATE,
  reduceHeaderScroll,
} from "./collapsibleHeader";

describe("reduceHeaderScroll", () => {
  it("сжимает только после накопленных 24px вниз", () => {
    const a = reduceHeaderScroll(INITIAL_HEADER_SCROLL_STATE, 10, 10);
    const b = reduceHeaderScroll(a, 13, 23);
    const c = reduceHeaderScroll(b, 1, 24);

    expect(a.collapsed).toBe(false);
    expect(b.collapsed).toBe(false);
    expect(c.collapsed).toBe(true);
  });

  it("раскрывает только после двух отдельных уверенных свайпов вверх", () => {
    const collapsed = {
      collapsed: true,
      travel: 0,
      direction: null,
      upSwipeCount: 0,
    } as const;
    const firstMove = reduceHeaderScroll(
      beginHeaderScrollGesture(collapsed),
      -40,
      160,
    );
    const afterFirst = finishHeaderScrollGesture(firstMove);
    const secondMove = reduceHeaderScroll(
      beginHeaderScrollGesture(afterFirst),
      -40,
      120,
    );
    const afterSecond = finishHeaderScrollGesture(secondMove);

    expect(afterFirst.collapsed).toBe(true);
    expect(afterFirst.upSwipeCount).toBe(1);
    expect(afterSecond).toEqual(INITIAL_HEADER_SCROLL_STATE);
  });

  it("не считает короткое движение отдельным свайпом вверх", () => {
    const collapsed = {
      collapsed: true,
      travel: 0,
      direction: null,
      upSwipeCount: 0,
    } as const;
    const shortMove = reduceHeaderScroll(
      beginHeaderScrollGesture(collapsed),
      -20,
      180,
    );

    expect(finishHeaderScrollGesture(shortMove).upSwipeCount).toBe(0);
  });

  it("сбрасывает накопление при смене направления", () => {
    const down = reduceHeaderScroll(INITIAL_HEADER_SCROLL_STATE, 20, 20);
    const up = reduceHeaderScroll(down, -4, 16);
    const downAgain = reduceHeaderScroll(up, 5, 21);

    expect(downAgain.collapsed).toBe(false);
    expect(downAgain.travel).toBe(5);
  });

  it("на offset 0 всегда раскрывает и сбрасывает накопление", () => {
    expect(reduceHeaderScroll(
      { collapsed: true, travel: 8, direction: "up", upSwipeCount: 1 },
      -30,
      0,
    )).toEqual(INITIAL_HEADER_SCROLL_STATE);
  });
});
