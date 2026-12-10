import { describe, expect, it } from 'vitest'
import { chromeUserAgent } from './ua'

describe('chromeUserAgent', () => {
  it('strips the app name and Electron tokens', () => {
    const raw =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) cooper/0.1.0 Chrome/156.0.8078.129 Electron/45.7.0 Safari/537.36'
    expect(chromeUserAgent(raw)).toBe(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.129 Safari/537.36'
    )
  })

  it('handles multi-word app names before Chrome', () => {
    const raw =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Project Cooper/0.1.0 Chrome/156.0.8078.129 Electron/45.7.0 Safari/537.36'
    expect(chromeUserAgent(raw)).toBe(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.129 Safari/537.36'
    )
  })

  it('leaves a standard Chrome UA untouched', () => {
    const clean =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.129 Safari/537.36'
    expect(chromeUserAgent(clean)).toBe(clean)
  })
})
