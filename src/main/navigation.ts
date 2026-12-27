import { linkHost, type Settings } from '../shared/settings'
import type { PathNode } from '../shared/types'
import { decideNavigation, isAuthUrl, siteOf } from './detour'
import type { PathEngine } from './paths'

type Preferences = Pick<Settings, 'sameSiteLinks' | 'linkExceptions' | 'signInHosts'>
export function linkMode(from: string, settings: Preferences) {
  return settings.linkExceptions[linkHost(from)] ?? settings.sameSiteLinks
}

function videoId(url: URL): string | null {
  if (url.pathname === '/watch') return url.searchParams.get('v')
  return /^\/(?:shorts|video|videos|watch|live)\/([^/]+)\/?$/.exec(url.pathname)?.[1] ?? null
}

function search(url: URL): boolean {
  return ['q', 'query', 'search_query', 'search', 'keywords'].some(k => url.searchParams.has(k)) ||
    /^\/(?:search|results)(?:\/|$)/.test(url.pathname)
}

export function destinationKey(raw: string): string {
  if (!URL.canParse(raw)) return raw
  const u = new URL(raw)
  u.hash = ''
  for (const key of [...u.searchParams.keys()]) {
    if (/^(utm_.*|gclid|fbclid)$/i.test(key) || (videoId(u) && /^(t|start|time_continue|si|feature)$/i.test(key))) {
      u.searchParams.delete(key)
    }
  }
  u.searchParams.sort()
  return u.href
}

export function relatedPage(engine: PathEngine, source: PathNode, url: string): PathNode | undefined {
  const key = destinationKey(url)
  for (let parent = source.parentId; parent;) {
    const ancestor = engine.node(parent)
    if (!ancestor) break
    if (destinationKey(ancestor.url) === key) return ancestor
    parent = ancestor.parentId
  }
  return engine.children(source.id, source.pathId).find(n => destinationKey(n.url) === key)
}

// Only intercept navigations we can reproduce as an ordinary top-level GET.
export function branchLink(from: string, to: string, prefs: Preferences): boolean {
  if (!URL.canParse(from) || !URL.canParse(to)) return false
  const a = new URL(from)
  const b = new URL(to)
  if (!/^https?:$/.test(a.protocol) || !/^https?:$/.test(b.protocol) || b.username || b.password) return false
  if (isAuthUrl(to, prefs.signInHosts) || isAuthUrl(from, prefs.signInHosts)) return false
  if (['action', 'token', 'confirm', 'delete', 'logout'].some(key => b.searchParams.has(key))) return false
  if (/(^|\/)(?:checkout|payment|logout|sign-out|signout|unsubscribe|delete|download|verify|reset-password)(?:\/|$)/i.test(b.pathname)) return false
  if (decideNavigation({ fromUrl: from, toUrl: to, userGesture: true, replaced: false, inDetour: false,
    sameSiteLinks: linkMode(from, prefs), extraAuthHosts: prefs.signInHosts }) !== 'branch') return false
  if (a.origin !== b.origin) return true
  if (search(a) && search(b) && (a.pathname === b.pathname || /^\/(search|results)\b/.test(b.pathname))) return false
  if (a.pathname !== b.pathname) return true
  if (destinationKey(from) === destinationKey(to)) return false
  if (search(b) && !search(a)) return true
  // Same path, different query. Treat filters, sorts, variants and timestamps as adjustments.
  return ['v', 'id', 'video_id', 'item', 'product', 'post', 'article', 'doc'].some(
    k => b.searchParams.has(k) && a.searchParams.get(k) !== b.searchParams.get(k)
  )
}

/** ⌘-click does the opposite of a click: where a click would open a new page, it stays on this one. */
export function modClickStays(from: string, to: string, prefs: Preferences): boolean {
  return linkMode(from, prefs) === 'branch' && branchLink(from, to, prefs)
}

export function videoTransition(from: string, to: string): boolean {
  if (!URL.canParse(from) || !URL.canParse(to) || siteOf(from) !== siteOf(to)) return false
  const a = videoId(new URL(from))
  const b = videoId(new URL(to))
  return !!a && !!b && a !== b
}

// Keep URL-only navigation stacks in memory. Chromium pageState can contain typed form values.
export function safeHistory(
  entries: Electron.NavigationEntry[], index: number, signInHosts: string[], submitted?: Set<string>
) {
  const safe = (entry: Electron.NavigationEntry) => /^https?:\/\//i.test(entry.url) &&
    !submitted?.has(entry.url) && !isAuthUrl(entry.url, signInHosts) && !/\/(checkout|payment)(\/|[?#]|$)|[?#&](access_token|id_token|token|code)=/i.test(entry.url)
  if (!entries[index] || !safe(entries[index])) return undefined
  const clean = entries.filter(safe).map(({ url, title }) => ({ url, title }))
  return clean.length > 1 ? { entries: clean, index: entries.slice(0, index).filter(safe).length } : undefined
}
