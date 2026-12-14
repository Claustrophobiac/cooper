/**
 * Tweens a number over time in the main process, for moving native views
 * (WebContentsView bounds can't use CSS transitions).
 */

/** cubic-bezier(x1, y1, x2, y2) as a function of progress 0..1. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const ax = 3 * x1 - 3 * x2 + 1
  const bx = 3 * x2 - 6 * x1
  const cx = 3 * x1
  const ay = 3 * y1 - 3 * y2 + 1
  const by = 3 * y2 - 6 * y1
  const cy = 3 * y1
  const x = (s: number) => ((ax * s + bx) * s + cx) * s
  const y = (s: number) => ((ay * s + by) * s + cy) * s
  const dx = (s: number) => (3 * ax * s + 2 * bx) * s + cx
  return (t) => {
    if (t <= 0) return 0
    if (t >= 1) return 1
    // Newton steps, falling back to bisection where the slope is flat.
    let s = t
    for (let i = 0; i < 6; i++) {
      const d = dx(s)
      if (Math.abs(d) < 1e-6) break
      s -= (x(s) - t) / d
    }
    if (Math.abs(x(s) - t) > 1e-4) {
      let lo = 0
      let hi = 1
      s = t
      for (let i = 0; i < 30 && Math.abs(x(s) - t) > 1e-5; i++) {
        if (x(s) < t) lo = s
        else hi = s
        s = (lo + hi) / 2
      }
    }
    return y(s)
  }
}

/** Strong ease-out for UI: cubic-bezier(0.23, 1, 0.32, 1). */
export const easeOut = cubicBezier(0.23, 1, 0.32, 1)

export interface Tween {
  cancel(): void
}

/** Calls `apply` with values from `from` to `to` over `ms`, then `done`. */
export function tween(
  from: number,
  to: number,
  ms: number,
  apply: (v: number) => void,
  done?: () => void,
  opts?: { ease?: (t: number) => number; tickMs?: number }
): Tween {
  let stopped = false
  let timer: NodeJS.Timeout | undefined
  if (ms <= 0 || from === to) {
    apply(to)
    done?.()
    return { cancel: () => {} }
  }
  const ease = opts?.ease ?? easeOut
  const tickMs = opts?.tickMs ?? 16
  const start = performance.now()
  const step = () => {
    if (stopped) return
    const t = Math.min(1, (performance.now() - start) / ms)
    apply(from + (to - from) * ease(t))
    if (t < 1) timer = setTimeout(step, tickMs)
    else done?.()
  }
  step()
  return {
    cancel() {
      stopped = true
      clearTimeout(timer)
    }
  }
}
