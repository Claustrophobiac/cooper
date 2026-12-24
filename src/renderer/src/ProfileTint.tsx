import { useEffect, useRef, useState } from 'react'
import type { Colorway } from '../../shared/settings'
import { SPACE_HUES, SPACE_VIVID_MAX, SPACE_VIVID_MIN, type Space } from '../../shared/types'
import { Reveal } from './Reveal'
import { ThumbDrawing } from './ThumbDrawing'
import { COLORWAY_CHOICES, COLORWAY_TINT, GRAPHITE_HUE, colorwayTint, colorwayUsesHue, hueName, oklchToHex, paintRoot } from './tint'

const api = window.cooper

// Lands on a preset hue when within this many degrees of it.
const DETENT = 4
export const snapHue = (h: number) =>
  SPACE_HUES.find((p) => Math.abs(((h - p + 540) % 360) - 180) <= DETENT) ?? ((Math.round(h) % 360) + 360) % 360

const clampVivid = (v: number) => +Math.min(SPACE_VIVID_MAX, Math.max(SPACE_VIVID_MIN, v)).toFixed(2)

/**
 * How strongly profiles tint Cooper, and, where the tint shows, the active
 * profile's own color. Graphite and Mono ignore that color, so the sliders fold away.
 */
export function ProfileTint({
  className,
  gap = 12,
  smooth,
  space,
  shared,
  colorway,
  onColorway
}: {
  /** Added to the row of choices. */
  className?: string
  /** The parent's flex gap, for the sliders' reveal. */
  gap?: number
  smooth?: boolean
  space: Space | undefined
  /** There are other profiles, so say whose color this is. */
  shared: boolean
  colorway: Colorway
  onColorway: (colorway: Colorway) => void
}) {
  const [hue, setHue] = useState(Math.round(space?.hue ?? GRAPHITE_HUE))
  const [vivid, setVivid] = useState(space?.vivid ?? 1)
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; save: () => void } | null>(null)
  const dragging = useRef(false)
  // The tracks keep their strength while they fold away for Graphite and Mono.
  const strength = useRef(COLORWAY_TINT.soft)
  if (colorwayUsesHue(colorway)) strength.current = COLORWAY_TINT[colorway]

  const flush = () => {
    if (!pending.current) return
    clearTimeout(pending.current.timer)
    pending.current.save()
    pending.current = null
  }
  // This window follows every move; re-tinting all the others waits for a pause.
  const change = (h: number, v: number) => {
    if (!space) return
    setHue(h)
    setVivid(v)
    paintRoot(h, colorway, v)
    if (pending.current) clearTimeout(pending.current.timer)
    pending.current = { timer: setTimeout(flush, 40), save: () => void api.setSpaceColor(space.id, h, v) }
  }
  const flushRef = useRef(flush)
  flushRef.current = flush
  useEffect(() => () => flushRef.current(), [])
  // Changed somewhere else, like Profiles & Spaces.
  useEffect(() => {
    if (!space || dragging.current || pending.current) return
    setHue(Math.round(space.hue))
    setVivid(space.vivid)
  }, [space?.hue, space?.vivid])

  // Paler on Soft, but never so pale the hues can't be told apart.
  const chroma = 0.13 * (0.45 + 0.55 * strength.current)
  const thumb = oklchToHex(0.72, chroma * vivid, hue)
  const hold = (held: boolean) => {
    dragging.current = held
    if (!held) flush()
  }

  return (
    <>
      <div className={className ? `visual-choices ${className}` : 'visual-choices'} role="radiogroup" aria-label="Profile tint">
        {COLORWAY_CHOICES.map((opt) => (
          <button
            type="button"
            key={opt.id}
            role="radio"
            aria-checked={colorway === opt.id}
            className="visual-choice"
            onClick={() => {
              flush()
              onColorway(opt.id)
            }}
          >
            <span className="visual-thumb" aria-hidden>
              <ThumbDrawing scheme="current" colorway={opt.id} {...colorwayTint(hue, opt.id, vivid)} />
            </span>
            <span className="visual-label">{opt.label}</span>
          </button>
        ))}
      </div>
      <Reveal show={!!space && colorwayUsesHue(colorway)} gap={gap} smooth={smooth}>
        <div className="tint-sliders">
          <span className="tint-label">Color</span>
          <TintTrack
            label="Color"
            at={hue / 359}
            ticks={SPACE_HUES.map((h) => h / 359)}
            color={(x) => oklchToHex(0.72, chroma, x * 359)}
            thumb={thumb}
            value={{ now: hue, min: 0, max: 359, text: hueName(hue) }}
            onMove={(x) => change(snapHue(x * 359), vivid)}
            onStep={(by) => change((hue + by + 360) % 360, vivid)}
            onHold={hold}
          />
          <span className="tint-value">{hueName(hue)}</span>
          <span className="tint-label">Strength</span>
          <TintTrack
            label="Strength"
            at={(vivid - SPACE_VIVID_MIN) / (SPACE_VIVID_MAX - SPACE_VIVID_MIN)}
            ticks={[(1 - SPACE_VIVID_MIN) / (SPACE_VIVID_MAX - SPACE_VIVID_MIN)]}
            color={(x) => oklchToHex(0.72, chroma * (SPACE_VIVID_MIN + x * (SPACE_VIVID_MAX - SPACE_VIVID_MIN)), hue)}
            thumb={thumb}
            value={{
              now: Math.round(vivid * 100),
              min: SPACE_VIVID_MIN * 100,
              max: SPACE_VIVID_MAX * 100,
              text: `${Math.round(vivid * 100)}%`
            }}
            onMove={(x) => {
              const v = clampVivid(SPACE_VIVID_MIN + x * (SPACE_VIVID_MAX - SPACE_VIVID_MIN))
              change(hue, Math.abs(v - 1) < 0.025 ? 1 : v)
            }}
            onStep={(by) => change(hue, clampVivid(vivid + by * 0.01))}
            onHold={hold}
          />
          <span className="tint-value">{Math.round(vivid * 100)}%</span>
          <div className="tint-foot">
            {shared && space && (
              <span className="tint-note">
                Only for <b>{space.name}</b>. Each profile keeps its own.
              </span>
            )}
            <button type="button" className="color-pop-link" disabled={vivid === 1} onClick={() => change(hue, 1)}>
              Reset strength
            </button>
          </div>
        </div>
      </Reveal>
    </>
  )
}

/** A slider drawn in the colors it picks. Positions run 0 to 1. */
function TintTrack({
  label,
  at,
  ticks,
  color,
  thumb,
  value,
  onMove,
  onStep,
  onHold
}: {
  label: string
  at: number
  /** Where it catches. */
  ticks: number[]
  color: (x: number) => string
  thumb: string
  value: { now: number; min: number; max: number; text: string }
  onMove: (x: number) => void
  onStep: (by: number) => void
  onHold: (held: boolean) => void
}) {
  const run = useRef<HTMLDivElement>(null)
  const move = (e: React.PointerEvent) => {
    const r = run.current!.getBoundingClientRect()
    onMove(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)))
  }
  // Stops line up with the thumb's run, which is inset by half the track's height.
  const stops = Array.from({ length: 37 }, (_, i) => `${color(i / 36)} calc(11px + (100% - 22px) * ${i / 36})`)
  return (
    <div
      className="tint-track"
      style={{ background: `linear-gradient(90deg, ${stops.join(', ')})` }}
      tabIndex={0}
      role="slider"
      aria-label={label}
      aria-valuemin={value.min}
      aria-valuemax={value.max}
      aria-valuenow={value.now}
      aria-valuetext={value.text}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        onHold(true)
        move(e)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e)
      }}
      onLostPointerCapture={() => onHold(false)}
      onKeyDown={(e) => {
        const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]
        if (!by) return
        e.preventDefault()
        onStep(by * (e.shiftKey ? 10 : 1))
      }}
    >
      <div ref={run} className="tint-run">
        {ticks.map((x) => (
          <i key={x} className="tint-tick" style={{ left: `${x * 100}%` }} />
        ))}
        <span className="tint-thumb" style={{ left: `${at * 100}%`, background: thumb }} />
      </div>
    </div>
  )
}
