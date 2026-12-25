const { join } = require('node:path')
const { flipFuses, FuseV1Options, FuseVersion } = require('@electron/fuses')

/**
 * Security fuse configuration applied to packaged Cooper binaries in electron-builder's
 * `afterPack` hook (before macOS code signing and notarization).
 */
function buildFuseConfig(opts = {}) {
  const platform = opts.platform ?? process.platform
  const macSigned =
    opts.macSigned ??
    Boolean(process.env.COOPER_MAC_SIGNED === '1' || process.env.CSC_LINK || process.env.CSC_NAME)
  // On macOS, EnableCookieEncryption binds Chromium's Keychain item to the app signature.
  // Ad-hoc builds change signature on every release and would re-prompt or drop sessions,
  // so enable it on Developer ID signed macOS builds and unconditionally on Windows/Linux.
  const encryptCookies = platform !== 'darwin' || macSigned
  return {
    version: FuseVersion.V1,
    resetAdHocDarwinSignature: true,
    // Prevent local processes from abusing Cooper's binary via ELECTRON_RUN_AS_NODE=1
    // to inherit Cooper's macOS TCC permissions (camera/mic) or Keychain access.
    [FuseV1Options.RunAsNode]: false,
    // Encrypt Chromium's cookie database via OS Keychain / DPAPI.
    [FuseV1Options.EnableCookieEncryption]: encryptCookies,
    // Block NODE_OPTIONS / --inspect code injection into the main process.
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    // Require app.asar integrity verification and refuse loose unpacked JS.
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    [FuseV1Options.LoadBrowserProcessSpecificV8Snapshot]: false,
    // Keep true while Cooper's renderer loads file:// ES modules via loadFile();
    // file:// subresources for web pages remain strictly scoped by local-files.ts.
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: true
  }
}

function resolvePackagedElectronPath(context) {
  const { electronPlatformName, appOutDir, packager } = context
  const productFilename = packager?.appInfo?.productFilename
  if (electronPlatformName === 'darwin') {
    return join(appOutDir, `${productFilename}.app`)
  }
  if (electronPlatformName === 'win32') {
    return join(appOutDir, `${productFilename}.exe`)
  }
  return join(appOutDir, packager.executableName)
}

async function afterPack(context) {
  const targetPath = resolvePackagedElectronPath(context)
  await flipFuses(targetPath, buildFuseConfig({ platform: context.electronPlatformName }))
}

module.exports = afterPack
module.exports.buildFuseConfig = buildFuseConfig
module.exports.resolvePackagedElectronPath = resolvePackagedElectronPath
