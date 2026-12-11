import { IconCheck, IconChevronDown, IconLockFilled, IconPlus, IconSettingsFilled } from '@tabler/icons-react'
import { AnimatePresence, m } from 'motion/react'
import { memo, useEffect, useRef, useState, type ReactNode, type WheelEvent } from 'react'
import { isMac } from '../../shared/platform'
import { shortcutHint } from '../../shared/shortcuts'
import type { Space } from '../../shared/types'
import { SpaceOrb } from './SpaceOrb'

const api = window.cooper
export const TRAIL_DRAG_TYPE = 'application/x-cooper-trail'
export const FOLDER_DRAG_TYPE = 'application/x-cooper-folder'
export const SECTION_DRAG_TYPE = 'application/x-cooper-section'
export const PIN_DRAG_TYPE = 'application/x-cooper-pin'

const EASE_OUT = [0.23, 1, 0.32, 1] as const

/**
 * The space switcher in the sidebar's top bar, right of the window buttons:
 * the active space's name; its list drops down below it. Dragging a trail
 * onto it opens the list so the trail can be dropped on another space.
 */
export const SpaceSwitcher = memo(function SpaceSwitcher({
  spaces,
  activeId,
  renamingId,
  setRenamingId
}: {
  spaces: Space[]
  activeId: string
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
  // Below the profiles, the list has two more rows: New profile and Profile settings.
  const NEW = spaces.length
  const SETTINGS = spaces.length + 1
  const createProfile = () => {
    setOpen(false)
    void api.createSpace()
  }
  const openProfileSettings = () => {
    setOpen(false)
    void api.openSettings('profiles')
  }
  const activate = (i: number) => {
    if (i === NEW) createProfile()
    else if (i === SETTINGS) openProfileSettings()
    else choose(spaces[i].id)
  }

  return (
      <div
        className="space-switch-anchor"
        ref={ref}
        onKeyDown={(e) => {
          if (!open) {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
            setOpen(true)
          } else if (e.key === 'Escape') setOpen(false)
          else if (e.key === 'ArrowDown') setFocus((f) => Math.min(SETTINGS, f + 1))
          else if (e.key === 'ArrowUp') setFocus((f) => Math.max(0, f - 1))
          else if (e.key === 'Enter') activate(focus)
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
            {!isMac() && <SpaceOrb hue={active.hue} />}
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
              if (
                !e.dataTransfer.types.includes(TRAIL_DRAG_TYPE) &&
                !e.dataTransfer.types.includes(FOLDER_DRAG_TYPE) &&
                !e.dataTransfer.types.includes(SECTION_DRAG_TYPE) &&
                !e.dataTransfer.types.includes(PIN_DRAG_TYPE)
              )
                return
              e.preventDefault()
              setOpen(true)
            }}
          >
            {!isMac() && <SpaceOrb hue={active.hue} />}
            <span className="space-switch-name">{active.name}</span>
            {active.isolated && <LockIcon />}
            <IconChevronDown className="space-switch-chev" size={12} stroke={2} aria-hidden />
          </button>
        )}

        <AnimatePresence>
          {open && (
            <m.div
              className="space-menu"
              role="listbox"
              aria-label="Profiles"
              initial={{ opacity: 0, transform: 'scale(0.97)' }}
              animate={{ opacity: 1, transform: 'scale(1)' }}
              exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_OUT } }}
              transition={{ duration: 0.16, ease: EASE_OUT }}
            >
              {spaces.map((sp, i) =>
                renamingId === sp.id && sp.id !== activeId ? (
                  <div key={sp.id} className="space-option" data-focus>
                    <SpaceOrb hue={sp.hue} />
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
                      const ok =
                        e.dataTransfer.types.includes(TRAIL_DRAG_TYPE) ||
                        e.dataTransfer.types.includes(FOLDER_DRAG_TYPE) ||
                        e.dataTransfer.types.includes(SECTION_DRAG_TYPE) ||
                        e.dataTransfer.types.includes(PIN_DRAG_TYPE)
                      if (!ok || sp.id === activeId) return
                      e.preventDefault()
                      e.dataTransfer.dropEffect = 'move'
                      setDropTarget(sp.id)
                    }}
                    onDrop={(e) => {
                      setDropTarget(null)
                      setOpen(false)
                      const pinId = e.dataTransfer.getData(PIN_DRAG_TYPE)
                      if (pinId) return void api.movePin(pinId, sp.id)
                      const sectionId = e.dataTransfer.getData(SECTION_DRAG_TYPE)
                      if (sectionId) return void api.moveSection(sectionId, sp.id)
                      const folderId = e.dataTransfer.getData(FOLDER_DRAG_TYPE)
                      if (folderId) return void api.moveFolder(folderId, sp.id)
                      const trailId = e.dataTransfer.getData(TRAIL_DRAG_TYPE)
                      if (trailId) void api.moveTrail(trailId, sp.id)
                    }}
                  >
                    <SpaceOrb hue={sp.hue} />
                    <span className="space-option-name">{sp.name}</span>
                    {sp.isolated && <LockIcon />}
                    <span className="space-option-trail">
                      {sp.id === activeId ? (
                        <IconCheck size={14} stroke={2} aria-hidden />
                      ) : (
                        i < 9 && <kbd>{isMac() ? `⌃${i + 1}` : `Ctrl+${i + 1}`}</kbd>
                      )}
                    </span>
                  </button>
                )
              )}
              <div className="space-menu-sep" />
              <button
                className="space-option space-new"
                data-focus={focus === NEW || undefined}
                onPointerEnter={() => setFocus(NEW)}
                onClick={createProfile}
              >
                <span className="space-new-icon" aria-hidden>
                  <IconPlus size={12} stroke={2} />
                </span>
                <span className="space-option-name">New profile</span>
                <span className="space-option-trail">
                  <kbd>{shortcutHint('newProfile')}</kbd>
                </span>
              </button>
              <button
                className="space-option space-new"
                data-focus={focus === SETTINGS || undefined}
                onPointerEnter={() => setFocus(SETTINGS)}
                onClick={openProfileSettings}
              >
                <span className="space-new-icon" aria-hidden>
                  <IconSettingsFilled size={13} />
                </span>
                <span className="space-option-name">Profile settings</span>
                <span className="space-option-trail" />
              </button>
            </m.div>
          )}
        </AnimatePresence>
      </div>
  )
})

function LockIcon() {
  return <IconLockFilled className="space-lock-icon" size={12} aria-label="Separate logins" />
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
      aria-label="Profile name"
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
export function SpaceSlide({
  spaceKey,
  dir,
  snappy = false,
  children
}: {
  spaceKey: string
  dir: number
  snappy?: boolean
  children: ReactNode
}) {
  const dist = snappy ? 20 : 48
  return (
    <m.div
      key={spaceKey}
      className="space-slide"
      custom={dir}
      variants={{
        enter: (d: number) => ({ x: d * dist, opacity: 0 }),
        center: { x: 0, opacity: 1 },
        exit: (d: number) => ({ x: d * -dist, opacity: 0 })
      }}
      initial="enter"
      animate="center"
      exit="exit"
      transition={{ duration: snappy ? 0.11 : 0.24, ease: [0.23, 1, 0.32, 1] }}
    >
      {children}
    </m.div>
  )
}
