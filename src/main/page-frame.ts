import { cubicBezier, tween, type Tween } from './tween'

const easeInOut = cubicBezier(0.77, 0, 0.175, 1)

/** Keep the native inset and corner radius on the same timeline. */
export class PageFrame {
  private progress?: number
  private motion?: Tween

  constructor(private readonly inset: number, private readonly radius: number) {}

  bounds(card: boolean) {
    const fraction = this.progress ?? Number(card)
    return {
      inset: Math.round(this.inset * fraction),
      radius: Math.round(this.radius * fraction)
    }
  }

  change(card: boolean, animate: boolean, paint: (settled: boolean) => void) {
    this.motion?.cancel()
    const from = this.progress ?? Number(!card)
    const to = Number(card)
    if (!animate || from === to) {
      this.cancel()
      paint(true)
      return
    }
    this.progress = from
    this.motion = tween(from, to, 200 * Math.abs(to - from), (value) => {
      const before = this.bounds(card)
      this.progress = value
      const after = this.bounds(card)
      // Electron only accepts whole pixels. Skip identical frames.
      if (value !== to && (before.inset !== after.inset || before.radius !== after.radius)) paint(false)
    }, () => {
      this.progress = undefined
      this.motion = undefined
      paint(true)
    }, { ease: easeInOut })
  }

  cancel() {
    this.motion?.cancel()
    this.motion = undefined
    this.progress = undefined
  }
}
