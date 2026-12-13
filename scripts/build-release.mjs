import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const rawArgs = process.argv.slice(2)

let channel = 'stable'
let platform = process.platform === 'win32' ? 'win' : 'mac'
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
if (platform !== 'mac' && platform !== 'win') {
  console.error(`Unknown --platform "${platform}". Expected "mac" or "win".`)
  process.exit(1)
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

if (platform === 'mac') {
  const hasExplicitArch = extraBuilderArgs.some((a) => a === '--arm64' || a === '--x64' || a === '--universal')
  builderArgs.push('--mac', ...(hasExplicitArch ? [] : ['--arm64', '--x64']))
  const hasAppleSigning = Boolean(process.env.CSC_LINK || process.env.CSC_NAME)
  if (!hasAppleSigning) {
    // Local & pre-Developer-ID builds use ad-hoc signing so they package cleanly without a cert.
    builderArgs.push('-c.mac.identity=-', '-c.mac.notarize=false')
  } else {
    const hasNotarize = Boolean(
      (process.env.APPLE_API_KEY && process.env.APPLE_API_KEY_ID && process.env.APPLE_API_ISSUER) ||
        (process.env.APPLE_ID && process.env.APPLE_APP_SPECIFIC_PASSWORD && process.env.APPLE_TEAM_ID)
    )
    builderArgs.push(`-c.mac.notarize=${hasNotarize ? 'true' : 'false'}`)
  }
} else {
  builderArgs.push('--win', '--x64')
}

// Optional Cloudflare R2 / custom domain update feed override (e.g. https://updates.yourdomain.com).
const customBaseUrl = process.env.COOPER_UPDATE_BASE_URL?.replace(/\/+$/, '')
if (customBaseUrl) {
  builderArgs.push(
    '-c.publish.provider=generic',
    `-c.publish.url=${customBaseUrl}/${channel}`,
    `-c.publish.channel=${channel === 'beta' ? 'beta' : 'latest'}`
  )
}

builderArgs.push(...extraBuilderArgs)
run('npx', builderArgs)
