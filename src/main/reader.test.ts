import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { normalizeSettings } from '../shared/settings'
import { resolveShortcut } from '../shared/shortcuts'
import { Store } from './store'

describe('Reader Mode', () => {
  it('uses independent Paper defaults and bounds malformed saved values', () => {
    expect(normalizeSettings({ theme: 'dark' }).readerStyle).toEqual({
      theme: 'Paper', font: 'Newsreader', size: 20, spacing: 1.7, width: 680
    })
    expect(normalizeSettings({
      readerStyle: { theme: 'Auto', font: 'invalid', size: 500, spacing: NaN, width: 0 }
    }).readerStyle).toEqual({ theme: 'Paper', font: 'Newsreader', size: 32, spacing: 1.7, width: 480 })
  })

  it('only stores unique web origins and preserves port boundaries', () => {
    const site = 'https://example.com'
    expect(normalizeSettings({
      readerOrigins: [site, site, site + ':8080', site + '/article', 'file:///tmp', 'https://', null]
    }).readerOrigins).toEqual([site, site + ':8080'])
  })

  it('is unbound by default and respects overrides', () => {
    expect(resolveShortcut('readerMode', {}, 'darwin')).toBe('')
    expect(resolveShortcut('readerMode', {}, 'win32')).toBe('')
    expect(resolveShortcut('hardReload', {}, 'darwin')).toBe('Shift+CmdOrCtrl+R')
    expect(resolveShortcut('readerMode', { readerMode: 'F7' }, 'darwin')).toBe('F7')
  })

  it('restores progress after restart and clears the selected profiles only', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cooper-reader-'))
    const db = join(dir, 'test.db')
    let store = new Store(db)
    try {
      store.saveReadingProgress('home', 'article', 0.1)
      store.saveReadingProgress('home', 'article', 0.7)
      store.saveReadingProgress('work', 'article', 0.4)
      store.close()
      store = new Store(db)
      expect(store.readingProgress('home', 'article')).toBe(0.7)
      expect(store.readingProgress('home', 'other')).toBe(0)
      store.clearReadingProgress('home')
      expect(store.hasReadingProgress('home')).toBe(false)
      expect(store.readingProgress('work', 'article')).toBe(0.4)
      store.clearReadingProgress()
      expect(store.hasReadingProgress()).toBe(false)
    } finally {
      store.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
