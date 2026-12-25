import { createHash, generateKeyPairSync, verify } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { REPO, SIGNER_WORKFLOW, checkRelease, publish, signManifests, verifyAttestations } from './sign-release.mjs'

const COMMIT_SHA = '0123456789abcdef0123456789abcdef01234567'
const VALID_HELP = 'FLAGS\n  -R, --repo\n  --signer-workflow\n  --source-digest\n  --deny-self-hosted-runners\n'
const MANIFESTS = ['latest.yml', 'latest-mac.yml', 'latest-linux.yml', 'latest-linux-arm64.yml']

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

it('verifies every downloaded file with the expected gh attestation verify arguments', () => {
  const calls = []
  const runGh = (args) => {
    calls.push(args)
    return args.includes('--help') ? VALID_HELP : 'Verification succeeded!'
  }

  const result = verifyAttestations(dir, COMMIT_SHA, MANIFESTS, runGh)

  const expectedFiles = [
    'a.deb',
    'a.dmg',
    'a.exe',
    'a.exe.blockmap',
    'b.deb',
    'latest-linux-arm64.yml',
    'latest-linux.yml',
    'latest-mac.yml',
    'latest.yml'
  ]
  expect(result).toEqual({ verified: expectedFiles, leftoverSigs: [] })
  expect(calls[0]).toEqual(['attestation', 'verify', '--help'])
  expect(calls.slice(1)).toEqual(
    expectedFiles.map((name) => [
      'attestation',
      'verify',
      join(dir, name),
      '--repo',
      REPO,
      '--signer-workflow',
      SIGNER_WORKFLOW,
      '--source-digest',
      COMMIT_SHA,
      '--deny-self-hosted-runners'
    ])
  )
})

it('aborts with a clear message naming the failing file when an attestation fails', () => {
  const runGh = (args) => {
    if (args.includes('--help')) return VALID_HELP
    if (args[2] === join(dir, 'a.dmg')) {
      const err = new Error('exit 1')
      err.stderr = 'no attestations found for subject'
      throw err
    }
    return 'Verification succeeded!'
  }

  expect(() => verifyAttestations(dir, COMMIT_SHA, MANIFESTS, runGh)).toThrow(
    /Attestation verification failed for a\.dmg: no attestations found for subject/
  )
})

it('errors clearly when gh is too old or missing required flags', () => {
  expect(() => verifyAttestations(dir, COMMIT_SHA, MANIFESTS, () => {
    throw new Error('unknown command "attestation" for "gh"')
  })).toThrow(/too old.*Upgrade gh/i)

  expect(() => verifyAttestations(dir, COMMIT_SHA, MANIFESTS, () => 'FLAGS\n  -R, --repo\n  --signer-workflow\n')).toThrow(
    /missing --source-digest, --deny-self-hosted-runners/
  )

  expect(() => verifyAttestations(dir, COMMIT_SHA, MANIFESTS, () => {
    const err = new Error('spawn gh ENOENT')
    err.code = 'ENOENT'
    throw err
  })).toThrow(/not installed/)
})

it('does not wave through unexpected extra files, blockmaps, or unexpected .sig files', () => {
  for (const extra of ['evil.exe', 'evil.blockmap', 'evil.sig', 'a.exe.sig', 'beta.yml.sig']) {
    put(extra, 'tampered')
    const verifiedPaths = []
    const runGh = (args) => {
      if (args.includes('--help')) return VALID_HELP
      verifiedPaths.push(basename(args[2]))
      if (basename(args[2]) === extra) throw new Error('unattested')
      return 'ok'
    }
    expect(() => verifyAttestations(dir, COMMIT_SHA, MANIFESTS, runGh)).toThrow(
      new RegExp(`Attestation verification failed for ${extra.replace('.', '\\.')}`)
    )
    expect(verifiedPaths).toContain(extra)
    rmSync(join(dir, extra))
  }
})

it('skips only Cooper manifest .sig files during attestation verification', () => {
  put('latest.yml.sig', 'stale-sig')
  put('latest-mac.yml.sig', 'stale-sig')
  const verifiedFiles = []
  const runGh = (args) => {
    if (args.includes('--help')) return VALID_HELP
    verifiedFiles.push(basename(args[2]))
    return 'ok'
  }

  const result = verifyAttestations(dir, COMMIT_SHA, MANIFESTS, runGh)

  expect(result.leftoverSigs).toEqual(['latest-mac.yml.sig', 'latest.yml.sig'])
  expect(verifiedFiles).not.toContain('latest.yml.sig')
  expect(verifiedFiles).not.toContain('latest-mac.yml.sig')
  expect(verifiedFiles).toContain('latest.yml')
  expect(verifiedFiles).toContain('latest-mac.yml')
})

function createMockReleaseHarness(initialFiles, options = {}) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const privateKeyBase64 = privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64')
  const publicKeyBase64 = publicKey.export({ format: 'der', type: 'spki' }).toString('base64')
  const draftAssets = new Map(Object.entries(initialFiles).map(([name, content]) => [name, Buffer.from(content)]))
  const ghCalls = []
  let isDraft = true

  const sha256 = (buf) => `sha256:${createHash('sha256').update(buf).digest('hex')}`

  const runGh = vi.fn((args) => {
    ghCalls.push(args)
    if (args[0] === 'attestation' && args[1] === 'verify') {
      if (args.includes('--help')) return VALID_HELP
      const name = basename(args[2])
      if (options.failAttestationFor?.includes(name)) {
        const err = new Error('exit 1')
        err.stderr = 'no matching attestation'
        throw err
      }
      return 'Verification succeeded!'
    }
    if (args[0] === 'api' && args[1].startsWith(`repos/${REPO}/commits/`)) {
      return `${COMMIT_SHA} Release v1.2.0\n`
    }
    if (args[0] === 'release' && args[1] === 'view') {
      return JSON.stringify({
        isDraft,
        name: 'Cooper v1.2.0',
        url: `https://github.com/${REPO}/releases/tag/v1.2.0`,
        assets: [...draftAssets.entries()].map(([name, buf]) => ({ name, digest: sha256(buf) }))
      })
    }
    if (args[0] === 'release' && args[1] === 'download') {
      const targetDir = args[args.indexOf('--dir') + 1]
      for (const [name, buf] of draftAssets.entries()) {
        writeFileSync(join(targetDir, name), buf)
      }
      return ''
    }
    if (args[0] === 'release' && args[1] === 'upload') {
      const paths = args.slice(3, args.indexOf('--clobber'))
      for (const filePath of paths) {
        const name = basename(filePath)
        if (!options.keepStaleAsset?.includes(name)) {
          draftAssets.set(name, readFileSync(filePath))
        }
      }
      return ''
    }
    if (args[0] === 'release' && args[1] === 'edit') {
      isDraft = false
      return ''
    }
    throw new Error(`Unexpected gh args: ${args.join(' ')}`)
  })

  const readKey = vi.fn(() => privateKeyBase64)
  const confirm = vi.fn(async () => '1.2.0')
  const log = vi.fn()

  return {
    draftAssets,
    ghCalls,
    publicKey,
    readKey,
    confirm,
    log,
    runGh,
    deps: {
      runGh,
      readKey,
      readTrustedKeys: () => [publicKeyBase64],
      confirm,
      log
    }
  }
}

function makeFixtureFiles() {
  const files = {}
  for (const [name, file] of [
    ['latest.yml', 'a.exe'],
    ['latest-mac.yml', 'a.dmg'],
    ['latest-linux.yml', 'a.deb'],
    ['latest-linux-arm64.yml', 'b.deb']
  ]) {
    files[file] = file
    files[name] = `version: 1.2.0\nfiles:\n  - url: ${file}\n    sha512: ${createHash('sha512').update(file).digest('base64')}\n    size: 1\npath: ${file}\n`
  }
  files['a.exe.blockmap'] = ''
  return files
}

it('aborts publish before confirmation, key access, or uploading when one file fails attestation', async () => {
  const harness = createMockReleaseHarness(makeFixtureFiles(), { failAttestationFor: ['a.exe'] })

  await expect(publish('v1.2.0', harness.deps)).rejects.toThrow(/Attestation verification failed for a\.exe/)

  expect(harness.confirm).not.toHaveBeenCalled()
  expect(harness.readKey).not.toHaveBeenCalled()
  expect(harness.ghCalls.some((args) => args[0] === 'release' && (args[1] === 'upload' || args[1] === 'edit'))).toBe(false)
})

it('aborts publish before key access or publishing when an unexpected extra blockmap or .sig is in the draft', async () => {
  for (const extraName of ['evil.blockmap', 'evil.sig']) {
    const files = { ...makeFixtureFiles(), [extraName]: 'attacker-bytes' }
    const harness = createMockReleaseHarness(files, { failAttestationFor: [extraName] })

    await expect(publish('v1.2.0', harness.deps)).rejects.toThrow()
    expect(harness.confirm).not.toHaveBeenCalled()
    expect(harness.readKey).not.toHaveBeenCalled()
    expect(harness.ghCalls.some((args) => args[0] === 'release' && (args[1] === 'upload' || args[1] === 'edit'))).toBe(false)
  }
})

it('replaces leftover manifest .sig files on rerun and publishes only freshly signed manifests', async () => {
  const files = { ...makeFixtureFiles(), 'latest.yml.sig': 'stale-unverified-signature\n' }
  const harness = createMockReleaseHarness(files)

  await publish('v1.2.0', harness.deps)

  const attestedFiles = harness.ghCalls
    .filter((args) => args[0] === 'attestation' && args[1] === 'verify' && !args.includes('--help'))
    .map((args) => basename(args[2]))
  expect(attestedFiles).not.toContain('latest.yml.sig')
  expect(attestedFiles).toHaveLength(9)

  // Every manifest signature in the published release is a valid fresh signature from the signing key.
  for (const name of MANIFESTS) {
    const sigBuf = harness.draftAssets.get(`${name}.sig`)
    expect(sigBuf).toBeDefined()
    expect(sigBuf.toString('utf8')).not.toBe('stale-unverified-signature\n')
    expect(
      verify(null, harness.draftAssets.get(name), harness.publicKey, Buffer.from(sigBuf.toString('utf8'), 'base64'))
    ).toBe(true)
  }
  expect(harness.ghCalls.some((args) => args[0] === 'release' && args[1] === 'edit' && args.includes('--draft=false'))).toBe(true)
})

it('refuses to publish if a leftover .sig in the draft is not replaced by the freshly signed file', async () => {
  const files = { ...makeFixtureFiles(), 'latest.yml.sig': 'stale-unverified-signature\n' }
  const harness = createMockReleaseHarness(files, { keepStaleAsset: ['latest.yml.sig'] })

  await expect(publish('v1.2.0', harness.deps)).rejects.toThrow(/The draft changed while it was being checked/)
  expect(harness.ghCalls.some((args) => args[0] === 'release' && args[1] === 'edit')).toBe(false)
})
