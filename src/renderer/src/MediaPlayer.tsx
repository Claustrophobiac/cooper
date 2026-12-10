import {
  IconMusic,
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
  IconPlayerTrackNextFilled,
  IconPlayerTrackPrevFilled,
  IconRewindBackward10,
  IconRewindForward10,
  IconX
} from '@tabler/icons-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import type { MediaSessionInfo } from '../../shared/types'

const api = window.cooper
const EASE_OUT = [0.23, 1, 0.32, 1] as const
const fold = { duration: 0.2, ease: EASE_OUT }

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00'
  const total = Math.floor(sec)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

function estimatePosition(session: MediaSessionInfo, now: number): number {
  if (!session.duration || !Number.isFinite(session.duration)) return 0
  if (!session.playing) return Math.min(session.duration, Math.max(0, session.currentTime))
  const elapsed = Math.max(0, (now - session.updatedAt) / 1000) * (session.playbackRate || 1)
  return Math.min(session.duration, Math.max(0, session.currentTime + elapsed))
}

/**
 * The sidebar's media section: a "Playing" heading over one trail-style row
 * per playing tab, docked above the footer. Each row's progress is its own
 * background fill, like a page loading in a trail.
 */
export function MediaPlayer({ sessions }: { sessions: MediaSessionInfo[] }) {
  return (
    <AnimatePresence initial={false}>
      {sessions.length > 0 && (
        <motion.section
          key="media-player"
          className="media-dock"
          aria-label="Playing media"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          transition={fold}
        >
          <div className="media-heading">Playing</div>
          <AnimatePresence initial={false}>
            {sessions.map((session) => (
              <motion.div
                key={session.id}
                className="media-row-wrap"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={fold}
              >
                <MediaRow session={session} />
              </motion.div>
            ))}
          </AnimatePresence>
        </motion.section>
      )}
    </AnimatePresence>
  )
}

function MediaRow({ session }: { session: MediaSessionInfo }) {
  const [now, setNow] = useState(() => Date.now())
  const [artBroken, setArtBroken] = useState(false)
  const [favBroken, setFavBroken] = useState(false)
  const [scrubPct, setScrubPct] = useState<number | null>(null)
  const rowRef = useRef<HTMLDivElement>(null)

  useEffect(() => setArtBroken(false), [session.artwork])
  useEffect(() => setFavBroken(false), [session.favicon])

  const hasDuration = session.duration > 0 && Number.isFinite(session.duration)

  // Advance the row's fill while playing.
  useEffect(() => {
    if (!session.playing || !hasDuration) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [session.playing, hasDuration, session.updatedAt])

  const target = { kind: session.kind, targetId: session.targetId }
  const position = scrubPct !== null ? scrubPct * session.duration : estimatePosition(session, now)
  const progress = hasDuration ? Math.min(1, Math.max(0, position / session.duration)) : 0
  const showPrev = session.canPrevious || hasDuration
  const showNext = session.canNext || hasDuration
  const buttons = 2 + (showPrev ? 1 : 0) + (showNext ? 1 : 0)
  const label = `${session.title}${session.subtitle ? ` — ${session.subtitle}` : ''}`

  const control = (action: 'toggle' | 'prev' | 'next' | 'dismiss') => (e: React.MouseEvent) => {
    e.stopPropagation()
    void api.mediaControl(target, action)
  }

  const pctFromClientX = (clientX: number): number => {
    const r = rowRef.current?.getBoundingClientRect()
    if (!r || r.width <= 0) return 0
    return Math.min(1, Math.max(0, (clientX - r.left) / r.width))
  }

  return (
    <div
      ref={rowRef}
      className="row media-row"
      data-playing={session.playing || undefined}
      data-muted={session.muted || undefined}
      data-timed={hasDuration || undefined}
      style={{ '--media-ctl': `${buttons * 24 + 6}px` } as React.CSSProperties}
      role="button"
      tabIndex={0}
      title={session.isActiveTab ? label : `Jump to tab · ${label}`}
      onClick={() => void api.mediaControl(target, 'focus')}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          void api.mediaControl(target, 'focus')
        }
      }}
    >
      {hasDuration && (
        <span className="media-row-fill" aria-hidden style={{ transform: `scaleX(${progress.toFixed(4)})` }} />
      )}

      <span className="media-art" aria-hidden>
        {session.artwork && !artBroken ? (
          <img src={session.artwork} alt="" onError={() => setArtBroken(true)} />
        ) : session.favicon && !favBroken ? (
          <img src={session.favicon} alt="" onError={() => setFavBroken(true)} />
        ) : (
          <IconMusic size={12} stroke={1.75} className="media-art-glyph" />
        )}
        {session.playing && !session.muted && (
          <span className="media-eq">
            <span />
            <span />
            <span />
          </span>
        )}
      </span>

      <span className="node-text media-row-text">
        <span className="node-title">{session.title}</span>
        {session.subtitle && <span className="media-row-sub">{session.subtitle}</span>}
      </span>

      {(hasDuration || session.muted) && (
        <span className="media-row-time" aria-hidden>
          {session.muted ? 'Muted' : `${formatTime(session.duration - position)} left`}
        </span>
      )}

      <span className="media-row-ctl">
        {showPrev && (
          <button
            className="media-btn"
            aria-label={session.canPrevious ? 'Previous track' : 'Back 10 seconds'}
            title={session.canPrevious ? 'Previous' : 'Back 10s'}
            onClick={control('prev')}
          >
            {session.canPrevious ? (
              <IconPlayerTrackPrevFilled size={12} aria-hidden />
            ) : (
              <IconRewindBackward10 size={14} stroke={1.8} aria-hidden />
            )}
          </button>
        )}
        <button
          className="media-btn media-play"
          aria-label={session.playing ? 'Pause' : 'Play'}
          title={session.playing ? 'Pause' : 'Play'}
          onClick={control('toggle')}
        >
          {session.playing ? (
            <IconPlayerPauseFilled size={13} aria-hidden />
          ) : (
            <IconPlayerPlayFilled size={13} aria-hidden />
          )}
        </button>
        {showNext && (
          <button
            className="media-btn"
            aria-label={session.canNext ? 'Next track' : 'Forward 10 seconds'}
            title={session.canNext ? 'Next' : 'Forward 10s'}
            onClick={control('next')}
          >
            {session.canNext ? (
              <IconPlayerTrackNextFilled size={12} aria-hidden />
            ) : (
              <IconRewindForward10 size={14} stroke={1.8} aria-hidden />
            )}
          </button>
        )}
        <button className="media-btn" aria-label="Hide from Playing" title="Hide" onClick={control('dismiss')}>
          <IconX size={12} stroke={2} aria-hidden />
        </button>
      </span>

      {hasDuration && (
        // The row's bottom edge is a scrub line: drag anywhere along it to seek.
        <span
          className="media-row-scrub"
          role="slider"
          aria-label="Seek media"
          aria-valuemin={0}
          aria-valuemax={Math.round(session.duration)}
          aria-valuenow={Math.round(position)}
          aria-valuetext={`${formatTime(position)} of ${formatTime(session.duration)}`}
          data-drag={scrubPct !== null || undefined}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            e.preventDefault()
            e.stopPropagation()
            const el = e.currentTarget
            el.setPointerCapture(e.pointerId)
            let latest = pctFromClientX(e.clientX)
            setScrubPct(latest)
            const move = (ev: PointerEvent) => {
              latest = pctFromClientX(ev.clientX)
              setScrubPct(latest)
            }
            const up = () => {
              el.removeEventListener('pointermove', move)
              el.removeEventListener('pointerup', up)
              el.removeEventListener('pointercancel', up)
              setScrubPct(null)
              void api.mediaControl(target, 'seek', latest * session.duration)
            }
            el.addEventListener('pointermove', move)
            el.addEventListener('pointerup', up)
            el.addEventListener('pointercancel', up)
          }}
        />
      )}
    </div>
  )
}
