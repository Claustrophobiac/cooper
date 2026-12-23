import { speculative } from './pin-preload'
import { app, shell, type DownloadItem, type Session, type WebContents } from 'electron'
import { existsSync } from 'node:fs'
import { access } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, extname, join } from 'node:path'
import type { DownloadInfo } from '../shared/types'
import { markDownloaded } from './mark-download'

interface Entry {
  info: DownloadInfo
  /** Only for downloads from this run; earlier ones are history. */
  item?: DownloadItem
}

/** What the store keeps of downloads between runs. */
export interface DownloadHistory {
  load(): DownloadInfo[]
  save(d: DownloadInfo): void
  remove(ids: string[] | 'all'): void
}

/** Picks "file (2).zip" if "file.zip" is taken. */
function uniquePath(dir: string, filename: string): string {
  const ext = extname(filename)
  const stem = basename(filename, ext)
  let path = join(dir, filename)
  for (let n = 2; existsSync(path); n++) path = join(dir, `${stem} (${n})${ext}`)
  return path
}

/**
 * Tracks downloads from every session (default + isolated spaces), and keeps
 * them between runs: one cut off by quitting comes back as failed.
 */
export class Downloads {
  private entries = new Map<string, Entry>()
  private hooked = new WeakSet<Session>()
  /** Explicit downloads started from a context menu (don't treat the page as download-only). */
  private pendingManual = new WeakMap<WebContents, { ask: boolean; at: number }>()
  private cachedList: DownloadInfo[] | null = null
  private refreshingMissing: Promise<void> | null = null
  private blockedWc?: (wcId: number) => boolean

  setBlockedWebContents(fn: (wcId: number) => boolean): void {
    this.blockedWc = fn
  }

  constructor(
    private settings: () => { downloadsDir: string; askWhereToSave: boolean },
    private onChange: () => void,
    /** Called with the page a download came from, before it's tracked. */
    private onStart: (wc: WebContents) => void = () => {},
    private history?: DownloadHistory
  ) {
    for (const info of history?.load() ?? []) {
      if (info.state === 'progressing') info.state = 'interrupted'
      this.entries.set(info.id, { info })
    }
  }

  private invalidate(): void {
    this.cachedList = null
  }

  /** Checks completed download files asynchronously so `list()` never blocks on `existsSync`. */
  refreshMissing(): Promise<void> {
    if (this.refreshingMissing) return this.refreshingMissing
    const completed = [...this.entries.values()].filter((e) => e.info.state === 'completed' && e.info.savePath)
    if (completed.length === 0) return Promise.resolve()
    const run = (async () => {
      let changed = false
      const BATCH = 24
      for (let i = 0; i < completed.length; i += BATCH) {
        const chunk = completed.slice(i, i + BATCH)
        await Promise.all(
          chunk.map(async (e) => {
            if (!this.entries.has(e.info.id) || e.info.state !== 'completed') return
            let missing = false
            try {
              await access(e.info.savePath)
            } catch {
              missing = true
            }
            const nextMissing = missing ? true : undefined
            if (e.info.missing !== nextMissing) {
              if (nextMissing) e.info.missing = true
              else delete e.info.missing
              changed = true
            }
          })
        )
      }
      if (changed) {
        this.invalidate()
        this.onChange()
      }
    })().finally(() => {
      this.refreshingMissing = null
    })
    this.refreshingMissing = run
    return run
  }

  hook(session: Session): void {
    if (this.hooked.has(session)) return
    this.hooked.add(session)
    session.on('will-download', (_e, item, wc) => {
      if (wc && this.blockedWc?.(wc.id)) { _e.preventDefault(); item.cancel(); return }
      if (speculative.has(wc)) { _e.preventDefault(); speculative.get(wc)?.(); return }
      const pending = this.pendingManual.get(wc)
      const manual = pending && Date.now() - pending.at < 10_000 ? pending : null
      if (pending) this.pendingManual.delete(wc)
      if (!manual) this.onStart(wc)
      this.track(item, manual?.ask ?? false)
    })
  }

  /** Starts a download from a page context menu (e.g. Download Image / Save Image As…). */
  downloadURL(wc: WebContents, url: string, opts?: { ask?: boolean }): void {
    this.hook(wc.session)
    this.pendingManual.set(wc, { ask: !!opts?.ask, at: Date.now() })
    wc.downloadURL(url)
  }

  list(): DownloadInfo[] {
    if (!this.cachedList) {
      this.cachedList = [...this.entries.values()].map((e) => e.info).sort((a, b) => b.startedAt - a.startedAt)
    }
    return this.cachedList
  }

  open(id: string): void {
    const e = this.entries.get(id)
    if (e?.info.state === 'completed') void shell.openPath(e.info.savePath)
  }

  reveal(id: string): void {
    const e = this.entries.get(id)
    if (e?.info.savePath) shell.showItemInFolder(e.info.savePath)
  }

  /** Cancels it if still running, then drops it from the list. */
  clear(id: string): void {
    const e = this.entries.get(id)
    if (!e) return
    if (e.info.state === 'progressing') e.item?.cancel()
    this.entries.delete(id)
    this.history?.remove([id])
    this.invalidate()
    this.onChange()
  }

  /** Empties the list; anything still downloading carries on. */
  clearAll(): void {
    const done = [...this.entries.values()].filter((e) => e.info.state !== 'progressing').map((e) => e.info.id)
    for (const id of done) this.entries.delete(id)
    this.history?.remove(done)
    this.invalidate()
    this.onChange()
  }

  private track(item: DownloadItem, forceAsk = false): void {
    const { downloadsDir, askWhereToSave } = this.settings()
    const dir = downloadsDir || app.getPath('downloads')
    if (forceAsk || askWhereToSave) {
      item.setSaveDialogOptions({ defaultPath: join(dir, item.getFilename()) })
    } else {
      item.setSavePath(uniquePath(dir, item.getFilename()))
    }
    const info: DownloadInfo = {
      id: randomUUID(),
      filename: item.getFilename(),
      url: item.getURL(),
      state: 'progressing',
      received: 0,
      total: item.getTotalBytes(),
      savePath: item.getSavePath(),
      startedAt: Date.now()
    }
    this.entries.set(info.id, { info, item })
    this.history?.save(info)
    this.invalidate()
    this.onChange()

    let last = 0
    item.on('updated', (_e, state) => {
      info.state = state === 'interrupted' ? 'interrupted' : 'progressing'
      info.received = item.getReceivedBytes()
      info.total = item.getTotalBytes()
      info.savePath = item.getSavePath()
      info.filename = basename(info.savePath) || info.filename
      // Progress ticks are frequent; a few UI updates a second is plenty.
      const now = Date.now()
      if (now - last > 250) {
        last = now
        this.invalidate()
        this.onChange()
      }
    })
    item.once('done', async (_e, state) => {
      const received = item.getReceivedBytes()
      const savePath = item.getSavePath()
      // Mark it before Cooper offers to open it.
      if (state === 'completed') await markDownloaded(savePath)
      info.state = state
      info.received = received
      info.savePath = savePath
      info.filename = basename(info.savePath) || info.filename
      delete info.missing
      // Cancelled from a save dialog before it started: don't list it.
      if (state === 'cancelled' && !info.received) {
        this.entries.delete(info.id)
        this.history?.remove([info.id])
      } else if (this.entries.has(info.id)) this.history?.save(info)
      this.invalidate()
      this.onChange()
    })
  }
}
