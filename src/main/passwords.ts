import { clipboard, dialog, safeStorage, shell, systemPreferences, type BaseWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { keychainName } from '../shared/platform'
import type { ContactProfile, Settings } from '../shared/settings'
import type { SyncedPasswordPayload } from '../shared/sync'
import type { PasswordVaultStatus, SavedPasswordSummary, SavePasswordInput } from '../shared/types'
import {
  analyzePasswordHealth,
  formatPasswordsCsv,
  generateStrongPassword,
  matchesSiteForAutofill,
  normalizeCredentialOrigin,
  parsePasswordsCsv
} from './passwords-logic'
import { hostMatchesAllowlist, registrableDomain } from './privacy-rules'
import type { Store, StoredPasswordRow } from './store'

const APPLE_PASSWORDS_APP = '/System/Applications/Passwords.app'
const APPLE_PASSWORDS_AVAILABLE = process.platform === 'darwin' && existsSync(APPLE_PASSWORDS_APP)
const CLIPBOARD_CLEAR_MS = 30_000

export interface AutofillAccountCandidate {
  id: string
  username: string
  host: string
}

export interface AutofillQueryResult {
  accounts: AutofillAccountCandidate[]
  contact: ContactProfile | null
  allowGenerate: boolean
}

function hasAnyContactValue(c: ContactProfile): boolean {
  return Boolean(c.fullName.trim() || c.email.trim() || c.phone.trim() || c.street.trim() || c.city.trim())
}

/**
 * Local password vault encrypted at rest with macOS Keychain via Electron safeStorage,
 * guarded by Touch ID when available, with autofill, save prompts, and CSV import/export.
 */
export class PasswordVault {
  private rows = new Map<string, StoredPasswordRow>()
  private rowsByRegDomain = new Map<string, StoredPasswordRow[]>()
  private summariesCache: SavedPasswordSummary[] | null = null
  private unlocked = false
  private clipboardTimer: ReturnType<typeof setTimeout> | null = null
  private lastCopiedPassword: string | null = null
  private pendingPromptKey: string | null = null

  constructor(
    private store: Store,
    private getSettings: () => Settings,
    private addNeverSaveHost: (host: string) => void,
    private getWindow: () => BaseWindow | null,
    private getDownloadsDir: () => string,
    private toast: (label: string) => void,
    private onChange?: (ev: { upserted: string[]; deleted: string[] }) => void
  ) {
    for (const row of store.loadPasswords()) {
      this.setRow(row)
    }
  }

  private setRow(row: StoredPasswordRow): void {
    const prev = this.rows.get(row.id)
    if (prev) this.unindexRow(prev)
    this.rows.set(row.id, row)
    const key = registrableDomain(row.host) || row.host.toLowerCase()
    let list = this.rowsByRegDomain.get(key)
    if (!list) {
      list = []
      this.rowsByRegDomain.set(key, list)
    }
    list.push(row)
    this.summariesCache = null
  }

  private removeRow(id: string): boolean {
    const prev = this.rows.get(id)
    if (!prev) return false
    this.rows.delete(id)
    this.unindexRow(prev)
    this.summariesCache = null
    return true
  }

  private unindexRow(row: StoredPasswordRow): void {
    const key = registrableDomain(row.host) || row.host.toLowerCase()
    const list = this.rowsByRegDomain.get(key)
    if (!list) return
    const idx = list.findIndex((r) => r.id === row.id)
    if (idx >= 0) {
      list.splice(idx, 1)
      if (list.length === 0) this.rowsByRegDomain.delete(key)
    }
  }

  private candidatesForHost(host: string): StoredPasswordRow[] {
    const key = registrableDomain(host) || host.toLowerCase()
    return this.rowsByRegDomain.get(key) ?? []
  }

  getStatus(): PasswordVaultStatus {
    return {
      count: this.rows.size,
      touchIdAvailable: this.canTouchId(),
      encryptionAvailable: safeStorage.isEncryptionAvailable(),
      applePasswordsAvailable: APPLE_PASSWORDS_AVAILABLE
    }
  }

  lock(): void {
    this.unlocked = false
    this.summariesCache = null
  }

  dispose(): void {
    if (this.clipboardTimer) {
      clearTimeout(this.clipboardTimer)
      this.clipboardTimer = null
    }
    this.lastCopiedPassword = null
    this.summariesCache = null
    this.unlocked = false
  }

  /** Prompts Touch ID (when available) and returns all saved password summaries with health flags. */
  async unlock(): Promise<SavedPasswordSummary[] | null> {
    if (!this.unlocked) {
      const ok = await this.authenticate('view your saved passwords in Cooper')
      if (!ok) return null
      this.unlocked = true
    }
    return this.listSummaries()
  }

  /** Reveals one password (requires vault to be unlocked). */
  async reveal(id: string): Promise<string | null> {
    if (!this.unlocked) {
      const ok = await this.authenticate('reveal a saved password in Cooper')
      if (!ok) return null
      this.unlocked = true
    }
    const row = this.rows.get(id)
    if (!row) return null
    return this.decrypt(row.passwordEnc)
  }

  /** Copies a password to the clipboard and optionally clears it after 30s. */
  async copy(id: string): Promise<boolean> {
    const pw = await this.reveal(id)
    if (pw === null) return false
    clipboard.writeText(pw)
    this.scheduleClipboardClear(pw)
    this.toast(this.getSettings().autoClearCopiedPassword ? 'Copied password (clears in 30s)' : 'Copied password')
    return true
  }

  private upsertRow(input: SavePasswordInput, encAvail = safeStorage.isEncryptionAvailable()): StoredPasswordRow | null {
    const parsed = normalizeCredentialOrigin(input.url)
    if (!parsed || !input.password) return null
    const username = input.username.trim()
    const notes = (input.notes ?? '').trim()
    const now = Date.now()
    const userLower = username.toLowerCase()

    const existing =
      (input.id ? this.rows.get(input.id) : undefined) ??
      this.candidatesForHost(parsed.host).find((r) => r.origin === parsed.origin && r.username.toLowerCase() === userLower)

    const row: StoredPasswordRow = {
      id: existing?.id ?? randomUUID(),
      origin: parsed.origin,
      host: parsed.host,
      username,
      passwordEnc: this.encrypt(input.password, encAvail),
      notes: notes || existing?.notes || '',
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      lastUsedAt: existing?.lastUsedAt ?? now
    }
    this.setRow(row)
    return row
  }

  /** Creates or updates a saved credential and persists it encrypted. */
  save(input: SavePasswordInput): SavedPasswordSummary[] {
    const row = this.upsertRow(input)
    if (row) {
      this.store.savePassword(row)
      this.onChange?.({ upserted: [row.id], deleted: [] })
    }
    return this.listSummaries()
  }

  delete(id: string): SavedPasswordSummary[] {
    if (this.removeRow(id)) {
      this.store.deletePassword(id)
      this.onChange?.({ upserted: [], deleted: [id] })
    }
    return this.listSummaries()
  }

  /** Exports decrypted credentials for client-side E2EE sync encryption. */
  exportForSync(ids?: readonly string[]): SyncedPasswordPayload[] {
    const encAvail = safeStorage.isEncryptionAvailable()
    const list = ids ? ids.map((id) => this.rows.get(id)).filter((r): r is StoredPasswordRow => Boolean(r)) : [...this.rows.values()]
    return list.map((r) => ({
      id: r.id,
      origin: r.origin,
      host: r.host,
      username: r.username,
      password: this.decrypt(r.passwordEnc, encAvail),
      notes: r.notes,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      lastUsedAt: r.lastUsedAt
    }))
  }

  /** Applies synced credentials from another machine without re-triggering outbound sync. */
  applyRemote(upserts: readonly SyncedPasswordPayload[], deletedIds: readonly string[]): boolean {
    const encAvail = safeStorage.isEncryptionAvailable()
    const toPersist: StoredPasswordRow[] = []
    let changed = false

    for (const p of upserts) {
      const existing = this.rows.get(p.id)
      if (existing && existing.updatedAt > p.updatedAt) continue
      const row: StoredPasswordRow = {
        id: p.id,
        origin: p.origin,
        host: p.host,
        username: p.username,
        passwordEnc: this.encrypt(p.password, encAvail),
        notes: p.notes ?? '',
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
        lastUsedAt: p.lastUsedAt
      }
      this.setRow(row)
      toPersist.push(row)
      changed = true
    }

    if (toPersist.length > 0) this.store.savePasswords(toPersist)

    for (const id of deletedIds) {
      if (this.removeRow(id)) {
        this.store.deletePassword(id)
        changed = true
      }
    }

    return changed
  }

  generate(length = 20): string {
    return generateStrongPassword(length)
  }

  async openApplePasswords(): Promise<void> {
    if (APPLE_PASSWORDS_AVAILABLE) {
      await shell.openPath(APPLE_PASSWORDS_APP)
    }
  }

  /** Imports credentials from a Chrome/Safari/Bitwarden/1Password CSV file. */
  async importCsv(): Promise<{ imported: number; skipped: number } | null> {
    const win = this.getWindow()
    const opts: Electron.OpenDialogOptions = {
      title: 'Import Passwords from CSV',
      properties: ['openFile'],
      filters: [{ name: 'CSV Files', extensions: ['csv'] }]
    }
    const res = win && !win.isDestroyed() ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    if (res.canceled || !res.filePaths[0]) return null
    return this.importCsvFromFile(res.filePaths[0])
  }

  /** Imports credentials directly from a known CSV file path. */
  async importCsvFromFile(filePath: string): Promise<{ imported: number; skipped: number }> {
    const raw = await readFile(filePath, 'utf8')
    const entries = parsePasswordsCsv(raw)
    const encAvail = safeStorage.isEncryptionAvailable()
    const toPersist = new Map<string, StoredPasswordRow>()
    let imported = 0
    let skipped = 0
    for (const e of entries) {
      const parsed = normalizeCredentialOrigin(e.url)
      if (!parsed || !e.password) {
        skipped++
        continue
      }
      const row = this.upsertRow({ url: parsed.origin, username: e.username, password: e.password, notes: e.notes }, encAvail)
      if (row) {
        toPersist.set(row.id, row)
        imported++
      }
    }
    if (toPersist.size > 0) {
      this.store.savePasswords([...toPersist.values()])
      this.onChange?.({ upserted: [...toPersist.keys()], deleted: [] })
    }
    this.toast(imported > 0 ? `Imported ${imported} ${imported === 1 ? 'password' : 'passwords'}` : 'No passwords found in CSV')
    return { imported, skipped }
  }

  /** Exports decrypted passwords to a CSV file after Touch ID / warning confirmation. */
  async exportCsv(): Promise<boolean> {
    if (this.rows.size === 0) {
      this.toast('No saved passwords to export')
      return false
    }
    const win = this.getWindow()
    const warnOpts: Electron.MessageBoxOptions = {
      type: 'warning',
      message: 'Export passwords as unencrypted CSV?',
      detail: 'Anyone who can read the exported file will be able to see your passwords. Delete the file after importing it elsewhere.',
      buttons: ['Export CSV…', 'Cancel'],
      defaultId: 1,
      cancelId: 1
    }
    const { response } =
      win && !win.isDestroyed() ? await dialog.showMessageBox(win, warnOpts) : await dialog.showMessageBox(warnOpts)
    if (response !== 0) return false

    const authed = await this.authenticate('export your saved passwords from Cooper')
    if (!authed) return false

    const saveOpts: Electron.SaveDialogOptions = {
      title: 'Export Passwords',
      defaultPath: join(this.getDownloadsDir(), 'cooper-passwords.csv'),
      filters: [{ name: 'CSV File', extensions: ['csv'] }]
    }
    const res =
      win && !win.isDestroyed() ? await dialog.showSaveDialog(win, saveOpts) : await dialog.showSaveDialog(saveOpts)
    if (res.canceled || !res.filePath) return false

    const encAvail = safeStorage.isEncryptionAvailable()
    const data = [...this.rows.values()]
      .sort((a, b) => a.host.localeCompare(b.host) || a.username.localeCompare(b.username))
      .map((r) => ({
        host: r.host,
        url: r.origin,
        username: r.username,
        password: this.decrypt(r.passwordEnc, encAvail),
        notes: r.notes
      }))
    await writeFile(res.filePath, formatPasswordsCsv(data), 'utf8')
    this.toast('Exported passwords')
    return true
  }

  /** Returns matching account labels (never plaintext passwords) + local contact profile for a page. */
  queryForPage(rawUrl: string): AutofillQueryResult {
    const s = this.getSettings()
    const parsed = normalizeCredentialOrigin(rawUrl)
    const accounts: AutofillAccountCandidate[] = []
    const builtInActive = s.passwordManager === 'cooper'

    if (builtInActive && s.autofillPasswords && parsed) {
      const matched = this.candidatesForHost(parsed.host)
        .filter((r) => matchesSiteForAutofill(r.host, parsed.host))
        .sort((a, b) => {
          const exactA = a.host === parsed.host ? 0 : 1
          const exactB = b.host === parsed.host ? 0 : 1
          if (exactA !== exactB) return exactA - exactB
          return b.lastUsedAt - a.lastUsedAt
        })
      for (const r of matched) {
        accounts.push({ id: r.id, username: r.username, host: r.host })
      }
    }

    const contact = s.autofillContactDetails && hasAnyContactValue(s.contactProfile) ? s.contactProfile : null
    return {
      accounts,
      contact,
      allowGenerate: builtInActive && (s.autofillPasswords || s.offerSavePasswords)
    }
  }

  /** Decrypts a specific account for in-page autofill (checking origin match + optional Touch ID). */
  async fillCredential(id: string, pageUrl: string): Promise<{ username: string; password: string } | null> {
    const s = this.getSettings()
    if (s.passwordManager !== 'cooper' || !s.autofillPasswords) return null
    const parsed = normalizeCredentialOrigin(pageUrl)
    const row = this.rows.get(id)
    if (!parsed || !row || !matchesSiteForAutofill(row.host, parsed.host)) return null

    if (s.requireTouchIdToFill) {
      const ok = await this.authenticate(`fill your saved password for ${row.host}`)
      if (!ok) return null
    }

    const updated: StoredPasswordRow = { ...row, lastUsedAt: Date.now() }
    this.setRow(updated)
    this.store.savePassword(updated)
    return { username: row.username, password: this.decrypt(row.passwordEnc) }
  }

  /** Handles a submitted sign-in form from a page, prompting to save or update when appropriate. */
  async onLoginSubmitted(rawUrl: string, username: string, password: string): Promise<void> {
    const s = this.getSettings()
    if (s.passwordManager !== 'cooper' || !s.offerSavePasswords) return
    const parsed = normalizeCredentialOrigin(rawUrl)
    const cleanUser = username.trim()
    if (!parsed || !password || password.length > 512) return
    if (hostMatchesAllowlist(parsed.host, s.passwordNeverSaveHosts)) return

    const existing = this.candidatesForHost(parsed.host).find(
      (r) =>
        matchesSiteForAutofill(r.host, parsed.host) &&
        (cleanUser ? r.username.toLowerCase() === cleanUser.toLowerCase() : r.origin === parsed.origin)
    )

    if (existing) {
      const currentPw = this.decrypt(existing.passwordEnc)
      if (currentPw === password) {
        const touched = { ...existing, lastUsedAt: Date.now() }
        this.setRow(touched)
        this.store.savePassword(touched)
        return
      }
    }

    const promptKey = `${parsed.origin}|${cleanUser}`
    if (this.pendingPromptKey === promptKey) return
    this.pendingPromptKey = promptKey

    try {
      const win = this.getWindow()
      const opts: Electron.MessageBoxOptions = existing
        ? {
            type: 'question',
            message: `Update saved password for “${parsed.host}”?`,
            detail: cleanUser ? `Account: ${cleanUser}` : 'A new password was entered for this site.',
            buttons: ['Update', 'Not Now'],
            defaultId: 0,
            cancelId: 1
          }
        : {
            type: 'question',
            message: `Save password for “${parsed.host}”?`,
            detail: cleanUser
              ? `Account: ${cleanUser}. Saved passwords are encrypted with ${keychainName()}.`
              : `Saved passwords are encrypted with ${keychainName()}.`,
            buttons: ['Save', 'Not Now', 'Never for This Site'],
            defaultId: 0,
            cancelId: 1
          }

      const { response } =
        win && !win.isDestroyed() ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts)

      if (response === 0) {
        const saved = this.upsertRow({
          id: existing?.id,
          url: parsed.origin,
          username: cleanUser || existing?.username || '',
          password
        })
        if (saved) {
          this.store.savePassword(saved)
          this.onChange?.({ upserted: [saved.id], deleted: [] })
        }
        this.toast(existing ? `Updated password for ${parsed.host}` : `Saved password for ${parsed.host}`)
      } else if (!existing && response === 2) {
        this.addNeverSaveHost(parsed.host)
        this.toast(`Won’t ask again for ${parsed.host}`)
      }
    } finally {
      if (this.pendingPromptKey === promptKey) this.pendingPromptKey = null
    }
  }

  private listSummaries(): SavedPasswordSummary[] {
    if (this.summariesCache) return this.summariesCache
    const encAvail = safeStorage.isEncryptionAvailable()
    const entries = [...this.rows.values()].map((r) => ({
      row: r,
      password: this.decrypt(r.passwordEnc, encAvail)
    }))
    const { weakIds, reusedIds } = analyzePasswordHealth(
      entries.map((e) => ({ id: e.row.id, password: e.password }))
    )
    this.summariesCache = entries
      .map(({ row }) => ({
        id: row.id,
        origin: row.origin,
        host: row.host,
        username: row.username,
        notes: row.notes,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        lastUsedAt: row.lastUsedAt,
        weak: weakIds.has(row.id) || undefined,
        reused: reusedIds.has(row.id) || undefined
      }))
      .sort((a, b) => a.host.localeCompare(b.host) || a.username.localeCompare(b.username))
    return this.summariesCache
  }

  private canTouchId(): boolean {
    if (process.platform !== 'darwin') return false
    try {
      return systemPreferences.canPromptTouchID()
    } catch {
      return false
    }
  }

  private async authenticate(reason: string): Promise<boolean> {
    if (!this.canTouchId()) return true
    try {
      await systemPreferences.promptTouchID(reason)
      return true
    } catch {
      return false
    }
  }

  private encrypt(plain: string, encAvail = safeStorage.isEncryptionAvailable()): Uint8Array {
    if (encAvail) {
      return new Uint8Array(safeStorage.encryptString(plain))
    }
    return new Uint8Array(Buffer.from(plain, 'utf8'))
  }

  private decrypt(enc: Uint8Array, encAvail = safeStorage.isEncryptionAvailable()): string {
    const buf = Buffer.from(enc)
    if (encAvail) {
      try {
        return safeStorage.decryptString(buf)
      } catch {
        // Fallback if stored before encryption was available.
      }
    }
    return buf.toString('utf8')
  }

  private scheduleClipboardClear(copied: string): void {
    if (this.clipboardTimer) {
      clearTimeout(this.clipboardTimer)
      this.clipboardTimer = null
    }
    this.lastCopiedPassword = copied
    if (!this.getSettings().autoClearCopiedPassword) return
    this.clipboardTimer = setTimeout(() => {
      this.clipboardTimer = null
      const expected = this.lastCopiedPassword
      this.lastCopiedPassword = null
      if (!expected) return
      void Promise.resolve(clipboard.readText())
        .then((current) => {
          if (current === expected) clipboard.clear()
        })
        .catch(() => {})
    }, CLIPBOARD_CLEAR_MS)
  }
}
