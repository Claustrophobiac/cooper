import { app, shell, type DownloadItem, type Session, type WebContents } from 'electron'
import { existsSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { DownloadInfo } from '../shared/types'

interface Entry {
  info: DownloadInfo
  item: DownloadItem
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
 * Tracks downloads from every session (default + isolated spaces).
 * Session-only for now: the list resets when Cooper restarts.
 */
export class Downloads {
  private entries = new Map<string, Entry>()
  private hooked = new WeakSet<Session>()
  private seq = 0

  constructor(
    private settings: () => { downloadsDir: string; askWhereToSave: boolean },
    private onChange: () => void,
    /** Called with the page a download came from, before it's tracked. */
    private onStart: (wc: WebContents) => void = () => {}
  ) {}

  hook(session: Session): void {
    if (this.hooked.has(session)) return
    this.hooked.add(session)
    session.on('will-download', (_e, item, wc) => {
      this.onStart(wc)
      this.track(item)
    })
  }

  list(): DownloadInfo[] {
    return [...this.entries.values()].map((e) => e.info).sort((a, b) => b.startedAt - a.startedAt)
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
    if (e.info.state === 'progressing') e.item.cancel()
    this.entries.delete(id)
    this.onChange()
  }

  private track(item: DownloadItem): void {
    const { downloadsDir, askWhereToSave } = this.settings()
    if (!askWhereToSave) {
      item.setSavePath(uniquePath(downloadsDir || app.getPath('downloads'), item.getFilename()))
    }
    const info: DownloadInfo = {
      id: `dl${++this.seq}`,
      filename: item.getFilename(),
      url: item.getURL(),
      state: 'progressing',
      received: 0,
      total: item.getTotalBytes(),
      savePath: item.getSavePath(),
      startedAt: Date.now()
    }
    this.entries.set(info.id, { info, item })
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
        this.onChange()
      }
    })
    item.once('done', (_e, state) => {
      info.state = state
      info.received = item.getReceivedBytes()
      info.savePath = item.getSavePath()
      info.filename = basename(info.savePath) || info.filename
      // Cancelled from a save dialog before it started: don't list it.
      if (state === 'cancelled' && !info.received) this.entries.delete(info.id)
      this.onChange()
    })
  }
}
