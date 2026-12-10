import { IconChevronDown, IconChevronLeft, IconChevronRight, IconLayoutSidebar, IconPlus, IconReload, IconSearch, IconVolume, IconVolumeOff, IconWorld, IconX } from '@tabler/icons-react'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { PeekBackdrop, SearchHit, Snapshot, Suggestions, TrailNode, TrailWithNodes } from '../../shared/types'
import { dateBucket } from '../../shared/dates'
import { SIDEBAR_MAX, SIDEBAR_MIN } from '../../shared/settings'
import { resolveInput, siteLabel } from '../../shared/url'
import { DownloadsButton } from './Downloads'
import { SpaceSlide, SpaceSwitcher, TRAIL_DRAG_TYPE, useSpaceSwipe } from './Spaces'

/** Must match main's PEEK_W / PEEK_MARGIN. */
const PEEK_W = 260
const PEEK_MARGIN = 8

const api = window.cooper
const ease = [0.23, 1, 0.32, 1] as const
const rowMotion = {
  initial: { opacity: 0, height: 0 },
  animate: { opacity: 1, height: 'auto' },
  exit: { opacity: 0, height: 0 },
  transition: { duration: 0.2, ease }
}

type Editing = { kind: 'rename'; trailId: string } | { kind: 'node'; nodeId: string }

export function App() {
  const [s, setS] = useState<Snapshot | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [renamingSpace, setRenamingSpace] = useState<string | null>(null)
  const [dropOnList, setDropOnList] = useState(false)
  // The sidebar edge mid-drag: its (rubber-banded) width, and whether letting go hides it.
  const [edgeDrag, setEdgeDrag] = useState<EdgeDrag | null>(null)
  // However a drag ends (dropped on a page, cancelled), the list hint goes.
  useEffect(() => {
    const off = () => setDropOnList(false)
    window.addEventListener('dragend', off, true)
    window.addEventListener('drop', off, true)
    return () => {
      window.removeEventListener('dragend', off, true)
      window.removeEventListener('drop', off, true)
    }
  }, [])
  const [toast, setToast] = useState<{ label: string; key: number; undo: boolean } | null>(null)
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [folded, setFolded] = useState<Set<string>>(new Set())

  useEffect(() => {
    void api.ready().then(setS)
    const offState = api.onState(setS)
    const offCmd = api.onCommand((c) => {
      if (c.type === 'edit-node') setEditing({ kind: 'node', nodeId: c.nodeId })
      if (c.type === 'closed') setToast({ label: `Closed “${c.label || 'page'}”`, key: Date.now(), undo: true })
      if (c.type === 'toast') setToast({ label: c.label, key: Date.now(), undo: false })
      if (c.type === 'rename-space') setRenamingSpace(c.spaceId)
    })
    return () => {
      offState()
      offCmd()
    }
  }, [])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 4000)
    return () => clearTimeout(t)
  }, [toast])

  // Slide direction follows the order of spaces in the bar.
  const spaceIndex = s ? s.spaces.findIndex((sp) => sp.id === s.activeSpaceId) : 0
  const prevIndex = useRef(spaceIndex)
  const dir = spaceIndex >= prevIndex.current ? 1 : -1
  useEffect(() => {
    prevIndex.current = spaceIndex
  }, [spaceIndex])

  const activeSpace = s?.spaces.find((sp) => sp.id === s.activeSpaceId)
  const actionPartition = activeSpace?.isolated ? `persist:space-${activeSpace.id}` : undefined

  // The window's own background shows in the page's margins whenever the
  // sidebar view doesn't cover the window (while it floats): keep it the
  // sidebar's color, for this space and the current light/dark theme.
  useEffect(() => {
    if (!activeSpace) return
    const sync = () => {
      const probe = document.createElement('div')
      probe.style.color = 'color-mix(in oklab, var(--bg), var(--bg-deep))'
      document.body.append(probe)
      const color = getComputedStyle(probe).color
      probe.remove()
      const ctx = document.createElement('canvas').getContext('2d')
      if (!ctx) return
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
      api.setWindowColor('#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join(''))
    }
    sync()
    const dark = matchMedia('(prefers-color-scheme: dark)')
    dark.addEventListener('change', sync)
    return () => dark.removeEventListener('change', sync)
  }, [activeSpace?.hue])

  // The whole sidebar is tinted by the active space's hue.
  useLayoutEffect(() => {
    if (activeSpace) document.documentElement.style.setProperty('--h', String(activeSpace.hue))
  }, [activeSpace?.hue])

  const onWheel = useSpaceSwipe((d) => {
    if (!s) return
    const next = s.spaces[spaceIndex + d]
    if (next) void api.switchSpace(next.id)
  })

  // Peek mode paints the sidebar as a floating card; the body goes see-through.
  // 'pre': painted at its starting point while still under the page; 'open':
  // lifted over the page and sliding in; 'closing': sliding out before main
  // drops it back under.
  const [peekPhase, setPeekPhase] = useState<'pre' | 'open' | 'closing'>('pre')
  const [backdrop, setBackdrop] = useState<PeekBackdrop | null>(null)
  useLayoutEffect(() => {
    const root = document.documentElement
    if (s?.peeking) root.setAttribute('data-peek', peekPhase)
    else root.removeAttribute('data-peek')
  }, [s?.peeking, peekPhase])
  useEffect(() => {
    if (!s?.peeking) {
      setPeekPhase('pre')
      setBackdrop(null)
      return
    }
    let live = true
    void (async () => {
      const shot = await api.peekBackdrop()
      if (!live) return
      if (shot) {
        // Decoded before the card is lifted, so it never pops in.
        const img = new Image()
        img.src = shot.url
        await img.decode().catch(() => {})
        if (!live) return
        setBackdrop(shot)
      }
      // Two frames: the starting state is on screen in this view. (rAF can
      // stall while the view is covered, so a timer backs it up.)
      await new Promise((r) => {
        requestAnimationFrame(() => requestAnimationFrame(r))
        setTimeout(r, 50)
      })
      if (!live) return
      await api.raisePeek()
      if (live) setPeekPhase('open')
    })()
    return () => {
      live = false
    }
  }, [s?.peeking])

  // While peeking this view is just the card and its margins: being anywhere
  // in it (the pointer starts in the left margin) counts as being on the card.
  const peekHover = useRef({ keep: () => {}, end: () => {} })
  useEffect(() => {
    if (!s?.peeking) return
    const root = document.documentElement
    const enter = () => peekHover.current.keep()
    const leave = () => peekHover.current.end()
    root.addEventListener('mouseenter', enter)
    root.addEventListener('mouseleave', leave)
    return () => {
      root.removeEventListener('mouseenter', enter)
      root.removeEventListener('mouseleave', leave)
    }
  }, [s?.peeking])

  // With the sidebar hidden, its contents go invisible: wait out the page's
  // slide over them when hiding, but drop them at once after a peek.
  const [contentsHidden, setContentsHidden] = useState(false)
  const wasShown = useRef(true)
  useLayoutEffect(() => {
    if (!s) return
    const shown = s.sidebarVisible || s.peeking
    const slidingShut = wasShown.current
    wasShown.current = s.sidebarVisible
    if (shown) return setContentsHidden(false)
    if (!slidingShut) return setContentsHidden(true)
    const t = setTimeout(() => setContentsHidden(true), 240)
    return () => clearTimeout(t)
  }, [s?.sidebarVisible, s?.peeking])

  if (!s || !activeSpace) return null

  const clearPeekTimer = () => {
    if (peekTimer.current) clearTimeout(peekTimer.current)
    peekTimer.current = null
  }
  // Brushing the edge on the way to the back button shouldn't pop the card:
  // the pointer has to rest there a beat.
  const startPeekSoon = () => {
    clearPeekTimer()
    peekTimer.current = setTimeout(() => api.peekSidebar(true), 90)
  }
  // Leaving the card: a grace period, then slide out, then drop it.
  const endPeekSoon = () => {
    clearPeekTimer()
    peekTimer.current = setTimeout(() => {
      // An open menu or popover inside the card keeps it out.
      if (document.querySelector('.space-menu, .downloads-pop')) return endPeekSoon()
      setPeekPhase('closing')
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
      peekTimer.current = setTimeout(() => api.peekSidebar(false), reduce ? 0 : 160)
    }, 300)
  }
  const keepPeek = () => {
    clearPeekTimer()
    setPeekPhase((p) => (p === 'closing' ? 'open' : p))
  }

  peekHover.current = { keep: keepPeek, end: endPeekSoon }

  const sidebarW = s.peeking ? PEEK_W : (edgeDrag?.width ?? s.sidebarWidth)

  const ctx: TreeCtx = {
    s,
    editing,
    setEditing,
    folded,
    toggleFold: (id) =>
      setFolded((prev) => {
        const next = new Set(prev)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      })
  }

  // The page on screen was unloaded (middle-click): the page area is empty.
  const parkedNode =
    s.currentNodeId && !s.liveNodeIds.includes(s.currentNodeId)
      ? s.trails.flatMap((t) => t.nodes).find((n) => n.id === s.currentNodeId)
      : undefined

  return (
    <MotionConfig reducedMotion="user">
      <SwipePeek />
      {parkedNode && (
        <div className="parked-page" style={{ left: s.sidebarVisible ? s.sidebarWidth : 0 }}>
          <Favicon src={parkedNode.favicon} url={parkedNode.url} loading={false} />
          <p className="parked-title">{pageLabel(parkedNode.title, parkedNode.url)}</p>
          <p className="parked-note">Unloaded to save memory</p>
          <button className="parked-reload" onClick={() => api.selectNode(parkedNode.id)}>
            Reload page
          </button>
        </div>
      )}
      {!s.sidebarVisible && !s.peeking && (
        <div className="peek-strip" aria-hidden onMouseEnter={startPeekSoon} onMouseLeave={clearPeekTimer} />
      )}
      <div
        className="sidebar"
        style={{ width: sidebarW, '--sidebar-w': `${sidebarW}px` } as React.CSSProperties}
        data-collapsing={edgeDrag?.collapsing || undefined}
        data-hidden={!s.sidebarVisible || undefined}
        data-contents-hidden={contentsHidden || undefined}
      >
        {s.peeking && backdrop && (
          // The page behind the card, blurred: positioned in window space
          // (the card's corner sits at PEEK_MARGIN, PEEK_MARGIN).
          <img
            className="peek-backdrop"
            src={backdrop.url}
            alt=""
            style={{
              left: backdrop.x - PEEK_MARGIN,
              top: backdrop.y - PEEK_MARGIN,
              width: backdrop.width,
              height: backdrop.height
            }}
          />
        )}
        {s.sidebarVisible && <ResizeHandle width={s.sidebarWidth} onDrag={setEdgeDrag} />}
        <header className="topbar">
          <SpaceSwitcher
            spaces={s.spaces}
            activeId={activeSpace.id}
            renamingId={renamingSpace}
            setRenamingId={setRenamingSpace}
          />
          <span className="topbar-spacer" />
          <browser-action-list
            key={actionPartition ?? 'default'}
            className="extension-actions"
            alignment="bottom right"
            partition={actionPartition}
          />
          <IconButton label="New trail (⌘T)" onClick={() => api.newTrail()}>
            <PlusIcon />
          </IconButton>
          <IconButton label="Toggle sidebar (⌘S)" onClick={() => api.toggleSidebar()}>
            <SidebarIcon />
          </IconButton>
        </header>

        <div className="space-viewport" onWheel={onWheel}>
          <AnimatePresence initial={false} mode="popLayout" custom={dir}>
            <SpaceSlide key={activeSpace.id} spaceKey={activeSpace.id} dir={dir}>
              <nav
                className="trails"
                aria-label={`Trails in ${activeSpace.name}`}
                data-drop={dropOnList ? (draggingNode?.wholeTrail ? 'end' : 'new') : undefined}
                // Dropped below the trails: a trail moves to the end, a page becomes the last trail.
                onDragOver={(e) => {
                  if (!draggingNode) return
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  setDropOnList(true)
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropOnList(false)
                }}
                onDrop={(e) => {
                  setDropOnList(false)
                  if (!draggingNode) return
                  e.preventDefault()
                  if (draggingNode.wholeTrail) void api.reorderTrail(draggingNode.trailId, null)
                  else void api.moveNode(draggingNode.id, null, null)
                  draggingNode = null
                }}
              >
                <AnimatePresence initial={false}>
                  {s.trails.map((trail) => (
                    <motion.div key={trail.id} {...rowMotion} className="trail-wrap">
                      <TrailRow
                        trail={trail}
                        ctx={ctx}
                        // Trails not used today fold down to their top page.
                        autoFold={!usedToday(trail) && trail.id !== s.currentTrailId}
                      />
                    </motion.div>
                  ))}
                </AnimatePresence>
              </nav>
            </SpaceSlide>
          </AnimatePresence>
        </div>

        <footer className="spacebar">
          <DownloadsButton items={s.downloads} />
        </footer>

        <AnimatePresence>
          {toast && (
            <motion.div
              key={toast.key}
              className="toast"
              role="status"
              initial={{ opacity: 0, y: 8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.2, ease }}
            >
              <span className="toast-label">{toast.label}</span>
              {toast.undo && (
                <button
                  className="toast-undo"
                  onClick={() => {
                    setToast(null)
                    void api.undoClose()
                  }}
                >
                  Undo
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  )
}

interface EdgeDrag {
  width: number
  collapsing: boolean
}

/** How far past a limit the edge may stretch, at most. */
const STRETCH = 48
/** Dragging this far below the minimum hides the sidebar on release (matches main). */
const COLLAPSE_PAST = 72

/** Resistance past a limit: follows at first, then stiffens toward STRETCH. */
function rubber(over: number): number {
  return STRETCH * (1 - 1 / ((over * 0.55) / STRETCH + 1))
}

/**
 * Drag the sidebar's right edge to resize it. The edge follows the pointer
 * 1:1 between the limits and stretches with resistance past them; well past
 * the minimum, the sidebar dims to say letting go will hide it. Release
 * settles (main animates the snap-back or the collapse). Double-click resets.
 */
function ResizeHandle({ width, onDrag }: { width: number; onDrag: (d: EdgeDrag | null) => void }) {
  const line = useRef<HTMLSpanElement>(null)
  // The hint waits for the pointer to settle, then rides along with it.
  const tipTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const tipShown = useRef(false)
  const tipY = useRef(0)
  const hideTip = () => {
    if (tipTimer.current) clearTimeout(tipTimer.current)
    tipTimer.current = null
    if (tipShown.current) api.resizeTip(null)
    tipShown.current = false
  }
  useEffect(() => hideTip, [])
  return (
    <div
      className="resize-handle"
      onPointerEnter={(e) => {
        tipY.current = e.clientY
        if (e.buttons) return
        tipTimer.current = setTimeout(() => {
          tipShown.current = true
          api.resizeTip(tipY.current)
        }, 500)
      }}
      onPointerLeave={hideTip}
      onPointerMove={(e) => {
        tipY.current = e.clientY
        if (tipShown.current) api.resizeTip(e.clientY)
        // `translate`, not `transform`: the drag's `scale` would stretch a transform offset too.
        line.current?.style.setProperty('translate', `0 ${e.clientY}px`)
      }}
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuemin={SIDEBAR_MIN}
      aria-valuemax={SIDEBAR_MAX}
      aria-valuenow={width}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        hideTip()
        const startX = e.clientX
        const el = e.currentTarget
        el.setPointerCapture(e.pointerId)
        el.setAttribute('data-dragging', '')
        document.documentElement.setAttribute('data-resizing', '')
        let raw = width
        let moved = false
        const visual = (r: number) =>
          r > SIDEBAR_MAX ? SIDEBAR_MAX + rubber(r - SIDEBAR_MAX) : r < SIDEBAR_MIN ? SIDEBAR_MIN - rubber(SIDEBAR_MIN - r) : r
        const move = (ev: PointerEvent) => {
          // Chromium already delivers pointermove once per frame.
          raw = width + ev.clientX - startX
          moved ||= Math.abs(ev.clientX - startX) > 1
          const w = Math.round(visual(raw))
          onDrag({ width: w, collapsing: raw < SIDEBAR_MIN - COLLAPSE_PAST })
          api.resizeLive(w)
        }
        const up = () => {
          el.removeEventListener('pointermove', move)
          el.removeEventListener('pointerup', up)
          el.removeEventListener('pointercancel', up)
          el.removeAttribute('data-dragging')
          document.documentElement.removeAttribute('data-resizing')
          if (!moved) return onDrag(null)
          const collapsing = raw < SIDEBAR_MIN - COLLAPSE_PAST
          void api.endSidebarResize(raw).then(() =>
            // Stay dimmed while the page slides shut over it.
            collapsing ? setTimeout(() => onDrag(null), 220) : onDrag(null)
          )
        }
        el.addEventListener('pointermove', move)
        el.addEventListener('pointerup', up)
        el.addEventListener('pointercancel', up)
      }}
      onDoubleClick={() => api.setSidebarWidth(280)}
    >
      <span ref={line} className="resize-line" aria-hidden />
    </div>
  )
}

function usedToday(trail: TrailWithNodes): boolean {
  return dateBucket(trail.lastUsedAt, Date.now()) === 'Today'
}

// ── trail & node rows ─────────────────────────────────────────

interface TreeCtx {
  s: Snapshot
  editing: Editing | null
  setEditing: (e: Editing | null) => void
  folded: Set<string>
  toggleFold: (id: string) => void
}

function TrailRow({ trail, ctx, autoFold }: { trail: TrailWithNodes; ctx: TreeCtx; autoFold: boolean }) {
  const { s, setEditing } = ctx
  const byParent = useMemo(() => {
    const m = new Map<string | null, TrailNode[]>()
    for (const n of trail.nodes) m.set(n.parentId, [...(m.get(n.parentId) ?? []), n])
    return m
  }, [trail.nodes])
  const roots = byParent.get(null) ?? []
  const isCurrent = s.currentTrailId === trail.id

  // An empty trail is just an address row; once a page loads, that
  // page *is* the top of the trail.
  if (roots.length === 0) {
    return <NewTrailRow trail={trail} isCurrent={isCurrent} onDone={() => setEditing(null)} />
  }

  return (
    <div className="trail">
      <AnimatePresence initial={false}>
        {roots.map((n) => (
          <motion.div key={n.id} {...rowMotion}>
            <NodeRow node={n} depth={0} byParent={byParent} ctx={ctx} trail={trail} autoFold={autoFold} />
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}

type Suggestion =
  | { kind: 'go'; input: string; isUrl: boolean }
  | { kind: 'search'; input: string }
  | { kind: 'page'; input: string; hit: SearchHit }

/**
 * A new trail's address row. While it has focus, the trails below fade away
 * and their space shows what browsers show under the address bar: the typed
 * text, query completions, and pages you've been to.
 */
function NewTrailRow({ trail, isCurrent, onDone }: { trail: TrailWithNodes; isCurrent: boolean; onDone: () => void }) {
  const [query, setQuery] = useState('')
  const [focused, setFocused] = useState(false)
  const [found, setFound] = useState<Suggestions>({ searches: [], pages: [] })
  const [sel, setSel] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (isCurrent) input.current?.focus()
  }, [isCurrent])
  useEffect(() => {
    if (!focused) return
    let live = true
    // A beat of debounce while typing; instant for the empty field.
    const t = setTimeout(
      () =>
        void api.suggest(query).then((r) => {
          if (!live) return
          setFound(r)
          setSel(0)
        }),
      query ? 70 : 0
    )
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [query, focused])

  const q = query.trim()
  const items: Suggestion[] = [
    ...(q ? [{ kind: 'go' as const, input: q, isUrl: !resolveInput(q, '\u0000').startsWith('\u0000') }] : []),
    ...found.searches.map((s) => ({ kind: 'search' as const, input: s })),
    ...found.pages.map((hit) => ({ kind: 'page' as const, input: hit.url, hit }))
  ]
  const submit = (v: string) => {
    if (!v.trim()) return
    onDone()
    void api.submitTrail(trail.id, v)
  }

  return (
    <div className="trail new-trail">
      <div className="row trail-row" data-active={isCurrent || undefined}>
        <span className="chevron" aria-hidden>
          <span className="dot" />
        </span>
        <span className="favicon favicon-glyph" aria-hidden>
          <SearchIcon />
        </span>
        <input
          ref={input}
          className="inline-input"
          placeholder="Search or enter address"
          spellCheck={false}
          autoComplete="off"
          role="combobox"
          aria-expanded={focused && items.length > 0}
          aria-controls={`suggest-${trail.id}`}
          aria-activedescendant={focused && items[sel] ? `suggest-${trail.id}-${sel}` : undefined}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              if (!items.length) return
              setSel((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length)
            }
            if (e.key === 'Enter') submit(items[sel]?.input ?? query)
            if (e.key === 'Escape') {
              e.currentTarget.blur()
              onDone()
            }
          }}
        />
        <CloseButton label="Close trail" onClose={() => api.closeTrail(trail.id)} />
      </div>
      <AnimatePresence>
        {focused && items.length > 0 && (
          <motion.div
            className="suggest-list"
            role="listbox"
            id={`suggest-${trail.id}`}
            // Fade only. Comes in once the other trails have faded away
            // (they start at 150ms, done by 300ms); leaves at once.
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.5, delay: 0.3, ease: 'easeIn' } }}
            exit={{ opacity: 0, transition: { duration: 0.15, ease: [0.23, 1, 0.32, 1] } }}
          >
          {items.map((it, i) => (
            <div
              key={it.kind + it.input}
              id={`suggest-${trail.id}-${i}`}
              role="option"
              aria-selected={i === sel}
              className="row suggest-row"
              data-active={i === sel || undefined}
              // Keep the input focused: a blur would close the list first.
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => setSel(i)}
              onClick={() => submit(it.input)}
            >
              <span className="chevron" aria-hidden />
              {it.kind === 'page' ? (
                <Favicon src={it.hit.favicon} url={it.hit.url} loading={false} />
              ) : (
                <span className="favicon favicon-glyph" aria-hidden>
                  {it.kind === 'go' && it.isUrl ? <IconWorld size={14} stroke={1.75} /> : <SearchIcon />}
                </span>
              )}
              <span className="suggest-label">
                {it.kind === 'page' ? pageLabel(it.hit.title, it.hit.url) : it.input}
              </span>
              {it.kind === 'go' && <span className="suggest-hint">{it.isUrl ? 'Go to' : 'Search'}</span>}
            </div>
          ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

const NODE_DRAG_TYPE = 'application/x-cooper-node'

/**
 * The page being dragged, its branch (where it can't be dropped) and whether
 * it carries its whole trail. Drag data isn't readable mid-drag.
 */
let draggingNode: { id: string; trailId: string; branch: Set<string>; wholeTrail: boolean } | null = null

function branchOf(id: string, byParent: Map<string | null, TrailNode[]>): Set<string> {
  const out = new Set([id])
  for (const k of byParent.get(id) ?? []) for (const d of branchOf(k.id, byParent)) out.add(d)
  return out
}

function NodeRow({
  node,
  depth,
  byParent,
  ctx,
  trail,
  autoFold = false
}: {
  node: TrailNode
  depth: number
  byParent: Map<string | null, TrailNode[]>
  ctx: TreeCtx
  trail: TrailWithNodes
  /** Folded unless the person expands it (only for a trail's top page). */
  autoFold?: boolean
}) {
  const { s, editing, setEditing, folded, toggleFold } = ctx
  const kids = byParent.get(node.id) ?? []
  // `folded` holds rows the person toggled away from their default.
  const open = folded.has(node.id) ? autoFold : !autoFold
  const active = s.currentNodeId === node.id
  const live = s.liveNodeIds.includes(node.id)
  const loading = s.loadingNodeIds.includes(node.id)
  const sound = s.mutedNodeIds.includes(node.id) ? 'muted' : s.audibleNodeIds.includes(node.id) ? 'playing' : null
  const detour = s.detourNodeIds.includes(node.id)
  const editingThis = editing?.kind === 'node' && editing.nodeId === node.id
  const isTop = node.parentId === null
  const renaming = isTop && editing?.kind === 'rename' && editing.trailId === trail.id
  const pageName = pageLabel(node.title, node.url)
  // The top page carries the trail's custom name, if it has one.
  const main = isTop && trail.customTitle ? trail.title : pageName
  const ref = useRef<HTMLDivElement>(null)
  const [dropHere, setDropHere] = useState<'into' | 'before' | null>(null)

  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [active])

  return (
    <>
      <div
        ref={ref}
        draggable={!editingThis && !renaming}
        onDragStart={(e) => {
          e.stopPropagation()
          draggingNode = {
            id: node.id,
            trailId: trail.id,
            branch: branchOf(node.id, byParent),
            wholeTrail: isTop && (byParent.get(null)?.length ?? 0) === 1
          }
          e.dataTransfer.setData(NODE_DRAG_TYPE, node.id)
          // The top page stands for its trail: it can also go to another space.
          if (isTop) e.dataTransfer.setData(TRAIL_DRAG_TYPE, trail.id)
          e.dataTransfer.effectAllowed = 'move'
        }}
        onDragEnd={() => (draggingNode = null)}
        data-drop={dropHere ?? undefined}
        onDragOver={(e) => {
          if (!draggingNode) return
          e.stopPropagation()
          // The top edge of a trail's top page: drop the trail (or page) above this trail.
          const r = e.currentTarget.getBoundingClientRect()
          const zone = isTop && e.clientY < r.top + r.height * 0.35 ? 'before' : 'into'
          // Over its own branch: nothing to do, and not the list's drop either.
          if (zone === 'into' && draggingNode.branch.has(node.id)) return setDropHere(null)
          if (zone === 'before' && draggingNode.wholeTrail && draggingNode.trailId === trail.id) return setDropHere(null)
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
          setDropHere(zone)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropHere(null)
        }}
        onDrop={(e) => {
          const zone = dropHere
          setDropHere(null)
          // A row never lets a drop fall through to the list behind it.
          e.stopPropagation()
          if (!draggingNode || !zone) return
          e.preventDefault()
          if (zone === 'before') {
            if (draggingNode.wholeTrail) void api.reorderTrail(draggingNode.trailId, trail.id)
            else void api.moveNode(draggingNode.id, null, trail.id)
          } else {
            void api.moveNode(draggingNode.id, node.id)
            // Show what just landed here.
            if (!open) toggleFold(node.id)
          }
          draggingNode = null
        }}
        className="row node-row"
        style={{ paddingLeft: 4 + depth * 16 }}
        data-active={active || undefined}
        data-unloaded={!live || undefined}
        onClick={() => !editingThis && api.selectNode(node.id)}
        // Middle-click unloads the page (no autoscroll cursor on press).
        onMouseDown={(e) => e.button === 1 && e.preventDefault()}
        onAuxClick={(e) => {
          if (e.button !== 1) return
          e.preventDefault()
          void api.unloadNode(node.id)
        }}
      >
        <button
          className="chevron"
          aria-label={open ? 'Collapse branch' : 'Expand branch'}
          aria-expanded={kids.length ? open : undefined}
          disabled={!kids.length}
          onClick={(e) => {
            e.stopPropagation()
            toggleFold(node.id)
          }}
        >
          {kids.length ? <ChevronIcon open={open} /> : <span className="dot" />}
        </button>
        <LoadLayer loading={loading} progress={s.loadProgress[node.id]} />
        {sound ? (
          // Sound takes the favicon's place, and its button mutes rather than reloads.
          <button
            className="favicon-btn favicon-sound"
            aria-label={sound === 'muted' ? 'Unmute page' : 'Mute page'}
            title={sound === 'muted' ? 'Unmute' : 'Mute'}
            onClick={(e) => {
              e.stopPropagation()
              void api.toggleMute(node.id)
            }}
          >
            {sound === 'muted' ? <IconVolumeOff size={15} stroke={1.75} aria-hidden /> : <IconVolume size={15} stroke={1.75} aria-hidden />}
          </button>
        ) : (
          <button
            className="favicon-btn"
            aria-label="Reload page"
            title="Reload"
            onClick={(e) => {
              e.stopPropagation()
              void api.reloadNode(node.id)
            }}
          >
            <Favicon src={node.favicon} url={node.url} loading={detour} />
            <IconReload className="favicon-reload" size={14} stroke={2} aria-hidden />
          </button>
        )}
        {renaming ? (
          <InlineInput
            initial={trail.customTitle ? trail.title : pageName}
            onSubmit={(v) => {
              setEditing(null)
              void api.renameTrail(trail.id, v)
            }}
            onCancel={() => setEditing(null)}
          />
        ) : editingThis ? (
          <InlineInput
            initial={node.url}
            onSubmit={(v) => {
              setEditing(null)
              void api.navigateNode(node.id, v)
            }}
            onCancel={() => setEditing(null)}
          />
        ) : (
          <span
            className="node-text"
            title={isTop ? `${node.url}\nDouble-click to rename this trail` : node.url}
            onDoubleClick={isTop ? () => setEditing({ kind: 'rename', trailId: trail.id }) : undefined}
          >
            <span className="node-title">{main}</span>
            {detour && <span className="detour-badge">signing in…</span>}
          </span>
        )}
        <CloseButton
          label="Close page (⌥-click closes its whole branch)"
          onClose={(alt) => api.closeNode(node.id, alt ? 'branch' : 'page')}
        />
      </div>
      <AnimatePresence initial={false}>
        {open &&
          kids.map((k) => (
            <motion.div key={k.id} {...rowMotion}>
              <NodeRow node={k} depth={depth + 1} byParent={byParent} ctx={ctx} trail={trail} />
            </motion.div>
          ))}
      </AnimatePresence>
    </>
  )
}

/** The page's own title; before it loads, a name guessed from the URL. */
function pageLabel(title: string, url: string): string {
  if (title) return title
  let slug = ''
  try {
    slug = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).at(-1) ?? '')
  } catch {
    /* not a URL */
  }
  slug = slug.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' ').trim()
  return slug || siteLabel(url) || url
}

// ── small parts ───────────────────────────────────────────────

function InlineInput({
  initial = '',
  placeholder,
  autoFocus = true,
  onSubmit,
  onCancel
}: {
  initial?: string
  placeholder?: string
  autoFocus?: boolean
  onSubmit: (v: string) => void
  onCancel: () => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (autoFocus) {
      ref.current?.focus()
      ref.current?.select()
    }
  }, [autoFocus])
  return (
    <input
      ref={ref}
      className="inline-input"
      defaultValue={initial}
      placeholder={placeholder}
      spellCheck={false}
      autoComplete="off"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onSubmit(e.currentTarget.value)
        if (e.key === 'Escape') {
          e.currentTarget.blur()
          onCancel()
        }
      }}
      onBlur={() => initial && onCancel()}
    />
  )
}

/**
 * Loading: a second highlight layer fills across the row as the page loads,
 * then fades once it's in. The row's own highlight shows at once.
 */
function LoadLayer({ loading, progress }: { loading: boolean; progress: number | undefined }) {
  const [shown, setShown] = useState(loading)
  const [done, setDone] = useState(false)
  const [p, setP] = useState(progress ?? 0.12)
  useEffect(() => {
    if (loading) {
      setShown(true)
      setDone(false)
      setP(progress ?? 0.12)
      return
    }
    if (!shown) return
    // Finished: run to the end, hold a beat, fade, then go.
    setP(1)
    const fade = setTimeout(() => setDone(true), 250)
    const gone = setTimeout(() => setShown(false), 550)
    return () => {
      clearTimeout(fade)
      clearTimeout(gone)
    }
  }, [loading, progress])
  if (!shown) return null
  return <span className="load-layer" data-done={done || undefined} style={{ transform: `scaleX(${p})` }} aria-hidden />
}

function Favicon({ src, url, loading }: { src: string | null; url: string; loading: boolean }) {
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [src])
  const letter = (siteLabel(url) || '?').slice(0, 1).toUpperCase()
  return (
    <span className="favicon" data-loading={loading || undefined} aria-hidden>
      {src && !broken ? <img src={src} alt="" onError={() => setBroken(true)} /> : <span>{letter}</span>}
    </span>
  )
}

function IconButton({
  label,
  disabled,
  onClick,
  children
}: {
  label: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button className="icon-btn" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  )
}

function CloseButton({ label, onClose }: { label: string; onClose: (alt: boolean) => void }) {
  return (
    <button
      className="close-btn"
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation()
        onClose(e.altKey)
      }}
    >
      <IconX size={12} stroke={2} aria-hidden />
    </button>
  )
}

function ChevronIcon({ open }: { open: boolean }) {
  return <IconChevronDown className="chev" data-open={open || undefined} size={12} stroke={2} aria-hidden />
}

function SearchIcon() {
  return <IconSearch size={14} stroke={1.75} aria-hidden />
}

function PlusIcon() {
  return <IconPlus size={16} stroke={1.75} aria-hidden />
}

function SidebarIcon() {
  return <IconLayoutSidebar size={16} stroke={1.75} aria-hidden />
}

/**
 * Swiping back/forward: a snapshot of the page (main sends it; the real page
 * hides once it's up) slides aside and shrinks, pulling against resistance,
 * over a darker well with a chevron. The chevron firms up once letting go will
 * go. This view sits under the page, so it can draw there.
 */
const SWIPE_MAX = 220 // the most the page ever slides (px)
function SwipePeek() {
  const [snap, setSnap] = useState<{ img: string; rect: { x: number; y: number; width: number; height: number } } | null>(null)
  const [dir, setDir] = useState<'back' | 'forward' | null>(null)
  const [armed, setArmed] = useState(false)
  const page = useRef<HTMLImageElement>(null)
  const chevron = useRef<HTMLDivElement>(null)
  const clear = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () =>
      api.onCommand((c) => {
        if (c.type !== 'swipe') return
        if (c.phase === 'start') {
          if (clear.current) clearTimeout(clear.current)
          setDir(null)
          setArmed(false)
          setSnap({ img: c.img, rect: c.rect })
        } else if (c.phase === 'move') {
          setDir(c.dir)
          setArmed(c.progress >= 1)
          // Resistance all the way: each bit of pull moves it less than the last.
          const t = 1 - Math.exp(-1.1 * c.progress)
          const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
          const el = page.current
          if (el) {
            el.style.transition = 'none'
            el.style.transform = `translateX(${(c.dir === 'back' ? 1 : -1) * t * SWIPE_MAX}px) scale(${reduce ? 1 : 1 - 0.07 * t})`
          }
          if (chevron.current) chevron.current.style.opacity = String(Math.min(1, c.progress * 1.4))
        } else if (c.settle) {
          // Not far enough: home it goes, then the real page takes over.
          const el = page.current
          if (el) {
            el.style.transition = 'transform 220ms cubic-bezier(0.23, 1, 0.32, 1)'
            el.style.transform = 'none'
          }
          if (chevron.current) chevron.current.style.opacity = '0'
          clear.current = setTimeout(() => setSnap(null), 240)
        } else setSnap(null)
      }),
    []
  )
  // With the page stepped aside, the rest of the swipe lands here: pass it on.
  useEffect(() => {
    if (!snap) return
    let peak = 0
    let decay = 0
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      api.swipeMove({ d: e.deltaX })
      const d = Math.abs(e.deltaX)
      peak = Math.max(peak, d)
      decay = peak > 8 && d < peak * 0.5 ? decay + 1 : 0
      if (decay === 3) api.swipeMove({ release: true })
    }
    window.addEventListener('wheel', onWheel, { passive: false, capture: true })
    return () => window.removeEventListener('wheel', onWheel, { capture: true })
  }, [snap])

  if (!snap) return null
  const Icon = dir === 'forward' ? IconChevronRight : IconChevronLeft
  return (
    <div
      className="swipe-well"
      style={{ left: snap.rect.x, top: snap.rect.y, width: snap.rect.width, height: snap.rect.height }}
      aria-hidden
    >
      <div ref={chevron} className="swipe-chevron" data-side={dir ?? 'back'} data-armed={armed || undefined} style={{ opacity: 0 }}>
        <Icon size={18} stroke={2} />
      </div>
      <img ref={page} className="swipe-page" src={snap.img} alt="" draggable={false} onLoad={() => api.swipeShown()} />
    </div>
  )
}
