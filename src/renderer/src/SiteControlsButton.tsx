import {
  IconAdjustments, IconBell, IconCheck, IconChevronDown, IconChevronRight, IconMapPin, IconMicrophone, IconReload, IconVideo,
  type Icon
} from './icons'
import { AnimatePresence, m } from 'motion/react'
import { memo, useEffect, useRef, useState } from 'react'
import type { PermissionDecision, SitePermissionKind } from '../../shared/settings'
import type { SiteControlsState } from '../../shared/types'

const api = window.cooper
const EASE_OUT = [0.23, 1, 0.32, 1] as const

const PERMISSION_ROWS: readonly { kind: SitePermissionKind; label: string; Glyph: Icon }[] = [
  { kind: 'microphone', label: 'Microphone', Glyph: IconMicrophone },
  { kind: 'camera', label: 'Camera', Glyph: IconVideo },
  { kind: 'geolocation', label: 'Location', Glyph: IconMapPin },
  { kind: 'notifications', label: 'Notifications', Glyph: IconBell }
]

const CHOICES: readonly { value: PermissionDecision | null; label: string }[] = [
  { value: null, label: 'Ask' },
  { value: 'allow', label: 'Allow' },
  { value: 'deny', label: 'Block' }
]

/**
 * The sliders button in the footer: shows and updates site permissions for the
 * active http(s) page without reloading it until the user asks.
 */
export const SiteControlsButton = memo(function SiteControlsButton({ activeUrl }: { activeUrl: string }) {
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<SiteControlsState | null>(null)
  const [dirtyOrigin, setDirtyOrigin] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const reqIdRef = useRef(0)
  const originRef = useRef<string | null>(null)

  useEffect(() => {
    const reqId = ++reqIdRef.current
    if (!open) {
      originRef.current = null
      setData(null)
      setDirtyOrigin(null)
      return
    }
    void api.getSiteControls().then((next) => {
      if (reqId !== reqIdRef.current) return
      if (!next) {
        originRef.current = null
        setData(null)
        setDirtyOrigin(null)
        setOpen(false)
        return
      }
      if (originRef.current && originRef.current !== next.origin) {
        setDirtyOrigin(null)
      }
      originRef.current = next.origin
      setData(next)
    })
  }, [open, activeUrl])

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && close()
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close()
      triggerRef.current?.focus()
    }
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', close)
    }
  }, [open])

  const choose = (targetOrigin: string, kind: SitePermissionKind, value: PermissionDecision | null) => {
    if (!data || data.origin !== targetOrigin || originRef.current !== targetOrigin) return
    const current = data.permissions[kind] ?? null
    if (current === value) return
    void api.setSitePermission(targetOrigin, kind, value).then((nextSettings) => {
      if (originRef.current !== targetOrigin) return
      const saved = nextSettings.sitePermissions[targetOrigin]
      setData((prev) =>
        prev && prev.origin === targetOrigin
          ? {
              ...prev,
              permissions: saved ? { ...saved } : {},
              allowNotifications: nextSettings.allowNotifications
            }
          : prev
      )
      setDirtyOrigin(targetOrigin)
    })
  }

  return (
    <div className="site-controls-anchor" ref={ref}>
      <button
        ref={triggerRef}
        type="button"
        className="icon-btn site-controls-btn"
        aria-label="Site controls"
        aria-expanded={open}
        title="Site controls"
        data-open={open || undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <IconAdjustments size={16} aria-hidden />
      </button>
      <AnimatePresence>
        {open && data && (
          <m.section
            className="downloads-pop site-controls-pop"
            aria-label={`Site controls for ${data.host}`}
            initial={{ opacity: 0, transform: 'scale(0.97)' }}
            animate={{ opacity: 1, transform: 'scale(1)' }}
            exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_OUT } }}
            transition={{ duration: 0.16, ease: EASE_OUT }}
          >
            <header className="downloads-head site-controls-head">
              <h2 title={data.host}>{data.host}</h2>
            </header>
            {PERMISSION_ROWS.map(({ kind, label, Glyph }, i) => (
              <div key={kind} className="site-controls-row">
                <Glyph size={16} aria-hidden />
                <span>{label}</span>
                {kind === 'notifications' && !data.allowNotifications ? (
                  <span className="site-controls-off" title="Notifications are off in Settings">Off</span>
                ) : (
                  <PermissionChoice
                    label={label}
                    value={data.permissions[kind] ?? null}
                    up={i > 1}
                    onChange={(value) => choose(data.origin, kind, value)}
                  />
                )}
              </div>
            ))}
            {dirtyOrigin === data.origin ? (
              <button
                type="button"
                className="row downloads-all site-controls-reload"
                onClick={() => {
                  setDirtyOrigin(null)
                  setOpen(false)
                  void api.reload()
                }}
              >
                <span>Reload to apply</span>
                <IconReload size={14} aria-hidden />
              </button>
            ) : (
              <button
                type="button"
                className="row downloads-all"
                onClick={() => {
                  setOpen(false)
                  void api.openSettings('privacy', { group: 'Site permissions' })
                }}
              >
                <span>All site permissions</span>
                <IconChevronRight size={14} aria-hidden />
              </button>
            )}
          </m.section>
        )}
      </AnimatePresence>
    </div>
  )
})

/** A permission's current answer, changed from a small menu that opens over the popover. */
function PermissionChoice({ label, value, up, onChange }: {
  label: string
  value: PermissionDecision | null
  up: boolean
  onChange: (value: PermissionDecision | null) => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const current = CHOICES.find((choice) => choice.value === value)!.label

  useEffect(() => {
    if (!open) return
    ref.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    window.addEventListener('pointerdown', onDown)
    return () => window.removeEventListener('pointerdown', onDown)
  }, [open])

  const close = () => {
    setOpen(false)
    triggerRef.current?.focus()
  }

  return (
    <div
      className="site-controls-choice"
      ref={ref}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
      onKeyDown={(e) => {
        if (!open) return
        if (e.key === 'Escape') {
          // Only the menu closes; the popover stays.
          e.stopPropagation()
          close()
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
          const at = items.indexOf(document.activeElement as HTMLElement)
          items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus()
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="site-controls-value"
        data-set={value !== null || undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${label}: ${current}`}
        onClick={() => setOpen((o) => !o)}
      >
        {current}
        <IconChevronDown size={12} aria-hidden />
      </button>
      {open && (
        <div className="settings-menu site-controls-menu" role="menu" aria-label={label} data-up={up || undefined}>
          {CHOICES.map((choice) => (
            <button
              key={choice.label}
              type="button"
              role="menuitemradio"
              aria-checked={choice.value === value}
              className="settings-menu-item"
              onClick={() => {
                onChange(choice.value)
                close()
              }}
            >
              {choice.label}
              {choice.value === value && <IconCheck size={14} aria-hidden />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
