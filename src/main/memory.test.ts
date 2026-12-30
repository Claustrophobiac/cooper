import { describe, expect, it } from 'vitest'
import { normalizeSettings } from '../shared/settings'
import { canPrefetch, evictionBatch, pressureLevel, sleepyPin, type Candidate } from './memory'
import { Store } from './store'
import { PathEngine } from './paths'

const page = (id: string, overrides: Partial<Candidate> = {}): Candidate => ({
  id, visits: 1, samePath: false, neighbor: false, collapsed: false,
  protected: false, size: 10, idleMs: 30 * 60_000, ...overrides
})

describe('adaptive memory', () => {
  it.each([[1, 'saver'], [3, 'balanced'], [5, 'balanced'], [8, 'performance'], [12, 'performance']])(
    'migrates %i pages without retaining legacy controls', (warmPages, mode) => {
      const migrated = normalizeSettings({ warmPages, keepAudibleLoaded: false })
      expect(migrated.memoryMode).toBe(mode)
      expect(migrated).not.toHaveProperty('keepAudibleLoaded')
      expect(migrated).not.toHaveProperty('warmPages')
      expect(normalizeSettings({ ...migrated, warmPages: 1 })).toEqual(migrated)
    }
  )

  it('persists and clears Keep Loaded across engine restarts', () => {
    const db = new Store(':memory:')
    try {
      const e = new PathEngine()
      const path = e.createPath(e.ensureSpace().id)
      const { id } = e.addNode(path.id, null, 'https://example.org', { focus: true })
      e.setKeepLoaded(id, true)
      db.save(e.drainChanges(), e.currentPathId, e.activeSpaceId)
      const restored = new PathEngine(db.load())
      expect(restored.node(id)?.keepLoaded).toBe(true)
      restored.setKeepLoaded(id, false)
      db.save(restored.drainChanges(), restored.currentPathId, restored.activeSpaceId)
      expect(db.load().nodes[0].keepLoaded).toBeFalsy()
    } finally {
      db.close()
    }
  })

  it('distinguishes idle thresholds and respects recently revisited pages', () => {
    const pages = [page('old'), page('young', { idleMs: 300_000 }), page('frequent', { visits: 5 })]
    expect(evictionBatch('saver', 'normal', pages)).toEqual(['old', 'young'])
    expect(evictionBatch('balanced', 'normal', pages)).toEqual(['old'])
    expect(evictionBatch('performance', 'normal', pages)).toEqual([])
  })

  it('protects work, relaxing only grace periods under critical pressure', () => {
    const pages = [page('draft', { protected: true }), page('new', { idleMs: 1000 })]
    expect(evictionBatch('performance', 'high', pages)).toEqual([])
    expect(evictionBatch('performance', 'critical', pages)).toEqual(['new'])
  })

  it('puts the longest unused pin to sleep, after longer than a page waits', () => {
    const pins = [page('recent', { idleMs: 60_000 }), page('hour', { idleMs: 60 * 60_000 }),
      page('day', { idleMs: 24 * 60 * 60_000 }), page('draft', { idleMs: Infinity, protected: true })]
    expect(sleepyPin('balanced', 'normal', pins)).toBe('day')
    expect(sleepyPin('balanced', 'high', pins.slice(0, 2))).toBeNull()
    expect(sleepyPin('saver', 'normal', pins.slice(0, 2))).toBe('hour')
    expect(sleepyPin('performance', 'normal', pins)).toBeNull()
    expect(sleepyPin('performance', 'critical', pins)).toBe('day')
    expect(sleepyPin('saver', 'critical', pins.slice(3))).toBeNull()
  })

  it('releases costly peers outside the active path ahead of neighbors', () => {
    const pages = [page('neighbor', { samePath: true, neighbor: true }), page('small'), page('large', { size: 100 })]
    expect(evictionBatch('balanced', 'high', pages)).toEqual(['large', 'small'])
  })

  it('keeps pressure elevated until there is enough headroom', () => {
    expect(pressureLevel(100, 3, 10, 'normal')).toBe('critical')
    expect(pressureLevel(100, 50, 42, 'normal')).toBe('high')
    expect(pressureLevel(100, 12, 20, 'high')).toBe('high')
    expect(pressureLevel(100, 18, 20, 'high')).toBe('normal')
  })

  it('only prefetches explicitly public, safe-looking HTML', () => {
    const headers = { 'Cache-Control': ['public, max-age=300'], 'Content-Type': ['text/html'] }
    const url = 'https://example.org/docs'
    expect(canPrefetch(url, 'GET', headers)).toBe(true)
    expect(canPrefetch(url, 'POST', headers)).toBe(false)
    expect(canPrefetch(url, 'GET', { ...headers, 'Set-Cookie': ['x=y'] })).toBe(false)
    expect(canPrefetch(url, 'GET', { ...headers, 'Cache-Control': ['private'] })).toBe(false)
    for (const path of ['/logout', '/reset', '?token=xxx', '/%61uth']) {
      expect(canPrefetch(url + path, 'GET', headers)).toBe(false)
    }
  })
})

describe('research sessions', () => {
  it('avoids churning a recent working set, then releases forgotten pages in batches', () => {
    const pages = Array.from({ length: 40 }, (_, i) => page(String(i), {
      samePath: i < 6, visits: i < 6 ? 4 : 1, idleMs: i * 1000
    }))
    expect(evictionBatch('balanced', 'normal', pages)).toEqual([])
    for (const item of pages) item.idleMs += 31 * 60_000
    let remaining = pages
    for (let pass = 0; pass < 17; pass++) {
      const batch = evictionBatch('balanced', 'normal', remaining)
      expect(batch).toHaveLength(2)
      remaining = remaining.filter((item) => !batch.includes(item.id))
    }
    expect(remaining.map((p) => p.id)).toEqual(['0', '1', '2', '3', '4', '5'])
    expect(evictionBatch('balanced', 'normal', remaining)).toEqual([])
  })
})
