import { describe, expect, it } from 'vitest'
import { PageCompatibility } from './compatibility'

describe('page compatibility', () => {
  it('keeps exceptions on reload, isolates tabs and expires on origin change', () => {
    const page = new PageCompatibility()
    page.begin('https://example.org/')
    page.exceptions.add('cookies')
    page.cookies = 2
    page.begin('https://example.org/login')
    expect(page.cookies).toBe(0)
    expect(page.exceptions.has('cookies')).toBe(true)
    expect(new PageCompatibility().exceptions.size).toBe(0)
    page.begin('https://example.org:8443/')
    expect(page.exceptions.size).toBe(0)
    page.exceptions.add('ads')
    page.begin('about:blank')
    expect(page.exceptions.size).toBe(0)
  })

  it('distinguishes a challenge, an ordinary denial and an error with status 200', () => {
    const page = new PageCompatibility()
    page.begin('https://example.org/?secret', 1)
    const event = { resourceType: 'mainFrame', id: 1, statusCode: 403 } as Electron.OnCompletedListenerDetails
    page.finish(event)
    expect(page.report('')).toContain('Access denied')
    page.finish({ ...event, responseHeaders: { 'CF-Mitigated': ['challenge'] } })
    expect(page.report('')).toContain('Verification required')
    page.finish({ ...event, statusCode: 200 })
    expect(page.report('Hata Sayfası')).toContain('error page')
    expect(page.report('Unsupported browser')).toContain('unsupported browser')
    expect(page.report('secret')).not.toContain('secret')
  })

  it('ignores stale navigations and separates authentication from network errors', () => {
    const page = new PageCompatibility()
    page.begin('https://example.org/', 2)
    page.finish({ id: 1, resourceType: 'mainFrame', statusCode: 403 } as Electron.OnCompletedListenerDetails)
    expect(page.result).toBe('')
    page.finish({ resourceType: 'xhr', statusCode: 401 } as Electron.OnCompletedListenerDetails)
    page.finish({ id: 2, resourceType: 'mainFrame', error: 'net::ERR_NAME_NOT_RESOLVED' } as Electron.OnErrorOccurredListenerDetails)
    expect(page.auth).toBe(1)
    expect(page.result).toBe('net::ERR_NAME_NOT_RESOLVED')
  })
})
