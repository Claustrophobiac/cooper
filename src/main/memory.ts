import type { MemoryMode } from '../shared/settings'

export type Pressure = 'normal' | 'high' | 'critical'
const minute = 60_000
const limits = {
  saver: { idle: 5, grace: 1 },
  balanced: { idle: 30, grace: 5 },
  performance: { idle: Infinity, grace: 15 }
}

// Pins are kept for coming back to, and may show unread counts, so they wait longer than pages.
const pinIdle = { saver: 30, balanced: 120, performance: Infinity }

/** The pin to put to sleep next, if any: one at a time, the longest unused first. */
export function sleepyPin(mode: MemoryMode, pressure: Pressure, pins: Pick<Candidate, 'id' | 'idleMs' | 'protected'>[]): string | null {
  return pins
    .filter((pin) => !pin.protected && (pressure === 'critical' || pin.idleMs >= pinIdle[mode] * minute))
    .sort((a, b) => b.idleMs - a.idleMs)[0]?.id ?? null
}

// All sizes are in KiB. Leave a recovery margin before restarting speculation.
export function pressureLevel(total: number, available: number, footprint: number, previous: Pressure): Pressure {
  if (total <= 0) return 'high'
  const free = available / total
  const used = footprint / total
  if (free < 0.04 || used > 0.55) return 'critical'
  if (free < 0.1 || used > 0.4 || (previous !== 'normal' && (free < 0.14 || used > 0.35))) return 'high'
  return 'normal'
}

export interface Candidate {
  id: string
  idleMs: number
  visits: number
  samePath: boolean
  neighbor: boolean
  collapsed: boolean
  size: number
  protected: boolean
}

export function evictionBatch(mode: MemoryMode, pressure: Pressure, pages: Candidate[]): string[] {
  const { idle, grace } = limits[mode]
  const candidates = pages.flatMap((page) => {
    if (page.protected) return []
    const age = page.idleMs / minute
    const recent = age < grace
    if (recent && pressure !== 'critical') return []
    const affinity = (page.neighbor ? 2 : 0) + Math.min(3, Math.max(0, page.visits - 1))
    const threshold = idle * (1 + affinity / 4 + (page.samePath ? 0.5 : 0))
    if (pressure === 'normal' && age < threshold) return []
    const priority = (recent ? 100 : 0) + (page.samePath ? 10 : 0) + affinity - (page.collapsed ? 1 : 0)
    return [{ ...page, priority, ageBand: Math.floor(age / 5) }]
  })
  // Re-sample between small batches instead of clearing the entire working set.
  return candidates.sort((a, b) =>
    a.priority - b.priority || b.ageBand - a.ageBand || b.size - a.size || b.idleMs - a.idleMs
  ).slice(0, pressure === 'critical' ? 5 : 2).map((page) => page.id)
}

// Only previously visited, explicitly public HTML is eligible for cache warming.
export function canPrefetch(url: string, method: string, headers: Record<string, string[]>): boolean {
  if (method !== 'GET' || !URL.canParse(url)) return false
  const u = new URL(url)
  if (u.protocol !== 'https:' || u.search || u.username || u.password || /%/.test(u.pathname)) return false
  if (/logout|sign[-_]?out|login|auth|delete|unsubscribe|confirm|reset|checkout|download|payment|token/i.test(u.pathname)) return false
  const h = new Headers()
  for (const [key, values] of Object.entries(headers)) h.set(key, values.join(','))
  const cache = h.get('cache-control') ?? ''
  return /^text\/html\b/i.test(h.get('content-type') ?? '') && !h.has('set-cookie') &&
    /\bpublic\b/i.test(cache) && !/private|no-store|no-cache/i.test(cache)
}
