import { createHash, generateKeyPairSync, verify } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { checkRelease, signManifests } from './sign-release.mjs'

let dir = ''
const put = (name, text) => writeFileSync(join(dir, name), text)
const manifest = (name, file, version = '1.2.0') => put(name,
  `version: ${version}\nfiles:\n  - url: ${file}\n    sha512: ${createHash('sha512').update(file).digest('base64')}\n    size: 1\npath: ${file}\n`)
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cooper-sign-test-'))
  for (const [name, file] of [['latest.yml', 'a.exe'], ['latest-mac.yml', 'a.dmg'], ['latest-linux.yml', 'a.deb'], ['latest-linux-arm64.yml', 'b.deb']]) {
    put(file, file)
    manifest(name, file)
  }
  put('a.exe.blockmap', '')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('accepts a complete release and signs its update files', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const key = publicKey.export({ format: 'der', type: 'spki' }).toString('base64')
  const names = checkRelease(dir, '1.2.0')
  expect(names).toHaveLength(4)
  expect(() => signManifests(dir, names, privateKey, ['other'])).toThrow(/isn't in/)
  for (const path of signManifests(dir, names, privateKey, [key])) {
    expect(verify(null, readFileSync(path.replace(/\.sig$/, '')), publicKey, Buffer.from(readFileSync(path, 'utf8'), 'base64'))).toBe(true)
  }
  // Running it again after a failed upload is fine.
  expect(checkRelease(dir, '1.2.0')).toHaveLength(4)
})

it.each([
  ['a changed installer', () => put('a.dmg', 'evil'), /doesn't match/],
  ['an unlisted file', () => put('evil.exe', 'x'), /Not listed/],
  ['a missing installer', () => rmSync(join(dir, 'a.exe')), /a\.exe is missing/],
  ['a missing update file', () => rmSync(join(dir, 'latest-linux.yml')), /latest-linux\.yml is missing/],
  ['another version', () => manifest('latest.yml', 'a.exe', '1.1.0'), /another version/]
])('refuses %s', (_name, change, message) => {
  change()
  expect(() => checkRelease(dir, '1.2.0')).toThrow(message)
})
