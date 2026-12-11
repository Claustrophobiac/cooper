import {
  IconPictureInPicture,
  IconPictureInPictureOff,
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
  IconPlayerTrackNextFilled,
  IconPlayerTrackPrevFilled,
  IconRewindBackward10,
  IconRewindForward10,
  IconVolume,
  IconVolumeOff,
  IconX
} from '@tabler/icons-react'
import { useEffect, useRef, useState } from 'react'
import type { FloatingVideoState } from '../../shared/types'
import { paintRoot } from './tint'

const api = window.cooper

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00'
  const total = Math.floor(sec)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

function estimatePosition(st: FloatingVideoState, now: number): number {
  if (!st.duration || !Number.isFinite(st.duration)) return 0
  if (!st.playing) return Math.min(st.duration, Math.max(0, st.currentTime))
  const elapsed = Math.max(0, (now - st.updatedAt) / 1000) * (st.playbackRate || 1)
  return Math.min(st.duration, Math.max(0, st.currentTime + elapsed))
}

/**
 * Transparent hover-controls overlay stacked above the live video inside the
 * always-on-top floating window (`#pip`).
 */
export function FloatingVideoOverlay() {
  const [st, setSt] = useState<FloatingVideoState | null>(null)
  const [hovered, setHovered] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [scrubbing, setScrubbing] = useState<number | null>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const trackRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    return api.onCommand((c) => {
      if (c.type !== 'pip-state') return
      setSt(c.state)
      setNow(Date.now())
    })
  }, [])

  const playing = st?.playing ?? false
  const hasDuration = !!st && st.duration > 0 && Number.isFinite(st.duration)

  useEffect(() => {
    if (!playing || !hasDuration) return
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [playing, hasDuration, st?.updatedAt])

  useEffect(() => {
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current)
    }
  }, [])

  const bumpHover = () => {
    setHovered(true)
    if (hideTimer.current) clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => setHovered(false), 2400)
  }

  const leaveHover = () => {
    if (hideTimer.current) clearTimeout(hideTimer.current)
    hideTimer.current = null
    setHovered(false)
  }

  const showControls = hovered || !playing || scrubbing !== null
  const position = scrubbing !== null ? scrubbing : st ? estimatePosition(st, now) : 0
  const progress = hasDuration && st ? Math.min(1, Math.max(0, position / st.duration)) : 0

  const seekAtClientX = (clientX: number, commit: boolean) => {
    if (!st || !hasDuration || !trackRef.current) return
    const r = trackRef.current.getBoundingClientRect()
    const frac = Math.min(1, Math.max(0, (clientX - r.left) / Math.max(1, r.width)))
    const target = frac * st.duration
    if (commit) {
      setScrubbing(null)
      void api.pipAction('seek', target)
    } else {
      setScrubbing(target)
    }
  }

  return (
    <div
      className="pip-overlay"
      data-visible={showControls || undefined}
      onMouseEnter={bumpHover}
      onMouseMove={bumpHover}
      onMouseLeave={leaveHover}
    >
      <div className="pip-scrim" aria-hidden />

      <div className="pip-top">
        <button
          type="button"
          className="pip-pill"
          title="Back to tab"
          aria-label="Back to tab"
          onClick={() => void api.pipAction('return')}
        >
          <IconPictureInPictureOff size={14} stroke={1.9} aria-hidden />
          <span>Back to tab</span>
        </button>

        <div className="pip-top-right">
          <button
            type="button"
            className="pip-icon-btn"
            title={st?.muted ? 'Unmute' : 'Mute'}
            aria-label={st?.muted ? 'Unmute' : 'Mute'}
            onClick={() => void api.pipAction('mute')}
          >
            {st?.muted ? (
              <IconVolumeOff size={15} stroke={1.9} aria-hidden />
            ) : (
              <IconVolume size={15} stroke={1.9} aria-hidden />
            )}
          </button>
          <button
            type="button"
            className="pip-icon-btn"
            title="Close floating video"
            aria-label="Close floating video"
            onClick={() => void api.pipAction('close')}
          >
            <IconX size={15} stroke={2} aria-hidden />
          </button>
        </div>
      </div>

      <div className="pip-center">
        <button
          type="button"
          className="pip-ctrl-btn"
          title={st?.canPrevious ? 'Previous' : 'Back 10s'}
          aria-label={st?.canPrevious ? 'Previous track' : 'Back 10 seconds'}
          onClick={() => void api.pipAction('prev')}
        >
          {st?.canPrevious ? (
            <IconPlayerTrackPrevFilled size={16} aria-hidden />
          ) : (
            <IconRewindBackward10 size={18} stroke={1.85} aria-hidden />
          )}
        </button>

        <button
          type="button"
          className="pip-ctrl-btn pip-play-btn"
          title={playing ? 'Pause' : 'Play'}
          aria-label={playing ? 'Pause' : 'Play'}
          onClick={() => void api.pipAction('toggle')}
        >
          {playing ? (
            <IconPlayerPauseFilled size={20} aria-hidden />
          ) : (
            <IconPlayerPlayFilled size={20} aria-hidden />
          )}
        </button>

        <button
          type="button"
          className="pip-ctrl-btn"
          title={st?.canNext ? 'Next' : 'Forward 10s'}
          aria-label={st?.canNext ? 'Next track' : 'Forward 10 seconds'}
          onClick={() => void api.pipAction('next')}
        >
          {st?.canNext ? (
            <IconPlayerTrackNextFilled size={16} aria-hidden />
          ) : (
            <IconRewindForward10 size={18} stroke={1.85} aria-hidden />
          )}
        </button>
      </div>

      <div className="pip-bottom">
        {st?.title && (
          <div className="pip-meta">
            <span className="pip-title">{st.title}</span>
            {hasDuration && (
              <span className="pip-time">
                {formatTime(position)} / {formatTime(st.duration)}
              </span>
            )}
          </div>
        )}
        {hasDuration && (
          <div
            ref={trackRef}
            className="pip-progress-hit"
            role="slider"
            aria-label="Seek video"
            aria-valuemin={0}
            aria-valuemax={Math.round(st.duration)}
            aria-valuenow={Math.round(position)}
            tabIndex={0}
            onPointerDown={(e) => {
              e.preventDefault()
              e.currentTarget.setPointerCapture(e.pointerId)
              seekAtClientX(e.clientX, false)
            }}
            onPointerMove={(e) => {
              if (scrubbing !== null) seekAtClientX(e.clientX, false)
            }}
            onPointerUp={(e) => {
              if (scrubbing !== null) {
                e.currentTarget.releasePointerCapture(e.pointerId)
                seekAtClientX(e.clientX, true)
              }
            }}
            onPointerCancel={() => setScrubbing(null)}
          >
            <div className="pip-progress-track">
              <div className="pip-progress-fill" style={{ width: `${(progress * 100).toFixed(2)}%` }} />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * Shown in place of the tab's page inside Cooper when that active tab's video
 * is popped out into the floating window (via ⇧⌘P or switching apps).
 */
export function FloatingVideoPlaceholder() {
  const [st, setSt] = useState<FloatingVideoState | null>(null)

  useEffect(() => {
    return api.onCommand((c) => {
      if (c.type !== 'pip-state') return
      paintRoot(c.state.hue, c.state.colorway, c.state.vivid)
      setSt(c.state)
    })
  }, [])

  return (
    <div className="pip-placeholder">
      <div className="pip-placeholder-card">
        <div className="pip-placeholder-icon" aria-hidden>
          <IconPictureInPicture size={24} stroke={1.65} />
        </div>
        <div className="pip-placeholder-heading">Playing in floating window</div>
        {st?.title && <div className="pip-placeholder-title">{st.title}</div>}
        <div className="pip-placeholder-actions">
          <button
            type="button"
            className="pip-placeholder-btn pip-placeholder-primary"
            onClick={() => void api.pipAction('return')}
          >
            <IconPictureInPictureOff size={15} stroke={1.9} aria-hidden />
            <span>Back to tab</span>
          </button>
          <button
            type="button"
            className="pip-placeholder-btn"
            onClick={() => void api.pipAction('toggle')}
          >
            {st?.playing ? (
              <>
                <IconPlayerPauseFilled size={14} aria-hidden />
                <span>Pause</span>
              </>
            ) : (
              <>
                <IconPlayerPlayFilled size={14} aria-hidden />
                <span>Play</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
