import type { ElectronChromeExtensions } from 'electron-chrome-extensions'
import type { WebContents } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { coversUrl, describeAccess, guardExtensionApis, mayOpenExtensionPage } from './extension-guard'

const A = 'a'.repeat(32)
const B = 'b'.repeat(32)
const BANK = { id: 1, url: 'https://bank.com/me', title: 'Balance', status: 'complete' }
const cookie = (domain: string, secure = true) => ({ name: 's', value: 'v', domain, path: '/', secure })

function setup(permissions: string[] = [], origins: string[] = []) {
  const run = vi.fn(async (_event: unknown, _id: unknown, _name: string, ..._args: unknown[]): Promise<unknown> => undefined)
  const sent = vi.fn()
  const listeners = new Map<string, unknown[]>()
  const page = { id: 1, getURL: () => BANK.url }
  const router = {
    listeners,
    onExtensionMessage: run,
    addListener: (listener: unknown, _id: string, name: string) => { listeners.set(name, [...(listeners.get(name) ?? []), listener]) },
    sendEvent: sent
  }
  const guard = guardExtensionApis({
    ctx: { router, session: { extensions: { on: vi.fn() } }, store: { getTabById: () => page, getActiveTabOfCurrentWindow: () => page } },
    api: { permissions: { permissionMap: new Map([[A, { permissions, origins }], [B, { permissions: ['nativeMessaging', 'cookies', 'tabs'], origins: ['<all_urls>'] }]]) } }
  } as unknown as ElectronChromeExtensions)
  const from = (id: string) => ({ type: 'frame', senderFrame: { origin: 'chrome-extension://' + id } })
  return {
    run, sent, router, guard, page: page as unknown as WebContents,
    call: (name: string, ...args: unknown[]) => router.onExtensionMessage(from(A), A, name, ...args),
    raw: router.onExtensionMessage as (event: unknown, id: string | undefined, name: string, ...args: unknown[]) => Promise<unknown>,
    from
  }
}

describe('coversUrl', () => {
  it.each([
    ['<all_urls>', 'http://a.com/', true], ['<all_urls>', 'file:///etc/hosts', false],
    ['*://*/*', 'https://a.com/x', true], ['https://*/*', 'http://a.com/', false],
    ['https://a.com/only', 'https://a.com/other', true], ['https://a.com/*', 'https://b.a.com/', false],
    ['https://*.a.com/*', 'https://a.com/', true], ['https://*.a.com/*', 'https://b.a.com/', true],
    ['https://*.a.com/*', 'https://evila.com/', false], ['https://a.com/*', 'https://a.com.evil.com/', false],
    ['http://localhost:3000/*', 'http://localhost:3000/', true], ['http://localhost:3000/*', 'http://localhost:4000/', false],
    ['cookies', 'https://cookies/', false]
  ])('%s and %s', (pattern, url, expected) => {
    expect(coversUrl([pattern], url)).toBe(expected)
  })
})

describe('extension identity', () => {
  it('refuses to act as another extension', async () => {
    const { raw, from, run } = setup()
    await expect(raw(from(A), B, 'cookies.getAll', {})).rejects.toThrow('wrong extension')
    await expect(raw(from(A), undefined, 'tabs.query', {})).rejects.toThrow('wrong extension')
    await expect(raw({ type: 'service-worker', serviceWorker: { scope: `chrome-extension://${A}/` } }, B, 'tabs.query')).rejects.toThrow()
    await expect(raw({ type: 'frame', senderFrame: { origin: 'https://evil.com' } }, A, 'tabs.query')).rejects.toThrow()
    await expect(raw({ type: 'frame', senderFrame: null }, A, 'tabs.query')).rejects.toThrow()
    expect(run).not.toHaveBeenCalled()
  })

  it('accepts a worker as itself and keeps the toolbar for Cooper', async () => {
    const { raw, from, run } = setup()
    await raw({ type: 'service-worker', serviceWorker: { scope: `chrome-extension://${A}/` } }, A, 'tabs.create', {})
    await raw({ type: 'frame', senderFrame: { origin: 'file://' } }, undefined, 'browserAction.getState')
    expect(run).toHaveBeenCalledTimes(2)
    await expect(raw(from(A), A, 'browserAction.activate', { eventType: 'click', extensionId: A })).rejects.toThrow()
  })
})

describe('cookies', () => {
  it('needs the permission', async () => {
    for (const call of ['get', 'getAll', 'set', 'remove', 'getAllCookieStores']) {
      await expect(setup([], ['<all_urls>']).call('cookies.' + call, { url: BANK.url })).rejects.toThrow('permission')
    }
  })

  it('only covers sites the extension may open', async () => {
    const { call, run } = setup(['cookies'], ['https://*.shop.com/*'])
    for (const name of ['cookies.get', 'cookies.set', 'cookies.remove']) {
      for (const details of [{ url: BANK.url }, {}, { url: ['https://shop.com/'] }]) {
        await expect(call(name, details), name).rejects.toThrow('no access')
      }
      await expect(call(name, 'x', { url: 'https://shop.com/' }), name).rejects.toThrow('no access')
    }
    expect(run).not.toHaveBeenCalled()
    run.mockResolvedValue([cookie('.shop.com'), cookie('bank.com')])
    expect(await call('cookies.getAll', {})).toEqual([cookie('.shop.com')])
    expect(await call('cookies.getAll', { url: ['https://shop.com/'] })).toEqual([cookie('.shop.com')])
  })
})

describe('tabs', () => {
  it('hides addresses and titles without access', async () => {
    const { call, run } = setup()
    run.mockResolvedValue([BANK])
    expect(await call('tabs.query', {})).toEqual([{ id: 1, status: 'complete' }])
    expect(await call('tabs.query', { url: 'https://bank.com/*' })).toEqual([])
    expect(await call('tabs.query', { title: 'Balance' })).toEqual([])
    run.mockResolvedValue({ id: 9, tabs: [BANK] })
    expect(await call('windows.getCurrent')).toEqual({ id: 9, tabs: [{ id: 1, status: 'complete' }] })
    expect(BANK.url).toBe('https://bank.com/me')
  })

  it('shows them with the tabs permission or access to the site', async () => {
    for (const args of [[['tabs']], [[], ['https://bank.com/*']]] as [string[], string[]?][]) {
      const { call, run } = setup(...args)
      run.mockResolvedValue([BANK])
      expect(await call('tabs.query', { url: 'https://bank.com/*' })).toEqual([BANK])
    }
  })

  it('shows an activeTab extension the tab it was used on, until that tab leaves the site', async () => {
    const { call, raw, run } = setup(['activeTab'])
    run.mockResolvedValue([BANK])
    expect(await call('tabs.query', {})).toEqual([{ id: 1, status: 'complete' }])
    await raw({ type: 'frame', senderFrame: { origin: 'file://' } }, undefined, 'browserAction.activate', { eventType: 'click', extensionId: A, tabId: 1 })
    expect(await call('tabs.query', {})).toEqual([BANK])
    run.mockResolvedValue([{ id: 1, url: 'https://other.com/' }])
    expect(await call('tabs.query', {})).toEqual([{ id: 1 }])
  })

  it('refuses styles on other sites and local files', async () => {
    const { call, run } = setup()
    await expect(call('tabs.insertCSS', 1, { code: '*{}' })).rejects.toThrow('no access')
    for (const url of ['file:///etc/hosts', ' FILE:///etc/hosts', 'view-source:file:///etc/hosts', ['file:///etc/hosts']]) {
      await expect(call('tabs.create', { url })).rejects.toThrow('local files')
      await expect(call('tabs.update', 1, { url })).rejects.toThrow('local files')
      await expect(call('windows.create', { url })).rejects.toThrow('local files')
    }
    await expect(call('browserAction.setPopup', { popup: 'file:///etc/hosts' })).rejects.toThrow('local files')
    expect(run).not.toHaveBeenCalled()
    await call('tabs.create', { url: 'options.html' })
    expect(run).toHaveBeenCalledOnce()
  })
})

describe('native apps', () => {
  it.each(['../../tmp/host', '/tmp/host', 'com.app\\x', 'com..app', '.com', '', null, ['com.app']])('refuses the name %j', async name => {
    const { call, run } = setup(['nativeMessaging'])
    await expect(call('runtime.sendNativeMessage', name, {})).rejects.toThrow('invalid app name')
    await expect(call('runtime.connectNative', 'id', name)).rejects.toThrow('invalid app name')
    expect(run).not.toHaveBeenCalled()
  })

  it('allows a real one', async () => {
    const { call, run } = setup(['nativeMessaging'])
    await call('runtime.connectNative', 'id', 'com.1password.1password')
    expect(run).toHaveBeenCalledOnce()
  })
})

describe('events', () => {
  const host = (id: string) => ({ isDestroyed: () => false, mainFrame: { origin: 'chrome-extension://' + id } })
  function hear(name: string, permissions: string[], origins: string[], ...args: unknown[]) {
    const { router, sent } = setup(permissions, origins)
    const listener = { type: 'frame', extensionId: A, host: host(A) }
    router.addListener(listener, A, name)
    ;(router.sendEvent as (...a: unknown[]) => void)(undefined, name, ...args)
    return sent.mock.calls.map(([, , ...rest]) => rest)
  }

  it('tells each extension only what it may know', () => {
    const change = { cookie: cookie('bank.com'), removed: false }
    expect(hear('cookies.onChanged', [], [], change)).toEqual([])
    expect(hear('cookies.onChanged', ['cookies'], ['https://shop.com/*'], change)).toEqual([])
    expect(hear('cookies.onChanged', ['cookies'], ['https://bank.com/*'], change)).toEqual([[change]])
    expect(hear('webNavigation.onCommitted', [], [], { url: BANK.url })).toEqual([])
    expect(hear('tabs.onUpdated', [], [], 1, { url: BANK.url }, BANK)).toEqual([])
    expect(hear('tabs.onUpdated', [], [], 1, { status: 'complete', title: 'Balance' }, BANK))
      .toEqual([[1, { status: 'complete' }, { id: 1, status: 'complete' }]])
    expect(hear('tabs.onUpdated', ['tabs'], [], 1, { url: BANK.url }, BANK)).toEqual([[1, { url: BANK.url }, BANK]])
    expect(hear('tabs.onRemoved', [], [], 1, { windowId: 2 })).toEqual([[1, { windowId: 2 }]])
  })

  it('ignores listeners registered under another ID', () => {
    const { router } = setup()
    router.addListener({ type: 'frame', extensionId: B, host: host(A) }, B, 'cookies.onChanged')
    expect(router.listeners.size).toBe(0)
  })
})

it('stops loudly if the library changes', () => {
  expect(() => guardExtensionApis({ ctx: { router: {} }, api: { permissions: {} } } as unknown as ElectronChromeExtensions)).toThrow('update extension-guard')
})

describe('mayOpenExtensionPage', () => {
  const site = 'https://a.com/x'
  const page = (path: string) => `chrome-extension://${A}/${path}`
  const v3 = (entry: object) => ({ web_accessible_resources: [entry] })
  it.each([
    ['nothing offered', {}, site, 'options.html', false],
    ['its own page', {}, page('popup.html'), 'options.html', true],
    ['V2 file', { web_accessible_resources: ['app.html'] }, site, 'app.html?x=1#y', true],
    ['V2 other file', { web_accessible_resources: ['app.html'] }, site, 'options.html', false],
    ['V2 dot is literal', { web_accessible_resources: ['app.html'] }, site, 'appxhtml', false],
    ['V2 folder', { web_accessible_resources: ['/pages/*'] }, site, 'pages/a/b.html', true],
    ['V2 climbing out of the folder', { web_accessible_resources: ['/pages/*'] }, site, 'pages/../options.html', false],
    ['V3 matching site', v3({ resources: ['*.html'], matches: ['https://a.com/*'] }), site, 'app.html', true],
    ['V3 other site', v3({ resources: ['*.html'], matches: ['https://b.com/*'] }), site, 'app.html', false],
    ['V3 named extension', v3({ resources: ['*'], extension_ids: [B] }), `chrome-extension://${B}/x.html`, 'app.html', true],
    ['V3 unnamed extension', v3({ resources: ['*'], matches: ['<all_urls>'] }), `chrome-extension://${B}/x.html`, 'app.html', false],
    ['malformed', { web_accessible_resources: [null, 3, { resources: 'x' }] }, site, 'app.html', false]
  ])('%s', (_name, manifest, from, path, expected) => {
    expect(mayOpenExtensionPage(manifest, A, from, page(path))).toBe(expected)
  })
})

describe('describeAccess', () => {
  it.each([
    [{ permissions: ['storage'], host_permissions: ['<all_urls>'] }, 'It can read and change everything on every website you visit.\n\nIt can use: storage'],
    [{ content_scripts: [{ matches: ['*://*/*'] }] }, 'It can read and change everything on every website you visit.'],
    [{ permissions: ['tabs', 'https://*.a.com/*'], content_scripts: [{ matches: ['http://a.com/x', 'https://b.com/*'] }] }, 'It can read and change your data on a.com, b.com.\n\nIt can use: tabs'],
    [{ host_permissions: [1, 2, 3, 4, 5, 6, 7].map(n => `https://s${n}.com/*`) }, 'It can read and change your data on s1.com, s2.com, s3.com, s4.com, s5.com and 2 more.'],
    [{ permissions: ['chrome://favicon/'] }, 'It can use: chrome://favicon/'],
    [{}, undefined]
  ])('%j', (manifest, text) => expect(describeAccess(manifest)).toBe(text))
})
