import { describe, expect, it } from 'vitest'
import { browserIdentity } from './ua'

describe('browserIdentity', () => {
  const prefix = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko)'
  const expected = prefix + ' Chrome/156.0.8078.129 Safari/537.36'

  it.each(['Cooper', 'CooperDev', 'CooperBeta', 'Cooper-Beta'])('preserves Chromium and platform for %s', name => {
    const native = prefix + ' ' + name + '/0.1.16 Chrome/156.0.8078.129 Electron/45.7.0 Safari/537.36'
    expect(browserIdentity(native)).toBe(expected)
  })

  it('leaves an already normalized identity unchanged', () => {
    expect(browserIdentity(expected)).toBe(expected)
  })

  it('handles a new runtime without an application token', () => {
    expect(browserIdentity('Mozilla/5.0 Chrome/160.0.1.2 Electron/49.0.0 Safari/537.36'))
      .toBe('Mozilla/5.0 Chrome/160.0.1.2 Safari/537.36')
  })
})
