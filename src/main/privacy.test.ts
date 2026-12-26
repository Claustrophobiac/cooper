import type { Session } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../shared/settings'
import type { AdBlock } from './adblock'
import { PrivacyManager } from './privacy'

const electron = vi.hoisted(() => ({
  dialog: { showMessageBox: vi.fn() },
  app: { getApplicationNameForProtocol: vi.fn(() => 'Zoom') }
}))
vi.mock('electron', () => electron)

describe('Google Accounts request identity', () => {
  it.each([0, 1, 2, 3, 4, 5, 6, 7])('preserves privacy settings (mask %i)', mask => {
    const settings = {
      ...DEFAULT_SETTINGS,
      globalPrivacyControl: Boolean(mask & 1),
      trimReferrer: Boolean(mask & 2),
      blockThirdPartyCookies: Boolean(mask & 4)
    }
    const onBeforeSendHeaders = vi.fn()
    const session = {
      cookies: { on: vi.fn() },
      webRequest: {
        onBeforeSendHeaders, onBeforeRequest: vi.fn(), onHeadersReceived: vi.fn(),
        onCompleted: vi.fn(), onErrorOccurred: vi.fn()
      },
      setPermissionCheckHandler: vi.fn(),
      setPermissionRequestHandler: vi.fn()
    } as unknown as Session
    const blocker = { add: vi.fn(), setIgnoreCheck: vi.fn() } as unknown as AdBlock
    new PrivacyManager(blocker, () => settings, vi.fn(), () => null, 'native').hookSession(session)
    const [filter, send] = onBeforeSendHeaders.mock.calls[0]
    expect(filter.urls).toEqual(['http://*/*', 'https://*/*'])

    for (const [url, expected] of [
      ['https://accounts.google.com/v3/signin/identifier', 'native'],
      ['https://accounts.google.com/o/oauth2/auth', 'native'],
      ['http://accounts.google.com/', 'default'],
      ['https://accounts.google.com.evil.test/', 'default'],
      ['https://accounts.google.com@example.org/', 'default'],
      ['https://www.google.com/', 'default'],
      ['https://www.artstation.com/', 'default'],
      ['https://www.sahibinden.com/', 'default'],
      ['https://web.whatsapp.com/', 'default']
    ]) {
      for (const key of ['User-Agent', 'user-agent', 'USER-AGENT']) {
        const requestHeaders = { [key]: 'default' }
        const callback = vi.fn()
        send({ url, resourceType: 'mainFrame', requestHeaders }, callback)
        const headers = callback.mock.calls[0][0].requestHeaders ?? requestHeaders
        expect(headers).toEqual({
          [key]: expected,
          ...(settings.globalPrivacyControl ? { 'Sec-GPC': '1', DNT: '1' } : {})
        })
      }
    }
  })
})

it("sends no cookies with Cooper's own icon requests, and keeps none", () => {
  const settings = { ...DEFAULT_SETTINGS, globalPrivacyControl: false, trimReferrer: false, blockThirdPartyCookies: false }
  const onBeforeSendHeaders = vi.fn(), onHeadersReceived = vi.fn()
  const session = {
    cookies: { on: vi.fn() },
    webRequest: { onBeforeSendHeaders, onHeadersReceived, onBeforeRequest: vi.fn(), onCompleted: vi.fn(), onErrorOccurred: vi.fn() },
    setPermissionCheckHandler: vi.fn(), setPermissionRequestHandler: vi.fn()
  } as unknown as Session
  const blocker = { add: vi.fn(), setIgnoreCheck: vi.fn() } as unknown as AdBlock
  const privacy = new PrivacyManager(blocker, () => settings, vi.fn(), () => null, 'native')
  privacy.hookSession(session)
  privacy.ignoreWebContents({ id: 7, once: vi.fn(), on: vi.fn() } as unknown as Electron.WebContents)
  const [, send] = onBeforeSendHeaders.mock.calls[0]
  const [filter, receive] = onHeadersReceived.mock.calls[0]
  expect(filter.types).toContain('image')
  const run = (hook: typeof send, details: object) => { const done = vi.fn(); hook(details, done); return done.mock.calls[0][0] }
  const icon = { url: 'https://a.com/favicon.ico', resourceType: 'image' }
  expect(run(send, { ...icon, webContentsId: 7, requestHeaders: { Cookie: 'login=1', Accept: 'x' } })).toEqual({ requestHeaders: { Accept: 'x' } })
  expect(run(receive, { ...icon, webContentsId: 7, responseHeaders: { 'set-cookie': ['a=1'], Age: ['1'] } })).toEqual({ responseHeaders: { Age: ['1'] } })
  // Pages keep theirs.
  expect(run(send, { ...icon, webContentsId: 8, requestHeaders: { Cookie: 'login=1' } })).toEqual({})
  expect(run(receive, { ...icon, webContentsId: 8, responseHeaders: { 'set-cookie': ['a=1'] } })).toEqual({})
})

it('asks about the camera with Block as the default', async () => {
  electron.dialog.showMessageBox.mockReset().mockResolvedValue({ response: 1 })
  const setPermissionRequestHandler = vi.fn()
  const session = {
    cookies: { on: vi.fn() },
    webRequest: { onBeforeSendHeaders: vi.fn(), onHeadersReceived: vi.fn(), onBeforeRequest: vi.fn(), onCompleted: vi.fn(), onErrorOccurred: vi.fn() },
    setPermissionCheckHandler: vi.fn(), setPermissionRequestHandler
  } as unknown as Session
  const blocker = { add: vi.fn(), setIgnoreCheck: vi.fn() } as unknown as AdBlock
  new PrivacyManager(blocker, () => DEFAULT_SETTINGS, vi.fn(), () => null, 'native').hookSession(session)
  const allowed = await new Promise(respond => setPermissionRequestHandler.mock.calls[0][0](
    { id: 1, getURL: () => 'https://a.com/' }, 'media', respond, { mediaTypes: ['video'], requestingUrl: 'https://a.com/' }))
  expect(allowed).toBe(false)
  const options = electron.dialog.showMessageBox.mock.calls[0].at(-1)
  expect(options.buttons[options.defaultId]).toBe('Block')
  electron.dialog.showMessageBox.mockReset()
})

describe('links to other apps', () => {
  function ask() {
    const setPermissionRequestHandler = vi.fn()
    const session = {
      webRequest: {
        onBeforeSendHeaders: vi.fn(), onBeforeRequest: vi.fn(), onHeadersReceived: vi.fn(),
        onCompleted: vi.fn(), onErrorOccurred: vi.fn()
      },
      cookies: { on: vi.fn() }, setPermissionCheckHandler: vi.fn(), setPermissionRequestHandler
    } as unknown as Session
    const blocker = { add: vi.fn(), setIgnoreCheck: vi.fn() } as unknown as AdBlock
    new PrivacyManager(blocker, () => DEFAULT_SETTINGS, vi.fn(), () => null, 'native').hookSession(session)
    const wc = { id: 1 }
    return () => new Promise<boolean>(respond => setPermissionRequestHandler.mock.calls[0][0](
      wc, 'openExternal', respond, { externalURL: 'zoommtg://join', requestingUrl: 'https://zoom.us/j/1' }))
  }

  it('opens the app only after the person agrees', async () => {
    const request = ask()
    electron.dialog.showMessageBox.mockResolvedValue({ response: 0 })
    expect(await request()).toBe(true)
    expect(await request()).toBe(true)
    expect(electron.dialog.showMessageBox).toHaveBeenCalledTimes(2)
  })

  it('stops a page asking again right after Cancel', async () => {
    const request = ask()
    electron.dialog.showMessageBox.mockReset().mockResolvedValue({ response: 1 })
    expect(await request()).toBe(false)
    expect(await request()).toBe(false)
    expect(electron.dialog.showMessageBox).toHaveBeenCalledTimes(1)
  })

  it('refuses when no app handles the link', async () => {
    electron.app.getApplicationNameForProtocol.mockReturnValueOnce('')
    electron.dialog.showMessageBox.mockReset()
    expect(await ask()()).toBe(false)
    expect(electron.dialog.showMessageBox).not.toHaveBeenCalled()
  })
})

describe('site permission state', () => {
  function setup(overrides: Partial<typeof DEFAULT_SETTINGS> = {}) {
    const settings = { ...DEFAULT_SETTINGS, ...overrides }
    const setPermissionCheckHandler = vi.fn()
    const session = {
      cookies: { on: vi.fn() },
      webRequest: {
        onBeforeSendHeaders: vi.fn(),
        onBeforeRequest: vi.fn(),
        onHeadersReceived: vi.fn(),
        onCompleted: vi.fn(),
        onErrorOccurred: vi.fn()
      },
      setPermissionCheckHandler,
      setPermissionRequestHandler: vi.fn()
    } as unknown as Session
    const blocker = { add: vi.fn(), setIgnoreCheck: vi.fn() } as unknown as AdBlock
    const privacy = new PrivacyManager(blocker, () => settings, vi.fn(), () => null, 'native')
    privacy.hookSession(session)
    const check = setPermissionCheckHandler.mock.calls[0][0] as (
      wc: unknown,
      permission: string,
      origin: string,
      details?: { mediaType?: string }
    ) => boolean
    return { privacy, check }
  }

  it('reports prompt for undecided sites, granted for allow, and denied for deny', () => {
    const { privacy } = setup({
      sitePermissions: {
        'https://web.whatsapp.com': { microphone: 'allow', camera: 'deny' }
      }
    })
    expect(privacy.permissionState('https://web.whatsapp.com', 'geolocation')).toBe('prompt')
    expect(privacy.permissionState('https://example.com/path?a=1', 'microphone')).toBe('prompt')
    expect(privacy.permissionState('https://web.whatsapp.com', 'microphone')).toBe('granted')
    expect(privacy.permissionState('https://web.whatsapp.com', 'camera')).toBe('denied')
  })

  it('reports denied for invalid or non-http(s) origins', () => {
    const { privacy } = setup({
      sitePermissions: { 'https://example.com': { microphone: 'allow' } }
    })
    for (const bad of ['', 'not-a-url', 'file:///tmp/index.html', 'about:blank', 'chrome://settings']) {
      expect(privacy.permissionState(bad, 'microphone')).toBe('denied')
    }
  })

  it('keeps the synchronous check handler false for undecided sites', () => {
    const { check } = setup({
      sitePermissions: {
        'https://allowed.example': { microphone: 'allow' },
        'https://denied.example': { microphone: 'deny' }
      }
    })
    expect(check(null, 'media', 'https://undecided.example', { mediaType: 'audio' })).toBe(false)
    expect(check(null, 'geolocation', 'https://undecided.example')).toBe(false)
    expect(check(null, 'media', 'https://allowed.example', { mediaType: 'audio' })).toBe(true)
    expect(check(null, 'media', 'https://denied.example', { mediaType: 'audio' })).toBe(false)
  })
})
