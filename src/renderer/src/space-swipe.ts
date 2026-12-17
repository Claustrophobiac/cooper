// Wheel events don't expose finger lift. Separate a new stroke from the
// previous one's momentum by silence, direction, or renewed acceleration.
const QUIET_MS = 140
const DISTANCE = 56

export function createSpaceSwipe() {
  let lastAt = -Infinity
  let lastX = 0
  let distance = 0
  let committedAt = 0
  let lockedDirection: -1 | 0 | 1 = 0

  return (dx: number, dy: number, now: number): 1 | -1 | undefined => {
    if (!dx && !dy) return
    const x = Math.abs(dx)
    const newStroke = now - committedAt >= 100 && lastX <= 6 && x >= 10
    if (now - lastAt >= QUIET_MS || (lockedDirection && newStroke)) {
      distance = 0
      lockedDirection = 0
    }
    lastAt = now
    lastX = x
    // A reversal must travel the full distance. A small wobble shouldn't
    // unlock the remaining momentum in the original direction.
    if (x <= Math.abs(dy) || dx * lockedDirection > 0) {
      distance = 0
      return
    }
    if (dx * distance < 0) distance = 0
    distance += dx
    if (Math.abs(distance) < DISTANCE) return
    committedAt = now
    lockedDirection = distance > 0 ? 1 : -1
    distance = 0
    return lockedDirection
  }
}
