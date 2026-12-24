// The arithmetic of a back/forward swipe, apart from the views it moves.

/** Travel (px of wheel delta) that commits. */
export const SWIPE_GO = 160
// Travel past this is dropped, so pulling back a little always calls it off.
const SWIPE_MAX = SWIPE_GO * 1.35

/** Add a step to the swipe's travel. It stops at the middle when there's nowhere to go that way. */
export function swipeTravel(dx: number, step: number, canBack: boolean, canForward: boolean): number {
  return Math.min(canForward ? SWIPE_MAX : 0, Math.max(canBack ? -SWIPE_MAX : 0, dx + step))
}

export interface SwipeStep {
  d: number
  /** When it arrived, in ms. */
  at: number
}

/** How much further a swipe is thrown by its speed as the fingers left. Resting first throws nothing. */
export function swipeThrow(steps: SwipeStep[], liftedAt: number): number {
  const WINDOW = 80
  const CARRY = 150 // ms of travel at that speed
  const moved = steps.filter((s) => s.at >= liftedAt - WINDOW).reduce((sum, s) => sum + s.d, 0)
  return (moved / WINDOW) * CARRY
}

/**
 * Guess the lift where the device doesn't report it. A slow, even stop can
 * look the same, so prefer a real signal.
 * How much further momentum would carry, or null while the fingers are down.
 * Momentum steps shrink by a steady fraction in one direction; fingers are
 * never that smooth. `recent` holds the last six steps.
 */
export function swipeCoast(recent: number[]): number | null {
  if (recent.length < 6) return null
  const r = recent.slice(-6)
  const a = r.map(Math.abs)
  const smooth = a.every((v, i) => i === 0 || (Math.sign(r[i]) === Math.sign(r[0]) && v <= a[i - 1] && v >= a[i - 1] * 0.75))
  const shrinking = a.filter((v, i) => i > 0 && v < a[i - 1]).length >= 3
  if (!smooth || !shrinking || a[0] < 4 || a[5] > a[0] * 0.85) return null
  const ratio = Math.min(0.95, (a[5] / a[0]) ** (1 / 5))
  return (r[5] * ratio) / (1 - ratio)
}

/**
 * Tells what's left of a decided swipe (momentum mostly) from a new one:
 * by a pause, or by speeding up again after it had nearly died down.
 */
export function createSpentSwipe() {
  let spent = false
  let since = 0
  let lastAt = 0
  let last = 0
  return {
    /** Fingers just landed: whatever comes next is new. */
    reset(): void {
      spent = false
    },
    spend(now: number): void {
      spent = true
      since = lastAt = now
      last = Infinity
    },
    /** Whether this step still belongs to the decided swipe. */
    swallows(step: number, now: number): boolean {
      if (!spent) return false
      const size = Math.abs(step)
      const fresh = now - lastAt > 140 || (now - since >= 100 && last <= 6 && size >= 10)
      lastAt = now
      last = size
      if (fresh) spent = false
      return !fresh
    }
  }
}
