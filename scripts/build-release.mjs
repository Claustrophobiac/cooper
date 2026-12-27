import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const rawArgs = process.argv.slice(2)

let channel = 'stable'
let platform = process.platform === 'win32' ? 'win' : process.platform === 'linux' ? 'linux' : 'mac'
let publish = 'never'
let skipBuild = false
const extraBuilderArgs = []

for (let i = 0; i < rawArgs.length; i++) {
  const a = rawArgs[i]
  if (a === '--channel' && rawArgs[i + 1]) {
    channel = rawArgs[++i]
  } else if (a === '--platform' && rawArgs[i + 1]) {
    platform = rawArgs[++i]
  } else if (a === '--publish' && rawArgs[i + 1]) {
    publish = rawArgs[++i]
  } else if (a === '--skip-build') {
    skipBuild = true
  } else {
    extraBuilderArgs.push(a)
  }
}

if (channel !== 'stable' && channel !== 'beta') {
  console.error(`Unknown --channel "${channel}". Expected "stable" or "beta".`)
  process.exit(1)
}
if (publish !== 'never' || extraBuilderArgs.some(arg => /^(-p|--publish)(=|$)/.test(arg))) {
  console.error('Local builds cannot publish. Use the GitHub Release workflow.')
  process.exit(1)
}
if (platform !== 'mac' && platform !== 'win' && platform !== 'linux') {
  console.error(`Unknown --platform "${platform}". Expected "mac", "win", or "linux".`)
  process.exit(1)
}

// What's New: every stable release needs notes for its version, or the badge would lead nowhere.
{
  const { version } = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'))
  const base = version.replace(/-.*$/, '')
  const changelog = readFileSync(resolve(ROOT, 'src/shared/changelog.ts'), 'utf8')
  const noted = new Set([...changelog.matchAll(/^\s*version:\s*'([^']+)'/gm)].map((m) => m[1]))
  if (!noted.has(version) && !noted.has(base)) {
    const msg = `No What's New entry for ${version} in src/shared/changelog.ts.`
    if (channel === 'stable') {
      console.error(`${msg} Add one before releasing.`)
      process.exit(1)
    }
    console.warn(`Warning: ${msg}`)
  }

  // The What's New card: a headline in the entry, and a screenshot of the feature committed with the
  // release. A release that only polishes sets polish: true and uses the shared picture.
  const key = noted.has(version) ? version : base
  const starts = [...changelog.matchAll(/^\s*version:\s*'([^']+)'/gm)]
  const at = starts.findIndex((m) => m[1] === key)
  if (at !== -1) {
    const entry = changelog.slice(starts[at].index, starts[at + 1]?.index ?? changelog.length)
    const photo = `src/renderer/src/assets/whats-new/${key}.png`
    const missing = [
      !/^\s*spotlight:\s*\{\s*headline:\s*'[^']+'/m.test(entry) && `a spotlight headline in the ${key} entry of src/shared/changelog.ts`,
      // A polish-only release uses the shared picture, and an agent one the live face.
      !/\b(polish|agent):\s*true\b/.test(entry) && !existsSync(resolve(ROOT, photo)) &&
        `the screenshot ${photo} (or polish: true in its spotlight for a release with no new feature, or agent: true for the agent's face)`
    ].filter(Boolean)
    if (missing.length) {
      const msg = `The What's New card needs ${missing.join(' and ')}.`
      if (channel === 'stable') {
        console.error(`${msg} Add it before releasing.`)
        process.exit(1)
      }
      console.warn(`Warning: ${msg}`)
    }
  }
}

function run(bin, args, env = process.env) {
  const cmd = process.platform === 'win32' ? `${bin}.cmd` : bin
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    stdio: 'inherit',
    env,
    shell: process.platform === 'win32'
  })
  if (res.status !== 0) process.exit(res.status ?? 1)
}

if (!skipBuild) {
  run('npx', ['electron-vite', 'build', '--outDir', 'out-release'])
}

const configFile = channel === 'beta' ? 'electron-builder-beta.yml' : 'electron-builder.yml'
const builderArgs = ['electron-builder', '--config', configFile, '--publish', publish]

// Strip empty-string signing/notarization vars (GitHub Actions passes unset secrets as "").
const builderEnv = { ...process.env }
for (const key of [
  'CSC_LINK',
  'CSC_KEY_PASSWORD',
  'CSC_NAME',
  'WIN_CSC_LINK',
  'WIN_CSC_KEY_PASSWORD',
  'APPLE_API_KEY',
  'APPLE_API_KEY_ID',
  'APPLE_API_ISSUER',
  'APPLE_ID',
  'APPLE_APP_SPECIFIC_PASSWORD',
  'APPLE_TEAM_ID'
]) {
  if (!builderEnv[key]?.trim()) delete builderEnv[key]
}

if (platform === 'mac') {
  const hasExplicitArch = extraBuilderArgs.some((a) => a === '--arm64' || a === '--x64' || a === '--universal')
  builderArgs.push('--mac', ...(hasExplicitArch ? [] : ['--arm64', '--x64']))
  const hasAppleSigning = Boolean(builderEnv.CSC_LINK || builderEnv.CSC_NAME)
  if (!hasAppleSigning) {
    // Local & pre-Developer-ID builds use ad-hoc signing so they package cleanly without a cert.
    // Ad-hoc builds keep disable-library-validation (entitlements.mac.plist) so dyld loads Electron Framework.
    builderEnv.CSC_IDENTITY_AUTO_DISCOVERY = 'false'
    builderArgs.push('-c.mac.identity=-', '-c.mac.notarize=false')
  } else {
    const hasNotarize = Boolean(
      (builderEnv.APPLE_API_KEY && builderEnv.APPLE_API_KEY_ID && builderEnv.APPLE_API_ISSUER) ||
        (builderEnv.APPLE_ID && builderEnv.APPLE_APP_SPECIFIC_PASSWORD && builderEnv.APPLE_TEAM_ID)
    )
    // Developer ID signed builds enforce Library Validation.
    builderArgs.push(
      '-c.mac.entitlements=build/entitlements.mac.signed.plist',
      '-c.mac.entitlementsInherit=build/entitlements.mac.signed.plist',
      `-c.mac.notarize=${hasNotarize ? 'true' : 'false'}`
    )
  }
} else if (platform === 'win') {
  builderArgs.push('--win', '--x64')
} else {
  const hasExplicitArch = extraBuilderArgs.some((a) => a === '--arm64' || a === '--x64')
  builderArgs.push('--linux', ...(hasExplicitArch ? [] : ['--x64', '--arm64']))
}

// Optional Cloudflare R2 / custom domain update feed override (e.g. https://updates.yourdomain.com).
const customBaseUrl = builderEnv.COOPER_UPDATE_BASE_URL?.replace(/\/+$/, '')
if (customBaseUrl) {
  builderArgs.push(
    '-c.publish.provider=generic',
    `-c.publish.url=${customBaseUrl}/${channel}`,
    `-c.publish.channel=${channel === 'beta' ? 'beta' : 'latest'}`
  )
}

// The legacy macOS packaging tools are Intel-only. Use native tools when
// cross-building previews on Apple Silicon, leaving native CI builds unchanged.
if (process.platform === 'darwin' && process.arch === 'arm64') {
  if (platform === 'win') builderArgs.push('-c.toolsets.nsis=1.2.1')
  if (platform === 'linux') builderArgs.push('-c.toolsets.appimage=1.0.3')
}
builderArgs.push(...extraBuilderArgs)
run('npx', builderArgs, builderEnv)
