const { join } = require('node:path')
const { flipFuses, FuseV1Options, FuseVersion } = require('@electron/fuses')

/**
 * Security fuse configuration applied to packaged Cooper binaries in electron-builder's
 * `afterPack` hook (before macOS code signing and notarization).
 */
function buildFuseConfig() {
  return {
    version: FuseVersion.V1,
    resetAdHocDarwinSignature: true,
    // Prevent local processes from abusing Cooper's binary via ELECTRON_RUN_AS_NODE=1
    // to inherit Cooper's macOS TCC permissions (camera/mic) or Keychain access.
    [FuseV1Options.RunAsNode]: false,
    // Kept off for now: the fuse is one-way, Stable and Beta share one profile
    // (src/main/profile-switch.ts), and released Stable builds cannot read encrypted
    // cookies, so switching Beta to Stable would sign people out. Re-enable once
    // every build that can open the profile supports it.
    [FuseV1Options.EnableCookieEncryption]: false,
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
  await flipFuses(targetPath, buildFuseConfig())
}

module.exports = afterPack
module.exports.buildFuseConfig = buildFuseConfig
module.exports.resolvePackagedElectronPath = resolvePackagedElectronPath
