import { createPublicKey, verify } from 'node:crypto'
import type { ReleaseChannel } from '../shared/types'

export const GITHUB_OWNER = 'Claustrophobiac'
export const GITHUB_REPO = 'cooper'

export interface GitHubReleaseAsset {
  name: string
  browser_download_url: string
}

export interface GitHubReleaseSummary {
  name?: string
  tag_name: string
  prerelease: boolean
  draft: boolean
  html_url: string
  assets?: GitHubReleaseAsset[]
}

/** Determine whether this process is Cooper (stable), Cooper Beta, or Cooper Dev. */
export function detectReleaseChannel(isPackaged: boolean, version: string, appName: string): ReleaseChannel {
  if (!isPackaged) return 'dev'
  if (/-beta(?:\.|$)/i.test(version) || /\bbeta\b/i.test(appName)) return 'beta'
  return 'stable'
}

export interface ParsedSemver {
  major: number
  minor: number
  patch: number
  pre: (number | string)[]
}

export function parseSemver(raw: string): ParsedSemver | null {
  const clean = raw.trim().replace(/^v/i, '')
  const m = clean.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/)
  if (!m) return null
  const pre = m[4]
    ? m[4].split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : part))
    : []
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre
  }
}

/** Compare two SemVer strings: > 0 if `a > b`, < 0 if `a < b`, 0 if equal. */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a)
  const pb = parseSemver(b)
  if (!pa || !pb) return 0
  if (pa.major !== pb.major) return pa.major - pb.major
  if (pa.minor !== pb.minor) return pa.minor - pb.minor
  if (pa.patch !== pb.patch) return pa.patch - pb.patch
  if (pa.pre.length === 0 && pb.pre.length === 0) return 0
  if (pa.pre.length === 0) return 1
  if (pb.pre.length === 0) return -1
  const len = Math.max(pa.pre.length, pb.pre.length)
  for (let i = 0; i < len; i++) {
    const ai = pa.pre[i]
    const bi = pb.pre[i]
    if (ai === undefined) return -1
    if (bi === undefined) return 1
    if (ai === bi) continue
    if (typeof ai === 'number' && typeof bi === 'number') return ai - bi
    if (typeof ai === 'number') return -1
    if (typeof bi === 'number') return 1
    return ai < bi ? -1 : 1
  }
  return 0
}

export function releasePageUrl(version: string | null): string {
  const base = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`
  if (!version) return base
  const tag = version.startsWith('v') ? version : `v${version}`
  return `${base}/tag/${encodeURIComponent(tag)}`
}

/**
 * Squirrel.Mac only replaces an app bundle in place when it is signed with an
 * Apple Developer ID certificate. Ad-hoc (`identity: "-"`) or unsigned builds
 * must open the release page for a manual DMG download instead.
 */
export function isMacCodeSignatureAdHoc(codesignOutput: string): boolean {
  if (/Signature=adhoc/i.test(codesignOutput)) return true
  if (/code object is not signed/i.test(codesignOutput)) return true
  return !/Authority=Developer ID Application:/i.test(codesignOutput)
}

/** Pick the best macOS `.dmg` release asset for the given CPU architecture. */
export function pickMacDmgAsset(
  assets: GitHubReleaseAsset[] | undefined,
  arch: string
): { name: string; url: string } | null {
  if (!assets || assets.length === 0) return null
  const dmgs = assets.filter(
    (a) =>
      typeof a?.name === 'string' &&
      typeof a?.browser_download_url === 'string' &&
      /\.dmg$/i.test(a.name) &&
      !/\.blockmap$/i.test(a.name)
  )
  if (dmgs.length === 0) return null
  const normArch = arch === 'arm64' ? 'arm64' : 'x64'
  const archRe = normArch === 'arm64' ? /(?:^|[-_.])(arm64|aarch64)(?:[-_.]|$)/i : /(?:^|[-_.])(x64|x86_64|amd64)(?:[-_.]|$)/i
  const archMatch = dmgs.find((a) => archRe.test(a.name))
  if (archMatch) return { name: archMatch.name, url: archMatch.browser_download_url }
  const universalMatch = dmgs.find((a) => /(?:^|[-_.])universal(?:[-_.]|$)/i.test(a.name))
  if (universalMatch) return { name: universalMatch.name, url: universalMatch.browser_download_url }
  if (dmgs.length === 1) return { name: dmgs[0].name, url: dmgs[0].browser_download_url }
  return null
}

/** Pick the best Linux release asset (`.AppImage`, `.deb`, or `.rpm`) for the given CPU architecture. */
export function pickLinuxAsset(
  assets: GitHubReleaseAsset[] | undefined,
  arch: string,
  preferredExt?: 'AppImage' | 'deb' | 'rpm' | null
): { name: string; url: string } | null {
  if (!assets || assets.length === 0) return null
  const normArch = arch === 'arm64' ? 'arm64' : 'x64'
  const archRe =
    normArch === 'arm64'
      ? /(?:^|[-_.])(arm64|aarch64)(?:[-_.]|$)/i
      : /(?:^|[-_.])(x64|x86_64|amd64)(?:[-_.]|$)/i
  const exts: ('AppImage' | 'deb' | 'rpm')[] = preferredExt
    ? [preferredExt, ...(['AppImage', 'deb', 'rpm'] as const).filter((e) => e !== preferredExt)]
    : ['AppImage', 'deb', 'rpm']

  for (const ext of exts) {
    const extRe = new RegExp(`\\.${ext}$`, 'i')
    const matching = assets.filter(
      (a) =>
        typeof a?.name === 'string' &&
        typeof a?.browser_download_url === 'string' &&
        extRe.test(a.name) &&
        !/\.blockmap$/i.test(a.name)
    )
    if (matching.length === 0) continue
    const archMatch = matching.find((a) => archRe.test(a.name))
    if (archMatch) return { name: archMatch.name, url: archMatch.browser_download_url }
    if (matching.length === 1) return { name: matching[0].name, url: matching[0].browser_download_url }
  }
  return null
}

/** Whether an update file was signed with one of Cooper's update keys, and is for this version. */
export function isSignedManifest(manifest: string, signature: string, version: string, keys: string[]): boolean {
  if (/^version:\s*['"]?([^'"\s]+)/m.exec(manifest)?.[1] !== version.replace(/^v/i, '')) return false
  return keys.some(key => verify(null, Buffer.from(manifest),
    createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' }), Buffer.from(signature, 'base64')))
}

/** The update file that lists this installer's checksum, next to it in the same release. */
export function updateManifestUrl(version: string, platform: NodeJS.Platform, arch: string): string {
  const channel = /-beta(?:\.|$)/i.test(version) ? 'beta' : 'latest'
  const suffix = platform === 'darwin' ? '-mac' : platform === 'linux' ? (arch === 'arm64' ? '-linux-arm64' : '-linux') : ''
  return `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/download/v${version.replace(/^v/i, '')}/${channel}${suffix}.yml`
}

/** Reads one file's SHA-512 from an electron-builder update file. */
export function manifestChecksum(manifest: string, name: string): string | null {
  let current = ''
  for (const line of manifest.split(/\r?\n/)) {
    const [, key, value] = /^\s*(?:- )?(url|sha512):\s*['"]?([^'"\s]+)['"]?\s*$/.exec(line) ?? []
    if (key === 'url') current = value
    else if (key === 'sha512' && current === name && /^\s/.test(line)) return value
  }
  return null
}

/** Pick the newest matching GitHub release for a channel when falling back to the Releases API. */
export function pickNewestGitHubRelease(
  releases: GitHubReleaseSummary[],
  channel: 'stable' | 'beta',
  currentVersion: string
): { version: string; releaseUrl: string } | null {
  let best: { version: string; releaseUrl: string } | null = null
  for (const r of releases) {
    if (r.draft) continue
    const version = r.tag_name.replace(/^v/i, '')
    if (!parseSemver(version)) continue
    const isBetaTag = /-beta(?:\.|$)/i.test(version)
    if (channel === 'beta') {
      if (!r.prerelease && !isBetaTag) continue
    } else {
      if (r.prerelease || isBetaTag) continue
    }
    if (compareSemver(version, currentVersion) <= 0) continue
    if (!best || compareSemver(version, best.version) > 0) {
      best = { version, releaseUrl: r.html_url || releasePageUrl(version) }
    }
  }
  return best
}

export function friendlyUpdateError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '')
  if (/ERR_INTERNET_DISCONNECTED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNREFUSED|net::ERR_/i.test(raw)) {
    return 'Could not reach the update server. Check your internet connection.'
  }
  if (/404|Cannot find (?:latest|beta)(?:-mac|-linux(?:-arm64)?)?\.yml/i.test(raw)) {
    return 'No published update metadata was found yet for this release channel.'
  }
  if (/401|403|404.*github/i.test(raw)) {
    return 'Updates could not be fetched from GitHub.'
  }
  const firstLine = raw.split(/\r?\n/, 1)[0]?.trim() || 'Update check failed.'
  return firstLine.length > 140 ? `${firstLine.slice(0, 137)}…` : firstLine
}
