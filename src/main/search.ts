import type { SearchHit } from '../shared/types'
import type { TrailEngine } from './trails'

const DAY = 24 * 60 * 60 * 1000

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
  opts: { limit?: number; now?: number } = {}
): SearchHit[] {
  const limit = opts.limit ?? 30
  const now = opts.now ?? Date.now()
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const wordPatterns = words.map((w) => ({ w, re: new RegExp(`(^|[^\\p{L}\\p{N}])${escape(w)}`, 'u') }))
  const active = engine.activeSpaceId
  const best = new Map<string, SearchHit>()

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
      score
    })
  }

  return [...best.values()].sort((a, b) => b.score - a.score || b.lastSeen - a.lastSeen).slice(0, limit)
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
