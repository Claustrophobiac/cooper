import { describe, expect, it } from 'vitest'
import { restoreWindowState } from './window-state'

const primary = { x: 0, y: 30, width: 1440, height: 900 }
const secondary = { x: -1200, y: 0, width: 1200, height: 800 }
const saved = { x: -1000, y: 100, width: 900, height: 600 }

describe('main window restoration', () => {
  it('preserves normal bounds on a secondary display even when maximized', () => {
    const raw = JSON.stringify({ ...saved, maximized: true })
    expect(restoreWindowState(raw, [primary, secondary])).toEqual({ bounds: saved, maximized: true })
  })

  it('centers the same size on the primary display after a monitor is unplugged', () => {
    expect(restoreWindowState(JSON.stringify(saved), [primary]).bounds).toEqual({
      x: 270, y: 180, width: 900, height: 600
    })
  })

  it('fits the work area after a resolution change', () => {
    const small = { x: 0, y: 30, width: 800, height: 500 }
    const raw = JSON.stringify({ ...saved, x: 100, y: 0 })
    expect(restoreWindowState(raw, [small]).bounds).toEqual(small)
  })

  it.each([null, '{', '{"width":"900"}'])('uses centered defaults for %s', (raw) => {
    expect(restoreWindowState(raw, [primary])).toEqual({
      bounds: { x: 80, y: 70, width: 1280, height: 820 },
      maximized: false
    })
  })
})
