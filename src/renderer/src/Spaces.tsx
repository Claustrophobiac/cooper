import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, type ReactNode, type WheelEvent } from 'react'
import type { Space } from '../../shared/types'

const api = window.cooper
export const TRAIL_DRAG_TYPE = 'application/x-cooper-trail'

export function spaceLetter(space: Space): string {
  return space.icon || space.name.trim().slice(0, 1).toUpperCase() || '·'
}

const EASE_OUT = [0.23, 1, 0.32, 1] as const

/**
 * The bottom of the sidebar: the space switcher centered (new space lives in
 * its list), `end` (downloads) on the right. The switcher is just the space's
 * tile and name; its list pops up above it. Dragging a trail onto it opens
 * the list so the trail can be dropped on another space.
 */
export function SpaceBar({
  spaces,
  activeId,
  end,
  renamingId,
  setRenamingId
}: {
  spaces: Space[]
  activeId: string
  /** Right of the switcher (downloads). */
  end?: ReactNode
  /** The space being renamed (double-click, its menu, or a brand-new space). */
  renamingId: string | null
  setRenamingId: (id: string | null) => void
}) {
  const [open, setOpen] = useState(false)
  const [focus, setFocus] = useState(0)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const active = spaces.find((sp) => sp.id === activeId) ?? spaces[0]
  const renamingActive = renamingId === active.id

  // Renaming another space happens in its row, so the list must be open.
  useEffect(() => {
    if (renamingId && renamingId !== activeId) setOpen(true)
  }, [renamingId])

  useEffect(() => {
    if (!open) return
    setFocus(Math.max(0, spaces.findIndex((sp) => sp.id === activeId)))
    const close = () => setOpen(false)
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && close()
    window.addEventListener('pointerdown', onDown)
    // A click on the page blurs this window.
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('blur', close)
    }
  }, [open])

  const choose = (id: string) => {
    setOpen(false)
    if (id !== activeId) void api.switchSpace(id)
  }

  return (
    <footer className="spacebar">
      <div className="spacebar-side" />
      <div
        className="space-switch-anchor"
        ref={ref}
        onKeyDown={(e) => {
          if (!open) {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
            setOpen(true)
          } else if (e.key === 'Escape') setOpen(false)
          else if (e.key === 'ArrowDown') setFocus((f) => Math.min(spaces.length - 1, f + 1))
          else if (e.key === 'ArrowUp') setFocus((f) => Math.max(0, f - 1))
          else if (e.key === 'Enter') choose(spaces[focus].id)
          else return
          e.preventDefault()
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setDropTarget(null)
            setOpen(false)
          }
        }}
      >
        {renamingActive ? (
          // Same look as the switcher, but not a button: an input can't live in one.
          <div className="space-switch" data-open>
            <span className="space-glyph" style={{ '--space-h': active.hue } as React.CSSProperties}>
              {spaceLetter(active)}
            </span>
            <SpaceNameInput space={active} className="space-switch-input" onDone={() => setRenamingId(null)} />
          </div>
        ) : (
          <button
            className="space-switch"
            aria-haspopup="listbox"
            aria-expanded={open}
            data-open={open || undefined}
            title={`${active.name}${active.isolated ? '  · separate logins' : ''}  ·  double-click to rename`}
            onClick={() => setOpen((o) => !o)}
            onDoubleClick={() => {
              setOpen(false)
              setRenamingId(active.id)
            }}
            onContextMenu={(e) => {
              e.preventDefault()
              void api.spaceMenu(active.id)
            }}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes(TRAIL_DRAG_TYPE)) return
              e.preventDefault()
              setOpen(true)
            }}
          >
            <span className="space-glyph" style={{ '--space-h': active.hue } as React.CSSProperties}>
              {spaceLetter(active)}
            </span>
            <span className="space-switch-name">{active.name}</span>
            {active.isolated && <LockIcon />}
            <svg className="space-switch-chev" width="10" height="10" viewBox="0 0 10 10" aria-hidden>
              <path d="M2.5 4L5 6.5 7.5 4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}

        <AnimatePresence>
          {open && (
            <motion.div
              className="space-menu"
              role="listbox"
              aria-label="Spaces"
              initial={{ opacity: 0, scale: 0.96, y: 4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.98, y: 2, transition: { duration: 0.12, ease: EASE_OUT } }}
              transition={{ duration: 0.18, ease: EASE_OUT }}
            >
              {spaces.map((sp, i) =>
                renamingId === sp.id && sp.id !== activeId ? (
                  <div key={sp.id} className="space-option" data-focus>
                    <span className="space-glyph" style={{ '--space-h': sp.hue } as React.CSSProperties}>
                      {spaceLetter(sp)}
                    </span>
                    <SpaceNameInput
                      space={sp}
                      className="space-option-input"
                      onDone={() => {
                        setRenamingId(null)
                        setOpen(false)
                      }}
                    />
                  </div>
                ) : (
                  <button
                    key={sp.id}
                    role="option"
                    aria-selected={sp.id === activeId}
                    className="space-option"
                    data-focus={i === focus || undefined}
                    data-drop={dropTarget === sp.id || undefined}
                    onPointerEnter={() => setFocus(i)}
                    onClick={() => choose(sp.id)}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      void api.spaceMenu(sp.id)
                    }}
                    onDragOver={(e) => {
                      if (!e.dataTransfer.types.includes(TRAIL_DRAG_TYPE) || sp.id === activeId) return
                      e.preventDefault()
                      e.dataTransfer.dropEffect = 'move'
                      setDropTarget(sp.id)
                    }}
                    onDrop={(e) => {
                      setDropTarget(null)
                      setOpen(false)
                      const trailId = e.dataTransfer.getData(TRAIL_DRAG_TYPE)
                      if (trailId) void api.moveTrail(trailId, sp.id)
                    }}
                  >
                    <span className="space-glyph" style={{ '--space-h': sp.hue } as React.CSSProperties}>
                      {spaceLetter(sp)}
                    </span>
                    <span className="space-option-name">{sp.name}</span>
                    {sp.isolated && <LockIcon />}
                    <span className="space-option-trail">
                      {sp.id === activeId ? (
                        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                          <path d="M2.5 6.2l2.3 2.3 4.7-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      ) : (
                        i < 9 && <kbd>⌃{i + 1}</kbd>
                      )}
                    </span>
                  </button>
                )
              )}
              <div className="space-menu-sep" />
              <button
                className="space-option space-new"
                onClick={() => {
                  setOpen(false)
                  void api.createSpace()
                }}
              >
                <span className="space-new-icon" aria-hidden>
                  <svg width="10" height="10" viewBox="0 0 14 14">
                    <path d="M7 2.5v9M2.5 7h9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                  </svg>
                </span>
                <span className="space-option-name">New space</span>
                <span className="space-option-trail">
                  <kbd>⌃⌘N</kbd>
                </span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <div className="spacebar-side spacebar-end">{end}</div>
    </footer>
  )
}

function LockIcon() {
  return (
    <svg className="space-lock-icon" width="10" height="10" viewBox="0 0 10 10" aria-label="Separate logins">
      <rect x="2" y="4.5" width="6" height="4.5" rx="1.2" fill="currentColor" />
      <path d="M3.4 4.5V3.4a1.6 1.6 0 0 1 3.2 0v1.1" fill="none" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  )
}

/** Inline rename for a space's name, in the switcher or its list row. */
function SpaceNameInput({ space, className, onDone }: { space: Space; className: string; onDone: () => void }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  const commit = (v: string) => {
    onDone()
    if (v.trim() && v.trim() !== space.name) void api.renameSpace(space.id, v.trim())
  }
  return (
    <input
      ref={ref}
      className={`inline-input ${className}`}
      defaultValue={space.name}
      spellCheck={false}
      aria-label="Space name"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') commit(e.currentTarget.value)
        if (e.key === 'Escape') onDone()
      }}
      onBlur={(e) => commit(e.currentTarget.value)}
    />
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
