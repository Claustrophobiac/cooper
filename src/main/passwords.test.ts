import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_SETTINGS } from '../shared/settings'
import { Store } from './store'
import { PasswordVault } from './passwords'
import { openBackup, sealBackup } from './password-backup'
import { generateStrongPassword } from './passwords-logic'

const mocks = vi.hoisted(() => ({
  verify: vi.fn(async () => true),
  available: true,
  clipboard: '',
  path: '',
  encrypt: (text: string) => Buffer.from('test:' + Buffer.from(text).toString('base64'))
}))
vi.mock('./password-auth', () => ({ verifyDevice: mocks.verify }))
vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => mocks.available,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: mocks.encrypt,
    decryptString(data: Buffer) {
      if (!data.toString().startsWith('test:')) throw new Error('Unreadable')
      return Buffer.from(data.toString().slice(5), 'base64').toString()
    }
  },
  dialog: {
    showSaveDialog: async () => ({ filePath: mocks.path }),
    showOpenDialog: async () => ({ filePaths: [mocks.path] })
  },
  systemPreferences: { canPromptTouchID: () => false },
  clipboard: {
    writeText: async (text: string) => {
      mocks.clipboard = text
    },
    readText: async () => mocks.clipboard,
    clear: async () => {
      mocks.clipboard = ''
    }
  }
}))

const site = 'https://example.com'
const input = { url: site, username: 'synthetic', password: 'dummy-credential', notes: 'private note' }
const space = { profile: 'work', section: 'finance' }
let store: Store
let vault: PasswordVault
let settings = { ...DEFAULT_SETTINGS }

beforeEach(() => {
  vi.useFakeTimers()
  mocks.verify.mockReset().mockResolvedValue(true)
  mocks.available = true
  settings = { ...DEFAULT_SETTINGS }
  store = new Store(':memory:')
  vault = new PasswordVault(
    store,
    () => settings,
    vi.fn(),
    () => null,
    () => '',
    vi.fn(),
    vi.fn(),
    vi.fn()
  )
})
afterEach(() => {
  vault.dispose()
  store.close()
  vi.useRealTimers()
})

describe('local password vault', () => {
  it('requires verification, denies writes when locked and never stores plaintext during outages', async () => {
    mocks.verify.mockResolvedValueOnce(false)
    expect(await vault.unlock()).toBeNull()
    await expect(vault.save(input)).rejects.toThrow()
    await vault.unlock()
    mocks.available = false
    await expect(vault.save(input)).rejects.toThrow()
    expect(await vault.importEntries([input])).toMatchObject({ imported: 0 })
    expect(store.loadPasswords()).toEqual([])
  })

  it('migrates readable records while isolating ambiguous bytes without modifying them', async () => {
    const old = {
      id: 'old',
      host: 'example.com',
      origin: site,
      username: input.username,
      notes: input.notes,
      passwordEnc: mocks.encrypt(input.password),
      createdAt: 1,
      updatedAt: 1,
      lastUsedAt: 1
    }
    store.savePasswords([old, { ...old, id: 'unknown', passwordEnc: Buffer.from('ambiguous') }])
    const entries = await vault.unlock()
    expect(entries).toHaveLength(1)
    expect(JSON.stringify(entries)).not.toContain(input.password)
    expect(store.loadPasswords().find((e) => e.id === 'old')).toMatchObject({ host: '', username: '', notes: '' })
    expect(Buffer.from(store.loadPasswords().find((e) => e.id === 'unknown')!.passwordEnc).toString()).toBe('ambiguous')
    expect(vault.getStatus().unavailable).toBe(1)
    vault.lock()
    await vault.unlock()
    expect(await vault.reveal('old')).toBe(input.password)
    mocks.verify.mockResolvedValueOnce(false)
    expect(await vault.reveal('old')).toBeNull()
  })

  it('limits suggestions and fills by HTTPS origin, Space, current page and lock state', async () => {
    await vault.unlock()
    const [account] = await vault.save({ ...input, scope: 'section:finance', related: ['https://login.example.com'] })
    expect(vault.queryForPage(site, space).accounts).toHaveLength(1)
    expect(vault.queryForPage('https://login.example.com', space).accounts).toHaveLength(1)
    expect(vault.queryForPage(site, { ...space, section: 'other' }).accounts).toEqual([])
    for (const url of ['http://example.com', 'https://example.com:8080', 'https://other.example.com']) {
      expect(await vault.fillCredential(account.id, url, space, () => true)).toBeNull()
    }
    expect(await vault.fillCredential(account.id, site, space, () => false)).toBeNull()
    expect(await vault.fillCredential(account.id, site, space, () => true)).toMatchObject({ password: input.password })
    settings.passwordManager = 'extension'
    expect(vault.queryForPage(site, space).accounts).toEqual([])
    settings.passwordManager = 'cooper'
    vi.advanceTimersByTime(300000)
    expect(vault.queryForPage(site, space)).toMatchObject({ accounts: [], locked: true })
    expect(await vault.fillCredential(account.id, site, space, () => true)).toBeNull()
  })

  it('invalidates verification that finishes after a device lock', async () => {
    const pending = vault.unlock()
    vault.lock()
    expect(await pending).toBeNull()
  })

  it('tracks five prior secrets, clears history and expires trash on unlock', async () => {
    await vault.unlock()
    const [{ id }] = await vault.save(input)
    for (let i = 0; i < 7; i++) await vault.save({ ...input, id, password: 'new-' + i })
    expect(await vault.reveal(id, 0)).toBe('new-5')
    expect(await vault.reveal(id, 5)).toBeNull()
    await vault.change(id, 'clearHistory')
    expect(await vault.reveal(id, 0)).toBeNull()
    await vault.change(id, 'trash')
    expect(vault.queryForPage(site, space).accounts).toEqual([])
    expect(await vault.reveal(id)).toBeNull()
    await vault.change(id, 'restore')
    expect(await vault.reveal(id)).toBe('new-6')
    await vault.change(id, 'trash')
    vi.advanceTimersByTime(30 * 86400000)
    expect(await vault.unlock()).toEqual([])
    expect(store.loadPasswords()).toHaveLength(0)
  })

  it('only clears the clipboard when it still contains the copied password', async () => {
    await vault.unlock()
    const [{ id }] = await vault.save(input)
    await vault.copy(id)
    await vi.advanceTimersByTimeAsync(30000)
    expect(mocks.clipboard).toBe('')
    await vault.copy(id)
    mocks.clipboard = 'unrelated'
    await vi.advanceTimersByTimeAsync(30000)
    expect(mocks.clipboard).toBe('unrelated')
  })

  it('restores a portable backup without overwriting existing accounts or duplicating them', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'cooper-test-'))
    mocks.path = join(folder, 'test.cooper-vault')
    const phrase = 'synthetic backup passphrase'
    try {
      await vault.unlock()
      const [{ id }] = await vault.save({ ...input, favorite: true, scope: 'profile:work' })
      await vault.save({ ...input, id, password: 'second' })
      await vault.backup('backup', phrase)
      await vault.change(id, 'trash')
      await vault.change(id, 'erase')
      await expect(vault.backup('restore', 'incorrect passphrase')).rejects.toThrow()
      expect(await vault.unlock()).toEqual([])
      expect(await vault.backup('restore', phrase)).toContain('Restored 1')
      const [restored] = (await vault.unlock())!
      expect(restored).toMatchObject({ favorite: true, scope: 'profile:work', historyCount: 1 })
      expect(await vault.reveal(restored.id, 0)).toBe(input.password)
      expect(await vault.backup('restore', phrase)).toContain('Restored 0')
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }, 20_000) // Four slow key derivations can pass 5 seconds on a busy PC.

  it('checks optional per-fill verification and configurable inactivity expiry', async () => {
    settings.passwordLockMinutes = 1
    settings.requireTouchIdToFill = true
    await vault.unlock()
    const [{ id }] = await vault.save(input)
    mocks.verify.mockResolvedValueOnce(false)
    expect(await vault.fillCredential(id, site, space, () => true)).toBeNull()
    vi.advanceTimersByTime(50000)
    vault.activity()
    vi.advanceTimersByTime(50000)
    expect(vault.getStatus().unlocked).toBe(true)
    vi.advanceTimersByTime(10000)
    expect(vault.getStatus().unlocked).toBe(false)
  })

  it('requires consent to update, respects restrictions and skips duplicate imports', async () => {
    await vault.importEntries([input])
    expect(await vault.importEntries([{ ...input, password: 'different' }])).toMatchObject({ skipped: 1 })
    vault.onLoginSubmitted(site, input.username, 'replacement', space, 'https://example.com/icon.png')
    expect(vault.prompt()).toMatchObject({ update: true, favicon: 'https://example.com/icon.png' })
    await vault.answer('cancel', input.username)
    const [account] = (await vault.unlock())!
    expect(await vault.reveal(account.id)).toBe(input.password)
    await vault.save({ ...input, id: account.id, scope: 'profile:home' })
    vault.onLoginSubmitted(site, input.username, 'replacement', space)
    expect(vault.prompt()).toBeNull()
  })

  it('sanitizes unsafe favicon URLs on the password save prompt', async () => {
    for (const unsafe of ['file:///etc/passwd', 'javascript:alert(1)', 'file://evil/share/a.ico', 'data:text/html,<svg/>']) {
      vault.onLoginSubmitted(site, 'user@example.com', 'secret-pass', space, unsafe)
      expect(vault.prompt()?.favicon, unsafe).toBeNull()
      await vault.answer('cancel', 'user@example.com')
    }
    const pngData = 'data:image/png;base64,iVBORw0KGgo='
    vault.onLoginSubmitted(site, 'user@example.com', 'secret-pass', space, pngData)
    expect(vault.prompt()?.favicon).toBe(pngData)
    await vault.answer('cancel', 'user@example.com')
  })

  it('auto-scopes passwords saved in isolated spaces and restricts SQLite file permissions to 0600', async () => {
    const isolatedWork = { profile: 'work-iso', section: null, isolated: true }
    const personal = { profile: 'personal', section: null, isolated: false }
    vault.onLoginSubmitted(site, 'work@example.com', 'work-secret-123', isolatedWork)
    await vault.answer('save', 'work@example.com')
    expect(vault.queryForPage(site, isolatedWork).accounts.map((a) => a.username)).toEqual(['work@example.com'])
    expect(vault.queryForPage(site, personal).accounts).toEqual([])

    if (process.platform !== 'win32') {
      const dir = mkdtempSync(join(tmpdir(), 'cooper-store-perm-'))
      try {
        const dbFile = join(dir, 'cooper.db')
        const s = new Store(dbFile)
        expect(statSync(dbFile).mode & 0o777).toBe(0o600)
        s.close()
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }
  })
})

it('authenticates encrypted backups and rejects tampering and wrong passphrases', async () => {
  const data = JSON.stringify(input)
  const phrase = 'synthetic backup passphrase'
  const blob = await sealBackup(data, phrase)
  expect(blob.includes(input.password)).toBe(false)
  expect(await openBackup(blob, phrase)).toBe(data)
  await expect(openBackup(blob, phrase + 'x')).rejects.toThrow()
  blob[blob.length - 1] ^= 1
  await expect(openBackup(blob, phrase)).rejects.toThrow()
})

it('supports local passphrases and alphanumeric generation', () => {
  expect(generateStrongPassword(20, 'phrase').split('-')).toHaveLength(10)
  expect(generateStrongPassword(24, 'letters')).toMatch(/^[a-zA-Z0-9]{24}$/)
})
