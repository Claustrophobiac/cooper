import { generateKeyPairSync, sign } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  compareSemver,
  detectReleaseChannel,
  friendlyUpdateError,
  isMacCodeSignatureAdHoc,
  isSignedManifest,
  manifestChecksum,
  pickLinuxAsset,
  pickMacDmgAsset,
  pickNewestGitHubRelease,
  releasePageUrl,
  updateManifestUrl,
  type GitHubReleaseAsset,
  type GitHubReleaseSummary
} from './updater-logic'

describe('detectReleaseChannel', () => {
  it('detects dev when unpackaged', () => {
    expect(detectReleaseChannel(false, '0.1.0', 'Cooper')).toBe('dev')
    expect(detectReleaseChannel(false, '0.2.0-beta.1', 'Cooper Beta')).toBe('dev')
  })

  it('detects beta from semver prerelease or app name', () => {
    expect(detectReleaseChannel(true, '0.2.0-beta.1', 'Cooper Beta')).toBe('beta')
    expect(detectReleaseChannel(true, '0.2.0-beta.1', 'Cooper')).toBe('beta')
    expect(detectReleaseChannel(true, '0.2.0', 'Cooper Beta')).toBe('beta')
  })

  it('detects stable for packaged non-beta builds', () => {
    expect(detectReleaseChannel(true, '0.1.0', 'Cooper')).toBe('stable')
    expect(detectReleaseChannel(true, '1.2.3', 'Cooper')).toBe('stable')
  })
})

describe('compareSemver', () => {
  it('orders major, minor, patch, and beta prereleases properly', () => {
    expect(compareSemver('0.2.0', '0.1.9')).toBeGreaterThan(0)
    expect(compareSemver('0.2.0', '0.2.0-beta.5')).toBeGreaterThan(0)
    expect(compareSemver('0.2.0-beta.2', '0.2.0-beta.1')).toBeGreaterThan(0)
    expect(compareSemver('0.2.0-beta.10', '0.2.0-beta.2')).toBeGreaterThan(0)
    expect(compareSemver('v0.2.0-beta.1', '0.2.0-beta.1')).toBe(0)
    expect(compareSemver('0.1.0', '0.2.0-beta.1')).toBeLessThan(0)
  })
})

describe('isMacCodeSignatureAdHoc', () => {
  it('flags ad-hoc and unsigned outputs', () => {
    expect(isMacCodeSignatureAdHoc('Identifier=com.cooper.browser\nSignature=adhoc')).toBe(true)
    expect(isMacCodeSignatureAdHoc('/Applications/Cooper.app: code object is not signed at all')).toBe(true)
    expect(isMacCodeSignatureAdHoc('')).toBe(true)
  })

  it('accepts Developer ID Application signatures', () => {
    const signed = [
      'Executable=/Applications/Cooper.app/Contents/MacOS/Cooper',
      'Authority=Developer ID Application: Cooper Labs (TEAMID1234)',
      'Authority=Developer ID Certification Authority',
      'Authority=Apple Root CA'
    ].join('\n')
    expect(isMacCodeSignatureAdHoc(signed)).toBe(false)
  })
})

describe('pickNewestGitHubRelease', () => {
  const releases: GitHubReleaseSummary[] = [
    { tag_name: 'v0.3.0-beta.1', prerelease: true, draft: true, html_url: 'https://example.com/draft' },
    { tag_name: 'v0.2.0', prerelease: false, draft: false, html_url: 'https://example.com/0.2.0' },
    { tag_name: 'v0.2.1-beta.2', prerelease: true, draft: false, html_url: 'https://example.com/0.2.1-beta.2' },
    { tag_name: 'v0.2.1-beta.1', prerelease: true, draft: false, html_url: 'https://example.com/0.2.1-beta.1' },
    { tag_name: 'v0.1.5', prerelease: false, draft: false, html_url: 'https://example.com/0.1.5' }
  ]

  it('picks only non-draft stable releases for stable channel', () => {
    expect(pickNewestGitHubRelease(releases, 'stable', '0.1.5')).toEqual({
      version: '0.2.0',
      releaseUrl: 'https://example.com/0.2.0'
    })
    expect(pickNewestGitHubRelease(releases, 'stable', '0.2.0')).toBeNull()
  })

  it('picks only non-draft beta prereleases for beta channel', () => {
    expect(pickNewestGitHubRelease(releases, 'beta', '0.2.1-beta.1')).toEqual({
      version: '0.2.1-beta.2',
      releaseUrl: 'https://example.com/0.2.1-beta.2'
    })
    expect(pickNewestGitHubRelease(releases, 'beta', '0.2.1-beta.2')).toBeNull()
  })
})

describe('pickMacDmgAsset', () => {
  const assets: GitHubReleaseAsset[] = [
    { name: 'Cooper-0.2.0-arm64.dmg.blockmap', browser_download_url: 'https://example.com/arm64.dmg.blockmap' },
    { name: 'Cooper-0.2.0-arm64.dmg', browser_download_url: 'https://example.com/arm64.dmg' },
    { name: 'Cooper-0.2.0-x64.dmg', browser_download_url: 'https://example.com/x64.dmg' },
    { name: 'Cooper-0.2.0-arm64.zip', browser_download_url: 'https://example.com/arm64.zip' }
  ]

  it('picks matching arch dmg and ignores blockmaps/zips', () => {
    expect(pickMacDmgAsset(assets, 'arm64')).toEqual({
      name: 'Cooper-0.2.0-arm64.dmg',
      url: 'https://example.com/arm64.dmg'
    })
    expect(pickMacDmgAsset(assets, 'x64')).toEqual({
      name: 'Cooper-0.2.0-x64.dmg',
      url: 'https://example.com/x64.dmg'
    })
  })

  it('falls back to universal dmg or single dmg', () => {
    const universal: GitHubReleaseAsset[] = [
      { name: 'Cooper-0.2.0-universal.dmg', browser_download_url: 'https://example.com/universal.dmg' }
    ]
    expect(pickMacDmgAsset(universal, 'arm64')).toEqual({
      name: 'Cooper-0.2.0-universal.dmg',
      url: 'https://example.com/universal.dmg'
    })
    expect(pickMacDmgAsset([], 'arm64')).toBeNull()
  })
})

describe('pickLinuxAsset', () => {
  const assets: GitHubReleaseAsset[] = [
    { name: 'Cooper-0.2.0-x86_64.AppImage.blockmap', browser_download_url: 'https://example.com/x86_64.AppImage.blockmap' },
    { name: 'Cooper-0.2.0-x86_64.AppImage', browser_download_url: 'https://example.com/x86_64.AppImage' },
    { name: 'Cooper-0.2.0-arm64.AppImage', browser_download_url: 'https://example.com/arm64.AppImage' },
    { name: 'Cooper-0.2.0-amd64.deb', browser_download_url: 'https://example.com/amd64.deb' },
    { name: 'Cooper-0.2.0-aarch64.rpm', browser_download_url: 'https://example.com/aarch64.rpm' }
  ]

  it('picks matching arch and preferred format while ignoring blockmaps', () => {
    expect(pickLinuxAsset(assets, 'x64')).toEqual({
      name: 'Cooper-0.2.0-x86_64.AppImage',
      url: 'https://example.com/x86_64.AppImage'
    })
    expect(pickLinuxAsset(assets, 'x64', 'deb')).toEqual({
      name: 'Cooper-0.2.0-amd64.deb',
      url: 'https://example.com/amd64.deb'
    })
    expect(pickLinuxAsset(assets, 'arm64', 'rpm')).toEqual({
      name: 'Cooper-0.2.0-aarch64.rpm',
      url: 'https://example.com/aarch64.rpm'
    })
  })
})

describe('releasePageUrl & friendlyUpdateError', () => {
  it('builds GitHub tag URLs', () => {
    expect(releasePageUrl('0.2.0-beta.1')).toBe('https://github.com/Claustrophobiac/cooper/releases/tag/v0.2.0-beta.1')
    expect(releasePageUrl(null)).toBe('https://github.com/Claustrophobiac/cooper/releases')
  })

  it('formats common updater errors concisely', () => {
    expect(friendlyUpdateError(new Error('net::ERR_INTERNET_DISCONNECTED'))).toContain('internet connection')
    expect(friendlyUpdateError(new Error('Cannot find beta-mac.yml in the latest release artifacts'))).toContain(
      'update metadata'
    )
    expect(friendlyUpdateError(new Error('Cannot find latest-linux-arm64.yml in the latest release artifacts'))).toContain(
      'update metadata'
    )
  })
})

describe('installer checksum', () => {
  const manifest = `version: 0.1.37
files:
  - url: Cooper-0.1.37-arm64.zip
    sha512: zip+/=
    size: 1
  - url: Cooper-0.1.37-arm64.dmg
    sha512: dmg+/==
    size: 2
path: Cooper-0.1.37-x64.dmg
sha512: top==
`
  it('reads the checksum listed for that file only', () => {
    expect(manifestChecksum(manifest, 'Cooper-0.1.37-arm64.dmg')).toBe('dmg+/==')
    expect(manifestChecksum(manifest.replace(/\n/g, '\r\n'), 'Cooper-0.1.37-arm64.zip')).toBe('zip+/=')
    expect(manifestChecksum(manifest, 'Cooper-0.1.37-x64.dmg')).toBeNull()
    expect(manifestChecksum('<html>', 'Cooper-0.1.37-arm64.dmg')).toBeNull()
  })

  it.each([
    ['0.1.37', 'darwin', 'arm64', 'v0.1.37/latest-mac.yml'],
    ['0.1.37', 'linux', 'x64', 'v0.1.37/latest-linux.yml'],
    ['0.1.37', 'linux', 'arm64', 'v0.1.37/latest-linux-arm64.yml'],
    ['0.1.38-beta.1', 'darwin', 'x64', 'v0.1.38-beta.1/beta-mac.yml']
  ] as const)('%s on %s %s', (version, platform, arch, end) => {
    expect(updateManifestUrl(version, platform, arch)).toMatch(new RegExp(`/releases/download/${end}$`))
  })
})

it('accepts an update file only from a trusted key, unchanged and for that version', () => {
  const pair = () => {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519')
    return { key: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'), sign: (text: string) => sign(null, Buffer.from(text), privateKey).toString('base64') + '\n' }
  }
  const ours = pair(), next = pair(), other = pair()
  const text = 'version: 1.2.0\nfiles:\n  - url: a.dmg\n    sha512: x==\n'
  expect(isSignedManifest(text, ours.sign(text), '1.2.0', [ours.key])).toBe(true)
  expect(isSignedManifest(text, next.sign(text), '1.2.0', [ours.key, next.key])).toBe(true)
  expect(isSignedManifest(text, other.sign(text), '1.2.0', [ours.key])).toBe(false)
  expect(isSignedManifest(text.replace('x==', 'y=='), ours.sign(text), '1.2.0', [ours.key])).toBe(false)
  expect(isSignedManifest(text, ours.sign(text), '1.3.0', [ours.key])).toBe(false)
  expect(isSignedManifest(text, '', '1.2.0', [ours.key])).toBe(false)
  expect(isSignedManifest(text, '<html>', '1.2.0', [ours.key])).toBe(false)
})
