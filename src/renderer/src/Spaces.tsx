import { motion } from 'motion/react'
import { useEffect, useRef, useState, type ReactNode, type WheelEvent } from 'react'
import type { Space } from '../../shared/types'

const api = window.cooper
export const TRAIL_DRAG_TYPE = 'application/x-cooper-trail'

export function spaceLetter(space: Space): string {
  return space.icon || space.name.trim().slice(0, 1).toUpperCase() || '·'
}

/** The row of spaces at the bottom of the sidebar. */
export function SpaceBar({ spaces, activeId, start }: { spaces: Space[]; activeId: string; start?: React.ReactNode }) {
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  return (
    <footer className="spacebar">
      {start}
      <div className="spacebar-spaces" role="tablist" aria-label="Spaces">
        {spaces.map((sp, i) => {
          const active = sp.id === activeId
          return (
            <button
              key={sp.id}
              role="tab"
              aria-selected={active}
              className="space-btn"
              data-drop={dropTarget === sp.id || undefined}
              style={{ '--space-h': sp.hue } as React.CSSProperties}
              title={`${sp.name}${i < 9 ? `  ⌃${i + 1}` : ''}${sp.isolated ? '  · separate logins' : ''}`}
              onClick={() => api.switchSpace(sp.id)}
              onContextMenu={(e) => {
                e.preventDefault()
                void api.spaceMenu(sp.id)
              }}
              onDragOver={(e) => {
                if (!e.dataTransfer.types.includes(TRAIL_DRAG_TYPE) || active) return
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
                setDropTarget(sp.id)
              }}
              onDragLeave={() => setDropTarget((d) => (d === sp.id ? null : d))}
              onDrop={(e) => {
                setDropTarget(null)
                const trailId = e.dataTransfer.getData(TRAIL_DRAG_TYPE)
                if (trailId) void api.moveTrail(trailId, sp.id)
              }}
            >
              {active && (
                <motion.span
                  layoutId="space-pill"
                  className="space-pill"
                  transition={{ type: 'spring', duration: 0.35, bounce: 0.15 }}
                />
              )}
              <span className="space-glyph">{spaceLetter(sp)}</span>
              {sp.isolated && <span className="space-lock" aria-label="Separate logins" />}
            </button>
          )
        })}
      </div>
      <button className="icon-btn" aria-label="New space (⌃⌘N)" title="New space  ⌃⌘N" onClick={() => api.createSpace()}>
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
          <path d="M7 2.5v9M2.5 7h9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
    </footer>
  )
}

/** The space's name above its trails. Double-click (or the menu) renames it. */
export function SpaceHeader({
  space,
  renaming,
  setRenaming
}: {
  space: Space
  renaming: boolean
  setRenaming: (v: boolean) => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (renaming) {
      ref.current?.focus()
      ref.current?.select()
    }
  }, [renaming])

  const commit = (v: string) => {
    setRenaming(false)
    void api.renameSpace(space.id, v)
  }

  return (
    <div className="space-header">
      {renaming ? (
        <input
          ref={ref}
          className="inline-input space-name-input"
          defaultValue={space.name}
          spellCheck={false}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit(e.currentTarget.value)
            if (e.key === 'Escape') setRenaming(false)
          }}
          onBlur={(e) => commit(e.currentTarget.value)}
        />
      ) : (
        <span className="space-name" title="Double-click to rename" onDoubleClick={() => setRenaming(true)}>
          {space.name}
        </span>
      )}
    </div>
  )
}

/**
 * Horizontal two-finger swipe on the sidebar switches spaces.
 * One switch per gesture: it re-arms after the wheel goes quiet.
 */
export function useSpaceSwipe(onSwipe: (dir: 1 | -1) => void) {
  const acc = useRef(0)
  const locked = useRef(false)
  const quiet = useRef<ReturnType<typeof setTimeout> | null>(null)
  return (e: WheelEvent) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return
    if (quiet.current) clearTimeout(quiet.current)
    quiet.current = setTimeout(() => {
      acc.current = 0
      locked.current = false
    }, 220)
    if (locked.current) return
    acc.current += e.deltaX
    if (Math.abs(acc.current) > 70) {
      locked.current = true
      onSwipe(acc.current > 0 ? 1 : -1)
    }
  }
}

/** Slides the trail list left/right when the space changes. */
export function SpaceSlide({ spaceKey, dir, children }: { spaceKey: string; dir: number; children: ReactNode }) {
  return (
    <motion.div
      key={spaceKey}
      className="space-slide"
      custom={dir}
      variants={{
        enter: (d: number) => ({ x: d * 48, opacity: 0 }),
        center: { x: 0, opacity: 1 },
        exit: (d: number) => ({ x: d * -48, opacity: 0 })
      }}
      initial="enter"
      animate="center"
      exit="exit"
      transition={{ duration: 0.24, ease: [0.23, 1, 0.32, 1] }}
    >
      {children}
    </motion.div>
  )
}
