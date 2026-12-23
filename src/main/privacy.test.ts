import type { Session } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../shared/settings'
import type { AdBlock } from './adblock'
import { PrivacyManager } from './privacy'

vi.mock('electron', () => ({ dialog: {} }))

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
    expect(filter.urls).toEqual(mask ? ['http://*/*', 'https://*/*'] : ['https://accounts.google.com/*'])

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
