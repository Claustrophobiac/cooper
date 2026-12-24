import { AnimatePresence, m } from 'motion/react'

export const revealEase = [0.23, 1, 0.32, 1] as const
const smoothEase = [0.32, 0.72, 0, 1] as const

/**
 * Grows content in and out of a column instead of popping it. `gap` is the
 * parent's flex gap, pulled back while closed so the space doesn't jump.
 * `instant` skips the motion (search results should never animate).
 * `smooth` takes its time, for when the whole screen shifts to make room.
 */
export function Reveal({
  show,
  gap = 0,
  instant,
  smooth,
  className,
  children
}: {
  show: boolean
  gap?: number
  instant?: boolean
  smooth?: boolean
  className?: string
  children: React.ReactNode
}) {
  const reduce = document.documentElement.hasAttribute('data-reduce-motion')
  const closed = reduce
    ? { opacity: 0 }
    : { opacity: 0, height: 0, marginTop: -gap, overflow: 'hidden' as const }
  return (
    <AnimatePresence initial={false}>
      {show && (
        <m.div
          className={className}
          initial={closed}
          animate={{
            opacity: 1,
            height: 'auto',
            marginTop: 0,
            transitionEnd: { overflow: 'visible' }
          }}
          exit={closed}
          transition={smooth ? { duration: 0.45, ease: smoothEase } : { duration: instant ? 0 : 0.2, ease: revealEase }}
        >
          {children}
        </m.div>
      )}
    </AnimatePresence>
  )
}
