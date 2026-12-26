import { AgentRing, AgentTwist } from './AgentTwist'
import { AgentFace, type AgentFaceState } from './AgentFace'
import {
  IconArrowBackUp,
  IconKey,
  IconLock,
  IconCircleArrowDown,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconCopy,
  IconEye,
  IconGitBranch,
  IconLayoutSidebarSolid,
  IconMenu2,
  IconPath,
  IconPlus,
  IconReload,
  IconSearch,
  IconSettings,
  IconVolume,
  IconVolumeOff,
  IconWorld,
  IconX
} from './icons'
import { AnimatePresence, LazyMotion, MotionConfig, domAnimation, m } from 'motion/react'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type {
  AgentTabSummary,
  Folder,
  PeekBackdrop,
  Pin,
  SearchHit,
  Section,
  Snapshot,
  Suggestions,
  PathNode,
  PathWithNodes,
  UnpinPlace,
  UpdateState
} from '../../shared/types'
import { applySidebarUpdate } from '../../shared/sidebar-state'
import { DEFAULT_SETTINGS, SIDEBAR_MAX, SIDEBAR_MIN, SIDEBAR_TOGGLE_MS, type SearchEngineId } from '../../shared/settings'
import { LoadLayer } from './LoadLayer'
import { paintRoot, windowColor } from './tint'
import { altClickLabel, isMac, modClickLabel } from '../../shared/platform'
import { shortcutHint } from '../../shared/shortcuts'
import { matchSiteShortcut, resolveInput, siteLabel } from '../../shared/url'
import { groupTabs, visibleRowsInOrder } from './tab-selection'
import { DownloadsButton } from './Downloads'
import { ExtensionsButton } from './ExtensionsButton'
import { SiteControlsButton } from './SiteControlsButton'
import { AutoFileSites } from './AutoFileSites'
import { Favicon } from './Favicon'
import { FolderIconButton } from './IconPicker'
import { MediaPlayer } from './MediaPlayer'
import { SpacebarToast, type ToastMessage } from './SpacebarToast'
import { WhatsNewCard } from './WhatsNewCard'
import { FOLDER_DRAG_TYPE, PIN_DRAG_TYPE, SECTION_DRAG_TYPE, SpaceSlide, SpaceSwitcher, PATH_DRAG_TYPE, useSpaceSwipe } from './Spaces'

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
  | { kind: 'path'; pathId: string }
  | { kind: 'rename'; pathId: string }
  | { kind: 'rename-folder'; folderId: string }
  | { kind: 'rename-section'; sectionId: string }
  | { kind: 'rename-pin'; pinId: string }
  | { kind: 'edit-pin-url'; pinId: string }
  | { kind: 'pin-address'; pinId: string }
  | { kind: 'node'; nodeId: string }

export function App() {
  const [s, setS] = useState<Snapshot | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [renamingSpace, setRenamingSpace] = useState<string | null>(null)
  const [dropOnList, setDropOnList] = useState(false)
  const [draggingNodeActive, setDraggingNodeActive] = useState(false)
  // What a drop below the paths would do, shown as a tile for the whole sidebar drag.
  const [listDrag, setListDrag] = useState<'new' | 'end' | 'unpin' | null>(null)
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
      setListDrag(
        draggingPin
          ? 'unpin'
          : draggingSection || draggingFolder || draggingNode?.wholePath
            ? 'end'
            : draggingNode
              ? 'new'
              : null
      )
    }
    const off = () => {
      setDropOnList(false)
      setDraggingNodeActive(false)
      setListDrag(null)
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
  useEffect(() => {
    const online = () => void api.retryUpdatesWhenOnline()
    window.addEventListener('online', online)
    return () => window.removeEventListener('online', online)
  }, [])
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
  const [ruleFolderId, setRuleFolderId] = useState<string | null>(null)
  const [iconPickerFolderId, setIconPickerFolderId] = useState<string | null>(null)
  const [selectedRows, setSelectedRows] = useState<Set<string>>(() => new Set())
  const selectionAnchorRef = useRef<string | null>(null)
  const contextMenuOpen = useRef(false)

  const clearSelection = useCallback(() => {
    setSelectedRows((prev) => (prev.size === 0 ? prev : new Set()))
    selectionAnchorRef.current = null
  }, [])

  const closeSelection = useCallback(() => {
    if (!selectedRows.size) return
    void api.closeSelection([...selectedRows])
    clearSelection()
  }, [selectedRows, clearSelection])

  useEffect(() => {
    setSelectedRows(new Set())
    setRuleFolderId(null)
    selectionAnchorRef.current = null
  }, [s?.activeSpaceId])

  useEffect(() => {
    if (!s) return
    const valid = new Set(s.paths.flatMap((p) => p.nodes.map((n) => n.id)))
    for (const folder of s.folders) valid.add(folder.id)
    setSelectedRows((prev) => {
      if (prev.size === 0) return prev
      let changed = false
      const next = new Set<string>()
      for (const id of prev) {
        if (valid.has(id)) next.add(id)
        else changed = true
      }
      return changed ? next : prev
    })
  }, [s?.paths, s?.folders])

  useEffect(() => {
    if (selectedRows.size === 0) return
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      if (e.key === 'Escape') {
        e.preventDefault()
        clearSelection()
      } else if ((e.key === 'Backspace' || e.key === 'Delete') && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        closeSelection()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedRows.size, clearSelection, closeSelection])

  const lastFolded = useRef('')
  useEffect(() => {
    if (!s) return
    const today = startOfTodayMs()
    const ids = s.paths.flatMap(path => path.nodes.filter(n =>
      !(openOverrides.get(n.id) ?? (n.parentId !== null || !shouldAutoFold(path, s, today)))
    ).map(n => n.id))
    const key = ids.join(',')
    if (key !== lastFolded.current) {
      lastFolded.current = key
      void api.reportFolded(ids)
    }
  }, [s, openOverrides])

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
            const path = snap?.paths.find((t) => t.nodes.some((n) => n.id === id))
            const node = path?.nodes.find((n) => n.id === id)
            const autoFold = !!(snap && path && node && node.parentId === null && shouldAutoFold(path, snap, startOfTodayMs()))
            wasOpen = !autoFold
          }
        }
        next.set(id, !wasOpen)
        return next
      }),
    []
  )

  // Whenever the active page changes, ensure every ancestor above it (and the active
  // page's own path) is expanded so you're never on a tab under a collapsed parent.
  useLayoutEffect(() => {
    if (!s?.currentNodeId || !s.currentPathId) return
    const path = s.paths.find((t) => t.id === s.currentPathId)
    if (!path) return
    const byId = new Map(path.nodes.map((n) => [n.id, n]))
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
  }, [s?.currentNodeId, s?.currentPathId])

  useEffect(() => {
    const offState = api.onSidebarState(update => setS(prev => applySidebarUpdate(prev, update)))
    const offCmd = api.onCommand((c) => {
      if (c.type === 'edit-path') {
        peekHover.current.keep()
        setEditing({ kind: 'path', pathId: c.pathId })
      }
      if (c.type === 'edit-node') setEditing({ kind: 'node', nodeId: c.nodeId })
      if (c.type === 'rename-path') setEditing({ kind: 'rename', pathId: c.pathId })
      if (c.type === 'rename-folder') setEditing({ kind: 'rename-folder', folderId: c.folderId })
      if (c.type === 'rename-section') setEditing({ kind: 'rename-section', sectionId: c.sectionId })
      if (c.type === 'rename-pin') setEditing({ kind: 'rename-pin', pinId: c.pinId })
      if (c.type === 'edit-pin-url') setEditing({ kind: 'edit-pin-url', pinId: c.pinId })
      if (c.type === 'edit-pin-address') setEditing({ kind: 'pin-address', pinId: c.pinId })
      if (c.type === 'auto-file') setRuleFolderId(c.folderId)
      if (c.type === 'pick-folder-icon') setIconPickerFolderId(c.folderId)
      if (c.type === 'reveal-row') {
        c.parents.forEach(id => toggleFold(id, false))
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const id = CSS.escape(c.id)
          const row = document.querySelector<HTMLElement>(`[data-folder-id="${id}"],[data-reveal-id="${id}"]`)
          row?.scrollIntoView({block: 'nearest'})
          row?.focus({preventScroll: true})
        }))
      }
      if (c.type === 'toggle-fold') toggleFold(c.nodeId)
      if (c.type === 'closed') setToast({ label: `Closed “${c.label || 'page'}”`, key: Date.now(), undo: true })
      if (c.type === 'toast') {
        setToast({
          label: c.label,
          key: Date.now(),
          undo: !!(c.filingId || c.checkpointId),
          filingId: c.filingId,
          checkpointId: c.checkpointId
        })
      }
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
    const colorway = s?.prefs.colorway ?? DEFAULT_SETTINGS.colorway
    const dark = matchMedia('(prefers-color-scheme: dark)')
    const sync = () => void api.setWindowColor(windowColor(activeSpace, colorway, dark.matches))
    sync()
    dark.addEventListener('change', sync)
    return () => dark.removeEventListener('change', sync)
  }, [activeSpace?.hue, activeSpace?.vivid, s?.prefs.colorway])

  // The whole sidebar is tinted by the active space's hue.
  useLayoutEffect(() => {
    if (!activeSpace) return
    paintRoot(activeSpace.hue, s?.prefs.colorway, activeSpace.vivid)
    const root = document.documentElement
    if (root.hasAttribute('data-tinted')) return
    // Settle on the first color before transitions turn on, so launch doesn't fade in from the default.
    void getComputedStyle(root).getPropertyValue('--h')
    root.setAttribute('data-tinted', '')
  }, [activeSpace?.hue, activeSpace?.vivid, s?.prefs.colorway])

  // Sync sidebar appearance toggles onto <html>.
  useLayoutEffect(() => {
    const root = document.documentElement
    const p = s?.prefs
    if (p?.roomierPaths) root.setAttribute('data-roomy', '')
    else root.removeAttribute('data-roomy')
    if (p?.highContrastText) root.setAttribute('data-high-contrast', '')
    else root.removeAttribute('data-high-contrast')
    if (p?.reduceMotion) root.setAttribute('data-reduce-motion', '')
    else root.removeAttribute('data-reduce-motion')
    if (p?.spaceSpacing) root.setAttribute('data-space-spacing', p.spaceSpacing)
    else root.removeAttribute('data-space-spacing')
  }, [s?.prefs.roomierPaths, s?.prefs.highContrastText, s?.prefs.reduceMotion, s?.prefs.spaceSpacing])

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
  const peekButtonsTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const reduceMotionPref = useRef(false)
  reduceMotionPref.current = !!s?.prefs.reduceMotion
  const reduceMotion = () => reduceMotionPref.current || matchMedia('(prefers-reduced-motion: reduce)').matches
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
      if (!live) return
      setPeekPhase('open')
      // The traffic lights are native and can't slide: show them as the card
      // lands (~80% opaque, a few px from rest), not ahead of it.
      peekButtonsTimer.current = setTimeout(() => void api.peekWindowButtons(true), reduceMotion() ? 0 : 80)
    })()
    return () => {
      live = false
      if (peekButtonsTimer.current) clearTimeout(peekButtonsTimer.current)
      peekButtonsTimer.current = null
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
    const blur = (event: FocusEvent) => {
      if (event.target instanceof Element && event.target.matches('.new-path input')) leave()
    }
    root.addEventListener('focusout', blur)
    root.addEventListener('mouseenter', enter)
    root.addEventListener('mouseleave', leave)
    return () => {
      if (peekTimer.current) clearTimeout(peekTimer.current)
      peekTimer.current = null
      root.removeEventListener('focusout', blur)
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
    const t = setTimeout(() => setContentsHidden(true), SIDEBAR_TOGGLE_MS + 20)
    return () => clearTimeout(t)
  }, [s?.sidebarVisible, s?.peeking])

  // The command can arrive before the snapshot, or target an already mounted blank row.
  useEffect(() => {
    if (editing?.kind !== 'path' || contentsHidden || s?.currentPathId !== editing.pathId) return
    const input = document.querySelector<HTMLInputElement>('.new-path [data-active] input')
    if (!input) return
    input.focus()
    input.scrollIntoView({ block: 'nearest' })
    setEditing(null)
  }, [editing, contentsHidden, s?.currentPathId, s?.peeking])

  const derived = useMemo(() => {
    if (!s) return null
    const pathsByFolder = new Map<string, PathWithNodes[]>()
    for (const t of s.paths) {
      if (!t.folderId) continue
      const arr = pathsByFolder.get(t.folderId)
      if (arr) arr.push(t)
      else pathsByFolder.set(t.folderId, [t])
    }
    type SectionChild = { kind: 'folder'; item: Folder } | { kind: 'path'; item: PathWithNodes }
    const itemsBySection = new Map<string, SectionChild[]>()
    for (const f of s.folders) {
      if (!f.sectionId) continue
      const arr = itemsBySection.get(f.sectionId)
      if (arr) arr.push({ kind: 'folder', item: f })
      else itemsBySection.set(f.sectionId, [{ kind: 'folder', item: f }])
    }
    for (const t of s.paths) {
      if (t.folderId || !t.sectionId) continue
      const arr = itemsBySection.get(t.sectionId)
      if (arr) arr.push({ kind: 'path', item: t })
      else itemsBySection.set(t.sectionId, [{ kind: 'path', item: t }])
    }
    for (const arr of itemsBySection.values()) {
      arr.sort((a, b) => a.item.order - b.item.order || b.item.createdAt - a.item.createdAt)
    }
    const topItems: (
      | { kind: 'section'; item: Section }
      | { kind: 'folder'; item: Folder }
      | { kind: 'path'; item: PathWithNodes }
    )[] = [
      ...s.sections.map((item) => ({ kind: 'section' as const, item })),
      ...s.folders.filter((f) => !f.sectionId).map((item) => ({ kind: 'folder' as const, item })),
      ...s.paths.filter((t) => !t.folderId && !t.sectionId).map((item) => ({ kind: 'path' as const, item }))
    ].sort((a, b) => a.item.order - b.item.order || b.item.createdAt - a.item.createdAt)

    const liveNodes = new Set(s.liveNodeIds)
    const loadingNodes = new Set(s.loadingNodeIds)
    const mutedNodes = new Set(s.mutedNodeIds)
    const audibleNodes = new Set(s.audibleNodeIds)
    const detourNodes = new Set(s.detourNodeIds)
    const livePins = new Set(s.livePinIds)
    const loadingPins = new Set(s.loadingPinIds)
    const todayMs = startOfTodayMs()

    const currentPath = s.paths.find(path => path.id === s.currentPathId)
    const currentNode = currentPath?.nodes.find(node => node.id === s.currentNodeId)
    const parkedNode = currentNode && !liveNodes.has(currentNode.id) ? currentNode : undefined
    const folder = currentPath?.folderId ? s.folders.find(f => f.id === currentPath.folderId) : undefined
    const sectionId = folder?.sectionId ?? currentPath?.sectionId
    const section = sectionId ? s.sections.find(sec => sec.id === sectionId) : undefined
    // A collapsed Space hides the folder too, so it takes priority.
    const container = section?.collapsed ? section : folder?.collapsed ? folder : undefined
    const hiddenTab = container && currentNode && !s.activePinId && !s.downloadsOpen && !s.settingsOpen && !s.watchingAgentTabId
      ? { container, node: currentNode }
      : undefined

    const visibleRowIds = visibleRowsInOrder(
      topItems, itemsBySection, pathsByFolder, openOverrides, (path) => shouldAutoFold(path, s, todayMs)
    )

    return {
      hiddenTab,
      pathsByFolder,
      itemsBySection,
      topItems,
      visibleRowIds,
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
  }, [s, openOverrides])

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
    const timer = setTimeout(async () => {
      const inside = await api.pointerInPeek()
      if (peekTimer.current !== timer) return
      // Recheck if the pointer goes directly from native chrome out of the window.
      if (inside) return endPeekSoon()
      if (document.querySelector('.new-path input:focus')) return
      // An open menu or popover inside the card keeps it out.
      if (contextMenuOpen.current || document.querySelector('.space-menu, .downloads-pop, .icon-picker-pop, .auto-file')) return endPeekSoon()
      setPeekPhase('closing')
      // The traffic lights go the moment the card starts to leave.
      if (peekButtonsTimer.current) clearTimeout(peekButtonsTimer.current)
      peekButtonsTimer.current = null
      void api.peekWindowButtons(false)
      peekTimer.current = setTimeout(() => api.peekSidebar(false), reduceMotion() ? 0 : 160)
    }, 300)
    peekTimer.current = timer
  }
  const keepPeek = () => {
    clearPeekTimer()
    // Back on the card mid-exit: it retargets in, and its traffic lights return.
    if (peekPhase === 'closing') void api.peekWindowButtons(true)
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
  const openSelectionMenu = (rowIds: string[]) => {
    contextMenuOpen.current = true
    void api.selectionMenu(rowIds).finally(() => {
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
  const openPathMenu = (target: Parameters<typeof api.pathMenu>[0]) => {
    contextMenuOpen.current = true
    void api.pathMenu(target).finally(() => {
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
    pathsByFolder,
    itemsBySection,
    topItems,
    visibleRowIds,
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

  const onRowClick = (rowId: string, e: React.MouseEvent): boolean => {
    const mod = isMac() ? e.metaKey : e.ctrlKey
    if (e.shiftKey) {
      e.preventDefault()
      const anchor =
        selectionAnchorRef.current && visibleRowIds.includes(selectionAnchorRef.current)
          ? selectionAnchorRef.current
          : s.currentNodeId && visibleRowIds.includes(s.currentNodeId)
            ? s.currentNodeId
            : rowId
      const a = visibleRowIds.indexOf(anchor)
      const b = visibleRowIds.indexOf(rowId)
      const range =
        a >= 0 && b >= 0 ? visibleRowIds.slice(Math.min(a, b), Math.max(a, b) + 1) : [rowId]
      selectionAnchorRef.current = anchor
      setSelectedRows((prev) => new Set(mod ? [...prev, ...range] : range))
      return true
    }
    if (mod) {
      e.preventDefault()
      setSelectedRows((prev) => {
        const next = new Set(prev)
        if (next.size === 0 && s.currentNodeId && s.currentNodeId !== rowId && visibleRowIds.includes(s.currentNodeId)) {
          next.add(s.currentNodeId)
          next.add(rowId)
        } else if (next.has(rowId)) {
          next.delete(rowId)
        } else {
          next.add(rowId)
        }
        return next
      })
      selectionAnchorRef.current = rowId
      return true
    }
    if (selectedRows.size > 0) clearSelection()
    selectionAnchorRef.current = rowId
    return false
  }

  const selectedFolderCount = s.folders.filter((folder) => selectedRows.has(folder.id)).length
  const selectedTabCount = selectedFolderCount
    ? s.paths.reduce((total, path) => total + (path.folderId && selectedRows.has(path.folderId)
        ? path.nodes.length
        : path.nodes.filter((node) => selectedRows.has(node.id)).length), 0)
    : selectedRows.size
  const selectionLabel = selectedFolderCount
    ? `${selectedFolderCount} ${selectedFolderCount === 1 ? 'folder' : 'folders'}, ${selectedTabCount} ${selectedTabCount === 1 ? 'tab' : 'tabs'}`
    : `${selectedRows.size} selected`

  const ctx: TreeCtx = {
    s,
    hiddenTab: derived.hiddenTab,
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
    selectedRows,
    onRowClick,
    clearSelection,
    closeSelection,
    openNodeMenu,
    openSelectionMenu,
    openFolderMenu,
    openSectionMenu,
    openPathMenu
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
          data-overlay={s.settingsOpen || s.downloadsOpen || undefined}
          style={{ left: s.sidebarVisible ? s.sidebarWidth : s.prefs.pageCard ? 4 : 0 }}
          aria-hidden
        />
        {parkedNode && (
          <div className="parked-page" style={{ left: s.sidebarVisible ? s.sidebarWidth : 0 }}>
            <Favicon src={parkedNode.favicon} url={parkedNode.url} loading={false} lettersOnly={s.prefs.pathIcons === 'letters'} />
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
          onWheel={s.prefs.swipeSpaces ? onWheel : undefined}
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
          {!isMac() && (
            <button
              className="icon-btn"
              aria-label="Cooper menu"
              aria-haspopup="menu"
              aria-expanded={appMenuOpen}
              data-open={appMenuOpen || undefined}
              title="Cooper menu"
              onClick={(e) => openAppMenu(e.currentTarget)}
            >
              <IconMenu2 size={16} aria-hidden />
              {s.whatsNewUnseen && <span className="new-dot" aria-label="What’s New available" />}
            </button>
          )}
          <span className="topbar-spacer" />
          {(!!s.agentTabs.length || s.agentAsking || !!s.agentMark) && !contentsHidden && (
            <AgentTabs tabs={s.agentTabs} watchingId={s.watchingAgentTabId}
              phase={s.agentMark?.phase} browsing={s.agentBrowsing} asking={s.agentAsking}
              stopShortcut={shortcutHint('stopAgent', s.prefs.shortcuts)} />
          )}
          <IconButton
            label={(() => {
              const k = shortcutHint('back', s.prefs.shortcuts)
              return k ? `Back (${k})` : 'Back'
            })()}
            disabled={!s.canGoBack || s.downloadsOpen || s.settingsOpen}
            onClick={() => api.back()}
          >
            <IconChevronLeft size={16} aria-hidden />
          </IconButton>
          <IconButton
            label={(() => {
              const k = shortcutHint('forward', s.prefs.shortcuts)
              return k ? `Forward (${k})` : 'Forward'
            })()}
            disabled={!s.canGoForward || s.downloadsOpen || s.settingsOpen}
            onClick={() => api.forward()}
          >
            <IconChevronRight size={16} aria-hidden />
          </IconButton>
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

        <div className="space-viewport">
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
                className="paths"
                aria-label={`Paths in ${activeSpace.name}`}
                data-drag={listDrag ?? undefined}
                data-drop={
                  dropOnList
                    ? draggingPin
                      ? 'unpin'
                      : draggingSection || draggingFolder || draggingNode?.wholePath
                        ? 'end'
                        : 'new'
                    : undefined
                }
                // Dropped below the paths: a pin unpins into a path, a space/folder/path moves to the end, a page becomes the last path.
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
                    if (draggingNode.wholePath) {
                      void api.placePath(draggingNode.pathId, { folderId: null, sectionId: null, ref: null })
                    } else {
                      void api.moveNode(draggingNode.id, null, null, { folderId: null, sectionId: null, ref: null })
                    }
                    draggingNode = null
                  }
                }}
                onClick={(e) => {
                  if (e.target === e.currentTarget && selectedRows.size > 0) clearSelection()
                }}
                onContextMenu={(e) => {
                  if ((e.target as HTMLElement).closest('input')) return
                  e.preventDefault()
                  openPathMenu({ kind: 'list' })
                }}
              >
                <div className="paths-list">
                  <AnimatePresence initial={false}>
                    {s.downloadsRow && (
                      // The downloads page: a path of its own, on top, until it's closed.
                      <m.div key="downloads" {...rowMotion} className="path-wrap">
                        <div className="path">
                          <div
                            className="row node-row"
                            data-active={s.downloadsOpen || undefined}
                            style={{ paddingLeft: 4 }}
                            onClick={() => api.openDownloads()}
                            onContextMenu={(e) => {
                              e.preventDefault()
                              e.stopPropagation()
                              openPathMenu({ kind: 'downloads' })
                            }}
                          >
                            <span className="chevron" aria-hidden>
                              <span className="dot" />
                            </span>
                            <span className="favicon-btn downloads-path-icon" aria-hidden>
                              <IconCircleArrowDown size={15} />
                            </span>
                            <span className="node-text">
                              <span className="node-title">Downloads</span>
                            </span>
                            <CloseButton label="Close downloads" onClose={() => api.closeDownloads()} />
                          </div>
                        </div>
                      </m.div>
                    )}
                    {s.settingsRow && (
                      // Settings, the same way.
                      <m.div key="settings" {...rowMotion} className="path-wrap">
                        <div className="path">
                          <div
                            className="row node-row"
                            data-active={s.settingsOpen || undefined}
                            style={{ paddingLeft: 4 }}
                            onClick={() => api.openSettings()}
                            onContextMenu={(e) => {
                              e.preventDefault()
                              e.stopPropagation()
                              openPathMenu({ kind: 'settings' })
                            }}
                          >
                            <span className="chevron" aria-hidden>
                              <span className="dot" />
                            </span>
                            <span className="favicon-btn downloads-path-icon" aria-hidden>
                              <IconSettings size={15} />
                            </span>
                            <span className="node-text">
                              <span className="node-title">Settings</span>
                            </span>
                            <CloseButton label="Close settings" onClose={() => api.closeSettings()} />
                          </div>
                        </div>
                      </m.div>
                    )}
                    {topItems.map((entry) =>
                      entry.kind === 'section' ? (
                        <m.div key={`section:${entry.item.id}`} {...rowMotion} className="path-wrap section-wrap">
                          <SectionRow
                            section={entry.item}
                            childrenItems={itemsBySection.get(entry.item.id) ?? []}
                            pathsByFolder={pathsByFolder}
                            ctx={ctx}
                          />
                        </m.div>
                      ) : entry.kind === 'folder' ? (
                        <m.div key={`folder:${entry.item.id}`} {...rowMotion} className="path-wrap">
                          <FolderRow
                            folder={entry.item}
                            paths={pathsByFolder.get(entry.item.id) ?? []}
                            depth={0}
                            ctx={ctx}
                          />
                        </m.div>
                      ) : (
                        <m.div key={entry.item.id} {...rowMotion} className="path-wrap">
                          <PathRow
                            path={entry.item}
                            depth={0}
                            ctx={ctx}
                            // Paths not used today fold down to their top page.
                            autoFold={shouldAutoFold(entry.item, s, ctx.todayMs)}
                          />
                        </m.div>
                      )
                    )}
                  </AnimatePresence>
                </div>
                {/* Right after the last path; the list scrolls above it once it runs out of room. */}
                {/* Hidden only while an address row has focus (see .new-path-dock in styles.css). */}
                <div className="new-path-dock">
                  <button
                    className="row new-path-btn"
                    title={(() => {
                      const k = shortcutHint('newPath', s.prefs.shortcuts)
                      return k ? `New Path (${k})` : 'New Path'
                    })()}
                    onClick={() => api.newTopPath()}
                  >
                    <span className="chevron" aria-hidden>
                      <span className="dot" />
                    </span>
                    <span className="favicon-btn" aria-hidden>
                      <IconPlus size={14} />
                    </span>
                    <span className="node-text">
                      <span className="node-title">New Path</span>
                    </span>
                  </button>
                </div>
              </nav>
            </SpaceSlide>
          </AnimatePresence>
        </div>

        <MediaPlayer sessions={s.mediaSessions} pictureInPicture={s.prefs.pictureInPicture} hidden={contentsHidden} />

        <AnimatePresence initial={false}>
          {selectedRows.size > 0 && !contentsHidden && (
            <m.div
              key="selection-bar"
              className="selection-bar"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              transition={{ duration: 0.14, ease: [0.23, 1, 0.32, 1] }}
              role="region"
              aria-label="Selected tabs and folders"
            >
              <IconCopy size={15} />
              <span className="selection-bar-count" title={selectionLabel}>
                {selectionLabel}
              </span>
              <div className="selection-bar-actions">
                <button
                  type="button"
                  className="selection-bar-btn selection-bar-close"
                  title="Close selected tabs and folders, including their contents (Backspace)"
                  onClick={closeSelection}
                >
                  Close
                </button>
                <button
                  type="button"
                  className="selection-bar-btn"
                  title="Clear selection (Esc)"
                  onClick={clearSelection}
                >
                  Clear
                </button>
              </div>
            </m.div>
          )}
        </AnimatePresence>

        {ruleFolderId && s.folders.filter(f => f.id === ruleFolderId).map(folder => (
          <AutoFileSites key={folder.id} folder={folder} snapshot={s} width={sidebarW}
            onClose={() => setRuleFolderId(null)} />
        ))}
        <WhatsNewCard unseen={s.whatsNewUnseen} />
        <SidebarFooter
          snapshot={s}
          activeId={activeSpace.id}
          activePageUrl={activeHttpUrl(s)}
          actionPartition={actionPartition}
          renamingSpace={renamingSpace}
          setRenamingSpace={setRenamingSpace}
          toast={toast}
          clearToast={clearToast}
        />

      </div>
      </MotionConfig>
    </LazyMotion>
  )
}

function activeHttpUrl(s: Snapshot): string | null {
  if (s.downloadsOpen || s.settingsOpen || s.watchingAgentTabId) return null
  const url = s.activePinId
    ? s.pins.find((p) => p.id === s.activePinId)?.url
    : s.currentNodeId
      ? (s.paths.find((p) => p.id === s.currentPathId)?.nodes.find((n) => n.id === s.currentNodeId)?.url ??
        s.paths.flatMap((p) => p.nodes).find((n) => n.id === s.currentNodeId)?.url)
      : undefined
  if (!url) return null
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null
  } catch {
    return null
  }
}

export function SidebarFooter({
  snapshot: s, activeId, activePageUrl, actionPartition, renamingSpace, setRenamingSpace, toast, clearToast
}: {
  snapshot: Pick<Snapshot, 'spaces' | 'prefs' | 'update' | 'downloads' | 'agentMark'>
  activeId: string
  activePageUrl?: string | null
  actionPartition?: string
  renamingSpace: string | null
  setRenamingSpace: (id: string | null) => void
  toast: ToastMessage | null
  clearToast: () => void
}) {
  const mark = agentMark(s, activeId)
  return (
    <footer className="spacebar" {...mark} data-speaking={toast ? '' : undefined}>
      <SpaceSwitcher
        updating={mark?.['data-agent'] === 'updating'}
        spaces={s.spaces}
        activeId={activeId}
        renamingId={renamingSpace}
        setRenamingId={setRenamingSpace}
      />
      <div className="spacebar-end">
        {activePageUrl && <SiteControlsButton activeUrl={activePageUrl} />}
        <ExtensionsButton partition={actionPartition} />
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
        undoHint={toast?.filingId || toast?.checkpointId ? '' : shortcutHint('reopenClosed', s.prefs.shortcuts)}
        onAction={() => {
          clearToast()
          if (toast?.whatsNew) void api.openSettings('whatsnew')
          else if (toast?.filingId) void api.undoFiling(toast.filingId)
          else if (toast?.checkpointId) void api.undoAgentBatch(toast.checkpointId)
          else if (toast?.undo) void api.undoClose()
        }}
        onDismiss={() => {
          // Waving off the update toast counts as having seen the notes.
          if (toast?.whatsNew) void api.markWhatsNewSeen()
          clearToast()
        }}
        onDone={clearToast}
      />
    </footer>
  )
}

function agentMark(s: Pick<Snapshot, 'agentMark'>, id: string, pathId?: string) {
  const mark = s.agentMark
  if (mark && (mark.ids.includes(id) || (pathId && mark.ids.includes(pathId)))) {
    return { 'data-agent': mark.phase, 'aria-description': mark.label }
  }
}

function AgentTabs({ tabs, watchingId, phase, browsing, asking, stopShortcut }: {
  tabs: AgentTabSummary[]
  watchingId: string | null
  phase?: NonNullable<Snapshot['agentMark']>['phase']
  browsing: boolean
  asking: boolean
  stopShortcut: string
}) {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const watching = tabs.find(tab => tab.id === watchingId)
  const signedIn = tabs.some(tab => tab.authenticatedOrigin)
  // Approval outranks activity; watching only shows while agents are otherwise quiet.
  const working = !asking && phase !== 'updated' && (browsing || !!phase)
  const face: AgentFaceState = asking ? 'ask'
    : phase === 'updated' ? 'happy'
    : working ? 'scan'
    : watching ? 'gaze'
    : 'rest'
  const status = asking ? 'Waiting for your approval'
    : phase === 'updated' ? 'Agent finished'
    : working ? 'Agent working'
    : watching ? 'Watching ' + watching.ownerName
    : tabs.length === 1 ? '1 agent tab' : tabs.length + ' agent tabs'
  const hint = status + (signedIn ? ' · Signed in' : '') + (stopShortcut ? ' · Stop all ' + stopShortcut : '')
  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => {
      if (!anchor.current?.contains(event.target as Node)) setOpen(false)
    }
    const close = () => setOpen(false)
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      close()
      trigger.current?.focus()
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('focusin', outside)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('focusin', outside)
      window.removeEventListener('blur', close)
    }
  }, [open])
  return (
    <div ref={anchor} className="agent-access">
      <button ref={trigger} type="button" className="icon-btn agent-trigger" title={hint}
        aria-label={watching ? 'Agent tabs · ' + hint : hint} aria-expanded={open} aria-controls={open ? 'agent-tabs' : undefined}
        data-open={open || undefined} data-active={!!watching || undefined} data-face={face} data-working={working || undefined}
        onClick={() => setOpen(!open)}>
        <AgentFace state={face} working={working} />
        {signedIn && <IconLock className="agent-lock" size={10} aria-hidden />}
      </button>
      {open && (
        <div className="space-menu agent-tabs" id="agent-tabs" role="group" aria-label="Agent tabs">
          <div className="agent-actions">
            <span>Agent tabs</span>
            <button className="agent-stop" title={stopShortcut ? 'Stop all agents (' + stopShortcut + ')' : 'Stop all agents'}
              onClick={() => void api.stopAgent()}>Stop all</button>
          </div>
          {tabs.map(tab => {
            const active = tab.id === watchingId
            const name = pageLabel(tab.title, tab.url) || (tab.loading ? 'Loading…' : 'Untitled')
            const detail = tab.ownerName + (tab.working ? ' · Working' : '') + (tab.authenticatedOrigin ? ' · Signed in to ' + tab.authenticatedOrigin : '')
            return (
              <button key={tab.id} className="space-option agent-tab-row" aria-pressed={active} data-working={tab.working || undefined}
                title={detail + '\n' + (active ? 'Return to your page' : tab.url || name)}
                aria-label={(active ? 'Stop watching ' : 'Watch ') + name + ', ' + detail}
                onClick={() => {
                  setOpen(false)
                  trigger.current?.focus()
                  void api.watchAgentTab(active ? null : tab.id)
                }}>
                {active ? <IconEye size={14} aria-hidden /> : <AgentRing />}
                <span className="space-option-name">{name}</span>
                {tab.authenticatedOrigin && <IconLock size={13} aria-hidden />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

const UpdatePill = memo(function UpdatePill({ update }: { update: UpdateState }) {
  const visible =
    update.status === 'available' ||
    update.status === 'downloading' ||
    update.status === 'ready' ||
    update.status === 'installing' ||
    (update.status === 'error' && Boolean(update.version))
  if (!visible) return null
  if (update.backgroundDownload && update.status !== 'ready') return null
  const restart = update.status === 'ready' && !update.manualDownload

  const name = update.channel === 'beta' ? 'Cooper Beta' : 'Cooper'
  const ver = update.version ? ` v${update.version}` : ''
  const busy = update.status === 'downloading' || update.status === 'installing'
  const indeterminate = update.status === 'downloading' && (update.progress === null || update.progress <= 0)
  const pct = update.status === 'installing' ? 100 : Math.round(Math.max(0, Math.min(100, update.progress ?? 0)))

  const title =
    update.status === 'installing'
      ? `Restarting to update ${name}${ver}…`
      : update.status === 'downloading'
        ? update.progress !== null && update.progress > 0
          ? `Downloading ${name}${ver} (${pct}%)…`
          : `Downloading ${name}${ver}…`
        : update.status === 'error'
          ? `${update.error || 'Update failed'} — click to retry`
          : update.status === 'ready'
            ? update.manualDownload
              ? `${name}${ver} downloaded — click to open installer`
              : `${name}${ver} ready — click to restart and update`
            : update.manualDownload
              ? `${name}${ver} available — click to download`
              : `${name}${ver} available — click to update`

  return (
    <button
      className="update-pill"
      data-critical={update.criticalReminder || undefined}
      data-busy={busy ? update.status : undefined}
      title={title}
      aria-label={update.criticalReminder ? 'Critical security update. ' + title : title}
      aria-busy={busy || undefined}
      disabled={busy}
      onClick={() => void api.installUpdate()}
    >
      {busy ? (
        <>
          <span
            className="update-pill-fill"
            data-indeterminate={indeterminate ? '' : undefined}
            style={indeterminate ? undefined : { clipPath: `inset(0 ${100 - pct}% 0 0)` }}
            aria-hidden
          />
          <span className="update-pill-pct" aria-hidden>
            <span>{pct}</span>
            <span className="update-pill-pct-sym">%</span>
          </span>
        </>
      ) : (
        <span className="update-pill-label">
          {update.status === 'error' ? 'Retry' : restart ? 'Restart' : 'Update'}
        </span>
      )}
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

function shouldAutoFold(path: PathWithNodes, s: Snapshot, todayMs: number): boolean {
  if (s.prefs.autoFoldMode === 'never' || path.id === s.currentPathId) return false
  if (s.prefs.autoFoldMode === 'inactive') return true
  return path.lastUsedAt < todayMs
}

// ── path & node rows ─────────────────────────────────────────

interface TreeCtx {
  hiddenTab?: { container: Folder | Section; node: PathNode }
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
  selectedRows: Set<string>
  onRowClick: (rowId: string, e: React.MouseEvent) => boolean
  clearSelection: () => void
  closeSelection: () => void
  openNodeMenu: (nodeId: string, open: boolean) => void
  openSelectionMenu: (rowIds: string[]) => void
  openFolderMenu: (folderId: string) => void
  openSectionMenu: (sectionId: string) => void
  openPathMenu: (target: Parameters<typeof api.pathMenu>[0]) => void
}

function HiddenTabIcon({ node, s }: { node: PathNode; s: Snapshot }) {
  return (
    <span className="hidden-tab-icon" role="img" aria-label={`Active tab: ${node.title || node.url}`}>
      <Favicon src={node.favicon} url={node.url} loading={false} lettersOnly={s.prefs.pathIcons === 'letters'} />
    </span>
  )
}

function SectionRow({
  section,
  childrenItems,
  pathsByFolder,
  ctx
}: {
  section: Section
  childrenItems: ({ kind: 'folder'; item: Folder } | { kind: 'path'; item: PathWithNodes })[]
  pathsByFolder: Map<string, PathWithNodes[]>
  ctx: TreeCtx
}) {
  const { s, editing, setEditing } = ctx
  const open = !section.collapsed
  const mark = agentMark(s, section.id)
  const activeTab = ctx.hiddenTab?.container === section ? ctx.hiddenTab.node : undefined
  const renaming = editing?.kind === 'rename-section' && editing.sectionId === section.id
  const [dropHere, setDropHere] = useState<'before' | 'into' | 'after' | null>(null)
  const [dropEmpty, setDropEmpty] = useState(false)

  const totalPaths = childrenItems.reduce(
    (n, c) => n + (c.kind === 'path' ? 1 : (pathsByFolder.get(c.item.id)?.length ?? 0)),
    0
  )

  return (
    <div className="section">
      <div
        className="row section-row" data-reveal-id={section.id}
        {...mark} tabIndex={-1}
        data-active={activeTab ? true : undefined}
        aria-current={activeTab ? 'true' : undefined}
        title={activeTab && (activeTab.title || activeTab.url)}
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
          if (!draggingNode && !draggingFolder && !draggingSection && !draggingPin) return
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
          if (draggingPin) {
            return dropPinAt(
              zone === 'into'
                ? { folderId: null, sectionId: section.id, ref: null }
                : { folderId: null, sectionId: null, ref: { kind: 'section', id: section.id }, pos: zone }
            )
          }
          if (!draggingNode) return
          if (zone === 'into') {
            if (draggingNode.wholePath) {
              void api.placePath(draggingNode.pathId, { folderId: null, sectionId: section.id, ref: null })
            } else {
              void api.moveNode(draggingNode.id, null, null, { folderId: null, sectionId: section.id, ref: null })
            }
          } else {
            if (draggingNode.wholePath) {
              void api.placePath(draggingNode.pathId, {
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
          {mark?.['data-agent'] === 'updating' && <AgentTwist open={open} />}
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
            title={activeTab ? (activeTab.title || activeTab.url) : `${section.name}\nDouble-click to rename`}
            onDoubleClick={(e) => {
              e.stopPropagation()
              setEditing({ kind: 'rename-section', sectionId: section.id })
            }}
          >
            <span className="node-title section-title">
              {section.icon && !section.icon.startsWith('icon:') && <span aria-hidden>{section.icon} </span>}
              {section.name}
            </span>
          </span>
        )}
        {activeTab && !renaming && <HiddenTabIcon node={activeTab} s={s} />}
        {!activeTab && s.prefs.showSpaceCounts && !open && totalPaths > 0 && !renaming && (
          <span className="folder-count">{totalPaths}</span>
        )}
        {!renaming && (
          <button
            className="close-btn folder-add-btn"
            aria-label="New Path in space"
            title="New Path in space"
            onClick={(e) => {
              e.stopPropagation()
              void api.newPathInSection(section.id)
            }}
          >
            <IconPlus size={12} aria-hidden />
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
                    <m.div key={`folder:${entry.item.id}`} {...rowMotion} className="folder-path-wrap">
                      <FolderRow
                        folder={entry.item}
                        paths={pathsByFolder.get(entry.item.id) ?? []}
                        depth={1}
                        ctx={ctx}
                      />
                    </m.div>
                  ) : (
                    <m.div key={entry.item.id} {...rowMotion} className="folder-path-wrap">
                      <PathRow
                        path={entry.item}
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
                    if (!draggingNode && !draggingFolder && !draggingPin) return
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
                    if (!draggingNode && !draggingFolder && !draggingPin) return
                    e.preventDefault()
                    if (draggingPin) {
                      dropPinAt({ folderId: null, sectionId: section.id, ref: null })
                    } else if (draggingFolder) {
                      void api.placeFolder(draggingFolder, { sectionId: section.id, ref: null })
                      draggingFolder = null
                    } else if (draggingNode) {
                      if (draggingNode.wholePath) {
                        void api.placePath(draggingNode.pathId, { folderId: null, sectionId: section.id, ref: null })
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
  paths,
  depth = 0,
  ctx
}: {
  folder: Folder
  paths: PathWithNodes[]
  depth?: number
  ctx: TreeCtx
}) {
  const { s, editing, setEditing } = ctx
  const openMenu = () => {
    if (ctx.selectedRows.has(folder.id)) {
      ctx.openSelectionMenu([...ctx.selectedRows])
    } else {
      ctx.clearSelection()
      ctx.openFolderMenu(folder.id)
    }
  }
  const open = !folder.collapsed
  const mark = agentMark(s, folder.id)
  const activeTab = ctx.hiddenTab?.container === folder ? ctx.hiddenTab.node : undefined
  const renaming = editing?.kind === 'rename-folder' && editing.folderId === folder.id
  const [dropHere, setDropHere] = useState<'before' | 'into' | 'after' | null>(null)
  const [dropEmpty, setDropEmpty] = useState(false)

  return (
    <div className="folder">
      <div
        className="row folder-row"
        data-active={activeTab ? true : undefined}
        aria-current={activeTab ? 'true' : undefined}
        title={activeTab && (activeTab.title || activeTab.url)}
        data-folder-id={folder.id}
        {...mark} tabIndex={-1}
        style={{ marginLeft: depth * 16, paddingLeft: 4, '--indent': '4px' } as React.CSSProperties}
        draggable={!renaming}
        data-menu-open={ctx.menuFolderId === folder.id || ctx.iconPickerFolderId === folder.id || undefined}
        data-drop={dropHere ?? undefined}
        data-selected={ctx.selectedRows.has(folder.id) || undefined}
        onClick={(e) => {
          if (!renaming && !ctx.onRowClick(folder.id, e)) void api.toggleFolder(folder.id)
        }}
        onContextMenu={(e) => {
          if ((e.target as HTMLElement).closest('input')) return
          e.preventDefault()
          e.stopPropagation()
          openMenu()
        }}
        onDragStart={(e) => {
          e.stopPropagation()
          draggingFolder = folder.id
          e.dataTransfer.setData(FOLDER_DRAG_TYPE, folder.id)
          e.dataTransfer.effectAllowed = 'move'
        }}
        onDragEnd={() => (draggingFolder = null)}
        onDragOver={(e) => {
          if (!draggingNode && !draggingFolder && !draggingSection && !draggingPin) return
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
          if (!draggingNode && !draggingPin) return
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
          if (draggingPin) {
            return dropPinAt(
              zone === 'into'
                ? { folderId: folder.id, sectionId: null, ref: null }
                : { folderId: null, sectionId: folder.sectionId, ref: { kind: 'folder', id: folder.id }, pos: zone }
            )
          }
          if (!draggingNode) return
          if (zone === 'into') {
            if (draggingNode.wholePath) {
              void api.placePath(draggingNode.pathId, { folderId: folder.id, sectionId: null, ref: null })
            } else {
              void api.moveNode(draggingNode.id, null, null, { folderId: folder.id, sectionId: null, ref: null })
            }
          } else {
            if (draggingNode.wholePath) {
              void api.placePath(draggingNode.pathId, {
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
          {mark?.['data-agent'] === 'updating' && <AgentTwist open={open} />}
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
            title={activeTab ? (activeTab.title || activeTab.url) : `${folder.name}\nDouble-click to rename`}
            onDoubleClick={(e) => {
              e.stopPropagation()
              setEditing({ kind: 'rename-folder', folderId: folder.id })
            }}
          >
            <span className="node-title folder-title">{folder.name}</span>
          </span>
        )}
        {activeTab && !renaming && <HiddenTabIcon node={activeTab} s={s} />}
        {!activeTab && !open && paths.length > 0 && !renaming && <span className="folder-count">{paths.length}</span>}
        {!renaming && (
          <button
            className="close-btn folder-add-btn"
            aria-label="New Path in folder"
            title="New Path in folder"
            onClick={(e) => {
              e.stopPropagation()
              void api.newPathInFolder(folder.id)
            }}
          >
            <IconPlus size={12} aria-hidden />
          </button>
        )}
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <m.div key="body" {...rowMotion} className="folder-body">
            <AnimatePresence initial={false}>
              {paths.length ? (
                paths.map((path) => (
                  <m.div key={path.id} {...rowMotion} className="folder-path-wrap">
                    <PathRow
                      path={path}
                      depth={depth + 1}
                      ctx={ctx}
                      autoFold={shouldAutoFold(path, s, ctx.todayMs)}
                    />
                  </m.div>
                ))
              ) : (
                <div
                  className="folder-empty"
                  style={{ marginLeft: depth * 16, paddingLeft: 44 }}
                  data-drop={dropEmpty ? 'into' : undefined}
                  onDragOver={(e) => {
                    if (!draggingNode && !draggingPin) return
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
                    if (draggingPin) {
                      e.preventDefault()
                      return dropPinAt({ folderId: folder.id, sectionId: null, ref: null })
                    }
                    if (!draggingNode) return
                    e.preventDefault()
                    if (draggingNode.wholePath) {
                      void api.placePath(draggingNode.pathId, { folderId: folder.id, sectionId: null, ref: null })
                    } else {
                      void api.moveNode(draggingNode.id, null, null, { folderId: folder.id, sectionId: null, ref: null })
                    }
                    draggingNode = null
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    openMenu()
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

function PathRow({
  path,
  depth = 0,
  ctx,
  autoFold
}: {
  path: PathWithNodes
  depth?: number
  ctx: TreeCtx
  autoFold: boolean
}) {
  const { s, setEditing, openPathMenu } = ctx
  const byParent = useMemo(() => groupTabs(path.nodes), [path.nodes])
  const roots = byParent.get(null) ?? []
  const isCurrent = s.currentPathId === path.id

  // An empty path is just an address row; once a page loads, that
  // page *is* the top of the path.
  if (roots.length === 0) {
    return (
      <NewPathRow
        path={path}
        depth={depth}
        isCurrent={isCurrent}
        prefs={s.prefs}
        onDone={() => setEditing(null)}
        onContextMenu={() => openPathMenu({ kind: 'empty', pathId: path.id })}
      />
    )
  }

  return (
    <div className="path">
      <AnimatePresence initial={false}>
        {roots.map((n) => (
          <m.div key={n.id} {...rowMotion}>
            <NodeRow node={n} depth={depth} byParent={byParent} ctx={ctx} path={path} autoFold={autoFold} />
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
 * A new path's address row. While it has focus, the paths below fade away
 * and their space shows what browsers show under the address bar: the typed
 * text, query completions, and pages you've been to.
 */
function NewPathRow({
  path,
  depth = 0,
  isCurrent,
  prefs,
  onDone,
  onContextMenu
}: {
  path: PathWithNodes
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
    input.current?.blur()
    onDone()
    void api.submitPath(path.id, v, engine)
  }

  return (
    <div className="path new-path">
      <div
        className="row path-row"
        style={{ marginLeft: depth * 16, paddingLeft: 4 }}
        data-active={isCurrent || undefined}
        // Left empty and unfocused: just a blank favicon square, no prompt.
        data-idle={(!focused && !query) || undefined}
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
          aria-controls={`suggest-${path.id}`}
          aria-activedescendant={focused && items[sel] ? `suggest-${path.id}-${sel}` : undefined}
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
        <CloseButton label="Close path" onClose={() => api.closePath(path.id)} />
      </div>
      <AnimatePresence>
        {focused && items.length > 0 && (
          <m.div
            className="suggest-list"
            role="listbox"
            id={`suggest-${path.id}`}
            // Fade only. Comes in once the other paths have faded away
            // (they start at 150ms, done by 300ms); leaves at once.
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.5, delay: 0.3, ease: 'easeIn' } }}
            exit={{ opacity: 0, transition: { duration: 0.15, ease: [0.23, 1, 0.32, 1] } }}
          >
          {items.map((it, i) => (
            <div
              key={it.kind + it.input}
              id={`suggest-${path.id}-${i}`}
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
                  {it.kind === 'go' && it.isUrl ? <IconWorld size={14} /> : <SearchIcon />}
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
 * it carries its whole path. Drag data isn't readable mid-drag.
 */
let draggingNode: { id: string; pathId: string; branch: Set<string>; wholePath: boolean } | null = null

/** The page row the pointer is on, for the hover card beside it (shown and timed by main). */
let hoveredRow: string | null = null
function hoverRowCard(nodeId: string, el: HTMLElement): void {
  hoveredRow = nodeId
  const r = el.getBoundingClientRect()
  api.rowCard({ nodeId, x: r.right + 10, y: r.top, height: r.height })
}
function leaveRowCard(now = false): void {
  hoveredRow = null
  api.rowCard(null, now)
}
// Scrolling the list moves the row out from under the card.
if (typeof document !== 'undefined') {
  document.addEventListener('scroll', () => { if (hoveredRow) leaveRowCard(true) }, true)
}
let draggingFolder: string | null = null
let draggingSection: string | null = null
let draggingPin: string | null = null
/** A pin dropped into the list: it unpins into a page right there. */
function dropPinAt(place: UnpinPlace) {
  if (!draggingPin) return
  void api.unpin(draggingPin, true, place)
  draggingPin = null
}

/** Action-aware: says what a click does from the spot under the pointer. */
type PinTipContent = {
  id: string
  verb: string
  name: string
  /** The keyboard shortcut for the same action, when there is one. */
  key: string | null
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
    const x = r.left - b.left + r.width / 2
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
  const tipCount = tip.content && s.pins.find(pin => pin.id === tip.content?.id)?.unread?.count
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

  const gridRef = useRef<HTMLDivElement>(null)
  // ⌘W on an away pin takes it back to its pinned page; ⌘R reloads it.
  const backKey = shortcutHint('closePage', s.prefs.shortcuts) || null
  const reloadKey = shortcutHint('reload', s.prefs.shortcuts) || null
  const addressPin = editing?.kind === 'pin-address' ? s.pins.find((p) => p.id === editing.pinId) ?? null : null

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
          void api.pinNode(draggingNode.id, { removePath: draggingNode.wholePath, beforePinId: null })
          draggingNode = null
        }
      }}
    >
      {s.pins.length > 0 ? (
        <div ref={gridRef} className="pin-grid" role="list" aria-label="Pinned tabs">
          {s.pins.map((pin) => {
            const active = s.activePinId === pin.id && !s.downloadsOpen && !s.settingsOpen && !s.watchingAgentTabId
            const live = livePins.has(pin.id)
            const loading = loadingPins.has(pin.id)
            const away = pin.url !== pin.pinnedUrl
            const name = pin.customTitle && pin.title ? pin.title : pageLabel(pin.title, pin.url || pin.pinnedUrl)
            const label = pin.unread ? `${pin.unread.count} unread · ${name}` : name
            const host = siteLabel(pin.pinnedUrl)
            return (
              <div
                key={pin.id}
                role="listitem"
                className="pin-tile"
                data-pin-id={pin.id}
                {...agentMark(s, pin.id)}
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
                  if (!live) void api.hoverPin(pin.id)
                  tip.enter(
                    e.currentTarget,
                    active
                      ? away
                        ? { id: pin.id, verb: 'Back to', name: host, key: backKey }
                        : { id: pin.id, verb: 'Reload', name, key: reloadKey }
                      : { id: pin.id, verb: live ? 'Switch to' : 'Wake', name, key: null }
                  )
                }}
                onMouseLeave={() => { tip.leave(); void api.hoverPin(null) }}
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
                    void api.pinNode(draggingNode.id, { removePath: draggingNode.wholePath, beforePinId: pin.id })
                    draggingNode = null
                  }
                }}
              >
                <PinGlyph pin={pin} lettersOnly={s.prefs.pathIcons === 'letters'} />
                {s.signInIds?.includes(pin.id) ? <SignInKey /> : away && <span className="pin-away-dash" aria-hidden />}
                {active && (
                  // Hovering the pin in focus swaps its favicon for Reload; when it
                  // has wandered off its pinned page, Back takes the left half.
                  <span className="pin-actions">
                    {away && (
                      <>
                        <button
                          className="pin-act"
                          aria-label="Back to pinned page"
                          onMouseEnter={(e) => {
                            if (draggingPin || draggingNode || menuPinId) return
                            tip.enter(e.currentTarget, { id: pin.id, verb: 'Back to', name: host, key: backKey })
                          }}
                          onClick={(e) => {
                            e.stopPropagation()
                            tip.dismiss()
                            void api.resetPin(pin.id)
                          }}
                          onDoubleClick={(e) => e.stopPropagation()}
                        >
                          <IconArrowBackUp size={15} aria-hidden />
                        </button>
                      </>
                    )}
                    <button
                      className="pin-act"
                      aria-label="Reload"
                      onMouseEnter={(e) => {
                        if (draggingPin || draggingNode || menuPinId) return
                        tip.enter(e.currentTarget, { id: pin.id, verb: 'Reload', name, key: reloadKey })
                      }}
                      onClick={(e) => {
                        e.stopPropagation()
                        tip.dismiss()
                        void api.reloadPin(pin.id)
                      }}
                      onDoubleClick={(e) => e.stopPropagation()}
                    >
                      <IconReload size={14} aria-hidden />
                    </button>
                  </span>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <div className="pin-drop-empty">Drop here to pin</div>
      )}

      {addressPin && (
        <PinAddress
          key={addressPin.id}
          pin={addressPin}
          gridRef={gridRef}
          lettersOnly={s.prefs.pathIcons === 'letters'}
          onDone={() => setEditing(null)}
        />
      )}

      {tip.content && (
        <div
          className="pin-tip"
          role="tooltip"
          data-show={tip.shown || undefined}
          data-instant={tip.instant || undefined}
          style={{ '--pin-x': `${tip.x}px`, top: tip.y } as React.CSSProperties}
        >
          <span className="pin-tip-line">
            <span className="pin-tip-verb">{tip.content.verb} </span>
            <span className="pin-tip-name">{tip.content.name}</span>
          </span>
          {tipCount && <span>{tipCount} unread</span>}
          {tip.content.key && <kbd className="pin-tip-key">{tip.content.key}</kbd>}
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

/**
 * Cmd+L on a pin: the active tile opens out across its row into an address
 * field. Enter loads the address in the pin; Cmd+Enter also makes it the
 * pin's home.
 */
function PinAddress({
  pin,
  gridRef,
  lettersOnly,
  onDone
}: {
  pin: Pin
  gridRef: React.RefObject<HTMLDivElement | null>
  lettersOnly: boolean
  onDone: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [box, setBox] = useState<{ top: number; left: number; width: number; l: number; r: number } | null>(null)
  const [leaving, setLeaving] = useState(false)
  const done = useRef(false)
  const finish = useRef(onDone)
  finish.current = onDone

  useLayoutEffect(() => {
    const grid = gridRef.current
    if (!grid) return finish.current()
    const measure = () => {
      const tile = grid.querySelector<HTMLElement>(`[data-pin-id="${CSS.escape(pin.id)}"]`)
      if (!tile) return finish.current()
      setBox({
        top: grid.offsetTop + tile.offsetTop,
        left: grid.offsetLeft,
        width: grid.clientWidth,
        l: tile.offsetLeft,
        r: grid.clientWidth - tile.offsetLeft - tile.offsetWidth
      })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(grid)
    return () => ro.disconnect()
  }, [gridRef, pin.id])

  useLayoutEffect(() => {
    const el = input.current
    if (!box || !el || done.current || document.activeElement === el) return
    el.focus()
    // Select it all but keep the start of the address in view.
    el.setSelectionRange(0, el.value.length, 'backward')
    el.scrollLeft = 0
  }, [box])

  const close = () => {
    if (done.current) return
    done.current = true
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) onDone()
    else setLeaving(true)
  }

  if (!box) return null
  return (
    <>
      <div
        className="pin-address"
        data-leaving={leaving || undefined}
        style={
          {
            top: box.top,
            left: box.left,
            width: box.width,
            '--l': `${box.l}px`,
            '--r': `${box.r}px`
          } as React.CSSProperties
        }
        onAnimationEnd={(e) => {
          if (e.target === e.currentTarget && leaving) onDone()
        }}
      >
        <PinGlyph pin={pin} lettersOnly={lettersOnly} />
        <input
          ref={input}
          className="pin-address-input"
          aria-label={`Address of ${pin.title || siteLabel(pin.pinnedUrl)}`}
          defaultValue={pin.url || pin.pinnedUrl}
          spellCheck={false}
          autoComplete="off"
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Escape') {
              e.preventDefault()
              close()
            } else if (e.key === 'Enter') {
              e.preventDefault()
              const v = e.currentTarget.value.trim()
              const home = isMac() ? e.metaKey : e.ctrlKey
              close()
              if (!v) return
              if (home) void api.setPinUrl(pin.id, v)
              else void api.navigatePin(pin.id, v)
            }
          }}
          onBlur={close}
        />
      </div>
      {!leaving && (
        <div className="pin-address-hint" aria-hidden>
          <span><kbd>↩</kbd>Open</span>
          <span><kbd>{isMac() ? '⌘' : 'Ctrl'}</kbd><kbd>↩</kbd>Open as home</span>
          <span className="pin-address-hint-end"><kbd>esc</kbd></span>
        </div>
      )}
    </>
  )
}

function SignInKey() {
  return <span className="sign-in-key" title="Sign-in in progress" role="img" aria-label="Sign-in in progress"><IconKey size={13} /></span>
}

const PinGlyph = memo(function PinGlyph({ pin, lettersOnly }: { pin: Snapshot['pins'][number]; lettersOnly: boolean }) {
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [pin.favicon])
  const showImg = !lettersOnly && !!pin.favicon && !broken
  const unread = pin.unread
  if (!lettersOnly && unread && (!unread.native || !showImg)) {
    const text = parseInt(unread.count, 10) > 99 ? '99+' : unread.count
    return (
      <span className="pin-favicon pin-count" style={{ backgroundColor: unread.color }} aria-hidden>
        {text}
      </span>
    )
  }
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

function branchOf(id: string, byParent: Map<string | null, PathNode[]>): Set<string> {
  const out = new Set([id])
  for (const k of byParent.get(id) ?? []) for (const d of branchOf(k.id, byParent)) out.add(d)
  return out
}

function NodeRow({
  node,
  depth,
  byParent,
  ctx,
  path,
  autoFold = false
}: {
  node: PathNode
  depth: number
  byParent: Map<string | null, PathNode[]>
  ctx: TreeCtx
  path: PathWithNodes
  /** Folded unless the person expands it (only for a path's top page). */
  autoFold?: boolean
}) {
  const { s, liveNodes, loadingNodes, mutedNodes, audibleNodes, detourNodes, editing, setEditing, openOverrides, toggleFold } = ctx
  const kids = byParent.get(node.id) ?? []
  const open = openOverrides.get(node.id) ?? !autoFold
  const mark = agentMark(s, node.id, !node.parentId ? path.id : undefined)
  const active = s.currentNodeId === node.id && !s.downloadsOpen && !s.settingsOpen && !s.activePinId && !s.watchingAgentTabId
  const live = liveNodes.has(node.id)
  const loading = loadingNodes.has(node.id)
  const sound = mutedNodes.has(node.id) ? 'muted' : audibleNodes.has(node.id) ? 'playing' : null
  const detour = detourNodes.has(node.id)
  const editingThis = editing?.kind === 'node' && editing.nodeId === node.id
  const isTop = node.parentId === null
  const renaming = isTop && editing?.kind === 'rename' && editing.pathId === path.id
  const pageName = pageLabel(node.title, node.url)
  // The top page carries the path's custom name, if it has one.
  const main = isTop && path.customTitle ? path.title : pageName
  const ref = useRef<HTMLDivElement>(null)
  const [dropHere, setDropHere] = useState<'before' | 'into' | 'after' | null>(null)

  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [active])
  // A row that goes away under the pointer (closed, folded, another space) takes its card along.
  useEffect(() => () => { if (hoveredRow === node.id) leaveRowCard(true) }, [node.id])

  return (
    <>
      <div
        ref={ref}
        draggable={!editingThis && !renaming}
        onDragStart={(e) => {
          e.stopPropagation()
          leaveRowCard(true)
          draggingNode = {
            id: node.id,
            pathId: path.id,
            branch: branchOf(node.id, byParent),
            wholePath: isTop && (byParent.get(null)?.length ?? 0) === 1
          }
          e.dataTransfer.setData(NODE_DRAG_TYPE, node.id)
          // The top page stands for its path: it can also go to another space.
          if (isTop) e.dataTransfer.setData(PATH_DRAG_TYPE, path.id)
          e.dataTransfer.effectAllowed = 'move'
        }}
        onDragEnd={() => (draggingNode = null)}
        data-drop={dropHere ?? undefined}
        onDragOver={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const rel = (e.clientY - r.top) / r.height
          if (draggingSection) {
            if (!isTop || path.folderId || path.sectionId) return setDropHere(null)
            e.stopPropagation()
            e.preventDefault()
            e.dataTransfer.dropEffect = 'move'
            setDropHere(rel < 0.5 ? 'before' : 'after')
            return
          }
          if (draggingFolder) {
            if (!isTop || path.folderId) return setDropHere(null)
            e.stopPropagation()
            e.preventDefault()
            e.dataTransfer.dropEffect = 'move'
            setDropHere(rel < 0.5 ? 'before' : 'after')
            return
          }
          if (!draggingNode && !draggingPin) return
          e.stopPropagation()
          // Top / bottom edges of a path's top page reorder above or below; middle nests under the page.
          const zone: 'before' | 'into' | 'after' = isTop
            ? rel < 0.28
              ? 'before'
              : rel > 0.72
                ? 'after'
                : 'into'
            : 'into'
          // Over its own branch: nothing to do, and not the list's drop either.
          if (draggingNode && zone === 'into' && draggingNode.branch.has(node.id)) return setDropHere(null)
          if (
            draggingNode &&
            (zone === 'before' || zone === 'after') &&
            draggingNode.wholePath &&
            draggingNode.pathId === path.id
          ) {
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
            void api.placeSection(draggingSection, { kind: 'path', id: path.id }, zone === 'after' ? 'after' : 'before')
            draggingSection = null
            return
          }
          if (draggingFolder) {
            void api.placeFolder(draggingFolder, {
              sectionId: path.sectionId,
              ref: { kind: 'path', id: path.id },
              pos: zone === 'after' ? 'after' : 'before'
            })
            draggingFolder = null
            return
          }
          if (draggingPin) {
            if (zone === 'into' && !open) toggleFold(node.id, false)
            return dropPinAt(
              zone === 'into'
                ? { parentNodeId: node.id }
                : { folderId: path.folderId, sectionId: path.sectionId, ref: { kind: 'path', id: path.id }, pos: zone }
            )
          }
          if (!draggingNode) return
          if (zone === 'before' || zone === 'after') {
            if (draggingNode.wholePath) {
              void api.placePath(draggingNode.pathId, {
                folderId: path.folderId,
                sectionId: path.sectionId,
                ref: { kind: 'path', id: path.id },
                pos: zone
              })
            } else {
              void api.moveNode(draggingNode.id, null, null, {
                folderId: path.folderId,
                sectionId: path.sectionId,
                ref: { kind: 'path', id: path.id },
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
        className="row node-row" data-reveal-id={node.id}
        {...mark} tabIndex={-1}
        style={{ marginLeft: depth * 16, paddingLeft: 4, '--indent': '4px' } as React.CSSProperties}
        data-active={active || undefined}
        data-selected={ctx.selectedRows.has(node.id) || undefined}
        data-menu-open={ctx.menuNodeId === node.id || undefined}
        data-unloaded={!live || undefined}
        data-sound={sound || undefined}
        onMouseEnter={(e) => {
          if (!live && !editingThis && !draggingNode) void api.hoverPage(node.id)
          if (!editingThis && !renaming && !draggingNode) hoverRowCard(node.id, e.currentTarget)
        }}
        onMouseLeave={() => {
          if (!live) void api.hoverPage(null)
          leaveRowCard()
        }}
        onClick={(e) => {
          leaveRowCard(true)
          if (editingThis) return
          if (!ctx.onRowClick(node.id, e)) void api.selectNode(node.id)
        }}
        onContextMenu={(e) => {
          if ((e.target as HTMLElement).closest('input')) return
          e.preventDefault()
          e.stopPropagation()
          leaveRowCard(true)
          if (ctx.selectedRows.has(node.id)) {
            ctx.openSelectionMenu([...ctx.selectedRows])
          } else {
            if (ctx.selectedRows.size > 0) ctx.clearSelection()
            ctx.openNodeMenu(node.id, open)
          }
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
          {mark?.['data-agent'] === 'updating' && <AgentTwist open={kids.length ? open : undefined} />}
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
            lettersOnly={s.prefs.pathIcons === 'letters'}
          />
          <IconReload className="favicon-reload" size={14} aria-hidden />
        </button>
        {renaming ? (
          <InlineInput
            initial={path.customTitle ? path.title : pageName}
            onSubmit={(v) => {
              setEditing(null)
              void api.renamePath(path.id, v)
            }}
            onCancel={() => setEditing(null)}
          />
        ) : editingThis ? (
          <InlineInput
            initial={node.url}
            onSubmit={(v) => {
              setEditing(null)
              // Unchanged: leave the page be, a reload could lose what's typed in it.
              if (v.trim() !== node.url) void api.navigateNode(node.id, v)
            }}
            onCancel={() => setEditing(null)}
          />
        ) : (
          <span
            className="node-text"
            onDoubleClick={(e) => {
              // Modified clicks select rows.
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
              leaveRowCard(true)
              setEditing({ kind: 'node', nodeId: node.id })
            }}
          >
            <span className="node-title">{main}</span>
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
            {sound === 'muted' ? <IconVolumeOff size={14} aria-hidden /> : <IconVolume size={14} aria-hidden />}
          </button>
        )}
        {active && (ctx.cmdHeld || ctx.shiftHeld) && !editingThis && !renaming ? (
          ctx.cmdHeld ? (
            // ⌘/Ctrl held: a link clicked now opens under this page, or in a new path.
            <span
              className="close-btn branch-hint"
              title={`${modClickLabel()}ed links open ${s.prefs.cmdClickLink === 'new-path' ? 'in a new path' : 'under this page'}`}
            >
              {s.prefs.cmdClickLink === 'new-path'
                ? <IconPath size={12} aria-hidden />
                : <IconGitBranch size={12} aria-hidden />}
            </span>
          ) : (
            // ⇧ held: a link clicked now opens in Peek.
            <span className="close-btn branch-hint" title="Shift-clicked links open in Peek">
              <IconEye size={12} aria-hidden />
            </span>
          )
        ) : (
          <>
            {!editingThis && !renaming && (detour || s.signInIds?.includes(node.id)) && <SignInKey />}
            {!editingThis && !renaming && (
              <button
                className="close-btn path-add-btn"
                aria-label="New Path below"
                title="New Path below"
                onClick={(e) => {
                  e.stopPropagation()
                  void api.newPathAfter(path.id)
                }}
              >
                <IconPlus size={12} aria-hidden />
              </button>
            )}
            <CloseButton
              label={
                ctx.selectedRows.has(node.id)
                  ? ctx.selectedRows.size === 1 ? 'Close selected tab' : `Close ${ctx.selectedRows.size} selected items`
                  : s.prefs.defaultCloseMode === 'branch'
                    ? `Close branch (${altClickLabel()} closes only this page)`
                    : `Close page (${altClickLabel()} closes its whole branch)`
              }
              onClose={(alt) => {
                if (ctx.selectedRows.has(node.id)) {
                  return ctx.closeSelection()
                }
                const mode = alt
                  ? s.prefs.defaultCloseMode === 'branch'
                    ? 'page'
                    : 'branch'
                  : s.prefs.defaultCloseMode
                return api.closeNode(node.id, mode)
              }}
            />
          </>
        )}
      </div>
      {kids.length > 0 && (
        <AnimatePresence initial={false}>
          {open &&
            kids.map((k) => (
              <m.div key={k.id} {...rowMotion}>
                <NodeRow node={k} depth={depth + 1} byParent={byParent} ctx={ctx} path={path} />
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
      <IconX size={12} aria-hidden />
    </button>
  )
}

function ChevronIcon({ open }: { open: boolean }) {
  return <IconChevronDown className="chev" data-open={open || undefined} size={14} aria-hidden />
}

function SearchIcon() {
  return <IconSearch size={14} aria-hidden />
}

function SidebarIcon() {
  return <IconLayoutSidebarSolid size={16} aria-hidden />
}

/**
 * Swiping back/forward: a snapshot of the page (main sends it; the real page
 * hides once it's up) slides aside and shrinks, pulling against resistance,
 * over a darker well with a chevron. The chevron firms up once letting go will
 * go. This view sits under the page, so it can draw there.
 */
