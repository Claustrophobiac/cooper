import type { ImportedHistoryItem, SearchHit } from '../shared/types'
import type { TrailEngine } from './trails'

const DAY = 24 * 60 * 60 * 1000
export const HISTORY_HIT_PREFIX = 'history:'

export function historyHitId(url: string): string {
  return `${HISTORY_HIT_PREFIX}${encodeURIComponent(url)}`
}

export function historyUrlFromHitId(nodeId: string): string | null {
  if (!nodeId.startsWith(HISTORY_HIT_PREFIX)) return null
  try {
    return decodeURIComponent(nodeId.slice(HISTORY_HIT_PREFIX.length))
  } catch {
    return null
  }
}

function stripScheme(url: string): string {
  return url.replace(/^[a-z]+:\/\/(www\.)?/i, '')
}

function hostOf(url: string): string {
  const schemeEnd = url.indexOf('://')
  if (schemeEnd > 0) {
    let start = schemeEnd + 3
    let end = url.length
    for (let i = start; i < url.length; i++) {
      const c = url.charCodeAt(i)
      if (c === 47 || c === 63 || c === 35) {
        end = i
        break
      }
    }
    const auth = url.slice(start, end)
    // Fall back to URL parser for credentials, IPv6, or non-ASCII IDN hosts.
    if (!auth.includes('@') && !auth.includes('[') && /^[\x20-\x7e]+$/.test(auth)) {
      const colon = auth.indexOf(':')
      const host = (colon >= 0 ? auth.slice(0, colon) : auth).toLowerCase()
      return host.startsWith('www.') ? host.slice(4) : host
    }
  }
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/**
 * Searches every node in every space. Each word must appear in the title or
 * URL. Ranked by where it matched, then how recently the page was seen.
 * The same URL appears once per space (its most recent visit there).
 */
export function searchNodes(
  engine: TrailEngine,
  query: string,
  opts: { limit?: number; now?: number; history?: readonly ImportedHistoryItem[] } = {}
): SearchHit[] {
  const limit = opts.limit ?? 30
  const now = opts.now ?? Date.now()
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const wordPatterns = words.map((w) => ({ w, re: new RegExp(`(^|[^\\p{L}\\p{N}])${escape(w)}`, 'u') }))
  const active = engine.activeSpaceId
  const best = new Map<string, SearchHit>()
  const seenUrls = new Set<string>()

  for (const node of engine.nodes.values()) {
    const trail = engine.trails.get(node.trailId)
    const space = trail && engine.spaces.get(trail.spaceId)
    if (!trail || !space) continue

    const seen = node.lastVisitedAt || node.createdAt
    const key = `${space.id} ${node.url}`
    const prev = best.get(key)
    // Same URL in the same space: if we already have a newer visit and no query,
    // or a newer visit with identical/better matching isn't needed, skip early for empty query.
    if (wordPatterns.length === 0 && prev && prev.lastSeen >= seen) continue

    let score = 0
    if (wordPatterns.length > 0) {
      const title = node.title.toLowerCase()
      let url: string | null = null
      let host: string | null = null
      let ok = true
      for (const { w, re } of wordPatterns) {
        if (re.test(title)) {
          score += 3
        } else if (title.includes(w)) {
          score += 2
        } else {
          if (host === null) host = hostOf(node.url)
          if (host.includes(w)) {
            score += 1.5
          } else {
            if (url === null) url = stripScheme(node.url).toLowerCase()
            if (url.includes(w)) score += 1
            else {
              ok = false
              break
            }
          }
        }
      }
      if (!ok) continue
      if (prev && prev.lastSeen >= seen) continue
      score += Math.max(0, 2 - (now - seen) / (15 * DAY))
      if (space.id === active) score += 0.5
    }

    seenUrls.add(node.url)
    best.set(key, {
      nodeId: node.id,
      trailId: trail.id,
      spaceId: space.id,
      title: node.title,
      url: node.url,
      favicon: node.favicon,
      trailTitle: trail.title,
      spaceName: space.name,
      spaceHue: space.hue,
      lastSeen: seen,
      score,
      source: 'trail'
    })
  }

  // Blend imported browser history so ⌘K and address-bar autocomplete work immediately
  // without cluttering trails. Live trail nodes always take precedence for the same URL.
  const history = opts.history
  if (history && history.length > 0) {
    const activeSpace = active ? engine.spaces.get(active) : undefined
    const activeHue = activeSpace?.hue ?? 110
    const backfillEmpty = wordPatterns.length === 0 && best.size < Math.min(limit, 8)
    let addedEmpty = 0

    for (const item of history) {
      if (!item.url || seenUrls.has(item.url)) continue
      if (wordPatterns.length === 0) {
        if (!backfillEmpty) break
        if (best.size + addedEmpty >= Math.min(limit, 8)) break
        seenUrls.add(item.url)
        addedEmpty++
        best.set(`history ${item.url}`, {
          nodeId: historyHitId(item.url),
          trailId: '',
          spaceId: active ?? '',
          title: item.title,
          url: item.url,
          favicon: null,
          trailTitle: item.source ? `Imported from ${item.source}` : 'History',
          spaceName: '',
          spaceHue: activeHue,
          lastSeen: item.lastVisitedAt,
          score: -1 + Math.min(0.5, Math.log1p(item.visitCount) * 0.1),
          source: 'history'
        })
        continue
      }

      const title = item.title.toLowerCase()
      let url: string | null = null
      let host: string | null = null
      let score = 0
      let ok = true
      for (const { w, re } of wordPatterns) {
        if (re.test(title)) {
          score += 2.6
        } else if (title.includes(w)) {
          score += 1.7
        } else {
          if (host === null) host = hostOf(item.url)
          if (host.includes(w)) {
            score += 1.35
          } else {
            if (url === null) url = stripScheme(item.url).toLowerCase()
            if (url.includes(w)) score += 0.9
            else {
              ok = false
              break
            }
          }
        }
      }
      if (!ok) continue
      score += Math.max(0, 1.5 - (now - item.lastVisitedAt) / (30 * DAY))
      score += Math.min(0.8, Math.log1p(Math.max(1, item.visitCount)) * 0.18)

      seenUrls.add(item.url)
      best.set(`history ${item.url}`, {
        nodeId: historyHitId(item.url),
        trailId: '',
        spaceId: active ?? '',
        title: item.title,
        url: item.url,
        favicon: null,
        trailTitle: item.source ? `Imported from ${item.source}` : 'History',
        spaceName: '',
        spaceHue: activeHue,
        lastSeen: item.lastVisitedAt,
        score,
        source: 'history'
      })
    }
  }

  return [...best.values()].sort((a, b) => b.score - a.score || b.lastSeen - a.lastSeen).slice(0, limit)
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
