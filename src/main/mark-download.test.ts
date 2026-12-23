import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { markDownloaded } from './mark-download'

let dir = ''
let file = ''
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cooper-mark-'))
  file = join(dir, "It's an app (2).txt")
  writeFileSync(file, 'x')
})
afterEach(() => { rmSync(dir, { recursive: true, force: true }); vi.restoreAllMocks() })

it.runIf(process.platform === 'darwin')('marks a file on a Mac', async () => {
  await markDownloaded(file, 'darwin')
  expect(execFileSync('/usr/bin/xattr', ['-p', 'com.apple.quarantine', file], { encoding: 'utf8' }).trim())
    .toMatch(/^0081;[0-9a-f]{8};Cooper;[0-9A-F-]{36}$/)
})

it('marks a file on Windows', async () => {
  await markDownloaded(file, 'win32')
  expect(readFileSync(file + ':Zone.Identifier', 'utf8')).toBe('[ZoneTransfer]\r\nZoneId=3\r\n')
})

it('leaves files alone on Linux', async () => {
  await markDownloaded(file, 'linux')
  expect(existsSync(file + ':Zone.Identifier')).toBe(false)
})

it.runIf(process.platform === 'darwin')('keeps the download if it cannot be marked', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await expect(markDownloaded(join(dir, 'gone'), 'darwin')).resolves.toBeUndefined()
})
