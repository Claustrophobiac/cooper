import { expect, it } from 'vitest'
import { createSpentSwipe, SWIPE_GO, swipeCoast, swipeThrow, swipeTravel } from './swipe-gesture'

it('stops at the middle when there is nowhere to go that way', () => {
  expect(swipeTravel(-20, 50, true, false)).toBe(0)
  expect(swipeTravel(-20, 50, true, true)).toBe(30)
  expect(swipeTravel(20, -50, false, true)).toBe(0)
})

it('calls off after a short pull back, however far it was pulled', () => {
  const far = swipeTravel(0, -2000, true, true)
  expect(Math.abs(far)).toBeGreaterThan(SWIPE_GO)
  expect(Math.abs(swipeTravel(far, 60, true, true))).toBeLessThan(SWIPE_GO)
})

it('projects momentum but not uneven finger movement', () => {
  const coast = swipeCoast([-20, -18, -16.2, -14.6, -13.1, -11.8])
  expect(coast).toBeLessThan(-90)
  expect(coast).toBeGreaterThan(-120)
  expect(swipeCoast([-20, -24, -16, -19, -13, -12])).toBeNull()
  expect(swipeCoast([-20, -18, -16])).toBeNull()
})

it('swallows momentum but lets a quick second swipe through', () => {
  const spent = createSpentSwipe()
  expect(spent.swallows(-30, 0)).toBe(false)
  spent.spend(0)
  for (const [i, d] of [-30, -24, -18, -13, -9, -7, -5].entries()) {
    expect(spent.swallows(d, 16 * (i + 1))).toBe(true)
  }
  expect(spent.swallows(-14, 128)).toBe(false)
  expect(spent.swallows(-20, 144)).toBe(false)
})

it('starts over after a pause', () => {
  const spent = createSpentSwipe()
  spent.spend(0)
  expect(spent.swallows(-3, 100)).toBe(true)
  expect(spent.swallows(-3, 260)).toBe(false)
})

it('throws by the speed at the lift, not after a rest or against a pull back', () => {
  const steps = [-20, -20, -20, -20, -20].map((d, i) => ({ d, at: i * 16 }))
  expect(swipeThrow(steps, 70)).toBeLessThan(-150)
  expect(swipeThrow(steps, 300)).toBeCloseTo(0)
  expect(swipeThrow([...steps, { d: 40, at: 200 }], 210)).toBeGreaterThan(0)
})
