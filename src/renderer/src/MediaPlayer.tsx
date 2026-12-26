import {
  IconMusic,
  IconPictureInPicture,
  IconPictureInPictureOff,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlayerTrackNext,
  IconPlayerTrackPrev,
  IconRewindBackward10,
  IconRewindForward10,
  IconX
} from './icons'
import { AnimatePresence, m } from 'motion/react'
import { memo, useEffect, useRef, useState } from 'react'
import { shortcutHint } from '../../shared/shortcuts'
import type { MediaSessionInfo } from '../../shared/types'

const api = window.cooper
const EASE_OUT = [0.23, 1, 0.32, 1] as const
const fold = { duration: 0.2, ease: EASE_OUT }

function estimatePosition(session: MediaSessionInfo, now: number): number {
  if (!session.duration || !Number.isFinite(session.duration)) return 0
  if (!session.playing) return Math.min(session.duration, Math.max(0, session.currentTime))
  const elapsed = Math.max(0, (now - session.updatedAt) / 1000) * (session.playbackRate || 1)
  return Math.min(session.duration, Math.max(0, session.currentTime + elapsed))
}

/**
 * The sidebar's media section: one path-style row per tab playing out of
 * sight, docked above the footer. The tab you're looking at already has its
 * own controls, so it isn't listed. Each row's progress is its own background
 * fill, like a page loading in a path.
 */
export const MediaPlayer = memo(function MediaPlayer({
  sessions: all,
  pictureInPicture,
  hidden = false
}: {
  sessions: MediaSessionInfo[]
  pictureInPicture: boolean
  hidden?: boolean
}) {
  const sessions = all.filter((s) => !s.isActiveTab)
  return (
    <AnimatePresence initial={false}>
      {sessions.length > 0 && (
        <m.section
          key="media-player"
          className="media-dock"
          aria-label="Playing media"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          transition={fold}
        >
          <AnimatePresence initial={false}>
            {sessions.map((session) => (
              <m.div
                key={session.id}
                className="media-row-wrap"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={fold}
              >
                <MediaRow session={session} hidden={hidden} showFloat={pictureInPicture && session.hasVideo} />
              </m.div>
            ))}
          </AnimatePresence>
        </m.section>
      )}
    </AnimatePresence>
  )
})

const MediaRow = memo(function MediaRow({ session, hidden, showFloat }: {
  session: MediaSessionInfo
  hidden: boolean
  showFloat: boolean
}) {
  const [now, setNow] = useState(() => Date.now())
  const [artBroken, setArtBroken] = useState(false)
  const [favBroken, setFavBroken] = useState(false)

  useEffect(() => setArtBroken(false), [session.artwork])
  useEffect(() => setFavBroken(false), [session.favicon])

  const hasDuration = session.duration > 0 && Number.isFinite(session.duration)

  // Advance the progress fill while playing and visible (paused when sidebar/window is hidden).
  useEffect(() => {
    if (!session.playing || !hasDuration || hidden) return
    let t: ReturnType<typeof setInterval> | null = null
    const start = () => {
      if (t || document.hidden) return
      setNow(Date.now())
      t = setInterval(() => setNow(Date.now()), 1000)
    }
    const stop = () => {
      if (!t) return
      clearInterval(t)
      t = null
    }
    const onVis = () => (document.hidden ? stop() : start())
    start()
    document.addEventListener('visibilitychange', onVis)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [session.playing, hasDuration, session.updatedAt, hidden])

  const target = { kind: session.kind, targetId: session.targetId }
  const position = estimatePosition(session, now)
  const progress = hasDuration ? Math.min(1, Math.max(0, position / session.duration)) : 0
  // Glide along with playback, but jump straight to a seek or a new track.
  const shown = useRef({ title: session.title, position })
  const jumped = shown.current.title !== session.title || Math.abs(position - shown.current.position) > 3
  useEffect(() => {
    shown.current = { title: session.title, position }
  })
  const showPrev = session.canPrevious || hasDuration
  const showNext = session.canNext || hasDuration
  const buttons = 2 + (showPrev ? 1 : 0) + (showNext ? 1 : 0) + (showFloat ? 1 : 0)
  const label = `${session.title}${session.subtitle ? ` — ${session.subtitle}` : ''}`

  const control = (action: 'toggle' | 'prev' | 'next' | 'dismiss' | 'float') => (e: React.MouseEvent) => {
    e.stopPropagation()
    void api.mediaControl(target, action)
  }

  return (
    <div
      className="row media-row"
      data-playing={session.playing || undefined}
      data-muted={session.muted || undefined}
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
        <span
          className="media-row-fill"
          data-jump={jumped || undefined}
          aria-hidden
          style={{ transform: `scaleX(${progress.toFixed(4)})` }}
        />
      )}

      <span className="media-art" aria-hidden>
        {session.artwork && !artBroken ? (
          <img src={session.artwork} alt="" onError={() => setArtBroken(true)} />
        ) : session.favicon && !favBroken ? (
          <img src={session.favicon} alt="" onError={() => setFavBroken(true)} />
        ) : (
          <IconMusic size={14} className="media-art-glyph" />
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

      {session.muted && (
        <span className="media-row-time" aria-hidden>
          Muted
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
              <IconPlayerTrackPrev size={12} aria-hidden />
            ) : (
              <IconRewindBackward10 size={14} aria-hidden />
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
            <IconPlayerPause size={13} aria-hidden />
          ) : (
            <IconPlayerPlay size={13} aria-hidden />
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
              <IconPlayerTrackNext size={12} aria-hidden />
            ) : (
              <IconRewindForward10 size={14} aria-hidden />
            )}
          </button>
        )}
        {showFloat && (
          <button
            className="media-btn"
            data-active={session.floating || undefined}
            aria-label={session.floating ? 'Return floating video to tab' : 'Float video'}
            title={
              session.floating ? 'Back to tab' : `Float video (${shortcutHint('toggleFloatingVideo')})`
            }
            onClick={control('float')}
          >
            {session.floating ? (
              <IconPictureInPictureOff size={13} aria-hidden />
            ) : (
              <IconPictureInPicture size={13} aria-hidden />
            )}
          </button>
        )}
        <button className="media-btn" aria-label="Hide from Playing" title="Hide" onClick={control('dismiss')}>
          <IconX size={12} aria-hidden />
        </button>
      </span>

    </div>
  )
})
