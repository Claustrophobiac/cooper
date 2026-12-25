import {
  ipcMain,
  nativeImage,
  type ContextMenuParams,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type IpcMainServiceWorkerEvent,
  type IpcMainServiceWorkerInvokeEvent,
  type ServiceWorkerMain,
  type Session,
  type WebContents
} from 'electron'

type AnyIpcEvent = IpcMainEvent | IpcMainServiceWorkerEvent
type AnyIpcInvokeEvent = IpcMainInvokeEvent | IpcMainServiceWorkerInvokeEvent
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { callingExtension } from './extension-guard'

export type ChromeContextType =
  | 'all'
  | 'page'
  | 'frame'
  | 'selection'
  | 'link'
  | 'editable'
  | 'image'
  | 'video'
  | 'audio'
  | 'launcher'
  | 'browser_action'
  | 'page_action'
  | 'action'

export interface ChromeContextMenuProps {
  id: string
  type?: 'normal' | 'checkbox' | 'radio' | 'separator'
  title?: string
  checked?: boolean
  contexts?: ChromeContextType[]
  visible?: boolean
  enabled?: boolean
  parentId?: string
  documentUrlPatterns?: string[]
  targetUrlPatterns?: string[]
}

export interface ExtensionMenuNode {
  id: string
  extensionId: string
  type: 'item' | 'checkbox' | 'radio' | 'separator'
  label: string
  enabled: boolean
  checked?: boolean
  iconDataUrl?: string
  submenu?: ExtensionMenuNode[]
  click?: () => void
}

export interface RuntimeInstalledDetails {
  reason: 'install' | 'update' | 'chrome_update' | 'shared_module_update'
  previousVersion?: string
}

export interface ContextMenuTabInfo {
  id: number
  windowId: number
  url: string
  title: string
  active: boolean
  pinned?: boolean
  loading?: boolean
  audible?: boolean
  muted?: boolean
}

type LifecycleEventName = 'contextMenus.onClicked' | 'runtime.onInstalled' | 'runtime.onStartup'

type EventTarget =
  | { type: 'frame'; wc: WebContents }
  | { type: 'service-worker'; extensionId: string }

interface PersistedState {
  versions: Record<string, string>
  menus: Record<string, ChromeContextMenuProps[]>
}

interface PendingLifecycle {
  installed?: RuntimeInstalledDetails
  startup?: boolean
}

const DEFAULT_CONTEXTS: ChromeContextType[] = ['page']
const PAGE_SPECIFIC_CONTEXTS: ChromeContextType[] = ['link', 'image', 'video', 'audio', 'selection', 'editable']
const VALID_MEDIA_TYPES = new Set(['image', 'video', 'audio'])

const CH_CREATE = 'cooper-crx-cm-create'
const CH_UPDATE = 'cooper-crx-cm-update'
const CH_REMOVE = 'cooper-crx-cm-remove'
const CH_REMOVE_ALL = 'cooper-crx-cm-remove-all'
const CH_LISTEN = 'cooper-crx-event-listen'
const CH_UNLISTEN = 'cooper-crx-event-unlisten'

function eventChannel(name: LifecycleEventName): string {
  return `cooper-crx-evt:${name}`
}

const MAX_PATTERN_LEN = 1024

/** Linear-time O(n+m) `*` wildcard matcher (immune to catastrophic regex backtracking). */
function wildcardMatch(pattern: string, text: string): boolean {
  if (pattern.length > MAX_PATTERN_LEN) return false
  let p = 0
  let t = 0
  let starIdx = -1
  let matchIdx = 0
  while (t < text.length) {
    if (p < pattern.length && pattern[p] === text[t]) {
      p++
      t++
    } else if (p < pattern.length && pattern[p] === '*') {
      starIdx = p++
      matchIdx = t
    } else if (starIdx !== -1) {
      p = starIdx + 1
      t = ++matchIdx
    } else {
      return false
    }
  }
  while (p < pattern.length && pattern[p] === '*') p++
  return p === pattern.length
}

/** Matches a Chrome extension match pattern (e.g. `<all_urls>`, `*://*.example.com/*`) against a URL. */
export function matchesChromePattern(pattern: string, url: string): boolean {
  if (!pattern || !url || pattern.length > MAX_PATTERN_LEN) return false
  if (pattern === '<all_urls>') {
    return /^(https?|file|ftp|urn|ws|wss):/i.test(url)
  }
  const match = /^(\*|https?|file|ftp|ws|wss):\/\/([^/]*)(\/.*)$/i.exec(pattern)
  if (!match) {
    // Fallback wildcard match for unusual patterns
    return wildcardMatch(pattern, url)
  }
  const [, rawScheme, rawHost, rawPath] = match
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  const scheme = parsed.protocol.replace(/:$/, '').toLowerCase()
  const patScheme = rawScheme.toLowerCase()
  if (patScheme === '*') {
    if (scheme !== 'http' && scheme !== 'https') return false
  } else if (scheme !== patScheme) {
    return false
  }

  if (patScheme !== 'file') {
    const host = parsed.hostname.toLowerCase()
    const patHost = rawHost.toLowerCase()
    if (patHost === '*') {
      if (!host) return false
    } else if (patHost.startsWith('*.')) {
      const base = patHost.slice(2)
      if (host !== base && !host.endsWith(`.${base}`)) return false
    } else if (host !== patHost) {
      return false
    }
  }

  const pathAndSearch = `${parsed.pathname}${parsed.search}`
  return wildcardMatch(rawPath, pathAndSearch)
}

/** Computes active Chrome context menu types from Electron's ContextMenuParams. */
export function getContextsFromParams(params: Partial<ContextMenuParams>): Set<ChromeContextType> {
  const contexts = new Set<ChromeContextType>(['all'])
  if (params.linkURL) contexts.add('link')
  if (params.mediaType === 'image' || params.hasImageContents) contexts.add('image')
  if (params.mediaType === 'video') contexts.add('video')
  if (params.mediaType === 'audio') contexts.add('audio')
  if (params.selectionText?.trim()) contexts.add('selection')
  if (params.isEditable) contexts.add('editable')
  if (params.frameURL && params.frameURL !== params.pageURL) contexts.add('frame')
  const hasSpecific = PAGE_SPECIFIC_CONTEXTS.some((c) => contexts.has(c))
  if (params.pageURL && !hasSpecific) contexts.add('page')
  return contexts
}

export function formatContextMenuTitle(title: string, selectionText?: string): string {
  if (!title.includes('%s')) return title
  const raw = (selectionText ?? '').trim().replace(/\s+/g, ' ')
  const clipped = raw.length > 32 ? `${raw.slice(0, 32)}…` : raw
  return title.split('%s').join(clipped)
}

export function matchesContextConditions(
  props: ChromeContextMenuProps,
  conditions: { contexts: Set<ChromeContextType>; targetUrl?: string; documentUrl?: string }
): boolean {
  if (props.visible === false) return false
  const allowed = props.contexts?.length ? props.contexts : DEFAULT_CONTEXTS
  if (!allowed.some((c) => conditions.contexts.has(c))) return false

  if (props.targetUrlPatterns && props.targetUrlPatterns.length > 0) {
    if (!conditions.targetUrl) return false
    if (!props.targetUrlPatterns.some((pat) => matchesChromePattern(pat, conditions.targetUrl!))) return false
  }
  if (props.documentUrlPatterns && props.documentUrlPatterns.length > 0) {
    if (!conditions.documentUrl) return false
    if (!props.documentUrlPatterns.some((pat) => matchesChromePattern(pat, conditions.documentUrl!))) return false
  }
  return true
}

function normalizeCreateProps(raw: Record<string, unknown>): ChromeContextMenuProps | null {
  const rawId = raw.id
  if (typeof rawId !== 'string' && typeof rawId !== 'number') return null
  const id = String(rawId)
  const type =
    raw.type === 'checkbox' || raw.type === 'radio' || raw.type === 'separator' || raw.type === 'normal'
      ? raw.type
      : 'normal'
  const title = typeof raw.title === 'string' ? raw.title : undefined
  if (!title && type !== 'separator') return null

  const contexts = Array.isArray(raw.contexts)
    ? raw.contexts.filter((c): c is ChromeContextType => typeof c === 'string')
    : typeof raw.contexts === 'string'
      ? [raw.contexts as ChromeContextType]
      : undefined

  return {
    id,
    type,
    title,
    checked: typeof raw.checked === 'boolean' ? raw.checked : undefined,
    contexts: contexts?.length ? contexts : undefined,
    visible: typeof raw.visible === 'boolean' ? raw.visible : undefined,
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : undefined,
    parentId: typeof raw.parentId === 'string' || typeof raw.parentId === 'number' ? String(raw.parentId) : undefined,
    documentUrlPatterns: Array.isArray(raw.documentUrlPatterns)
      ? raw.documentUrlPatterns.filter((p): p is string => typeof p === 'string')
      : undefined,
    targetUrlPatterns: Array.isArray(raw.targetUrlPatterns)
      ? raw.targetUrlPatterns.filter((p): p is string => typeof p === 'string')
      : undefined
  }
}

function resolveExtensionIconPath(extension: Electron.Extension): string | null {
  const manifest = extension.manifest as {
    icons?: Record<string, string>
    action?: { default_icon?: string | Record<string, string> }
    browser_action?: { default_icon?: string | Record<string, string> }
  } | undefined
  if (!manifest) return null
  const pickFromRecord = (record?: Record<string, string>): string | null => {
    if (!record || typeof record !== 'object') return null
    for (const size of ['32', '24', '16', '48', '64', '128']) {
      if (typeof record[size] === 'string') return record[size]
    }
    const first = Object.values(record).find((v) => typeof v === 'string')
    return first ?? null
  }
  const actionIcon = manifest.action?.default_icon ?? manifest.browser_action?.default_icon
  const rel =
    pickFromRecord(manifest.icons) ??
    (typeof actionIcon === 'string' ? actionIcon : pickFromRecord(actionIcon))
  if (!rel) return null
  try {
    const realBase = realpathSync(extension.path)
    const candidate = join(realBase, rel.replace(/^[/\\]+/, ''))
    if (!existsSync(candidate)) return null
    const st = lstatSync(candidate)
    const realTarget = st.isSymbolicLink() ? realpathSync(candidate) : realpathSync(candidate)
    const relPath = relative(realBase, realTarget)
    if (!relPath || relPath.startsWith('..') || isAbsolute(relPath)) return null
    return realTarget
  } catch {
    return null
  }
}

/** The session a message came from, or null if it carries another extension's ID. */
function getEventSession(event: AnyIpcEvent | AnyIpcInvokeEvent, extensionId: string): Session | null {
  if (!extensionId || callingExtension(event) !== extensionId) return null
  const anyEvt = event as unknown as { type?: string; session?: Session; sender?: WebContents }
  if (anyEvt.type === 'service-worker') return anyEvt.session ?? null
  return anyEvt.sender?.session ?? null
}

/**
 * Full `chrome.contextMenus` + `chrome.runtime.onInstalled` / `onStartup`
 * manager for Cooper's extensions across all sessions (default + isolated spaces).
 */
export class ExtensionContextMenus {
  private sessions = new Set<Session>()
  private hookedWorkers = new WeakSet<ServiceWorkerMain>()
  private ipcInstalled = false

  /** Session -> extensionId -> itemId -> props */
  private menusBySession = new Map<Session, Map<string, Map<string, ChromeContextMenuProps>>>()
  /** Session -> eventName -> extensionId -> targets */
  private listeners = new Map<Session, Map<LifecycleEventName, Map<string, EventTarget[]>>>()
  /** Session -> extensionId -> pending runtime lifecycle events awaiting listener registration */
  private pendingLifecycle = new Map<Session, Map<string, PendingLifecycle>>()
  /** Session -> extensionId -> currently running MV3 service worker */
  private runningWorkers = new Map<Session, Map<string, ServiceWorkerMain>>()

  private persisted: PersistedState = { versions: {}, menus: {} }
  private iconCache = new Map<string, string | undefined>()
  private saveTimer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private storagePath?: string,
    private getTabInfo?: (wc: WebContents) => ContextMenuTabInfo,
    private onUse?: (session: Session, extensionId: string, wc: WebContents) => void
  ) {
    this.loadPersisted()
  }

  private loadPersisted(): void {
    if (!this.storagePath || !existsSync(this.storagePath)) return
    try {
      const parsed = JSON.parse(readFileSync(this.storagePath, 'utf8')) as Partial<PersistedState>
      if (parsed && typeof parsed === 'object') {
        this.persisted = {
          versions: parsed.versions && typeof parsed.versions === 'object' ? { ...parsed.versions } : {},
          menus: parsed.menus && typeof parsed.menus === 'object' ? { ...parsed.menus } : {}
        }
      }
    } catch {
      this.persisted = { versions: {}, menus: {} }
    }
  }

  private scheduleSave(): void {
    if (!this.storagePath) return
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      this.flushSave()
    }, 120)
  }

  flushSave(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    if (!this.storagePath) return
    try {
      mkdirSync(dirname(this.storagePath), { recursive: true })
      writeFileSync(this.storagePath, JSON.stringify(this.persisted, null, 2))
    } catch (err) {
      console.error('[extensions] failed to persist context menus', err)
    }
  }

  dispose(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
  }

  /** Registers IPC handlers for a session (default or isolated space). */
  attachSession(session: Session): void {
    if (this.sessions.has(session)) return
    this.sessions.add(session)
    this.menusBySession.set(session, new Map())
    this.listeners.set(session, new Map())
    this.pendingLifecycle.set(session, new Map())
    this.runningWorkers.set(session, new Map())

    this.ensureGlobalIpc()

    const extensionIdFromScope = (scope?: string): string | null => {
      if (!scope?.startsWith('chrome-extension://')) return null
      const id = scope.slice('chrome-extension://'.length).split('/')[0]
      return id || null
    }

    const hookWorker = (sw: ServiceWorkerMain) => {
      if (this.hookedWorkers.has(sw)) return
      this.hookedWorkers.add(sw)
      sw.ipc.handle(CH_CREATE, this.onCreate)
      sw.ipc.handle(CH_UPDATE, this.onUpdate)
      sw.ipc.handle(CH_REMOVE, this.onRemove)
      sw.ipc.handle(CH_REMOVE_ALL, this.onRemoveAll)
      sw.ipc.on(CH_LISTEN, this.onListen)
      sw.ipc.on(CH_UNLISTEN, this.onUnlisten)
    }

    session.serviceWorkers?.on?.('running-status-changed', ({ runningStatus, versionId }) => {
      const sw = session.serviceWorkers.getWorkerFromVersionID?.(versionId)
      const extId = extensionIdFromScope(sw?.scope)
      if (!sw || !extId) return
      if (runningStatus === 'starting' || runningStatus === 'running') {
        hookWorker(sw)
      }
      if (runningStatus === 'running') {
        this.runningWorkers.get(session)?.set(extId, sw)
        this.flushPendingLifecycle(session, extId)
      } else if (runningStatus === 'stopping' || runningStatus === 'stopped') {
        const cur = this.runningWorkers.get(session)?.get(extId)
        if (cur === sw) this.runningWorkers.get(session)?.delete(extId)
      }
    })

    session.extensions?.on?.('extension-unloaded', (_e, ext) => {
      this.menusBySession.get(session)?.delete(ext.id)
      this.pendingLifecycle.get(session)?.delete(ext.id)
      this.runningWorkers.get(session)?.delete(ext.id)
      this.removeListenersForExtension(session, ext.id)
      this.iconCache.delete(ext.id)
    })
  }

  private ensureGlobalIpc(): void {
    if (this.ipcInstalled) return
    this.ipcInstalled = true
    if (!ipcMain?.handle) return
    ipcMain.handle(CH_CREATE, this.onCreate)
    ipcMain.handle(CH_UPDATE, this.onUpdate)
    ipcMain.handle(CH_REMOVE, this.onRemove)
    ipcMain.handle(CH_REMOVE_ALL, this.onRemoveAll)
    ipcMain.on(CH_LISTEN, this.onListen)
    ipcMain.on(CH_UNLISTEN, this.onUnlisten)
  }

  /**
   * Called whenever an extension is loaded into a session.
   * Restores persisted context menus (if version unchanged) and queues the
   * appropriate `runtime.onInstalled` or `runtime.onStartup` event so the
   * extension registers or refreshes its context menu items.
   */
  onExtensionLoaded(
    session: Session,
    extension: Electron.Extension,
    hint?: 'install' | 'update' | 'startup'
  ): void {
    this.attachSession(session)
    this.iconCache.delete(extension.id)

    const prevVersion = this.persisted.versions[extension.id]
    const sessionPending = this.pendingLifecycle.get(session)!
    const pending: PendingLifecycle = sessionPending.get(extension.id) ?? {}

    if (hint === 'install') {
      delete this.persisted.menus[extension.id]
      this.persisted.versions[extension.id] = extension.version
      this.scheduleSave()
      pending.installed = { reason: 'install' }
    } else if (hint === 'update') {
      delete this.persisted.menus[extension.id]
      this.persisted.versions[extension.id] = extension.version
      this.scheduleSave()
      pending.installed = { reason: 'update', previousVersion: prevVersion ?? extension.version }
    } else if (!prevVersion) {
      // Previously installed before Cooper tracked onInstalled — fire `chrome_update`
      // so extensions register context menus without opening fresh-install onboarding tabs.
      this.persisted.versions[extension.id] = extension.version
      this.scheduleSave()
      pending.installed = { reason: 'chrome_update' }
    } else if (prevVersion !== extension.version) {
      delete this.persisted.menus[extension.id]
      this.persisted.versions[extension.id] = extension.version
      this.scheduleSave()
      pending.installed = { reason: 'update', previousVersion: prevVersion }
    } else {
      // Same version across restart: restore persisted menus immediately and fire onStartup.
      const saved = this.persisted.menus[extension.id]
      if (saved?.length) {
        const items = this.ensureItemMap(session, extension.id)
        for (const prop of saved) {
          if (!items.has(prop.id)) items.set(prop.id, { ...prop })
        }
      }
      pending.startup = true
    }

    sessionPending.set(extension.id, pending)
    this.flushPendingLifecycle(session, extension.id)
  }

  /** Permanently forgets persisted menus & version metadata when an extension is uninstalled. */
  onExtensionRemoved(extensionId: string): void {
    delete this.persisted.versions[extensionId]
    delete this.persisted.menus[extensionId]
    this.iconCache.delete(extensionId)
    for (const session of this.sessions) {
      this.menusBySession.get(session)?.delete(extensionId)
      this.pendingLifecycle.get(session)?.delete(extensionId)
      this.removeListenersForExtension(session, extensionId)
    }
    this.scheduleSave()
  }

  private ensureItemMap(session: Session, extensionId: string): Map<string, ChromeContextMenuProps> {
    let byExt = this.menusBySession.get(session)
    if (!byExt) {
      byExt = new Map()
      this.menusBySession.set(session, byExt)
    }
    let items = byExt.get(extensionId)
    if (!items) {
      items = new Map()
      byExt.set(extensionId, items)
    }
    return items
  }

  private syncPersistedForExtension(session: Session, extensionId: string): void {
    const items = this.menusBySession.get(session)?.get(extensionId)
    if (!items || items.size === 0) {
      delete this.persisted.menus[extensionId]
    } else {
      this.persisted.menus[extensionId] = [...items.values()].map((p) => ({ ...p }))
    }
    this.scheduleSave()
  }

  create(session: Session, extensionId: string, rawProps: Record<string, unknown>): void {
    const props = normalizeCreateProps(rawProps)
    if (!props) return
    const items = this.ensureItemMap(session, extensionId)
    items.set(props.id, props)
    this.syncPersistedForExtension(session, extensionId)
  }

  update(session: Session, extensionId: string, id: string | number, rawUpdate: Record<string, unknown>): void {
    const items = this.menusBySession.get(session)?.get(extensionId)
    const key = String(id)
    const existing = items?.get(key)
    if (!existing) return
    if (rawUpdate.type === 'normal' || rawUpdate.type === 'checkbox' || rawUpdate.type === 'radio' || rawUpdate.type === 'separator') {
      existing.type = rawUpdate.type
    }
    if (typeof rawUpdate.title === 'string') existing.title = rawUpdate.title
    if (typeof rawUpdate.checked === 'boolean') existing.checked = rawUpdate.checked
    if (typeof rawUpdate.visible === 'boolean') existing.visible = rawUpdate.visible
    if (typeof rawUpdate.enabled === 'boolean') existing.enabled = rawUpdate.enabled
    if (rawUpdate.parentId === null) {
      delete existing.parentId
    } else if (typeof rawUpdate.parentId === 'string' || typeof rawUpdate.parentId === 'number') {
      existing.parentId = String(rawUpdate.parentId)
    }
    if (Array.isArray(rawUpdate.contexts)) {
      const ctxs = rawUpdate.contexts.filter((c): c is ChromeContextType => typeof c === 'string')
      existing.contexts = ctxs.length ? ctxs : undefined
    }
    if (Array.isArray(rawUpdate.documentUrlPatterns)) {
      existing.documentUrlPatterns = rawUpdate.documentUrlPatterns.filter((p): p is string => typeof p === 'string')
    }
    if (Array.isArray(rawUpdate.targetUrlPatterns)) {
      existing.targetUrlPatterns = rawUpdate.targetUrlPatterns.filter((p): p is string => typeof p === 'string')
    }
    this.syncPersistedForExtension(session, extensionId)
  }

  remove(session: Session, extensionId: string, id: string | number): void {
    const items = this.menusBySession.get(session)?.get(extensionId)
    if (!items) return
    const toDelete = new Set<string>([String(id)])
    let expanded = true
    while (expanded) {
      expanded = false
      for (const [itemId, prop] of items) {
        if (prop.parentId && toDelete.has(prop.parentId) && !toDelete.has(itemId)) {
          toDelete.add(itemId)
          expanded = true
        }
      }
    }
    for (const itemId of toDelete) items.delete(itemId)
    if (items.size === 0) this.menusBySession.get(session)?.delete(extensionId)
    this.syncPersistedForExtension(session, extensionId)
  }

  removeAll(session: Session, extensionId: string): void {
    this.menusBySession.get(session)?.delete(extensionId)
    this.syncPersistedForExtension(session, extensionId)
  }

  private onCreate = (event: AnyIpcInvokeEvent, extensionId: string, props: Record<string, unknown>): void => {
    const session = getEventSession(event, extensionId)
    if (!session || typeof extensionId !== 'string' || !props || typeof props !== 'object') return
    this.create(session, extensionId, props)
  }

  private onUpdate = (
    event: AnyIpcInvokeEvent,
    extensionId: string,
    id: string | number,
    props: Record<string, unknown>
  ): void => {
    const session = getEventSession(event, extensionId)
    if (!session || typeof extensionId !== 'string' || !props || typeof props !== 'object') return
    this.update(session, extensionId, id, props)
  }

  private onRemove = (event: AnyIpcInvokeEvent, extensionId: string, id: string | number): void => {
    const session = getEventSession(event, extensionId)
    if (!session || typeof extensionId !== 'string') return
    this.remove(session, extensionId, id)
  }

  private onRemoveAll = (event: AnyIpcInvokeEvent, extensionId: string): void => {
    const session = getEventSession(event, extensionId)
    if (!session || typeof extensionId !== 'string') return
    this.removeAll(session, extensionId)
  }

  private onListen = (event: AnyIpcEvent, extensionId: string, eventName: LifecycleEventName): void => {
    const session = getEventSession(event, extensionId)
    if (!session || typeof extensionId !== 'string') return
    const anyEvt = event as unknown as { type?: string; sender?: WebContents }
    const target: EventTarget =
      anyEvt.type === 'service-worker'
        ? { type: 'service-worker', extensionId }
        : { type: 'frame', wc: anyEvt.sender! }

    let byEvent = this.listeners.get(session)
    if (!byEvent) {
      byEvent = new Map()
      this.listeners.set(session, byEvent)
    }
    let byExt = byEvent.get(eventName)
    if (!byExt) {
      byExt = new Map()
      byEvent.set(eventName, byExt)
    }
    let targets = byExt.get(extensionId)
    if (!targets) {
      targets = []
      byExt.set(extensionId, targets)
    }
    const already = targets.some((t) =>
      target.type === 'service-worker' ? t.type === 'service-worker' : t.type === 'frame' && t.wc === target.wc
    )
    if (!already) {
      targets.push(target)
      if (target.type === 'frame') {
        target.wc.once('destroyed', () => {
          const list = byExt?.get(extensionId)
          if (!list) return
          const next = list.filter((t) => t.type !== 'frame' || t.wc !== target.wc)
          if (next.length) byExt!.set(extensionId, next)
          else byExt!.delete(extensionId)
        })
      }
    }

    if (eventName === 'runtime.onInstalled' || eventName === 'runtime.onStartup') {
      this.flushPendingLifecycle(session, extensionId)
    }
  }

  private onUnlisten = (event: AnyIpcEvent, extensionId: string, eventName: LifecycleEventName): void => {
    const session = getEventSession(event, extensionId)
    if (!session || typeof extensionId !== 'string') return
    const anyEvt = event as unknown as { type?: string; sender?: WebContents }
    const byExt = this.listeners.get(session)?.get(eventName)
    const list = byExt?.get(extensionId)
    if (!list) return
    const next = list.filter((t) =>
      anyEvt.type === 'service-worker' ? t.type !== 'service-worker' : t.type !== 'frame' || t.wc !== anyEvt.sender
    )
    if (next.length) byExt!.set(extensionId, next)
    else byExt!.delete(extensionId)
  }

  private removeListenersForExtension(session: Session, extensionId: string): void {
    const byEvent = this.listeners.get(session)
    if (!byEvent) return
    for (const byExt of byEvent.values()) byExt.delete(extensionId)
  }

  private canDeliverToTargets(session: Session, extensionId: string, targets?: EventTarget[]): boolean {
    if (!targets?.length) return false
    return targets.some((t) =>
      t.type === 'frame' ? !t.wc.isDestroyed() : !!this.runningWorkers.get(session)?.has(extensionId)
    )
  }

  private flushPendingLifecycle(session: Session, extensionId: string): void {
    const pending = this.pendingLifecycle.get(session)?.get(extensionId)
    if (!pending) return
    if (pending.installed) {
      const targets = this.listeners.get(session)?.get('runtime.onInstalled')?.get(extensionId)
      if (this.canDeliverToTargets(session, extensionId, targets)) {
        const details = pending.installed
        delete pending.installed
        this.deliverEvent(session, extensionId, 'runtime.onInstalled', [details])
      }
    }
    if (pending.startup) {
      const targets = this.listeners.get(session)?.get('runtime.onStartup')?.get(extensionId)
      if (this.canDeliverToTargets(session, extensionId, targets)) {
        delete pending.startup
        this.deliverEvent(session, extensionId, 'runtime.onStartup', [])
      }
    }
    if (!pending.installed && !pending.startup) {
      this.pendingLifecycle.get(session)?.delete(extensionId)
    }
  }

  private deliverEvent(
    session: Session,
    extensionId: string,
    eventName: LifecycleEventName,
    args: unknown[]
  ): void {
    const channel = eventChannel(eventName)
    const targets = this.listeners.get(session)?.get(eventName)?.get(extensionId) ?? []
    let sentToWorker = false

    for (const target of targets) {
      if (target.type === 'service-worker') {
        sentToWorker = true
        this.sendToServiceWorker(session, extensionId, channel, args)
      } else if (!target.wc.isDestroyed()) {
        target.wc.send(channel, ...args)
      }
    }

    // For persisted MV3 context menu clicks after a restart or idle SW termination,
    // wake the extension's service worker even if it hasn't re-registered a live listener yet.
    if (!sentToWorker && eventName === 'contextMenus.onClicked') {
      const ext = session.extensions?.getExtension?.(extensionId)
      if (ext?.manifest?.manifest_version === 3 && ext.manifest?.background?.service_worker) {
        this.sendToServiceWorker(session, extensionId, channel, args)
      }
    }
  }

  private sendToServiceWorker(session: Session, extensionId: string, channel: string, args: unknown[]): void {
    const running = this.runningWorkers.get(session)?.get(extensionId)
    if (running) {
      try {
        running.send(channel, ...args)
        return
      } catch {
        this.runningWorkers.get(session)?.delete(extensionId)
      }
    }
    const scope = `chrome-extension://${extensionId}/`
    const start = session.serviceWorkers?.startWorkerForScope
    if (!start) return
    void start
      .call(session.serviceWorkers, scope)
      .then((sw) => {
        sw?.send?.(channel, ...args)
      })
      .catch((err) => {
        console.error(`[extensions] failed to deliver ${channel} to ${extensionId}`, err)
      })
  }

  private getIconDataUrl(extension: Electron.Extension): string | undefined {
    if (this.iconCache.has(extension.id)) return this.iconCache.get(extension.id)
    let dataUrl: string | undefined
    try {
      const iconPath = resolveExtensionIconPath(extension)
      if (iconPath) {
        const img = nativeImage.createFromPath(iconPath)
        if (!img.isEmpty()) {
          dataUrl = img.resize({ width: 32, height: 32 }).toDataURL()
        }
      }
    } catch {
      /* fall back to default puzzle glyph */
    }
    this.iconCache.set(extension.id, dataUrl)
    return dataUrl
  }

  /** Builds menu nodes for a webpage right-click. */
  buildForWebContents(wc: WebContents, params: ContextMenuParams): ExtensionMenuNode[] {
    const session = wc.session
    const byExt = this.menusBySession.get(session)
    if (!byExt || byExt.size === 0) return []
    const conditions = {
      contexts: getContextsFromParams(params),
      targetUrl: params.srcURL || params.linkURL || undefined,
      documentUrl: params.frameURL || params.pageURL || undefined
    }
    const result: ExtensionMenuNode[] = []
    for (const [extensionId, propMap] of byExt) {
      const extension = session.extensions?.getExtension?.(extensionId)
      if (!extension) continue
      const nodes = this.buildExtensionNodes(session, extension, propMap, conditions, wc, params)
      result.push(...nodes)
    }
    return result
  }

  /** Builds menu nodes for right-clicking an extension's toolbar button (`action`/`browser_action`/`page_action`). */
  buildForExtensionAction(session: Session, extensionId: string, activeWc?: WebContents): ExtensionMenuNode[] {
    const propMap = this.menusBySession.get(session)?.get(extensionId)
    if (!propMap || propMap.size === 0) return []
    const extension = session.extensions?.getExtension?.(extensionId)
    if (!extension) return []
    const contexts = new Set<ChromeContextType>(['action', 'browser_action', 'page_action'])
    return this.buildExtensionNodes(
      session,
      extension,
      propMap,
      { contexts, documentUrl: activeWc?.isDestroyed() ? undefined : activeWc?.getURL() },
      activeWc,
      undefined,
      false
    )
  }

  private buildExtensionNodes(
    session: Session,
    extension: Electron.Extension,
    propMap: Map<string, ChromeContextMenuProps>,
    conditions: { contexts: Set<ChromeContextType>; targetUrl?: string; documentUrl?: string },
    wc?: WebContents,
    params?: ContextMenuParams,
    wrapMultiple = true
  ): ExtensionMenuNode[] {
    const matched = new Map<string, ChromeContextMenuProps>()
    for (const [id, props] of propMap) {
      if (matchesContextConditions(props, conditions)) matched.set(id, props)
    }
    if (matched.size === 0) return []

    const childrenByParent = new Map<string, ChromeContextMenuProps[]>()
    const roots: ChromeContextMenuProps[] = []

    for (const props of matched.values()) {
      if (props.parentId) {
        if (!matched.has(props.parentId)) continue
        let list = childrenByParent.get(props.parentId)
        if (!list) {
          list = []
          childrenByParent.set(props.parentId, list)
        }
        list.push(props)
      } else {
        roots.push(props)
      }
    }

    const iconDataUrl = this.getIconDataUrl(extension)

    const toNode = (props: ChromeContextMenuProps, includeIcon: boolean): ExtensionMenuNode | null => {
      if (props.type === 'separator') {
        return { id: props.id, extensionId: extension.id, type: 'separator', label: '', enabled: true }
      }
      const rawChildren = childrenByParent.get(props.id)
      const label = formatContextMenuTitle(props.title ?? '', params?.selectionText)
      const enabled = props.enabled !== false

      if (rawChildren?.length) {
        const submenu = collapseSeparators(
          rawChildren.map((c) => toNode(c, false)).filter((n): n is ExtensionMenuNode => n !== null)
        )
        if (submenu.length === 0) return null
        return {
          id: props.id,
          extensionId: extension.id,
          type: 'item',
          label,
          enabled,
          iconDataUrl: includeIcon ? iconDataUrl : undefined,
          submenu
        }
      }

      const type = props.type === 'checkbox' || props.type === 'radio' ? props.type : 'item'
      return {
        id: props.id,
        extensionId: extension.id,
        type,
        label,
        enabled,
        checked: type === 'checkbox' || type === 'radio' ? !!props.checked : undefined,
        iconDataUrl: includeIcon ? iconDataUrl : undefined,
        click: () => this.invokeClick(session, extension.id, props.id, wc, params)
      }
    }

    const builtRoots = collapseSeparators(
      roots.map((r) => toNode(r, !wrapMultiple)).filter((n): n is ExtensionMenuNode => n !== null)
    )
    if (builtRoots.length === 0) return []

    if (wrapMultiple && builtRoots.length > 1) {
      return [
        {
          id: `__group:${extension.id}`,
          extensionId: extension.id,
          type: 'item',
          label: extension.name,
          enabled: true,
          iconDataUrl,
          submenu: builtRoots
        }
      ]
    }

    if (builtRoots.length === 1 && builtRoots[0].type !== 'separator') {
      builtRoots[0].iconDataUrl = iconDataUrl
    }
    return builtRoots
  }

  private invokeClick(
    session: Session,
    extensionId: string,
    menuItemId: string,
    wc?: WebContents,
    params?: ContextMenuParams
  ): void {
    const propMap = this.menusBySession.get(session)?.get(extensionId)
    const props = propMap?.get(menuItemId)
    let wasChecked: boolean | undefined
    let checked: boolean | undefined

    if (props?.type === 'checkbox') {
      wasChecked = !!props.checked
      checked = !wasChecked
      props.checked = checked
      this.syncPersistedForExtension(session, extensionId)
    } else if (props?.type === 'radio' && propMap) {
      wasChecked = !!props.checked
      checked = true
      // Uncheck sibling radio items sharing the same parent within the same separator-bounded group.
      const siblings = [...propMap.values()].filter((p) => (p.parentId ?? '') === (props.parentId ?? ''))
      const idx = siblings.findIndex((p) => p.id === props.id)
      for (let i = idx - 1; i >= 0 && siblings[i].type === 'radio'; i--) siblings[i].checked = false
      for (let i = idx + 1; i < siblings.length && siblings[i].type === 'radio'; i++) siblings[i].checked = false
      props.checked = true
      this.syncPersistedForExtension(session, extensionId)
    }

    const info: Record<string, unknown> = {
      menuItemId,
      editable: !!params?.isEditable
    }
    if (props?.parentId !== undefined) info.parentMenuItemId = props.parentId
    if (params?.mediaType && VALID_MEDIA_TYPES.has(params.mediaType)) info.mediaType = params.mediaType
    if (params?.linkURL) info.linkUrl = params.linkURL
    if (params?.srcURL) info.srcUrl = params.srcURL
    if (params?.pageURL) info.pageUrl = params.pageURL
    if (params?.frameURL) info.frameUrl = params.frameURL
    if (params?.frame) info.frameId = params.frame.routingId
    if (params?.selectionText) info.selectionText = params.selectionText
    if (checked !== undefined) {
      info.checked = checked
      info.wasChecked = wasChecked
    }

    let tab: Record<string, unknown> | undefined
    if (wc && !wc.isDestroyed()) {
      this.onUse?.(session, extensionId, wc)
      const t = this.getTabInfo?.(wc)
      tab = {
        id: t?.id ?? wc.id,
        index: 0,
        windowId: t?.windowId ?? 1,
        active: t?.active ?? true,
        highlighted: t?.active ?? true,
        selected: t?.active ?? true,
        pinned: t?.pinned ?? false,
        incognito: false,
        discarded: false,
        autoDiscardable: true,
        url: t?.url ?? wc.getURL(),
        title: t?.title ?? wc.getTitle(),
        status: (t?.loading ?? wc.isLoading()) ? 'loading' : 'complete',
        audible: t?.audible ?? wc.isCurrentlyAudible(),
        mutedInfo: { muted: t?.muted ?? wc.isAudioMuted() }
      }
    }

    this.deliverEvent(session, extensionId, 'contextMenus.onClicked', tab ? [info, tab] : [info])
  }
}

function collapseSeparators(nodes: ExtensionMenuNode[]): ExtensionMenuNode[] {
  const out: ExtensionMenuNode[] = []
  for (const node of nodes) {
    if (node.type === 'separator') {
      if (out.length === 0 || out.at(-1)?.type === 'separator') continue
    }
    out.push(node)
  }
  while (out.at(-1)?.type === 'separator') out.pop()
  return out
}
