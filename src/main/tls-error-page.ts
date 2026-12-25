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
        title: 'This certificate is for another site',
        summary: 'Cooper blocked the page because its security certificate belongs to a different address. It may be set up wrong, or someone may be impersonating it.',
        codeLabel
      }
    case -201:
      return {
        title: 'This site’s certificate is out of date',
        summary: 'Cooper blocked the page because its security certificate has expired or isn’t valid yet. If other sites fail too, check your computer’s clock.',
        codeLabel
      }
    case -202:
      return {
        title: 'This site’s certificate isn’t trusted',
        summary: 'Cooper blocked the page because it can’t confirm who issued the security certificate. Someone on your network may be intercepting the connection.',
        codeLabel
      }
    case -206:
      return {
        title: 'This site’s certificate was revoked',
        summary: 'Cooper blocked the page because its security certificate was canceled and can no longer be trusted.',
        codeLabel
      }
    default:
      return {
        title: 'This connection isn’t private',
        summary: 'Cooper blocked the page because it couldn’t verify the site’s security certificate.',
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
