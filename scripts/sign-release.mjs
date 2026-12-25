// Signs a draft release's update files with the key in this Mac's Keychain, then publishes it.
// The key stays off GitHub, so access to the GitHub account isn't enough to send people an update.
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'

const KEYS = resolve(dirname(fileURLToPath(import.meta.url)), '../src/main/update-keys.json')
export const REPO = 'Claustrophobiac/cooper'
export const SIGNER_WORKFLOW = `${REPO}/.github/workflows/release.yml`
const SERVICE = 'Cooper Update Signing Key'
const REQUIRED_ATTESTATION_FLAGS = [
  '--repo',
  '--signer-workflow',
  '--source-digest',
  '--deny-self-hosted-runners'
]

const hash = (file, kind, encoding) => createHash(kind).update(readFileSync(file)).digest(encoding)

/** Checks that the update files list every installer correctly. Returns the update files' names. */
export function checkRelease(dir, version) {
  const channel = version.includes('-beta.') ? 'beta' : 'latest'
  const manifests = ['', '-mac', '-linux', '-linux-arm64'].map(suffix => `${channel}${suffix}.yml`)
  const files = readdirSync(dir)
  const listed = new Set()
  for (const name of manifests) {
    if (!files.includes(name)) throw new Error(`${name} is missing`)
    const text = readFileSync(join(dir, name), 'utf8')
    if (/^version: (.+)$/m.exec(text)?.[1] !== version) throw new Error(`${name} is for another version`)
    const entries = [...text.matchAll(/^ {2}- url: (.+)\n {4}sha512: (.+)$/gm)]
    if (!entries.length) throw new Error(`${name} lists no installers`)
    for (const [, url, sha512] of entries) {
      if (!files.includes(url)) throw new Error(`${url} is missing`)
      if (hash(join(dir, url), 'sha512', 'base64') !== sha512) throw new Error(`${url} doesn't match ${name}`)
      listed.add(url)
    }
  }
  const extra = files.filter(name => !listed.has(name) && !manifests.includes(name) && !name.endsWith('.blockmap') &&
    !manifests.some(manifest => name === `${manifest}.sig`))
  if (extra.length) throw new Error(`Not listed in any update file: ${extra.join(', ')}`)
  return manifests
}

/** Writes a .sig next to each update file, for a key Cooper already trusts. */
export function signManifests(dir, manifests, privateKey, trusted) {
  const publicKey = createPublicKey(privateKey)
  if (!trusted.includes(publicKey.export({ format: 'der', type: 'spki' }).toString('base64'))) {
    throw new Error("The key in your Keychain isn't in src/main/update-keys.json")
  }
  return manifests.map(name => {
    const data = readFileSync(join(dir, name))
    const signature = sign(null, data, privateKey)
    if (!verify(null, data, publicKey, signature)) throw new Error('Signing failed')
    const path = join(dir, `${name}.sig`)
    writeFileSync(path, signature.toString('base64') + '\n')
    return path
  })
}

const defaultRunGh = (args) =>
  execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 1e8, stdio: ['inherit', 'pipe', 'pipe'] })

/** Verifies GitHub build provenance attestations for every downloaded release file. */
export function verifyAttestations(dir, commitSha, manifests, runGh = defaultRunGh) {
  if (!/^[0-9a-f]{40}$/i.test(commitSha)) {
    throw new Error(`Invalid release commit SHA: ${commitSha || '(empty)'}`)
  }

  let help
  try {
    help = runGh(['attestation', 'verify', '--help'])
  } catch (err) {
    if (err?.code === 'ENOENT') throw new Error('GitHub CLI (gh) is not installed or not on PATH')
    throw new Error(
      'Installed GitHub CLI (gh) is too old to verify release attestations. Upgrade gh (e.g. `brew upgrade gh`).'
    )
  }
  const missingFlags = REQUIRED_ATTESTATION_FLAGS.filter(flag => !String(help).includes(flag))
  if (missingFlags.length) {
    throw new Error(
      `Installed GitHub CLI (gh) is too old: \`gh attestation verify\` is missing ${missingFlags.join(', ')}. Upgrade gh (e.g. \`brew upgrade gh\`).`
    )
  }

  // Only Cooper's own update-manifest .sig files (uploaded locally with --clobber) can lack a CI attestation.
  // Any other file — including unexpected .sig or .blockmap files — must pass attestation verification.
  const expectedSigs = new Set(manifests.map(manifest => `${manifest}.sig`))
  const entries = readdirSync(dir).sort()
  const leftoverSigs = []
  const verified = []

  for (const name of entries) {
    if (expectedSigs.has(name)) {
      leftoverSigs.push(name)
      continue
    }
    // Constrain by repo, release workflow, exact commit SHA, and GitHub-hosted runners.
    // Do not pin --source-ref: tag pushes sign with refs/tags/vX.Y.Z, while workflow_dispatch signs with refs/heads/<branch>.
    try {
      runGh([
        'attestation',
        'verify',
        join(dir, name),
        '--repo', REPO,
        '--signer-workflow', SIGNER_WORKFLOW,
        '--source-digest', commitSha,
        '--deny-self-hosted-runners'
      ])
    } catch (err) {
      const detail = err?.stderr?.toString?.().trim() || err?.message || String(err)
      throw new Error(`Attestation verification failed for ${name}: ${detail}`)
    }
    verified.push(name)
  }

  if (!verified.length) throw new Error('No release files found to verify')
  return { verified, leftoverSigs }
}

function newKey() {
  const found = spawnSync('security', ['find-generic-password', '-s', SERVICE])
  if (found.status === 0) throw new Error(`“${SERVICE}” is already in your Keychain`)
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const secret = privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64')
  // Through stdin, so other processes can't see it in the arguments. -T "" makes macOS ask before anything reads it.
  const added = spawnSync('security', ['-i'], { input: `add-generic-password -a cooper -s "${SERVICE}" -T "" -w "${secret}"\n`, encoding: 'utf8' })
  if (readKey() !== secret) throw new Error(`Couldn't save the key in your Keychain. ${added.stderr}`)
  const keys = JSON.parse(readFileSync(KEYS, 'utf8'))
  keys.push(publicKey.export({ format: 'der', type: 'spki' }).toString('base64'))
  writeFileSync(KEYS, JSON.stringify(keys, null, 2) + '\n')
  console.log(`Saved “${SERVICE}” in your Keychain and added its public half to src/main/update-keys.json.

Back it up now: open Keychain Access, find “${SERVICE}”, show the password and copy it to your
password manager. If it's lost, installed copies of Cooper can't update themselves again.`)
}

function readKey() {
  const found = spawnSync('security', ['find-generic-password', '-s', SERVICE, '-w'], { encoding: 'utf8' })
  if (found.status !== 0) throw new Error(`“${SERVICE}” isn't in this Mac's Keychain`)
  return found.stdout.trim()
}

export async function publish(tag, deps = {}) {
  const runGh = deps.runGh ?? defaultRunGh
  const ghRepo = (...args) => runGh([...args, '-R', REPO])
  const getKey = deps.readKey ?? readKey
  const readTrustedKeys = deps.readTrustedKeys ?? (() => JSON.parse(readFileSync(KEYS, 'utf8')))
  const confirm = deps.confirm ?? (async (prompt) => {
    const ask = createInterface({ input: process.stdin, output: process.stdout })
    try {
      return await ask.question(prompt)
    } finally {
      ask.close()
    }
  })
  const log = deps.log ?? console.log

  const version = tag.replace(/^v/, '')
  if (!/^\d+\.\d+\.\d+(-beta\.\d+)?$/.test(version)) throw new Error('Usage: npm run release:sign -- v1.2.3')
  tag = `v${version}`
  const view = () => JSON.parse(ghRepo('release', 'view', tag, '--json', 'isDraft,assets,name,url'))
  const release = view()
  if (!release.isDraft) throw new Error(`${tag} is already published`)
  const commit = runGh(['api', `repos/${REPO}/commits/refs/tags/${tag}`, '-q', '.sha + " " + (.commit.message | split("\\n")[0])']).trim()
  const commitSha = commit.split(' ')[0] ?? ''
  if (!/^[0-9a-f]{40}$/i.test(commitSha)) throw new Error(`Could not resolve commit SHA for ${tag}`)
  const dir = mkdtempSync(join(tmpdir(), 'cooper-sign-'))
  try {
    log(`Downloading ${release.assets.length} files…`)
    ghRepo('release', 'download', tag, '--dir', dir)
    const manifests = checkRelease(dir, version)
    log(`Verifying GitHub build attestations for ${tag} (${commitSha})…`)
    const { verified, leftoverSigs } = verifyAttestations(dir, commitSha, manifests, runGh)
    for (const sig of leftoverSigs) rmSync(join(dir, sig))
    const leftoverNote = leftoverSigs.length
      ? `\nFound leftover signature file(s) from a previous attempt (${leftoverSigs.join(', ')}); they will be replaced before publishing.`
      : ''
    log(`\n${release.name}\nBuilt from ${commit}\nVerified ${verified.length} files against GitHub build provenance and update manifests.${leftoverNote}\n`)
    const answer = await confirm(`Type ${version} to sign it and publish it to everyone: `)
    if (answer.trim() !== version) return log('Nothing was signed or published.')

    const key = createPrivateKey({ key: Buffer.from(getKey(), 'base64'), format: 'der', type: 'pkcs8' })
    const signatures = signManifests(dir, manifests, key, readTrustedKeys())
    ghRepo('release', 'upload', tag, ...signatures, '--clobber')
    // The draft must still hold exactly the files checked here.
    const files = readdirSync(dir)
    const same = () => {
      const { assets } = view()
      return assets.length === files.length && assets.every(({ name, digest }) => files.includes(name) && digest === `sha256:${hash(join(dir, name), 'sha256', 'hex')}`)
    }
    if (!same()) throw new Error('The draft changed while it was being checked. It was not published')
    ghRepo('release', 'edit', tag, '--draft=false', ...(version.includes('-beta.') ? [] : ['--latest']))
    if (!same()) throw new Error('The published files are not the ones that were checked. Look at the release now')
    log(`Published ${view().url}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv[2] === '--new-key') newKey()
    else await publish(process.argv[2] ?? '')
  } catch (err) {
    console.error(err.message)
    process.exit(1)
  }
}
