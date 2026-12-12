import { safeStorage } from 'electron'
import { randomUUID } from 'node:crypto'
import { hostname } from 'node:os'
import { extractSyncedSettings, mergeSyncedSettings, type Settings } from '../shared/settings'
import {
  DEFAULT_SYNC_CATEGORIES,
  type EncryptedSyncItem,
  type SyncCategories,
  type SyncConnectionState,
  type SyncDeviceInfo,
  type SyncEntityType,
  type SyncPullResponse,
  type SyncPushItem,
  type SyncPushResponse,
  type SyncStatus,
  type SyncWsServerMessage,
  type SyncedPasswordPayload,
  type VaultEnvelope
} from '../shared/sync'
import type { Folder, Pin, Section, Space, Trail, TrailNode } from '../shared/types'
import type { PasswordVault } from './passwords'
import type { Store, SyncOutboxRow } from './store'
import {
  createVaultEnvelope,
  decryptSyncPayload,
  encryptSyncPayload,
  generateRecoveryKey,
  generateVaultKey,
  unwrapVaultEnvelope
} from './sync-crypto'
import type { Changes, RemoteApplyResult, TrailEngine } from './trails'

const DEFAULT_SERVER_URL = (process.env.COOPER_SYNC_URL || 'http://127.0.0.1:8787').replace(/\/+$/, '')
const MAX_FAVICON_SYNC_LEN = 32_768
const PUSH_DEBOUNCE_MS = 1200
const PUSH_BATCH_SIZE = 200
const WS_PING_MS = 30_000

const META_SERVER_URL = 'sync.serverUrl'
const META_DEVICE_ID = 'sync.deviceId'
const META_USER_ID = 'sync.userId'
const META_EMAIL = 'sync.email'
const META_CURSOR = 'sync.cursor'
const META_LAST_SYNCED = 'sync.lastSyncedAt'
const META_CATEGORIES = 'sync.categories'
const META_SESSION_ENC = 'sync.sessionTokenEnc'
const META_VAULT_KEY_ENC = 'sync.vaultKeyEnc'
const META_RECOVERY_KEY_ENC = 'sync.recoveryKeyEnc'

export interface SyncHost {
  store: Store
  engine: TrailEngine
  getSettings: () => Settings
  applyRemoteSettings: (next: Settings) => void
  passwords: PasswordVault
  onRemoteEngineApplied: (res: RemoteApplyResult) => void
  onStatusChanged: (status: SyncStatus) => void
  toast: (label: string) => void
}

function emptyChanges(): Changes {
  return {
    spaces: [],
    deletedSpaceIds: [],
    pins: [],
    deletedPinIds: [],
    sections: [],
    deletedSectionIds: [],
    folders: [],
    deletedFolderIds: [],
    trails: [],
    nodes: [],
    deletedTrailIds: [],
    deletedNodeIds: []
  }
}

function protectSecret(plain: string): string {
  if (safeStorage.isEncryptionAvailable()) {
    return safeStorage.encryptString(plain).toString('base64')
  }
  return `plain:${Buffer.from(plain, 'utf8').toString('base64')}`
}

function unprotectSecret(stored: string | null): string | null {
  if (!stored) return null
  if (stored.startsWith('plain:')) {
    return Buffer.from(stored.slice('plain:'.length), 'base64').toString('utf8')
  }
  if (!safeStorage.isEncryptionAvailable()) return null
  try {
    return safeStorage.decryptString(Buffer.from(stored, 'base64'))
  } catch {
    return null
  }
}

function clampFavicon(favicon: string | null): string | null {
  if (!favicon) return null
  if (favicon.length > MAX_FAVICON_SYNC_LEN && favicon.startsWith('data:')) return null
  return favicon
}

function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (!trimmed) return DEFAULT_SERVER_URL
  const parsed = new URL(trimmed)
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Sync server URL must start with http:// or https://')
  }
  return `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, '')}`
}

/**
 * End-to-end encrypted cross-machine sync client for Cooper.
 * Talks to Cooper's Cloudflare Workers backend (Better Auth + D1 + UserSyncDO).
 */
export class SyncEngine {
  private serverUrl: string
  private deviceId: string
  private deviceName: string
  private userId: string | null
  private email: string | null
  private sessionToken: string | null
  private vaultKey: Uint8Array | null
  private cursor: number
  private lastSyncedAt: number | null
  private categories: SyncCategories
  private devices: SyncDeviceInfo[] = []
  private hasRemoteVault = false
  private state: SyncConnectionState = 'signed-out'
  private lastError: string | null = null
  private magicLinkPendingEmail: string | null = null
  private devMagicLinkUrl: string | null = null

  private syncing = false
  private syncQueued = false
  private pushTimer: ReturnType<typeof setTimeout> | null = null
  private ws: WebSocket | null = null
  private wsPingTimer: ReturnType<typeof setInterval> | null = null
  private wsReconnectTimer: ReturnType<typeof setTimeout> | null = null
  private wsBackoffMs = 2000
  private disposed = false

  constructor(private host: SyncHost) {
    const { store } = host
    this.serverUrl = store.getMeta(META_SERVER_URL) || DEFAULT_SERVER_URL
    let devId = store.getMeta(META_DEVICE_ID)
    if (!devId) {
      devId = randomUUID()
      store.setMeta(META_DEVICE_ID, devId)
    }
    this.deviceId = devId
    this.deviceName = hostname().replace(/\.local$/i, '') || 'Cooper Device'
    this.userId = store.getMeta(META_USER_ID)
    this.email = store.getMeta(META_EMAIL)
    this.cursor = Number(store.getMeta(META_CURSOR) ?? '0') || 0
    const lastTs = Number(store.getMeta(META_LAST_SYNCED) ?? '0')
    this.lastSyncedAt = lastTs > 0 ? lastTs : null

    try {
      const rawCat = store.getMeta(META_CATEGORIES)
      this.categories = rawCat ? { ...DEFAULT_SYNC_CATEGORIES, ...JSON.parse(rawCat) } : { ...DEFAULT_SYNC_CATEGORIES }
    } catch {
      this.categories = { ...DEFAULT_SYNC_CATEGORIES }
    }

    this.sessionToken = unprotectSecret(store.getMeta(META_SESSION_ENC))
    const vaultKeyB64 = unprotectSecret(store.getMeta(META_VAULT_KEY_ENC))
    this.vaultKey = vaultKeyB64 ? new Uint8Array(Buffer.from(vaultKeyB64, 'base64')) : null

    if (!this.sessionToken || !this.userId) {
      this.state = 'signed-out'
    } else if (!this.vaultKey) {
      this.state = 'locked'
    } else {
      this.state = 'synced'
      this.hasRemoteVault = true
    }
  }

  /** Starts background sync & realtime WebSocket if already signed in. */
  async start(): Promise<void> {
    if (!this.sessionToken || !this.userId) return
    await this.refreshAccountState()
    if (this.state === 'synced' || this.state === 'syncing') {
      void this.syncNow()
      this.connectWebSocket()
    }
  }

  dispose(): void {
    this.disposed = true
    if (this.pushTimer) clearTimeout(this.pushTimer)
    this.disconnectWebSocket()
  }

  /** True when changes should be recorded into the persistent SQLite sync_outbox. */
  shouldRecordOutbox(): boolean {
    return Boolean(this.sessionToken && this.userId && this.vaultKey)
  }

  getStatus(): SyncStatus {
    return {
      state: this.state,
      serverUrl: this.serverUrl,
      email: this.email,
      userId: this.userId,
      deviceId: this.deviceId,
      deviceName: this.deviceName,
      hasLocalKey: Boolean(this.vaultKey),
      hasRemoteVault: this.hasRemoteVault,
      lastSyncedAt: this.lastSyncedAt,
      pendingCount: this.host.store.countSyncOutbox(),
      lastError: this.lastError,
      categories: { ...this.categories },
      devices: this.devices.map((d) => ({ ...d, current: d.id === this.deviceId })),
      magicLinkPendingEmail: this.magicLinkPendingEmail,
      devMagicLinkUrl: this.devMagicLinkUrl
    }
  }

  private emit(): void {
    this.host.onStatusChanged(this.getStatus())
  }

  setServerUrl(rawUrl: string): SyncStatus {
    const normalized = normalizeServerUrl(rawUrl)
    if (normalized !== this.serverUrl) {
      this.serverUrl = normalized
      this.host.store.setMeta(META_SERVER_URL, normalized)
      this.lastError = null
      if (this.sessionToken && this.vaultKey) {
        this.disconnectWebSocket()
        this.connectWebSocket()
      }
      this.emit()
    }
    return this.getStatus()
  }

  setCategories(patch: Partial<SyncCategories>): SyncStatus {
    const prev = this.categories
    this.categories = {
      trails: patch.trails ?? prev.trails,
      settings: patch.settings ?? prev.settings,
      passwords: patch.passwords ?? prev.passwords
    }
    this.host.store.setMeta(META_CATEGORIES, JSON.stringify(this.categories))
    if (this.shouldRecordOutbox()) {
      // If a category was just re-enabled, queue its local items and sync.
      const entries: SyncOutboxRow[] = []
      const now = Date.now()
      if (!prev.settings && this.categories.settings) {
        entries.push({ entityType: 'settings', entityId: 'global', deleted: false, updatedAt: now })
      }
      if (!prev.passwords && this.categories.passwords) {
        for (const p of this.host.passwords.exportForSync()) {
          entries.push({ entityType: 'password', entityId: p.id, deleted: false, updatedAt: p.updatedAt || now })
        }
      }
      if (!prev.trails && this.categories.trails) {
        this.queueAllTrailEntities(entries, now)
      }
      if (entries.length > 0) this.host.store.queueSyncOutbox(entries)
      this.schedulePush()
    }
    this.emit()
    return this.getStatus()
  }

  /** Step 1 of magic-link sign-in: asks the Cloudflare Worker to send a magic link. */
  async requestMagicLink(rawEmail: string): Promise<SyncStatus> {
    const email = rawEmail.trim().toLowerCase()
    if (!email || !email.includes('@')) {
      this.lastError = 'Please enter a valid email address.'
      this.emit()
      return this.getStatus()
    }

    this.lastError = null
    this.devMagicLinkUrl = null
    try {
      const res = await fetch(`${this.serverUrl}/api/magic-link/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email })
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        devMagicLinkUrl?: string | null
      }
      if (!res.ok) {
        throw new Error(data.error || `Server returned ${res.status}`)
      }
      this.magicLinkPendingEmail = email
      this.devMagicLinkUrl = data.devMagicLinkUrl ?? null
      this.emit()
      return this.getStatus()
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Could not reach sync server.'
      this.emit()
      return this.getStatus()
    }
  }

  /**
   * Step 2 of magic-link sign-in: accepts any of:
   * - `cooper://auth?token=<sessionToken>` (deep link from browser callback)
   * - `https://.../api/auth/magic-link/verify?token=<magicToken>` (raw magic link URL)
   * - `<sessionToken>` (copied fallback token from callback page)
   */
  async completeAuth(input: string): Promise<SyncStatus> {
    const trimmed = input.trim()
    if (!trimmed) {
      this.lastError = 'Paste your magic link or sign-in token.'
      this.emit()
      return this.getStatus()
    }

    this.lastError = null
    try {
      let sessionToken: string | null = null

      if (trimmed.startsWith('cooper://')) {
        const u = new URL(trimmed)
        sessionToken = u.searchParams.get('token')
      } else if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        const u = new URL(trimmed)
        const magicToken = u.searchParams.get('token')
        if (!magicToken) throw new Error('That link does not contain a sign-in token.')
        // Exchange magic link token via Worker endpoint for a Better Auth bearer session token.
        const exRes = await fetch(`${this.serverUrl}/api/magic-link/exchange`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: magicToken })
        })
        const exData = (await exRes.json().catch(() => ({}))) as { token?: string; error?: string }
        if (!exRes.ok || !exData.token) {
          throw new Error(exData.error || 'Magic link is invalid or has expired.')
        }
        sessionToken = exData.token
      } else {
        sessionToken = trimmed
      }

      if (!sessionToken) throw new Error('Invalid sign-in token.')

      // Validate session token with /api/me
      const meRes = await fetch(`${this.serverUrl}/api/me`, {
        headers: {
          Authorization: `Bearer ${sessionToken}`,
          'X-Cooper-Device-Id': this.deviceId
        }
      })
      if (!meRes.ok) {
        throw new Error('Sign-in token is invalid or expired.')
      }
      const me = (await meRes.json()) as {
        user: { id: string; email: string; name: string }
        devices: SyncDeviceInfo[]
      }

      this.sessionToken = sessionToken
      this.userId = me.user.id
      this.email = me.user.email
      this.devices = me.devices ?? []
      this.magicLinkPendingEmail = null
      this.devMagicLinkUrl = null

      this.host.store.setMeta(META_SESSION_ENC, protectSecret(sessionToken))
      this.host.store.setMeta(META_USER_ID, me.user.id)
      this.host.store.setMeta(META_EMAIL, me.user.email)

      await this.registerDevice()
      await this.refreshVaultStatus()

      if (this.vaultKey && this.hasRemoteVault) {
        this.state = 'synced'
        this.emit()
        void this.syncNow()
        this.connectWebSocket()
      } else {
        this.emit()
      }
      return this.getStatus()
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Sign-in failed.'
      this.emit()
      return this.getStatus()
    }
  }

  /** Creates a new E2EE vault on the first device and returns the Recovery Key to show once. */
  async createVault(): Promise<{ status: SyncStatus; recoveryKey: string }> {
    if (!this.sessionToken || !this.userId) {
      throw new Error('Sign in before creating a sync vault.')
    }
    const vaultKey = generateVaultKey()
    const recoveryKey = generateRecoveryKey()
    const envelope = createVaultEnvelope(vaultKey, recoveryKey)

    const res = await this.authedFetch('/api/sync/vault', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ envelope, reset: false, deviceId: this.deviceId })
    })
    if (res.status === 409) {
      this.hasRemoteVault = true
      this.state = 'locked'
      this.lastError = 'An encrypted vault already exists for this account. Enter your recovery key to unlock it.'
      this.emit()
      throw new Error(this.lastError)
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(text || `Failed to create vault (${res.status})`)
    }

    this.storeLocalKeys(vaultKey, recoveryKey)
    this.hasRemoteVault = true
    this.cursor = 0
    this.host.store.setMeta(META_CURSOR, '0')
    this.queueAllLocalForSync()
    this.lastError = null
    this.state = 'syncing'
    this.emit()

    await this.syncNow()
    this.connectWebSocket()
    return { status: this.getStatus(), recoveryKey }
  }

  /** Unlocks an existing cloud E2EE vault on a new device using the Recovery Key. */
  async unlockVault(recoveryKey: string): Promise<SyncStatus> {
    if (!this.sessionToken || !this.userId) {
      this.lastError = 'Sign in first.'
      this.emit()
      return this.getStatus()
    }
    this.lastError = null
    try {
      const res = await this.authedFetch('/api/sync/vault', { method: 'GET' })
      if (res.status === 404) {
        this.hasRemoteVault = false
        this.state = 'needs-vault'
        this.emit()
        return this.getStatus()
      }
      if (!res.ok) throw new Error(`Could not load vault (${res.status})`)
      const data = (await res.json()) as { envelope: VaultEnvelope }
      const vaultKey = unwrapVaultEnvelope(data.envelope, recoveryKey)

      this.storeLocalKeys(vaultKey, recoveryKey.trim())
      this.hasRemoteVault = true
      this.cursor = 0
      this.host.store.setMeta(META_CURSOR, '0')
      this.state = 'syncing'
      this.emit()

      // Pull remote state first (merges cleanly and replaces pristine local space if empty),
      // then queue any remaining local items so both machines converge.
      await this.syncNow()
      this.queueAllLocalForSync()
      await this.syncNow()
      this.connectWebSocket()
      return this.getStatus()
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Invalid recovery key.'
      this.emit()
      return this.getStatus()
    }
  }

  /** Wipes server ciphertext and starts a fresh encrypted vault from this device's local data. */
  async resetVault(): Promise<{ status: SyncStatus; recoveryKey: string }> {
    if (!this.sessionToken || !this.userId) {
      throw new Error('Sign in first.')
    }
    const vaultKey = generateVaultKey()
    const recoveryKey = generateRecoveryKey()
    const envelope = createVaultEnvelope(vaultKey, recoveryKey)

    const res = await this.authedFetch('/api/sync/vault', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ envelope, reset: true, deviceId: this.deviceId })
    })
    if (!res.ok) {
      throw new Error(`Could not reset cloud vault (${res.status})`)
    }

    this.storeLocalKeys(vaultKey, recoveryKey)
    this.hasRemoteVault = true
    this.cursor = 0
    this.host.store.setMeta(META_CURSOR, '0')
    this.host.store.clearAllSyncOutbox()
    this.queueAllLocalForSync()
    this.lastError = null
    this.state = 'syncing'
    this.emit()

    await this.syncNow()
    this.connectWebSocket()
    return { status: this.getStatus(), recoveryKey }
  }

  revealRecoveryKey(): string | null {
    return unprotectSecret(this.host.store.getMeta(META_RECOVERY_KEY_ENC))
  }

  async revokeDevice(targetDeviceId: string): Promise<SyncStatus> {
    if (!this.sessionToken) return this.getStatus()
    try {
      const res = await this.authedFetch(`/api/devices/${encodeURIComponent(targetDeviceId)}`, {
        method: 'DELETE'
      })
      if (res.ok) {
        const data = (await res.json()) as { devices?: SyncDeviceInfo[] }
        if (data.devices) this.devices = data.devices
        if (targetDeviceId === this.deviceId) {
          return this.signOut()
        }
      }
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Could not remove device.'
    }
    this.emit()
    return this.getStatus()
  }

  async signOut(): Promise<SyncStatus> {
    this.disconnectWebSocket()
    if (this.pushTimer) {
      clearTimeout(this.pushTimer)
      this.pushTimer = null
    }
    if (this.sessionToken) {
      await this.authedFetch(`/api/devices/${encodeURIComponent(this.deviceId)}`, { method: 'DELETE' }).catch(() => {})
    }
    this.sessionToken = null
    this.userId = null
    this.email = null
    this.vaultKey = null
    this.hasRemoteVault = false
    this.devices = []
    this.cursor = 0
    this.lastSyncedAt = null
    this.lastError = null
    this.magicLinkPendingEmail = null
    this.devMagicLinkUrl = null
    this.state = 'signed-out'

    const { store } = this.host
    store.deleteMeta(META_SESSION_ENC)
    store.deleteMeta(META_VAULT_KEY_ENC)
    store.deleteMeta(META_RECOVERY_KEY_ENC)
    store.deleteMeta(META_USER_ID)
    store.deleteMeta(META_EMAIL)
    store.deleteMeta(META_CURSOR)
    store.deleteMeta(META_LAST_SYNCED)
    store.clearAllSyncOutbox()

    this.emit()
    return this.getStatus()
  }

  // ── local change hooks ─────────────────────────────────────

  notifyLocalDataChanged(): void {
    if (!this.shouldRecordOutbox()) return
    this.schedulePush()
  }

  notifySettingsChanged(): void {
    if (!this.shouldRecordOutbox() || !this.categories.settings) return
    this.host.store.queueSyncOutbox([
      { entityType: 'settings', entityId: 'global', deleted: false, updatedAt: Date.now() }
    ])
    this.schedulePush()
  }

  notifyPasswordsChanged(ev: { upserted: string[]; deleted: string[] }): void {
    if (!this.shouldRecordOutbox() || !this.categories.passwords) return
    const now = Date.now()
    const rows: SyncOutboxRow[] = [
      ...ev.upserted.map((id) => ({ entityType: 'password' as const, entityId: id, deleted: false, updatedAt: now })),
      ...ev.deleted.map((id) => ({ entityType: 'password' as const, entityId: id, deleted: true, updatedAt: now }))
    ]
    if (rows.length > 0) {
      this.host.store.queueSyncOutbox(rows)
      this.schedulePush()
    }
  }

  private schedulePush(): void {
    if (this.disposed || !this.shouldRecordOutbox()) return
    if (this.pushTimer) clearTimeout(this.pushTimer)
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null
      void this.syncNow()
    }, PUSH_DEBOUNCE_MS)
  }

  // ── core sync loop (pull → decrypt → apply → encrypt → push) ─

  async syncNow(): Promise<SyncStatus> {
    if (!this.sessionToken || !this.userId || !this.vaultKey) {
      return this.getStatus()
    }
    if (this.syncing) {
      this.syncQueued = true
      return this.getStatus()
    }

    this.syncing = true
    this.state = 'syncing'
    this.lastError = null
    this.emit()

    try {
      await this.pullAll()
      await this.pushAll()
      this.lastSyncedAt = Date.now()
      this.host.store.setMeta(META_LAST_SYNCED, String(this.lastSyncedAt))
      this.state = 'synced'
      this.lastError = null
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync failed'
      if (msg === 'UNAUTHORIZED') {
        this.state = 'error'
        this.lastError = 'Session expired or this device was removed. Please sign in again.'
        this.disconnectWebSocket()
      } else if (err instanceof TypeError || /fetch|network|ECONNREFUSED|ENOTFOUND/i.test(msg)) {
        this.state = 'offline'
        this.lastError = null
      } else {
        this.state = 'error'
        this.lastError = msg
      }
    } finally {
      this.syncing = false
      this.emit()
      if (this.syncQueued && !this.disposed) {
        this.syncQueued = false
        void this.syncNow()
      }
    }
    return this.getStatus()
  }

  private async pullAll(): Promise<void> {
    let hasMore = true
    while (hasMore) {
      const res = await this.authedFetch(`/api/sync/pull?since=${this.cursor}&limit=500`, { method: 'GET' })
      if (res.status === 401) throw new Error('UNAUTHORIZED')
      if (!res.ok) throw new Error(`Sync pull failed (${res.status})`)
      const data = (await res.json()) as SyncPullResponse

      if (data.items.length > 0) {
        this.applyPulledItems(data.items)
      }
      if (data.cursor > this.cursor) {
        this.cursor = data.cursor
        this.host.store.setMeta(META_CURSOR, String(this.cursor))
      }
      hasMore = data.hasMore
    }
  }

  private applyPulledItems(items: EncryptedSyncItem[]): void {
    const vaultKey = this.vaultKey
    const userId = this.userId
    if (!vaultKey || !userId) return

    const { store, engine } = this.host
    const changes = emptyChanges()
    const timestamps = new Map<string, number>()
    let hasTrailChanges = false
    let remoteSettings: { data: Partial<Settings>; updatedAt: number } | null = null
    const passwordUpserts: SyncedPasswordPayload[] = []
    const passwordDeletes: string[] = []

    for (const item of items) {
      // Ignore our own device's echoed writes if we already have an equal or newer timestamp.
      const localTs = store.getSyncTimestamp(item.entityType, item.entityId)
      if (item.updatedAt < localTs) continue
      if (item.deviceId === this.deviceId && item.updatedAt <= localTs) continue

      const key = `${item.entityType}:${item.entityId}`
      if (item.entityType === 'settings') {
        if (!this.categories.settings || item.deleted) continue
        try {
          const payload = decryptSyncPayload<Partial<Settings>>(
            vaultKey,
            userId,
            item.entityType,
            item.entityId,
            item.iv,
            item.ciphertext
          )
          if (!remoteSettings || item.updatedAt >= remoteSettings.updatedAt) {
            remoteSettings = { data: payload, updatedAt: item.updatedAt }
          }
        } catch {
          // Ignore corrupted or mismatched-key record.
        }
        continue
      }

      if (item.entityType === 'password') {
        if (!this.categories.passwords) continue
        if (item.deleted) {
          passwordDeletes.push(item.entityId)
          store.setSyncTimestamp('password', item.entityId, item.updatedAt)
        } else {
          try {
            const payload = decryptSyncPayload<SyncedPasswordPayload>(
              vaultKey,
              userId,
              item.entityType,
              item.entityId,
              item.iv,
              item.ciphertext
            )
            passwordUpserts.push(payload)
            store.setSyncTimestamp('password', item.entityId, item.updatedAt)
          } catch {
            // Skip unreadable entry.
          }
        }
        continue
      }

      if (!this.categories.trails) continue
      timestamps.set(key, item.updatedAt)
      hasTrailChanges = true

      if (item.deleted) {
        switch (item.entityType) {
          case 'space':
            changes.deletedSpaceIds.push(item.entityId)
            break
          case 'pin':
            changes.deletedPinIds.push(item.entityId)
            break
          case 'section':
            changes.deletedSectionIds.push(item.entityId)
            break
          case 'folder':
            changes.deletedFolderIds.push(item.entityId)
            break
          case 'trail':
            changes.deletedTrailIds.push(item.entityId)
            break
          case 'node':
            changes.deletedNodeIds.push(item.entityId)
            break
        }
        continue
      }

      try {
        const raw = decryptSyncPayload<unknown>(
          vaultKey,
          userId,
          item.entityType,
          item.entityId,
          item.iv,
          item.ciphertext
        )
        switch (item.entityType) {
          case 'space':
            changes.spaces.push(raw as Space)
            break
          case 'pin':
            changes.pins.push(raw as Pin)
            break
          case 'section':
            changes.sections.push(raw as Section)
            break
          case 'folder':
            changes.folders.push(raw as Folder)
            break
          case 'trail':
            changes.trails.push(raw as Trail)
            break
          case 'node':
            changes.nodes.push(raw as TrailNode)
            break
        }
      } catch {
        // Ignore undecryptable record.
      }
    }

    if (hasTrailChanges) {
      const res = engine.applyRemoteChanges(changes)
      if (res.changed) {
        store.saveRemote(res.applied, timestamps, engine.currentTrailId, engine.activeSpaceId)
        this.host.onRemoteEngineApplied(res)
      }
    }

    if (remoteSettings) {
      store.setSyncTimestamp('settings', 'global', remoteSettings.updatedAt)
      const merged = mergeSyncedSettings(this.host.getSettings(), remoteSettings.data)
      this.host.applyRemoteSettings(merged)
    }

    if (passwordUpserts.length > 0 || passwordDeletes.length > 0) {
      this.host.passwords.applyRemote(passwordUpserts, passwordDeletes)
    }
  }

  private async pushAll(): Promise<void> {
    const vaultKey = this.vaultKey
    const userId = this.userId
    if (!vaultKey || !userId) return

    while (true) {
      const outbox = this.host.store.loadSyncOutbox(PUSH_BATCH_SIZE)
      if (outbox.length === 0) break

      const items: SyncPushItem[] = []
      const toAck: SyncOutboxRow[] = []

      for (const entry of outbox) {
        toAck.push(entry)
        if (!this.isCategoryEnabled(entry.entityType)) continue

        if (entry.deleted) {
          items.push({
            entityType: entry.entityType,
            entityId: entry.entityId,
            deleted: true,
            updatedAt: entry.updatedAt,
            iv: '',
            ciphertext: ''
          })
          continue
        }

        const payload = this.serializeLocalEntity(entry.entityType, entry.entityId)
        if (!payload) {
          // Entity disappeared locally before push → send tombstone.
          items.push({
            entityType: entry.entityType,
            entityId: entry.entityId,
            deleted: true,
            updatedAt: entry.updatedAt,
            iv: '',
            ciphertext: ''
          })
          continue
        }

        const { iv, ciphertext } = encryptSyncPayload(vaultKey, userId, entry.entityType, entry.entityId, payload)
        items.push({
          entityType: entry.entityType,
          entityId: entry.entityId,
          deleted: false,
          updatedAt: entry.updatedAt,
          iv,
          ciphertext
        })
      }

      if (items.length > 0) {
        const res = await this.authedFetch('/api/sync/push', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deviceId: this.deviceId, items })
        })
        if (res.status === 401) throw new Error('UNAUTHORIZED')
        if (!res.ok) throw new Error(`Sync push failed (${res.status})`)
        const data = (await res.json()) as SyncPushResponse
        if (data.cursor > this.cursor) {
          this.cursor = data.cursor
          this.host.store.setMeta(META_CURSOR, String(this.cursor))
        }
      }

      this.host.store.ackSyncOutbox(toAck)
      if (outbox.length < PUSH_BATCH_SIZE) break
    }
  }

  private isCategoryEnabled(type: SyncEntityType): boolean {
    if (type === 'settings') return this.categories.settings
    if (type === 'password') return this.categories.passwords
    return this.categories.trails
  }

  private serializeLocalEntity(type: SyncEntityType, id: string): unknown | null {
    const { engine } = this.host
    switch (type) {
      case 'space':
        return engine.spaces.get(id) ?? null
      case 'pin': {
        const p = engine.pins.get(id)
        return p ? { ...p, favicon: clampFavicon(p.favicon) } : null
      }
      case 'section':
        return engine.sections.get(id) ?? null
      case 'folder':
        return engine.folders.get(id) ?? null
      case 'trail':
        return engine.trails.get(id) ?? null
      case 'node': {
        const n = engine.nodes.get(id)
        return n ? { ...n, favicon: clampFavicon(n.favicon) } : null
      }
      case 'settings':
        return extractSyncedSettings(this.host.getSettings())
      case 'password':
        return this.host.passwords.exportForSync([id])[0] ?? null
    }
  }

  private queueAllTrailEntities(entries: SyncOutboxRow[], now: number): void {
    const { engine, store } = this.host
    const ts = (type: SyncEntityType, id: string, fallback: number) =>
      Math.max(store.getSyncTimestamp(type, id), fallback || now)

    for (const s of engine.spaces.values()) {
      entries.push({ entityType: 'space', entityId: s.id, deleted: false, updatedAt: ts('space', s.id, s.createdAt) })
    }
    for (const p of engine.pins.values()) {
      entries.push({ entityType: 'pin', entityId: p.id, deleted: false, updatedAt: ts('pin', p.id, p.createdAt) })
    }
    for (const sec of engine.sections.values()) {
      entries.push({ entityType: 'section', entityId: sec.id, deleted: false, updatedAt: ts('section', sec.id, sec.createdAt) })
    }
    for (const f of engine.folders.values()) {
      entries.push({ entityType: 'folder', entityId: f.id, deleted: false, updatedAt: ts('folder', f.id, f.createdAt) })
    }
    for (const t of engine.trails.values()) {
      entries.push({ entityType: 'trail', entityId: t.id, deleted: false, updatedAt: ts('trail', t.id, t.lastUsedAt || t.createdAt) })
    }
    for (const n of engine.nodes.values()) {
      entries.push({ entityType: 'node', entityId: n.id, deleted: false, updatedAt: ts('node', n.id, n.lastVisitedAt || n.createdAt) })
    }
  }

  private queueAllLocalForSync(): void {
    const now = Date.now()
    const entries: SyncOutboxRow[] = []
    if (this.categories.trails) this.queueAllTrailEntities(entries, now)
    if (this.categories.settings) {
      entries.push({ entityType: 'settings', entityId: 'global', deleted: false, updatedAt: now })
    }
    if (this.categories.passwords) {
      for (const p of this.host.passwords.exportForSync()) {
        entries.push({ entityType: 'password', entityId: p.id, deleted: false, updatedAt: p.updatedAt || now })
      }
    }
    if (entries.length > 0) {
      this.host.store.queueSyncOutbox(entries)
    }
  }

  // ── account & vault helpers ────────────────────────────────

  private storeLocalKeys(vaultKey: Uint8Array, recoveryKey: string): void {
    this.vaultKey = vaultKey
    this.host.store.setMeta(META_VAULT_KEY_ENC, protectSecret(Buffer.from(vaultKey).toString('base64')))
    this.host.store.setMeta(META_RECOVERY_KEY_ENC, protectSecret(recoveryKey))
  }

  private async authedFetch(path: string, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers)
    if (this.sessionToken) headers.set('Authorization', `Bearer ${this.sessionToken}`)
    headers.set('X-Cooper-Device-Id', this.deviceId)
    return fetch(`${this.serverUrl}${path}`, { ...init, headers })
  }

  private async registerDevice(): Promise<void> {
    const res = await this.authedFetch('/api/devices/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: this.deviceId,
        name: this.deviceName,
        platform: process.platform
      })
    })
    if (res.ok) {
      const data = (await res.json()) as { devices?: SyncDeviceInfo[] }
      if (data.devices) this.devices = data.devices
    }
  }

  private async refreshAccountState(): Promise<void> {
    try {
      const res = await this.authedFetch('/api/me', { method: 'GET' })
      if (res.status === 401) {
        this.state = 'error'
        this.lastError = 'Session expired. Please sign in again.'
        this.emit()
        return
      }
      if (!res.ok) return
      const me = (await res.json()) as {
        user: { id: string; email: string }
        devices: SyncDeviceInfo[]
      }
      this.email = me.user.email
      this.devices = me.devices ?? []
      await this.refreshVaultStatus()
      this.emit()
    } catch {
      this.state = 'offline'
      this.emit()
    }
  }

  private async refreshVaultStatus(): Promise<void> {
    const res = await this.authedFetch('/api/sync/vault', { method: 'GET' })
    if (res.status === 404) {
      this.hasRemoteVault = false
      this.vaultKey = null
      this.state = 'needs-vault'
      return
    }
    if (res.ok) {
      this.hasRemoteVault = true
      this.state = this.vaultKey ? 'synced' : 'locked'
    }
  }

  // ── realtime WebSocket (UserSyncDO hibernation) ────────────

  private connectWebSocket(): void {
    if (this.disposed || !this.sessionToken || !this.vaultKey || this.ws) return
    if (typeof WebSocket === 'undefined') return

    const wsBase = this.serverUrl.replace(/^http/i, 'ws')
    const url = `${wsBase}/api/sync/ws?deviceId=${encodeURIComponent(this.deviceId)}&token=${encodeURIComponent(this.sessionToken)}`

    try {
      const ws = new WebSocket(url)
      this.ws = ws

      ws.addEventListener('open', () => {
        this.wsBackoffMs = 2000
        if (this.state === 'offline') {
          void this.syncNow()
        }
        if (this.wsPingTimer) clearInterval(this.wsPingTimer)
        this.wsPingTimer = setInterval(() => {
          if (this.ws?.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ type: 'ping' }))
          }
        }, WS_PING_MS)
      })

      ws.addEventListener('message', (ev) => {
        if (typeof ev.data !== 'string') return
        try {
          const msg = JSON.parse(ev.data) as SyncWsServerMessage
          if (msg.type === 'delta' && msg.fromDeviceId !== this.deviceId) {
            void this.syncNow()
          } else if (msg.type === 'vault-reset' && msg.fromDeviceId !== this.deviceId) {
            this.vaultKey = null
            this.host.store.deleteMeta(META_VAULT_KEY_ENC)
            this.host.store.deleteMeta(META_RECOVERY_KEY_ENC)
            this.state = 'locked'
            this.lastError = 'Your sync vault was reset on another device. Enter the new recovery key to reconnect.'
            this.disconnectWebSocket()
            this.emit()
          }
        } catch {
          // Ignore malformed frame.
        }
      })

      ws.addEventListener('close', () => {
        this.cleanupWsSocket()
        this.scheduleWsReconnect()
      })

      ws.addEventListener('error', () => {
        this.cleanupWsSocket()
        this.scheduleWsReconnect()
      })
    } catch {
      this.scheduleWsReconnect()
    }
  }

  private cleanupWsSocket(): void {
    if (this.wsPingTimer) {
      clearInterval(this.wsPingTimer)
      this.wsPingTimer = null
    }
    this.ws = null
  }

  private disconnectWebSocket(): void {
    if (this.wsReconnectTimer) {
      clearTimeout(this.wsReconnectTimer)
      this.wsReconnectTimer = null
    }
    const existing = this.ws
    this.cleanupWsSocket()
    try {
      existing?.close()
    } catch {
      // Already closed.
    }
  }

  private scheduleWsReconnect(): void {
    if (this.disposed || !this.sessionToken || !this.vaultKey) return
    if (this.wsReconnectTimer) return
    const delay = this.wsBackoffMs
    this.wsBackoffMs = Math.min(60_000, this.wsBackoffMs * 2)
    this.wsReconnectTimer = setTimeout(() => {
      this.wsReconnectTimer = null
      this.connectWebSocket()
    }, delay)
  }
}
