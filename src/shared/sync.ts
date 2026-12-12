/**
 * Shared sync protocol types used by both Cooper's Electron main process
 * and the Cloudflare Workers sync server.
 */

export type SyncEntityType =
  | 'space'
  | 'pin'
  | 'section'
  | 'folder'
  | 'trail'
  | 'node'
  | 'settings'
  | 'password'

export interface SyncCategories {
  trails: boolean
  settings: boolean
  passwords: boolean
}

export const DEFAULT_SYNC_CATEGORIES: SyncCategories = {
  trails: true,
  settings: true,
  passwords: true
}

/**
 * Cloud-stored vault key envelope. The server never sees the plaintext VaultKey
 * or Recovery Key — only this wrapped blob + KDF parameters.
 */
export interface VaultEnvelope {
  version: 1
  kdf: 'scrypt'
  kdfParams: {
    N: number
    r: number
    p: number
    keyLen: number
  }
  /** Base64 16-byte random salt */
  salt: string
  /** Base64 12-byte AES-GCM IV */
  iv: string
  /** Base64 AES-256-GCM wrapped 32-byte VaultKey (ciphertext + 16-byte auth tag) */
  wrappedKey: string
  /** First 16 hex chars of SHA-256(vaultKey) to detect wrong recovery keys cleanly */
  keyCheck: string
  createdAt: number
}

export interface SyncPushItem {
  entityType: SyncEntityType
  entityId: string
  deleted: boolean
  updatedAt: number
  /** Base64 12-byte AES-GCM IV (empty string when deleted) */
  iv: string
  /** Base64 AES-256-GCM ciphertext + tag (empty string when deleted) */
  ciphertext: string
}

export interface EncryptedSyncItem extends SyncPushItem {
  seq: number
  deviceId: string
}

export interface SyncPushRequest {
  deviceId: string
  items: SyncPushItem[]
}

export interface SyncPushResponse {
  cursor: number
  accepted: number
  skipped: number
}

export interface SyncPullResponse {
  items: EncryptedSyncItem[]
  cursor: number
  hasMore: boolean
}

export interface SyncDeviceInfo {
  id: string
  name: string
  platform: string
  createdAt: number
  lastSeenAt: number
  current?: boolean
}

export type SyncConnectionState =
  | 'signed-out'
  | 'needs-vault'
  | 'locked'
  | 'syncing'
  | 'synced'
  | 'offline'
  | 'error'

export interface SyncStatus {
  state: SyncConnectionState
  serverUrl: string
  email: string | null
  userId: string | null
  deviceId: string
  deviceName: string
  hasLocalKey: boolean
  hasRemoteVault: boolean
  lastSyncedAt: number | null
  pendingCount: number
  lastError: string | null
  categories: SyncCategories
  devices: SyncDeviceInfo[]
  magicLinkPendingEmail: string | null
  /** Populated only when connecting to a local dev server with ALLOW_DEV_MAGIC_LINK=true. */
  devMagicLinkUrl: string | null
}

/** Plaintext password payload encrypted inside an E2EE sync item (never stored plaintext on server). */
export interface SyncedPasswordPayload {
  id: string
  origin: string
  host: string
  username: string
  password: string
  notes: string
  createdAt: number
  updatedAt: number
  lastUsedAt: number
}

/** Realtime server → client WebSocket message from UserSyncDO. */
export type SyncWsServerMessage =
  | { type: 'delta'; seq: number; fromDeviceId: string }
  | { type: 'vault-reset'; seq: number; fromDeviceId: string }
  | { type: 'pong'; ts: number }
