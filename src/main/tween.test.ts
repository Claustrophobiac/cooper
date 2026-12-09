import { describe, expect, it } from 'vitest'
import { cubicBezier, easeOut } from './tween'

describe('cubicBezier', () => {
  it('is pinned at both ends', () => {
    expect(easeOut(0)).toBe(0)
    expect(easeOut(1)).toBe(1)
  })
  it('linear is the identity', () => {
    const lin = cubicBezier(0, 0, 1, 1)
    for (const t of [0.1, 0.37, 0.5, 0.9]) expect(lin(t)).toBeCloseTo(t, 3)
  })
  it('strong ease-out front-loads the motion', () => {
    expect(easeOut(0.2)).toBeGreaterThan(0.6)
    expect(easeOut(0.5)).toBeGreaterThan(0.9)
    for (let t = 0.05; t < 1; t += 0.05) expect(easeOut(t + 0.05)).toBeGreaterThanOrEqual(easeOut(t) - 1e-9)
  })
  it('matches the CSS ease-in-out midpoint', () => {
    expect(cubicBezier(0.42, 0, 0.58, 1)(0.5)).toBeCloseTo(0.5, 3)
  })
})
