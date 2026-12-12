import type {
  EncryptedSyncItem,
  SyncEntityType,
  SyncPullResponse,
  SyncPushItem,
  SyncPushResponse,
  SyncWsServerMessage,
  VaultEnvelope
} from '../../src/shared/sync'

const VALID_ENTITY_TYPES = new Set<SyncEntityType>([
  'space',
  'pin',
  'section',
  'folder',
  'trail',
  'node',
  'settings',
  'password'
])

/** Minimal SQL adapter matching both Cloudflare DurableObject `ctx.storage.sql` and test SQLite. */
export interface SyncSqlAdapter {
  exec(query: string, ...bindings: unknown[]): { toArray(): Record<string, unknown>[] }
}

/**
 * Pure per-user E2EE sync vault store backed by SQLite (inside UserSyncDO).
 * Keeps opaque encrypted blobs, monotonic sequence cursors, and LWW conflict resolution.
 */
export class SyncVaultCore {
  constructor(private sql: SyncSqlAdapter) {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS vault_meta (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        envelope_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sync_seq (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        value INTEGER NOT NULL DEFAULT 0
      );
      INSERT OR IGNORE INTO sync_seq (id, value) VALUES (1, 0);
      CREATE TABLE IF NOT EXISTS sync_items (
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        deleted INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        iv TEXT NOT NULL,
        ciphertext TEXT NOT NULL,
        device_id TEXT NOT NULL,
        PRIMARY KEY (entity_type, entity_id)
      );
      CREATE INDEX IF NOT EXISTS sync_items_seq ON sync_items (seq ASC);
    `)
  }

  getVault(): VaultEnvelope | null {
    const rows = this.sql.exec('SELECT envelope_json FROM vault_meta WHERE id = 1').toArray()
    const raw = rows[0]?.envelope_json
    if (typeof raw !== 'string') return null
    return JSON.parse(raw) as VaultEnvelope
  }

  putVault(envelope: VaultEnvelope, reset = false): { created: boolean; cursor: number } {
    const existing = this.getVault()
    if (existing && !reset) {
      return { created: false, cursor: this.currentCursor() }
    }
    if (reset) {
      this.sql.exec('DELETE FROM sync_items')
    }
    const nextSeq = this.nextSeq()
    this.sql.exec(
      'INSERT OR REPLACE INTO vault_meta (id, envelope_json) VALUES (1, ?)',
      JSON.stringify(envelope)
    )
    return { created: true, cursor: nextSeq }
  }

  currentCursor(): number {
    const rows = this.sql.exec('SELECT value FROM sync_seq WHERE id = 1').toArray()
    return Number(rows[0]?.value ?? 0)
  }

  private nextSeq(): number {
    this.sql.exec('UPDATE sync_seq SET value = value + 1 WHERE id = 1')
    return this.currentCursor()
  }

  push(deviceId: string, items: SyncPushItem[]): SyncPushResponse {
    let accepted = 0
    let skipped = 0

    for (const item of items) {
      if (!VALID_ENTITY_TYPES.has(item.entityType) || !item.entityId) {
        skipped++
        continue
      }
      if (!item.deleted && (!item.iv || !item.ciphertext)) {
        skipped++
        continue
      }

      const existingRows = this.sql
        .exec(
          'SELECT updated_at, device_id FROM sync_items WHERE entity_type = ? AND entity_id = ?',
          item.entityType,
          item.entityId
        )
        .toArray()

      if (existingRows.length > 0) {
        const existingUpdated = Number(existingRows[0].updated_at ?? 0)
        const existingDevice = String(existingRows[0].device_id ?? '')
        // LWW: reject strictly older timestamps; break ties deterministically by deviceId.
        if (
          item.updatedAt < existingUpdated ||
          (item.updatedAt === existingUpdated && deviceId < existingDevice)
        ) {
          skipped++
          continue
        }
      }

      const seq = this.nextSeq()
      this.sql.exec(
        `INSERT OR REPLACE INTO sync_items
         (entity_type, entity_id, seq, deleted, updated_at, iv, ciphertext, device_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        item.entityType,
        item.entityId,
        seq,
        item.deleted ? 1 : 0,
        item.updatedAt,
        item.deleted ? '' : item.iv,
        item.deleted ? '' : item.ciphertext,
        deviceId
      )
      accepted++
    }

    return {
      cursor: this.currentCursor(),
      accepted,
      skipped
    }
  }

  pull(since: number, limit = 500): SyncPullResponse {
    const capped = Math.max(1, Math.min(1000, Math.floor(limit)))
    const rows = this.sql
      .exec(
        `SELECT entity_type, entity_id, seq, deleted, updated_at, iv, ciphertext, device_id
         FROM sync_items
         WHERE seq > ?
         ORDER BY seq ASC
         LIMIT ?`,
        since,
        capped + 1
      )
      .toArray()

    const hasMore = rows.length > capped
    const slice = hasMore ? rows.slice(0, capped) : rows
    const items: EncryptedSyncItem[] = slice.map((r) => ({
      entityType: r.entity_type as SyncEntityType,
      entityId: String(r.entity_id),
      seq: Number(r.seq),
      deleted: Boolean(r.deleted),
      updatedAt: Number(r.updated_at),
      iv: String(r.iv ?? ''),
      ciphertext: String(r.ciphertext ?? ''),
      deviceId: String(r.device_id ?? '')
    }))

    const cursor =
      items.length > 0 ? items[items.length - 1].seq : Math.max(since, this.currentCursor())

    return { items, cursor, hasMore }
  }
}

/**
 * Per-user SQLite Durable Object with WebSocket Hibernation.
 * One isolated instance per Better Auth userId.
 */
export class UserSyncDO {
  private core: SyncVaultCore

  constructor(private ctx: DurableObjectState) {
    this.core = new SyncVaultCore(ctx.storage.sql)
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === '/ws') {
      const upgrade = request.headers.get('Upgrade')
      if (upgrade?.toLowerCase() !== 'websocket') {
        return new Response('Expected WebSocket upgrade', { status: 426 })
      }
      const deviceId = url.searchParams.get('deviceId') || 'unknown'
      const pair = new WebSocketPair()
      const [client, server] = Object.values(pair)
      this.ctx.acceptWebSocket(server, [deviceId])
      return new Response(null, { status: 101, webSocket: client })
    }

    if (url.pathname === '/vault' && request.method === 'GET') {
      const envelope = this.core.getVault()
      if (!envelope) return Response.json({ envelope: null }, { status: 404 })
      return Response.json({ envelope, cursor: this.core.currentCursor() })
    }

    if (url.pathname === '/vault' && request.method === 'PUT') {
      const body = (await request.json()) as {
        envelope?: VaultEnvelope
        reset?: boolean
        deviceId?: string
      }
      if (!body.envelope || body.envelope.version !== 1 || !body.envelope.wrappedKey) {
        return Response.json({ error: 'Invalid vault envelope' }, { status: 400 })
      }
      const result = this.core.putVault(body.envelope, Boolean(body.reset))
      if (!result.created) {
        return Response.json({ error: 'Vault already exists' }, { status: 409 })
      }
      if (body.reset) {
        this.broadcast(
          { type: 'vault-reset', seq: result.cursor, fromDeviceId: body.deviceId || 'unknown' },
          body.deviceId
        )
      }
      return Response.json({ ok: true, cursor: result.cursor })
    }

    if (url.pathname === '/push' && request.method === 'POST') {
      const body = (await request.json()) as { deviceId?: string; items?: SyncPushItem[] }
      if (!body.deviceId || !Array.isArray(body.items)) {
        return Response.json({ error: 'Invalid push payload' }, { status: 400 })
      }
      const result = this.core.push(body.deviceId, body.items)
      if (result.accepted > 0) {
        this.broadcast(
          { type: 'delta', seq: result.cursor, fromDeviceId: body.deviceId },
          body.deviceId
        )
      }
      return Response.json(result)
    }

    if (url.pathname === '/pull' && request.method === 'GET') {
      const since = Number(url.searchParams.get('since') ?? '0')
      const limit = Number(url.searchParams.get('limit') ?? '500')
      const result = this.core.pull(Number.isFinite(since) ? since : 0, Number.isFinite(limit) ? limit : 500)
      return Response.json(result)
    }

    return new Response('Not found', { status: 404 })
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): void {
    if (typeof message !== 'string') return
    try {
      const parsed = JSON.parse(message) as { type?: string }
      if (parsed.type === 'ping') {
        const pong: SyncWsServerMessage = { type: 'pong', ts: Date.now() }
        ws.send(JSON.stringify(pong))
      }
    } catch {
      // Ignore malformed client frames.
    }
  }

  webSocketClose(ws: WebSocket, code: number, reason: string): void {
    try {
      ws.close(code, reason)
    } catch {
      // Already closed.
    }
  }

  private broadcast(msg: SyncWsServerMessage, excludeDeviceId?: string): void {
    const payload = JSON.stringify(msg)
    for (const ws of this.ctx.getWebSockets()) {
      const tags = this.ctx.getTags(ws)
      if (excludeDeviceId && tags.includes(excludeDeviceId)) continue
      try {
        ws.send(payload)
      } catch {
        // Closed socket; hibernated runtime cleans it up.
      }
    }
  }
}
