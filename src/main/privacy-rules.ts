import type { ProxySettings } from '../shared/settings'
import type { Space, Trail, TrailNode } from '../shared/types'

/** Known click-tracker and ad-campaign query parameters stripped when enabled. */
const TRACKING_PARAMS = new Set([
  // Google / DoubleClick / YouTube
  'gclid',
  'gclsrc',
  'gbraid',
  'wbraid',
  'dclid',
  'srsltid',
  // Meta / Facebook / Instagram
  'fbclid',
  'fb_action_ids',
  'fb_action_types',
  'fb_source',
  'fb_ref',
  'igshid',
  'igsh',
  // Microsoft / Bing
  'msclkid',
  // Mailchimp / HubSpot / Marketo / Klaviyo / Vero
  'mc_cid',
  'mc_eid',
  '_hsenc',
  '_hsmi',
  'hsctatracking',
  'hsa_acc',
  'hsa_cam',
  'hsa_grp',
  'hsa_ad',
  'hsa_src',
  'hsa_tgt',
  'hsa_kw',
  'hsa_mt',
  'hsa_net',
  'hsa_ver',
  'mkt_tok',
  '_ke',
  'vero_id',
  'vero_conv',
  // Social & ad networks
  'twclid',
  'ttclid',
  'li_fat_id',
  'yclid',
  'ymclid',
  'rb_clickid',
  's_cid',
  'scid',
  'wickedid',
  'epik',
  'pp',
  'si',
  'oly_anon_id',
  'oly_enc_id',
  'oft_id',
  'oft_k',
  'oft_lk',
  'oft_d',
  'oft_c',
  'oft_ck',
  'oft_ids',
  'oft_sk',
  '_openstat',
  'spm',
  'ref_src',
  'ref_url',
  'ncid',
  'cmpid',
  'icid'
])

/** Prefix-matched tracking params (e.g. utm_source, utm_medium, mtm_campaign). */
const TRACKING_PREFIXES = ['utm_', 'mtm_', 'pk_', 'matomo_', 'hsa_']

/** Common multi-label public suffixes for accurate first-party vs third-party matching. */
const MULTI_LABEL_SUFFIXES = new Set([
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'me.uk',
  'net.uk',
  'com.au',
  'net.au',
  'org.au',
  'edu.au',
  'gov.au',
  'co.nz',
  'org.nz',
  'net.nz',
  'co.jp',
  'ne.jp',
  'or.jp',
  'ac.jp',
  'go.jp',
  'com.br',
  'org.br',
  'net.br',
  'gov.br',
  'co.za',
  'org.za',
  'co.in',
  'org.in',
  'net.in',
  'com.cn',
  'org.cn',
  'net.cn',
  'com.tw',
  'com.hk',
  'com.sg',
  'com.my',
  'com.mx',
  'com.ar',
  'com.tr',
  'com.ua',
  'com.pl',
  'co.kr',
  'co.id',
  'co.il',
  'co.th'
])

/** Normalizes a user-typed domain or URL into a clean lowercase hostname ("https://www.Example.com/a" → "example.com"). */
export function normalizeDomainInput(raw: string): string {
  const trimmed = raw.trim().toLowerCase()
  if (!trimmed) return ''
  let host = trimmed
  try {
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    host = new URL(withScheme).hostname.toLowerCase()
  } catch {
    host = trimmed.replace(/^https?:\/\//, '').split(/[/?#:]/)[0] ?? ''
  }
  host = host.replace(/^www\./, '').replace(/^\.+|\.+$/g, '')
  if (!host || /\s/.test(host) || (!host.includes('.') && host !== 'localhost')) return ''
  return host
}

/** True when `host` equals an allowlisted domain or is a subdomain of it. */
export function hostMatchesAllowlist(host: string, allowlist: readonly string[]): boolean {
  const clean = host.trim().toLowerCase().replace(/^\.+|\.+$/g, '')
  if (!clean || allowlist.length === 0) return false
  for (const raw of allowlist) {
    const rule = raw.trim().toLowerCase().replace(/^\.+|\.+$/g, '')
    if (!rule) continue
    if (clean === rule || clean.endsWith(`.${rule}`)) return true
  }
  return false
}

const REG_DOMAIN_CACHE_MAX = 512
const regDomainCache = new Map<string, string>()

function fastHttpHost(rawUrl: string): string | null {
  let start = 0
  if (rawUrl.startsWith('https://')) start = 8
  else if (rawUrl.startsWith('http://')) start = 7
  else return null
  let end = rawUrl.length
  for (let i = start; i < rawUrl.length; i++) {
    const c = rawUrl.charCodeAt(i)
    if (c === 47 || c === 63 || c === 35) {
      end = i
      break
    }
    // Credentials, IPv6, or non-ASCII: defer to URL parser.
    if (c === 64 || c === 91 || c > 126) return null
  }
  const auth = rawUrl.slice(start, end)
  const colon = auth.indexOf(':')
  return (colon >= 0 ? auth.slice(0, colon) : auth).toLowerCase()
}

/** Extracts the registrable domain (eTLD+1) from a hostname, or returns the hostname for IPs/localhost. */
export function registrableDomain(hostname: string): string {
  const cached = regDomainCache.get(hostname)
  if (cached !== undefined) return cached
  const host = hostname.trim().toLowerCase().replace(/\.$/, '')
  let result = ''
  if (host) {
    if (host === 'localhost' || /^[\d.]+$/.test(host) || host.includes(':')) {
      result = host
    } else {
      const parts = host.split('.').filter(Boolean)
      if (parts.length <= 2) {
        result = parts.join('.')
      } else {
        const lastTwo = parts.slice(-2).join('.')
        result = MULTI_LABEL_SUFFIXES.has(lastTwo) && parts.length >= 3 ? parts.slice(-3).join('.') : lastTwo
      }
    }
  }
  if (regDomainCache.size >= REG_DOMAIN_CACHE_MAX) regDomainCache.clear()
  regDomainCache.set(hostname, result)
  return result
}

/** True when `requestUrl` belongs to a different registrable domain than `pageUrl`. */
export function isThirdPartyRequest(requestUrl: string, pageUrl: string): boolean {
  if (!requestUrl || !pageUrl) return false
  const reqHost = fastHttpHost(requestUrl)
  const pageHost = fastHttpHost(pageUrl)
  if (reqHost !== null && pageHost !== null) {
    if (reqHost === pageHost) return false
    return registrableDomain(reqHost) !== registrableDomain(pageHost)
  }
  try {
    const req = new URL(requestUrl)
    const page = new URL(pageUrl)
    if ((req.protocol !== 'http:' && req.protocol !== 'https:') || (page.protocol !== 'http:' && page.protocol !== 'https:')) {
      return false
    }
    return registrableDomain(req.hostname) !== registrableDomain(page.hostname)
  } catch {
    return false
  }
}

/** Strips known click-tracking query parameters from an HTTP(S) URL. */
export function stripTrackingParameters(rawUrl: string): { url: string; removed: number } {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return { url: rawUrl, removed: 0 }
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { url: rawUrl, removed: 0 }
  }
  if (!parsed.search) return { url: rawUrl, removed: 0 }

  // Don't strip `si` on Google/OAuth/search endpoints where it can be a session/state param;
  // it's primarily a share-tracking param on YouTube/Spotify/social sites.
  const host = parsed.hostname.toLowerCase()
  const stripSi =
    host === 'youtu.be' ||
    host.endsWith('.youtube.com') ||
    host === 'youtube.com' ||
    host.endsWith('.spotify.com') ||
    host === 'spotify.com'

  let removed = 0
  const keep: [string, string][] = []
  for (const [k, v] of parsed.searchParams.entries()) {
    const lower = k.toLowerCase()
    const isTracker =
      (lower === 'si' ? stripSi : TRACKING_PARAMS.has(lower)) ||
      TRACKING_PREFIXES.some((p) => lower.startsWith(p))
    if (isTracker) removed++
    else keep.push([k, v])
  }
  if (removed === 0) return { url: rawUrl, removed: 0 }

  const next = new URLSearchParams()
  for (const [k, v] of keep) next.append(k, v)
  const qs = next.toString()
  parsed.search = qs ? `?${qs}` : ''
  return { url: parsed.toString(), removed }
}

/** True when `hostname` is local/private and should not be force-upgraded to HTTPS. */
export function isLocalOrPrivateHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '')
  if (!h) return true
  if (h === 'localhost' || h === '::1' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.lan') || h.endsWith('.internal')) {
    return true
  }
  // IPv4 private / loopback / link-local ranges
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h)
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])]
    if (a === 127 || a === 10 || a === 0) return true
    if (a === 192 && b === 168) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
  }
  // Bare single-label intranet hostnames (no dot)
  if (!h.includes('.') && !h.includes(':')) return true
  return false
}

/** Returns an https:// upgrade URL for an http:// request, or null if it should stay HTTP. */
export function shouldUpgradeToHttps(rawUrl: string, failedHosts: ReadonlySet<string>): string | null {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:') return null
  const host = parsed.hostname.toLowerCase()
  if (isLocalOrPrivateHost(host)) return null
  if (failedHosts.has(host)) return null
  parsed.protocol = 'https:'
  if (parsed.port === '80') parsed.port = ''
  return parsed.toString()
}

/** Trims a Referer header to origin-only when crossing registrable domains. Returns null if unchanged. */
export function trimCrossSiteReferer(referer: string, targetUrl: string): string | null {
  if (!referer || !targetUrl) return null
  // Fast exit: already origin-only (e.g. "https://example.com/") has no path/query past the single trailing slash.
  const schemeEnd = referer.startsWith('https://') ? 8 : referer.startsWith('http://') ? 7 : -1
  if (schemeEnd > 0) {
    const firstSlash = referer.indexOf('/', schemeEnd)
    if (firstSlash === referer.length - 1 && !referer.includes('?') && !referer.includes('#')) return null
  }
  if (!isThirdPartyRequest(targetUrl, referer)) return null
  try {
    const ref = new URL(referer)
    if (ref.protocol !== 'http:' && ref.protocol !== 'https:') return null
    const originOnly = `${ref.origin}/`
    return referer === originOnly ? null : originOnly
  } catch {
    return null
  }
}

/** Counts active (non-blank, non-comment) filter rules in uBO / ABP filter text. */
export function countCustomFilterRules(text: string): number {
  let count = 0
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('!') || line.startsWith('[Adblock')) continue
    count++
  }
  return count
}

/** Builds an Electron ProxyConfig from Cooper's ProxySettings. */
export function buildProxyConfig(proxy: ProxySettings): {
  mode: 'system' | 'direct' | 'fixed_servers' | 'pac_script'
  proxyRules?: string
  proxyBypassRules?: string
  pacScript?: string
} {
  if (proxy.mode === 'direct') return { mode: 'direct' }
  if (proxy.mode === 'pac' && proxy.pacUrl.trim()) {
    return { mode: 'pac_script', pacScript: proxy.pacUrl.trim() }
  }
  if (proxy.mode === 'manual' && proxy.host.trim()) {
    const host = proxy.host.trim().replace(/^[a-z]+:\/\//i, '').replace(/\/.*$/, '')
    const port = proxy.port.trim()
    const scheme = proxy.protocol === 'socks5' ? 'socks5' : proxy.protocol === 'https' ? 'https' : 'http'
    const server = port ? `${scheme}://${host}:${port}` : `${scheme}://${host}`
    const bypass = proxy.bypass
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .join(',')
    return {
      mode: 'fixed_servers',
      proxyRules: server,
      proxyBypassRules: bypass || '<local>'
    }
  }
  return { mode: 'system' }
}

function escapeHtml(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

/** Exports Cooper trails and pages as a standard Netscape HTML bookmarks/history file. */
export function formatHistoryHtml(
  spaces: readonly Space[],
  trails: readonly Trail[],
  nodes: readonly TrailNode[]
): string {
  const nodesByTrail = new Map<string, TrailNode[]>()
  for (const n of nodes) {
    if (!n.url) continue
    const list = nodesByTrail.get(n.trailId) ?? []
    list.push(n)
    nodesByTrail.set(n.trailId, list)
  }
  const lines: string[] = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<!-- Exported from Cooper -->',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Cooper History</TITLE>',
    '<H1>Cooper History</H1>',
    '<DL><p>'
  ]
  for (const sp of [...spaces].sort((a, b) => a.order - b.order)) {
    const spTrails = trails.filter((t) => t.spaceId === sp.id).sort((a, b) => b.lastUsedAt - a.lastUsedAt)
    lines.push(`  <DT><H3>${escapeHtml(sp.name)}</H3>`)
    lines.push('  <DL><p>')
    for (const t of spTrails) {
      const tNodes = (nodesByTrail.get(t.id) ?? []).sort((a, b) => a.createdAt - b.createdAt)
      if (tNodes.length === 0) continue
      const title = t.title || tNodes[0]?.title || tNodes[0]?.url || 'Trail'
      lines.push(`    <DT><H3>${escapeHtml(title)}</H3>`)
      lines.push('    <DL><p>')
      for (const n of tNodes) {
        const ts = Math.floor(n.lastVisitedAt / 1000)
        lines.push(`      <DT><A HREF="${escapeHtml(n.url)}" ADD_DATE="${ts}">${escapeHtml(n.title || n.url)}</A>`)
      }
      lines.push('    </DL><p>')
    }
    lines.push('  </DL><p>')
  }
  lines.push('</DL><p>')
  return lines.join('\n') + '\n'
}

/** Exports Cooper trails and pages as structured JSON. */
export function formatHistoryJson(
  spaces: readonly Space[],
  trails: readonly Trail[],
  nodes: readonly TrailNode[]
): string {
  const nodesByTrail = new Map<string, TrailNode[]>()
  for (const n of nodes) {
    if (!n.url) continue
    const list = nodesByTrail.get(n.trailId) ?? []
    list.push(n)
    nodesByTrail.set(n.trailId, list)
  }
  const payload = {
    exportedAt: new Date().toISOString(),
    browser: 'Cooper',
    profiles: [...spaces]
      .sort((a, b) => a.order - b.order)
      .map((sp) => ({
        name: sp.name,
        trails: trails
          .filter((t) => t.spaceId === sp.id)
          .sort((a, b) => b.lastUsedAt - a.lastUsedAt)
          .map((t) => ({
            title: t.title,
            createdAt: new Date(t.createdAt).toISOString(),
            lastUsedAt: new Date(t.lastUsedAt).toISOString(),
            pages: (nodesByTrail.get(t.id) ?? [])
              .sort((a, b) => a.createdAt - b.createdAt)
              .map((n) => ({
                title: n.title,
                url: n.url,
                visitedAt: new Date(n.lastVisitedAt).toISOString()
              }))
          }))
          .filter((t) => t.pages.length > 0)
      }))
  }
  return JSON.stringify(payload, null, 2) + '\n'
}
