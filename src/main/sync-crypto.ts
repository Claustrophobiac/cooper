import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto'
import type { SyncEntityType, VaultEnvelope } from '../shared/sync'

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const VAULT_AAD = Buffer.from('cooper:vault-key:v1', 'utf8')
const DEFAULT_SCRYPT = { N: 16384, r: 8, p: 1, keyLen: 32 } as const

function encodeBase32(bytes: Uint8Array): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const b of bytes) {
    value = (value << 8) | b
    bits += 8
    while (bits >= 5) {
      bits -= 5
      out += CROCKFORD[(value >>> bits) & 31]
    }
  }
  if (bits > 0) {
    out += CROCKFORD[(value << (5 - bits)) & 31]
  }
  return out
}

/**
 * Generates a human-friendly 120-bit recovery key formatted as:
 * `COOPER-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`
 */
export function generateRecoveryKey(): string {
  const raw = encodeBase32(randomBytes(15)) // 120 bits = 24 Crockford base32 chars
  const groups = raw.match(/.{1,4}/g) ?? [raw]
  return `COOPER-${groups.join('-')}`
}

/** Normalizes a user-entered recovery key (case-insensitive, ignores dashes/spaces, handles O/I/L typos). */
export function normalizeRecoveryKey(input: string): string {
  const stripped = input
    .trim()
    .toUpperCase()
    .replace(/^COOPER[-:\s]*/i, '')
    .replace(/[\s-]+/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
  if (stripped.length < 16) {
    throw new Error('Recovery key is too short')
  }
  for (const ch of stripped) {
    if (!CROCKFORD.includes(ch)) {
      throw new Error('Recovery key contains invalid characters')
    }
  }
  return stripped
}

/** Generates a random 256-bit AES-GCM VaultKey for encrypting all user sync items. */
export function generateVaultKey(): Uint8Array {
  return new Uint8Array(randomBytes(32))
}

export function vaultKeyCheck(vaultKey: Uint8Array): string {
  return createHash('sha256').update(vaultKey).digest('hex').slice(0, 16)
}

function deriveKek(normalizedKey: string, salt: Buffer, params: VaultEnvelope['kdfParams']): Buffer {
  return scryptSync(normalizedKey, salt, params.keyLen, {
    N: params.N,
    r: params.r,
    p: params.p
  })
}

/** Wraps a VaultKey with a KEK derived from the recovery key for safe storage on Cloudflare. */
export function createVaultEnvelope(vaultKey: Uint8Array, recoveryKey: string, now = Date.now()): VaultEnvelope {
  if (vaultKey.byteLength !== 32) {
    throw new Error('Vault key must be 32 bytes')
  }
  const normalized = normalizeRecoveryKey(recoveryKey)
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const kek = deriveKek(normalized, salt, DEFAULT_SCRYPT)

  const cipher = createCipheriv('aes-256-gcm', kek, iv)
  cipher.setAAD(VAULT_AAD)
  const encrypted = Buffer.concat([cipher.update(vaultKey), cipher.final(), cipher.getAuthTag()])

  return {
    version: 1,
    kdf: 'scrypt',
    kdfParams: { ...DEFAULT_SCRYPT },
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    wrappedKey: encrypted.toString('base64'),
    keyCheck: vaultKeyCheck(vaultKey),
    createdAt: now
  }
}

/** Unwraps a cloud-stored VaultEnvelope using the user's recovery key. */
export function unwrapVaultEnvelope(envelope: VaultEnvelope, recoveryKey: string): Uint8Array {
  if (envelope.version !== 1 || envelope.kdf !== 'scrypt') {
    throw new Error('Unsupported vault format')
  }
  const normalized = normalizeRecoveryKey(recoveryKey)
  const salt = Buffer.from(envelope.salt, 'base64')
  const iv = Buffer.from(envelope.iv, 'base64')
  const packed = Buffer.from(envelope.wrappedKey, 'base64')
  if (packed.length <= 16) {
    throw new Error('Corrupted vault envelope')
  }
  const ciphertext = packed.subarray(0, packed.length - 16)
  const tag = packed.subarray(packed.length - 16)
  const kek = deriveKek(normalized, salt, envelope.kdfParams)

  try {
    const decipher = createDecipheriv('aes-256-gcm', kek, iv)
    decipher.setAAD(VAULT_AAD)
    decipher.setAuthTag(tag)
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()])
    const key = new Uint8Array(plain)
    if (key.byteLength !== 32 || vaultKeyCheck(key) !== envelope.keyCheck) {
      throw new Error('Invalid recovery key')
    }
    return key
  } catch {
    throw new Error('Invalid recovery key')
  }
}

function recordAad(userId: string, entityType: SyncEntityType, entityId: string): Buffer {
  return Buffer.from(`${userId}:${entityType}:${entityId}`, 'utf8')
}

/** Encrypts a sync entity payload with AES-256-GCM bound to (userId, entityType, entityId). */
export function encryptSyncPayload(
  vaultKey: Uint8Array,
  userId: string,
  entityType: SyncEntityType,
  entityId: string,
  payload: unknown
): { iv: string; ciphertext: string } {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', vaultKey, iv)
  cipher.setAAD(recordAad(userId, entityType, entityId))
  const json = Buffer.from(JSON.stringify(payload), 'utf8')
  const packed = Buffer.concat([cipher.update(json), cipher.final(), cipher.getAuthTag()])
  return {
    iv: iv.toString('base64'),
    ciphertext: packed.toString('base64')
  }
}

/** Decrypts and authenticates a sync entity payload. */
export function decryptSyncPayload<T>(
  vaultKey: Uint8Array,
  userId: string,
  entityType: SyncEntityType,
  entityId: string,
  ivB64: string,
  ciphertextB64: string
): T {
  const iv = Buffer.from(ivB64, 'base64')
  const packed = Buffer.from(ciphertextB64, 'base64')
  if (packed.length <= 16) {
    throw new Error('Corrupted ciphertext')
  }
  const ciphertext = packed.subarray(0, packed.length - 16)
  const tag = packed.subarray(packed.length - 16)
  const decipher = createDecipheriv('aes-256-gcm', vaultKey, iv)
  decipher.setAAD(recordAad(userId, entityType, entityId))
  decipher.setAuthTag(tag)
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()])
  return JSON.parse(plain.toString('utf8')) as T
}
