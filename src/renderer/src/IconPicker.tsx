import {
  IconBoltFilled,
  IconBookFilled,
  IconBookmarkFilled,
  IconBriefcaseFilled,
  IconCompassFilled,
  IconFlameFilled,
  IconFolderFilled,
  IconFolderOpenFilled,
  IconHomeFilled,
  IconPaletteFilled,
  IconSparklesFilled,
  IconStarFilled,
  IconTerminal2Filled
} from '@tabler/icons-react'
import { AnimatePresence, m } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const EASE_OUT = [0.23, 1, 0.32, 1] as const

const ICONS = [
  { id: '', label: 'Folder', Icon: IconFolderFilled },
  { id: 'icon:home', label: 'Home', Icon: IconHomeFilled },
  { id: 'icon:briefcase', label: 'Work', Icon: IconBriefcaseFilled },
  { id: 'icon:code', label: 'Code', Icon: IconTerminal2Filled },
  { id: 'icon:book', label: 'Reading', Icon: IconBookFilled },
  { id: 'icon:palette', label: 'Design', Icon: IconPaletteFilled },
  { id: 'icon:sparkles', label: 'Ideas', Icon: IconSparklesFilled },
  { id: 'icon:compass', label: 'Explore', Icon: IconCompassFilled },
  { id: 'icon:star', label: 'Favorites', Icon: IconStarFilled },
  { id: 'icon:bolt', label: 'Focus', Icon: IconBoltFilled },
  { id: 'icon:bookmark', label: 'Saved', Icon: IconBookmarkFilled },
  { id: 'icon:flame', label: 'Active', Icon: IconFlameFilled }
] as const

const EMOJIS = [
  '🗂️', '💼', '🎨', '💻', '📚', '🔬',
  '✍️', '🎵', '🏠', '🌿', '⚡️', '🧠',
  '🚀', '🎯', '🛒', '✈️', '💬', '🧪',
  '⭐️', '🔥', '📷', '🎮', '💡', '📌'
]

/** A folder's icon: its own pick, or the folder itself (open while expanded). */
export function FolderGlyph({ icon, open = false }: { icon: string; open?: boolean }) {
  const builtIn = icon ? ICONS.find((x) => x.id === icon) : undefined
  if (builtIn) {
    const Glyph = builtIn.Icon
    return <Glyph size={15} aria-hidden />
  }
  if (icon && !icon.startsWith('icon:')) {
    return (
      <span className="icon-emoji" aria-hidden>
        {icon}
      </span>
    )
  }
  return open ? <IconFolderOpenFilled size={15} aria-hidden /> : <IconFolderFilled size={15} aria-hidden />
}

const ICON_PICKER_WIDTH = 224
const ICON_PICKER_ESTIMATED_HEIGHT = 276

export interface IconPickerRect {
  left: number
  right: number
  top: number
  bottom: number
  width: number
}

export interface IconPickerBounds {
  left: number
  right: number
  top: number
  bottom: number
}

export interface IconPickerPlacement {
  top: number
  left: number
  width: number
  above: boolean
  originX: number
}

/**
 * Places the icon picker inside the visible sidebar bounds so it never slides
 * underneath the browser page view sitting to the sidebar's right.
 */
export function computeIconPickerPlacement(
  btn: IconPickerRect,
  bounds: IconPickerBounds,
  measuredHeight?: number
): IconPickerPlacement {
  const pad = 8
  const gap = 6
  const availW = Math.max(0, Math.floor(bounds.right - bounds.left - pad * 2))
  const width = availW > 0 ? Math.min(ICON_PICKER_WIDTH, availW) : ICON_PICKER_WIDTH
  const minLeft = bounds.left + pad
  const maxLeft = Math.max(minLeft, bounds.right - pad - width)
  const left = Math.round(Math.max(minLeft, Math.min(btn.left - 8, maxLeft)))
  const popH = measuredHeight && measuredHeight > 0 ? measuredHeight : ICON_PICKER_ESTIMATED_HEIGHT
  const minTop = bounds.top + pad
  const maxBottom = bounds.bottom - pad
  const above = btn.bottom + gap + popH > maxBottom && btn.top - gap - popH >= minTop
  const top = Math.round(
    above
      ? Math.max(minTop, btn.top - popH - gap)
      : Math.max(minTop, Math.min(maxBottom - popH, btn.bottom + gap))
  )
  const originX = Math.max(12, Math.min(width - 12, Math.round(btn.left + btn.width / 2 - left)))
  return { top, left, width, above, originX }
}

/**
 * A folder's clickable icon: opens a raised borderless popover to pick a
 * built-in icon or any emoji, rendered in a portal so scroll containers never
 * clip it while still staying inside the sidebar bounds above the page edge.
 */
export function FolderIconButton({
  icon,
  folderOpen,
  open,
  onOpenChange,
  onPick
}: {
  icon: string
  /** Whether the folder itself is expanded, for the default open/closed glyph. */
  folderOpen?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  onPick: (icon: string) => void
}) {
  const btnRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<IconPickerPlacement>({
    top: 0,
    left: 8,
    width: ICON_PICKER_WIDTH,
    above: false,
    originX: 24
  })
  const [custom, setCustom] = useState('')

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return
    const btn = btnRef.current
    const sidebar = btn.closest('.sidebar')
    const place = () => {
      const r = btn.getBoundingClientRect()
      const sb = sidebar?.getBoundingClientRect()
      const bounds: IconPickerBounds = sb
        ? { left: sb.left, right: sb.right, top: sb.top, bottom: sb.bottom }
        : { left: 0, right: window.innerWidth, top: 0, bottom: window.innerHeight }
      const next = computeIconPickerPlacement(r, bounds, popRef.current?.offsetHeight)
      setPos((prev) =>
        prev.top === next.top &&
        prev.left === next.left &&
        prev.width === next.width &&
        prev.above === next.above &&
        prev.originX === next.originX
          ? prev
          : next
      )
    }
    place()
    setCustom('')
    const ro = new ResizeObserver(place)
    if (sidebar) ro.observe(sidebar)
    if (popRef.current) ro.observe(popRef.current)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('resize', place)
      ro.disconnect()
    }
  }, [open])

  const onOpenChangeRef = useRef(onOpenChange)
  onOpenChangeRef.current = onOpenChange
  const [everOpened, setEverOpened] = useState(open)
  if (open && !everOpened) setEverOpened(true)

  useEffect(() => {
    if (!open) return
    const close = () => onOpenChangeRef.current(false)
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (btnRef.current?.contains(t) || popRef.current?.contains(t)) return
      close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close()
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', close)
    }
  }, [open])

  const pick = (val: string) => {
    onOpenChange(false)
    onPick(val)
  }

  return (
    <>
      <button
        ref={btnRef}
        className="favicon-btn folder-icon-btn"
        aria-label="Choose folder icon"
        aria-expanded={open}
        title="Click to choose icon or emoji"
        onClick={(e) => {
          e.stopPropagation()
          onOpenChange(!open)
        }}
      >
        <FolderGlyph icon={icon} open={folderOpen} />
      </button>
      {everOpened &&
        createPortal(
          <AnimatePresence>
            {open && (
              <m.div
                ref={popRef}
                className="icon-picker-pop"
                role="dialog"
                aria-label="Choose folder icon"
                style={{
                  top: pos.top,
                  left: pos.left,
                  width: pos.width,
                  transformOrigin: `${pos.originX}px ${pos.above ? 'bottom' : 'top'}`
                }}
                initial={{ opacity: 0, transform: 'scale(0.97)' }}
                animate={{ opacity: 1, transform: 'scale(1)' }}
                exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_OUT } }}
                transition={{ duration: 0.16, ease: EASE_OUT }}
                onClick={(e) => e.stopPropagation()}
              >
              <div className="icon-picker-label">Icons</div>
              <div className="icon-picker-grid">
                {ICONS.map(({ id, label, Icon }) => {
                  const selected = icon === id || (!icon && id === '')
                  return (
                    <button
                      key={id || 'folder'}
                      className="icon-picker-cell"
                      aria-label={label}
                      title={label}
                      data-selected={selected || undefined}
                      onClick={() => pick(id)}
                    >
                      <Icon size={15} aria-hidden />
                    </button>
                  )
                })}
              </div>
              <div className="icon-picker-label">Emoji</div>
              <div className="icon-picker-grid">
                {EMOJIS.map((em) => (
                  <button
                    key={em}
                    className="icon-picker-cell icon-picker-emoji"
                    aria-label={em}
                    data-selected={icon === em || undefined}
                    onClick={() => pick(em)}
                  >
                    {em}
                  </button>
                ))}
              </div>
              <input
                className="icon-picker-input"
                placeholder="Type or paste any emoji…"
                value={custom}
                spellCheck={false}
                onChange={(e) => {
                  const v = e.target.value.trim()
                  setCustom(e.target.value)
                  if (v) {
                    const first = [...new Intl.Segmenter().segment(v)][0]?.segment
                    if (first) pick(first)
                  }
                }}
              />
              </m.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  )
}
