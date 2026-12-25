import type { Session, WebContents } from 'electron'
import type { ElectronChromeExtensions } from 'electron-chrome-extensions'

/**
 * electron-chrome-extensions 4.10 answers any extension that asks: it trusts the extension ID
 * in the message, and only native messaging checks a permission. So any extension could read
 * every cookie and tab, or act as another extension. These are Chrome's checks, put in front of it.
 */

interface Caller {
  type?: string
  sender?: WebContents
  senderFrame?: { origin?: string } | null
  serviceWorker?: { scope?: string }
}
interface Listener { type: string; extensionId: string; host?: WebContents }
interface Tab { id?: number; url?: string; tabs?: unknown }
interface Cookie { domain: string; path: string; secure: boolean }
interface Router {
  listeners: Map<string, Listener[]>
  onExtensionMessage(event: Caller, extensionId: string | undefined, name: string, ...args: unknown[]): Promise<unknown>
  addListener(listener: Listener, extensionId: string, eventName: string): void
  sendEvent(target: string | undefined, eventName: string, ...args: unknown[]): void
}
interface Context {
  router?: Router
  session: Session
  store: { getTabById(id: number): WebContents | undefined; getActiveTabOfCurrentWindow(): WebContents | undefined }
}
interface Granted { permissions: string[]; origins: string[] }

export interface ExtensionGuard {
  /** Lets an extension with "activeTab" see a tab the person just used it on. */
  useOnTab(extensionId: string, wc: WebContents): void
}

const TAB_SECRETS = ['url', 'pendingUrl', 'title', 'favIconUrl']
// Chrome's rule for a native app's name. Anything else could be a path.
const NATIVE_HOST = /^[a-z0-9_]+(\.[a-z0-9_]+)*$/
// Only Cooper's own toolbar may press an extension's button.
const TOOLBAR_CALLS = /^browserAction\.(activate|getState|addObserver|removeObserver)$/

function extensionOf(url: string | undefined): string | undefined {
  return /^chrome-extension:\/\/([a-p]{32})(?:\/|$)/.exec(url ?? '')?.[1]
}

/** The extension a message really comes from, whatever ID it carries. */
export function callingExtension(event: unknown): string | undefined {
  const { type, senderFrame, serviceWorker } = event as Caller
  return extensionOf(type === 'service-worker' ? serviceWorker?.scope : senderFrame?.origin)
}

/** Whether an extension's host permissions cover a web address. Paths don't count, as in Chrome. */
export function coversUrl(patterns: readonly string[], raw: string | undefined): boolean {
  // Anything but a string could mean one address here and another to the library.
  const url = typeof raw === 'string' ? URL.parse(raw) : null
  if (!url || !/^https?:$/.test(url.protocol)) return false
  return patterns.some(pattern => {
    if (pattern === '<all_urls>') return true
    const match = /^(\*|https?):\/\/(\*|(?:\*\.)?[^/*:]+)(?::(\*|\d+))?\//i.exec(pattern)
    if (!match) return false
    const [, scheme, rawHost, port] = match
    const host = rawHost.toLowerCase()
    if (scheme !== '*' && scheme.toLowerCase() + ':' !== url.protocol) return false
    if (port && port !== '*' && port !== (url.port || (url.protocol === 'https:' ? '443' : '80'))) return false
    if (host === '*' || host === url.hostname) return true
    return host.startsWith('*.') && (url.hostname === host.slice(2) || url.hostname.endsWith(host.slice(1)))
  })
}

function coversCookie(patterns: readonly string[], cookie: Cookie): boolean {
  const address = '://' + cookie.domain.replace(/^\./, '') + (cookie.path || '/')
  return coversUrl(patterns, 'https' + address) || (!cookie.secure && coversUrl(patterns, 'http' + address))
}

export interface ExtensionGuardOptions {
  /** Returns true only for Cooper's trusted sidebar toolbar WebContents. */
  isToolbarSender?: (wc: WebContents) => boolean
}

function isLocalUrl(raw: unknown): boolean {
  return /^(?:(?:view-source|blob):)*file:/i.test(String(raw ?? '').trim())
}

function hasScheme(raw: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(raw)
}

/**
 * Strict allowlist for URLs passed by an extension to `tabs.create/update`,
 * `windows.create/update`, and `browserAction.setPopup`.
 */
export function isAllowedExtensionTargetUrl(
  callerId: string,
  raw: unknown,
  opts: {
    allowEmpty?: boolean
    allowWebUrl: boolean
    canOpenExtensionPage?: (targetId: string, href: string) => boolean
  }
): boolean {
  if (typeof raw !== 'string') return false
  const trimmed = raw.trim()
  if (!trimmed) return Boolean(opts.allowEmpty)
  if (/[\x00-\x1f\x7f]/.test(trimmed)) return false
  if (trimmed.startsWith('//')) return false

  // Relative extension path (e.g. "options.html", "/popup.html")
  if (!hasScheme(trimmed)) {
    const resolved = URL.parse(trimmed, `chrome-extension://${callerId}/`)
    return !!resolved && resolved.protocol === 'chrome-extension:' && extensionOf(resolved.href) === callerId
  }

  const parsed = URL.parse(trimmed)
  if (!parsed) return false

  if (parsed.protocol === 'chrome-extension:') {
    const targetId = extensionOf(parsed.href)
    if (!targetId) return false
    if (targetId === callerId) return true
    return Boolean(opts.allowWebUrl && opts.canOpenExtensionPage?.(targetId, parsed.href))
  }

  if (!opts.allowWebUrl) return false
  if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return true
  if (parsed.href === 'about:blank') return true
  return false
}

/** Whether a page may open another extension's page: only one that extension offers to that site, as in Chrome. */
export function mayOpenExtensionPage(manifest: unknown, id: string, from: string, target: string): boolean {
  if (extensionOf(from) === id) return true
  const path = URL.parse(target)?.pathname
  const listed = (manifest as { web_accessible_resources?: unknown } | undefined)?.web_accessible_resources
  if (!path || !Array.isArray(listed)) return false
  const covers = (resources: unknown) => Array.isArray(resources) && resources.some(resource => {
    if (typeof resource !== 'string') return false
    const pattern = resource.replace(/^\/*/, '/').split('*').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')
    return new RegExp(`^${pattern}$`).test(path)
  })
  return listed.some(entry => {
    // Manifest V2 lists files that every site may open.
    if (typeof entry === 'string') return covers([entry])
    const { resources, matches, extension_ids: ids } = (entry ?? {}) as Record<string, unknown>
    const caller = extensionOf(from)
    const allowed = caller ? Array.isArray(ids) && (ids.includes('*') || ids.includes(caller)) : Array.isArray(matches) && coversUrl(matches, from)
    return allowed && covers(resources)
  })
}

const SITE_PATTERN = /^(<all_urls>$|(\*|https?|wss?|file):\/\/)/i

/** What an extension asks for at install, in words, with website access first. */
export function describeAccess(manifest: { permissions?: unknown; host_permissions?: unknown; content_scripts?: unknown }): string | undefined {
  const strings = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  const scripts = Array.isArray(manifest.content_scripts) ? manifest.content_scripts as { matches?: unknown }[] : []
  const named = strings(manifest.permissions)
  const patterns = [...strings(manifest.host_permissions), ...named, ...scripts.flatMap(script => strings(script?.matches))]
    .filter(pattern => SITE_PATTERN.test(pattern))
  const lines: string[] = []
  const hosts = [...new Set(patterns.map(pattern => /^[^:]+:\/\/([^/]*)/.exec(pattern)?.[1].replace(/^\*\./, '') || '*'))]
  if (hosts.includes('*')) lines.push('It can read and change everything on every website you visit.')
  else if (hosts.length) {
    const shown = hosts.slice(0, 5).join(', ')
    lines.push(`It can read and change your data on ${shown}${hosts.length > 5 ? ` and ${hosts.length - 5} more` : ''}.`)
  }
  const other = named.filter(permission => !SITE_PATTERN.test(permission))
  if (other.length) lines.push(`It can use: ${other.join(', ')}`)
  return lines.join('\n\n') || undefined
}

export function guardExtensionApis(
  ext: ElectronChromeExtensions,
  opts: ExtensionGuardOptions = {}
): ExtensionGuard {
  const { ctx, api } = ext as unknown as {
    ctx: Context
    api: { permissions: { permissionMap: Map<string, Granted> } }
  }
  const router = ctx.router
  // Without these checks extensions can read everything, so never run without them.
  if (!router?.onExtensionMessage || !router.addListener || !router.sendEvent || !router.listeners || !api.permissions.permissionMap) {
    throw new Error('electron-chrome-extensions changed; update extension-guard.ts')
  }
  const isToolbarSender = opts.isToolbarSender ?? (() => false)
  const used = new Map<string, Map<number, string>>()

  const granted = (id: string): Granted => api.permissions.permissionMap.get(id) ?? { permissions: [], origins: [] }
  const has = (id: string, permission: string) => granted(id).permissions.includes(permission)
  // Manifest V2 lists sites among its permissions.
  const hosts = (id: string) => [...granted(id).origins, ...granted(id).permissions]
  const seesTab = (id: string, tabId: number | undefined, url: string | undefined) =>
    extensionOf(url) === id || coversUrl(hosts(id), url) ||
    (tabId !== undefined && !!url && used.get(id)?.get(tabId) === URL.parse(url)?.origin)

  const useOnTab = (id: string, wc: WebContents) => {
    const origin = URL.parse(wc.getURL())?.origin
    if (!has(id, 'activeTab') || !origin || origin === 'null') return
    if (!used.has(id)) used.set(id, new Map())
    used.get(id)!.set(wc.id, origin)
  }

  /** A copy of a tab, window or list of them without the addresses this extension may not see. */
  const scrub = (id: string, value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(item => scrub(id, item))
    if (!value || typeof value !== 'object') return value
    const tab = { ...value } as Tab & Record<string, unknown>
    if (Array.isArray(tab.tabs)) tab.tabs = scrub(id, tab.tabs)
    if ('url' in tab && !has(id, 'tabs') && !seesTab(id, tab.id, tab.url)) for (const key of TAB_SECRETS) delete tab[key]
    return tab
  }

  const need = (id: string, permission: string, name: string) => {
    if (!has(id, permission)) throw new Error(`${name} requires the "${permission}" permission`)
  }

  const canOpenExtensionPage = (callerId: string, targetId: string, href: string): boolean => {
    const target = ctx.session.extensions?.getExtension?.(targetId)
    return !!target && mayOpenExtensionPage(target.manifest, targetId, `chrome-extension://${callerId}/`, href)
  }

  const checkCall = (id: string, name: string, args: unknown[]): void => {
    const details = (args.find(arg => arg && typeof arg === 'object') ?? {}) as Record<string, unknown>
    if (name.startsWith('cookies.')) {
      need(id, 'cookies', name)
      const { url } = (args[0] ?? {}) as { url?: string }
      if (/^cookies\.(get|set|remove)$/.test(name) && !coversUrl(hosts(id), url)) {
        throw new Error(`${name} has no access to this site`)
      }
    } else if (name.startsWith('webNavigation.')) {
      need(id, 'webNavigation', name)
    } else if (name === 'tabs.insertCSS') {
      const tab = ctx.store.getTabById(Number(args[0]))
      if (!tab || !seesTab(id, tab.id, tab.getURL())) throw new Error(`${name} has no access to this tab`)
    } else if (/^(tabs|windows)\.(create|update)$/.test(name)) {
      if (details.url !== undefined) {
        const urls = name === 'windows.create' && Array.isArray(details.url) ? details.url : [details.url]
        for (const candidate of urls) {
          if (isLocalUrl(candidate)) throw new Error(`${name} can't open local files`)
          if (
            !isAllowedExtensionTargetUrl(id, candidate, {
              allowWebUrl: true,
              canOpenExtensionPage: (targetId, href) => canOpenExtensionPage(id, targetId, href)
            })
          ) {
            throw new Error(`${name} can't open this URL`)
          }
        }
      }
    } else if (name === 'browserAction.setPopup') {
      if (details.popup !== undefined) {
        if (isLocalUrl(details.popup)) throw new Error(`${name} can't open local files`)
        if (!isAllowedExtensionTargetUrl(id, details.popup, { allowEmpty: true, allowWebUrl: false })) {
          throw new Error(`${name} can't open this URL`)
        }
      }
    } else if (name === 'runtime.connectNative' || name === 'runtime.sendNativeMessage') {
      const app = args[name === 'runtime.connectNative' ? 1 : 0]
      if (typeof app !== 'string' || !NATIVE_HOST.test(app)) throw new Error(`${name} got an invalid app name`)
    }
  }

  const filterResult = (id: string, name: string, args: unknown[], result: unknown): unknown => {
    if (name === 'cookies.getAll') {
      // Asking for one allowed page returns every cookie that page receives.
      if (coversUrl(hosts(id), (args[0] as { url?: string } | undefined)?.url)) return result
      return (result as Cookie[]).filter(cookie => coversCookie(hosts(id), cookie))
    }
    if (!/^(tabs|windows)\./.test(name)) return result
    const query = args[0] as { url?: unknown; title?: unknown } | undefined
    if (name === 'tabs.query' && (query?.url !== undefined || query?.title !== undefined) && !has(id, 'tabs')) {
      // A match alone would reveal what's open.
      result = (result as Tab[]).filter(tab => seesTab(id, tab.id, tab.url))
    }
    return scrub(id, result)
  }

  /** What an extension may hear about an event, or null for nothing. */
  const filterEvent = (id: string, name: string, args: unknown[]): unknown[] | null => {
    if (name === 'cookies.onChanged') {
      return has(id, 'cookies') && coversCookie(hosts(id), (args[0] as { cookie: Cookie }).cookie) ? args : null
    }
    if (name.startsWith('webNavigation.')) return has(id, 'webNavigation') ? args : null
    if (name === 'tabs.onUpdated') {
      const [tabId, change, tab] = args as [number, Record<string, unknown>, Tab]
      if (has(id, 'tabs') || seesTab(id, tabId, tab.url)) return args
      const visible = Object.fromEntries(Object.entries(change).filter(([key]) => !TAB_SECRETS.includes(key)))
      return Object.keys(visible).length ? [tabId, visible, scrub(id, tab)] : null
    }
    return /^(tabs|windows|browserAction|contextMenus)\./.test(name) ? args.map(arg => scrub(id, arg)) : args
  }

  // Events go to a view's main frame, so only an extension's own page may listen as that extension.
  const genuine = ({ type, extensionId, host }: Listener) =>
    type !== 'frame' || (!!host && !host.isDestroyed() && extensionOf(host.mainFrame.origin) === extensionId)

  const isToolbarCaller = (event: Caller): boolean => {
    if (event.type === 'service-worker') return false
    const sender = event.sender
    if (!sender || !isToolbarSender(sender)) return false
    return !!event.senderFrame && event.senderFrame === sender.mainFrame
  }

  const dispatch = router.onExtensionMessage.bind(router)
  router.onExtensionMessage = async (event, extensionId, name, ...args) => {
    const caller = callingExtension(event)
    if (caller !== extensionId || (caller && TOOLBAR_CALLS.test(name))) {
      throw new Error(`${name} was sent from the wrong extension context`)
    }
    if (!caller) {
      if (!TOOLBAR_CALLS.test(name) || !isToolbarCaller(event)) {
        throw new Error(`${name} was sent from the wrong extension context`)
      }
      const { eventType, extensionId: id, tabId = -1 } = (args[0] ?? {}) as { eventType?: string; extensionId?: string; tabId?: number }
      if (name === 'browserAction.activate' && eventType === 'click' && id) {
        const tab = tabId >= 0 ? ctx.store.getTabById(tabId) : ctx.store.getActiveTabOfCurrentWindow()
        if (tab) useOnTab(id, tab)
      }
      return dispatch(event, extensionId, name, ...args)
    }
    checkCall(caller, name, args)
    return filterResult(caller, name, args, await dispatch(event, extensionId, name, ...args))
  }

  const listen = router.addListener.bind(router)
  router.addListener = (listener, extensionId, eventName) => {
    if (genuine(listener)) listen(listener, extensionId, eventName)
  }

  const send = router.sendEvent.bind(router)
  router.sendEvent = (target, eventName, ...args) => {
    const listeners = (router.listeners.get(eventName) ?? []).filter(genuine)
    if (!listeners.length) { router.listeners.delete(eventName); return }
    router.listeners.set(eventName, listeners)
    for (const id of new Set(listeners.map(listener => listener.extensionId))) {
      if (target && target !== id) continue
      const visible = filterEvent(id, eventName, args)
      if (visible) send(id, eventName, ...visible)
    }
  }

  ctx.session.extensions.on('extension-unloaded', (_event, { id }) => { used.delete(id) })
  return { useOnTab }
}
