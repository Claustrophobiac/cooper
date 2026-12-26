import { memo, useEffect, useRef } from 'react'

export type AgentFaceState = 'rest' | 'glance' | 'scan' | 'ask' | 'happy' | 'gaze'

// Each eye is a quadratic curve with round caps on the 24px grid:
// [x1, y1, cx, cy, x2, y2, strokeWidth]. Every state uses the same shape,
// so moving between states springs the numbers instead of swapping artwork.
type Eye = [number, number, number, number, number, number, number]
const EYES: Record<AgentFaceState, [Eye, Eye]> = {
  rest: [[7.6, 12.8, 8.9, 12.8, 10.2, 12.8, 2], [13.8, 12.8, 15.1, 12.8, 16.4, 12.8, 2]],
  glance: [[12.8, 9.1, 13.05, 10.7, 13.3, 12.3, 2], [16.2, 9.1, 16.45, 10.7, 16.7, 12.3, 2]],
  scan: [[7.8, 9.1, 7.55, 10.7, 7.3, 12.3, 2], [11.2, 9.1, 10.95, 10.7, 10.7, 12.3, 2]],
  // A near-zero length keeps round caps drawing a dot in every renderer.
  ask: [[10.2, 10.6, 10.205, 10.6, 10.21, 10.6, 3.2], [13.8, 10.6, 13.805, 10.6, 13.81, 10.6, 3.2]],
  happy: [[7.486, 12.786, 8.9, 11.4, 10.314, 12.786, 2], [13.686, 12.786, 15.1, 11.4, 16.514, 12.786, 2]],
  gaze: [[10.3, 10, 10.3, 12, 10.3, 14, 2], [13.7, 10, 13.7, 12, 13.7, 14, 2]]
}
const BLINKS: ReadonlySet<AgentFaceState> = new Set(['glance', 'scan', 'ask', 'gaze'])

// A soft spring.
const STIFFNESS = 180
const DAMPING = 24
// Values: 14 eye numbers, then squash, lift and blink.
const COUNT = 17
const SQUASH = 14
const LIFT = 15
const BLINK = 16
/** One pass of the light. Matches agent-face-shimmer in styles.css. */
const PASS_MS = 1600

function reducedMotion() {
  return document.documentElement.hasAttribute('data-reduce-motion') ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
}

const n = (value: number) => value.toFixed(3)

/**
 * The agent toolbar face. While `working`, a light crosses it and the eyes follow, from Scan to Glance.
 * Blinks now and then when its eyes are open. Reduced motion jumps between states.
 */
export const AgentFace = memo(function AgentFace({ state, working = false, size = 16 }: {
  state: AgentFaceState
  working?: boolean
  size?: number
}) {
  const ring = useRef<SVGEllipseElement>(null)
  const body = useRef<SVGGElement>(null)
  const left = useRef<SVGPathElement>(null)
  const right = useRef<SVGPathElement>(null)
  const sim = useRef<{ value: Float64Array; speed: Float64Array; target: Float64Array; frame: number; last: number; shown?: AgentFaceState }>(undefined)
  if (!sim.current) {
    const value = new Float64Array(COUNT)
    EYES[state].flat().forEach((v, i) => { value[i] = v })
    sim.current = { value, speed: new Float64Array(COUNT), target: Float64Array.from(value), frame: 0, last: 0 }
  }

  const draw = () => {
    const { value } = sim.current!
    const blink = Math.min(1, Math.max(0, value[BLINK]))
    const eye = (o: number) => {
      let [x1, y1, cx, cy, x2, y2] = value.subarray(o, o + 6)
      if (blink > 0) {
        // Squeeze each eye toward its own middle line.
        const mid = (y1 + y2) / 2
        const k = 1 - 0.9 * blink
        y1 = mid + (y1 - mid) * k
        y2 = mid + (y2 - mid) * k
        cy = mid + (cy - mid) * k
      }
      return `M${n(x1)} ${n(y1)}Q${n(cx)} ${n(cy)} ${n(x2)} ${n(y2)}`
    }
    const squash = value[SQUASH]
    ring.current?.setAttribute('rx', n(9.5 * (1 + 0.035 * squash)))
    ring.current?.setAttribute('ry', n(6.75 * (1 - 0.07 * squash)))
    body.current?.setAttribute('transform', `translate(0 ${n(value[LIFT])})`)
    left.current?.setAttribute('d', eye(0))
    left.current?.setAttribute('stroke-width', n(Math.max(0, value[6])))
    right.current?.setAttribute('d', eye(7))
    right.current?.setAttribute('stroke-width', n(Math.max(0, value[13])))
  }

  const run = () => {
    const s = sim.current!
    if (s.frame) return
    s.last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - s.last) / 1000)
      s.last = now
      let moving = false
      const steps = 4
      const h = dt / steps
      for (let i = 0; i < COUNT; i++) {
        const stiff = i === BLINK ? 900 : STIFFNESS
        const damp = i === BLINK ? 50 : DAMPING
        for (let k = 0; k < steps; k++) {
          s.speed[i] += (-stiff * (s.value[i] - s.target[i]) - damp * s.speed[i]) * h
          s.value[i] += s.speed[i] * h
        }
        if (Math.abs(s.value[i] - s.target[i]) > 0.001 || Math.abs(s.speed[i]) > 0.001) moving = true
      }
      draw()
      if (moving) s.frame = requestAnimationFrame(tick)
      else {
        s.value.set(s.target)
        s.speed.fill(0)
        draw()
        s.frame = 0
      }
    }
    s.frame = requestAnimationFrame(tick)
  }

  const show = (next: AgentFaceState) => {
    const s = sim.current!
    const previous = s.shown
    s.shown = next
    EYES[next].flat().forEach((v, i) => { s.target[i] = v })
    if (reducedMotion()) {
      cancelAnimationFrame(s.frame)
      s.frame = 0
      s.target[SQUASH] = s.target[LIFT] = s.target[BLINK] = 0
      s.value.set(s.target)
      s.speed.fill(0)
      draw()
      return
    }
    if (previous && previous !== next) {
      s.speed[SQUASH] += 22 // A small squash on every change.
      if (next === 'happy') s.speed[LIFT] -= 34 // Happy hops once.
    }
    run()
  }

  useEffect(() => { show(state) }, [state, working])

  // The shimmer is the clock: each pass starts at the left eye and hands over halfway across.
  const follow = useRef<ReturnType<typeof setTimeout>>(undefined)
  const pass = () => {
    clearTimeout(follow.current)
    if (!working || reducedMotion()) return
    show('scan')
    follow.current = setTimeout(() => show('glance'), PASS_MS * 0.4)
  }
  useEffect(() => () => clearTimeout(follow.current), [working])

  // Occasional blinks while the eyes are open.
  useEffect(() => {
    if (!BLINKS.has(state) && !working) return
    let timer: ReturnType<typeof setTimeout>
    let open: ReturnType<typeof setTimeout>
    const schedule = () => {
      timer = setTimeout(() => {
        const s = sim.current!
        if (!reducedMotion() && s.shown && BLINKS.has(s.shown)) {
          s.target[BLINK] = 1
          run()
          open = setTimeout(() => { s.target[BLINK] = 0; run() }, 90)
        }
        schedule()
      }, 2400 + Math.random() * 2600)
    }
    schedule()
    return () => {
      clearTimeout(timer)
      clearTimeout(open)
      sim.current!.target[BLINK] = 0 // Mid-blink, the eyes would stay shut.
    }
  }, [state, working])

  // Clear the frame too: effects can run again on the same face (Strict Mode, hot reload), and a
  // stale one would keep the springs from ever restarting.
  useEffect(() => () => {
    cancelAnimationFrame(sim.current!.frame)
    sim.current!.frame = 0
  }, [])

  // React only draws the first pose. After that the springs own these attributes, so a new state
  // never jumps to its final pose before moving there.
  const first = useRef(state)
  const [a, b] = EYES[first.current]
  const d = (e: Eye) => `M${e[0]} ${e[1]}Q${e[2]} ${e[3]} ${e[4]} ${e[5]}`
  return (
    <svg className="agent-face" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeLinecap="round" aria-hidden="true" overflow="visible" onAnimationStart={pass} onAnimationIteration={pass}>
      <g ref={body}>
        <ellipse ref={ring} cx={12} cy={12} rx={9.5} ry={6.75} strokeWidth={2} />
        <path ref={left} d={d(a)} strokeWidth={a[6]} />
        <path ref={right} d={d(b)} strokeWidth={b[6]} />
      </g>
    </svg>
  )
})

/** The static Wink face, sized like the Tabler icons it sits beside. */
export function IconAgentWink({ size = 24, ...rest }: { size?: number; className?: string; 'aria-hidden'?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" {...rest}>
      <ellipse cx={12} cy={12} rx={9.5} ry={6.75} />
      <path d="M9.6 10v4M13.2 12.8H16" />
    </svg>
  )
}
