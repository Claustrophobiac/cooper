import { expect, it } from 'vitest'
import { pipVelocityTracker } from './pipVelocity'

const point = (timeStamp: number, screenX: number, screenY = 0) => ({ timeStamp, screenX, screenY })

it('measures the end of an accelerating flick in screen pixels per ms', () => {
  const tracker = pipVelocityTracker(point(0, -100))
  tracker.add(point(10, -95, -10))
  tracker.add(point(20, -80, -20))
  const [vx, vy] = tracker.release(point(25, -80, -20))
  expect(vx).toBeCloseTo(2)
  expect(vy).toBeCloseTo(-1)
})

it('ignores duplicate positions during a pause before release', () => {
  const tracker = pipVelocityTracker(point(0, 0))
  tracker.add(point(20, 50))
  tracker.add(point(55, 50))
  expect(tracker.release(point(60, 50))).toEqual([0, 0])
})

it('drops old motion and uses the latest point at the same timestamp', () => {
  const tracker = pipVelocityTracker(point(0, 800))
  tracker.add(point(150, 100))
  tracker.add(point(160, 120))
  expect(tracker.release(point(160, 90))).toEqual([-1, 0])
})
