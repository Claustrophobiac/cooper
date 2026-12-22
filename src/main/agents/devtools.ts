// Pure sanitization and viewport helpers for agent developer tools.
// Filters sensitive query parameters and response headers so tokens, cookies
// and credentials never leak into agent logs.

export type ConsoleLevel = 'debug' | 'info' | 'warning' | 'error'
export type ViewportPreset = 'desktop' | 'tablet' | 'mobile'

export interface ConsoleLogEntry {
  timestamp: number
  level: ConsoleLevel
  message: string
  source: string
  line: number
}

export interface NetworkLogEntry {
  timestamp: number
  method: string
  url: string
  resourceType: string
  statusCode: number
  error?: string
  contentType?: string
  fromCache?: boolean
}

export interface ViewportSpec {
  width: number
  height: number
  mobile: boolean
}

export const VIEWPORT_PRESETS: Record<ViewportPreset, ViewportSpec> = {
  desktop: { width: 1280, height: 800, mobile: false },
  tablet: { width: 768, height: 1024, mobile: true },
  mobile: { width: 390, height: 844, mobile: true }
}

export const MOBILE_USER_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'

const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'access_token',
  'id_token',
  'refresh_token',
  'code',
  'key',
  'api_key',
  'apikey',
  'secret',
  'client_secret',
  'password',
  'passwd',
  'pwd',
  'auth',
  'authorization',
  'session',
  'session_id',
  'sessionid',
  'sid',
  'sig',
  'signature',
  'jwt',
  'credential',
  'private_key',
  'otp',
  'ticket'
])

export function isSensitiveParam(key: string): boolean {
  const lower = key.toLowerCase()
  if (SENSITIVE_QUERY_KEYS.has(lower)) return true
  return lower.endsWith('_token') || lower.endsWith('_secret') || lower.endsWith('_key') || lower.includes('password')
}

export function sanitizeNetworkUrl(raw: string): string {
  if (!raw) return ''
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    url.username = ''
    url.password = ''
    url.hash = ''
    for (const key of [...url.searchParams.keys()]) {
      if (isSensitiveParam(key)) {
        url.searchParams.set(key, '[redacted]')
      }
    }
    const text = url.toString()
    return text.length > 500 ? text.slice(0, 499) + '…' : text
  } catch {
    return ''
  }
}

export function extractSafeContentType(headers?: Record<string, string[]>): string | undefined {
  if (!headers) return undefined
  for (const [k, values] of Object.entries(headers)) {
    if (k.toLowerCase() === 'content-type' && Array.isArray(values) && values[0]) {
      return values[0].split(';')[0].trim().slice(0, 100) || undefined
    }
  }
  return undefined
}

export function formatConsoleEntry(
  level: string,
  message: string,
  sourceId: string,
  lineNumber: number,
  timestamp = Date.now()
): ConsoleLogEntry {
  const normalized: ConsoleLevel =
    level === 'error' || level === 'warning' || level === 'info' || level === 'debug' ? level : 'info'
  const cleaned = String(message ?? '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim()
  return {
    timestamp,
    level: normalized,
    message: cleaned.length > 1000 ? cleaned.slice(0, 999) + '…' : cleaned,
    source: sanitizeNetworkUrl(sourceId),
    line: Number.isFinite(lineNumber) && lineNumber >= 0 ? lineNumber : 0
  }
}

export function resolveViewport(input: {
  preset?: ViewportPreset
  width?: number
  height?: number
  mobile?: boolean
}): ViewportSpec {
  if (input.preset) {
    const base = VIEWPORT_PRESETS[input.preset]
    return {
      width: base.width,
      height: base.height,
      mobile: input.mobile ?? base.mobile
    }
  }
  return {
    width: input.width ?? VIEWPORT_PRESETS.desktop.width,
    height: input.height ?? VIEWPORT_PRESETS.desktop.height,
    mobile: input.mobile ?? false
  }
}

export function originOfHttpUrl(raw: string): string | null {
  try {
    const u = new URL(raw)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    return u.origin
  } catch {
    return null
  }
}
