import { expect, it } from 'vitest'
import { createSpaceSwipe } from './space-swipe'

it('accepts short horizontal strokes in both directions without waiting for silence', () => {
  const swipe = createSpaceSwipe()
  expect(swipe(30, 5, 0)).toBeUndefined()
  expect(swipe(26, 3, 16)).toBe(1)
  expect(swipe(-28, 0, 60)).toBeUndefined()
  expect(swipe(-28, 0, 76)).toBe(-1)
})

it('ignores momentum and a brief wobble, then accepts a fresh flick', () => {
  const swipe = createSpaceSwipe()
  expect(swipe(80, 0, 0)).toBe(1)
  for (const [i, dx] of [-1, 70, 45, 30, 20, 12, 7, 4, 2].entries()) {
    expect(swipe(dx, 0, (i + 1) * 16)).toBeUndefined()
  }
  expect(swipe(20, 0, 160)).toBeUndefined()
  expect(swipe(40, 0, 176)).toBe(1)
  expect(swipe(60, 0, 330)).toBe(1)
})

it('does not combine partial swipes across pauses or vertical scrolling', () => {
  const swipe = createSpaceSwipe()
  expect(swipe(40, 0, 0)).toBeUndefined()
  expect(swipe(40, 0, 200)).toBeUndefined()
  expect(swipe(80, 120, 216)).toBeUndefined()
  expect(swipe(40, 0, 232)).toBeUndefined()
})
