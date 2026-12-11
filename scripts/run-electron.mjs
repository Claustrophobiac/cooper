#!/usr/bin/env node
/**
 * Cross-platform runner for `electron` and `electron-vite` that clears
 * `ELECTRON_RUN_AS_NODE` without relying on POSIX `env -u`.
 */
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'

const require = createRequire(import.meta.url)
const [target, ...args] = process.argv.slice(2)

if (target !== 'electron' && target !== 'electron-vite') {
  console.error('Usage: node scripts/run-electron.mjs <electron|electron-vite> [args...]')
  process.exit(1)
}

const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE

let command
let spawnArgs

if (target === 'electron') {
  command = require('electron')
  spawnArgs = args
} else {
  const pkgPath = require.resolve('electron-vite/package.json')
  const pkg = require(pkgPath)
  const binRel = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin['electron-vite']
  command = process.execPath
  spawnArgs = [resolve(dirname(pkgPath), binRel), ...args]
}

const child = spawn(command, spawnArgs, { stdio: 'inherit', env })
child.on('error', (err) => {
  console.error(err)
  process.exit(1)
})
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal)
  process.exit(code ?? 0)
})
