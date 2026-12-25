import { createHash } from 'node:crypto'
import type { IpcMainInvokeEvent } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const electronMocks = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  netFetch: vi.fn()
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((ch: string, fn: (...args: unknown[]) => unknown) => electronMocks.handlers.set(ch, fn)),
    removeHandler: vi.fn((ch: string) => electronMocks.handlers.delete(ch))
  },
  net: { fetch: electronMocks.netFetch }
}))

vi.mock('./filter-worker?nodeWorker', () => ({ default: vi.fn() }))

import { AdBlock } from './adblock'
import {
  FILTER_LIST_URLS,
  PINNED_RESOURCES_URL,
  QUICK_FIXES_URL,
  fetchFilterPayload,
  verifyFilterResources
} from './filter-fetch'
import { YouTubeSafeBlocker } from './youtube-blocker'

beforeEach(() => {
  electronMocks.handlers.clear()
  electronMocks.netFetch.mockReset()
})

it('keeps cosmetic scripts in the requesting document across a YouTube refresh and never grants userGesture', () => {
  const adblock = new AdBlock('unused')
  const engine = YouTubeSafeBlocker.parse('youtube.com##.ad')
  vi.spyOn(engine, 'getCosmeticsFilters').mockReturnValue({
    active: true, extended: [], styles: '', scripts: ['window.hooksInstalled = true']
  })
  adblock['blocker'] = engine
  const sender = { isDestroyed: () => false, executeJavaScript: vi.fn() }
  const frame = { detached: false, executeJavaScript: vi.fn().mockResolvedValue(undefined) }
  const inject = (senderFrame: typeof frame | null) => adblock['injectCosmetics'](
    { sender, senderFrame } as unknown as IpcMainInvokeEvent, 'https://www.youtube.com/results'
  )

  inject(frame)
  frame.detached = true
  inject(frame)
  inject(null)
  expect(frame.executeJavaScript).toHaveBeenCalledTimes(1)
  expect(frame.executeJavaScript.mock.calls[0][1]).toBe(false)
  expect(sender.executeJavaScript).not.toHaveBeenCalled()
})

describe('cosmetic IPC hardening', () => {
  it('uses event.senderFrame.url and ignores renderer-supplied spoofed URLs', async () => {
    const adblock = new AdBlock('unused')
    const engine = YouTubeSafeBlocker.parse('youtube.com##.yt-ad\nexample.com##.ex-ad')
    const spy = vi.spyOn(engine, 'getCosmeticsFilters')
    adblock['blocker'] = engine
    adblock.init({ enabled: true, allowlist: [], customFiltersEnabled: false, customFilters: '' })

    const handler = electronMocks.handlers.get('@ghostery/adblocker/inject-cosmetic-filters')!
    const sender = { id: 1, isDestroyed: () => false, getURL: () => 'https://example.com/page', insertCSS: vi.fn().mockResolvedValue('') }
    const frame = { detached: false, url: 'https://example.com/page', executeJavaScript: vi.fn().mockResolvedValue(undefined) }

    await handler({ sender, senderFrame: frame, frameId: 1, processId: 1 }, 'https://www.youtube.com/watch?v=spoofed')
    expect(spy).toHaveBeenCalledOnce()
    expect(spy.mock.calls[0][0].url).toBe('https://example.com/page')
    expect(spy.mock.calls[0][0].hostname).toBe('example.com')

    // Detached or non-http frames are rejected
    spy.mockClear()
    await handler({ sender, senderFrame: { ...frame, detached: true } }, 'https://example.com/')
    await handler({ sender, senderFrame: { ...frame, url: 'file:///etc/passwd' } }, 'https://example.com/')
    expect(spy).not.toHaveBeenCalled()
  })
})

describe('filter-fetch integrity & proxy-aware fetching', () => {
  it('verifies SHA-256 of pinned resources.json and rejects any tampering', () => {
    const validBody = JSON.stringify({ scriptlets: [{ name: 'noop', aliases: [], body: '()=>{}', dependencies: [] }] })
    const expectedHash = createHash('sha256').update(validBody, 'utf8').digest('hex')
    expect(verifyFilterResources(validBody, expectedHash)).toBe(validBody)
    expect(() => verifyFilterResources(validBody + ' ', expectedHash)).toThrow(/integrity check failed/)
  })

  it('routes filter downloads through the supplied fetch function with redirect error and omits credentials', async () => {
    const mockFetch = vi.fn(async (url: string) => {
      if (url === PINNED_RESOURCES_URL) {
        return new Response('tampered', { status: 200 })
      }
      return new Response('! Title: Test\n||ads.example^\n', { status: 200 })
    })

    // Incremental update fetches only quick-fixes.txt
    const incremental = await fetchFilterPayload(mockFetch, {
      full: false,
      hasBase: true,
      signal: new AbortController().signal
    })
    expect(incremental.fixes).toContain('||ads.example^')
    expect(incremental.lists).toBeUndefined()
    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(mockFetch).toHaveBeenCalledWith(
      QUICK_FIXES_URL,
      expect.objectContaining({ redirect: 'error', credentials: 'omit', cache: 'no-store' })
    )

    // Full update fetches all lists + pinned resources.json and fails on bad SHA-256
    mockFetch.mockClear()
    await expect(
      fetchFilterPayload(mockFetch, { full: true, hasBase: false, signal: new AbortController().signal })
    ).rejects.toThrow(/integrity check failed/)
    expect(mockFetch).toHaveBeenCalledTimes(2 + FILTER_LIST_URLS.length)
    expect(mockFetch.mock.calls.some(([u]) => u === PINNED_RESOURCES_URL)).toBe(true)
  })
})
