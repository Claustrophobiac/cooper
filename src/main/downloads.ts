import { speculative } from './pin-preload'
import { app, dialog, shell, type BaseWindow, type DownloadItem, type Session, type WebContents } from 'electron'
import { existsSync } from 'node:fs'
import { access, copyFile, rename, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, dirname, extname, join } from 'node:path'
import type { DownloadInfo } from '../shared/types'
import { siteOrigin } from './compatibility'
import { DownloadBurstGuard, isDangerousDownload, sanitizeDownloadFilename } from './download-safety'
import { markDownloaded } from './mark-download'

interface Entry {
  info: DownloadInfo
  /** Only for downloads from this run; earlier ones are history. */
  item?: DownloadItem
  /** Unverified quarantine path removed if cancelled/cleared before approval. */
  quarantinePath?: string
}

/** What the store keeps of downloads between runs. */
export interface DownloadHistory {
  load(): DownloadInfo[]
  save(d: DownloadInfo): void
  remove(ids: string[] | 'all'): void
}

/** Picks "file (2).zip" if "file.zip" is taken. */
function uniquePath(dir: string, filename: string): string {
  const safe = sanitizeDownloadFilename(filename)
  const ext = extname(safe)
  const stem = basename(safe, ext)
  let path = join(dir, safe)
  for (let n = 2; existsSync(path); n++) path = join(dir, `${stem} (${n})${ext}`)
  return path
}

/** Moves a checked download into place, going through a hidden copy when that is on another disk. */
async function moveInto(from: string, to: string): Promise<void> {
  try {
    await rename(from, to)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
    const near = join(dirname(to), basename(from))
    try {
      await copyFile(from, near)
      await markDownloaded(near)
      await rename(near, to)
    } catch (e) {
      await unlink(near).catch(() => {})
      throw e
    }
    await unlink(from).catch(() => {})
  }
}

function hostOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname || 'This site'
  } catch {
    return 'This site'
  }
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
  private burstGuard = new DownloadBurstGuard()
  private burstPromptOpen = new Set<string | object>()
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
    private history?: DownloadHistory,
    private getWindow: () => BaseWindow | null = () => null
  ) {
    const initialDir = settings().downloadsDir || app.getPath('downloads')
    for (const info of history?.load() ?? []) {
      if (info.state === 'progressing') {
        info.state = 'interrupted'
        // Only remove leftover quarantine files created by THIS profile's interrupted downloads
        // so concurrent Cooper instances (stable/beta/dev) sharing ~/Downloads are never disrupted.
        if (initialDir && !info.savePath) {
          void unlink(join(initialDir, `.cooper-unverified-${info.id}.download`)).catch(() => {})
        }
      }
      this.entries.set(info.id, { info })
    }
  }

  private async confirmDialog(opts: Electron.MessageBoxOptions): Promise<boolean> {
    if (!app.isPackaged && process.env.COOPER_E2E === '1') return true
    const win = this.getWindow()
    const { response } =
      win && !win.isDestroyed() ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts)
    return response === 0
  }

  private async askWhere(defaultPath: string): Promise<string | null> {
    const win = this.getWindow()
    const { canceled, filePath } = win && !win.isDestroyed()
      ? await dialog.showSaveDialog(win, { defaultPath })
      : await dialog.showSaveDialog({ defaultPath })
    return canceled || !filePath ? null : filePath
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
      if (!manual && wc) {
        const pageUrl = !wc.isDestroyed() ? wc.getURL() : ''
        const burstKey: string | object = siteOrigin(pageUrl) || siteOrigin(item.getURL()) || wc
        if (this.burstPromptOpen.has(burstKey)) {
          _e.preventDefault()
          item.cancel()
          return
        }
        if (this.burstGuard.check(burstKey) === 'prompt') {
          this.burstPromptOpen.add(burstKey)
          item.pause()
          const host = hostOf(pageUrl || item.getURL())
          const safeName = sanitizeDownloadFilename(item.getFilename())
          this.track(item, false, {
            deferResume: async () => {
              try {
                const ok = await this.confirmDialog({
                  type: 'warning',
                  message: `Allow “${host}” to download multiple files?`,
                  detail: `This page tried to start several automatic downloads, including “${safeName}”.`,
                  buttons: ['Allow', 'Block'],
                  defaultId: 1,
                  cancelId: 1
                })
                if (ok) {
                  this.burstGuard.approve(burstKey)
                  this.onStart(wc)
                  return true
                }
                return false
              } finally {
                this.burstPromptOpen.delete(burstKey)
              }
            }
          })
          return
        }
      }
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
    if (e?.info.state !== 'completed') return
    if (isDangerousDownload(e.info.filename)) {
      void this.confirmDialog({
        type: 'warning',
        message: `Open “${e.info.filename}”?`,
        detail: 'This file type can run code or install software on your computer. Only open files from sources you trust.',
        buttons: ['Open', 'Cancel'],
        defaultId: 1,
        cancelId: 1
      }).then((ok) => {
        if (ok) void shell.openPath(e.info.savePath)
      })
      return
    }
    void shell.openPath(e.info.savePath)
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
    if (e.quarantinePath) {
      const q = e.quarantinePath
      e.quarantinePath = undefined
      void unlink(q).catch(() => {})
    }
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

  private track(
    item: DownloadItem,
    forceAsk = false,
    opts?: { deferResume?: () => Promise<boolean> }
  ): void {
    const { downloadsDir, askWhereToSave } = this.settings()
    const dir = downloadsDir || app.getPath('downloads')
    const safeName = sanitizeDownloadFilename(item.getFilename())
    const dangerous = isDangerousDownload(safeName)
    const id = randomUUID()
    const ask = forceAsk || askWhereToSave
    const needsConfirm = Boolean(opts?.deferResume) || dangerous
    // Quarantine unapproved downloads to a hidden temp filename so small payloads that finish
    // before item.pause() takes effect can still be deleted cleanly on Discard/Block.
    const quarantinePath = needsConfirm ? join(dir, `.cooper-unverified-${id}.download`) : undefined

    if (quarantinePath) {
      item.setSavePath(quarantinePath)
    } else if (ask) {
      item.setSaveDialogOptions({ defaultPath: join(dir, safeName) })
    } else {
      item.setSavePath(uniquePath(dir, safeName))
    }

    const info: DownloadInfo = {
      id,
      filename: safeName,
      url: item.getURL(),
      state: 'progressing',
      received: 0,
      total: item.getTotalBytes(),
      savePath: quarantinePath ? '' : item.getSavePath(),
      startedAt: Date.now()
    }
    const entry: Entry = { info, item, quarantinePath }
    this.entries.set(info.id, entry)
    this.history?.save(info)
    this.invalidate()
    this.onChange()

    let decision: 'pending' | 'approved' | 'discarded' = needsConfirm ? 'pending' : 'approved'
    let pendingDone: { state: 'completed' | 'cancelled' | 'interrupted'; received: number; savePath: string } | null = null
    let finalized = false
    let chosenPath: string | null = null

    const cleanupQuarantine = async (pathToRemove?: string) => {
      const target = pathToRemove || entry.quarantinePath
      entry.quarantinePath = undefined
      if (target) await unlink(target).catch(() => {})
    }

    const finalize = async (state: 'completed' | 'cancelled' | 'interrupted', received: number, currentPath: string) => {
      if (finalized) return
      if (decision === 'pending') {
        pendingDone = { state, received, savePath: currentPath }
        return
      }
      finalized = true

      if (decision === 'discarded') {
        await cleanupQuarantine(quarantinePath || currentPath)
        this.entries.delete(info.id)
        this.history?.remove([info.id])
        this.invalidate()
        this.onChange()
        return
      }

      let finalPath = currentPath
      let finalState = state
      if (quarantinePath) {
        entry.quarantinePath = undefined
        if (state === 'completed') {
          // Mark OS quarantine/MotW BEFORE renaming to the final filename so an executable
          // never exists at its final path without quarantine metadata.
          await markDownloaded(quarantinePath)
          const targetPath = chosenPath ?? uniquePath(dir, safeName)
          try {
            await moveInto(quarantinePath, targetPath)
            finalPath = targetPath
          } catch {
            await unlink(quarantinePath).catch(() => {})
            finalPath = ''
            finalState = 'interrupted'
          }
        } else {
          await unlink(quarantinePath).catch(() => {})
          finalPath = ''
        }
      } else if (finalState === 'completed' && finalPath) {
        // Mark it before Cooper offers to open it.
        await markDownloaded(finalPath)
      }
      info.state = finalState
      info.received = received
      info.savePath = finalPath
      info.filename = sanitizeDownloadFilename((finalPath ? basename(finalPath) : '') || safeName)
      delete info.missing
      // Cancelled from a save dialog or safety prompt before finishing: don't list it.
      if (finalState === 'cancelled' && !info.received) {
        this.entries.delete(info.id)
        this.history?.remove([info.id])
      } else if (this.entries.has(info.id)) this.history?.save(info)
      this.invalidate()
      this.onChange()
    }

    const discard = async () => {
      decision = 'discarded'
      try { item.cancel() } catch { /* already completed */ }
      await finalize('cancelled', 0, quarantinePath || item.getSavePath())
    }

    const confirmGate = async () => {
      if (opts?.deferResume) {
        const burstOk = await opts.deferResume()
        if (!burstOk) {
          await discard()
          return
        }
      }
      if (dangerous) {
        const host = hostOf(info.url)
        const ok = await this.confirmDialog({
          type: 'warning',
          message: `Keep “${safeName}”?`,
          detail: `“${host}” wants to download a file type that can run code or harm your computer.`,
          buttons: ['Keep', 'Discard'],
          defaultId: 1,
          cancelId: 1
        })
        if (!ok) {
          await discard()
          return
        }
      }
      if (ask) {
        chosenPath = await this.askWhere(join(dir, safeName))
        if (!chosenPath) {
          await discard()
          return
        }
      }
      decision = 'approved'
      if (pendingDone) {
        await finalize(pendingDone.state, pendingDone.received, pendingDone.savePath)
      } else if (item.isPaused()) {
        item.resume()
      }
    }

    if (needsConfirm) {
      if (!item.isPaused()) item.pause()
      void confirmGate().catch(() => void discard())
    }

    let last = 0
    item.on('updated', (_e, state) => {
      if (finalized) return
      info.state = state === 'interrupted' ? 'interrupted' : 'progressing'
      info.received = item.getReceivedBytes()
      info.total = item.getTotalBytes()
      if (!quarantinePath) {
        info.savePath = item.getSavePath()
        info.filename = sanitizeDownloadFilename(basename(info.savePath) || safeName)
      }
      // Progress ticks are frequent; a few UI updates a second is plenty.
      const now = Date.now()
      if (now - last > 250) {
        last = now
        this.invalidate()
        this.onChange()
      }
    })
    item.once('done', (_e, state) => {
      void finalize(state, item.getReceivedBytes(), item.getSavePath())
    })
  }
}
