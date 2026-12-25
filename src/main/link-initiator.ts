import { parse as parseTld } from 'tldts-experimental'

export type SecFetchSite = 'same-origin' | 'same-site' | 'cross-site'

export interface MatchedCookie {
  name: string
  value: string
  sameSite?: string
}

export interface NavigationInitiatorDecision {
  initiatorUrl: string
  secFetchSite: SecFetchSite
  withholdStrict: boolean
  withholdLax: boolean
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'TRACE'])
const SITE_CACHE_MAX = 512
const siteCache = new Map<string, string | null>()

/** Unwraps `blob:http(s)://...` once so blob documents inherit their origin's site. */
export function unwrapBlobUrl(raw: string): string {
  if (!raw) return ''
  const trimmed = raw.trim()
  if (/^blob:https?:\/\//i.test(trimmed)) return trimmed.slice(5)
  return trimmed
}

/**
 * Computes Chromium's schemeful site (`scheme + "//" + eTLD+1`, or IP/exact host when
 * no registrable domain applies) using the Public Suffix List (including private domains,
 * matching Chromium's `SchemefulSite`). Returns `null` for opaque / non-HTTP(S) URLs.
 */
export function schemefulSite(rawUrl: string): string | null {
  if (!rawUrl) return null
  const cached = siteCache.get(rawUrl)
  if (cached !== undefined) return cached

  let result: string | null = null
  const parsed = URL.parse(unwrapBlobUrl(rawUrl))
  if (parsed && (parsed.protocol === 'http:' || parsed.protocol === 'https:')) {
    const host = parsed.hostname.toLowerCase()
    if (host) {
      if (host.startsWith('[') && host.endsWith(']')) {
        result = `${parsed.protocol}//${host}`
      } else {
        const tld = parseTld(host, { allowPrivateDomains: true })
        const siteHost = tld.isIp ? host : (tld.domain ?? host)
        result = `${parsed.protocol}//${siteHost}`
      }
    }
  }

  if (siteCache.size >= SITE_CACHE_MAX) siteCache.clear()
  siteCache.set(rawUrl, result)
  return result
}

/** True when both URLs have valid HTTP(S) schemeful sites and belong to the same site. */
export function isSchemefulSameSite(aUrl: string, bUrl: string): boolean {
  const a = schemefulSite(aUrl)
  if (!a) return false
  return a === schemefulSite(bUrl)
}

/** True when both URLs are HTTP(S) (after blob unwrap) with identical scheme, host, and port. */
export function isSameOrigin(aUrl: string, bUrl: string): boolean {
  const a = URL.parse(unwrapBlobUrl(aUrl))
  const b = URL.parse(unwrapBlobUrl(bUrl))
  if (!a || !b) return false
  if ((a.protocol !== 'http:' && a.protocol !== 'https:') || (b.protocol !== 'http:' && b.protocol !== 'https:')) {
    return false
  }
  return a.origin === b.origin
}

/**
 * Matches W3C Secure Contexts "potentially trustworthy URL" check for HTTP(S), which
 * gates whether Chromium attaches `Sec-Fetch-*` headers to a request.
 */
export function isPotentiallyTrustworthyUrl(rawUrl: string): boolean {
  const parsed = URL.parse(rawUrl)
  if (!parsed) return false
  if (parsed.protocol === 'https:') return true
  if (parsed.protocol !== 'http:') return false
  const host = parsed.hostname.toLowerCase()
  if (host === 'localhost' || host.endsWith('.localhost') || host === '[::1]') return true
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (ipv4) {
    const octets = [Number(ipv4[1]), Number(ipv4[2]), Number(ipv4[3]), Number(ipv4[4])]
    if (octets[0] === 127 && octets.every((n) => n >= 0 && n <= 255)) return true
  }
  return false
}

/**
 * Computes Fetch Metadata `Sec-Fetch-Site` for a request to `targetUrl` given the
 * initiator and every prior URL in the redirect chain.
 */
export function computeSecFetchSite(chain: readonly string[], targetUrl: string): SecFetchSite {
  let site: SecFetchSite = 'same-origin'
  for (const prev of chain) {
    if (isSameOrigin(prev, targetUrl)) continue
    if (isSchemefulSameSite(prev, targetUrl)) {
      if (site === 'same-origin') site = 'same-site'
    } else {
      return 'cross-site'
    }
  }
  return site
}

/**
 * Filters a raw `Cookie` request header by removing entries that correspond to
 * withheld SameSite cookies from `session.cookies.get({ url })`.
 *
 * Uses a `(name, value)` multiset so cookies sharing a name across different paths
 * or SameSite attributes are distinguished accurately, while never synthesizing cookies
 * Chromium did not include in the outgoing header.
 *
 * Returns `null` when no cookies remain (caller should delete the `Cookie` header).
 */
export function filterCookieHeader(
  cookieHeader: string,
  matchedCookies: readonly MatchedCookie[],
  opts: { stripStrict: boolean; stripLax: boolean }
): string | null {
  if (!cookieHeader.trim()) return null
  if (!opts.stripStrict && !opts.stripLax) return cookieHeader

  const stripCounts = new Map<string, number>()
  for (const c of matchedCookies) {
    const ss = (c.sameSite ?? '').toLowerCase()
    const shouldStrip =
      (opts.stripStrict && ss === 'strict') ||
      (opts.stripLax && (ss === 'lax' || ss === 'unspecified' || ss === ''))
    if (!shouldStrip) continue
    const key = `${c.name}\0${c.value}`
    stripCounts.set(key, (stripCounts.get(key) ?? 0) + 1)
  }

  if (stripCounts.size === 0) return cookieHeader

  const kept: string[] = []
  for (const rawPart of cookieHeader.split(';')) {
    const part = rawPart.trim()
    if (!part) continue
    const eq = part.indexOf('=')
    const name = eq >= 0 ? part.slice(0, eq).trim() : part
    const value = eq >= 0 ? part.slice(eq + 1).trim() : ''
    const key = `${name}\0${value}`
    const remaining = stripCounts.get(key) ?? 0
    if (remaining > 0) {
      if (remaining === 1) stripCounts.delete(key)
      else stripCounts.set(key, remaining - 1)
      continue
    }
    kept.push(part)
  }

  return kept.length > 0 ? kept.join('; ') : null
}

interface InitiatorRecord {
  initiatorUrl: string
  targetUrl: string
  activeRequestId: number | null
  chain: string[]
}

/**
 * Tracks a one-shot page initiator per `WebContents` for Cooper-intercepted opens
 * (`target=_blank`, background tabs, Link Peek, pins, context menu, etc.).
 *
 * Lifecycle:
 * - `arm(wcId, initiatorUrl, targetUrl)` sets the pending initiator for the load of `targetUrl`.
 * - `claim(wcId, requestId, url)` ties it to that load's request before any HTTPS upgrade or
 *   link cleaning rewrites the URL. A request for another origin, or a second request id,
 *   is a different navigation and drops the record.
 * - `onMainFrameRequest(wcId, requestId, url, method)` applies it to the request and to every
 *   redirect sharing `requestId`.
 * - `onRequestFinished(wcId, requestId)` clears it when `requestId` completes or errors,
 *   without disturbing a newly armed (not-yet-started) record.
 * - `onCommitted(wcId, url)` clears a record whose page loaded with no network request, such as
 *   from a service worker. Otherwise it would be applied to the next link clicked there.
 * - `clear(wcId)` unconditionally clears any record (used for user-initiated navigations
 *   and `destroyed`).
 */
export class InitiatorTracker {
  private records = new Map<number, InitiatorRecord>()

  arm(wcId: number, initiatorUrl: string, targetUrl: string): void {
    this.records.set(wcId, {
      initiatorUrl,
      targetUrl,
      activeRequestId: null,
      chain: [initiatorUrl]
    })
  }

  clear(wcId: number): void {
    this.records.delete(wcId)
  }

  onCommitted(wcId: number, url: string): void {
    const rec = this.records.get(wcId)
    if (rec && rec.activeRequestId === null && isSameOrigin(rec.targetUrl, url)) this.records.delete(wcId)
  }

  claim(wcId: number, requestId: number, url: string): boolean {
    const rec = this.records.get(wcId)
    if (!rec) return false
    if (rec.activeRequestId === null && isSameOrigin(rec.targetUrl, url)) rec.activeRequestId = requestId
    if (rec.activeRequestId === requestId) return true
    this.records.delete(wcId)
    return false
  }

  has(wcId: number): boolean {
    return this.records.has(wcId)
  }

  onMainFrameRequest(
    wcId: number,
    requestId: number,
    targetUrl: string,
    method = 'GET'
  ): NavigationInitiatorDecision | null {
    if (!this.claim(wcId, requestId, targetUrl)) return null
    const rec = this.records.get(wcId)!

    const secFetchSite = computeSecFetchSite(rec.chain, targetUrl)
    rec.chain.push(targetUrl)

    const crossSiteFromInitiator = !isSchemefulSameSite(rec.initiatorUrl, targetUrl)
    const isSafe = SAFE_METHODS.has(method.toUpperCase())
    return {
      initiatorUrl: rec.initiatorUrl,
      secFetchSite,
      withholdStrict: crossSiteFromInitiator,
      withholdLax: crossSiteFromInitiator && !isSafe
    }
  }

  onRequestFinished(wcId: number, requestId: number): void {
    const rec = this.records.get(wcId)
    if (rec && rec.activeRequestId === requestId) {
      this.records.delete(wcId)
    }
  }
}
