import { describe, expect, it } from 'vitest'
import { normalizeSettings } from '../shared/settings'
import { branchLink, destinationKey, modClickStays, relatedPage, safeHistory, videoTransition } from './navigation'
import { PathEngine } from './paths'

const prefs = normalizeSettings({})
const youtube = 'https://www.youtube.com'
const watch = youtube + '/watch?v=abc'

describe('links within a website', () => {
  it.each([
    ['/watch?v=def', true], ['/watch?v=abc&t=42', false], ['/watch?v=abc&list=1', false],
    ['/@cooper', true], ['/results?search_query=coffee', true], ['/watch?v=abc#comments', false],
    ['/signin', false], ['/checkout', false], ['/article/how-login-works', true],
    ['/oauth/callback?code=abc&state=123', false], ['/watch?action=delete', false]
  ])('compares a video with %s', (path, branch) => {
    expect(branchLink(watch, youtube + path, prefs)).toBe(branch)
  })

  it('distinguishes a new destination from a refinement', () => {
    const from = 'https://example.org/'
    expect(branchLink(from + '?q=tea', from + '?q=coffee', prefs)).toBe(false)
    expect(branchLink(from + 'results?q=tea', from + 'results?sort=date', prefs)).toBe(false)
    expect(branchLink(from + 'shop?id=4', from + 'shop?id=4&color=red', prefs)).toBe(false)
    expect(branchLink(from + 'shop?id=4', from + 'shop?id=5', prefs)).toBe(true)
    expect(branchLink(from, 'javascript:void(0)', prefs)).toBe(false)
  })

  it('keeps exceptions scoped to the source hostname and still branches external links', () => {
    const custom = normalizeSettings({ linkExceptions: { 'www.YouTube.com': 'replace', 'bad.test': 'invalid' } })
    expect(custom.linkExceptions).toEqual({ 'youtube.com': 'replace' })
    expect(branchLink(watch, youtube + '/watch?v=def', custom)).toBe(false)
    expect(branchLink('https://youtube.com/', watch, custom)).toBe(false)
    expect(branchLink(watch, 'https://example.com/article', custom)).toBe(true)
    expect(branchLink('https://music.youtube.com/', 'https://music.youtube.com/album', custom)).toBe(true)
    expect(branchLink(watch, youtube + '/watch?v=def', normalizeSettings({
      sameSiteLinks: 'replace', linkExceptions: { 'youtube.com': 'branch' }
    }))).toBe(true)
  })

  it('stays on the page for a modified click only where a plain click opens a new one', () => {
    const next = youtube + '/watch?v=def'
    const stays = normalizeSettings({ sameSiteLinks: 'replace' })
    expect(modClickStays(watch, next, prefs)).toBe(true)
    expect(modClickStays(watch, 'https://example.com/article', prefs)).toBe(true)
    expect(modClickStays(watch, watch + '&t=42', prefs)).toBe(false)
    expect(modClickStays(watch, youtube + '/signin', prefs)).toBe(false)
    expect(modClickStays(watch, next, stays)).toBe(false)
    expect(modClickStays(watch, 'https://example.com/article', stays)).toBe(false)
    // A website exception wins over the default, both ways.
    expect(modClickStays(watch, next, normalizeSettings({ linkExceptions: { 'youtube.com': 'replace' } }))).toBe(false)
    expect(modClickStays(watch, next, normalizeSettings({
      sameSiteLinks: 'replace', linkExceptions: { 'youtube.com': 'branch' }
    }))).toBe(true)
  })

  it('only pauses when switching video destinations', () => {
    expect(videoTransition(watch, youtube + '/watch?v=def')).toBe(true)
    expect(videoTransition(watch, watch + '&t=10')).toBe(false)
    expect(videoTransition(watch, youtube + '/feed')).toBe(false)
  })

  it('matches ancestors and direct children without jumping across siblings', () => {
    const e = new PathEngine()
    const path = e.createPath(e.ensureSpace().id)
    const root = e.addNode(path.id, null, youtube, { focus: true })
    const a = e.addNode(path.id, root.id, watch, { focus: true })
    const b = e.addNode(path.id, a.id, youtube + '/watch?v=b', { focus: true })
    const c = e.addNode(path.id, root.id, youtube + '/watch?v=c', { focus: true })
    expect(relatedPage(e, b, youtube + '/?utm_source=test')).toBe(root)
    expect(relatedPage(e, root, watch + '&t=60')).toBe(a)
    expect(relatedPage(e, c, watch)).toBeUndefined()
    expect(destinationKey(watch + '&si=x')).toBe(destinationKey(watch))
  })
})

describe('private navigation state', () => {
  it('keeps the destination on disk while signing in and saves the landing page on completion', () => {
    const e = new PathEngine()
    const path = e.createPath(e.ensureSpace().id)
    const page = e.addNode(path.id, null, 'https://app.test/private', { focus: true })
    e.startDetour(page.id)
    e.updateNode(page.id, { url: 'https://app.test/callback?code=abc&state=xyz' })
    expect(e.drainChanges().nodes[0].url).toBe('https://app.test/private')
    e.updateNode(page.id, { url: 'https://app.test/dashboard' })
    e.endDetour(page.id)
    expect(e.drainChanges().nodes[0].url).toBe('https://app.test/dashboard')
  })

  it('removes credentials, submitted forms and serialized state from restored navigation', () => {
    const entries = ['home', 'login', 'callback?code=a&state=b', 'posted', 'page', 'next'].map(path =>
      ({ title: 'Page', url: 'https://app.test/' + path, pageState: 'private' }))
    const restored = safeHistory(entries, 4, [], new Set([entries[3].url]))
    expect(restored?.index).toBe(1)
    expect(restored?.entries.map(e => e.url)).toEqual([entries[0].url, entries[4].url, entries[5].url])
    expect(restored?.entries[0]).not.toHaveProperty('pageState')
    expect(safeHistory(entries, 1, [])).toBeUndefined()
  })
})
