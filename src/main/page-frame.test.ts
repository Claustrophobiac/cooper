import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PageFrame } from './page-frame'

describe('PageFrame', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it.each([4, 10])('moves the inset and %ipx corners together in both directions', (radius) => {
    const frame = new PageFrame(4, radius)
    for (const card of [true, false]) {
      const start = frame.bounds(!card)
      const end = frame.bounds(card)
      const paint = vi.fn()
      frame.change(card, true, paint)
      expect(frame.bounds(card)).toEqual(start)
      vi.advanceTimersByTime(96)
      const middle = frame.bounds(card)
      expect(middle.inset).toBeGreaterThan(0)
      expect(middle.inset).toBeLessThan(4)
      expect(middle.radius).toBeGreaterThan(0)
      expect(middle.radius).toBeLessThan(radius)
      expect(paint).toHaveBeenCalledWith(false)
      vi.runAllTimers()
      expect(frame.bounds(card)).toEqual(end)
      expect(paint).toHaveBeenLastCalledWith(true)
    }
  })

  it('reverses from the visible frame and cancels stale callbacks', () => {
    const frame = new PageFrame(4, 10)
    const first = vi.fn()
    frame.change(true, true, first)
    vi.advanceTimersByTime(96)
    const middle = frame.bounds(true)
    frame.change(false, true, vi.fn())
    expect(frame.bounds(false)).toEqual(middle)
    vi.runAllTimers()
    expect(first).not.toHaveBeenCalledWith(true)
    expect(frame.bounds(false)).toEqual({ inset: 0, radius: 0 })
  })

  it('settles immediately when motion is disabled, even mid-transition', () => {
    const frame = new PageFrame(4, 10)
    frame.change(false, true, vi.fn())
    vi.advanceTimersByTime(96)
    const paint = vi.fn()
    frame.change(true, false, paint)
    expect(frame.bounds(true)).toEqual({ inset: 4, radius: 10 })
    expect(paint).toHaveBeenCalledWith(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops painting when the window closes', () => {
    const frame = new PageFrame(4, 10)
    const paint = vi.fn()
    frame.change(true, true, paint)
    frame.cancel()
    vi.runAllTimers()
    expect(paint).not.toHaveBeenCalled()
  })
})
