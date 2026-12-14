export interface WinControlsBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface WinControlsPoint {
  x: number
  y: number
}

export interface WinControlsState {
  shown: boolean
  triggerSince: number | null
  hideAt: number
}

/** Compact Windows caption controls overlay: 3 × 36px buttons, 28px tall. */
export const WIN_CONTROLS_W = 108
export const WIN_CONTROLS_H = 28

/**
 * Tight top-right activation strip while the controls are hidden.
 * Staying within the top 10px (4px window inset + 6px) keeps normal webpage
 * top-right buttons unobstructed while still catching intentional corner hovers
 * on both maximized and restored windows (clearing the 5px resize edge).
 */
export const WIN_CONTROLS_TRIGGER_W = WIN_CONTROLS_W
export const WIN_CONTROLS_TRIGGER_H = 10

/** Brief dwell so fast cursor fly-throughs across the corner don't pop controls open. */
export const WIN_CONTROLS_SHOW_DELAY_MS = 60

/** Short grace period after leaving the controls before detaching them. */
export const WIN_CONTROLS_HIDE_DELAY_MS = 160

/** Cursor polling cadence on Windows. */
export const WIN_CONTROLS_POLL_MS = 40

export function initialWinControlsState(): WinControlsState {
  return { shown: false, triggerSince: null, hideAt: 0 }
}

/** Content-relative bounds for the floating Windows caption controls overlay. */
export function winControlsBounds(bounds: { width: number; height: number }): WinControlsBounds {
  return {
    x: Math.max(0, bounds.width - WIN_CONTROLS_W),
    y: 0,
    width: Math.min(WIN_CONTROLS_W, Math.max(0, bounds.width)),
    height: Math.min(WIN_CONTROLS_H, Math.max(0, bounds.height))
  }
}

function inTopRight(bounds: WinControlsBounds, point: WinControlsPoint, w: number, h: number): boolean {
  const right = bounds.x + bounds.width
  const left = Math.max(bounds.x, right - w)
  const bottom = Math.min(bounds.y + bounds.height, bounds.y + h)
  return point.x >= left && point.x <= right && point.y >= bounds.y && point.y <= bottom
}

/**
 * Advances the auto-hide Windows caption controls state machine by one tick.
 * When hidden, only the narrow top-right edge strip activates the controls
 * after a brief dwell; once shown, the exact controls bounds keep them open
 * with a short hide grace period when the cursor moves away.
 */
export function stepWinControls(
  state: WinControlsState,
  input: {
    bounds: WinControlsBounds
    point: WinControlsPoint
    eligible: boolean
    now: number
  }
): WinControlsState {
  const { bounds, point, eligible, now } = input
  if (!eligible || bounds.width <= 0 || bounds.height <= 0) {
    return initialWinControlsState()
  }

  if (!state.shown) {
    if (!inTopRight(bounds, point, WIN_CONTROLS_TRIGGER_W, WIN_CONTROLS_TRIGGER_H)) {
      return initialWinControlsState()
    }
    const triggerSince = state.triggerSince ?? now
    if (now - triggerSince >= WIN_CONTROLS_SHOW_DELAY_MS) {
      return { shown: true, triggerSince: null, hideAt: now + WIN_CONTROLS_HIDE_DELAY_MS }
    }
    return { shown: false, triggerSince, hideAt: 0 }
  }

  if (inTopRight(bounds, point, WIN_CONTROLS_W, WIN_CONTROLS_H)) {
    return { shown: true, triggerSince: null, hideAt: now + WIN_CONTROLS_HIDE_DELAY_MS }
  }
  if (now < state.hideAt) {
    return state
  }
  return initialWinControlsState()
}
