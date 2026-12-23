import type { Cookie } from 'electron'
import { describe, expect, it } from 'vitest'
import { lastingViewCookie } from './youtube-view'

const wide: Cookie = {
  name: 'wide', value: '1', domain: '.youtube.com', hostOnly: false, path: '/',
  secure: false, httpOnly: false, session: true, sameSite: 'unspecified'
}

describe('lastingViewCookie', () => {
  it('gives the view choice a one-year expiry and keeps its value', () => {
    for (const value of ['0', '1']) {
      expect(lastingViewCookie({ ...wide, value }, 1_000_000)).toMatchObject({
        url: 'https://youtube.com/', domain: '.youtube.com', value, expirationDate: 1000 + 31_536_000
      })
    }
  })

  it('keeps a host-only cookie host-only', () => {
    const kept = lastingViewCookie({ ...wide, domain: 'www.youtube.com', hostOnly: true }, 0)
    expect(kept).toMatchObject({ url: 'https://www.youtube.com/' })
    expect(kept).not.toHaveProperty('domain')
  })

  it('leaves saved cookies, other cookies and other sites alone', () => {
    expect(lastingViewCookie({ ...wide, session: false }, 0)).toBeNull()
    expect(lastingViewCookie({ ...wide, name: 'YSC' }, 0)).toBeNull()
    expect(lastingViewCookie({ ...wide, domain: '.notyoutube.com' }, 0)).toBeNull()
  })
})
