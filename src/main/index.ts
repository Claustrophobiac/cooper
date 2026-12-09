import { app, BaseWindow, dialog, ipcMain, Menu, WebContentsView, type WebContents } from 'electron'
import { join } from 'node:path'
import type { Snapshot, UiCommand } from '../shared/types'
import { resolveInput } from '../shared/url'
import { decideNavigation } from './detour'
import { searchNodes } from './search'
import { Store } from './store'
import { SPACE_HUES, TrailEngine } from './trails'

const SIDEBAR_W = 280
const INSET = 8
/** Pages kept alive besides the visible one. Everything else unloads. */
const WARM = 3
/** A navigation this soon after a real click/keypress counts as the person's. */
const GESTURE_MS = 1000

let win: BaseWindow
let sidebar: WebContentsView
/** ⌘K palette: a transparent view stacked above the page when open. */
let palette: WebContentsView
let paletteOpen = false
let engine: TrailEngine
let store: Store
let sidebarVisible = true

/** nodeId → live page. A node without a view is "unloaded". */
const pages = new Map<string, WebContentsView>()
/** Most recently shown first. */
let lru: string[] = []
let attached: string | null = null
const loading = new Set<string>()

interface PageMeta {
  nodeId: string
  /** The next commit is a load we started, not the user clicking. */
  programmatic: boolean
  /** Last trusted click/keypress in the page. */
  lastGesture: number
  /** Whether the navigation in flight started right after a gesture. */
  pendingGesture: boolean
  /** History shape after the last commit, to spot replacements. */
  histLen: number
  histIndex: number
}
const metaOf = new WeakMap<WebContents, PageMeta>()

// ── state broadcast & persistence ────────────────────────────

let pendingSend = false
let saveTimer: NodeJS.Timeout | null = null

function changed(): void {
  if (!pendingSend) {
    pendingSend = true
    setImmediate(() => {
      pendingSend = false
      if (!sidebar.webContents.isDestroyed()) sidebar.webContents.send('state', snapshot())
    })
  }
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(flush, 250)
}

function flush(): void {
  saveTimer = null
  store.save(engine.drainChanges(), engine.currentTrailId, engine.activeSpaceId)
}

function command(c: UiCommand): void {
  sidebar.webContents.focus()
  sidebar.webContents.send('command', c)
}

function snapshot(): Snapshot {
  const space = engine.activeSpace
  const back = engine.backTarget()
  const fwd = engine.forwardTarget()
  return {
    spaces: engine.orderedSpaces(),
    activeSpaceId: space.id,
    trails: engine.trailsInSpace(space.id).map((t) => ({ ...t, nodes: engine.trailNodes(t.id) })),
    currentTrailId: engine.currentTrailId,
    currentNodeId: engine.currentNode?.id ?? null,
    liveNodeIds: [...pages.keys()],
    loadingNodeIds: [...loading],
    detourNodeIds: engine.detourNodeIds,
    canGoBack: !!back,
    canGoForward: !!fwd,
    canUndoClose: engine.canUndoClose,
    sidebarVisible
  }
}

// ── page views ───────────────────────────────────────────────

function layout(): void {
  const { width, height } = win.getContentBounds()
  sidebar.setBounds({ x: 0, y: 0, width, height })
  palette?.setBounds({ x: 0, y: 0, width, height })
  const view = attached ? pages.get(attached) : undefined
  if (!view) return
  const x = sidebarVisible ? SIDEBAR_W : INSET
  view.setBounds({ x, y: INSET, width: Math.max(0, width - x - INSET), height: Math.max(0, height - INSET * 2) })
}

/** Isolated spaces get their own cookies and storage. */
function partitionFor(nodeId: string): string | undefined {
  const trail = engine.trails.get(engine.node(nodeId)?.trailId ?? '')
  const space = trail && engine.spaces.get(trail.spaceId)
  return space?.isolated ? `persist:space-${space.id}` : undefined
}

function createPage(nodeId: string): WebContentsView {
  const view = new WebContentsView({
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      preload: join(__dirname, '../preload/page.js'),
      partition: partitionFor(nodeId)
    }
  })
  view.setBorderRadius(10)
  view.setBackgroundColor('#ffffff')
  const wc = view.webContents
  const meta: PageMeta = { nodeId, programmatic: false, lastGesture: 0, pendingGesture: false, histLen: 0, histIndex: -1 }
  metaOf.set(wc, meta)

  wc.on('did-start-navigation', (_e, _url, isSameDocument, isMainFrame) => {
    if (isMainFrame && !isSameDocument) meta.pendingGesture = Date.now() - meta.lastGesture < GESTURE_MS
  })
  wc.on('did-navigate', (_e, url) => onNavigate(meta, url))
  wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    // #hash and SPA route changes stay in the same node.
    if (!isMainFrame) return
    engine.updateNode(meta.nodeId, { url })
    changed()
  })
  wc.on('page-title-updated', (_e, title) => {
    engine.updateNode(meta.nodeId, { title })
    changed()
  })
  wc.on('page-favicon-updated', (_e, icons) => {
    engine.updateNode(meta.nodeId, { favicon: icons[0] ?? null })
    changed()
  })
  wc.on('did-start-loading', () => {
    loading.add(meta.nodeId)
    changed()
  })
  wc.on('did-stop-loading', () => {
    loading.delete(meta.nodeId)
    changed()
  })
  wc.setWindowOpenHandler(({ url, disposition }) => {
    // Real popups (OAuth, payment) need their opener, so let them open.
    if (disposition === 'new-window') return { action: 'allow' }
    const parent = engine.node(meta.nodeId)
    if (!parent) return { action: 'deny' }
    // ⌘-click / middle-click arrive as background-tab: branch quietly.
    const child = engine.addNode(parent.trailId, parent.id, url, { focus: false })
    if (disposition === 'background-tab') changed()
    else showNode(child.id)
    return { action: 'deny' }
  })
  return view
}

/** Every committed main-frame navigation decides where the trail goes. */
function onNavigate(meta: PageMeta, url: string): void {
  const wc = pages.get(meta.nodeId)?.webContents
  const hist = wc ? { len: wc.navigationHistory.length(), index: wc.navigationHistory.getActiveIndex() } : null
  const replaced = !!hist && hist.len === meta.histLen && hist.index === meta.histIndex
  if (hist) {
    meta.histLen = hist.len
    meta.histIndex = hist.index
  }

  const node = engine.node(meta.nodeId)
  if (!node) return
  if (meta.programmatic) {
    // A load we started; redirects merge into this node.
    meta.programmatic = false
    if (url !== node.url) engine.updateNode(node.id, { url })
    changed()
    return
  }
  if (url === node.url) return // reload

  const decision = decideNavigation({
    fromUrl: node.url,
    toUrl: url,
    inDetour: engine.inDetour(node.id),
    userGesture: meta.pendingGesture,
    replaced
  })
  meta.pendingGesture = false

  switch (decision) {
    case 'detour-start':
      engine.startDetour(node.id)
      engine.updateNode(node.id, { url })
      break
    case 'detour-step':
    case 'merge':
      engine.updateNode(node.id, { url })
      break
    case 'detour-end':
      engine.updateNode(node.id, { url })
      engine.endDetour(node.id)
      break
    case 'branch': {
      const visible = attached === node.id
      const parent = node.parentId ? engine.node(node.parentId) : undefined
      // In-page history back (e.g. a site's own back link to where we came from).
      const target =
        parent && parent.url === url
          ? parent
          : (engine.findChildByUrl(node.id, url) ?? engine.addNode(node.trailId, node.id, url, { focus: false }))
      rekey(node.id, target.id)
      if (visible) engine.select(target.id)
    }
  }
  changed()
}

/** Leaving a node mid sign-in puts its original page back. */
function abandonDetour(nodeId: string | null): void {
  if (!nodeId || !engine.inDetour(nodeId)) return
  engine.revertDetour(nodeId)
  destroyView(nodeId)
}

/** The view that showed `from` now shows `to`; `from` becomes unloaded. */
function rekey(from: string, to: string): void {
  const view = pages.get(from)
  if (!view) return
  const other = pages.get(to)
  if (other && other !== view) destroyView(to)
  pages.delete(from)
  pages.set(to, view)
  metaOf.get(view.webContents)!.nodeId = to
  lru = lru.map((id) => (id === from ? to : id))
  if (attached === from) attached = to
  if (loading.delete(from)) loading.add(to)
}

function destroyView(nodeId: string): void {
  const view = pages.get(nodeId)
  if (!view) return
  pages.delete(nodeId)
  lru = lru.filter((id) => id !== nodeId)
  loading.delete(nodeId)
  if (attached === nodeId) {
    win.contentView.removeChildView(view)
    attached = null
  }
  view.webContents.close()
}

function detach(): void {
  abandonDetour(attached)
  const view = attached ? pages.get(attached) : undefined
  if (view) win.contentView.removeChildView(view)
  attached = null
}

function showNode(nodeId: string): void {
  const node = engine.select(nodeId)
  if (!node) return
  let view = pages.get(nodeId)
  if (!view) {
    view = createPage(nodeId)
    pages.set(nodeId, view)
    metaOf.get(view.webContents)!.programmatic = true
    void view.webContents.loadURL(node.url)
  }
  if (attached !== nodeId) {
    detach() // also abandons a sign-in left half-way
    win.contentView.addChildView(view)
    attached = nodeId
  }
  layout()

  lru = [nodeId, ...lru.filter((id) => id !== nodeId)]
  for (const id of lru.slice(WARM + 1)) destroyView(id)
  changed()
}

function showCurrent(): void {
  const node = engine.currentNode
  if (node) showNode(node.id)
  else {
    detach()
    changed()
  }
}

// ── actions (sidebar + menu) ─────────────────────────────────

function newTrail(): void {
  const cur = engine.currentTrail
  const space = engine.activeSpace
  const trail =
    cur && cur.spaceId === space.id && engine.trailNodes(cur.id).length === 0 ? cur : engine.createTrail(space.id)
  detach()
  changed()
  command({ type: 'edit-trail', trailId: trail.id })
}

function openInNewTrail(input: string): void {
  const url = resolveInput(input)
  if (!url) return
  const trail = engine.createTrail(engine.activeSpace.id)
  showNode(engine.addNode(trail.id, null, url, { focus: true }).id)
}

function loadUi(view: WebContentsView, hash?: string): void {
  if (process.env.ELECTRON_RENDERER_URL) void view.webContents.loadURL(process.env.ELECTRON_RENDERER_URL + (hash ? `#${hash}` : ''))
  else void view.webContents.loadFile(join(__dirname, '../renderer/index.html'), hash ? { hash } : undefined)
}

function openPalette(): void {
  if (paletteOpen) return
  paletteOpen = true
  win.contentView.addChildView(palette) // re-adding puts it on top
  layout()
  palette.webContents.focus()
  palette.webContents.send('command', { type: 'palette-open' } satisfies UiCommand)
}

function closePalette(): void {
  if (!paletteOpen) return
  paletteOpen = false
  win.contentView.removeChildView(palette)
  const page = attached ? pages.get(attached) : undefined
  if (page) page.webContents.focus()
  else sidebar.webContents.focus()
}

const actions = {
  newTrail,
  openPalette,
  closePalette,
  search(query: string) {
    return searchNodes(engine, query)
  },
  openResult(nodeId: string, newTrail: boolean) {
    const node = engine.node(nodeId)
    if (!node) return
    closePalette()
    if (newTrail) return openInNewTrail(node.url)
    const spaceId = engine.trails.get(node.trailId)?.spaceId
    if (spaceId && spaceId !== engine.activeSpaceId) {
      detach()
      engine.switchSpace(spaceId)
    }
    showNode(nodeId)
  },
  openInput(input: string) {
    closePalette()
    openInNewTrail(input)
  },
  submitTrail(trailId: string, input: string) {
    const url = resolveInput(input)
    if (!url || !engine.trails.has(trailId)) return
    showNode(engine.addNode(trailId, null, url, { focus: true }).id)
  },
  selectNode(nodeId: string) {
    showNode(nodeId)
  },
  /** ⌘L: change this node's page in place. */
  navigateNode(nodeId: string, input: string) {
    const url = resolveInput(input)
    if (!url || !engine.node(nodeId)) return
    engine.updateNode(nodeId, { url, title: '', favicon: null })
    const view = pages.get(nodeId)
    if (view) {
      metaOf.get(view.webContents)!.programmatic = true
      void view.webContents.loadURL(url)
    }
    showNode(nodeId)
  },
  closeNode(nodeId: string, promoteChildren: boolean) {
    const node = engine.node(nodeId)
    if (!node) return
    // The top page is the trail. Closing it (with its branch) closes the trail.
    const roots = engine.children(null, node.trailId)
    const emptiesTrail = !promoteChildren || !engine.children(nodeId, node.trailId).length
    if (node.parentId === null && roots.length === 1 && emptiesTrail) return actions.closeTrail(node.trailId)
    const gone = promoteChildren ? [nodeId] : engine.subtree(nodeId)
    engine.closeNode(nodeId, promoteChildren)
    gone.forEach(destroyView)
    showCurrent()
    command({ type: 'closed', label: engine.peekUndoLabel() ?? 'Page' })
  },
  closeTrail(trailId: string) {
    engine.trailNodes(trailId).forEach((n) => destroyView(n.id))
    engine.closeTrail(trailId)
    showCurrent()
    command({ type: 'closed', label: engine.peekUndoLabel() ?? 'Trail' })
  },
  renameTrail(trailId: string, title: string) {
    engine.renameTrail(trailId, title)
    changed()
  },
  toggleTrail(trailId: string) {
    engine.toggleTrail(trailId)
    changed()
  },
  back() {
    const t = engine.backTarget()
    if (t) showNode(t.id)
  },
  forward() {
    const t = engine.forwardTarget()
    if (t) showNode(t.id)
  },
  reload() {
    if (attached) pages.get(attached)?.webContents.reload()
  },
  undoClose() {
    const id = engine.undoClose()
    if (id) showNode(id)
    else showCurrent()
  },
  toggleSidebar() {
    sidebarVisible = !sidebarVisible
    layout()
    changed()
  },
  ready() {
    return snapshot()
  },

  // ── spaces ──
  switchSpace(spaceId: string) {
    if (spaceId === engine.activeSpaceId || !engine.spaces.has(spaceId)) return
    detach()
    engine.switchSpace(spaceId)
    if (engine.currentTrail) showCurrent()
    else newTrail()
  },
  createSpace() {
    const space = engine.createSpace(`Space ${engine.spaces.size + 1}`)
    actions.switchSpace(space.id)
    command({ type: 'rename-space', spaceId: space.id })
  },
  renameSpace(spaceId: string, name: string) {
    engine.updateSpace(spaceId, { name })
    changed()
  },
  moveTrail(trailId: string, spaceId: string) {
    const wasCurrent = engine.currentTrailId === trailId
    engine.moveTrail(trailId, spaceId)
    if (wasCurrent) {
      detach()
      if (engine.currentTrail) showCurrent()
      else newTrail()
    } else changed()
  },
  setSpaceIsolated(spaceId: string, isolated: boolean) {
    setIsolated(spaceId, isolated)
  },
  spaceMenu(spaceId: string) {
    const space = engine.spaces.get(spaceId)
    if (!space) return
    Menu.buildFromTemplate([
      { label: 'Rename…', click: () => command({ type: 'rename-space', spaceId }) },
      {
        label: 'Color',
        submenu: SPACE_HUES.map((hue, i) => ({
          label: HUE_NAMES[i],
          type: 'radio' as const,
          checked: Math.round(space.hue) === hue,
          click: () => {
            engine.updateSpace(spaceId, { hue })
            changed()
          }
        }))
      },
      {
        label: 'Separate Cookies & Logins',
        type: 'checkbox',
        checked: space.isolated,
        click: () => setIsolated(spaceId, !space.isolated)
      },
      { type: 'separator' },
      { label: 'New Space', click: actions.createSpace },
      {
        label: 'Delete Space…',
        enabled: engine.spaces.size > 1,
        click: () => void deleteSpace(spaceId)
      }
    ]).popup({ window: win })
  }
}

const HUE_NAMES = ['Olive', 'Blue', 'Rose', 'Teal', 'Amber', 'Violet', 'Green', 'Coral']

function spaceNodeIds(spaceId: string): string[] {
  return engine.trailsInSpace(spaceId).flatMap((t) => engine.trailNodes(t.id).map((n) => n.id))
}

/** Switching cookie jars means every live page of the space must reload. */
function setIsolated(spaceId: string, isolated: boolean): void {
  engine.updateSpace(spaceId, { isolated })
  spaceNodeIds(spaceId).forEach(destroyView)
  if (spaceId === engine.activeSpaceId) showCurrent()
  else changed()
}

async function deleteSpace(spaceId: string): Promise<void> {
  const space = engine.spaces.get(spaceId)
  if (!space) return
  const count = engine.trailsInSpace(spaceId).length
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    message: `Delete “${space.name}”?`,
    detail:
      count > 0
        ? `Its ${count} trail${count === 1 ? '' : 's'} will be deleted too. This can't be undone.`
        : "This can't be undone.",
    buttons: ['Delete Space', 'Cancel'],
    defaultId: 1,
    cancelId: 1
  })
  if (response !== 0) return
  spaceNodeIds(spaceId).forEach(destroyView)
  const wasActive = engine.activeSpaceId === spaceId
  engine.deleteSpace(spaceId)
  if (wasActive) {
    if (engine.currentTrail) showCurrent()
    else newTrail()
  } else changed()
}

type ActionName = keyof typeof actions

ipcMain.on('cooper:gesture', (e) => {
  const meta = metaOf.get(e.sender)
  if (meta) meta.lastGesture = Date.now()
})

ipcMain.handle('cooper', (_e, name: ActionName, ...args: unknown[]) => {
  const fn = actions[name] as ((...a: unknown[]) => unknown) | undefined
  if (!fn) throw new Error(`Unknown action ${String(name)}`)
  return fn(...args)
})

// ── menu ─────────────────────────────────────────────────────

function buildMenu(): void {
  const page = () => (attached ? pages.get(attached)?.webContents : undefined)
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { role: 'appMenu' },
      {
        label: 'File',
        submenu: [
          { label: 'New Trail', accelerator: 'CmdOrCtrl+T', click: newTrail },
          {
            label: 'Search Trails…',
            accelerator: 'CmdOrCtrl+K',
            click: () => (paletteOpen ? closePalette() : openPalette())
          },
          {
            label: 'Open Location…',
            accelerator: 'CmdOrCtrl+L',
            click: () => {
              const n = engine.currentNode
              if (n) command({ type: 'edit-node', nodeId: n.id })
              else newTrail()
            }
          },
          { type: 'separator' },
          {
            label: 'Close Page',
            accelerator: 'CmdOrCtrl+W',
            click: () => {
              const n = engine.currentNode
              if (n) actions.closeNode(n.id, false)
              else if (engine.currentTrail) actions.closeTrail(engine.currentTrail.id)
            }
          },
          {
            label: 'Close Page, Keep Branch',
            accelerator: 'Alt+CmdOrCtrl+W',
            click: () => {
              const n = engine.currentNode
              if (n) actions.closeNode(n.id, true)
            }
          },
          { label: 'Reopen Closed', accelerator: 'Shift+CmdOrCtrl+T', click: actions.undoClose }
        ]
      },
      { role: 'editMenu' },
      {
        label: 'View',
        submenu: [
          { label: 'Toggle Sidebar', accelerator: 'CmdOrCtrl+S', click: actions.toggleSidebar },
          { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: actions.reload },
          { type: 'separator' },
          { label: 'Developer Tools', accelerator: 'Alt+CmdOrCtrl+I', click: () => page()?.toggleDevTools() },
          {
            label: 'Sidebar Developer Tools',
            accelerator: 'Alt+Shift+CmdOrCtrl+I',
            click: () => sidebar.webContents.openDevTools({ mode: 'detach' })
          }
        ]
      },
      {
        label: 'Spaces',
        submenu: [
          { label: 'New Space', accelerator: 'Ctrl+CmdOrCtrl+N', click: actions.createSpace },
          { type: 'separator' },
          ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({
            label: `Space ${n}`,
            accelerator: `Ctrl+${n}`,
            click: () => {
              const s = engine.orderedSpaces()[n - 1]
              if (s) actions.switchSpace(s.id)
            }
          }))
        ]
      },
      {
        label: 'Go',
        submenu: [
          { label: 'Back', accelerator: 'CmdOrCtrl+[', click: actions.back },
          { label: 'Forward', accelerator: 'CmdOrCtrl+]', click: actions.forward }
        ]
      },
      { role: 'windowMenu' }
    ])
  )
}

// ── app lifecycle ────────────────────────────────────────────

const pendingUrls: string[] = []
app.on('open-url', (e, url) => {
  // Links from outside (Slack, Mail…) always start a new trail.
  e.preventDefault()
  if (app.isReady() && win) openInNewTrail(url)
  else pendingUrls.push(url)
})

app.whenReady().then(() => {
  store = new Store(join(app.getPath('userData'), 'cooper.db'))
  engine = new TrailEngine(store.load())
  engine.ensureSpace()

  win = new BaseWindow({
    width: 1280,
    height: 820,
    minWidth: 640,
    minHeight: 400,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    backgroundColor: '#e3e5c2'
  })
  sidebar = new WebContentsView({
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: true, contextIsolation: true }
  })
  sidebar.setBackgroundColor('#00000000')
  win.contentView.addChildView(sidebar)

  loadUi(sidebar)

  // Loaded up front so ⌘K opens instantly; only attached while open.
  palette = new WebContentsView({
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: true, contextIsolation: true }
  })
  palette.setBackgroundColor('#00000000')
  loadUi(palette, 'palette')
  palette.webContents.on('blur', closePalette)

  win.on('resize', layout)
  win.on('closed', () => app.quit())
  layout()
  buildMenu()

  sidebar.webContents.once('did-finish-load', () => {
    showCurrent()
    for (const url of pendingUrls.splice(0)) openInNewTrail(url)
    if (!engine.currentTrail) newTrail()
  })
})

let storeClosed = false
app.on('before-quit', () => {
  if (!engine || storeClosed) return
  if (saveTimer) clearTimeout(saveTimer)
  engine.revertAllDetours()
  flush()
  store.close()
  storeClosed = true
})

app.on('window-all-closed', () => app.quit())
