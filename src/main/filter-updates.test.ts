import { mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FilterUpdates, type FilterBuild } from './filter-updates'
import { YouTubeSafeBlocker } from './youtube-blocker'

const hour = 3_600_000
const old = YouTubeSafeBlocker.parse('||old.example^').serialize()
const active = YouTubeSafeBlocker.parse('||new.example^').serialize()
let dir: string
let path: string
const build = vi.fn(async (_path: string, full: boolean): Promise<FilterBuild> =>
  ({ active, base: full ? active : undefined }))
const install = vi.fn()
let updates: FilterUpdates

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  dir = await mkdtemp(join(tmpdir(), 'cooper-filter-test-'))
  path = join(dir, 'adblock.bin')
  updates = new FilterUpdates(path, build, install)
})

afterEach(async () => {
  updates.setEnabled(false)
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  await rm(dir, { recursive: true, force: true })
})

it('loads on first enable, refreshes fixes at four hours and the base at 24 hours', async () => {
  await updates.check(true)
  expect(build).not.toHaveBeenCalled()
  updates.setEnabled(true)
  await updates.check()
  expect(build.mock.calls[0][1]).toBe(true)
  await vi.advanceTimersByTimeAsync(4 * hour)
  await updates.check()
  expect(build.mock.calls[1][1]).toBe(false)
  vi.setSystemTime(Date.now() + 20 * hour)
  await updates.check()
  expect(build.mock.calls[2][1]).toBe(true)
  expect(install).toHaveBeenCalledTimes(3)
})

it('uses a fresh cache offline and lets a manual check bypass the schedule', async () => {
  await Promise.all([writeFile(path, old), writeFile(path + '.base', old)])
  vi.setSystemTime(Date.now() + hour)
  updates.setEnabled(true)
  await updates.check()
  expect(install).toHaveBeenCalledOnce()
  expect(build).not.toHaveBeenCalled()
  await Promise.all([updates.check(true), updates.check(true)])
  expect(build).toHaveBeenCalledOnce()
  expect(build.mock.calls[0][1]).toBe(true)
})

it('catches up after a closed day, retains working rules on failure and retries', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  await writeFile(path, old)
  await writeFile(path + '.base', old)
  const yesterday = new Date(Date.now() - 25 * hour)
  await utimes(path + '.base', yesterday, yesterday)
  await utimes(path, yesterday, yesterday)
  build.mockRejectedValueOnce(new Error('offline'))
  updates.setEnabled(true)
  await updates.check()
  expect(build.mock.calls[0][1]).toBe(true)
  expect(updates.status.failed).toBe(true)
  expect(install).toHaveBeenCalledOnce()
  expect(await readFile(path)).toEqual(Buffer.from(old))
  await vi.advanceTimersByTimeAsync(15 * 60_000)
  await updates.check()
  expect(updates.status.failed).toBe(false)
  expect(install).toHaveBeenCalledTimes(2)
  expect(await readFile(path)).toEqual(Buffer.from(active))
})

it('keeps a legacy cache intact when a replacement cannot be decoded', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  await writeFile(path, old)
  build.mockResolvedValueOnce({ active: new Uint8Array([0]) })
  updates.setEnabled(true)
  await updates.check()
  expect(updates.status.failed).toBe(true)
  expect(install).toHaveBeenCalledOnce()
  expect(await readFile(path)).toEqual(Buffer.from(old))
})

it('cancels pending downloads and timers when protection is disabled', async () => {
  build.mockImplementationOnce(async () => {
    updates.setEnabled(false)
    return { active, base: active }
  })
  updates.setEnabled(true)
  await updates.check()
  await vi.advanceTimersByTimeAsync(48 * hour)
  expect(install).not.toHaveBeenCalled()
  expect(build).toHaveBeenCalledOnce()
  expect(updates.status.failed).toBe(false)
})

it('retries a failed manual refresh even when both caches are still fresh', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  updates.setEnabled(true)
  await updates.check()
  build.mockRejectedValueOnce(new Error('offline'))
  await updates.check(true)
  expect(updates.status.failed).toBe(true)
  vi.setSystemTime(Date.now() + 15 * 60_000)
  await updates.check()
  expect(build).toHaveBeenCalledTimes(3)
  expect(build.mock.calls[2][1]).toBe(true)
  expect(updates.status.failed).toBe(false)
})

it('downloads only quick fixes on startup when just those are overdue', async () => {
  await writeFile(path, old)
  await writeFile(path + '.base', old)
  vi.setSystemTime(Date.now() + 6 * hour)
  updates.setEnabled(true)
  await updates.check()
  expect(build).toHaveBeenCalledOnce()
  expect(build.mock.calls[0][1]).toBe(false)
  expect(install).toHaveBeenCalledTimes(2)
})
