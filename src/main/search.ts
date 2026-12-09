import type { SearchHit } from '../shared/types'
import type { TrailEngine } from './trails'

const DAY = 24 * 60 * 60 * 1000

function stripScheme(url: string): string {
  return url.replace(/^[a-z]+:\/\/(www\.)?/i, '')
}

function hostOf(url: string): string {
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
  const active = engine.activeSpaceId
  const best = new Map<string, SearchHit>()

  for (const node of engine.nodes.values()) {
    const trail = engine.trails.get(node.trailId)
    const space = trail && engine.spaces.get(trail.spaceId)
    if (!trail || !space) continue

    const title = node.title.toLowerCase()
    const url = stripScheme(node.url).toLowerCase()
    const host = hostOf(node.url)
    let score = 0
    let ok = true
    for (const w of words) {
      if (new RegExp(`(^|[^\\p{L}\\p{N}])${escape(w)}`, 'u').test(title)) score += 3
      else if (title.includes(w)) score += 2
      else if (host.includes(w)) score += 1.5
      else if (url.includes(w)) score += 1
      else {
        ok = false
        break
      }
    }
    if (!ok) continue

    const seen = node.lastVisitedAt || node.createdAt
    // No query = "recent pages": order purely by when they were seen.
    if (words.length) {
      score += Math.max(0, 2 - (now - seen) / (15 * DAY))
      if (space.id === active) score += 0.5
    }

    const hit: SearchHit = {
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
    }
    const key = `${space.id} ${node.url}`
    const prev = best.get(key)
    if (!prev || hit.lastSeen > prev.lastSeen) best.set(key, hit)
  }

  return [...best.values()].sort((a, b) => b.score - a.score || b.lastSeen - a.lastSeen).slice(0, limit)
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
