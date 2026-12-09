import { ElectronBlocker } from '@ghostery/adblocker-electron'
import { ipcMain, type Session } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'

/** Fixed channel names the blocker registers once per session it's enabled in. */
const CHANNELS = ['@ghostery/adblocker/inject-cosmetic-filters', '@ghostery/adblocker/is-mutation-observer-enabled']

/**
 * Built-in ad and tracker blocking (Ghostery's engine with the prebuilt
 * ads + tracking lists, cached on disk). Applies to every page session.
 */
export class AdBlock {
  private blocker: ElectronBlocker | null = null
  private sessions = new Set<Session>()
  private enabled = false

  constructor(private cachePath: string) {}

  async init(enabled: boolean): Promise<void> {
    this.enabled = enabled
    try {
      this.blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, {
        path: this.cachePath,
        read: readFile,
        write: writeFile
      })
    } catch (err) {
      console.error('[adblock] could not load filter lists', err)
      return
    }
    if (enabled) for (const s of this.sessions) this.on(s)
  }

  /** Registers a session; blocks in it now if blocking is on. */
  add(session: Session): void {
    if (this.sessions.has(session)) return
    this.sessions.add(session)
    if (this.enabled) this.on(session)
  }

  setEnabled(enabled: boolean): void {
    if (enabled === this.enabled) return
    this.enabled = enabled
    for (const s of this.sessions) {
      if (enabled) this.on(s)
      else this.off(s)
    }
  }

  private on(session: Session): void {
    const b = this.blocker
    if (!b || b.isBlockingEnabled(session)) return
    // The handlers are session-independent (they answer whoever asks), but the
    // library registers them per session and ipcMain allows one per channel.
    for (const c of CHANNELS) ipcMain.removeHandler(c)
    b.enableBlockingInSession(session)
  }

  private off(session: Session): void {
    const b = this.blocker
    if (!b?.isBlockingEnabled(session)) return
    b.disableBlockingInSession(session)
  }
}
