import { describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { FuseV1Options, FuseVersion } from '@electron/fuses'

const require = createRequire(import.meta.url)
const { buildFuseConfig, resolvePackagedElectronPath } = require('./after-pack-fuses.cjs')

describe('after-pack-fuses', () => {
  it('enables security fuses and keeps cookie encryption disabled for profile compatibility', () => {
    const config = buildFuseConfig()
    expect(config.version).toBe(FuseVersion.V1)
    expect(config.resetAdHocDarwinSignature).toBe(true)
    expect(config[FuseV1Options.RunAsNode]).toBe(false)
    expect(config[FuseV1Options.EnableCookieEncryption]).toBe(false)
    expect(config[FuseV1Options.EnableNodeOptionsEnvironmentVariable]).toBe(false)
    expect(config[FuseV1Options.EnableNodeCliInspectArguments]).toBe(false)
    expect(config[FuseV1Options.EnableEmbeddedAsarIntegrityValidation]).toBe(true)
    expect(config[FuseV1Options.OnlyLoadAppFromAsar]).toBe(true)
    expect(config[FuseV1Options.LoadBrowserProcessSpecificV8Snapshot]).toBe(false)
    expect(config[FuseV1Options.GrantFileProtocolExtraPrivileges]).toBe(true)
  })

  it('resolves the packaged Electron binary path per platform', () => {
    expect(
      resolvePackagedElectronPath({
        electronPlatformName: 'darwin',
        appOutDir: '/out/mac-arm64',
        packager: { appInfo: { productFilename: 'Cooper' }, executableName: 'cooper' }
      })
    ).toBe(join('/out/mac-arm64', 'Cooper.app'))

    expect(
      resolvePackagedElectronPath({
        electronPlatformName: 'win32',
        appOutDir: '/out/win-unpacked',
        packager: { appInfo: { productFilename: 'Cooper Beta' }, executableName: 'cooper-beta' }
      })
    ).toBe(join('/out/win-unpacked', 'Cooper Beta.exe'))

    expect(
      resolvePackagedElectronPath({
        electronPlatformName: 'linux',
        appOutDir: '/out/linux-unpacked',
        packager: { appInfo: { productFilename: 'Cooper' }, executableName: 'cooper' }
      })
    ).toBe(join('/out/linux-unpacked', 'cooper'))
  })
})
