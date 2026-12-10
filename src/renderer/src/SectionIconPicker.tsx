import {
  IconBoltFilled,
  IconBookFilled,
  IconBookmarkFilled,
  IconBriefcaseFilled,
  IconCompassFilled,
  IconFlameFilled,
  IconHomeFilled,
  IconPaletteFilled,
  IconSparklesFilled,
  IconStackFilled,
  IconStarFilled,
  IconTerminal2Filled
} from '@tabler/icons-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const api = window.cooper
const EASE_OUT = [0.23, 1, 0.32, 1] as const

const ICONS = [
  { id: '', label: 'Stack', Icon: IconStackFilled },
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

export function SectionGlyph({ icon }: { icon: string }) {
  // 'icon:archive' is the old default; it shows as the stack now too.
  if (!icon || icon === 'icon:archive') return <IconStackFilled size={15} aria-hidden />
  const builtIn = ICONS.find((x) => x.id === icon)
  if (builtIn) {
    const Glyph = builtIn.Icon
    return <Glyph size={15} aria-hidden />
  }
  return (
    <span className="section-emoji" aria-hidden>
      {icon}
    </span>
  )
}

/**
 * Clickable Space icon (a stack by default): opens a raised borderless popover
 * to pick a built-in icon or any emoji, rendered in a portal so it never clips.
 */
export function SectionIconButton({
  sectionId,
  icon,
  open,
  onOpenChange,
  onPick,
  className = 'favicon-btn section-icon-btn'
}: {
  sectionId?: string
  icon: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onPick?: (icon: string) => void
  className?: string
}) {
  const btnRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number; above: boolean }>({ top: 0, left: 8, above: false })
  const [custom, setCustom] = useState('')

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return
    const r = btnRef.current.getBoundingClientRect()
    const popW = 224
    const popH = 216
    const above = r.bottom + popH + 12 > window.innerHeight && r.top > popH + 12
    const top = above ? Math.max(8, r.top - popH - 6) : Math.min(window.innerHeight - popH - 8, r.bottom + 6)
    const left = Math.max(8, Math.min(r.left - 8, window.innerWidth - popW - 8))
    setPos({ top, left, above })
    setCustom('')
  }, [open])

  useEffect(() => {
    if (!open) return
    const close = () => onOpenChange(false)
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
  }, [open, onOpenChange])

  const pick = (val: string) => {
    onOpenChange(false)
    if (onPick) onPick(val)
    else if (sectionId) void api.setSectionIcon(sectionId, val)
  }

  return (
    <>
      <button
        ref={btnRef}
        className={className}
        aria-label="Choose space icon"
        aria-expanded={open}
        title="Click to choose icon or emoji"
        onClick={(e) => {
          e.stopPropagation()
          onOpenChange(!open)
        }}
      >
        <SectionGlyph icon={icon} />
      </button>
      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              ref={popRef}
              className="icon-picker-pop"
              role="dialog"
              aria-label="Choose space icon"
              style={{
                top: pos.top,
                left: pos.left,
                transformOrigin: pos.above ? '24px bottom' : '24px top'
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
                      key={id || 'archive'}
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
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  )
}
