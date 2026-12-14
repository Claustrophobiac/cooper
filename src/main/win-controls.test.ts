import { describe, expect, it } from 'vitest'
import {
  initialWinControlsState,
  stepWinControls,
  WIN_CONTROLS_H,
  WIN_CONTROLS_HIDE_DELAY_MS,
  WIN_CONTROLS_SHOW_DELAY_MS,
  WIN_CONTROLS_TRIGGER_H,
  WIN_CONTROLS_TRIGGER_W,
  WIN_CONTROLS_W,
  winControlsBounds
} from './win-controls'

const bounds = { x: 100, y: 50, width: 1200, height: 800 }

describe('win-controls', () => {
  it('ignores hovers over typical top-right webpage header controls', () => {
    let state = initialWinControlsState()
    // Cursor sitting right where a webpage profile avatar or modal X sits (y = 18..36 from window top).
    for (let t = 0; t <= 500; t += 40) {
      state = stepWinControls(state, {
        bounds,
        point: { x: bounds.x + bounds.width - 20, y: bounds.y + WIN_CONTROLS_TRIGGER_H + 8 },
        eligible: true,
        now: t
      })
      expect(state.shown).toBe(false)
    }
  })

  it('ignores fast cursor fly-throughs across the top-right corner', () => {
    let state = initialWinControlsState()
    // Enters the trigger strip for one tick, then moves out before dwell completes.
    state = stepWinControls(state, {
      bounds,
      point: { x: bounds.x + bounds.width - 1, y: bounds.y },
      eligible: true,
      now: 100
    })
    expect(state.shown).toBe(false)

    state = stepWinControls(state, {
      bounds,
      point: { x: bounds.x + bounds.width - 1, y: bounds.y - 5 },
      eligible: true,
      now: 140
    })
    expect(state.shown).toBe(false)
    expect(state.triggerSince).toBeNull()
  })

  it('reveals after brief dwell in the top-right edge strip and stays open over the controls', () => {
    let state = initialWinControlsState()
    const corner = { x: bounds.x + bounds.width - 1, y: bounds.y }

    state = stepWinControls(state, { bounds, point: corner, eligible: true, now: 100 })
    expect(state.shown).toBe(false)

    state = stepWinControls(state, {
      bounds,
      point: corner,
      eligible: true,
      now: 100 + WIN_CONTROLS_SHOW_DELAY_MS
    })
    expect(state.shown).toBe(true)

    // Moving down onto the full button height keeps controls open.
    state = stepWinControls(state, {
      bounds,
      point: { x: bounds.x + bounds.width - WIN_CONTROLS_W + 10, y: bounds.y + WIN_CONTROLS_H - 2 },
      eligible: true,
      now: 300
    })
    expect(state.shown).toBe(true)
  })

  it('hides promptly after leaving the controls bounds', () => {
    let state = stepWinControls(initialWinControlsState(), {
      bounds,
      point: { x: bounds.x + bounds.width - 10, y: bounds.y + 4 },
      eligible: true,
      now: 0
    })
    state = stepWinControls(state, {
      bounds,
      point: { x: bounds.x + bounds.width - 10, y: bounds.y + 4 },
      eligible: true,
      now: WIN_CONTROLS_SHOW_DELAY_MS
    })
    expect(state.shown).toBe(true)

    // Just outside the controls (no extra +8px padding): grace timer starts.
    const outside = { x: bounds.x + bounds.width - 10, y: bounds.y + WIN_CONTROLS_H + 2 }
    state = stepWinControls(state, { bounds, point: outside, eligible: true, now: WIN_CONTROLS_SHOW_DELAY_MS + 40 })
    expect(state.shown).toBe(true)

    // Once grace period expires, controls hide.
    state = stepWinControls(state, {
      bounds,
      point: outside,
      eligible: true,
      now: WIN_CONTROLS_SHOW_DELAY_MS + WIN_CONTROLS_HIDE_DELAY_MS
    })
    expect(state.shown).toBe(false)
  })

  it('does not trigger left of the compact trigger width', () => {
    let state = initialWinControlsState()
    const leftOfTrigger = { x: bounds.x + bounds.width - WIN_CONTROLS_TRIGGER_W - 1, y: bounds.y + 2 }
    state = stepWinControls(state, { bounds, point: leftOfTrigger, eligible: true, now: 0 })
    state = stepWinControls(state, { bounds, point: leftOfTrigger, eligible: true, now: 200 })
    expect(state.shown).toBe(false)
  })

  it('hides immediately when the window becomes ineligible (minimized, hidden, or fullscreen)', () => {
    let state = stepWinControls(initialWinControlsState(), {
      bounds,
      point: { x: bounds.x + bounds.width - 5, y: bounds.y + 2 },
      eligible: true,
      now: 0
    })
    state = stepWinControls(state, {
      bounds,
      point: { x: bounds.x + bounds.width - 5, y: bounds.y + 2 },
      eligible: true,
      now: WIN_CONTROLS_SHOW_DELAY_MS
    })
    expect(state.shown).toBe(true)

    state = stepWinControls(state, {
      bounds,
      point: { x: bounds.x + bounds.width - 5, y: bounds.y + 2 },
      eligible: false,
      now: WIN_CONTROLS_SHOW_DELAY_MS + 10
    })
    expect(state).toEqual(initialWinControlsState())
  })

  it('computes content-relative top-right bounds clamped to window size', () => {
    expect(winControlsBounds({ width: 1200, height: 800 })).toEqual({
      x: 1200 - WIN_CONTROLS_W,
      y: 0,
      width: WIN_CONTROLS_W,
      height: WIN_CONTROLS_H
    })
    expect(winControlsBounds({ width: 80, height: 20 })).toEqual({
      x: 0,
      y: 0,
      width: 80,
      height: 20
    })
  })
})
