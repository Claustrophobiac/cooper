import { clipboard, dialog, safeStorage, shell, systemPreferences, type BaseWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { verifyDevice } from './password-auth'
import { openBackup, sealBackup } from './password-backup'
import type { VaultChange } from '../shared/types'
import type { ContactProfile, Settings } from '../shared/settings'
import type { PasswordVaultStatus, SavedPasswordSummary, SavePasswordInput } from '../shared/types'
import {
  analyzePasswordHealth,
  formatPasswordsCsv,
  generateStrongPassword,
  matchesSiteForAutofill,
  normalizeCredentialOrigin,
  parsePasswordsCsv,
  type ImportedPasswordEntry
} from './passwords-logic'
import { hostMatchesAllowlist } from './privacy-rules'
import type { Store, StoredPasswordRow } from './store'
import { sanitizeUiImageUrl } from './url-policy'

const APPLE_PASSWORDS_APP = '/System/Applications/Passwords.app'
const APPLE_PASSWORDS_AVAILABLE = process.platform === 'darwin' && existsSync(APPLE_PASSWORDS_APP)
const CLIPBOARD_CLEAR_MS = 30_000

export interface AutofillAccountCandidate {
  id: string
  username: string
  host: string
}

export interface AutofillQueryResult {
  locked?: boolean
  accounts: AutofillAccountCandidate[]
  contact: ContactProfile | null
  allowGenerate: boolean
}

function hasAnyContactValue(c: ContactProfile): boolean {
  return Boolean(c.fullName.trim() || c.email.trim() || c.phone.trim() || c.street.trim() || c.city.trim())
}

const VERSION = 'cooper-vault-v1'
const retention = 30 * 86400000
type Entry = Omit<SavedPasswordSummary, 'historyCount' | 'weak' | 'reused'> & { password: string; history: string[] }
export type SiteContext = { profile: string; section: string | null; isolated?: boolean }
type Prompt = { origin: string; username: string; update: boolean; favicon: string | null }

function allowed(entry: SavedPasswordSummary, context: SiteContext): boolean {
  return (
    !entry.scope ||
    entry.scope === 'profile:' + context.profile ||
    (!!context.section && entry.scope === 'section:' + context.section)
  )
}

function validate(e: Entry): Entry {
  if (
    !e ||
    ![e.createdAt, e.updatedAt, e.lastUsedAt].every(Number.isFinite) ||
    (e.favorite !== undefined && typeof e.favorite !== 'boolean') ||
    typeof e.id !== 'string' ||
    !e.id ||
    typeof e.origin !== 'string' ||
    normalizeCredentialOrigin(e.origin)?.origin !== e.origin ||
    typeof e.username !== 'string' ||
    typeof e.password !== 'string' ||
    !e.password ||
    typeof e.notes !== 'string' ||
    !Array.isArray(e.history) ||
    e.history.length > 5 ||
    e.history.some((x) => typeof x !== 'string') ||
    (e.scope !== undefined && typeof e.scope !== 'string') ||
    (e.deletedAt !== undefined && !Number.isFinite(e.deletedAt)) ||
    (e.related !== undefined &&
      (!Array.isArray(e.related) ||
        e.related.some(
          (x) => typeof x !== 'string' || !x.startsWith('https://') || normalizeCredentialOrigin(x)?.origin !== x
        )))
  ) {
    throw new Error('Unreadable password entry')
  }
  return { ...e, host: new URL(e.origin).hostname }
}

function secureStorage(): boolean {
  return (
    safeStorage.isEncryptionAvailable() &&
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')
  )
}

export class PasswordVault {
  // Only ciphertext and display metadata survive between operations.
  private rows = new Map<string, StoredPasswordRow>()
  private summaries: SavedPasswordSummary[] | null = null
  private unavailable = 0
  private epoch = 0
  private expiry = 0
  private timer?: NodeJS.Timeout
  private clipboardTimer?: NodeJS.Timeout
  private copied?: string
  private pending?: { data: Prompt; password: string; context: SiteContext; timer: NodeJS.Timeout }
  constructor(
    private store: Store,
    private getSettings: () => Settings,
    private addNeverSaveHost: (host: string) => void,
    private getWindow: () => BaseWindow | null,
    private getDownloadsDir: () => string,
    private toast: (label: string) => void,
    private notifyLock: () => void,
    private displayPrompt: (visible: boolean) => void
  ) {}

  private read(row: StoredPasswordRow): Entry {
    if (!secureStorage()) throw new Error('Secure storage unavailable')
    const plain = safeStorage.decryptString(Buffer.from(row.passwordEnc))
    if (row.origin !== VERSION) {
      const { passwordEnc: _, ...old } = row
      return validate({ ...old, password: plain, history: [] })
    }
    const entry = validate(JSON.parse(plain))
    if (entry.id !== row.id) throw new Error('Invalid record')
    return entry
  }

  private encode(entry: Entry): StoredPasswordRow {
    if (!secureStorage()) throw new Error('Secure storage unavailable')
    const json = JSON.stringify(validate(entry))
    const passwordEnc = safeStorage.encryptString(json)
    if (safeStorage.decryptString(passwordEnc) !== json) throw new Error('Encryption verification failed')
    return {
      id: entry.id,
      passwordEnc,
      origin: VERSION,
      host: '',
      username: '',
      notes: '',
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      lastUsedAt: entry.lastUsedAt
    }
  }

  private load(): void {
    const migrated: StoredPasswordRow[] = []
    const rows = new Map<string, StoredPasswordRow>()
    const entries: Entry[] = []
    this.unavailable = 0
    for (const row of this.store.loadPasswords()) {
      let entry: Entry
      try {
        entry = this.read(row)
      } catch {
        this.unavailable++
        continue
      }
      if (entry.deletedAt && entry.deletedAt + retention <= Date.now()) {
        this.store.deletePassword(entry.id)
        continue
      }
      const current = row.origin === VERSION ? row : this.encode(entry)
      if (row !== current) migrated.push(current)
      rows.set(entry.id, current)
      entries.push(entry)
    }
    if (migrated.length) {
      this.store.savePasswords(migrated)
      this.store.checkpointPasswords()
    }
    this.rows = rows
    this.summarize(entries)
  }

  private summarize(entries: Entry[]): void {
    const { weakIds, reusedIds } = analyzePasswordHealth(entries.filter((e) => !e.deletedAt))
    this.summaries = entries
      .map((e) => ({
        id: e.id,
        username: e.username,
        host: e.host,
        origin: e.origin,
        notes: e.notes,
        scope: e.scope,
        related: e.related,
        favorite: e.favorite,
        deletedAt: e.deletedAt,
        createdAt: e.createdAt,
        updatedAt: e.updatedAt,
        lastUsedAt: e.lastUsedAt,
        historyCount: e.history.length,
        weak: weakIds.has(e.id),
        reused: reusedIds.has(e.id)
      }))
      .sort((a, b) => a.host.localeCompare(b.host) || a.username.localeCompare(b.username))
  }

  private persist(entries: Entry[]): void {
    this.requireOpen()
    const rows = entries.map((e) => this.encode(e))
    this.store.savePasswords(rows)
    for (const row of rows) this.rows.set(row.id, row)
    this.summarize([...this.rows.values()].map((r) => this.read(r)))
    this.activity()
  }

  private isOpen(): boolean {
    if (this.summaries && (Date.now() >= this.expiry || !secureStorage())) this.lock()
    return !!this.summaries
  }

  private requireOpen(): SavedPasswordSummary[] {
    if (!this.isOpen()) throw new Error('Vault locked')
    return this.summaries!
  }

  activity(): void {
    if (!this.summaries) return
    if (this.expiry && Date.now() >= this.expiry) return this.lock()
    const minutes = this.getSettings().passwordLockMinutes
    const delay = ([1, 5, 15, 30].includes(minutes) ? minutes : 5) * 60000
    this.expiry = Date.now() + delay
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.lock(), delay)
  }

  getStatus(): PasswordVaultStatus {
    return {
      unlocked: this.isOpen(),
      unavailable: this.unavailable,
      count: this.summaries?.length ?? 0,
      touchIdAvailable: process.platform === 'darwin' && systemPreferences.canPromptTouchID(),
      encryptionAvailable: secureStorage(),
      applePasswordsAvailable: APPLE_PASSWORDS_AVAILABLE
    }
  }

  lock(): void {
    this.epoch++
    this.expiry = 0
    clearTimeout(this.timer)
    this.dismiss()
    this.rows.clear()
    this.summaries = null
    this.unavailable = 0
    this.clearClipboard()
    this.notifyLock()
  }

  dispose(): void {
    this.lock()
  }

  private async verify(reason: string): Promise<boolean> {
    const stamp = this.epoch
    if (!secureStorage() || !(await verifyDevice(reason, this.getWindow()))) return false
    return stamp === this.epoch && secureStorage()
  }

  async unlock(): Promise<SavedPasswordSummary[] | null> {
    if (!this.isOpen()) {
      if (!(await this.verify('unlock Cooper Passwords'))) return null
      this.load()
    }
    this.activity()
    return this.summaries
  }

  private async fresh(reason: string): Promise<boolean> {
    const ok = this.isOpen() && (await this.verify(reason)) && this.isOpen()
    if (ok) this.activity()
    return ok
  }

  async reveal(id: string, historyIndex?: number): Promise<string | null> {
    if (!(await this.fresh('access a saved password'))) return null
    const row = this.rows.get(id)
    if (!row) return null
    const e = this.read(row)
    if (e.deletedAt) return null
    return historyIndex === undefined ? e.password : (e.history[historyIndex] ?? null)
  }

  private clearClipboard(): void {
    clearTimeout(this.clipboardTimer)
    const expected = this.copied
    if (expected)
      void clipboard
        .readText()
        .then((current) => {
          if (current === expected && !this.copied) return clipboard.clear()
        })
        .catch(() => {})
    this.copied = undefined
  }

  async copy(id: string): Promise<boolean> {
    const pw = await this.reveal(id)
    if (!pw || !this.isOpen()) return false
    clearTimeout(this.clipboardTimer)
    const stamp = this.epoch
    await clipboard.writeText(pw)
    this.copied = pw
    if (stamp !== this.epoch) {
      this.clearClipboard()
      return false
    }
    this.clipboardTimer = setTimeout(() => this.clearClipboard(), CLIPBOARD_CLEAR_MS)
    this.toast('Copied password · clears in 30 seconds')
    return true
  }

  private build(input: SavePasswordInput, previous?: Entry): Entry {
    const site = normalizeCredentialOrigin(input.url)
    if (!site || !input.password) throw new Error('Missing website or password')
    const now = Date.now()
    const history =
      previous && previous.password !== input.password
        ? [previous.password, ...previous.history].slice(0, 5)
        : (previous?.history ?? [])
    return validate({
      ...site,
      id: previous?.id ?? randomUUID(),
      username: input.username.trim(),
      password: input.password,
      notes: input.notes ?? previous?.notes ?? '',
      history,
      favorite: input.favorite ?? previous?.favorite,
      related: input.related ?? previous?.related,
      scope: input.scope ?? previous?.scope,
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
      lastUsedAt: previous?.lastUsedAt ?? now
    })
  }

  async save(input: SavePasswordInput): Promise<SavedPasswordSummary[]> {
    if (!(await this.fresh('save changes to Cooper Passwords'))) throw new Error('Verification required')
    const previous = input.id && this.rows.get(input.id)
    if (input.id && !previous) throw new Error('Missing account')
    const prior = previous ? this.read(previous) : undefined
    const entry = this.build({ ...input, password: input.password || prior?.password || '' }, prior)
    if (
      this.requireOpen().some(
        (e) =>
          !e.deletedAt &&
          e.id !== entry.id &&
          e.origin === entry.origin &&
          e.username === entry.username &&
          (e.scope || '') === (entry.scope || '')
      )
    )
      throw new Error('Account exists')
    this.persist([entry])
    return this.requireOpen()
  }

  async change(id: string, action: VaultChange): Promise<SavedPasswordSummary[]> {
    if (!(await this.fresh('change a saved account'))) throw new Error('Verification required')
    const row = this.rows.get(id)
    if (!row) return this.requireOpen()
    const entry = this.read(row)
    if (action === 'erase' && entry.deletedAt) {
      this.store.deletePassword(id)
      this.rows.delete(id)
      this.summaries = this.requireOpen().filter((e) => e.id !== id)
      return this.summaries
    }
    if (action === 'trash') entry.deletedAt = Date.now()
    if (action === 'restore') {
      if (
        this.requireOpen().some(
          (e) =>
            e.id !== id &&
            !e.deletedAt &&
            e.origin === entry.origin &&
            e.username === entry.username &&
            (e.scope || '') === (entry.scope || '')
        )
      )
        throw new Error('Account exists')
      delete entry.deletedAt
    }
    if (action === 'favorite') entry.favorite = !entry.favorite
    if (action === 'clearHistory') entry.history = []
    this.persist([entry])
    return this.requireOpen()
  }

  async removeByIds(ids: readonly string[]): Promise<number> {
    if (this.isOpen() ? !(await this.fresh('undo a password import')) : !(await this.unlock())) return 0
    const entries = ids.flatMap((id) => {
      const row = this.rows.get(id)
      return row ? [{ ...this.read(row), deletedAt: Date.now() }] : []
    })
    this.persist(entries)
    return entries.length
  }

  generate(length?: number, mode?: 'random' | 'letters' | 'phrase'): string {
    return generateStrongPassword(length, mode)
  }

  async openApplePasswords(): Promise<void> {
    if (APPLE_PASSWORDS_AVAILABLE) await shell.openPath(APPLE_PASSWORDS_APP)
  }

  async importEntries(entries: readonly ImportedPasswordEntry[]) {
    const existing = await this.unlock()
    if (!existing) return { imported: 0, skipped: entries.length, createdIds: [] as string[] }
    const seen = new Set(existing.map((e) => JSON.stringify([e.origin, e.username])))
    const added: Entry[] = []
    for (const item of entries) {
      const origin = normalizeCredentialOrigin(item.url)?.origin
      const key = JSON.stringify([origin, item.username.trim()])
      if (!origin || !item.password || seen.has(key)) continue
      seen.add(key)
      added.push(this.build(item))
    }
    if (added.length) this.persist(added)
    return { imported: added.length, skipped: entries.length - added.length, createdIds: added.map((e) => e.id) }
  }

  async importCsv() {
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'Passwords', extensions: ['csv'] }]
    })
    return result.canceled ? null : this.importCsvFromFile(result.filePaths[0])
  }

  async importCsvFromFile(path: string) {
    return this.importEntries(parsePasswordsCsv(await readFile(path, 'utf8')))
  }

  async exportCsv(): Promise<boolean> {
    const warn = await dialog.showMessageBox({
      type: 'warning',
      message: 'Export unencrypted passwords?',
      detail: 'Anyone with this file can read your passwords and notes. Delete it after importing.',
      buttons: ['Export CSV', 'Cancel'],
      defaultId: 1,
      cancelId: 1
    })
    if (warn.response !== 0 || !(await this.fresh('export unencrypted passwords'))) return false
    const stamp = this.epoch
    const res = await dialog.showSaveDialog({ defaultPath: join(this.getDownloadsDir(), 'cooper-passwords.csv') })
    if (!res.filePath || res.canceled || stamp !== this.epoch) return false
    const data = this.requireOpen()
      .filter((e) => !e.deletedAt)
      .map((e) => ({
        ...e,
        url: e.origin,
        password: this.read(this.rows.get(e.id)!).password
      }))
    await writeFile(res.filePath, formatPasswordsCsv(data), { mode: 0o600, flag: 'wx' })
    return true
  }

  async backup(mode: 'backup' | 'restore', passphrase: string): Promise<string> {
    if (!(await this.fresh('access a Cooper Passwords backup'))) return 'Verification canceled'
    const stamp = this.epoch
    if (mode === 'backup') {
      const res = await dialog.showSaveDialog({ defaultPath: join(this.getDownloadsDir(), 'Passwords.cooper-vault') })
      if (!res.filePath || res.canceled || stamp !== this.epoch) return 'Canceled'
      const entries = this.requireOpen().map((e) => this.read(this.rows.get(e.id)!))
      const data = await sealBackup(JSON.stringify(entries), passphrase)
      if (stamp !== this.epoch || !this.isOpen()) return 'Vault locked'
      await writeFile(res.filePath, data, { mode: 0o600, flag: 'wx' })
      return this.unavailable ? 'Backup saved without unreadable entries' : 'Encrypted backup saved'
    }
    const res = await dialog.showOpenDialog({ properties: ['openFile'] })
    if (res.canceled || stamp !== this.epoch) return 'Canceled'
    const raw = await openBackup(await readFile(res.filePaths[0]), passphrase)
    if (stamp !== this.epoch) return 'Vault locked'
    let entries: Entry[]
    try {
      entries = JSON.parse(raw)
    } catch {
      throw new Error('Invalid backup')
    }
    if (!Array.isArray(entries)) throw new Error('Invalid backup')
    const existing = this.requireOpen()
    const added = entries
      .map(validate)
      .filter(
        (e) =>
          (!e.deletedAt || e.deletedAt + retention > Date.now()) &&
          !existing.some(
            (x) =>
              x.id === e.id ||
              (x.origin === e.origin && x.username === e.username && (x.scope || '') === (e.scope || ''))
          )
      )
    this.persist(added.map((e) => ({ ...e, id: randomUUID() })))
    return 'Restored ' + added.length + ' · skipped ' + (entries.length - added.length)
  }

  queryForPage(url: string, context: SiteContext): AutofillQueryResult {
    const s = this.getSettings()
    const origin = normalizeCredentialOrigin(url)?.origin
    const active = s.passwordManager === 'cooper' && !!origin?.startsWith('https://') && secureStorage()
    if (this.summaries && !secureStorage()) this.lock()
    const fill = active && s.autofillPasswords
    const locked = fill && !this.isOpen()
    const accounts =
      fill && !locked
        ? this.requireOpen()
            .filter((e) => !e.deletedAt && allowed(e, context) && matchesSiteForAutofill(e.origin, origin!, e.related))
            .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || b.lastUsedAt - a.lastUsedAt)
            .map(({ id, username, host }) => ({ id, username, host }))
        : []
    return {
      accounts,
      locked,
      allowGenerate: active && (s.autofillPasswords || s.offerSavePasswords),
      contact: s.autofillContactDetails && hasAnyContactValue(s.contactProfile) ? s.contactProfile : null
    }
  }

  async fillCredential(id: string, url: string, context: SiteContext, valid: () => boolean) {
    const eligible = () => this.queryForPage(url, context).accounts.some((a) => a.id === id)
    if (!eligible()) return null
    if (this.getSettings().requireTouchIdToFill && !(await this.fresh('fill a saved password'))) return null
    if (!valid() || !eligible()) return null
    const row = this.rows.get(id)!
    const entry = this.read(row)
    const lastUsedAt = Date.now()
    const updated = this.encode({ ...entry, lastUsedAt })
    this.store.savePassword(updated)
    this.rows.set(id, updated)
    this.summaries = this.requireOpen().map((e) => (e.id === id ? { ...e, lastUsedAt } : e))
    this.activity()
    return { username: entry.username, password: entry.password }
  }

  private canSave(origin: string): boolean {
    const s = this.getSettings()
    return (
      origin.startsWith('https://') &&
      s.passwordManager === 'cooper' &&
      s.offerSavePasswords &&
      !hostMatchesAllowlist(new URL(origin).hostname, s.passwordNeverSaveHosts)
    )
  }

  onLoginSubmitted(url: string, user: string, password: string, context: SiteContext, favicon: string | null = null): void {
    const origin = normalizeCredentialOrigin(url)?.origin
    if (!origin || !this.canSave(origin) || !password || password.length > 512 || this.pending || !secureStorage())
      return
    const username = user.trim()
    const matches = this.isOpen()
      ? this.requireOpen().filter((e) => !e.deletedAt && e.origin === origin && e.username === username)
      : []
    const existing = matches.find((e) => allowed(e, context))
    if (matches.length && !existing) return
    if (existing && this.read(this.rows.get(existing.id)!).password === password) return
    this.pending = {
      data: { origin, username, update: !!existing, favicon: sanitizeUiImageUrl(favicon) },
      password,
      context,
      timer: setTimeout(() => this.dismiss(), 60000)
    }
    this.displayPrompt(true)
  }

  prompt(): Prompt | null {
    return this.pending?.data ?? null
  }

  private dismiss(): void {
    if (!this.pending) return
    clearTimeout(this.pending.timer)
    this.pending = undefined
    this.displayPrompt(false)
  }

  async answer(choice: 'save' | 'never' | 'cancel', user: string): Promise<void> {
    const pending = this.pending
    if (!pending) return
    const { origin } = pending.data
    this.dismiss()
    if (choice === 'never') return this.addNeverSaveHost(new URL(origin).hostname)
    if (choice !== 'save' || !this.canSave(origin)) return
    const wasOpen = this.isOpen()
    const entries = await this.unlock()
    if (!entries) return
    const username = user.trim()
    const matches = entries.filter((e) => !e.deletedAt && e.origin === origin && e.username === username)
    const existing = matches.find((e) => allowed(e, pending.context))
    if (matches.length && !existing) return
    if (existing && this.read(this.rows.get(existing.id)!).password === pending.password) return
    if (existing && (!pending.data.update || username !== pending.data.username)) {
      this.pending = {
        ...pending,
        data: { origin, username, update: true, favicon: pending.data.favicon },
        timer: setTimeout(() => this.dismiss(), 60000)
      }
      this.displayPrompt(true)
      return
    }
    if (wasOpen && existing && !(await this.fresh('update a saved password'))) return
    if (!this.canSave(origin)) return
    if (!this.isOpen() || (existing && !this.requireOpen().includes(existing))) return
    const prior = existing ? this.read(this.rows.get(existing.id)!) : undefined
    const defaultScope =
      !prior && pending.context.isolated && pending.context.profile
        ? 'profile:' + pending.context.profile
        : undefined
    this.persist([this.build({ url: origin, username, password: pending.password, scope: defaultScope }, prior)])
    this.toast(existing ? 'Password updated' : 'Password saved')
  }
}
