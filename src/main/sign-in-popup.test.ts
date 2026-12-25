import { describe, expect, it, vi } from 'vitest'
import { inboxTarget, popupPolicy, signInRequest, sheetBounds } from './sign-in-popup'
import { HARDENED_POPUP_WINDOW_OPTIONS } from './url-policy'
import { EventEmitter } from 'node:events'

vi.mock('electron', () => ({}))

const source = 'https://mail.google.com/mail/u/0/#inbox/thread'
const inbox = 'https://mail.google.com/mail/u/1/'
const google = 'https://accounts.google.com/AddSession'

describe('sign-in popups', () => {
  it.each([google, 'https://login.live.com/', 'https://login.microsoftonline.com/common/',
    'https://appleid.apple.com/auth/authorize', 'https://github.com/login/oauth/authorize',
    'https://company.okta.com/', 'https://custom.example/'])('recognizes %s', url => {
    expect(signInRequest(url, ['custom.example'])).toBe(true)
  })

  it.each(['https://checkout.stripe.com/', 'https://paypal.com/signin', 'https://example.com/payment',
    'https://www.google.com/recaptcha/api', 'https://example.com/'])('leaves %s alone', url => {
    expect(signInRequest(url, [])).toBe(false)
  })

  it('only hands off account inboxes between Gmail pages', () => {
    expect(inboxTarget(source, inbox + '?pli=1#inbox')).toBe(inbox + '#inbox')
    expect(inboxTarget(source, 'https://mail.google.com/mail/?authuser=1')).toBe(inbox)
    expect(inboxTarget('https://example.com/', inbox)).toBeNull()
    for (const url of [inbox + '#inbox/message', inbox + '?view=cm', inbox + '?code=secret',
      inbox.replace('.com', '.com.example.org'), inbox.replace('https:', 'http:')]) {
      expect(inboxTarget(source, url)).toBeNull()
    }
  })

  it('keeps Outlook account changes within the same service', () => {
    const base = 'https://outlook.live.com/mail/'
    expect(inboxTarget(base + '0/inbox', base + '1/')).toBe(base + '1/inbox')
    expect(inboxTarget(source, base + '1/')).toBeNull()
    expect(inboxTarget(base + '0/inbox', base + '1/inbox/id/abc')).toBeNull()
  })

  it('centers within the page, independently of the sidebar', () => {
    const r = { x: 250, y: 6, width: 880, height: 800 }
    expect(sheetBounds(r, false)).toEqual({ x: 200, y: 60, width: 480, height: 680 })
    expect(sheetBounds(r, true)).toEqual({ x: 48, y: 52, width: 784, height: 712 })
    expect(sheetBounds({ ...r, width: 360 }, false).width).toBe(328)
  })

  it('respects explicit native mode, POST, account switching and background tabs', () => {
    const account = vi.fn()
    let native = false
    const opener = Object.assign(new EventEmitter(), { getURL: () => source })
    const policy = popupPolicy(opener as unknown as Electron.WebContents, {
      shell: vi.fn(), theme: vi.fn(), paint: vi.fn(), backdrop: vi.fn(), snapshot: vi.fn(),
      extensions: { addTab: vi.fn(), selectTab: vi.fn(), mayOpen: () => true },
      account, parent: {} as Electron.BaseWindow, attach: vi.fn(), changed: vi.fn(),
      native: () => native, hosts: () => [], path: vi.fn()
    })
    const request = (url: string, disposition = 'new-window', postBody?: object) =>
      policy({ url, disposition, postBody } as Electron.HandlerDetails)
    expect(request(google)?.createWindow).toBeTypeOf('function')
    expect(request(google, 'background-tab')).toBeUndefined()
    expect(request(inbox, 'new-window', {})).toEqual({
      action: 'allow',
      overrideBrowserWindowOptions: HARDENED_POPUP_WINDOW_OPTIONS
    })
    expect(request('file:///etc/passwd', 'new-window', {})).toEqual({ action: 'deny' })
    expect(request('javascript:alert(1)', 'new-window', {})).toEqual({ action: 'deny' })
    expect(account).not.toHaveBeenCalled()
    expect(request(inbox)).toEqual({ action: 'deny' })
    expect(account).toHaveBeenCalledWith(inbox)
    native = true
    expect(request(google)).toEqual({
      action: 'allow',
      overrideBrowserWindowOptions: HARDENED_POPUP_WINDOW_OPTIONS
    })
  })

  it.each(['file:///Users/me/page.html', 'blob:file:///7c1d', 'about:blank'])('never gives a local page a popup it controls (%s)', address => {
    const path = vi.fn()
    const opener = { getURL: () => address, mainFrame: { origin: 'file://' } }
    const policy = popupPolicy(opener as unknown as Electron.WebContents,
      { path, native: () => true, hosts: () => [], extensions: { mayOpen: () => true } } as unknown as Parameters<typeof popupPolicy>[1])
    const request = (url: string, disposition = 'new-window', postBody?: object) =>
      policy({ url, disposition, postBody } as Electron.HandlerDetails)
    expect(request('about:blank')).toEqual({ action: 'deny' })
    expect(request('about:blank', 'foreground-tab', {})).toEqual({ action: 'deny' })
    expect(path).not.toHaveBeenCalled()
    expect(request(google)).toEqual({ action: 'deny' })
    expect(path).toHaveBeenCalledWith(google)
    expect(request(google, 'foreground-tab')).toBeUndefined()
  })

  it('refuses pages an extension keeps private', () => {
    const mayOpen = vi.fn(() => false)
    const policy = popupPolicy({ getURL: () => source } as unknown as Electron.WebContents,
      { native: () => true, hosts: () => [], extensions: { mayOpen } } as unknown as Parameters<typeof popupPolicy>[1])
    const url = 'chrome-extension://' + 'a'.repeat(32) + '/options.html'
    expect(policy({ url, disposition: 'foreground-tab' } as Electron.HandlerDetails)).toEqual({ action: 'deny' })
    expect(mayOpen).toHaveBeenCalledWith(expect.anything(), url)
  })
})
