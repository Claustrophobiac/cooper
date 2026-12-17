import type { WebContentsView } from 'electron'

// Only recognize explicit mailbox routes. Never infer account identity from
// page titles, cookies, or the contents of a message.
export function mailbox(raw: string) {
  const u = URL.parse(raw)
  if (!u || u.protocol !== 'https:' || u.port || u.username || u.password) return
  if (u.hostname === 'mail.google.com') {
    const slot = /^\/mail\/u\/(\d+)\//.exec(u.pathname)?.[1]
    if (slot) return u.origin + '/mail/u/' + slot + '/'
  }
  if (['outlook.live.com', 'outlook.office.com', 'outlook.office365.com'].includes(u.hostname)) {
    const slot = /^\/mail\/(\d+|[\w.+-]+@[\w.-]+)\//i.exec(u.pathname)?.[1]
    if (slot) return u.origin + '/mail/' + slot + '/'
  }
}

export function accountLocation(raw: string) {
  const root = mailbox(raw)
  if (!root) return
  const u = new URL(raw)
  if (u.search || /[?&=]|compose|draft|callback|token/i.test(u.hash + u.pathname)) return root
  if (u.hostname === 'mail.google.com') {
    return u.origin + u.pathname === root &&
      /^#(inbox|starred|sent|all|important|trash|spam)(\/[\w-]+)?$/.test(u.hash) ? root + u.hash : root
  }
  return /^(inbox|sentitems|deleteditems)(\/id\/[\w-]+)?\/?$/i.test(raw.slice(root.length)) ? raw : root
}

export interface ParkedAccount {
  view: WebContentsView
  since: number
  muted: boolean
  cleanup(): void
}

export class MailAccounts {
  readonly parked = new Map<string, ParkedAccount>()
  private saved = new Map<string, string>()
  constructor(private persist: (data: string) => void, data?: string | null) {
    try {
      for (const [key, url] of JSON.parse(data ?? '[]')) {
        if (typeof key === 'string' && typeof url === 'string' && accountLocation(url) === url &&
          key.endsWith('|' + mailbox(url))) this.saved.set(key, url)
      }
    } catch { /* Ignore incomplete session data. */ }
  }

  hasEntries() { return this.saved.size > 0 || this.parked.size > 0 }

  park(owner: string, view: WebContentsView) {
    const wc = view.webContents
    const url = accountLocation(wc.getURL())
    if (!url) return false
    const key = owner + '|' + mailbox(url)
    if (this.parked.has(key)) return false
    this.saved.set(key, url)
    this.persist(JSON.stringify([...this.saved]))
    const entry = { view, since: Date.now(), muted: wc.isAudioMuted(), cleanup: () => {
      if (this.parked.get(key) === entry) this.parked.delete(key)
    } }
    this.parked.set(key, entry)
    wc.setAudioMuted(true)
    wc.once('destroyed', entry.cleanup)
    return true
  }

  take(owner: string, target: string) {
    const key = owner + '|' + mailbox(target)
    const entry = this.parked.get(key)
    this.parked.delete(key)
    if (entry && !entry.view.webContents.isDestroyed()) {
      const wc = entry.view.webContents
      wc.off('destroyed', entry.cleanup)
      if (mailbox(wc.getURL()) === mailbox(target)) {
        wc.setAudioMuted(entry.muted)
        return { view: entry.view, url: wc.getURL() }
      }
      wc.close()
    }
    return { url: this.saved.get(key) ?? target }
  }

  release(owner: string, forget = false) {
    for (const [key, entry] of this.parked) if (key.startsWith(owner + '|')) {
      this.parked.delete(key)
      entry.view.webContents.close()
    }
    if (!forget) return
    let dirty = false
    for (const key of this.saved.keys()) if (key.startsWith(owner + '|')) {
      this.saved.delete(key)
      dirty = true
    }
    if (dirty) this.persist(JSON.stringify([...this.saved]))
  }
}
