import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DayTimeline } from "./DayTimeline";

describe("DayTimeline user scroll boundary", () => {
  it("сообщает движение пальцем, но не программный прыжок", () => {
    const onUserScroll = vi.fn();
    const timelineProps = {
      tasks: [],
      byId: new Map(),
      isToday: false,
      autoScroll: false,
      onToggle: () => {},
      onCreateDraft: () => {},
      onUserScroll,
    };
    const { rerender } = render(
      <DayTimeline {...timelineProps} />,
    );
    const grid = screen.getByTestId("cal-grid");
    const viewport = grid.parentElement!;
    Object.defineProperty(grid, "scrollHeight", { configurable: true, value: 2000 });
    Object.defineProperty(viewport, "clientHeight", { configurable: true, value: 400 });

    fireEvent.touchStart(grid, { touches: [{ clientY: 220 }] });
    fireEvent.touchMove(grid, { touches: [{ clientY: 190 }] });

    expect(onUserScroll).toHaveBeenCalled();
    const [offset, delta] = onUserScroll.mock.calls.at(-1)!;
    expect(offset).toBeGreaterThan(0);
    expect(delta).toBeGreaterThan(0);

    const calls = onUserScroll.mock.calls.length;
    rerender(<DayTimeline {...timelineProps} scrollToNowKey={1} />);
    expect(onUserScroll).toHaveBeenCalledTimes(calls);
  });
});
