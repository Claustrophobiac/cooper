import {
  IconArrowBigDownFilled,
  IconArrowUp,
  IconChevronDown,
  IconEyeFilled,
  IconGitBranch,
  IconLayoutSidebarFilled,
  IconMenu2Filled,
  IconPlus,
  IconReload,
  IconSearch,
  IconVolume,
  IconVolumeOff,
  IconWorldFilled,
  IconX
} from '@tabler/icons-react'
import { AnimatePresence, LazyMotion, MotionConfig, domAnimation, m } from 'motion/react'
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type {
  Folder,
  PeekBackdrop,
  Pin,
  SearchHit,
  Section,
  Snapshot,
  Suggestions,
  TrailNode,
  TrailWithNodes,
  UpdateState
} from '../../shared/types'
import { SIDEBAR_MAX, SIDEBAR_MIN, type SearchEngineId } from '../../shared/settings'
import { COLORWAY_TINT, oklchToHex, paintRoot } from './tint'
import { altClickLabel, isWin, modClickLabel } from '../../shared/platform'
import { shortcutHint } from '../../shared/shortcuts'
import { matchSiteShortcut, resolveInput, siteLabel } from '../../shared/url'
import { DownloadsButton } from './Downloads'
import { ExtensionsButton } from './ExtensionsButton'
import { FolderIconButton } from './IconPicker'
import { MediaPlayer } from './MediaPlayer'
import { SpacebarToast, type ToastMessage } from './SpacebarToast'
import { FOLDER_DRAG_TYPE, PIN_DRAG_TYPE, SECTION_DRAG_TYPE, SpaceSlide, SpaceSwitcher, TRAIL_DRAG_TYPE, useSpaceSwipe } from './Spaces'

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

type Editing =
  | { kind: 'rename'; trailId: string }
  | { kind: 'rename-folder'; folderId: string }
  | { kind: 'rename-section'; sectionId: string }
  | { kind: 'rename-pin'; pinId: string }
  | { kind: 'edit-pin-url'; pinId: string }
  | { kind: 'node'; nodeId: string }

export function App() {
  const [s, setS] = useState<Snapshot | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [renamingSpace, setRenamingSpace] = useState<string | null>(null)
  const [dropOnList, setDropOnList] = useState(false)
  const [draggingNodeActive, setDraggingNodeActive] = useState(false)
  // Only boolean collapse state lives in React; live drag width mutates refs imperatively for 0 re-renders/frame.
  const [edgeCollapsing, setEdgeCollapsing] = useState(false)
  const sidebarRef = useRef<HTMLDivElement>(null)
  const pageWellRef = useRef<HTMLDivElement>(null)
  const handleEdgeDrag = useCallback((d: EdgeDrag | null) => {
    const snap = snapRef.current
    const sb = sidebarRef.current
    const well = pageWellRef.current
    if (d) {
      if (sb) {
        sb.style.width = `${d.width}px`
        sb.style.setProperty('--sidebar-w', `${d.width}px`)
      }
      if (well && snap?.sidebarVisible) well.style.left = `${d.width}px`
      setEdgeCollapsing((prev) => (prev === d.collapsing ? prev : d.collapsing))
    } else {
      if (sb && snap) {
        const w = snap.peeking ? PEEK_W : snap.sidebarWidth
        sb.style.width = `${w}px`
        sb.style.setProperty('--sidebar-w', `${w}px`)
      }
      if (well && snap) {
        well.style.left = `${snap.sidebarVisible ? snap.sidebarWidth : snap.prefs.pageCard ? 4 : 0}px`
      }
      setEdgeCollapsing(false)
    }
  }, [])
  // However a drag ends (dropped on a page, cancelled), the list hint goes.
  useEffect(() => {
    const onStart = () => {
      if (draggingNode) setDraggingNodeActive(true)
    }
    const off = () => {
      setDropOnList(false)
      setDraggingNodeActive(false)
      draggingNode = null
      draggingFolder = null
      draggingSection = null
      draggingPin = null
    }
    // A drop clears only after the drop target's own handler has run: window
    // capture fires before React's handlers, so clearing here directly left
    // every onDrop looking at an empty drag and doing nothing.
    const offAfterDrop = () => setTimeout(off, 0)

    // The dragged item dims while it's carried; once dropped here, it settles
    // into its new place with a brief highlight. Marked a frame late so the
    // drag image is captured undimmed. Reordering keeps the element (keyed),
    // so the highlight plays wherever it lands.
    let source: HTMLElement | null = null
    let dropped = false
    const markSource = (e: DragEvent) => {
      const el = (e.target as Element | null)?.closest<HTMLElement>('.sidebar [draggable="true"]') ?? null
      source = el
      dropped = false
      if (el) requestAnimationFrame(() => source === el && el.setAttribute('data-drag-source', ''))
    }
    const noteDrop = () => {
      dropped = true
    }
    const releaseSource = () => {
      const el = source
      source = null
      if (!el) return
      el.removeAttribute('data-drag-source')
      if (!dropped) return
      el.removeAttribute('data-dropped')
      void el.offsetWidth // restart the settle if it's still playing
      el.setAttribute('data-dropped', '')
      el.addEventListener('animationend', () => el.removeAttribute('data-dropped'), { once: true })
    }

    window.addEventListener('dragstart', markSource, true)
    window.addEventListener('dragstart', onStart, false)
    window.addEventListener('drop', noteDrop, true)
    window.addEventListener('dragend', releaseSource, true)
    window.addEventListener('dragend', off, true)
    window.addEventListener('drop', offAfterDrop, true)
    return () => {
      window.removeEventListener('dragstart', markSource, true)
      window.removeEventListener('dragstart', onStart, false)
      window.removeEventListener('drop', noteDrop, true)
      window.removeEventListener('dragend', releaseSource, true)
      window.removeEventListener('dragend', off, true)
      window.removeEventListener('drop', offAfterDrop, true)
    }
  }, [])
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Explicit open/collapsed overrides per node (true = expanded, false = collapsed). */
  const [openOverrides, setOpenOverrides] = useState<Map<string, boolean>>(new Map())
  const snapRef = useRef<Snapshot | null>(null)
  snapRef.current = s
  const [cmdHeld, setCmdHeld] = useState(false)
  const [shiftHeld, setShiftHeld] = useState(false)
  const [menuNodeId, setMenuNodeId] = useState<string | null>(null)
  const [menuFolderId, setMenuFolderId] = useState<string | null>(null)
  const [menuSectionId, setMenuSectionId] = useState<string | null>(null)
  const [menuPinId, setMenuPinId] = useState<string | null>(null)
  const [appMenuOpen, setAppMenuOpen] = useState(false)
  const [iconPickerFolderId, setIconPickerFolderId] = useState<string | null>(null)
  const contextMenuOpen = useRef(false)

  const toggleFold = useCallback(
    (id: string, currentlyOpen?: boolean) =>
      setOpenOverrides((prev) => {
        const next = new Map(prev)
        let wasOpen = currentlyOpen
        if (wasOpen === undefined) {
          if (prev.has(id)) {
            wasOpen = prev.get(id)!
          } else {
            const snap = snapRef.current
            const trail = snap?.trails.find((t) => t.nodes.some((n) => n.id === id))
            const node = trail?.nodes.find((n) => n.id === id)
            const autoFold = !!(snap && trail && node && node.parentId === null && shouldAutoFold(trail, snap, startOfTodayMs()))
            wasOpen = !autoFold
          }
        }
        next.set(id, !wasOpen)
        return next
      }),
    []
  )

  // Whenever the active page changes, ensure every ancestor above it (and the active
  // page's own trail) is expanded so you're never on a tab under a collapsed parent.
  useLayoutEffect(() => {
    if (!s?.currentNodeId || !s.currentTrailId) return
    const trail = s.trails.find((t) => t.id === s.currentTrailId)
    if (!trail) return
    const byId = new Map(trail.nodes.map((n) => [n.id, n]))
    const toExpand: string[] = [s.currentNodeId]
    let cur = byId.get(s.currentNodeId)
    while (cur?.parentId) {
      toExpand.push(cur.parentId)
      cur = byId.get(cur.parentId)
    }
    setOpenOverrides((prev) => {
      let changed = false
      for (const id of toExpand) {
        if (prev.has(id)) {
          changed = true
          break
        }
      }
      if (!changed) return prev
      const next = new Map(prev)
      for (const id of toExpand) next.delete(id)
      return next
    })
  }, [s?.currentNodeId, s?.currentTrailId])

  useEffect(() => {
    void api.ready().then(setS)
    const offState = api.onState(setS)
    const offCmd = api.onCommand((c) => {
      if (c.type === 'edit-node') setEditing({ kind: 'node', nodeId: c.nodeId })
      if (c.type === 'rename-trail') setEditing({ kind: 'rename', trailId: c.trailId })
      if (c.type === 'rename-folder') setEditing({ kind: 'rename-folder', folderId: c.folderId })
      if (c.type === 'rename-section') setEditing({ kind: 'rename-section', sectionId: c.sectionId })
      if (c.type === 'rename-pin') setEditing({ kind: 'rename-pin', pinId: c.pinId })
      if (c.type === 'edit-pin-url') setEditing({ kind: 'edit-pin-url', pinId: c.pinId })
      if (c.type === 'pick-folder-icon') setIconPickerFolderId(c.folderId)
      if (c.type === 'toggle-fold') toggleFold(c.nodeId)
      if (c.type === 'closed') setToast({ label: `Closed “${c.label || 'page'}”`, key: Date.now(), undo: true })
      if (c.type === 'toast') setToast({ label: c.label, key: Date.now(), undo: false })
      if (c.type === 'rename-space') setRenamingSpace(c.spaceId)
      if (c.type === 'cmd-held') setCmdHeld(c.held)
      if (c.type === 'shift-held') setShiftHeld(c.held)
    })
    return () => {
      offState()
      offCmd()
    }
  }, [])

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
    const colorway = s?.prefs.colorway ?? 'vivid'
    const tint = COLORWAY_TINT[colorway] * activeSpace.vivid
    const dark = matchMedia('(prefers-color-scheme: dark)')
    // Matches `color-mix(in oklab, var(--bg), var(--bg-deep))` in styles.css without DOM/canvas probes.
    const sync = () => {
      const hex = dark.matches
        ? oklchToHex(0.24, 0.017 * tint, activeSpace.hue)
        : oklchToHex(0.9, 0.0575 * tint, activeSpace.hue)
      api.setWindowColor(hex)
    }
    sync()
    dark.addEventListener('change', sync)
    return () => dark.removeEventListener('change', sync)
  }, [activeSpace?.hue, activeSpace?.vivid, s?.prefs.colorway])

  // The whole sidebar is tinted by the active space's hue.
  useLayoutEffect(() => {
    if (activeSpace) paintRoot(activeSpace.hue, s?.prefs.colorway, activeSpace.vivid)
  }, [activeSpace?.hue, activeSpace?.vivid, s?.prefs.colorway])

  // Sync sidebar appearance toggles onto <html>.
  useLayoutEffect(() => {
    const root = document.documentElement
    const p = s?.prefs
    if (p?.roomierTrails) root.setAttribute('data-roomy', '')
    else root.removeAttribute('data-roomy')
    if (p?.highContrastText) root.setAttribute('data-high-contrast', '')
    else root.removeAttribute('data-high-contrast')
    if (p?.reduceMotion) root.setAttribute('data-reduce-motion', '')
    else root.removeAttribute('data-reduce-motion')
    if (p?.spaceSpacing) root.setAttribute('data-space-spacing', p.spaceSpacing)
    else root.removeAttribute('data-space-spacing')
  }, [s?.prefs.roomierTrails, s?.prefs.highContrastText, s?.prefs.reduceMotion, s?.prefs.spaceSpacing])

  const onWheel = useSpaceSwipe((d) => {
    if (!s || !s.prefs.swipeSpaces) return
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

  const derived = useMemo(() => {
    if (!s) return null
    const trailsByFolder = new Map<string, TrailWithNodes[]>()
    for (const t of s.trails) {
      if (!t.folderId) continue
      const arr = trailsByFolder.get(t.folderId)
      if (arr) arr.push(t)
      else trailsByFolder.set(t.folderId, [t])
    }
    type SectionChild = { kind: 'folder'; item: Folder } | { kind: 'trail'; item: TrailWithNodes }
    const itemsBySection = new Map<string, SectionChild[]>()
    for (const f of s.folders) {
      if (!f.sectionId) continue
      const arr = itemsBySection.get(f.sectionId)
      if (arr) arr.push({ kind: 'folder', item: f })
      else itemsBySection.set(f.sectionId, [{ kind: 'folder', item: f }])
    }
    for (const t of s.trails) {
      if (t.folderId || !t.sectionId) continue
      const arr = itemsBySection.get(t.sectionId)
      if (arr) arr.push({ kind: 'trail', item: t })
      else itemsBySection.set(t.sectionId, [{ kind: 'trail', item: t }])
    }
    for (const arr of itemsBySection.values()) {
      arr.sort((a, b) => a.item.order - b.item.order || b.item.createdAt - a.item.createdAt)
    }
    const topItems: (
      | { kind: 'section'; item: Section }
      | { kind: 'folder'; item: Folder }
      | { kind: 'trail'; item: TrailWithNodes }
    )[] = [
      ...s.sections.map((item) => ({ kind: 'section' as const, item })),
      ...s.folders.filter((f) => !f.sectionId).map((item) => ({ kind: 'folder' as const, item })),
      ...s.trails.filter((t) => !t.folderId && !t.sectionId).map((item) => ({ kind: 'trail' as const, item }))
    ].sort((a, b) => a.item.order - b.item.order || b.item.createdAt - a.item.createdAt)

    const liveNodes = new Set(s.liveNodeIds)
    const loadingNodes = new Set(s.loadingNodeIds)
    const mutedNodes = new Set(s.mutedNodeIds)
    const audibleNodes = new Set(s.audibleNodeIds)
    const detourNodes = new Set(s.detourNodeIds)
    const livePins = new Set(s.livePinIds)
    const loadingPins = new Set(s.loadingPinIds)
    const todayMs = startOfTodayMs()

    let parkedNode: TrailNode | undefined
    if (s.currentNodeId && !liveNodes.has(s.currentNodeId)) {
      outer: for (const t of s.trails) {
        for (const n of t.nodes) {
          if (n.id === s.currentNodeId) {
            parkedNode = n
            break outer
          }
        }
      }
    }

    return {
      trailsByFolder,
      itemsBySection,
      topItems,
      liveNodes,
      loadingNodes,
      mutedNodes,
      audibleNodes,
      detourNodes,
      livePins,
      loadingPins,
      todayMs,
      parkedNode
    }
  }, [s])

  if (!s || !activeSpace || !derived) return null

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
      if (contextMenuOpen.current || document.querySelector('.space-menu, .downloads-pop, .icon-picker-pop')) return endPeekSoon()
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

  const sidebarW = s.peeking ? PEEK_W : s.sidebarWidth

  const openNodeMenu = (nodeId: string, open: boolean) => {
    setMenuNodeId(nodeId)
    contextMenuOpen.current = true
    void api.nodeMenu(nodeId, { open }).finally(() => {
      setMenuNodeId((cur) => (cur === nodeId ? null : cur))
      contextMenuOpen.current = false
    })
  }
  const openFolderMenu = (folderId: string) => {
    setMenuFolderId(folderId)
    contextMenuOpen.current = true
    void api.folderMenu(folderId).finally(() => {
      setMenuFolderId((cur) => (cur === folderId ? null : cur))
      contextMenuOpen.current = false
    })
  }
  const openSectionMenu = (sectionId: string) => {
    setMenuSectionId(sectionId)
    contextMenuOpen.current = true
    void api.sectionMenu(sectionId).finally(() => {
      setMenuSectionId((cur) => (cur === sectionId ? null : cur))
      contextMenuOpen.current = false
    })
  }
  const openPinMenu = (pinId: string) => {
    setMenuPinId(pinId)
    contextMenuOpen.current = true
    void api.pinMenu(pinId).finally(() => {
      setMenuPinId((cur) => (cur === pinId ? null : cur))
      contextMenuOpen.current = false
    })
  }
  const openTrailMenu = (target: Parameters<typeof api.trailMenu>[0]) => {
    contextMenuOpen.current = true
    void api.trailMenu(target).finally(() => {
      contextMenuOpen.current = false
    })
  }
  const openAppMenu = (trigger: HTMLElement) => {
    const r = trigger.getBoundingClientRect()
    setAppMenuOpen(true)
    contextMenuOpen.current = true
    void api.appMenu({ x: Math.round(r.left), y: Math.round(r.bottom + 6) }).finally(() => {
      setAppMenuOpen(false)
      contextMenuOpen.current = false
    })
  }

  const {
    trailsByFolder,
    itemsBySection,
    topItems,
    liveNodes,
    loadingNodes,
    mutedNodes,
    audibleNodes,
    detourNodes,
    livePins,
    loadingPins,
    todayMs,
    parkedNode
  } = derived

  const ctx: TreeCtx = {
    s,
    liveNodes,
    loadingNodes,
    mutedNodes,
    audibleNodes,
    detourNodes,
    todayMs,
    cmdHeld,
    shiftHeld,
    editing,
    setEditing,
    openOverrides,
    toggleFold,
    menuNodeId,
    menuFolderId,
    menuSectionId,
    iconPickerFolderId,
    setIconPickerFolderId,
    openNodeMenu,
    openFolderMenu,
    openSectionMenu,
    openTrailMenu
  }

  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion={s.prefs.reduceMotion ? 'always' : 'user'}>
        {/* Where the page sits: a slightly darker well, so the area reads as
            empty when no page is showing. A loaded page covers it. */}
        <div
          ref={pageWellRef}
          className="page-well"
          data-card={s.prefs.pageCard || undefined}
          style={{ left: s.sidebarVisible ? s.sidebarWidth : s.prefs.pageCard ? 4 : 0 }}
          aria-hidden
        />
        {parkedNode && (
          <div className="parked-page" style={{ left: s.sidebarVisible ? s.sidebarWidth : 0 }}>
            <Favicon src={parkedNode.favicon} url={parkedNode.url} loading={false} lettersOnly={s.prefs.trailIcons === 'letters'} />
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
          ref={sidebarRef}
          className="sidebar"
          style={{ width: sidebarW, '--sidebar-w': `${sidebarW}px` } as React.CSSProperties}
          data-collapsing={edgeCollapsing || undefined}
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
          {s.sidebarVisible && <ResizeHandle width={s.sidebarWidth} onDrag={handleEdgeDrag} />}
        <header className="topbar">
          {isWin() && (
            <button
              className="icon-btn"
              aria-label="Cooper menu"
              aria-haspopup="menu"
              aria-expanded={appMenuOpen}
              data-open={appMenuOpen || undefined}
              title="Cooper menu"
              onClick={(e) => openAppMenu(e.currentTarget)}
            >
              <IconMenu2Filled size={16} aria-hidden />
            </button>
          )}
          <SpaceSwitcher
            spaces={s.spaces}
            activeId={activeSpace.id}
            renamingId={renamingSpace}
            setRenamingId={setRenamingSpace}
          />
          <span className="topbar-spacer" />
          <IconButton
            label={(() => {
              const k = shortcutHint('toggleSidebar', s.prefs.shortcuts)
              return k ? `Toggle sidebar (${k})` : 'Toggle sidebar'
            })()}
            onClick={() => api.toggleSidebar()}
          >
            <SidebarIcon />
          </IconButton>
        </header>

        <div className="space-viewport" onWheel={onWheel}>
          <AnimatePresence initial={false} mode="popLayout" custom={dir}>
            <SpaceSlide key={activeSpace.id} spaceKey={activeSpace.id} dir={dir} snappy={s.prefs.snappySpaces}>
              <PinnedBar
                s={s}
                livePins={livePins}
                loadingPins={loadingPins}
                editing={editing}
                setEditing={setEditing}
                menuPinId={menuPinId}
                openPinMenu={openPinMenu}
                showDropZone={draggingNodeActive}
              />
              <nav
                className="trails"
                aria-label={`Trails in ${activeSpace.name}`}
                data-drop={
                  dropOnList
                    ? draggingPin
                      ? 'unpin'
                      : draggingSection || draggingFolder || draggingNode?.wholeTrail
                        ? 'end'
                        : 'new'
                    : undefined
                }
                // Dropped below the trails: a pin unpins into a trail, a space/folder/trail moves to the end, a page becomes the last trail.
                onDragOver={(e) => {
                  if (!draggingNode && !draggingFolder && !draggingSection && !draggingPin) return
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  setDropOnList(true)
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropOnList(false)
                }}
                onDrop={(e) => {
                  setDropOnList(false)
                  if (!draggingNode && !draggingFolder && !draggingSection && !draggingPin) return
                  e.preventDefault()
                  if (draggingPin) {
                    void api.unpin(draggingPin, true)
                    draggingPin = null
                  } else if (draggingSection) {
                    void api.placeSection(draggingSection, null)
                    draggingSection = null
                  } else if (draggingFolder) {
                    void api.placeFolder(draggingFolder, { sectionId: null, ref: null })
                    draggingFolder = null
                  } else if (draggingNode) {
                    if (draggingNode.wholeTrail) {
                      void api.placeTrail(draggingNode.trailId, { folderId: null, sectionId: null, ref: null })
                    } else {
                      void api.moveNode(draggingNode.id, null, null, { folderId: null, sectionId: null, ref: null })
                    }
                    draggingNode = null
                  }
                }}
                onContextMenu={(e) => {
                  if ((e.target as HTMLElement).closest('input')) return
                  e.preventDefault()
                  openTrailMenu({ kind: 'list' })
                }}
              >
                <AnimatePresence initial={false}>
                  {s.downloadsOpen && (
                    // The downloads page, while it's up: a trail of its own, on top.
                    <m.div key="downloads" {...rowMotion} className="trail-wrap">
                      <div className="trail">
                        <div
                          className="row node-row"
                          data-active
                          style={{ paddingLeft: 4 }}
                          onClick={() => api.openDownloads()}
                          onContextMenu={(e) => {
                            e.preventDefault()
                            e.stopPropagation()
                            openTrailMenu({ kind: 'downloads' })
                          }}
                        >
                          <span className="chevron" aria-hidden>
                            <span className="dot" />
                          </span>
                          <span className="favicon-btn downloads-trail-icon" aria-hidden>
                            <IconArrowBigDownFilled size={15} />
                          </span>
                          <span className="node-text">
                            <span className="node-title">Downloads</span>
                          </span>
                          <CloseButton label="Close downloads" onClose={() => api.closeDownloads()} />
                        </div>
                      </div>
                    </m.div>
                  )}
                  {topItems.map((entry) =>
                    entry.kind === 'section' ? (
                      <m.div key={`section:${entry.item.id}`} {...rowMotion} className="trail-wrap section-wrap">
                        <SectionRow
                          section={entry.item}
                          childrenItems={itemsBySection.get(entry.item.id) ?? []}
                          trailsByFolder={trailsByFolder}
                          ctx={ctx}
                        />
                      </m.div>
                    ) : entry.kind === 'folder' ? (
                      <m.div key={`folder:${entry.item.id}`} {...rowMotion} className="trail-wrap">
                        <FolderRow
                          folder={entry.item}
                          trails={trailsByFolder.get(entry.item.id) ?? []}
                          depth={0}
                          ctx={ctx}
                        />
                      </m.div>
                    ) : (
                      <m.div key={entry.item.id} {...rowMotion} className="trail-wrap">
                        <TrailRow
                          trail={entry.item}
                          depth={0}
                          ctx={ctx}
                          // Trails not used today fold down to their top page.
                          autoFold={shouldAutoFold(entry.item, s, ctx.todayMs)}
                        />
                      </m.div>
                    )
                  )}
                </AnimatePresence>
                {/* Last in the list, like a trail; pinned above the footer once the list runs past it. */}
                {!s.trails.some((t) => t.nodes.length === 0) && (
                  <div className="new-trail-dock">
                    <div className="new-trail-band">
                      <button
                        className="row new-trail-btn"
                        title={(() => {
                          const k = shortcutHint('newTrail', s.prefs.shortcuts)
                          return k ? `New trail (${k})` : 'New trail'
                        })()}
                        onClick={() => api.newTrail()}
                      >
                        <span className="chevron" aria-hidden>
                          <span className="dot" />
                        </span>
                        <span className="favicon-btn" aria-hidden>
                          <IconPlus size={14} stroke={1.75} />
                        </span>
                        <span className="node-text">
                          <span className="node-title">New trail</span>
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </nav>
            </SpaceSlide>
          </AnimatePresence>
        </div>

        <MediaPlayer sessions={s.mediaSessions} pictureInPicture={s.prefs.pictureInPicture} hidden={contentsHidden} />

        <footer className="spacebar" data-speaking={toast ? '' : undefined}>
          <ExtensionsButton partition={actionPartition} />
          {s.prefs.showNewSpaceButton && (
            <IconButton
              label={(() => {
                const k = shortcutHint('newSpace', s.prefs.shortcuts)
                return k ? `New space (${k})` : 'New space'
              })()}
              onClick={() => api.createSection()}
            >
              <NewSpaceIcon />
            </IconButton>
          )}
          <div className="spacebar-end">
            <UpdatePill update={s.update} />
            <DownloadsButton
              items={s.downloads}
              autoOpen={s.prefs.autoOpenDownloads}
              alwaysShow={s.prefs.alwaysShowDownloadsButton}
              clickMode={s.prefs.downloadsClickMode}
            />
          </div>
          <SpacebarToast
            toast={toast}
            undoHint={shortcutHint('reopenClosed', s.prefs.shortcuts)}
            onUndo={() => {
              setToast(null)
              void api.undoClose()
            }}
            onDone={clearToast}
          />
        </footer>

      </div>
      </MotionConfig>
    </LazyMotion>
  )
}

const UpdatePill = memo(function UpdatePill({ update }: { update: UpdateState }) {
  const actionable =
    update.status === 'ready' || (update.status === 'available' && update.manualDownload)
  if (!actionable) return null
  const name = update.channel === 'beta' ? 'Cooper Beta' : 'Cooper'
  const ver = update.version ? ` v${update.version}` : ''
  const title = update.manualDownload
    ? `${name}${ver} available — click to download`
    : `${name}${ver} ready — click to restart and update`
  return (
    <button
      className="update-pill"
      title={title}
      aria-label={title}
      onClick={() => void api.installUpdate()}
    >
      <IconArrowUp size={13} stroke={2.2} className="update-pill-icon" aria-hidden />
      <span className="update-pill-label">Update</span>
    </button>
  )
})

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

function startOfTodayMs(): number {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

function shouldAutoFold(trail: TrailWithNodes, s: Snapshot, todayMs: number): boolean {
  if (s.prefs.autoFoldMode === 'never' || trail.id === s.currentTrailId) return false
  if (s.prefs.autoFoldMode === 'inactive') return true
  return trail.lastUsedAt < todayMs
}

// ── trail & node rows ─────────────────────────────────────────

interface TreeCtx {
  s: Snapshot
  liveNodes: Set<string>
  loadingNodes: Set<string>
  mutedNodes: Set<string>
  audibleNodes: Set<string>
  detourNodes: Set<string>
  todayMs: number
  editing: Editing | null
  setEditing: (e: Editing | null) => void
  openOverrides: Map<string, boolean>
  toggleFold: (id: string, currentlyOpen?: boolean) => void
  /** ⌘ is down: the current page's row shows where a ⌘-click lands. */
  cmdHeld: boolean
  /** ⇧ is down: the current page's row shows that a Shift-click opens Peek. */
  shiftHeld: boolean
  menuNodeId: string | null
  menuFolderId: string | null
  menuSectionId: string | null
  iconPickerFolderId: string | null
  setIconPickerFolderId: (id: string | null) => void
  openNodeMenu: (nodeId: string, open: boolean) => void
  openFolderMenu: (folderId: string) => void
  openSectionMenu: (sectionId: string) => void
  openTrailMenu: (target: Parameters<typeof api.trailMenu>[0]) => void
}

function SectionRow({
  section,
  childrenItems,
  trailsByFolder,
  ctx
}: {
  section: Section
  childrenItems: ({ kind: 'folder'; item: Folder } | { kind: 'trail'; item: TrailWithNodes })[]
  trailsByFolder: Map<string, TrailWithNodes[]>
  ctx: TreeCtx
}) {
  const { s, editing, setEditing } = ctx
  const open = !section.collapsed
  const renaming = editing?.kind === 'rename-section' && editing.sectionId === section.id
  const [dropHere, setDropHere] = useState<'before' | 'into' | 'after' | null>(null)
  const [dropEmpty, setDropEmpty] = useState(false)

  const totalTrails = childrenItems.reduce(
    (n, c) => n + (c.kind === 'trail' ? 1 : (trailsByFolder.get(c.item.id)?.length ?? 0)),
    0
  )

  return (
    <div className="section">
      <div
        className="row section-row"
        draggable={!renaming}
        data-menu-open={ctx.menuSectionId === section.id || undefined}
        data-drop={dropHere ?? undefined}
        onClick={() => !renaming && api.toggleSection(section.id)}
        onContextMenu={(e) => {
          if ((e.target as HTMLElement).closest('input')) return
          e.preventDefault()
          e.stopPropagation()
          ctx.openSectionMenu(section.id)
        }}
        onDragStart={(e) => {
          e.stopPropagation()
          draggingSection = section.id
          e.dataTransfer.setData(SECTION_DRAG_TYPE, section.id)
          e.dataTransfer.effectAllowed = 'move'
        }}
        onDragEnd={() => (draggingSection = null)}
        onDragOver={(e) => {
          if (!draggingNode && !draggingFolder && !draggingSection) return
          e.stopPropagation()
          const r = e.currentTarget.getBoundingClientRect()
          const rel = (e.clientY - r.top) / r.height
          if (draggingSection) {
            if (draggingSection === section.id) return setDropHere(null)
            e.preventDefault()
            e.dataTransfer.dropEffect = 'move'
            setDropHere(rel < 0.5 ? 'before' : 'after')
            return
          }
          const zone: 'before' | 'into' | 'after' = rel < 0.25 ? 'before' : rel > 0.75 ? 'after' : 'into'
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
          e.stopPropagation()
          if (!zone) return
          e.preventDefault()
          if (draggingSection) {
            void api.placeSection(draggingSection, { kind: 'section', id: section.id }, zone === 'after' ? 'after' : 'before')
            draggingSection = null
            return
          }
          if (draggingFolder) {
            if (zone === 'into') {
              void api.placeFolder(draggingFolder, { sectionId: section.id, ref: null })
            } else {
              void api.placeFolder(draggingFolder, {
                sectionId: null,
                ref: { kind: 'section', id: section.id },
                pos: zone
              })
            }
            draggingFolder = null
            return
          }
          if (!draggingNode) return
          if (zone === 'into') {
            if (draggingNode.wholeTrail) {
              void api.placeTrail(draggingNode.trailId, { folderId: null, sectionId: section.id, ref: null })
            } else {
              void api.moveNode(draggingNode.id, null, null, { folderId: null, sectionId: section.id, ref: null })
            }
          } else {
            if (draggingNode.wholeTrail) {
              void api.placeTrail(draggingNode.trailId, {
                folderId: null,
                sectionId: null,
                ref: { kind: 'section', id: section.id },
                pos: zone
              })
            } else {
              void api.moveNode(draggingNode.id, null, null, {
                folderId: null,
                sectionId: null,
                ref: { kind: 'section', id: section.id },
                pos: zone
              })
            }
          }
          draggingNode = null
        }}
      >
        <button
          className="chevron"
          aria-label={open ? 'Collapse space' : 'Expand space'}
          aria-expanded={open}
          onClick={(e) => {
            e.stopPropagation()
            void api.toggleSection(section.id)
          }}
        >
          <ChevronIcon open={open} />
        </button>
        {renaming ? (
          <InlineInput
            initial={section.name}
            commitOnBlur
            onSubmit={(v) => {
              setEditing(null)
              void api.renameSection(section.id, v)
            }}
            onCancel={() => setEditing(null)}
          />
        ) : (
          <span
            className="node-text"
            title={`${section.name}\nDouble-click to rename`}
            onDoubleClick={(e) => {
              e.stopPropagation()
              setEditing({ kind: 'rename-section', sectionId: section.id })
            }}
          >
            <span className="node-title section-title">{section.name}</span>
          </span>
        )}
        {s.prefs.showSpaceCounts && !open && totalTrails > 0 && !renaming && (
          <span className="folder-count">{totalTrails}</span>
        )}
        {!renaming && (
          <button
            className="close-btn folder-add-btn"
            aria-label="New trail in space"
            title="New trail in space"
            onClick={(e) => {
              e.stopPropagation()
              void api.newTrailInSection(section.id)
            }}
          >
            <IconPlus size={12} stroke={2} aria-hidden />
          </button>
        )}
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <m.div key="body" {...rowMotion} className="section-body">
            <AnimatePresence initial={false}>
              {childrenItems.length ? (
                childrenItems.map((entry) =>
                  entry.kind === 'folder' ? (
                    <m.div key={`folder:${entry.item.id}`} {...rowMotion} className="folder-trail-wrap">
                      <FolderRow
                        folder={entry.item}
                        trails={trailsByFolder.get(entry.item.id) ?? []}
                        depth={1}
                        ctx={ctx}
                      />
                    </m.div>
                  ) : (
                    <m.div key={entry.item.id} {...rowMotion} className="folder-trail-wrap">
                      <TrailRow
                        trail={entry.item}
                        depth={1}
                        ctx={ctx}
                        autoFold={shouldAutoFold(entry.item, s, ctx.todayMs)}
                      />
                    </m.div>
                  )
                )
              ) : (
                <div
                  className="folder-empty"
                  data-drop={dropEmpty ? 'into' : undefined}
                  onDragOver={(e) => {
                    if (!draggingNode && !draggingFolder) return
                    e.stopPropagation()
                    e.preventDefault()
                    e.dataTransfer.dropEffect = 'move'
                    setDropEmpty(true)
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropEmpty(false)
                  }}
                  onDrop={(e) => {
                    setDropEmpty(false)
                    e.stopPropagation()
                    if (!draggingNode && !draggingFolder) return
                    e.preventDefault()
                    if (draggingFolder) {
                      void api.placeFolder(draggingFolder, { sectionId: section.id, ref: null })
                      draggingFolder = null
                    } else if (draggingNode) {
                      if (draggingNode.wholeTrail) {
                        void api.placeTrail(draggingNode.trailId, { folderId: null, sectionId: section.id, ref: null })
                      } else {
                        void api.moveNode(draggingNode.id, null, null, {
                          folderId: null,
                          sectionId: section.id,
                          ref: null
                        })
                      }
                      draggingNode = null
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    ctx.openSectionMenu(section.id)
                  }}
                >
                  Empty space
                </div>
              )}
            </AnimatePresence>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function FolderRow({
  folder,
  trails,
  depth = 0,
  ctx
}: {
  folder: Folder
  trails: TrailWithNodes[]
  depth?: number
  ctx: TreeCtx
}) {
  const { s, editing, setEditing } = ctx
  const open = !folder.collapsed
  const renaming = editing?.kind === 'rename-folder' && editing.folderId === folder.id
  const [dropHere, setDropHere] = useState<'before' | 'into' | 'after' | null>(null)
  const [dropEmpty, setDropEmpty] = useState(false)

  return (
    <div className="folder">
      <div
        className="row folder-row"
        style={{ paddingLeft: 4 + depth * 16 }}
        draggable={!renaming}
        data-menu-open={ctx.menuFolderId === folder.id || ctx.iconPickerFolderId === folder.id || undefined}
        data-drop={dropHere ?? undefined}
        onClick={() => !renaming && api.toggleFolder(folder.id)}
        onContextMenu={(e) => {
          if ((e.target as HTMLElement).closest('input')) return
          e.preventDefault()
          e.stopPropagation()
          ctx.openFolderMenu(folder.id)
        }}
        onDragStart={(e) => {
          e.stopPropagation()
          draggingFolder = folder.id
          e.dataTransfer.setData(FOLDER_DRAG_TYPE, folder.id)
          e.dataTransfer.effectAllowed = 'move'
        }}
        onDragEnd={() => (draggingFolder = null)}
        onDragOver={(e) => {
          if (!draggingNode && !draggingFolder && !draggingSection) return
          const r = e.currentTarget.getBoundingClientRect()
          const rel = (e.clientY - r.top) / r.height
          if (draggingSection) {
            if (folder.sectionId) return setDropHere(null)
            e.stopPropagation()
            e.preventDefault()
            e.dataTransfer.dropEffect = 'move'
            setDropHere(rel < 0.5 ? 'before' : 'after')
            return
          }
          e.stopPropagation()
          if (draggingFolder) {
            if (draggingFolder === folder.id) return setDropHere(null)
            e.preventDefault()
            e.dataTransfer.dropEffect = 'move'
            setDropHere(rel < 0.5 ? 'before' : 'after')
            return
          }
          if (!draggingNode) return
          const zone: 'before' | 'into' | 'after' = rel < 0.25 ? 'before' : rel > 0.75 ? 'after' : 'into'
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
          e.stopPropagation()
          if (!zone) return
          e.preventDefault()
          if (draggingSection) {
            void api.placeSection(draggingSection, { kind: 'folder', id: folder.id }, zone === 'after' ? 'after' : 'before')
            draggingSection = null
            return
          }
          if (draggingFolder) {
            void api.placeFolder(draggingFolder, {
              sectionId: folder.sectionId,
              ref: { kind: 'folder', id: folder.id },
              pos: zone === 'after' ? 'after' : 'before'
            })
            draggingFolder = null
            return
          }
          if (!draggingNode) return
          if (zone === 'into') {
            if (draggingNode.wholeTrail) {
              void api.placeTrail(draggingNode.trailId, { folderId: folder.id, sectionId: null, ref: null })
            } else {
              void api.moveNode(draggingNode.id, null, null, { folderId: folder.id, sectionId: null, ref: null })
            }
          } else {
            if (draggingNode.wholeTrail) {
              void api.placeTrail(draggingNode.trailId, {
                folderId: null,
                sectionId: folder.sectionId,
                ref: { kind: 'folder', id: folder.id },
                pos: zone
              })
            } else {
              void api.moveNode(draggingNode.id, null, null, {
                folderId: null,
                sectionId: folder.sectionId,
                ref: { kind: 'folder', id: folder.id },
                pos: zone
              })
            }
          }
          draggingNode = null
        }}
      >
        <button
          className="chevron"
          aria-label={open ? 'Collapse folder' : 'Expand folder'}
          aria-expanded={open}
          onClick={(e) => {
            e.stopPropagation()
            void api.toggleFolder(folder.id)
          }}
        >
          <ChevronIcon open={open} />
        </button>
        <FolderIconButton
          icon={folder.icon}
          folderOpen={open}
          open={ctx.iconPickerFolderId === folder.id}
          onOpenChange={(next) => ctx.setIconPickerFolderId(next ? folder.id : null)}
          onPick={(icon) => void api.setFolderIcon(folder.id, icon)}
        />
        {renaming ? (
          <InlineInput
            initial={folder.name}
            commitOnBlur
            onSubmit={(v) => {
              setEditing(null)
              void api.renameFolder(folder.id, v)
            }}
            onCancel={() => setEditing(null)}
          />
        ) : (
          <span
            className="node-text"
            title={`${folder.name}\nDouble-click to rename`}
            onDoubleClick={(e) => {
              e.stopPropagation()
              setEditing({ kind: 'rename-folder', folderId: folder.id })
            }}
          >
            <span className="node-title folder-title">{folder.name}</span>
          </span>
        )}
        {!open && trails.length > 0 && !renaming && <span className="folder-count">{trails.length}</span>}
        {!renaming && (
          <button
            className="close-btn folder-add-btn"
            aria-label="New trail in folder"
            title="New trail in folder"
            onClick={(e) => {
              e.stopPropagation()
              void api.newTrailInFolder(folder.id)
            }}
          >
            <IconPlus size={12} stroke={2} aria-hidden />
          </button>
        )}
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <m.div key="body" {...rowMotion} className="folder-body">
            <AnimatePresence initial={false}>
              {trails.length ? (
                trails.map((trail) => (
                  <m.div key={trail.id} {...rowMotion} className="folder-trail-wrap">
                    <TrailRow
                      trail={trail}
                      depth={depth + 1}
                      ctx={ctx}
                      autoFold={shouldAutoFold(trail, s, ctx.todayMs)}
                    />
                  </m.div>
                ))
              ) : (
                <div
                  className="folder-empty"
                  style={{ paddingLeft: 44 + depth * 16 }}
                  data-drop={dropEmpty ? 'into' : undefined}
                  onDragOver={(e) => {
                    if (!draggingNode) return
                    e.stopPropagation()
                    e.preventDefault()
                    e.dataTransfer.dropEffect = 'move'
                    setDropEmpty(true)
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropEmpty(false)
                  }}
                  onDrop={(e) => {
                    setDropEmpty(false)
                    e.stopPropagation()
                    if (!draggingNode) return
                    e.preventDefault()
                    if (draggingNode.wholeTrail) {
                      void api.placeTrail(draggingNode.trailId, { folderId: folder.id, sectionId: null, ref: null })
                    } else {
                      void api.moveNode(draggingNode.id, null, null, { folderId: folder.id, sectionId: null, ref: null })
                    }
                    draggingNode = null
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    ctx.openFolderMenu(folder.id)
                  }}
                >
                  Empty folder
                </div>
              )}
            </AnimatePresence>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function TrailRow({
  trail,
  depth = 0,
  ctx,
  autoFold
}: {
  trail: TrailWithNodes
  depth?: number
  ctx: TreeCtx
  autoFold: boolean
}) {
  const { s, setEditing, openTrailMenu } = ctx
  const byParent = useMemo(() => {
    const m = new Map<string | null, TrailNode[]>()
    for (const n of trail.nodes) {
      const arr = m.get(n.parentId)
      if (arr) arr.push(n)
      else m.set(n.parentId, [n])
    }
    return m
  }, [trail.nodes])
  const roots = byParent.get(null) ?? []
  const isCurrent = s.currentTrailId === trail.id

  // An empty trail is just an address row; once a page loads, that
  // page *is* the top of the trail.
  if (roots.length === 0) {
    return (
      <NewTrailRow
        trail={trail}
        depth={depth}
        isCurrent={isCurrent}
        prefs={s.prefs}
        onDone={() => setEditing(null)}
        onContextMenu={() => openTrailMenu({ kind: 'empty', trailId: trail.id })}
      />
    )
  }

  return (
    <div className="trail">
      <AnimatePresence initial={false}>
        {roots.map((n) => (
          <m.div key={n.id} {...rowMotion}>
            <NodeRow node={n} depth={depth} byParent={byParent} ctx={ctx} trail={trail} autoFold={autoFold} />
          </m.div>
        ))}
      </AnimatePresence>
    </div>
  )
}

type Suggestion =
  | { kind: 'go'; input: string; isUrl: boolean; shortcutName?: string }
  | { kind: 'search'; input: string }
  | { kind: 'page'; input: string; hit: SearchHit }

/**
 * A new trail's address row. While it has focus, the trails below fade away
 * and their space shows what browsers show under the address bar: the typed
 * text, query completions, and pages you've been to.
 */
function NewTrailRow({
  trail,
  depth = 0,
  isCurrent,
  prefs,
  onDone,
  onContextMenu
}: {
  trail: TrailWithNodes
  depth?: number
  isCurrent: boolean
  prefs: Snapshot['prefs']
  onDone: () => void
  onContextMenu: () => void
}) {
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
          const trimmed = query.trim()
          const isDirect =
            !!matchSiteShortcut(trimmed, prefs.siteShortcuts) ||
            (!!trimmed && !resolveInput(trimmed, '\u0000').startsWith('\u0000'))
          const hasSuggestions = r.searches.length > 0 || r.pages.length > 0
          setSel(prefs.returnTakesTopSuggestion && trimmed && !isDirect && hasSuggestions ? 1 : 0)
        }),
      query ? 70 : 0
    )
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [query, focused, prefs.returnTakesTopSuggestion, prefs.siteShortcuts])

  const q = query.trim()
  const shortcutHit = matchSiteShortcut(q, prefs.siteShortcuts)
  const items: Suggestion[] = [
    ...(q
      ? [
          {
            kind: 'go' as const,
            input: q,
            isUrl: !shortcutHit && !resolveInput(q, '\u0000').startsWith('\u0000'),
            shortcutName: shortcutHit?.shortcut.name
          }
        ]
      : []),
    ...found.searches.map((s) => ({ kind: 'search' as const, input: s })),
    ...found.pages.map((hit) => ({ kind: 'page' as const, input: hit.url, hit }))
  ]
  const submit = (v: string, engine?: SearchEngineId) => {
    if (!v.trim()) return
    onDone()
    void api.submitTrail(trail.id, v, engine)
  }

  return (
    <div className="trail new-trail">
      <div
        className="row trail-row"
        style={{ paddingLeft: 4 + depth * 16 }}
        data-active={isCurrent || undefined}
        onContextMenu={(e) => {
          if ((e.target as HTMLElement).closest('input')) return
          e.preventDefault()
          e.stopPropagation()
          onContextMenu()
        }}
      >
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
            if (e.key === 'Enter') {
              const altEngine = e.shiftKey && prefs.shiftReturnEngine ? prefs.shiftReturnEngine : undefined
              submit(altEngine ? query : (items[sel]?.input ?? query), altEngine)
            }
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
          <m.div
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
              onPointerEnter={() => setSel(i)}
              onClick={() => submit(it.input)}
            >
              <span className="chevron" aria-hidden />
              {it.kind === 'page' ? (
                <Favicon src={it.hit.favicon} url={it.hit.url} loading={false} />
              ) : (
                <span className="favicon favicon-glyph" aria-hidden>
                  {it.kind === 'go' && it.isUrl ? <IconWorldFilled size={14} /> : <SearchIcon />}
                </span>
              )}
              <span className="suggest-label">
                {it.kind === 'page' ? pageLabel(it.hit.title, it.hit.url) : it.input}
              </span>
              {it.kind === 'go' && (
                <span className="suggest-hint">
                  {it.shortcutName ? `Search ${it.shortcutName}` : it.isUrl ? 'Go to' : 'Search'}
                </span>
              )}
            </div>
          ))}
          </m.div>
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
let draggingFolder: string | null = null
let draggingSection: string | null = null
let draggingPin: string | null = null

const PIN_COLUMNS = 4

type PinTipContent = {
  id: string
  align: 'start' | 'center' | 'end'
  name: string
  detail: string
  hint: string | null
}

/**
 * Hover label for the icon-only pin tiles. Waits a beat the first time, then
 * follows instantly while you scan across neighbours. Positioned inside the
 * pin bar (the space slide is transformed, so `position: fixed` won't do).
 */
function usePinTip(barRef: { current: HTMLDivElement | null }) {
  const [content, setContent] = useState<PinTipContent | null>(null)
  const [pos, setPos] = useState({ x: 0, y: 0 })
  const [shown, setShown] = useState(false)
  const [instant, setInstant] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const shownRef = useRef(false)
  const warmUntil = useRef(0)

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  const show = (el: HTMLElement, next: PinTipContent, now: boolean) => {
    const bar = barRef.current
    if (!bar) return
    const b = bar.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    const x = next.align === 'start' ? r.left - b.left : next.align === 'end' ? r.right - b.left : r.left - b.left + r.width / 2
    setPos({ x, y: r.bottom - b.top + 6 })
    setContent(next)
    setInstant(now)
    shownRef.current = true
    setShown(true)
  }

  return {
    content,
    shown,
    instant,
    x: pos.x,
    y: pos.y,
    enter(el: HTMLElement, next: PinTipContent) {
      if (timer.current) clearTimeout(timer.current)
      if (shownRef.current || performance.now() < warmUntil.current) show(el, next, true)
      else timer.current = setTimeout(() => show(el, next, false), 450)
    },
    leave() {
      if (timer.current) clearTimeout(timer.current)
      if (shownRef.current) warmUntil.current = performance.now() + 400
      shownRef.current = false
      setInstant(false)
      setShown(false)
    },
    /** Clicking, dragging or opening the menu: gone now, and no warm follow-up. */
    dismiss() {
      if (timer.current) clearTimeout(timer.current)
      warmUntil.current = 0
      shownRef.current = false
      setInstant(true)
      setShown(false)
    }
  }
}

/** Arc-style Pinned Favorite tiles at the top of the sidebar (per profile). */
function PinnedBar({
  s,
  livePins,
  loadingPins,
  editing,
  setEditing,
  menuPinId,
  openPinMenu,
  showDropZone
}: {
  s: Snapshot
  livePins: Set<string>
  loadingPins: Set<string>
  editing: Editing | null
  setEditing: (e: Editing | null) => void
  menuPinId: string | null
  openPinMenu: (pinId: string) => void
  showDropZone: boolean
}) {
  const [dropOnBar, setDropOnBar] = useState(false)
  const [dropPinId, setDropPinId] = useState<string | null>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const tip = usePinTip(barRef)
  // Pins present when this bar mounted (app start, space switch) appear as-is;
  // only ones added while it's on screen get the settle-in animation.
  const knownPins = useRef<Set<string> | null>(null)
  if (knownPins.current === null) knownPins.current = new Set(s.pins.map((p) => p.id))
  const freshPins = s.pins.filter((p) => !knownPins.current!.has(p.id)).map((p) => p.id)
  useEffect(() => {
    for (const p of s.pins) knownPins.current!.add(p.id)
  }, [s.pins])
  const editingPin =
    editing && (editing.kind === 'edit-pin-url' || editing.kind === 'rename-pin')
      ? s.pins.find((p) => p.id === editing.pinId) ?? null
      : null

  if (s.pins.length === 0 && !showDropZone) return null

  return (
    <div
      ref={barRef}
      className="pin-bar"
      data-empty={s.pins.length === 0 || undefined}
      data-drop={dropOnBar || undefined}
      onDragOver={(e) => {
        if (!draggingNode && !draggingPin) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        setDropOnBar(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setDropOnBar(false)
          setDropPinId(null)
        }
      }}
      onDrop={(e) => {
        setDropOnBar(false)
        setDropPinId(null)
        if (!draggingNode && !draggingPin) return
        e.preventDefault()
        e.stopPropagation()
        if (draggingPin) {
          void api.reorderPin(draggingPin, null)
          draggingPin = null
        } else if (draggingNode) {
          void api.pinNode(draggingNode.id, { removeTrail: draggingNode.wholeTrail, beforePinId: null })
          draggingNode = null
        }
      }}
    >
      {s.pins.length > 0 ? (
        <div className="pin-grid" role="list" aria-label="Pinned tabs">
          {s.pins.map((pin, index) => {
            const active = s.activePinId === pin.id && !s.downloadsOpen
            const live = livePins.has(pin.id)
            const loading = loadingPins.has(pin.id)
            const away = pin.url !== pin.pinnedUrl
            const label = pin.customTitle && pin.title ? pin.title : pageLabel(pin.title, pin.url || pin.pinnedUrl)
            const host = siteLabel(pin.pinnedUrl)
            return (
              <div
                key={pin.id}
                role="listitem"
                className="pin-tile"
                draggable
                data-active={active || undefined}
                data-fresh={freshPins.includes(pin.id) || undefined}
                data-unloaded={!live && !active ? '' : undefined}
                data-loading={loading || undefined}
                data-menu-open={menuPinId === pin.id || undefined}
                data-drop={dropPinId === pin.id ? 'before' : undefined}
                aria-label={label}
                onMouseEnter={(e) => {
                  if (draggingPin || draggingNode || menuPinId) return
                  tip.enter(e.currentTarget, {
                    id: pin.id,
                    align: index % PIN_COLUMNS === 0 ? 'start' : index % PIN_COLUMNS === PIN_COLUMNS - 1 ? 'end' : 'center',
                    name: label,
                    detail: `${away ? pin.title || pin.url : host}${!live && !active ? ' · asleep' : ''}`,
                    hint: away ? 'Double-click to go back' : null
                  })
                }}
                onMouseLeave={() => tip.leave()}
                onMouseDownCapture={() => tip.dismiss()}
                onClick={() => void api.selectPin(pin.id)}
                onDoubleClick={() => {
                  if (away) void api.resetPin(pin.id)
                }}
                onMouseDown={(e) => e.button === 1 && e.preventDefault()}
                onAuxClick={(e) => {
                  if (e.button !== 1) return
                  e.preventDefault()
                  void api.unloadPin(pin.id)
                }}
                onContextMenu={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  tip.dismiss()
                  openPinMenu(pin.id)
                }}
                onDragStart={(e) => {
                  e.stopPropagation()
                  tip.dismiss()
                  draggingPin = pin.id
                  e.dataTransfer.setData(PIN_DRAG_TYPE, pin.id)
                  e.dataTransfer.effectAllowed = 'move'
                }}
                onDragEnd={() => {
                  draggingPin = null
                  setDropPinId(null)
                }}
                onDragOver={(e) => {
                  if (!draggingPin && !draggingNode) return
                  if (draggingPin === pin.id) return setDropPinId(null)
                  e.preventDefault()
                  e.stopPropagation()
                  e.dataTransfer.dropEffect = 'move'
                  setDropPinId(pin.id)
                  setDropOnBar(false)
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropPinId(null)
                }}
                onDrop={(e) => {
                  setDropPinId(null)
                  setDropOnBar(false)
                  e.preventDefault()
                  e.stopPropagation()
                  if (draggingPin) {
                    void api.reorderPin(draggingPin, pin.id)
                    draggingPin = null
                  } else if (draggingNode) {
                    void api.pinNode(draggingNode.id, { removeTrail: draggingNode.wholeTrail, beforePinId: pin.id })
                    draggingNode = null
                  }
                }}
              >
                <PinGlyph pin={pin} lettersOnly={s.prefs.trailIcons === 'letters'} />
                {away && <span className="pin-away-dot" aria-hidden />}
              </div>
            )
          })}
        </div>
      ) : (
        <div className="pin-drop-empty">Drop here to pin</div>
      )}

      {tip.content && (
        <div
          className="pin-tip"
          role="tooltip"
          data-align={tip.content.align}
          data-show={tip.shown || undefined}
          data-instant={tip.instant || undefined}
          style={{ left: tip.x, top: tip.y }}
        >
          <span className="pin-tip-name">{tip.content.name}</span>
          {tip.content.detail && <span className="pin-tip-detail">{tip.content.detail}</span>}
          {tip.content.hint && <span className="pin-tip-detail">{tip.content.hint}</span>}
        </div>
      )}

      {editingPin && (editing?.kind === 'edit-pin-url' || editing?.kind === 'rename-pin') && (
        <div className="pin-editor">
          <span className="pin-editor-label">
            {editing.kind === 'edit-pin-url' ? 'Pinned URL' : 'Pin name'}
          </span>
          <InlineInput
            initial={editing.kind === 'edit-pin-url' ? editingPin.pinnedUrl : editingPin.title}
            placeholder={editing.kind === 'edit-pin-url' ? 'https://…' : siteLabel(editingPin.pinnedUrl)}
            onSubmit={(v) => {
              const kind = editing.kind
              setEditing(null)
              if (kind === 'edit-pin-url') void api.setPinUrl(editingPin.id, v)
              else void api.renamePin(editingPin.id, v)
            }}
            onCancel={() => setEditing(null)}
          />
        </div>
      )}
    </div>
  )
}

const PinGlyph = memo(function PinGlyph({ pin, lettersOnly }: { pin: Pin; lettersOnly: boolean }) {
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [pin.favicon])
  const showImg = !lettersOnly && !!pin.favicon && !broken
  return (
    <span className="pin-favicon" aria-hidden>
      {showImg ? (
        <img src={pin.favicon!} alt="" onError={() => setBroken(true)} />
      ) : (
        <span>{(siteLabel(pin.pinnedUrl || pin.url) || '?').slice(0, 1).toUpperCase()}</span>
      )}
    </span>
  )
})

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
  const { s, liveNodes, loadingNodes, mutedNodes, audibleNodes, detourNodes, editing, setEditing, openOverrides, toggleFold } = ctx
  const kids = byParent.get(node.id) ?? []
  const open = openOverrides.get(node.id) ?? !autoFold
  const active = s.currentNodeId === node.id && !s.downloadsOpen && !s.activePinId
  const live = liveNodes.has(node.id)
  const loading = loadingNodes.has(node.id)
  const sound = mutedNodes.has(node.id) ? 'muted' : audibleNodes.has(node.id) ? 'playing' : null
  const detour = detourNodes.has(node.id)
  const editingThis = editing?.kind === 'node' && editing.nodeId === node.id
  const isTop = node.parentId === null
  const renaming = isTop && editing?.kind === 'rename' && editing.trailId === trail.id
  const pageName = pageLabel(node.title, node.url)
  // The top page carries the trail's custom name, if it has one.
  const main = isTop && trail.customTitle ? trail.title : pageName
  const ref = useRef<HTMLDivElement>(null)
  const [dropHere, setDropHere] = useState<'before' | 'into' | 'after' | null>(null)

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
          const r = e.currentTarget.getBoundingClientRect()
          const rel = (e.clientY - r.top) / r.height
          if (draggingSection) {
            if (!isTop || trail.folderId || trail.sectionId) return setDropHere(null)
            e.stopPropagation()
            e.preventDefault()
            e.dataTransfer.dropEffect = 'move'
            setDropHere(rel < 0.5 ? 'before' : 'after')
            return
          }
          if (draggingFolder) {
            if (!isTop || trail.folderId) return setDropHere(null)
            e.stopPropagation()
            e.preventDefault()
            e.dataTransfer.dropEffect = 'move'
            setDropHere(rel < 0.5 ? 'before' : 'after')
            return
          }
          if (!draggingNode) return
          e.stopPropagation()
          // Top / bottom edges of a trail's top page reorder above or below; middle nests under the page.
          const zone: 'before' | 'into' | 'after' = isTop
            ? rel < 0.28
              ? 'before'
              : rel > 0.72
                ? 'after'
                : 'into'
            : 'into'
          // Over its own branch: nothing to do, and not the list's drop either.
          if (zone === 'into' && draggingNode.branch.has(node.id)) return setDropHere(null)
          if ((zone === 'before' || zone === 'after') && draggingNode.wholeTrail && draggingNode.trailId === trail.id) {
            return setDropHere(null)
          }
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
          if (!zone) return
          e.preventDefault()
          if (draggingSection) {
            void api.placeSection(draggingSection, { kind: 'trail', id: trail.id }, zone === 'after' ? 'after' : 'before')
            draggingSection = null
            return
          }
          if (draggingFolder) {
            void api.placeFolder(draggingFolder, {
              sectionId: trail.sectionId,
              ref: { kind: 'trail', id: trail.id },
              pos: zone === 'after' ? 'after' : 'before'
            })
            draggingFolder = null
            return
          }
          if (!draggingNode) return
          if (zone === 'before' || zone === 'after') {
            if (draggingNode.wholeTrail) {
              void api.placeTrail(draggingNode.trailId, {
                folderId: trail.folderId,
                sectionId: trail.sectionId,
                ref: { kind: 'trail', id: trail.id },
                pos: zone
              })
            } else {
              void api.moveNode(draggingNode.id, null, null, {
                folderId: trail.folderId,
                sectionId: trail.sectionId,
                ref: { kind: 'trail', id: trail.id },
                pos: zone
              })
            }
          } else {
            void api.moveNode(draggingNode.id, node.id)
            // Show what just landed here.
            if (!open) toggleFold(node.id, false)
          }
          draggingNode = null
        }}
        className="row node-row"
        style={{ paddingLeft: 4 + depth * 16 }}
        data-active={active || undefined}
        data-menu-open={ctx.menuNodeId === node.id || undefined}
        data-unloaded={!live || undefined}
        data-sound={sound || undefined}
        onMouseEnter={() => {
          if (!live && !editingThis && !draggingNode) void api.hoverPage(node.id)
        }}
        onMouseLeave={() => { if (!live) void api.hoverPage(null) }}
        onClick={() => !editingThis && api.selectNode(node.id)}
        onContextMenu={(e) => {
          if ((e.target as HTMLElement).closest('input')) return
          e.preventDefault()
          e.stopPropagation()
          ctx.openNodeMenu(node.id, open)
        }}
        // Middle-click action on a sidebar row (no autoscroll cursor on press).
        onMouseDown={(e) => e.button === 1 && s.prefs.middleClickRow !== 'none' && e.preventDefault()}
        onAuxClick={(e) => {
          if (e.button !== 1 || s.prefs.middleClickRow === 'none') return
          e.preventDefault()
          if (s.prefs.middleClickRow === 'close') void api.closeNode(node.id, s.prefs.defaultCloseMode)
          else void api.unloadNode(node.id)
        }}
      >
        <button
          className="chevron"
          aria-label={open ? 'Collapse branch' : 'Expand branch'}
          aria-expanded={kids.length ? open : undefined}
          disabled={!kids.length}
          onClick={(e) => {
            e.stopPropagation()
            toggleFold(node.id, open)
          }}
        >
          {kids.length ? <ChevronIcon open={open} /> : <span className="dot" />}
        </button>
        <LoadLayer loading={loading} progress={s.loadProgress[node.id]} />
        <button
          className="favicon-btn"
          aria-label="Reload page"
          title="Reload"
          onClick={(e) => {
            e.stopPropagation()
            void api.reloadNode(node.id)
          }}
        >
          <Favicon
            src={node.favicon}
            url={node.url}
            loading={detour}
            lettersOnly={s.prefs.trailIcons === 'letters'}
          />
          <IconReload className="favicon-reload" size={14} stroke={2} aria-hidden />
        </button>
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
        {sound && (
          // Sound sits at the row's right end; on hover it steps aside for the close button.
          <button
            className="row-sound"
            aria-label={sound === 'muted' ? 'Unmute page' : 'Mute page'}
            title={sound === 'muted' ? 'Unmute' : 'Mute'}
            onClick={(e) => {
              e.stopPropagation()
              void api.toggleMute(node.id)
            }}
          >
            {sound === 'muted' ? <IconVolumeOff size={14} stroke={1.75} aria-hidden /> : <IconVolume size={14} stroke={1.75} aria-hidden />}
          </button>
        )}
        {active && (ctx.cmdHeld || ctx.shiftHeld) && !editingThis && !renaming ? (
          ctx.cmdHeld ? (
            // ⌘/Ctrl held: a link clicked now opens under this page.
            <span className="close-btn branch-hint" title={`${modClickLabel()}ed links open under this page`}>
              <IconGitBranch size={12} stroke={2} aria-hidden />
            </span>
          ) : (
            // ⇧ held: a link clicked now opens in Peek.
            <span className="close-btn branch-hint" title="Shift-clicked links open in Peek">
              <IconEyeFilled size={12} aria-hidden />
            </span>
          )
        ) : (
          <CloseButton
            label={
              s.prefs.defaultCloseMode === 'branch'
                ? `Close branch (${altClickLabel()} closes only this page)`
                : `Close page (${altClickLabel()} closes its whole branch)`
            }
            onClose={(alt) => {
              const mode = alt
                ? s.prefs.defaultCloseMode === 'branch'
                  ? 'page'
                  : 'branch'
                : s.prefs.defaultCloseMode
              return api.closeNode(node.id, mode)
            }}
          />
        )}
      </div>
      {kids.length > 0 && (
        <AnimatePresence initial={false}>
          {open &&
            kids.map((k) => (
              <m.div key={k.id} {...rowMotion}>
                <NodeRow node={k} depth={depth + 1} byParent={byParent} ctx={ctx} trail={trail} />
              </m.div>
            ))}
        </AnimatePresence>
      )}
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
  commitOnBlur = false,
  onSubmit,
  onCancel
}: {
  initial?: string
  placeholder?: string
  autoFocus?: boolean
  commitOnBlur?: boolean
  onSubmit: (v: string) => void
  onCancel: () => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  const done = useRef(false)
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
        e.stopPropagation()
        if (e.key === 'Enter') {
          done.current = true
          onSubmit(e.currentTarget.value)
        }
        if (e.key === 'Escape') {
          done.current = true
          e.currentTarget.blur()
          onCancel()
        }
      }}
      onBlur={(e) => {
        if (done.current) return
        done.current = true
        if (commitOnBlur) onSubmit(e.currentTarget.value)
        else if (initial) onCancel()
      }}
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
  return (
    <span
      className="load-layer"
      data-done={done || undefined}
      style={{ clipPath: `inset(0 ${((1 - p) * 100).toFixed(2)}% 0 0)` }}
      aria-hidden
    />
  )
}

const Favicon = memo(function Favicon({
  src,
  url,
  loading,
  lettersOnly = false
}: {
  src: string | null
  url: string
  loading: boolean
  lettersOnly?: boolean
}) {
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [src])
  const showImg = !lettersOnly && !!src && !broken
  return (
    <span className="favicon" data-loading={loading || undefined} aria-hidden>
      {showImg ? <img src={src!} alt="" onError={() => setBroken(true)} /> : <span>{(siteLabel(url) || '?').slice(0, 1).toUpperCase()}</span>}
    </span>
  )
})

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
  return <IconSearch size={14} stroke={2} aria-hidden />
}

function SidebarIcon() {
  return <IconLayoutSidebarFilled size={16} aria-hidden />
}

/** Tabler's filled stack-2 with a + badge cut into its corner (Tabler has no filled stack-plus). */
function NewSpaceIcon() {
  // useId can include characters a url(#…) reference won't parse.
  const mask = 'new-space-' + useId().replace(/[^\w-]/g, '')
  return (
    <svg width={16} height={16} viewBox="0 0 24 24" aria-hidden>
      <mask id={mask}>
        <rect width="24" height="24" fill="#fff" />
        <circle cx="19" cy="19" r="6" fill="#000" />
      </mask>
      <path
        fill="currentColor"
        mask={`url(#${mask})`}
        d="M20.894 15.553a1 1 0 0 1 -.447 1.341l-8 4a1 1 0 0 1 -.894 0l-8 -4a1 1 0 0 1 .894 -1.788l7.553 3.774l7.554 -3.775a1 1 0 0 1 1.341 .447m0 -4a1 1 0 0 1 -.447 1.341l-8 4a1 1 0 0 1 -.894 0l-8 -4a1 1 0 0 1 .894 -1.788l7.552 3.775l7.554 -3.775a1 1 0 0 1 1.341 .447m-8.887 -8.552q .056 0 .111 .007l.111 .02l.086 .024l.012 .006l.012 .002l.029 .014l.05 .019l.016 .009l.012 .005l8 4a1 1 0 0 1 0 1.788l-8 4a1 1 0 0 1 -.894 0l-8 -4a1 1 0 0 1 0 -1.788l8 -4l.011 -.005l.018 -.01l.078 -.032l.011 -.002l.013 -.006l.086 -.024l.11 -.02l.056 -.005z"
      />
      <path d="M19 16v6M16 19h6" stroke="currentColor" strokeWidth={2} strokeLinecap="round" fill="none" />
    </svg>
  )
}

/**
 * Swiping back/forward: a snapshot of the page (main sends it; the real page
 * hides once it's up) slides aside and shrinks, pulling against resistance,
 * over a darker well with a chevron. The chevron firms up once letting go will
 * go. This view sits under the page, so it can draw there.
 */
