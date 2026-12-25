import { safeDisplayHost } from '../shared/url'

/** True for Chromium network error codes in the TLS certificate range (-200..-299). */
export function isCertificateError(errorCode: number): boolean {
  return Number.isInteger(errorCode) && errorCode <= -200 && errorCode >= -299
}

export interface TlsErrorPayload {
  url: string
  host: string
  title: string
  summary: string
  codeLabel: string
  canGoBack: boolean
  canContinueHttp: boolean
}

export function describeCertificateError(
  errorCode: number,
  rawDesc?: string
): { title: string; summary: string; codeLabel: string } {
  const codeLabel = rawDesc && /^ERR_[A-Z0-9_]+$/.test(rawDesc) ? rawDesc : `ERR_CERT (${errorCode})`
  switch (errorCode) {
    case -200:
      return {
        title: 'This connection is not private',
        summary: 'The site presented a security certificate issued for a different domain name.',
        codeLabel
      }
    case -201:
      return {
        title: 'Security certificate expired or not yet valid',
        summary: 'The site’s certificate date is invalid. Check your system clock or avoid entering sensitive data.',
        codeLabel
      }
    case -202:
      return {
        title: 'Untrusted security certificate',
        summary: 'The site’s certificate is not signed by a trusted certificate authority. Someone on your network may be intercepting this connection.',
        codeLabel
      }
    case -206:
      return {
        title: 'Security certificate revoked',
        summary: 'This site’s security certificate has been revoked and cannot be trusted.',
        codeLabel
      }
    default:
      return {
        title: 'Your connection is not private',
        summary: 'Cooper blocked this page because its HTTPS certificate could not be verified, and refused to downgrade to unencrypted HTTP.',
        codeLabel
      }
  }
}

export function buildTlsErrorPayload(opts: {
  url: string
  errorCode: number
  errorDescription?: string
  canGoBack: boolean
  originalHttpUrl?: string
}): TlsErrorPayload {
  const { title, summary, codeLabel } = describeCertificateError(opts.errorCode, opts.errorDescription)
  return {
    url: opts.url,
    host: safeDisplayHost(opts.url) || 'this site',
    title,
    summary,
    codeLabel,
    canGoBack: opts.canGoBack,
    canContinueHttp: Boolean(opts.originalHttpUrl && opts.originalHttpUrl.startsWith('http://'))
  }
}
