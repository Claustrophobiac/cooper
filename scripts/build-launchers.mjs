#!/usr/bin/env node
// Development launchers point at this checkout. Installed releases are self-contained.
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const PROJECT_DIR = resolve(__dirname, '..')
const DIST_DIR = join(PROJECT_DIR, 'dist')

const APP_ICON = join(PROJECT_DIR, 'src', 'main', 'assets', 'cooper-dev.png')

function buildIcns(destIcns) {
  const iconset = `${destIcns}.iconset`
  rmSync(iconset, { recursive: true, force: true })
  mkdirSync(iconset, { recursive: true })
  const basePng = join(iconset, 'icon_512x512@2x.png')
  copyFileSync(APP_ICON, basePng)
  const targets = [
    ['icon_16x16.png', 16],
    ['icon_16x16@2x.png', 32],
    ['icon_32x32.png', 32],
    ['icon_32x32@2x.png', 64],
    ['icon_128x128.png', 128],
    ['icon_128x128@2x.png', 256],
    ['icon_256x256.png', 256],
    ['icon_256x256@2x.png', 512],
    ['icon_512x512.png', 512]
  ]
  for (const [name, px] of targets) {
    execFileSync('/usr/bin/sips', ['-z', String(px), String(px), basePng, '--out', join(iconset, name)], {
      stdio: 'ignore'
    })
  }
  execFileSync('/usr/bin/iconutil', ['-c', 'icns', iconset, '-o', destIcns], { stdio: 'ignore' })
  rmSync(iconset, { recursive: true, force: true })
}

function buildLauncherApp({ name, bundleId }) {
  const appDir = join(DIST_DIR, `${name}.app`)
  const contents = join(appDir, 'Contents')
  const macos = join(contents, 'MacOS')
  const resources = join(contents, 'Resources')

  rmSync(appDir, { recursive: true, force: true })
  mkdirSync(macos, { recursive: true })
  mkdirSync(resources, { recursive: true })

  const icnsPath = join(resources, 'AppIcon.icns')
  buildIcns(icnsPath)

  const infoPlist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>${name}</string>
  <key>CFBundleDisplayName</key>
  <string>${name}</string>
  <key>CFBundleIdentifier</key>
  <string>${bundleId}</string>
  <key>CFBundleVersion</key>
  <string>1</string>
  <key>CFBundleShortVersionString</key>
  <string>0.1.0</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleExecutable</key>
  <string>launch</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>LSMinimumSystemVersion</key>
  <string>13.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`
  writeFileSync(join(contents, 'Info.plist'), infoPlist)

  const launchScript = `#!/bin/zsh
set -u
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.volta/bin:$HOME/.nodenv/shims:$PATH"
if [ -d "$HOME/.nvm/versions/node" ]; then
  LATEST_NVM="$(ls -1d "$HOME/.nvm/versions/node"/* 2>/dev/null | sort -V | tail -n 1)"
  [ -n "$LATEST_NVM" ] && export PATH="$LATEST_NVM/bin:$PATH"
fi
unset ELECTRON_RUN_AS_NODE

PROJECT_DIR=${JSON.stringify(PROJECT_DIR)}
LOG_FILE="$HOME/Library/Logs/Cooper Dev.log"
: > "$LOG_FILE"

if [ ! -d "$PROJECT_DIR" ]; then
  /usr/bin/osascript -e 'display alert "Cooper folder not found" message "Re-run npm run launcher from the project folder." as critical'
  exit 1
fi

cd "$PROJECT_DIR" || exit 1
exec "$PROJECT_DIR/node_modules/.bin/electron-vite" dev -w >>"$LOG_FILE" 2>&1
`
  const launchPath = join(macos, 'launch')
  writeFileSync(launchPath, launchScript)
  chmodSync(launchPath, 0o755)
  console.log(`Created ${appDir}`)
}

mkdirSync(DIST_DIR, { recursive: true })
if (process.platform === 'darwin') {
  buildLauncherApp({ name: 'Cooper Dev', bundleId: 'com.cooper.browser.devlauncher' })
} else if (process.platform === 'win32') {
  const shortcut = join(DIST_DIR, 'Cooper Dev.lnk')
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
    $ErrorActionPreference = 'Stop'
    $link = (New-Object -ComObject WScript.Shell).CreateShortcut($env:COOPER_SHORTCUT)
    $link.TargetPath = $env:COOPER_NODE
    $link.WorkingDirectory = $env:COOPER_PROJECT
    $link.Arguments = 'scripts/run-electron.mjs electron-vite dev -w'
    $link.IconLocation = (Join-Path $env:COOPER_PROJECT 'build/dev.ico')
    $link.WindowStyle = 7
    $link.Save()
  `], {
    env: { ...process.env, COOPER_SHORTCUT: shortcut, COOPER_NODE: process.execPath, COOPER_PROJECT: PROJECT_DIR }
  })
  console.log(`Created ${shortcut}`)
} else if (process.platform === 'linux') {
  const desktopPath = join(DIST_DIR, 'Cooper Dev.desktop')
  const iconPath = join(PROJECT_DIR, 'src', 'main', 'assets', 'cooper-dev-win.png')
  const escExec = (s) => `"${s.replace(/(["\\$`])/g, '\\$1')}"`
  const desktop = `[Desktop Entry]
Type=Application
Name=Cooper Dev
Comment=Cooper development build
Exec=${escExec(process.execPath)} ${escExec(join(PROJECT_DIR, 'scripts', 'run-electron.mjs'))} electron-vite dev -w
Path=${PROJECT_DIR}
Icon=${iconPath}
Terminal=false
Categories=Network;WebBrowser;
StartupWMClass=Cooper Dev
`
  writeFileSync(desktopPath, desktop)
  chmodSync(desktopPath, 0o755)
  console.log(`Created ${desktopPath}`)
} else {
  console.error('Launchers support macOS, Windows, and Linux. Run npm run dev on this platform.')
  process.exit(1)
}
