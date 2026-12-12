import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { VaultEnvelope } from '../../src/shared/sync'
import { SyncVaultCore, type SyncSqlAdapter } from './user-sync-do'

function createTestSql(): SyncSqlAdapter {
  const db = new DatabaseSync(':memory:')
  return {
    exec(query: string, ...bindings: unknown[]) {
      const trimmed = query.trim()
      if (bindings.length === 0 && trimmed.includes(';')) {
        db.exec(query)
        return { toArray: () => [] }
      }
      const stmt = db.prepare(query)
      const isSelect = /^\s*SELECT/i.test(trimmed)
      if (isSelect) {
        const rows = stmt.all(...(bindings as never[])) as Record<string, unknown>[]
        return { toArray: () => rows }
      }
      stmt.run(...(bindings as never[]))
      return { toArray: () => [] }
    }
  }
}

const sampleEnvelope: VaultEnvelope = {
  version: 1,
  kdf: 'scrypt',
  kdfParams: { N: 16384, r: 8, p: 1, keyLen: 32 },
  salt: 'c2FsdA==',
  iv: 'aXY=',
  wrappedKey: 'd3JhcHBlZA==',
  keyCheck: '0123456789abcdef',
  createdAt: 1000
}

describe('SyncVaultCore (UserSyncDO SQLite logic)', () => {
  it('creates, protects, and resets vault envelopes', () => {
    const core = new SyncVaultCore(createTestSql())
    expect(core.getVault()).toBeNull()

    expect(core.putVault(sampleEnvelope).created).toBe(true)
    expect(core.getVault()).toEqual(sampleEnvelope)

    // Cannot overwrite without reset=true.
    expect(core.putVault({ ...sampleEnvelope, keyCheck: 'fedcba9876543210' }).created).toBe(false)

    // Push an item, then reset vault: items are wiped and cursor advances.
    core.push('dev-a', [
      { entityType: 'trail', entityId: 't1', deleted: false, updatedAt: 2000, iv: 'aa', ciphertext: 'bb' }
    ])
    expect(core.pull(0).items).toHaveLength(1)

    const resetEnvelope = { ...sampleEnvelope, keyCheck: 'fedcba9876543210' }
    const res = core.putVault(resetEnvelope, true)
    expect(res.created).toBe(true)
    expect(core.getVault()?.keyCheck).toBe('fedcba9876543210')
    expect(core.pull(0).items).toHaveLength(0)
  })

  it('enforces LWW conflict resolution and monotonic cursors on push/pull', () => {
    const core = new SyncVaultCore(createTestSql())

    const r1 = core.push('dev-a', [
      { entityType: 'node', entityId: 'n1', deleted: false, updatedAt: 1000, iv: 'iv1', ciphertext: 'ct1' },
      { entityType: 'node', entityId: 'n2', deleted: false, updatedAt: 1000, iv: 'iv2', ciphertext: 'ct2' }
    ])
    expect(r1.accepted).toBe(2)
    expect(r1.cursor).toBe(2)

    // Older write for n1 is skipped; newer tombstone for n2 is accepted.
    const r2 = core.push('dev-b', [
      { entityType: 'node', entityId: 'n1', deleted: false, updatedAt: 900, iv: 'old', ciphertext: 'old' },
      { entityType: 'node', entityId: 'n2', deleted: true, updatedAt: 1500, iv: '', ciphertext: '' }
    ])
    expect(r2.accepted).toBe(1)
    expect(r2.skipped).toBe(1)
    expect(r2.cursor).toBe(3)

    // Pull since cursor 2 returns only the new tombstone for n2.
    const pulled = core.pull(2)
    expect(pulled.items).toHaveLength(1)
    expect(pulled.items[0]).toMatchObject({
      entityType: 'node',
      entityId: 'n2',
      deleted: true,
      seq: 3,
      deviceId: 'dev-b'
    })
  })
})
