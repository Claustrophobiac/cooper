import {
  IconPictureInPicture,
  IconPictureInPictureOff,
  IconPlayerPause,
  IconPlayerPlay,
  IconVolume,
  IconVolumeOff,
  IconX
} from './icons'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FloatingVideoState, PipSnapshot } from '../../shared/types'
import { paintRoot } from './tint'

const api = window.cooper

function estimatePosition(st: FloatingVideoState, now: number): number {
  if (!st.duration || !Number.isFinite(st.duration)) return 0
  if (!st.playing) return Math.min(st.duration, Math.max(0, st.currentTime))
  const elapsed = Math.max(0, (now - st.updatedAt) / 1000) * (st.playbackRate || 1)
  return Math.min(st.duration, Math.max(0, st.currentTime + elapsed))
}

function usePipTint(st: FloatingVideoState | null) {
  const { hue, colorway, vivid } = st ?? {}
  useLayoutEffect(() => {
    if (hue !== undefined) paintRoot(hue, colorway, vivid)
  }, [hue, colorway, vivid])
}

const IDLE_MS = 2000 // still pointer → controls (and the pointer) fade
const LEAVE_MS = 300 // grace after the pointer leaves, so brushing the edge doesn't flicker
const DRAG_SLOP = 4 // px before a press becomes a window drag
const DOUBLE_MS = 320

/**
 * Hover controls over the live video inside the always-on-top floating window
 * (`#pip`): the sidebar's Playing row, docked at the bottom, with Back to tab
 * and Close in the top corner.
 *
 * The whole window is the hover target. It used to be a -webkit-app-region
 * drag surface, and macOS swallows mouse-moves over drag regions, so only the
 * buttons ever saw the pointer. Dragging is done by hand instead (main moves
 * the window), which also gives us double-click → back to tab and corner snap.
 */
export function FloatingVideoOverlay() {
  const [st, setSt] = useState<FloatingVideoState | null>(null)
  const [ui, setUi] = useState(false)
  const [cursorHidden, setCursorHidden] = useState(false)
  const [scrubbing, setScrubbing] = useState<number | null>(null)
  const fillRef = useRef<HTMLSpanElement>(null)
  const previewRef = useRef<HTMLSpanElement>(null)
  const hoverAt = useRef<number | null>(null)
  const barRef = useRef<HTMLDivElement | null>(null)

  // Mutable hover bookkeeping, read by timers.
  const h = useRef({
    hideT: 0 as ReturnType<typeof setTimeout> | 0,
    leaveT: 0 as ReturnType<typeof setTimeout> | 0,
    inside: false,
    overHold: false,
    holding: false,
    playing: false,
    lastXY: '',
    lastClick: { t: -Infinity, x: 0, y: 0 },
    drag: null as null | {
      id: number
      sx: number
      sy: number
      moved: boolean
      samples: [number, number, number][]
    }
  })

  usePipTint(st)
  useEffect(() => {
    return api.onCommand((c) => {
      if (c.type !== 'pip-state') return
      setSt(c.state)
      if (!c.state.open) {
        if (h.current.hideT) clearTimeout(h.current.hideT)
        if (h.current.leaveT) clearTimeout(h.current.leaveT)
        h.current.inside = false
        h.current.overHold = false
        setCursorHidden(false)
        setUi(false)
        setScrubbing(null)
        hoverAt.current = null
        h.current.drag = null
        h.current.holding = false
        h.current.lastClick.t = -Infinity
      }
    })
  }, [])

  const playing = st?.playing ?? false
  const hasDuration = !!st && st.duration > 0 && Number.isFinite(st.duration)
  const visible = ui || scrubbing !== null
  h.current.playing = playing

  // Let the compositor advance the fill from the media clock. A seek or
  // pause replaces the timeline immediately, without a React render loop.
  const position = scrubbing ?? (st ? estimatePosition(st, Date.now()) : 0)
  useLayoutEffect(() => {
    const fill = fillRef.current
    if (!visible || !fill || !st || !hasDuration) return
    const at = scrubbing ?? estimatePosition(st, Date.now())
    if (hoverAt.current !== null) preview(hoverAt.current)
    fill.style.transform = `scaleX(${at / st.duration})`
    if (!st.playing || scrubbing !== null || at >= st.duration) return
    const animation = fill.animate(
      [{ transform: fill.style.transform }, { transform: 'scaleX(1)' }],
      { duration: ((st.duration - at) * 1000) / (st.playbackRate || 1), fill: 'forwards' }
    )
    const timer = setInterval(() => {
      if (hoverAt.current !== null) preview(hoverAt.current)
      barRef.current?.setAttribute('aria-valuenow', String(Math.round(estimatePosition(st, Date.now()))))
    }, 1000)
    return () => {
      clearInterval(timer)
      animation.cancel()
    }
  }, [visible, st, hasDuration, scrubbing])

  function preview(at: number | null) {
    hoverAt.current = at
    const el = previewRef.current
    if (!el || !st || !hasDuration) return
    const from = estimatePosition(st, Date.now()) / st.duration
    const to = at === null ? from : at / st.duration
    el.style.transform = `translateX(${Math.min(from, to) * 100}%) scaleX(${Math.abs(to - from)})`
  }

  const playback = (action: 'toggle' | 'seek', value?: number) => {
    const now = Date.now()
    setSt((current) => current && ({
      ...current,
      playing: action === 'toggle' ? !current.playing : current.playing,
      currentTime: value ?? estimatePosition(current, now),
      updatedAt: now
    }))
    void api.pipAction(action, value)
  }

  useEffect(() => {
    const r = h.current
    return () => {
      if (r.hideT) clearTimeout(r.hideT)
      if (r.leaveT) clearTimeout(r.leaveT)
    }
  }, [])

  // Paused with the pointer on it, over a control, scrubbing or dragging: stay up.
  const sticky = () => {
    const r = h.current
    return r.overHold || r.holding || (!r.playing && r.inside)
  }
  const idle = () => {
    const r = h.current
    if (sticky()) {
      r.hideT = setTimeout(idle, IDLE_MS)
      return
    }
    setUi(false)
    if (r.inside) setCursorHidden(true)
  }
  const show = () => {
    const r = h.current
    if (r.hideT) clearTimeout(r.hideT)
    if (r.leaveT) clearTimeout(r.leaveT)
    setUi(true)
    setCursorHidden(false)
    r.hideT = setTimeout(idle, IDLE_MS)
  }
  const hideSoon = () => {
    const r = h.current
    if (r.leaveT) clearTimeout(r.leaveT)
    r.leaveT = setTimeout(() => {
      if (r.hideT) clearTimeout(r.hideT)
      if (r.holding) return
      setUi(false)
      setCursorHidden(false)
    }, LEAVE_MS)
  }

  const scrubAt = (clientX: number): number | null => {
    if (!st || !hasDuration || !barRef.current) return null
    const r = barRef.current.getBoundingClientRect()
    return (Math.min(1, Math.max(0, (clientX - r.left) / Math.max(1, r.width)))) * st.duration
  }

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const t = e.target as HTMLElement
    if (t.closest('[data-hold]')) h.current.lastClick.t = -Infinity
    if (t.closest('button')) return
    if (t.closest('.pip-dock-bar')) {
      const at = scrubAt(e.clientX)
      if (at === null) return
      e.currentTarget.setPointerCapture(e.pointerId)
      h.current.holding = true
      preview(null)
      setScrubbing(at)
      return
    }
    if (t.closest('[data-hold]')) return
    e.currentTarget.setPointerCapture(e.pointerId)
    h.current.drag = { id: e.pointerId, sx: e.screenX, sy: e.screenY, moved: false, samples: [[e.screenX, e.screenY, e.timeStamp]] }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = h.current
    const xy = `${e.screenX},${e.screenY}`
    if (r.drag?.moved && xy === r.lastXY) return
    if (xy !== r.lastXY) {
      // macOS re-sends the same point when nothing moved; only real movement wakes the controls.
      r.lastXY = xy
      show()
    }
    if (scrubbing !== null) {
      const at = scrubAt(e.clientX)
      if (at !== null) setScrubbing(at)
      return
    }
    const t = e.target as HTMLElement
    const overBar = !r.drag?.moved && !!t.closest('.pip-dock-bar') && !t.closest('button')
    if (overBar || hoverAt.current !== null) preview(overBar ? scrubAt(e.clientX) : null)
    const d = r.drag
    if (!d || e.pointerId !== d.id) return
    if (!d.moved) {
      if (Math.hypot(e.screenX - d.sx, e.screenY - d.sy) < DRAG_SLOP) return
      r.lastClick.t = -Infinity
      d.moved = true
      r.holding = true
      api.pipDrag('start', d.sx, d.sy)
    } else {
      api.pipDrag('move')
    }
    d.samples.push([e.screenX, e.screenY, e.timeStamp])
    while (d.samples.length > 8 || (d.samples.length > 2 && e.timeStamp - d.samples[0][2] > 120)) {
      d.samples.shift()
    }
  }

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = h.current
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    if (scrubbing !== null) {
      r.holding = false
      const at = scrubAt(e.clientX)
      setScrubbing(null)
      if (at !== null) playback('seek', at)
      show()
      return
    }
    const d = r.drag
    if (!d || e.pointerId !== d.id) return
    r.drag = null
    if (d.moved) {
      r.holding = false
      // Only measure release velocity from movement within the last 80ms so
      // pausing before letting go stays right where the user placed it.
      const recent = d.samples.filter((s) => e.timeStamp - s[2] <= 80)
      let vx = 0
      let vy = 0
      if (recent.length >= 1) {
        const a = recent[0]
        const dt = e.timeStamp - a[2]
        if (dt >= 4) {
          vx = (e.screenX - a[0]) / dt
          vy = (e.screenY - a[1]) / dt
        }
      }
      api.pipDrag('end', vx, vy)
      show()
      return
    }
    // pointerup carries no click count, so pair clicks by time and distance.
    const lc = r.lastClick
    const dbl = e.timeStamp - lc.t < DOUBLE_MS && Math.hypot(e.screenX - lc.x, e.screenY - lc.y) < 6
    r.lastClick = dbl ? { t: -Infinity, x: 0, y: 0 } : { t: e.timeStamp, x: e.screenX, y: e.screenY }
    // A click plays/pauses right away, so it never feels late. The second click of a
    // double-click undoes that toggle before sending the video back to its tab.
    playback('toggle')
    if (dbl) void api.pipAction('return')
  }

  const onPointerCancel = () => {
    const r = h.current
    r.lastClick.t = -Infinity
    if (r.drag?.moved) api.pipDrag('cancel')
    r.drag = null
    r.holding = false
    setScrubbing(null)
  }

  const control = (action: 'toggle' | 'mute' | 'return' | 'close') => (e: React.MouseEvent) => {
    e.stopPropagation()
    if (action === 'toggle') playback(action)
    else void api.pipAction(action)
  }

  return (
    <div
      className="pip-overlay"
      data-visible={visible || undefined}
      data-cursor-hidden={cursorHidden || undefined}
      onPointerEnter={() => {
        h.current.inside = true
        show()
      }}
      onPointerLeave={() => {
        h.current.inside = false
        h.current.overHold = false
        preview(null)
        hideSoon()
      }}
      onPointerOver={(e) => {
        h.current.overHold = !!(e.target as HTMLElement).closest('[data-hold]')
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      <div className="pip-dock-corner" data-side="start" data-hold>
        <button type="button" className="pip-btn" data-solid title="Back to tab" aria-label="Back to tab" onClick={control('return')}>
          <IconPictureInPictureOff size={14} aria-hidden />
        </button>
      </div>
      <div className="pip-dock-corner" data-side="end" data-hold>
        <button type="button" className="pip-btn" title="Close" aria-label="Close floating video" onClick={control('close')}>
          <IconX size={14} aria-hidden />
        </button>
      </div>

      <div
        ref={barRef}
        className="pip-dock-bar"
        data-hold
        data-playing={playing || undefined}
        role={hasDuration ? 'slider' : undefined}
        aria-label={hasDuration ? 'Seek video' : undefined}
        aria-valuemin={hasDuration ? 0 : undefined}
        aria-valuemax={hasDuration && st ? Math.round(st.duration) : undefined}
        aria-valuenow={hasDuration ? Math.round(position) : undefined}
      >
        {hasDuration && (
          <>
            <span ref={fillRef} className="pip-dock-fill" aria-hidden />
            <span ref={previewRef} className="pip-dock-preview" aria-hidden />
          </>
        )}
        <button
          type="button"
          className="pip-btn pip-btn-strong"
          data-solid
          title={playing ? 'Pause' : 'Play'}
          aria-label={playing ? 'Pause' : 'Play'}
          onClick={control('toggle')}
        >
          {playing ? <IconPlayerPause size={13} aria-hidden /> : <IconPlayerPlay size={13} aria-hidden />}
        </button>
        <span className="pip-dock-text">
          <span className="pip-dock-title">{st?.title}</span>
          {st?.subtitle && <span className="pip-dock-sub">{st.subtitle}</span>}
        </span>
        {st?.muted && <span className="pip-dock-time">Muted</span>}
        <button
          type="button"
          className="pip-btn"
          title={st?.muted ? 'Unmute' : 'Mute'}
          aria-label={st?.muted ? 'Unmute' : 'Mute'}
          onClick={control('mute')}
        >
          {st?.muted ? <IconVolumeOff size={14} aria-hidden /> : <IconVolume size={14} aria-hidden />}
        </button>
      </div>
    </div>
  )
}

/**
 * Shown in place of the tab's page inside Cooper when that active tab's video
 * is popped out into the floating window (via ⇧⌘P or switching apps).
 */
/**
 * Stands in for a tab whose video is floating. Cooper floats a video by moving the
 * whole tab into the floating window, so the page itself can't stay here: we show
 * a still of it instead, with the video's spot left dark. The page is one big
 * button — clicking anywhere brings the video home and wakes the real page.
 */
export function FloatingVideoPlaceholder() {
  const [st, setSt] = useState<FloatingVideoState | null>(null)
  const [snap, setSnap] = useState<PipSnapshot | null>(null)
  const hintRef = useRef<HTMLDivElement>(null)

  usePipTint(st)
  useEffect(() => {
    return api.onCommand((c) => {
      if (c.type === 'pip-snapshot') setSnap(c.snapshot)
      if (c.type !== 'pip-state') return
      setSt(c.state)
    })
  }, [])

  const open = !!st?.open
  const rect = snap?.videoRect
  const moveHint = (e: React.PointerEvent) => {
    hintRef.current?.style.setProperty('translate', `${e.clientX + 12}px ${e.clientY + 14}px`)
  }

  return (
    <div className="pip-placeholder" data-open={open || undefined} data-still={snap ? '' : undefined}>
      <button
        type="button"
        className="pip-placeholder-wake"
        aria-label="Bring the video back to this tab"
        disabled={!open}
        onClick={() => void api.pipAction('return')}
        onPointerMove={moveHint}
      >
        {snap && (
          <img
            className="pip-placeholder-still"
            src={snap.src}
            width={snap.width}
            height={snap.height}
            alt=""
            draggable={false}
          />
        )}
        <span
          className="pip-placeholder-hole"
          data-centered={rect ? undefined : ''}
          style={rect ? { left: rect.x, top: rect.y, width: rect.width, height: rect.height } : undefined}
          aria-hidden
        >
          <span className="pip-placeholder-corner" />
        </span>
      </button>
      {open && (
        <>
          <div ref={hintRef} className="pip-placeholder-hint" aria-hidden>
            Click to bring the video back
          </div>
          <div className="pip-placeholder-bar" role="status">
            <IconPictureInPicture size={14} aria-hidden />
            <span>Video is floating</span>
            {snap?.shortcut && <kbd>{snap.shortcut}</kbd>}
            <button type="button" onClick={() => void api.pipAction('toggle')}>
              {st?.playing ? 'Pause' : 'Play'}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
