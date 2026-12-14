import { describe, expect, it } from 'vitest'
import { computeIconPickerPlacement } from './IconPicker'

describe('computeIconPickerPlacement', () => {
  it('clamps inside a narrow docked sidebar so it never extends under the browser page', () => {
    const sidebar = { left: 0, right: 220, top: 0, bottom: 800 }
    const btn = { left: 42, right: 62, top: 80, bottom: 100, width: 20 }
    const pos = computeIconPickerPlacement(btn, sidebar, 276)

    expect(pos.left).toBe(8)
    expect(pos.width).toBe(204)
    expect(pos.left + pos.width).toBeLessThanOrEqual(sidebar.right - 8)
    expect(pos.above).toBe(false)
    expect(pos.top).toBe(106)
  })

  it('shifts left inside a mid-width sidebar instead of overflowing into the page', () => {
    const sidebar = { left: 0, right: 250, top: 0, bottom: 800 }
    const btn = { left: 44, right: 64, top: 120, bottom: 140, width: 20 }
    const pos = computeIconPickerPlacement(btn, sidebar, 276)

    expect(pos.width).toBe(224)
    expect(pos.left).toBe(18)
    expect(pos.left + pos.width).toBe(242)
  })

  it('stays aligned inside the floating card when the sidebar is peeking', () => {
    const peekCard = { left: 8, right: 268, top: 8, bottom: 792 }
    const btn = { left: 52, right: 72, top: 100, bottom: 120, width: 20 }
    const pos = computeIconPickerPlacement(btn, peekCard, 276)

    expect(pos.width).toBe(224)
    expect(pos.left).toBe(36)
    expect(pos.left).toBeGreaterThanOrEqual(peekCard.left + 8)
    expect(pos.left + pos.width).toBeLessThanOrEqual(peekCard.right - 8)
  })

  it('flips above the folder button using the actual popover height near the bottom edge', () => {
    const sidebar = { left: 0, right: 280, top: 0, bottom: 600 }
    const btn = { left: 28, right: 48, top: 420, bottom: 440, width: 20 }
    const pos = computeIconPickerPlacement(btn, sidebar, 276)

    expect(pos.above).toBe(true)
    expect(pos.top).toBe(420 - 276 - 6)
    expect(pos.top).toBeGreaterThanOrEqual(8)
  })
})
