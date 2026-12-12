import { describe, expect, it } from 'vitest'
import {
  createVaultEnvelope,
  decryptSyncPayload,
  encryptSyncPayload,
  generateRecoveryKey,
  generateVaultKey,
  normalizeRecoveryKey,
  unwrapVaultEnvelope
} from './sync-crypto'

describe('sync-crypto', () => {
  it('generates formatted recovery keys and normalizes forgiving input', () => {
    const key = generateRecoveryKey()
    expect(key).toMatch(/^COOPER-[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){5}$/)
    const withoutPrefix = key.slice('COOPER-'.length).toLowerCase().replace(/-/g, ' ')
    expect(normalizeRecoveryKey(withoutPrefix)).toBe(normalizeRecoveryKey(key))
  })

  it('wraps and unwraps a VaultKey with a recovery key', () => {
    const vaultKey = generateVaultKey()
    const recoveryKey = generateRecoveryKey()
    const envelope = createVaultEnvelope(vaultKey, recoveryKey, 1700000000000)

    const unwrapped = unwrapVaultEnvelope(envelope, recoveryKey)
    expect(Buffer.from(unwrapped).equals(Buffer.from(vaultKey))).toBe(true)

    // Wrong key fails cleanly.
    const otherKey = generateRecoveryKey()
    expect(() => unwrapVaultEnvelope(envelope, otherKey)).toThrow('Invalid recovery key')
  })

  it('encrypts and decrypts payloads with AAD binding', () => {
    const vaultKey = generateVaultKey()
    const payload = { id: 'node-1', url: 'https://example.com', title: 'Example' }
    const { iv, ciphertext } = encryptSyncPayload(vaultKey, 'user-1', 'node', 'node-1', payload)

    expect(ciphertext).not.toContain('example.com')

    const decrypted = decryptSyncPayload<typeof payload>(vaultKey, 'user-1', 'node', 'node-1', iv, ciphertext)
    expect(decrypted).toEqual(payload)

    // Swapping entityId or userId must fail AAD authentication.
    expect(() => decryptSyncPayload(vaultKey, 'user-1', 'node', 'node-2', iv, ciphertext)).toThrow()
    expect(() => decryptSyncPayload(vaultKey, 'user-2', 'node', 'node-1', iv, ciphertext)).toThrow()
  })
})
