import { EventEmitter } from 'node:events'
import type { Session, WebContents } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type SitePermissionKind } from '../shared/settings'
import type { AdBlock } from './adblock'
import { PrivacyManager, permissionStorageKey, shouldFallbackToHttp } from './privacy'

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
    { id: 1, isDestroyed: () => false, getURL: () => 'https://a.com/' }, 'media', respond, { mediaTypes: ['video'], requestingUrl: 'https://a.com/' }))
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

describe('HTTPS-First certificate error handling', () => {
  it('never classifies TLS certificate errors as eligible for silent HTTP downgrade', () => {
    for (const certErr of [-200, -201, -202, -207, -210]) {
      expect(shouldFallbackToHttp(certErr), `cert error ${certErr}`).toBe(false)
    }
    for (const netErr of [-100, -101, -102, -107, -112, -113, -118]) {
      expect(shouldFallbackToHttp(netErr), `net error ${netErr}`).toBe(true)
    }
  })

  it('refuses to downgrade to plaintext HTTP on cert error, while falling back on connection refused (across follow-up https request)', () => {
    const settings = { ...DEFAULT_SETTINGS, httpsFirst: true, stripTrackingParams: false }
    const onBeforeRequest = vi.fn()
    const onCertError = vi.fn()
    const session = {
      cookies: { on: vi.fn() },
      webRequest: {
        onBeforeSendHeaders: vi.fn(),
        onBeforeRequest,
        onHeadersReceived: vi.fn(),
        onCompleted: vi.fn(),
        onErrorOccurred: vi.fn()
      },
      setPermissionCheckHandler: vi.fn(),
      setPermissionRequestHandler: vi.fn()
    } as unknown as Session
    const blocker = { add: vi.fn(), setIgnoreCheck: vi.fn() } as unknown as AdBlock
    const privacy = new PrivacyManager(blocker, () => settings, vi.fn(), () => null, 'native', onCertError)
    privacy.hookSession(session)

    const wc = Object.assign(new EventEmitter(), {
      id: 42,
      isDestroyed: () => false,
      setWebRTCIPHandlingPolicy: vi.fn(),
      loadURL: vi.fn().mockResolvedValue(undefined)
    })
    privacy.attachWebContents(wc as unknown as WebContents)

    const [, beforeRequest] = onBeforeRequest.mock.calls[0]
    const requestMain = (url: string) => {
      const cb = vi.fn()
      beforeRequest({ id: 1, url, resourceType: 'mainFrame', webContentsId: 42 }, cb)
      return cb.mock.calls[0][0]
    }

    // 1. Upgrade http://bank.example/ -> https://bank.example/ AND simulate Electron's follow-up https:// onBeforeRequest
    expect(requestMain('http://bank.example/')).toEqual({ redirectURL: 'https://bank.example/' })
    expect(requestMain('https://bank.example/')).toEqual({})
    // Cert authority invalid (-202): must NOT downgrade to HTTP, MUST pass originalHttpUrl to TLS overlay, and must NOT cache host
    wc.emit('did-fail-load', {}, -202, 'ERR_CERT_AUTHORITY_INVALID', 'https://bank.example/', true)
    expect(wc.loadURL).not.toHaveBeenCalled()
    expect(onCertError).toHaveBeenCalledWith(wc, {
      url: 'https://bank.example/',
      originalHttpUrl: 'http://bank.example/',
      errorCode: -202,
      errorDescription: 'ERR_CERT_AUTHORITY_INVALID'
    })
    expect(requestMain('http://bank.example/')).toEqual({ redirectURL: 'https://bank.example/' })

    // 2. Upgrade http://plain.example/ -> https://plain.example/ AND simulate Electron's follow-up https:// onBeforeRequest
    expect(requestMain('http://plain.example/')).toEqual({ redirectURL: 'https://plain.example/' })
    expect(requestMain('https://plain.example/')).toEqual({})
    // Connection refused (-102): MUST fall back to HTTP and cache host
    wc.emit('did-fail-load', {}, -102, 'ERR_CONNECTION_REFUSED', 'https://plain.example/', true)
    expect(wc.loadURL).toHaveBeenCalledWith('http://plain.example/')
    expect(requestMain('http://plain.example/')).toEqual({})
  })
})

describe('site permission hardening', () => {
  it('denies idle-detection and window-management and double-keys cross-origin iframes and isolated profiles', () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      sitePermissions: {
        'https://meet.example': { camera: 'allow' as const }
      }
    }
    const makeSession = () => ({
      cookies: { on: vi.fn() },
      webRequest: {
        onBeforeSendHeaders: vi.fn(),
        onBeforeRequest: vi.fn(),
        onHeadersReceived: vi.fn(),
        onCompleted: vi.fn(),
        onErrorOccurred: vi.fn()
      },
      setPermissionCheckHandler: vi.fn(),
      setPermissionRequestHandler: vi.fn()
    })
    const defaultSes = makeSession()
    const workSes = makeSession()
    const blocker = { add: vi.fn(), setIgnoreCheck: vi.fn() } as unknown as AdBlock
    const privacy = new PrivacyManager(blocker, () => settings, vi.fn(), () => null, 'native')
    privacy.hookSession(defaultSes as unknown as Session)
    privacy.hookSession(workSes as unknown as Session, 'persist:space-work')

    const defaultCheck = defaultSes.setPermissionCheckHandler.mock.calls[0][0]
    const workCheck = workSes.setPermissionCheckHandler.mock.calls[0][0]

    // idle-detection and window-management must be denied
    expect(defaultCheck(null, 'idle-detection', 'https://meet.example/', {})).toBe(false)
    expect(defaultCheck(null, 'window-management', 'https://meet.example/', {})).toBe(false)

    // Same-origin top-level grant in default profile succeeds
    expect(defaultCheck(null, 'media', 'https://meet.example/', { mediaType: 'video', embeddingOrigin: 'https://meet.example' })).toBe(true)
    // Cross-origin iframe embedded in evil.example must NOT inherit top-level meet.example grant
    expect(defaultCheck(null, 'media', 'https://meet.example/', { mediaType: 'video', embeddingOrigin: 'https://evil.example' })).toBe(false)
    // Iframe embedded in an opaque origin (file:, blob:, about:blank) must NOT inherit top-level grant
    expect(defaultCheck(null, 'media', 'https://meet.example/', { mediaType: 'video', embeddingOrigin: 'file:///tmp/page.html' })).toBe(false)
    expect(defaultCheck(null, 'media', 'https://meet.example/', { mediaType: 'video', embeddingOrigin: 'about:blank' })).toBe(false)
    // Isolated work profile must NOT inherit default profile grant
    expect(workCheck(null, 'media', 'https://meet.example/', { mediaType: 'video', embeddingOrigin: 'https://meet.example' })).toBe(false)

    expect(permissionStorageKey({ topOrigin: 'https://a.com', requestingOrigin: 'https://a.com' })).toBe('https://a.com')
    expect(permissionStorageKey({ topOrigin: 'https://a.com', requestingOrigin: 'https://b.com' })).toBe('https://a.com -> https://b.com')
    expect(permissionStorageKey({ topOrigin: 'https://a.com', requestingOrigin: 'https://a.com', partition: 'persist:space-work' })).toBe('persist:space-work|https://a.com')
  })

  it('intercepts ws://, wss://, and Service Worker (undefined webContentsId) requests for async agent SSRF checks', async () => {
    const onBeforeRequest = vi.fn()
    const ses = {
      cookies: { on: vi.fn() },
      webRequest: {
        onBeforeSendHeaders: vi.fn(),
        onBeforeRequest,
        onHeadersReceived: vi.fn(),
        onCompleted: vi.fn(),
        onErrorOccurred: vi.fn()
      },
      setPermissionCheckHandler: vi.fn(),
      setPermissionRequestHandler: vi.fn()
    } as unknown as Session
    const blocker = { add: vi.fn(), setIgnoreCheck: vi.fn(), matchRequest: vi.fn(() => ({ blocked: false })) } as unknown as AdBlock
    const privacy = new PrivacyManager(blocker, () => DEFAULT_SETTINGS, vi.fn(), () => null, 'native')
    privacy.setAgentHooks(
      () => false,
      () => {},
      async (reqSes, _wcId, url) => reqSes === ses && (url.includes('127.0.0.1') || url.includes('nip.io'))
    )
    privacy.hookSession(ses)

    const [filter, handler] = onBeforeRequest.mock.calls[0]
    expect(filter.urls).toContain('ws://*/*')
    expect(filter.urls).toContain('wss://*/*')

    const call = (details: object) =>
      new Promise<Record<string, unknown>>((resolve) => handler(details, resolve))

    // WebSocket to loopback is blocked
    expect(await call({ id: 1, url: 'ws://127.0.0.1:9222/json', resourceType: 'webSocket', webContentsId: 5 })).toEqual({ cancel: true })
    // Service Worker fetch (webContentsId === undefined) to DNS-rebinding host is blocked
    expect(await call({ id: 2, url: 'https://169.254.169.254.nip.io/latest', resourceType: 'other', webContentsId: undefined })).toEqual({ cancel: true })
    // Public WebSocket is allowed
    expect(await call({ id: 3, url: 'wss://echo.example.com/ws', resourceType: 'webSocket', webContentsId: 5 })).toEqual({})
  })

  it('appends adblock $csp directives as a separate header value without weakening the site CSP, and blocks UI file:// outside renderer dir', () => {
    const onBeforeRequest = vi.fn()
    const onHeadersReceived = vi.fn()
    const ses = {
      cookies: { on: vi.fn() },
      webRequest: {
        onBeforeSendHeaders: vi.fn(),
        onBeforeRequest,
        onHeadersReceived,
        onCompleted: vi.fn(),
        onErrorOccurred: vi.fn()
      },
      setPermissionCheckHandler: vi.fn(),
      setPermissionRequestHandler: vi.fn()
    } as unknown as Session
    const blocker = {
      add: vi.fn(),
      setIgnoreCheck: vi.fn(),
      getCspDirectives: vi.fn(() => "script-src 'self' 'unsafe-inline'")
    } as unknown as AdBlock
    const privacy = new PrivacyManager(blocker, () => ({ ...DEFAULT_SETTINGS, adBlock: true }), vi.fn(), () => null, 'native')
    privacy.setUiRendererDir('/nonexistent-cooper-renderer-dir')
    privacy.ignoreWebContents({ id: 99, once: vi.fn() } as unknown as WebContents)
    privacy.hookSession(ses)

    // 1. Adblock $csp appends a separate CSP header value so the site's stricter script-src is preserved.
    const [, onHeaders] = onHeadersReceived.mock.calls[0]
    const hdrCb = vi.fn()
    onHeaders(
      {
        url: 'https://site.example/',
        resourceType: 'mainFrame',
        webContentsId: 10,
        responseHeaders: { 'Content-Security-Policy': ["script-src 'none'"] }
      },
      hdrCb
    )
    expect(hdrCb).toHaveBeenCalledWith({
      responseHeaders: {
        'content-security-policy': ["script-src 'none'", "script-src 'self' 'unsafe-inline'"]
      }
    })

    // 2. Ignored UI WebContents cannot load arbitrary file:// or SMB share URLs outside renderer dir.
    const [, beforeReq] = onBeforeRequest.mock.calls[0]
    const fileCb = vi.fn()
    beforeReq({ id: 4, url: 'file://attacker/share/icon.png', resourceType: 'image', webContentsId: 99 }, fileCb)
    expect(fileCb).toHaveBeenCalledWith({ cancel: true })
  })
})

describe('local page folder limit', () => {
  it('follows the opened file, not the address a page gives itself', () => {
    const onBeforeRequest = vi.fn()
    const ses = {
      cookies: { on: vi.fn() },
      webRequest: {
        onBeforeSendHeaders: vi.fn(), onBeforeRequest, onHeadersReceived: vi.fn(), onCompleted: vi.fn(), onErrorOccurred: vi.fn()
      },
      setPermissionCheckHandler: vi.fn(),
      setPermissionRequestHandler: vi.fn()
    } as unknown as Session
    const blocker = { add: vi.fn(), setIgnoreCheck: vi.fn() } as unknown as AdBlock
    const privacy = new PrivacyManager(blocker, () => DEFAULT_SETTINGS, vi.fn(), () => null, 'native')
    privacy.hookSession(ses)
    let live = ''
    const wc = Object.assign(new EventEmitter(), {
      id: 7, getURL: () => live, isDestroyed: () => false, setWebRTCIPHandlingPolicy: vi.fn()
    })
    privacy.attachWebContents(wc as unknown as WebContents)
    const home = process.platform === 'win32' ? 'file:///C:/Users/me/' : 'file:///Users/me/'
    const [, beforeRequest] = onBeforeRequest.mock.calls[0]
    const blocked = (resourceType: string, file: string): boolean => {
      const callback = vi.fn()
      beforeRequest({ id: 1, url: home + file, resourceType, webContentsId: 7, webContents: wc, referrer: live }, callback)
      return callback.mock.calls[0][0].cancel
    }

    // Files can be asked for before Electron reports the page as open.
    expect(blocked('mainFrame', 'saved/page.html')).toBe(false)
    expect(blocked('image', 'saved/a.png')).toBe(false)
    live = home + 'saved/page.html'
    wc.emit('did-navigate', {}, live)

    live = home + 'Pictures/page.html'
    expect(blocked('image', 'Pictures/private.png')).toBe(true)
    expect(blocked('image', 'saved/a.png')).toBe(false)

    // Starting to open another file, or turning into a blob page, doesn't move the limit either.
    expect(blocked('mainFrame', 'Pictures/archive.zip')).toBe(false)
    expect(blocked('image', 'Pictures/private.png')).toBe(true)
    wc.emit('did-navigate', {}, 'blob:null/1')
    expect(blocked('mainFrame', 'Pictures/archive.zip')).toBe(false)
    expect(blocked('image', 'Pictures/private.png')).toBe(true)

    wc.emit('did-navigate', {}, home + 'Pictures/index.html')
    expect(blocked('image', 'Pictures/private.png')).toBe(false)
  })
})

describe('navigation initiator enforcement and fullscreen origin tracking', () => {
  it('rewrites Sec-Fetch-Site and withholds SameSite=Strict cookies on cross-site opens and redirects, then clears after completion', async () => {
    const onBeforeSendHeaders = vi.fn()
    const onCompleted = vi.fn()
    const cookiesGet = vi.fn(async () => [
      { name: 'dup', value: 'STRICT_VAL', sameSite: 'strict' },
      { name: 'strict_c', value: 'S1', sameSite: 'strict' },
      { name: 'lax_c', value: 'L1', sameSite: 'lax' },
      { name: 'dup', value: 'LAX_VAL', sameSite: 'lax' }
    ])
    const ses = {
      cookies: { on: vi.fn(), get: cookiesGet },
      webRequest: {
        onBeforeSendHeaders,
        onBeforeRequest: vi.fn(),
        onHeadersReceived: vi.fn(),
        onCompleted,
        onErrorOccurred: vi.fn()
      },
      setPermissionCheckHandler: vi.fn(),
      setPermissionRequestHandler: vi.fn()
    } as unknown as Session
    const blocker = { add: vi.fn(), setIgnoreCheck: vi.fn() } as unknown as AdBlock
    const settings = {
      ...DEFAULT_SETTINGS,
      globalPrivacyControl: false,
      trimReferrer: false,
      blockThirdPartyCookies: false,
      adBlock: false
    }
    const privacy = new PrivacyManager(blocker, () => settings, vi.fn(), () => null, 'native')
    privacy.hookSession(ses)

    const [, send] = onBeforeSendHeaders.mock.calls[0]
    const [, completed] = onCompleted.mock.calls[0]
    const invokeSend = (details: object) =>
      new Promise<{ requestHeaders?: Record<string, string> }>((resolve) => send(details, resolve))

    // Cross-site armed navigation: evil.example -> bank.example/redir -> bank.example/target
    privacy.setNavigationInitiator(55, 'https://evil.example/start', 'https://bank.example/redir')
    const hop1 = await invokeSend({
      id: 700,
      webContentsId: 55,
      resourceType: 'mainFrame',
      method: 'GET',
      url: 'https://bank.example/redir',
      requestHeaders: {
        'Sec-Fetch-Site': 'none',
        Cookie: 'dup=STRICT_VAL; strict_c=S1; lax_c=L1; dup=LAX_VAL'
      }
    })
    expect(hop1.requestHeaders?.['Sec-Fetch-Site']).toBe('cross-site')
    expect(hop1.requestHeaders?.Cookie).toBe('lax_c=L1; dup=LAX_VAL')

    // Redirect hop with same request id keeps withholding Strict
    const hop2 = await invokeSend({
      id: 700,
      webContentsId: 55,
      resourceType: 'mainFrame',
      method: 'GET',
      url: 'https://bank.example/target',
      requestHeaders: {
        'Sec-Fetch-Site': 'none',
        Cookie: 'dup=STRICT_VAL; strict_c=S1; lax_c=L1; dup=LAX_VAL'
      }
    })
    expect(hop2.requestHeaders?.['Sec-Fetch-Site']).toBe('cross-site')
    expect(hop2.requestHeaders?.Cookie).toBe('lax_c=L1; dup=LAX_VAL')

    // Complete request 700 -> subsequent reload (request 701) is untouched
    completed({ id: 700, webContentsId: 55, resourceType: 'mainFrame' })
    const reload = await invokeSend({
      id: 701,
      webContentsId: 55,
      resourceType: 'mainFrame',
      method: 'GET',
      url: 'https://bank.example/target',
      requestHeaders: {
        'Sec-Fetch-Site': 'none',
        Cookie: 'dup=STRICT_VAL; strict_c=S1; lax_c=L1; dup=LAX_VAL'
      }
    })
    expect(reload).toEqual({})

    // Same-site armed navigation keeps Strict cookies and sets Sec-Fetch-Site: same-site
    privacy.setNavigationInitiator(55, 'https://sub.bank.example/page', 'https://bank.example/target')
    const sameSite = await invokeSend({
      id: 702,
      webContentsId: 55,
      resourceType: 'mainFrame',
      method: 'GET',
      url: 'https://bank.example/target',
      requestHeaders: {
        'Sec-Fetch-Site': 'none',
        Cookie: 'dup=STRICT_VAL; strict_c=S1; lax_c=L1; dup=LAX_VAL'
      }
    })
    expect(sameSite.requestHeaders?.['Sec-Fetch-Site']).toBe('same-site')
    expect(sameSite.requestHeaders?.Cookie).toBe('dup=STRICT_VAL; strict_c=S1; lax_c=L1; dup=LAX_VAL')
  })

  it('records and consumes the fullscreen-requesting frame URL from permission requests', () => {
    const setPermissionRequestHandler = vi.fn()
    const ses = {
      cookies: { on: vi.fn() },
      webRequest: {
        onBeforeSendHeaders: vi.fn(),
        onBeforeRequest: vi.fn(),
        onHeadersReceived: vi.fn(),
        onCompleted: vi.fn(),
        onErrorOccurred: vi.fn()
      },
      setPermissionCheckHandler: vi.fn(),
      setPermissionRequestHandler
    } as unknown as Session
    const blocker = { add: vi.fn(), setIgnoreCheck: vi.fn() } as unknown as AdBlock
    const privacy = new PrivacyManager(blocker, () => DEFAULT_SETTINGS, vi.fn(), () => null, 'native')
    privacy.hookSession(ses)

    const respond = vi.fn()
    setPermissionRequestHandler.mock.calls[0][0](
      { id: 12, isDestroyed: () => false, getURL: () => 'https://parent.example/' },
      'fullscreen',
      respond,
      { requestingUrl: 'https://player.video.example/embed', isMainFrame: false }
    )
    expect(respond).toHaveBeenCalledWith(true)
    expect(privacy.consumeFullscreenRequestUrl(12)).toBe('https://player.video.example/embed')
    expect(privacy.consumeFullscreenRequestUrl(12)).toBeUndefined()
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
    const state = (url: string, kind: SitePermissionKind, top = url, ses = session) => privacy.permissionState(ses, top, url, kind)
    return { privacy, session, check, state }
  }

  it('reports prompt for undecided sites, granted for allow, and denied for deny', () => {
    const { state } = setup({
      sitePermissions: {
        'https://web.whatsapp.com': { microphone: 'allow', camera: 'deny' }
      }
    })
    expect(state('https://web.whatsapp.com', 'geolocation')).toBe('prompt')
    expect(state('https://example.com/path?a=1', 'microphone')).toBe('prompt')
    expect(state('https://web.whatsapp.com', 'microphone')).toBe('granted')
    expect(state('https://web.whatsapp.com', 'camera')).toBe('denied')
  })

  it('reports denied for invalid or non-http(s) origins', () => {
    const { state } = setup({
      sitePermissions: { 'https://example.com': { microphone: 'allow' } }
    })
    for (const bad of ['', 'not-a-url', 'file:///tmp/index.html', 'about:blank', 'chrome://settings']) {
      expect(state(bad, 'microphone')).toBe('denied')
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

  it('keeps embedded sites and separate profiles apart', () => {
    const { privacy, session, state } = setup({
      sitePermissions: {
        'https://meet.example': { microphone: 'allow' },
        'https://docs.example -> https://meet.example': { microphone: 'deny' },
        'persist:space-work|https://meet.example': { microphone: 'deny' }
      }
    })
    expect(state('https://meet.example/room', 'microphone')).toBe('granted')
    expect(state('https://meet.example/room', 'microphone', 'https://docs.example/a')).toBe('denied')
    expect(state('https://meet.example/room', 'microphone', 'https://other.example/')).toBe('prompt')
    const work = { ...session } as Session
    privacy.hookSession(work, 'persist:space-work')
    expect(state('https://meet.example/room', 'microphone', undefined, work)).toBe('denied')
    expect(privacy.permissionKey(work, 'https://meet.example/a', 'https://meet.example/a')).toBe('persist:space-work|https://meet.example')
  })
})
