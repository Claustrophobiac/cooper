#!/usr/bin/env node
/**
 * Builds double-clickable macOS launcher apps in `dist/`:
 *  - `dist/Cooper.app`      — compiles the latest changes (~0.5s) and opens Cooper.
 *  - `dist/Cooper Dev.app`  — starts the live hot-reloading dev build.
 *
 * Drag either app into your Dock or Applications folder, or open from Finder / Spotlight.
 */
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'

const __dirname = dirname(fileURLToPath(import.meta.url))
const PROJECT_DIR = resolve(__dirname, '..')
const DIST_DIR = join(PROJECT_DIR, 'dist')

// ── Minimal pure-Node PNG encoder for a crisp macOS .icns icon ──

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const t = Buffer.from(type, 'ascii')
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0)
  return Buffer.concat([len, t, data, crc])
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc(height * (1 + width * 4))
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 4)] = 0
    rgba.copy(raw, y * (1 + width * 4) + 1, y * width * 4, (y + 1) * width * 4)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0))])
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v))
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Distance from point (px, py) to segment (ax, ay)-(bx, by). */
function distSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  const t = len2 > 0 ? clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1) : 0
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** Renders a 512×512 macOS squircle icon with Cooper's branching trail mark. */
function renderIconPng(isDev) {
  const size = 512
  const buf = Buffer.alloc(size * size * 4)

  // Olive-lime Cooper tint for normal build; deep slate/charcoal with lime accent for Dev.
  const topCol = isDev ? [44, 48, 42] : [229, 232, 198]
  const botCol = isDev ? [26, 29, 25] : [201, 207, 162]
  const markCol = isDev ? [216, 232, 146] : [35, 42, 26]
  const accentCol = isDev ? [246, 192, 92] : [96, 124, 52]

  const half = size * 0.5
  const pad = size * 0.095
  const rHalf = half - pad
  const corner = rHalf * 0.44 // macOS squircle-like superellipse

  for (let y = 0; y < size; y++) {
    const ny = (y + 0.5) / size
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5) / size
      const dx = Math.abs(x + 0.5 - half)
      const dy = Math.abs(y + 0.5 - half)

      // Smooth rounded-square SDF
      const qx = dx - (rHalf - corner)
      const qy = dy - (rHalf - corner)
      const sd = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - corner
      const alpha = 1 - smoothstep(-1.2, 1.2, sd)
      if (alpha <= 0.001) continue

      const grad = clamp(ny * 1.1 - 0.05, 0, 1)
      let r = topCol[0] + (botCol[0] - topCol[0]) * grad
      let g = topCol[1] + (botCol[1] - topCol[1]) * grad
      let b = topCol[2] + (botCol[2] - topCol[2]) * grad

      // Subtle inner rim highlight
      const rim = smoothstep(-5.5, -1.5, sd) * (1 - smoothstep(-1.5, 0.5, sd))
      const rimGain = isDev ? 22 : 18
      r = clamp(r + rim * rimGain, 0, 255)
      g = clamp(g + rim * rimGain, 0, 255)
      b = clamp(b + rim * rimGain, 0, 255)

      // Branching trail glyph (normalized coords 0..1)
      const stroke = 0.036
      const dTrunk = distSeg(nx, ny, 0.34, 0.28, 0.34, 0.72)
      const dBranch1 = distSeg(nx, ny, 0.34, 0.48, 0.64, 0.34)
      const dBranch2 = distSeg(nx, ny, 0.34, 0.56, 0.64, 0.68)
      const dLine = Math.min(dTrunk, dBranch1, dBranch2)

      // Trail nodes (circles)
      const dRoot = Math.hypot(nx - 0.34, ny - 0.28) - 0.068
      const dLeaf1 = Math.hypot(nx - 0.64, ny - 0.34) - 0.062
      const dLeaf2 = Math.hypot(nx - 0.64, ny - 0.68) - 0.062
      const dEnd = Math.hypot(nx - 0.34, ny - 0.72) - 0.052

      const lineCov = 1 - smoothstep(stroke - 0.003, stroke + 0.003, dLine)
      const markNodeCov = 1 - smoothstep(-0.003, 0.003, Math.min(dRoot, dLeaf2, dEnd))
      const accentNodeCov = 1 - smoothstep(-0.003, 0.003, dLeaf1)

      const mCov = Math.max(lineCov, markNodeCov)
      if (mCov > 0) {
        r = r * (1 - mCov) + markCol[0] * mCov
        g = g * (1 - mCov) + markCol[1] * mCov
        b = b * (1 - mCov) + markCol[2] * mCov
      }
      if (accentNodeCov > 0) {
        r = r * (1 - accentNodeCov) + accentCol[0] * accentNodeCov
        g = g * (1 - accentNodeCov) + accentCol[1] * accentNodeCov
        b = b * (1 - accentNodeCov) + accentCol[2] * accentNodeCov
      }

      const idx = (y * size + x) * 4
      buf[idx] = Math.round(r)
      buf[idx + 1] = Math.round(g)
      buf[idx + 2] = Math.round(b)
      buf[idx + 3] = Math.round(alpha * 255)
    }
  }
  return encodePng(size, size, buf)
}

function buildIcns(destIcns, isDev) {
  const iconset = `${destIcns}.iconset`
  rmSync(iconset, { recursive: true, force: true })
  mkdirSync(iconset, { recursive: true })
  const basePng = join(iconset, 'icon_512x512.png')
  writeFileSync(basePng, renderIconPng(isDev))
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
  buildIcns(icnsPath, mode === 'dev')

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
