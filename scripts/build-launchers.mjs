#!/usr/bin/env node
/**
 * Builds double-clickable macOS launcher apps in `dist/`:
 *  - `dist/Cooper.app`      — compiles the latest changes (~0.5s) and opens Cooper.
 *  - `dist/Cooper Dev.app`  — starts the live hot-reloading dev build.
 *
 * Drag either app into your Dock or Applications folder, or open from Finder / Spotlight.
 */
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const PROJECT_DIR = resolve(__dirname, '..')
const DIST_DIR = join(PROJECT_DIR, 'dist')

const APP_ICON = join(PROJECT_DIR, 'src', 'main', 'assets', 'cooper.png')

function buildIcns(destIcns) {
  const iconset = `${destIcns}.iconset`
  rmSync(iconset, { recursive: true, force: true })
  mkdirSync(iconset, { recursive: true })
  const basePng = join(iconset, 'icon_512x512.png')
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
    ['icon_512x512@2x.png', 512]
  ]
  for (const [name, px] of targets) {
    execFileSync('/usr/bin/sips', ['-z', String(px), String(px), basePng, '--out', join(iconset, name)], {
      stdio: 'ignore'
    })
  }
  execFileSync('/usr/bin/iconutil', ['-c', 'icns', iconset, '-o', destIcns], { stdio: 'ignore' })
  rmSync(iconset, { recursive: true, force: true })
}

function buildLauncherApp({ name, bundleId, mode }) {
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

  const logFile = mode === 'dev' ? '/tmp/cooper-dev.log' : '/tmp/cooper.log'
  const runBody =
    mode === 'dev'
      ? `exec "$PROJECT_DIR/node_modules/.bin/electron-vite" dev -w >>"$LOG_FILE" 2>&1`
      : `if ! "$PROJECT_DIR/node_modules/.bin/electron-vite" build >>"$LOG_FILE" 2>&1; then
  /usr/bin/osascript -e 'display alert "Cooper build failed" message "Check /tmp/cooper.log for details." as critical'
  exit 1
fi
exec "$PROJECT_DIR/node_modules/.bin/electron" "$PROJECT_DIR" >>"$LOG_FILE" 2>&1`

  const launchScript = `#!/bin/zsh
set -u
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.volta/bin:$HOME/.nodenv/shims:$PATH"
if [ -d "$HOME/.nvm/versions/node" ]; then
  LATEST_NVM="$(ls -1d "$HOME/.nvm/versions/node"/* 2>/dev/null | sort -V | tail -n 1)"
  [ -n "$LATEST_NVM" ] && export PATH="$LATEST_NVM/bin:$PATH"
fi
unset ELECTRON_RUN_AS_NODE

PROJECT_DIR=${JSON.stringify(PROJECT_DIR)}
LOG_FILE=${JSON.stringify(logFile)}
: > "$LOG_FILE"

if [ ! -d "$PROJECT_DIR" ]; then
  /usr/bin/osascript -e 'display alert "Cooper folder not found" message "Re-run npm run launcher from the project folder." as critical'
  exit 1
fi

cd "$PROJECT_DIR" || exit 1
${runBody}
`
  const launchPath = join(macos, 'launch')
  writeFileSync(launchPath, launchScript)
  chmodSync(launchPath, 0o755)
  console.log(`Created ${appDir}`)
}

if (process.platform !== 'darwin') {
  console.error('`npm run launcher` builds macOS .app bundles only. On Windows, run `npm start` or `npm run dev`.')
  process.exit(1)
}

mkdirSync(DIST_DIR, { recursive: true })
buildLauncherApp({ name: 'Cooper', bundleId: 'com.cooper.browser.launcher', mode: 'build' })
buildLauncherApp({ name: 'Cooper Dev', bundleId: 'com.cooper.browser.devlauncher', mode: 'dev' })
