import { describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'
import { FuseV1Options, FuseVersion } from '@electron/fuses'

const require = createRequire(import.meta.url)
const { buildFuseConfig, resolvePackagedElectronPath } = require('./after-pack-fuses.cjs')

describe('after-pack-fuses', () => {
  it('enables security fuses and gates macOS cookie encryption on Developer ID signing', () => {
    const signedMac = buildFuseConfig({ platform: 'darwin', macSigned: true })
    expect(signedMac.version).toBe(FuseVersion.V1)
    expect(signedMac[FuseV1Options.RunAsNode]).toBe(false)
    expect(signedMac[FuseV1Options.EnableCookieEncryption]).toBe(true)
    expect(signedMac[FuseV1Options.EnableNodeOptionsEnvironmentVariable]).toBe(false)
    expect(signedMac[FuseV1Options.EnableNodeCliInspectArguments]).toBe(false)
    expect(signedMac[FuseV1Options.EnableEmbeddedAsarIntegrityValidation]).toBe(true)
    expect(signedMac[FuseV1Options.OnlyLoadAppFromAsar]).toBe(true)

    const adHocMac = buildFuseConfig({ platform: 'darwin', macSigned: false })
    expect(adHocMac[FuseV1Options.RunAsNode]).toBe(false)
    expect(adHocMac[FuseV1Options.EnableCookieEncryption]).toBe(false)

    expect(buildFuseConfig({ platform: 'win32', macSigned: false })[FuseV1Options.EnableCookieEncryption]).toBe(true)
    expect(buildFuseConfig({ platform: 'linux', macSigned: false })[FuseV1Options.EnableCookieEncryption]).toBe(true)
  })

  it('resolves the packaged Electron binary path per platform', () => {
    expect(
      resolvePackagedElectronPath({
        electronPlatformName: 'darwin',
        appOutDir: '/out/mac-arm64',
        packager: { appInfo: { productFilename: 'Cooper' }, executableName: 'cooper' }
      })
    ).toBe('/out/mac-arm64/Cooper.app')

    expect(
      resolvePackagedElectronPath({
        electronPlatformName: 'win32',
        appOutDir: '/out/win-unpacked',
        packager: { appInfo: { productFilename: 'Cooper Beta' }, executableName: 'cooper-beta' }
      })
    ).toBe('/out/win-unpacked/Cooper Beta.exe')

    expect(
      resolvePackagedElectronPath({
        electronPlatformName: 'linux',
        appOutDir: '/out/linux-unpacked',
        packager: { appInfo: { productFilename: 'Cooper' }, executableName: 'cooper' }
      })
    ).toBe('/out/linux-unpacked/cooper')
  })
})
