import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { YouTubeSafeBlocker } from './youtube-blocker'

const hour = 3_600_000
const retry = hour / 4

export interface FilterBuild {
  base?: Uint8Array
  active: Uint8Array
}

type Build = (basePath: string, full: boolean, signal: AbortSignal) => Promise<FilterBuild>

async function replace(path: string, bytes: Uint8Array) {
  const tmp = path + '.tmp'
  try {
    await writeFile(tmp, bytes)
    await rename(tmp, path)
  } finally {
    await rm(tmp, { force: true }).catch(() => {})
  }
}

async function modified(path: string) {
  const time = await stat(path).then(s => s.mtimeMs, () => 0)
  return time <= Date.now() ? time : 0
}

export class FilterUpdates {
  private enabled = false
  private loaded = false
  private daily = 0
  private updated = 0
  private retryAt = 0
  private timer?: NodeJS.Timeout
  private running?: Promise<void>
  private controller?: AbortController

  constructor(
    private path: string,
    private build: Build,
    private install: (engine: YouTubeSafeBlocker) => void
  ) {}

  get status() {
    return { updated: this.updated, updating: !!this.running, failed: !!this.retryAt }
  }

  setEnabled(enabled: boolean) {
    if (enabled === this.enabled) return
    this.enabled = enabled
    if (enabled) {
      this.retryAt = 0
      void this.check()
    } else {
      clearTimeout(this.timer)
      this.controller?.abort()
    }
  }

  check(force = false): Promise<void> {
    if (!this.enabled) return Promise.resolve()
    if (this.running) return this.running
    clearTimeout(this.timer)
    const controller = new AbortController()
    this.controller = controller
    this.running = this.refresh(force, controller.signal).catch(error => {
      if (controller.signal.aborted) return
      console.warn('[adblock] filter refresh failed', error)
      this.retryAt = Date.now() + retry
    }).finally(() => {
      this.running = undefined
      if (!this.enabled) return
      const due = this.retryAt || Math.min(this.updated + 4 * hour, this.daily + 24 * hour)
      this.timer = setTimeout(() => void this.check(), Math.max(0, due - Date.now()))
      this.timer.unref()
    })
    return this.running
  }

  private async refresh(force: boolean, signal: AbortSignal) {
    const basePath = this.path + '.base'
    if (!this.loaded) {
      try {
        this.install(YouTubeSafeBlocker.deserialize(await readFile(this.path)))
        this.updated = await modified(this.path)
        this.daily = await modified(basePath)
      } catch {
        // A first launch or an unreadable cache needs a fresh download.
      }
      this.loaded = true
    }
    const now = Date.now()
    if (signal.aborted || (!force && now < this.retryAt)) return
    // A manual download can fail while both caches are fresh. Its retry
    // must still run, even if the normal update interval hasn't elapsed.
    const full = force || !this.updated || !this.daily || now >= this.daily + 24 * hour ||
      (this.retryAt > 0 && now < this.updated + 4 * hour)
    if (!full && now < this.updated + 4 * hour) return
    const { active, base } = await this.build(basePath, full, signal)
    signal.throwIfAborted()
    const next = YouTubeSafeBlocker.deserialize(active)
    if (base) await replace(basePath, base)
    await replace(this.path, active)
    this.install(next)
    this.updated = Date.now()
    if (base) this.daily = this.updated
    this.retryAt = 0
  }
}
