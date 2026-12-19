import {
  IconArrowBackUp,
  IconEraser,
  IconInfoCircle,
  IconLink,
  IconPinned,
  IconSparkles,
  IconStack2,
  IconX,
  IconZoomIn,
  IconToastTimer
} from './icons'
import { useEffect, useRef, useState } from 'react'

export interface ToastMessage {
  label: string
  key: number
  undo: boolean
  filingId?: string
  checkpointId?: string
  /** Cooper just updated: offers What's New instead of Undo. */
  whatsNew?: boolean
}

/** Closes stay up long enough to reach Undo; confirmations get out of the way. */
const lifeFor = (t: ToastMessage) =>
  t.whatsNew ? 8000 : t.checkpointId ? 6500 : t.undo ? 5000 : t.label.startsWith('Press') ? 3000 : 2500

/** The kind of message, read from its first word: picks the icon. */
const groupOf = (t: ToastMessage) => (t.undo && !t.filingId ? 'closed' : t.label.split(' ')[0])

function ToastIcon({ t }: { t: ToastMessage }) {
  const p = { size: 15, 'aria-hidden': true } as const
  if (t.whatsNew) return <IconSparkles {...p} />
  if (t.undo && !t.filingId) return <IconArrowBackUp {...p} />
  const g = groupOf(t)
  if (g === 'Zoom') return <IconZoomIn {...p} />
  if (g === 'Copied') return <IconLink {...p} />
  if (g === 'Moved') return <IconStack2 {...p} />
  if (g === 'Cleared') return <IconEraser {...p} />
  if (g === 'Updated') return <IconPinned {...p} />
  return <IconInfoCircle {...p} />
}

/**
 * The footer speaks: while a message is up, the spacebar's buttons lift out
 * and the message slides up in their place, so nothing in the sidebar is
 * covered. A ring around the dismiss button shows the time left; pointing at
 * the footer pauses it.
 */
export function SpacebarToast({
  toast,
  undoHint,
  onAction,
  onDismiss,
  onDone
}: {
  toast: ToastMessage | null
  undoHint: string
  /** Undo, or open What's New for an update toast. */
  onAction: () => void
  /** The × button; defaults to onDone, which also runs when time runs out. */
  onDismiss?: () => void
  onDone: () => void
}) {
  // Keep the last message rendered while it slides out.
  const [last, setLast] = useState<ToastMessage | null>(toast)
  const [paused, setPaused] = useState(false)
  const shown = toast ?? last
  const remaining = useRef(0)
  const startedAt = useRef(0)
  const prev = useRef<ToastMessage | null>(null)
  const swapped = !!(toast && prev.current && prev.current.key !== toast.key)

  useEffect(() => {
    if (toast) setLast(toast)
    // Gone while pointed at: pointerleave may never fire on a hidden element.
    else setPaused(false)
    prev.current = toast
  }, [toast])

  // A new message restarts the clock.
  useEffect(() => {
    if (toast) remaining.current = lifeFor(toast)
  }, [toast?.key])

  useEffect(() => {
    if (!toast || paused) return
    startedAt.current = Date.now()
    const t = setTimeout(onDone, Math.max(400, remaining.current))
    return () => {
      clearTimeout(t)
      remaining.current -= Date.now() - startedAt.current
    }
  }, [toast?.key, paused, onDone])

  return (
    <div
      className="spacebar-toast"
      data-open={toast ? '' : undefined}
      data-paused={paused || undefined}
      role="status"
      aria-live="polite"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
    >
      {shown && (
        <>
          <span className="spacebar-toast-icon">
            <ToastIcon t={shown} />
          </span>
          <span key={shown.key} className="spacebar-toast-label" data-swap={swapped || undefined}>
            {shown.label}
          </span>
          {shown.whatsNew ? (
            <button className="spacebar-toast-undo" tabIndex={toast ? 0 : -1} onClick={onAction}>
              What’s new
            </button>
          ) : (
            shown.undo && (
              <button className="spacebar-toast-undo" tabIndex={toast ? 0 : -1} onClick={onAction}>
                Undo
                {undoHint && <kbd>{undoHint}</kbd>}
              </button>
            )
          )}
          <button
            className="spacebar-toast-dismiss"
            aria-label="Dismiss"
            title="Dismiss"
            tabIndex={toast ? 0 : -1}
            onClick={onDismiss ?? onDone}
          >
            <IconToastTimer
              key={shown.key}
              className="spacebar-toast-ring"
              size={22}
              style={{ animationDuration: `${lifeFor(shown)}ms` }}
            />
            <IconX size={12} aria-hidden />
          </button>
        </>
      )}
    </div>
  )
}
