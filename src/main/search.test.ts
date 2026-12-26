import { describe, expect, it } from 'vitest'
import { dateBucket } from '../shared/dates'
import { historyUrlFromHitId, searchNodes } from './search'
import { PathEngine } from './paths'

const DAY = 86_400_000
const NOW = new Date('2026-12-10T15:00:00').getTime()

function fixture() {
  let t = NOW - 100 * DAY
  let id = 0
  const e = new PathEngine(undefined, () => (t += 1000), () => `id${++id}`)
  const home = e.activeSpace
  const tea = e.createPath(home.id)
  const g = e.addNode(tea.id, null, 'https://www.google.com/search?q=green+tea', { focus: true })
  e.updateNode(g.id, { title: 'green tea - Google Search' })
  const m = e.addNode(tea.id, g.id, 'https://en.wikipedia.org/wiki/Matcha', { focus: true })
  e.updateNode(m.id, { title: 'Matcha - Wikipedia' })
  const work = e.createSpace('Work')
  const wt = e.createPath(work.id)
  const d = e.addNode(wt.id, null, 'https://linear.app/team/issue/ENG-42', { focus: true })
  e.updateNode(d.id, { title: 'ENG-42 Fix tea timer' })
  e.switchSpace(home.id)
  return { e, g, m, d }
}

describe('searchNodes', () => {
  it('finds pages across spaces by title and url', () => {
    const { e, m, d } = fixture()
    expect(searchNodes(e, 'matcha', { now: NOW }).map((h) => h.nodeId)).toEqual([m.id])
    const tea = searchNodes(e, 'tea', { now: NOW }).map((h) => h.nodeId)
    expect(tea).toContain(d.id)
    expect(searchNodes(e, 'linear.app', { now: NOW })[0].spaceName).toBe('Work')
  })

  it('needs every word to match', () => {
    const { e } = fixture()
    expect(searchNodes(e, 'matcha google', { now: NOW })).toHaveLength(0)
    expect(searchNodes(e, 'matcha wiki', { now: NOW })).toHaveLength(1)
  })

  it('ranks word-start title matches above url matches', () => {
    const { e, g } = fixture()
    const hits = searchNodes(e, 'green', { now: NOW })
    expect(hits[0].nodeId).toBe(g.id)
  })

  it('empty query lists recent pages, one per url', () => {
    const { e, d } = fixture()
    const hits = searchNodes(e, '', { now: NOW })
    expect(hits).toHaveLength(3)
    expect(hits[0].nodeId).toBe(d.id)
  })

  it('blends imported browser history without duplicating live path URLs', () => {
    const { e, m } = fixture()
    const history = [
      { url: 'https://en.wikipedia.org/wiki/Matcha', title: 'Matcha old', visitCount: 20, lastVisitedAt: NOW, source: 'Chrome' },
      { url: 'https://figma.com/files/recent', title: 'Figma Design System', visitCount: 15, lastVisitedAt: NOW - DAY, source: 'Arc' }
    ]
    const matchaHits = searchNodes(e, 'matcha', { now: NOW, history })
    expect(matchaHits).toHaveLength(1)
    expect(matchaHits[0].nodeId).toBe(m.id)

    const figmaHits = searchNodes(e, 'figma', { now: NOW, history })
    expect(figmaHits).toHaveLength(1)
    expect(figmaHits[0].source).toBe('history')
    expect(historyUrlFromHitId(figmaHits[0].nodeId)).toBe('https://figma.com/files/recent')
  })
})

describe('empty query with imported history', () => {
  it('fills the list up to eight', () => {
    const { e } = fixture()
    const history = Array.from({ length: 10 }, (_, i) => ({
      url: `https://site${i}.com/`, title: `Site ${i}`, visitCount: 1, lastVisitedAt: NOW - DAY, source: 'Arc'
    }))
    expect(searchNodes(e, '', { now: NOW, history })).toHaveLength(8)
  })
})

describe('dateBucket', () => {
  it('groups by day ranges then month', () => {
    expect(dateBucket(NOW - 1000, NOW)).toBe('Today')
    expect(dateBucket(NOW - DAY, NOW)).toBe('Yesterday')
    expect(dateBucket(NOW - 4 * DAY, NOW)).toBe('Previous 7 Days')
    expect(dateBucket(NOW - 20 * DAY, NOW)).toBe('Previous 30 Days')
    expect(dateBucket(new Date('2026-03-04').getTime(), NOW)).toMatch(/March/)
    expect(dateBucket(new Date('2025-03-04').getTime(), NOW)).toMatch(/2025/)
  })
})
