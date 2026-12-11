import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

export interface UnpackedManifest {
  name: string
  version: string
  manifest_version: number
  key?: string
  background?: {
    service_worker?: string
  }
}

export type UnpackedValidationResult =
  | {
      ok: true
      path: string
      manifest: UnpackedManifest
      fallbackName: string
      fallbackVersion: string
      keyId: string | null
    }
  | {
      ok: false
      path: string
      error: string
      fallbackName: string
      fallbackVersion: string
    }

const PLACEHOLDER_PREFIX = 'unpacked:'

/** Normalizes a local unpacked extension folder path for comparison and storage. */
export function normalizeUnpackedPath(dirPath: string): string {
  return resolve(dirPath.trim())
}

/** Stable synthetic ID for a remembered unpacked extension that isn't currently loaded. */
export function unpackedPlaceholderId(dirPath: string): string {
  return `${PLACEHOLDER_PREFIX}${normalizeUnpackedPath(dirPath)}`
}

/** Computes Chromium's 32-char a–p extension ID from a base64 `manifest.key`, or null if absent/invalid. */
export function extensionIdFromManifestKey(key: unknown): string | null {
  if (typeof key !== 'string') return null
  const trimmed = key.trim()
  if (!trimmed) return null
  const buf = Buffer.from(trimmed, 'base64')
  if (buf.length === 0) return null
  const hex = createHash('sha256').update(buf).digest().subarray(0, 16).toString('hex')
  let id = ''
  for (const ch of hex) {
    id += String.fromCharCode(97 + parseInt(ch, 16))
  }
  return id
}

/** Picks a readable fallback display name when Electron hasn't resolved `_locales` messages. */
function pickFallbackName(rawName: unknown, dirPath: string): string {
  if (typeof rawName === 'string') {
    const trimmed = rawName.trim()
    if (trimmed && !/^__MSG_[A-Za-z0-9_@]+__$/.test(trimmed)) return trimmed
  }
  return basename(dirPath) || dirPath
}

/**
 * Validates that `dirPath` is an existing directory containing a readable, valid
 * Chrome extension `manifest.json`.
 */
export function validateUnpackedExtensionDir(dirPath: string): UnpackedValidationResult {
  const normalized = normalizeUnpackedPath(dirPath)
  const dirLabel = basename(normalized) || normalized

  let stat
  try {
    stat = statSync(normalized)
  } catch {
    return {
      ok: false,
      path: normalized,
      error: 'Folder not found on disk.',
      fallbackName: dirLabel,
      fallbackVersion: ''
    }
  }
  if (!stat.isDirectory()) {
    return {
      ok: false,
      path: normalized,
      error: 'Selected path is not a folder.',
      fallbackName: dirLabel,
      fallbackVersion: ''
    }
  }

  const manifestPath = join(normalized, 'manifest.json')
  let manifestStat
  try {
    manifestStat = statSync(manifestPath)
  } catch {
    return {
      ok: false,
      path: normalized,
      error: `No manifest.json found in “${dirLabel}”.`,
      fallbackName: dirLabel,
      fallbackVersion: ''
    }
  }
  if (!manifestStat.isFile()) {
    return {
      ok: false,
      path: normalized,
      error: `No manifest.json file found in “${dirLabel}”.`,
      fallbackName: dirLabel,
      fallbackVersion: ''
    }
  }

  let parsed: unknown
  try {
    const raw = readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, '')
    parsed = JSON.parse(raw)
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'invalid JSON'
    return {
      ok: false,
      path: normalized,
      error: `Could not read manifest.json: ${msg}`,
      fallbackName: dirLabel,
      fallbackVersion: ''
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      path: normalized,
      error: 'manifest.json must contain a JSON object.',
      fallbackName: dirLabel,
      fallbackVersion: ''
    }
  }

  const obj = parsed as Record<string, unknown>
  const fallbackName = pickFallbackName(obj.name, normalized)
  const fallbackVersion = typeof obj.version === 'string' ? obj.version.trim() : ''

  if (typeof obj.manifest_version !== 'number' || !Number.isInteger(obj.manifest_version)) {
    return {
      ok: false,
      path: normalized,
      error: 'manifest.json is missing a numeric manifest_version.',
      fallbackName,
      fallbackVersion
    }
  }

  if (typeof obj.name !== 'string' || !obj.name.trim()) {
    return {
      ok: false,
      path: normalized,
      error: 'manifest.json is missing a name.',
      fallbackName,
      fallbackVersion
    }
  }

  if (typeof obj.version !== 'string' || !obj.version.trim()) {
    return {
      ok: false,
      path: normalized,
      error: 'manifest.json is missing a version.',
      fallbackName,
      fallbackVersion
    }
  }

  const manifest: UnpackedManifest = {
    name: obj.name.trim(),
    version: fallbackVersion,
    manifest_version: obj.manifest_version,
    key: typeof obj.key === 'string' ? obj.key : undefined,
    background:
      obj.background && typeof obj.background === 'object' && !Array.isArray(obj.background)
        ? {
            service_worker:
              typeof (obj.background as Record<string, unknown>).service_worker === 'string'
                ? ((obj.background as Record<string, unknown>).service_worker as string)
                : undefined
          }
        : undefined
  }

  return {
    ok: true,
    path: normalized,
    manifest,
    fallbackName,
    fallbackVersion,
    keyId: extensionIdFromManifestKey(manifest.key)
  }
}

/** Parses and deduplicates the persisted list of unpacked extension folder paths. */
export function parseStoredUnpackedPaths(raw: string | null | undefined): string[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const seen = new Set<string>()
    const result: string[] = []
    for (const item of parsed) {
      if (typeof item !== 'string' || !item.trim()) continue
      const normalized = normalizeUnpackedPath(item)
      if (seen.has(normalized)) continue
      seen.add(normalized)
      result.push(normalized)
    }
    return result
  } catch {
    return []
  }
}

/** Formats an Electron/Node extension loading error into a concise message for the UI. */
export function formatExtensionError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown error')
  const firstLine = raw.split(/\r?\n/)[0]?.trim() || 'Could not load extension.'
  return firstLine.replace(/^Error:\s*/i, '')
}
