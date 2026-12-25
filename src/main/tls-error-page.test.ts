import { describe, expect, it } from 'vitest'
import { buildTlsErrorPayload, isCertificateError } from './tls-error-page'

describe('tls-error-page', () => {
  it('identifies Chromium certificate error codes cleanly', () => {
    expect(isCertificateError(-200)).toBe(true)
    expect(isCertificateError(-202)).toBe(true)
    expect(isCertificateError(-299)).toBe(true)
    expect(isCertificateError(-102)).toBe(false)
    expect(isCertificateError(-3)).toBe(false)
    expect(isCertificateError(-300)).toBe(false)
  })

  it('builds a safe Punycode payload and enables Continue to HTTP only for HTTPS-First upgrades', () => {
    const direct = buildTlsErrorPayload({
      url: 'https://\u0430pple.com/login',
      errorCode: -202,
      errorDescription: 'ERR_CERT_AUTHORITY_INVALID',
      canGoBack: true
    })
    expect(direct.host).toBe('xn--pple-43d.com')
    expect(direct.codeLabel).toBe('ERR_CERT_AUTHORITY_INVALID')
    expect(direct.canGoBack).toBe(true)
    expect(direct.canContinueHttp).toBe(false)

    const upgraded = buildTlsErrorPayload({
      url: 'https://shared-host.example/',
      originalHttpUrl: 'http://shared-host.example/',
      errorCode: -200,
      errorDescription: 'ERR_CERT_COMMON_NAME_INVALID',
      canGoBack: false
    })
    expect(upgraded.host).toBe('shared-host.example')
    expect(upgraded.canContinueHttp).toBe(true)
    expect(upgraded.canGoBack).toBe(false)
  })
})
