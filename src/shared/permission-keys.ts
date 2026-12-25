import { safeDisplayHost } from './url'

export const OPAQUE_TOP_ORIGIN = 'opaque'

export interface ParsedPermissionKey {
  partition?: string
  topOrigin?: string
  requestingOrigin: string
}

/**
 * Parses a site permission storage key created by `permissionStorageKey`:
 * - `https://example.com`
 * - `https://top.example -> https://embed.example`
 * - `opaque -> https://embed.example`
 * - `persist:space-<id>|https://example.com`
 * - `persist:space-<id>|https://top.example -> https://embed.example`
 */
export function parsePermissionKey(key: string): ParsedPermissionKey {
  let rest = String(key ?? '').trim()
  let partition: string | undefined
  const pipeIdx = rest.indexOf('|')
  if (pipeIdx > 0) {
    partition = rest.slice(0, pipeIdx)
    rest = rest.slice(pipeIdx + 1)
  }
  const arrowIdx = rest.indexOf(' -> ')
  if (arrowIdx > 0) {
    return {
      ...(partition ? { partition } : {}),
      topOrigin: rest.slice(0, arrowIdx),
      requestingOrigin: rest.slice(arrowIdx + 4)
    }
  }
  return {
    ...(partition ? { partition } : {}),
    requestingOrigin: rest
  }
}

/** True when a permission storage key grants/denies permissions for `origin` (directly, as top-level, or embedded, in any profile). */
export function permissionKeyInvolvesOrigin(key: string, origin: string): boolean {
  if (!origin) return false
  if (key === origin) return true
  const parsed = parsePermissionKey(key)
  return parsed.requestingOrigin === origin || parsed.topOrigin === origin
}

function hostLabel(originOrUrl: string): string {
  if (originOrUrl === OPAQUE_TOP_ORIGIN) return 'local page'
  try {
    const u = new URL(originOrUrl)
    return u.host || safeDisplayHost(originOrUrl) || originOrUrl
  } catch {
    return safeDisplayHost(originOrUrl) || originOrUrl
  }
}

/**
 * Formats a permission storage key for Settings → Privacy: the host, where it was asked from
 * (`detail`, empty for a plain site), and both together (`label`) for search and screen readers.
 */
export function formatPermissionKey(
  key: string,
  spaces?: readonly { id: string; name: string }[]
): { label: string; detail: string; hostForIcon: string } {
  const parsed = parsePermissionKey(key)
  const reqHost = hostLabel(parsed.requestingOrigin)
  const where: string[] = []
  if (parsed.topOrigin === OPAQUE_TOP_ORIGIN) where.push('Inside a local page')
  else if (parsed.topOrigin) where.push(`Inside ${hostLabel(parsed.topOrigin)}`)

  if (parsed.partition) {
    const match = /^persist:space-(.+)$/.exec(parsed.partition)
    const spaceName = match ? spaces?.find((sp) => sp.id === match[1])?.name : undefined
    where.push(spaceName ? `${spaceName} profile` : 'Separate profile')
  }

  const detail = where.join(' · ')
  return { label: detail ? `${reqHost}, ${detail}` : reqHost, detail, hostForIcon: reqHost }
}
