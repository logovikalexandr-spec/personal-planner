export type HeaderScrollDirection = "down" | "up" | null;

export interface HeaderScrollState {
  collapsed: boolean;
  travel: number;
  direction: HeaderScrollDirection;
  upSwipeCount: number;
}

export const INITIAL_HEADER_SCROLL_STATE: HeaderScrollState = {
  collapsed: false,
  travel: 0,
  direction: null,
  upSwipeCount: 0,
};

const COLLAPSE_DISTANCE = 24;
const MIN_UP_SWIPE_DISTANCE = 32;
const UP_SWIPES_TO_EXPAND = 2;

export function beginHeaderScrollGesture(
  state: HeaderScrollState,
): HeaderScrollState {
  return { ...state, travel: 0, direction: null };
}

export function finishHeaderScrollGesture(
  state: HeaderScrollState,
): HeaderScrollState {
  if (!state.collapsed) return INITIAL_HEADER_SCROLL_STATE;
  if (state.direction !== "up" || state.travel < MIN_UP_SWIPE_DISTANCE) {
    return { ...state, travel: 0, direction: null };
  }

  const upSwipeCount = state.upSwipeCount + 1;
  if (upSwipeCount >= UP_SWIPES_TO_EXPAND) {
    return INITIAL_HEADER_SCROLL_STATE;
  }
  return {
    ...state,
    travel: 0,
    direction: null,
    upSwipeCount,
  };
}

export function reduceHeaderScroll(
  state: HeaderScrollState,
  delta: number,
  offset: number,
): HeaderScrollState {
  if (offset <= 0) return INITIAL_HEADER_SCROLL_STATE;
  if (delta === 0) return state;

  const direction: HeaderScrollDirection = delta > 0 ? "down" : "up";
  const travel = state.direction === direction
    ? state.travel + Math.abs(delta)
    : Math.abs(delta);
  const upSwipeCount = direction === "down" ? 0 : state.upSwipeCount;

  if (!state.collapsed && direction === "down" && travel >= COLLAPSE_DISTANCE) {
    return { collapsed: true, travel: 0, direction, upSwipeCount: 0 };
  }
  return { ...state, travel, direction, upSwipeCount };
}
