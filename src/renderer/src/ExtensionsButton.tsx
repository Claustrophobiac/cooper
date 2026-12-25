import { IconChevronRight, IconPuzzle } from './icons'
import { AnimatePresence, m } from 'motion/react'
import { memo, useEffect, useRef, useState } from 'react'
import type { ExtensionInfo } from '../../shared/types'

const api = window.cooper
const EASE_OUT = [0.23, 1, 0.32, 1] as const

/** What electron-chrome-extensions puts on `window.browserAction` in the sidebar. */
interface ActionInfo {
  id: string
  title?: string
  iconModified?: number
}
interface ActionState {
  activeTabId?: number
  actions: ActionInfo[]
}
interface BrowserActionApi {
  getState(partition: string): Promise<ActionState>
  activate(
    partition: string,
    details: {
      eventType: string
      extensionId: string
      tabId?: number
      alignment?: string
      anchorRect: { x: number; y: number; width: number; height: number }
    }
  ): Promise<void>
  addEventListener(name: 'update', listener: (state: ActionState) => void): void
  removeEventListener(name: 'update', listener: (state: ActionState) => void): void
}
const browserAction = (window as unknown as { browserAction?: BrowserActionApi }).browserAction

const DEFAULT_PARTITION = '_self'

/**
 * The puzzle button in the footer: lists the installed extensions above it.
 * Clicking one runs it (opens its popup by the footer button); closes on Esc or a click
 * anywhere else.
 */
export const ExtensionsButton = memo(function ExtensionsButton({ partition }: { partition?: string }) {
  const [open, setOpen] = useState(false)
  const [exts, setExts] = useState<ExtensionInfo[]>([])
  const [state, setState] = useState<ActionState>({ actions: [] })
  const [iconKey, setIconKey] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  const part = partition ?? DEFAULT_PARTITION

  useEffect(() => {
    if (!open) return
    void api.extensionIconKey().then(setIconKey)
    void api.listExtensions().then((list) => setExts(list.filter((e) => !e.error)))
    if (!browserAction) return
    const onUpdate = (s: ActionState) => setState(s)
    browserAction.addEventListener('update', onUpdate)
    void browserAction.getState(part).then(setState)
    return () => browserAction.removeEventListener('update', onUpdate)
  }, [open, part])

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && close()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', close)
    }
  }, [open])

  const actions = new Map(state.actions.map((a) => [a.id, a]))

  const run = (id: string, current: ActionState) => {
    setOpen(false)
    if (!browserAction || !current.actions.some((action) => action.id === id)) {
      void api.openSettings('extensions')
      return
    }
    // The clicked tile disappears with the menu. Keep the same anchor for
    // every extension, including actions launched from the palette.
    const r = ref.current?.querySelector('button')?.getBoundingClientRect()
    if (!r) return
    void browserAction.activate(part, {
      eventType: 'click',
      extensionId: id,
      tabId: current.activeTabId,
      alignment: 'top right',
      anchorRect: { x: r.left, y: r.top, width: r.width, height: r.height }
    })
  }

  useEffect(() => {
    // The palette closes before dispatch. Anchor the popup to the footer button.
    return api?.onCommand(async (cmd) => {
      if (cmd.type !== 'activate-extension') return
      const current = await browserAction?.getState(part).catch(() => undefined)
      if (ref.current) run(cmd.id, current ?? { actions: [] })
    })
  }, [part])

  const iconUrl = (id: string) => {
    const a = actions.get(id)
    const q = new URLSearchParams({ tabId: String(state.activeTabId ?? -1), partition: part, key: iconKey })
    if (a?.iconModified) q.append('t', String(a.iconModified))
    return `crx://extension-icon/${id}/32/2?${q}`
  }

  return (
    <div className="ext-anchor" ref={ref}>
      <button
        className="icon-btn ext-btn"
        aria-label="Extensions"
        aria-expanded={open}
        title="Extensions"
        data-open={open || undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <IconPuzzle size={16} aria-hidden />
      </button>
      <AnimatePresence>
        {open && (
          <m.section
            className="downloads-pop ext-pop"
            aria-label="Extensions"
            initial={{ opacity: 0, transform: 'scale(0.97)' }}
            animate={{ opacity: 1, transform: 'scale(1)' }}
            exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_OUT } }}
            transition={{ duration: 0.16, ease: EASE_OUT }}
          >
            <header className="downloads-head">
              <h2>Extensions</h2>
              {exts.length > 0 && <span className="downloads-count">{exts.length}</span>}
            </header>
            {exts.length === 0 && (
              <p className="downloads-empty">
                <span className="download-glyph" aria-hidden>
                  <IconPuzzle size={16} />
                </span>
                No extensions yet
              </p>
            )}
            <div className="downloads-list ext-grid">
              {exts.map((ext) => (
                <button
                  key={ext.id}
                  className="row ext-tile"
                  aria-label={label(ext)}
                  title={actions.has(ext.id) ? `${label(ext)} ${ext.version}` : `${label(ext)} — no button to show`}
                  onClick={() => run(ext.id, state)}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    setOpen(false)
                    void api.extensionMenu(ext.id, part)
                  }}
                >
                  <ExtIcon src={iconUrl(ext.id)} name={ext.name} />
                </button>
              ))}
            </div>
            <button
              className="row downloads-all"
              onClick={() => {
                setOpen(false)
                void api.openSettings('extensions')
              }}
            >
              <span>Manage extensions</span>
              <IconChevronRight size={14} aria-hidden />
            </button>
          </m.section>
        )}
      </AnimatePresence>
    </div>
  )
})

const label = (ext: ExtensionInfo) => ext.name.trim() || 'Unnamed extension'

/** First user-perceived character, so an emoji or a combined letter stays whole. */
const firstGrapheme = (s: string) => [...new Intl.Segmenter().segment(s.trim())][0]?.segment ?? ''

/** The extension's own icon, or its first letter when it has none (a puzzle piece when it has no name either). */
function ExtIcon({ src, name }: { src: string; name: string }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [src])
  const letter = firstGrapheme(name).toUpperCase()
  return (
    <span className="ext-icon" aria-hidden>
      {!failed ? (
        <img src={src} alt="" onError={() => setFailed(true)} />
      ) : letter ? (
        letter
      ) : (
        <IconPuzzle size={14} />
      )}
    </span>
  )
}
