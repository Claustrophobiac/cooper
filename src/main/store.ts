import { DatabaseSync, type StatementSync } from 'node:sqlite'
import type { DownloadInfo, Folder, ImportedHistoryItem, Pin, Section, Space, Trail, TrailNode } from '../shared/types'
import { normalizeSettings, type Settings } from '../shared/settings'
import type { SyncEntityType } from '../shared/sync'
import { parseStoredUnpackedPaths } from './extensions-unpacked'
import type { Changes, EngineData } from './trails'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS spaces (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, isolated INTEGER NOT NULL,
  ord INTEGER NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pins (
  id TEXT PRIMARY KEY, space_id TEXT NOT NULL, pinned_url TEXT NOT NULL, url TEXT NOT NULL,
  title TEXT NOT NULL, custom_title INTEGER NOT NULL, favicon TEXT, ord INTEGER NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sections (
  id TEXT PRIMARY KEY, space_id TEXT NOT NULL, name TEXT NOT NULL,
  icon TEXT NOT NULL, collapsed INTEGER NOT NULL, sort_order REAL NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY, space_id TEXT NOT NULL, name TEXT NOT NULL,
  collapsed INTEGER NOT NULL, sort_order REAL NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS trails (
  id TEXT PRIMARY KEY, space_id TEXT NOT NULL, title TEXT NOT NULL,
  custom_title INTEGER NOT NULL, collapsed INTEGER NOT NULL, current_node_id TEXT,
  created_at INTEGER NOT NULL, last_used_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS nodes (
  id TEXT PRIMARY KEY, trail_id TEXT NOT NULL, parent_id TEXT,
  url TEXT NOT NULL, title TEXT NOT NULL, favicon TEXT,
  created_at INTEGER NOT NULL, last_visited_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS nodes_trail ON nodes(trail_id);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS downloads (
  id TEXT PRIMARY KEY, filename TEXT NOT NULL, url TEXT NOT NULL, state TEXT NOT NULL,
  received REAL NOT NULL, total REAL NOT NULL, save_path TEXT NOT NULL, started_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS passwords (
  id TEXT PRIMARY KEY, origin TEXT NOT NULL, host TEXT NOT NULL, username TEXT NOT NULL,
  password_enc BLOB NOT NULL, notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, last_used_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS passwords_host ON passwords(host);
CREATE TABLE IF NOT EXISTS imported_history (
  url TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  visit_count INTEGER NOT NULL DEFAULT 1,
  last_visited_at INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  batch_id TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS imported_history_visited ON imported_history(last_visited_at DESC);
CREATE TABLE IF NOT EXISTS sync_outbox (
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (entity_type, entity_id)
);
CREATE TABLE IF NOT EXISTS sync_timestamps (
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (entity_type, entity_id)
);
`

export interface SyncOutboxRow {
  entityType: SyncEntityType
  entityId: string
  deleted: boolean
  updatedAt: number
}

export interface StoredPasswordRow {
  id: string
  origin: string
  host: string
  username: string
  passwordEnc: Uint8Array
  notes: string
  createdAt: number
  updatedAt: number
  lastUsedAt: number
}

type Row = Record<string, unknown>

/** Local SQLite persistence. Stable ids + timestamps keep it sync-ready. */
export class Store {
  private db: DatabaseSync
  private lastCurrentTrailId: string | null | undefined = undefined
  private lastActiveSpaceId: string | null | undefined = undefined
  private stmts: {
    upSpace: StatementSync
    delSpace: StatementSync
    upPin: StatementSync
    delPin: StatementSync
    upSection: StatementSync
    delSection: StatementSync
    upFolder: StatementSync
    delFolder: StatementSync
    upTrail: StatementSync
    upNode: StatementSync
    delTrail: StatementSync
    delNode: StatementSync
    setMeta: StatementSync
    upDownload: StatementSync
    delDownload: StatementSync
    upPassword: StatementSync
    delPassword: StatementSync
    upImportedHistory: StatementSync
    delImportedHistoryBatch: StatementSync
    hasImportedHistory: StatementSync
    delMeta: StatementSync
    upOutbox: StatementSync
    delOutbox: StatementSync
    upSyncTs: StatementSync
    getSyncTs: StatementSync
  }

  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;')
    this.db.exec(SCHEMA)
    this.migrate()
    this.stmts = {
      upSpace: this.db.prepare(
        `INSERT OR REPLACE INTO spaces (id, name, icon, hue, vivid, isolated, ord, current_trail_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ),
      delSpace: this.db.prepare('DELETE FROM spaces WHERE id = ?'),
      upPin: this.db.prepare(
        `INSERT OR REPLACE INTO pins (id, space_id, pinned_url, url, title, custom_title, favicon, ord, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ),
      delPin: this.db.prepare('DELETE FROM pins WHERE id = ?'),
      upSection: this.db.prepare(
        `INSERT OR REPLACE INTO sections (id, space_id, name, icon, collapsed, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ),
      delSection: this.db.prepare('DELETE FROM sections WHERE id = ?'),
      upFolder: this.db.prepare(
        `INSERT OR REPLACE INTO folders (id, space_id, section_id, name, icon, collapsed, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ),
      delFolder: this.db.prepare('DELETE FROM folders WHERE id = ?'),
      upTrail: this.db.prepare(
        `INSERT OR REPLACE INTO trails (id, space_id, section_id, folder_id, title, custom_title, collapsed, current_node_id, created_at, last_used_at, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ),
      upNode: this.db.prepare(
        `INSERT OR REPLACE INTO nodes (id, trail_id, parent_id, url, title, favicon, scroll_y, created_at, last_visited_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ),
      delTrail: this.db.prepare('DELETE FROM trails WHERE id = ?'),
      delNode: this.db.prepare('DELETE FROM nodes WHERE id = ?'),
      setMeta: this.db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)'),
      upDownload: this.db.prepare(
        'INSERT OR REPLACE INTO downloads (id, filename, url, state, received, total, save_path, started_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      ),
      delDownload: this.db.prepare('DELETE FROM downloads WHERE id = ?'),
      upPassword: this.db.prepare(
        `INSERT OR REPLACE INTO passwords
         (id, origin, host, username, password_enc, notes, created_at, updated_at, last_used_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ),
      delPassword: this.db.prepare('DELETE FROM passwords WHERE id = ?'),
      upImportedHistory: this.db.prepare(
        `INSERT INTO imported_history (url, title, visit_count, last_visited_at, source, batch_id)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(url) DO UPDATE SET
           title = CASE WHEN length(excluded.title) > 0 THEN excluded.title ELSE imported_history.title END,
           visit_count = MAX(imported_history.visit_count, excluded.visit_count),
           last_visited_at = MAX(imported_history.last_visited_at, excluded.last_visited_at),
           source = CASE WHEN length(excluded.source) > 0 THEN excluded.source ELSE imported_history.source END`
      ),
      delImportedHistoryBatch: this.db.prepare('DELETE FROM imported_history WHERE batch_id = ?'),
      hasImportedHistory: this.db.prepare('SELECT 1 FROM imported_history WHERE url = ?'),
      delMeta: this.db.prepare('DELETE FROM meta WHERE key = ?'),
      upOutbox: this.db.prepare(
        `INSERT INTO sync_outbox (entity_type, entity_id, deleted, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(entity_type, entity_id) DO UPDATE SET
           deleted = excluded.deleted,
           updated_at = MAX(sync_outbox.updated_at, excluded.updated_at)`
      ),
      delOutbox: this.db.prepare('DELETE FROM sync_outbox WHERE entity_type = ? AND entity_id = ? AND updated_at <= ?'),
      upSyncTs: this.db.prepare(
        `INSERT INTO sync_timestamps (entity_type, entity_id, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(entity_type, entity_id) DO UPDATE SET
           updated_at = MAX(sync_timestamps.updated_at, excluded.updated_at)`
      ),
      getSyncTs: this.db.prepare('SELECT updated_at FROM sync_timestamps WHERE entity_type = ? AND entity_id = ?')
    }
  }

  /** Adds columns introduced after the first release of the schema. */
  private migrate(): void {
    const cols = new Set((this.db.prepare('PRAGMA table_info(spaces)').all() as Row[]).map((r) => r.name as string))
    if (!cols.has('icon')) this.db.exec("ALTER TABLE spaces ADD COLUMN icon TEXT NOT NULL DEFAULT ''")
    if (!cols.has('hue')) this.db.exec('ALTER TABLE spaces ADD COLUMN hue REAL NOT NULL DEFAULT 110')
    if (!cols.has('vivid')) this.db.exec('ALTER TABLE spaces ADD COLUMN vivid REAL NOT NULL DEFAULT 1')
    if (!cols.has('current_trail_id')) this.db.exec('ALTER TABLE spaces ADD COLUMN current_trail_id TEXT')
    const nodeCols = new Set((this.db.prepare('PRAGMA table_info(nodes)').all() as Row[]).map((r) => r.name as string))
    const trailCols = new Set((this.db.prepare('PRAGMA table_info(trails)').all() as Row[]).map((r) => r.name as string))
    const folderCols = new Set((this.db.prepare('PRAGMA table_info(folders)').all() as Row[]).map((r) => r.name as string))
    // Trails are ordered by hand; existing ones start newest first.
    if (!trailCols.has('sort_order')) {
      this.db.exec('ALTER TABLE trails ADD COLUMN sort_order REAL NOT NULL DEFAULT 0')
      this.db.exec('UPDATE trails SET sort_order = -created_at')
    }
    if (!trailCols.has('folder_id')) this.db.exec('ALTER TABLE trails ADD COLUMN folder_id TEXT')
    if (!trailCols.has('section_id')) this.db.exec('ALTER TABLE trails ADD COLUMN section_id TEXT')
    if (!folderCols.has('section_id')) this.db.exec('ALTER TABLE folders ADD COLUMN section_id TEXT')
    if (!folderCols.has('icon')) this.db.exec("ALTER TABLE folders ADD COLUMN icon TEXT NOT NULL DEFAULT ''")
    if (!nodeCols.has('scroll_y')) this.db.exec('ALTER TABLE nodes ADD COLUMN scroll_y REAL NOT NULL DEFAULT 0')
  }

  loadSettings(): Settings {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = 'settings'").get() as Row | undefined
    try {
      return normalizeSettings(row?.value ? JSON.parse(row.value as string) : {})
    } catch {
      return normalizeSettings({})
    }
  }

  /** Past downloads, newest first. */
  loadDownloads(limit: number): DownloadInfo[] {
    return (this.db.prepare('SELECT * FROM downloads ORDER BY started_at DESC LIMIT ?').all(limit) as Row[]).map((r) => ({
      id: r.id as string,
      filename: r.filename as string,
      url: r.url as string,
      state: r.state as DownloadInfo['state'],
      received: r.received as number,
      total: r.total as number,
      savePath: r.save_path as string,
      startedAt: r.started_at as number
    }))
  }

  saveDownload(d: DownloadInfo): void {
    this.stmts.upDownload.run(d.id, d.filename, d.url, d.state, d.received, d.total, d.savePath, d.startedAt)
  }

  deleteDownloads(ids: string[] | 'all'): void {
    if (ids === 'all') {
      this.db.exec('DELETE FROM downloads')
      return
    }
    if (ids.length === 0) return
    if (ids.length === 1) {
      this.stmts.delDownload.run(ids[0])
      return
    }
    this.db.exec('BEGIN')
    try {
      for (const id of ids) this.stmts.delDownload.run(id)
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  loadPasswords(): StoredPasswordRow[] {
    return (this.db.prepare('SELECT * FROM passwords ORDER BY host ASC, username ASC').all() as Row[]).map((r) => ({
      id: r.id as string,
      origin: r.origin as string,
      host: r.host as string,
      username: r.username as string,
      passwordEnc: r.password_enc instanceof Uint8Array ? r.password_enc : new Uint8Array(r.password_enc as ArrayBuffer),
      notes: (r.notes as string) ?? '',
      createdAt: r.created_at as number,
      updatedAt: r.updated_at as number,
      lastUsedAt: r.last_used_at as number
    }))
  }

  savePassword(p: StoredPasswordRow): void {
    this.stmts.upPassword.run(p.id, p.origin, p.host, p.username, p.passwordEnc, p.notes, p.createdAt, p.updatedAt, p.lastUsedAt)
  }

  savePasswords(rows: StoredPasswordRow[]): void {
    if (rows.length === 0) return
    this.db.exec('BEGIN')
    try {
      for (const p of rows) {
        this.stmts.upPassword.run(p.id, p.origin, p.host, p.username, p.passwordEnc, p.notes, p.createdAt, p.updatedAt, p.lastUsedAt)
      }
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  deletePassword(id: string): void {
    this.stmts.delPassword.run(id)
  }

  saveSettings(s: Settings): void {
    this.db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('settings', ?)").run(JSON.stringify(s))
  }

  loadUnpackedExtensions(): string[] {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = 'unpackedExtensions'").get() as Row | undefined
    return parseStoredUnpackedPaths(row?.value as string | undefined)
  }

  saveUnpackedExtensions(paths: string[]): void {
    this.db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('unpackedExtensions', ?)").run(JSON.stringify(paths))
  }

  getMeta(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as Row | undefined
    return (row?.value as string) ?? null
  }

  setMeta(key: string, value: string): void {
    this.stmts.setMeta.run(key, value)
  }

  deleteMeta(key: string): void {
    this.stmts.delMeta.run(key)
  }

  queueSyncOutbox(entries: readonly SyncOutboxRow[]): void {
    if (entries.length === 0) return
    this.db.exec('BEGIN')
    try {
      for (const e of entries) {
        this.stmts.upOutbox.run(e.entityType, e.entityId, e.deleted ? 1 : 0, e.updatedAt)
        this.stmts.upSyncTs.run(e.entityType, e.entityId, e.updatedAt)
      }
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  loadSyncOutbox(limit = 500): SyncOutboxRow[] {
    return (
      this.db
        .prepare('SELECT entity_type, entity_id, deleted, updated_at FROM sync_outbox ORDER BY updated_at ASC LIMIT ?')
        .all(limit) as Row[]
    ).map((r) => ({
      entityType: r.entity_type as SyncEntityType,
      entityId: r.entity_id as string,
      deleted: Boolean(r.deleted),
      updatedAt: r.updated_at as number
    }))
  }

  countSyncOutbox(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM sync_outbox').get() as Row | undefined
    return Number(row?.n ?? 0)
  }

  ackSyncOutbox(entries: readonly { entityType: SyncEntityType; entityId: string; updatedAt: number }[]): void {
    if (entries.length === 0) return
    this.db.exec('BEGIN')
    try {
      for (const e of entries) {
        this.stmts.delOutbox.run(e.entityType, e.entityId, e.updatedAt)
      }
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  clearAllSyncOutbox(): void {
    this.db.exec('DELETE FROM sync_outbox')
  }

  getSyncTimestamp(entityType: SyncEntityType, entityId: string): number {
    const row = this.stmts.getSyncTs.get(entityType, entityId) as Row | undefined
    return Number(row?.updated_at ?? 0)
  }

  setSyncTimestamp(entityType: SyncEntityType, entityId: string, updatedAt: number): void {
    this.stmts.upSyncTs.run(entityType, entityId, updatedAt)
  }

  loadImportedHistory(limit = 5000): ImportedHistoryItem[] {
    return (
      this.db
        .prepare('SELECT url, title, visit_count, last_visited_at, source, batch_id FROM imported_history ORDER BY last_visited_at DESC LIMIT ?')
        .all(limit) as Row[]
    ).map((r) => ({
      url: r.url as string,
      title: (r.title as string) ?? '',
      visitCount: (r.visit_count as number) ?? 1,
      lastVisitedAt: (r.last_visited_at as number) ?? 0,
      source: (r.source as string) ?? '',
      batchId: (r.batch_id as string) ?? ''
    }))
  }

  /**
   * Upserts imported history and returns how many URLs were new. A URL already
   * on file keeps its original batch, so undoing a repeat import never removes
   * history that an earlier import brought in.
   */
  saveImportedHistory(items: readonly ImportedHistoryItem[]): number {
    if (items.length === 0) return 0
    let added = 0
    this.db.exec('BEGIN')
    try {
      for (const item of items) {
        if (!this.stmts.hasImportedHistory.get(item.url)) added++
        this.stmts.upImportedHistory.run(
          item.url,
          item.title,
          item.visitCount,
          item.lastVisitedAt,
          item.source,
          item.batchId ?? ''
        )
      }
      this.db.exec('COMMIT')
      return added
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  deleteImportedHistoryByBatch(batchId: string): void {
    if (!batchId) return
    this.stmts.delImportedHistoryBatch.run(batchId)
  }

  clearImportedHistory(): void {
    this.db.exec('DELETE FROM imported_history')
  }

  load(): EngineData {
    const spaces = (this.db.prepare('SELECT * FROM spaces').all() as Row[]).map(
      (r): Space => ({
        id: r.id as string,
        name: r.name as string,
        icon: (r.icon as string) ?? '',
        hue: (r.hue as number) ?? 110,
        vivid: (r.vivid as number) ?? 1,
        isolated: !!r.isolated,
        currentTrailId: (r.current_trail_id as string) ?? null,
        order: r.ord as number,
        createdAt: r.created_at as number
      })
    )
    const pins = (this.db.prepare('SELECT * FROM pins').all() as Row[]).map(
      (r): Pin => ({
        id: r.id as string,
        spaceId: r.space_id as string,
        pinnedUrl: r.pinned_url as string,
        url: r.url as string,
        title: r.title as string,
        customTitle: !!r.custom_title,
        favicon: (r.favicon as string) ?? null,
        order: r.ord as number,
        createdAt: r.created_at as number
      })
    )
    const sections = (this.db.prepare('SELECT * FROM sections').all() as Row[]).map(
      (r): Section => ({
        id: r.id as string,
        spaceId: r.space_id as string,
        name: r.name as string,
        icon: (r.icon as string) ?? '',
        collapsed: !!r.collapsed,
        order: r.sort_order as number,
        createdAt: r.created_at as number
      })
    )
    const folders = (this.db.prepare('SELECT * FROM folders').all() as Row[]).map(
      (r): Folder => ({
        id: r.id as string,
        spaceId: r.space_id as string,
        sectionId: (r.section_id as string) ?? null,
        name: r.name as string,
        icon: (r.icon as string) ?? '',
        collapsed: !!r.collapsed,
        order: r.sort_order as number,
        createdAt: r.created_at as number
      })
    )
    const trails = (this.db.prepare('SELECT * FROM trails').all() as Row[]).map(
      (r): Trail => ({
        id: r.id as string,
        spaceId: r.space_id as string,
        sectionId: (r.section_id as string) ?? null,
        folderId: (r.folder_id as string) ?? null,
        title: r.title as string,
        customTitle: !!r.custom_title,
        collapsed: !!r.collapsed,
        currentNodeId: (r.current_node_id as string) ?? null,
        createdAt: r.created_at as number,
        lastUsedAt: r.last_used_at as number,
        order: r.sort_order as number
      })
    )
    const nodes = (this.db.prepare('SELECT * FROM nodes').all() as Row[]).map(
      (r): TrailNode => ({
        id: r.id as string,
        trailId: r.trail_id as string,
        parentId: (r.parent_id as string) ?? null,
        url: r.url as string,
        title: r.title as string,
        favicon: (r.favicon as string) ?? null,
        scrollY: (r.scroll_y as number) ?? 0,
        createdAt: r.created_at as number,
        lastVisitedAt: r.last_visited_at as number
      })
    )
    const meta = (key: string) =>
      ((this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as Row | undefined)?.value as string) ?? null
    const currentTrailId = meta('currentTrailId')
    const activeSpaceId = meta('activeSpaceId')
    this.lastCurrentTrailId = currentTrailId
    this.lastActiveSpaceId = activeSpaceId
    return { spaces, pins, sections, folders, trails, nodes, currentTrailId, activeSpaceId }
  }

  save(
    c: Changes,
    currentTrailId: string | null,
    activeSpaceId: string | null,
    opts?: { recordOutbox?: boolean; now?: number }
  ): void {
    const hasEntityChanges =
      c.spaces.length > 0 ||
      c.deletedSpaceIds.length > 0 ||
      c.pins.length > 0 ||
      c.deletedPinIds.length > 0 ||
      c.sections.length > 0 ||
      c.deletedSectionIds.length > 0 ||
      c.folders.length > 0 ||
      c.deletedFolderIds.length > 0 ||
      c.trails.length > 0 ||
      c.deletedTrailIds.length > 0 ||
      c.nodes.length > 0 ||
      c.deletedNodeIds.length > 0
    const trailMetaChanged = currentTrailId !== this.lastCurrentTrailId
    const spaceMetaChanged = activeSpaceId !== this.lastActiveSpaceId
    if (!hasEntityChanges && !trailMetaChanged && !spaceMetaChanged) return

    const {
      upSpace,
      delSpace,
      upPin,
      delPin,
      upSection,
      delSection,
      upFolder,
      delFolder,
      upTrail,
      upNode,
      delTrail,
      delNode,
      setMeta,
      upOutbox,
      upSyncTs
    } = this.stmts
    const recordOutbox = opts?.recordOutbox ?? false
    const ts = opts?.now ?? Date.now()
    const mark = (type: SyncEntityType, id: string, deleted: boolean) => {
      upSyncTs.run(type, id, ts)
      if (recordOutbox) upOutbox.run(type, id, deleted ? 1 : 0, ts)
    }

    this.db.exec('BEGIN')
    try {
      for (const s of c.spaces) {
        upSpace.run(s.id, s.name, s.icon, s.hue, s.vivid, +s.isolated, s.order, s.currentTrailId, s.createdAt)
        mark('space', s.id, false)
      }
      for (const id of c.deletedSpaceIds) {
        delSpace.run(id)
        mark('space', id, true)
      }
      for (const p of c.pins) {
        upPin.run(p.id, p.spaceId, p.pinnedUrl, p.url, p.title, +p.customTitle, p.favicon, p.order, p.createdAt)
        mark('pin', p.id, false)
      }
      for (const id of c.deletedPinIds) {
        delPin.run(id)
        mark('pin', id, true)
      }
      for (const sec of c.sections) {
        upSection.run(sec.id, sec.spaceId, sec.name, sec.icon, +sec.collapsed, sec.order, sec.createdAt)
        mark('section', sec.id, false)
      }
      for (const id of c.deletedSectionIds) {
        delSection.run(id)
        mark('section', id, true)
      }
      for (const f of c.folders) {
        upFolder.run(f.id, f.spaceId, f.sectionId, f.name, f.icon, +f.collapsed, f.order, f.createdAt)
        mark('folder', f.id, false)
      }
      for (const id of c.deletedFolderIds) {
        delFolder.run(id)
        mark('folder', id, true)
      }
      for (const t of c.trails) {
        upTrail.run(
          t.id,
          t.spaceId,
          t.sectionId,
          t.folderId,
          t.title,
          +t.customTitle,
          +t.collapsed,
          t.currentNodeId,
          t.createdAt,
          t.lastUsedAt,
          t.order
        )
        mark('trail', t.id, false)
      }
      for (const n of c.nodes) {
        upNode.run(n.id, n.trailId, n.parentId, n.url, n.title, n.favicon, n.scrollY, n.createdAt, n.lastVisitedAt)
        mark('node', n.id, false)
      }
      for (const id of c.deletedTrailIds) {
        delTrail.run(id)
        mark('trail', id, true)
      }
      for (const id of c.deletedNodeIds) {
        delNode.run(id)
        mark('node', id, true)
      }
      if (trailMetaChanged) setMeta.run('currentTrailId', currentTrailId)
      if (spaceMetaChanged) setMeta.run('activeSpaceId', activeSpaceId)
      this.db.exec('COMMIT')
      this.lastCurrentTrailId = currentTrailId
      this.lastActiveSpaceId = activeSpaceId
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  /** Persists entities received from remote sync without re-queuing them into sync_outbox. */
  saveRemote(
    c: Changes,
    timestamps: ReadonlyMap<string, number>,
    currentTrailId: string | null,
    activeSpaceId: string | null
  ): void {
    const {
      upSpace,
      delSpace,
      upPin,
      delPin,
      upSection,
      delSection,
      upFolder,
      delFolder,
      upTrail,
      upNode,
      delTrail,
      delNode,
      setMeta,
      upSyncTs
    } = this.stmts
    const recordTs = (type: SyncEntityType, id: string) => {
      const ts = timestamps.get(`${type}:${id}`)
      if (ts !== undefined) upSyncTs.run(type, id, ts)
    }

    this.db.exec('BEGIN')
    try {
      for (const s of c.spaces) {
        upSpace.run(s.id, s.name, s.icon, s.hue, s.vivid, +s.isolated, s.order, s.currentTrailId, s.createdAt)
        recordTs('space', s.id)
      }
      for (const id of c.deletedSpaceIds) {
        delSpace.run(id)
        recordTs('space', id)
      }
      for (const p of c.pins) {
        upPin.run(p.id, p.spaceId, p.pinnedUrl, p.url, p.title, +p.customTitle, p.favicon, p.order, p.createdAt)
        recordTs('pin', p.id)
      }
      for (const id of c.deletedPinIds) {
        delPin.run(id)
        recordTs('pin', id)
      }
      for (const sec of c.sections) {
        upSection.run(sec.id, sec.spaceId, sec.name, sec.icon, +sec.collapsed, sec.order, sec.createdAt)
        recordTs('section', sec.id)
      }
      for (const id of c.deletedSectionIds) {
        delSection.run(id)
        recordTs('section', id)
      }
      for (const f of c.folders) {
        upFolder.run(f.id, f.spaceId, f.sectionId, f.name, f.icon, +f.collapsed, f.order, f.createdAt)
        recordTs('folder', f.id)
      }
      for (const id of c.deletedFolderIds) {
        delFolder.run(id)
        recordTs('folder', id)
      }
      for (const t of c.trails) {
        upTrail.run(
          t.id,
          t.spaceId,
          t.sectionId,
          t.folderId,
          t.title,
          +t.customTitle,
          +t.collapsed,
          t.currentNodeId,
          t.createdAt,
          t.lastUsedAt,
          t.order
        )
        recordTs('trail', t.id)
      }
      for (const n of c.nodes) {
        upNode.run(n.id, n.trailId, n.parentId, n.url, n.title, n.favicon, n.scrollY, n.createdAt, n.lastVisitedAt)
        recordTs('node', n.id)
      }
      for (const id of c.deletedTrailIds) {
        delTrail.run(id)
        recordTs('trail', id)
      }
      for (const id of c.deletedNodeIds) {
        delNode.run(id)
        recordTs('node', id)
      }
      if (currentTrailId !== this.lastCurrentTrailId) setMeta.run('currentTrailId', currentTrailId)
      if (activeSpaceId !== this.lastActiveSpaceId) setMeta.run('activeSpaceId', activeSpaceId)
      this.db.exec('COMMIT')
      this.lastCurrentTrailId = currentTrailId
      this.lastActiveSpaceId = activeSpaceId
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  close(): void {
    this.db.close()
  }
}
