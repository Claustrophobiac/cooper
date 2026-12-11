import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  extensionIdFromManifestKey,
  formatExtensionError,
  normalizeUnpackedPath,
  parseStoredUnpackedPaths,
  unpackedPlaceholderId,
  validateUnpackedExtensionDir
} from './extensions-unpacked'

const tempDirs: string[] = []

function makeTempDir(prefix = 'cooper-ext-test-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('validateUnpackedExtensionDir', () => {
  it('accepts a valid MV3 extension directory', () => {
    const dir = makeTempDir()
    writeFileSync(
      join(dir, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        name: 'Cooper Helper',
        version: '1.2.3',
        background: { service_worker: 'bg.js' }
      })
    )

    const res = validateUnpackedExtensionDir(dir)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.path).toBe(normalizeUnpackedPath(dir))
    expect(res.fallbackName).toBe('Cooper Helper')
    expect(res.fallbackVersion).toBe('1.2.3')
    expect(res.manifest.manifest_version).toBe(3)
    expect(res.manifest.background?.service_worker).toBe('bg.js')
    expect(res.keyId).toBeNull()
  })

  it('strips UTF-8 BOM from manifest.json', () => {
    const dir = makeTempDir()
    writeFileSync(
      join(dir, 'manifest.json'),
      '\uFEFF' + JSON.stringify({ manifest_version: 3, name: 'BOM Ext', version: '0.1' })
    )
    const res = validateUnpackedExtensionDir(dir)
    expect(res.ok).toBe(true)
    if (res.ok) expect(res.fallbackName).toBe('BOM Ext')
  })

  it('falls back to folder name when manifest name is an i18n message key', () => {
    const dir = makeTempDir('cooper-i18n-')
    writeFileSync(
      join(dir, 'manifest.json'),
      JSON.stringify({ manifest_version: 3, name: '__MSG_extName__', version: '2.0' })
    )
    const res = validateUnpackedExtensionDir(dir)
    expect(res.ok).toBe(true)
    if (res.ok) expect(res.fallbackName).toContain('cooper-i18n-')
  })

  it('rejects a missing folder', () => {
    const res = validateUnpackedExtensionDir('/tmp/definitely-does-not-exist-cooper-ext')
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toContain('not found')
  })

  it('rejects a file path instead of a directory', () => {
    const dir = makeTempDir()
    const file = join(dir, 'manifest.json')
    writeFileSync(file, '{}')
    const res = validateUnpackedExtensionDir(file)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toContain('not a folder')
  })

  it('rejects a directory without manifest.json', () => {
    const dir = makeTempDir()
    const res = validateUnpackedExtensionDir(dir)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toContain('No manifest.json')
  })

  it('rejects malformed JSON in manifest.json', () => {
    const dir = makeTempDir()
    writeFileSync(join(dir, 'manifest.json'), '{ broken json')
    const res = validateUnpackedExtensionDir(dir)
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toContain('Could not read manifest.json')
  })

  it('rejects manifests missing required fields', () => {
    const dir = makeTempDir()
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ name: 'No Version', version: '1.0' }))
    const noMv = validateUnpackedExtensionDir(dir)
    expect(noMv.ok).toBe(false)
    if (!noMv.ok) expect(noMv.error).toContain('manifest_version')

    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ manifest_version: 3, version: '1.0' }))
    const noName = validateUnpackedExtensionDir(dir)
    expect(noName.ok).toBe(false)
    if (!noName.ok) expect(noName.error).toContain('name')

    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'No Ver' }))
    const noVer = validateUnpackedExtensionDir(dir)
    expect(noVer.ok).toBe(false)
    if (!noVer.ok) expect(noVer.error).toContain('version')
  })
})

describe('extensionIdFromManifestKey', () => {
  it('computes a 32-character a-p extension ID from a base64 key', () => {
    const id = extensionIdFromManifestKey(Buffer.from('test-public-key').toString('base64'))
    expect(id).toMatch(/^[a-p]{32}$/)
    expect(id).toBe(extensionIdFromManifestKey(Buffer.from('test-public-key').toString('base64')))
  })

  it('returns null for missing or blank keys', () => {
    expect(extensionIdFromManifestKey(undefined)).toBeNull()
    expect(extensionIdFromManifestKey('')).toBeNull()
    expect(extensionIdFromManifestKey('   ')).toBeNull()
  })
})

describe('parseStoredUnpackedPaths', () => {
  it('normalizes and deduplicates stored paths', () => {
    const raw = JSON.stringify(['/tmp/ext-a/', '/tmp/ext-a', '  /tmp/ext-b  ', '', 42])
    expect(parseStoredUnpackedPaths(raw)).toEqual([
      normalizeUnpackedPath('/tmp/ext-a'),
      normalizeUnpackedPath('/tmp/ext-b')
    ])
  })

  it('returns an empty list for corrupt or empty input', () => {
    expect(parseStoredUnpackedPaths(null)).toEqual([])
    expect(parseStoredUnpackedPaths('not json')).toEqual([])
    expect(parseStoredUnpackedPaths('{"a":1}')).toEqual([])
  })
})

describe('misc helpers', () => {
  it('creates stable placeholder ids', () => {
    expect(unpackedPlaceholderId('/tmp/foo/')).toBe(unpackedPlaceholderId('/tmp/foo'))
  })

  it('formats multi-line errors cleanly', () => {
    expect(formatExtensionError(new Error('Error: Manifest file is missing\n  at foo'))).toBe(
      'Manifest file is missing'
    )
  })
})
