import { chmodSync, existsSync, renameSync, rmSync } from 'node:fs'
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import type { CheckpointSummary, DownloadInfo, Folder, ImportedHistoryItem, Pin, Section, Space, Path, PathNode } from '../shared/types'
import { normalizeSettings, type Settings } from '../shared/settings'
import { parseStoredUnpackedPaths } from './extensions-unpacked'
import type { Changes, EngineData } from './paths'
import { sanitizeUiImageUrl } from './url-policy'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS workspace_checkpoints (
  id TEXT PRIMARY KEY, profile TEXT NOT NULL, created_at INTEGER NOT NULL, tabs INTEGER NOT NULL, payload TEXT NOT NULL
);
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
CREATE TABLE IF NOT EXISTS paths (
  id TEXT PRIMARY KEY, space_id TEXT NOT NULL, title TEXT NOT NULL,
  custom_title INTEGER NOT NULL, collapsed INTEGER NOT NULL, current_node_id TEXT,
  created_at INTEGER NOT NULL, last_used_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS nodes (
  id TEXT PRIMARY KEY, path_id TEXT NOT NULL, parent_id TEXT,
  url TEXT NOT NULL, title TEXT NOT NULL, favicon TEXT,
  created_at INTEGER NOT NULL, last_visited_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS nodes_path ON nodes(path_id);
CREATE TABLE IF NOT EXISTS reading_progress (
  space TEXT NOT NULL, article TEXT NOT NULL, progress REAL NOT NULL, PRIMARY KEY(space, article)
);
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
`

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

function restrictDbFiles(dbPath: string): void {
  if (process.platform === 'win32' || dbPath === ':memory:') return
  for (const suffix of ['', '-wal', '-shm', '.pre-migration']) {
    const target = dbPath + suffix
    if (!existsSync(target)) continue
    try {
      chmodSync(target, 0o600)
    } catch {
      /* ignore filesystem permission errors */
    }
  }
}

/** Local SQLite persistence. Stable ids + timestamps keep it sync-ready. */
export class Store {
  private db: DatabaseSync
  private readonly dbPath: string
  private lastCurrentPathId: string | null | undefined = undefined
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
    upPath: StatementSync
    upNode: StatementSync
    delPath: StatementSync
    delNode: StatementSync
    setMeta: StatementSync
    upDownload: StatementSync
    delDownload: StatementSync
    upPassword: StatementSync
    delPassword: StatementSync
    upImportedHistory: StatementSync
    delImportedHistoryBatch: StatementSync
    hasImportedHistory: StatementSync
  }

  constructor(path: string) {
    this.dbPath = path
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA secure_delete = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;')
    restrictDbFiles(path)
    // Bump for each new migration. VACUUM INTO includes committed WAL pages.
    const schemaVersion = 1
    const version = Number(this.db.prepare('PRAGMA user_version').get()?.user_version)
    if (version < schemaVersion && path !== ':memory:' && this.db.prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' LIMIT 1"
    ).get()) {
      const backup = path + '.pre-migration'
      const temp = backup + '.tmp'
      try {
        if (existsSync(temp)) rmSync(temp)
        this.db.prepare('VACUUM INTO ?').run(temp)
        renameSync(temp, backup)
        restrictDbFiles(path)
      } catch (error) {
        this.db.close()
        throw error
      }
    }
    this.migratePaths()
    this.db.exec(SCHEMA)
    this.migrate()
    if (version < schemaVersion) this.db.exec(`PRAGMA user_version = ${schemaVersion}`)
    // Older builds must keep columns added by newer builds when editing a row.
    const upsert = (table: string, names: string) => {
      const columns = names.split(', ')
      const assignments = columns.slice(1).map(name => `${name}=excluded.${name}`)
      return this.db.prepare(
        `INSERT INTO ${table} (${names}) VALUES (${columns.map(() => '?').join(', ')})
         ON CONFLICT(id) DO UPDATE SET ${assignments.join(', ')}`
      )
    }
    this.stmts = {
      upSpace: upsert('spaces', 'id, name, icon, hue, vivid, isolated, ord, current_path_id, created_at'),
      delSpace: this.db.prepare('DELETE FROM spaces WHERE id = ?'),
      upPin: upsert('pins', 'id, space_id, pinned_url, url, title, custom_title, favicon, ord, created_at'),
      delPin: this.db.prepare('DELETE FROM pins WHERE id = ?'),
      upSection: upsert('sections', 'id, space_id, name, icon, collapsed, sort_order, created_at'),
      delSection: this.db.prepare('DELETE FROM sections WHERE id = ?'),
      upFolder: upsert('folders', 'id, space_id, section_id, name, icon, collapsed, sort_order, created_at, domains'),
      delFolder: this.db.prepare('DELETE FROM folders WHERE id = ?'),
      upPath: upsert('paths', 'id, space_id, section_id, folder_id, title, custom_title, collapsed, current_node_id, created_at, last_used_at, sort_order, manual_placement'),
      upNode: upsert('nodes', 'id, path_id, parent_id, url, title, favicon, scroll_y, created_at, last_visited_at, keep_loaded'),
      delPath: this.db.prepare('DELETE FROM paths WHERE id = ?'),
      delNode: this.db.prepare('DELETE FROM nodes WHERE id = ?'),
      setMeta: this.db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)'),
      upDownload: upsert('downloads', 'id, filename, url, state, received, total, save_path, started_at'),
      delDownload: this.db.prepare('DELETE FROM downloads WHERE id = ?'),
      upPassword: upsert('passwords', 'id, origin, host, username, password_enc, notes, created_at, updated_at, last_used_at'),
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
      hasImportedHistory: this.db.prepare('SELECT 1 FROM imported_history WHERE url = ?')
    }
  }

  // Run before SCHEMA creates the paths table and the index on nodes.path_id.
  private migratePaths(): void {
    // An older binary can recreate an empty legacy table before failing on its index.
    // The node column identifies which schema actually owns the browsing data.
    if (!this.db.prepare("SELECT 1 FROM pragma_table_info('nodes') WHERE name='trail_id'").get()) return
    const hasTable = (name: string) =>
      Boolean(this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name))
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const hasTrails = hasTable('trails')
      const hasPaths = hasTable('paths')
      if (hasTrails && hasPaths) {
        const pathsCols = (this.db.prepare('PRAGMA table_info(paths)').all() as Row[]).map((r) => r.name as string)
        const trailsColSet = new Set(
          (this.db.prepare('PRAGMA table_info(trails)').all() as Row[]).map((r) => r.name as string)
        )
        const shared = pathsCols.filter((c) => trailsColSet.has(c))
        if (shared.length > 0) {
          const cols = shared.join(', ')
          this.db.exec(`INSERT OR IGNORE INTO trails (${cols}) SELECT ${cols} FROM paths`)
        }
        this.db.exec('DROP TABLE paths')
        this.db.exec('ALTER TABLE trails RENAME TO paths')
      } else if (hasTrails) {
        this.db.exec('ALTER TABLE trails RENAME TO paths')
      }

      this.db.exec(`
        ALTER TABLE nodes RENAME COLUMN trail_id TO path_id;
        DROP INDEX IF EXISTS nodes_trail;
        CREATE INDEX IF NOT EXISTS nodes_path ON nodes(path_id);
        INSERT OR IGNORE INTO meta (key, value) SELECT 'currentPathId', value FROM meta WHERE key = 'currentTrailId';
        DELETE FROM meta WHERE key = 'currentTrailId';
      `)
      const spaceCols = new Set(
        (this.db.prepare('PRAGMA table_info(spaces)').all() as Row[]).map((r) => r.name as string)
      )
      if (spaceCols.has('current_trail_id')) {
        if (!spaceCols.has('current_path_id')) {
          this.db.exec('ALTER TABLE spaces RENAME COLUMN current_trail_id TO current_path_id')
        } else {
          this.db.exec('UPDATE spaces SET current_path_id = COALESCE(current_path_id, current_trail_id)')
        }
      }
      const raw = this.getMeta('settings')
      if (raw) {
        const updated = migratePathSettings(raw)
        if (updated !== raw) this.db.prepare("UPDATE meta SET value=? WHERE key='settings'").run(updated)
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  /** Adds columns introduced after the first release of the schema. */
  private migrate(): void {
    const cols = new Set((this.db.prepare('PRAGMA table_info(spaces)').all() as Row[]).map((r) => r.name as string))
    if (!cols.has('icon')) this.db.exec("ALTER TABLE spaces ADD COLUMN icon TEXT NOT NULL DEFAULT ''")
    if (!cols.has('hue')) this.db.exec('ALTER TABLE spaces ADD COLUMN hue REAL NOT NULL DEFAULT 110')
    if (!cols.has('vivid')) this.db.exec('ALTER TABLE spaces ADD COLUMN vivid REAL NOT NULL DEFAULT 1')
    if (!cols.has('current_path_id')) this.db.exec('ALTER TABLE spaces ADD COLUMN current_path_id TEXT')
    const nodeCols = new Set((this.db.prepare('PRAGMA table_info(nodes)').all() as Row[]).map((r) => r.name as string))
    const pathCols = new Set((this.db.prepare('PRAGMA table_info(paths)').all() as Row[]).map((r) => r.name as string))
    const folderCols = new Set((this.db.prepare('PRAGMA table_info(folders)').all() as Row[]).map((r) => r.name as string))
    // Paths are ordered by hand; existing ones start newest first.
    if (!pathCols.has('sort_order')) {
      this.db.exec('ALTER TABLE paths ADD COLUMN sort_order REAL NOT NULL DEFAULT 0')
      this.db.exec('UPDATE paths SET sort_order = -created_at')
    }
    if (!pathCols.has('folder_id')) this.db.exec('ALTER TABLE paths ADD COLUMN folder_id TEXT')
    if (!pathCols.has('section_id')) this.db.exec('ALTER TABLE paths ADD COLUMN section_id TEXT')
    if (!folderCols.has('section_id')) this.db.exec('ALTER TABLE folders ADD COLUMN section_id TEXT')
    if (!folderCols.has('domains')) this.db.exec("ALTER TABLE folders ADD COLUMN domains TEXT NOT NULL DEFAULT '[]'")
    if (!pathCols.has('manual_placement')) this.db.exec('ALTER TABLE paths ADD COLUMN manual_placement INTEGER NOT NULL DEFAULT 0')
    if (!folderCols.has('icon')) this.db.exec("ALTER TABLE folders ADD COLUMN icon TEXT NOT NULL DEFAULT ''")
    if (!nodeCols.has('keep_loaded')) this.db.exec('ALTER TABLE nodes ADD COLUMN keep_loaded INTEGER NOT NULL DEFAULT 0')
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

  checkpointPasswords(): void {
    // Truncate old WAL pages after migrating plaintext metadata.
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  }

  deletePassword(id: string): void {
    this.stmts.delPassword.run(id)
  }

  /** False on a fresh install, before settings were ever saved. */
  hasSettings(): boolean {
    return !!this.db.prepare("SELECT 1 FROM meta WHERE key = 'settings'").get()
  }

  saveSettings(s: Settings): void {
    let previous: unknown
    try {
      previous = JSON.parse(this.getMeta('settings') ?? '{}')
    } catch {
      previous = {}
    }
    const extra = previous && typeof previous === 'object' ? previous : {}
    this.setMeta('settings', JSON.stringify({ ...extra, ...s }))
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

  saveCheckpoint(profile: string, summary: CheckpointSummary, payload: string) {
    this.db.prepare('INSERT INTO workspace_checkpoints (id, profile, created_at, tabs, payload) VALUES (?, ?, ?, ?, ?)')
      .run(summary.id, profile, summary.createdAt, summary.tabs, payload)
  }

  /** Drops the oldest checkpoints agents made. Ones the user saved and archived Spaces always stay. */
  trimAgentCheckpoints(profile: string, keep: number) {
    const byAgent = `profile = ? AND (json_extract(payload, '$.auto') = 1 OR json_type(payload, '$.afterRevision') IS NOT NULL)`
    this.db.prepare(`DELETE FROM workspace_checkpoints WHERE ${byAgent} AND id NOT IN
      (SELECT id FROM workspace_checkpoints WHERE ${byAgent} ORDER BY created_at DESC, rowid DESC LIMIT ?)`)
      .run(profile, profile, keep)
  }

  consumeCheckpointUndo(profile: string, id: string) {
    this.db.prepare("UPDATE workspace_checkpoints SET payload = json_remove(payload, '$.undo', '$.archiveIds') WHERE profile = ? AND id = ?")
      .run(profile, id)
  }

  checkpoints(profile?: string): CheckpointSummary[] {
    return this.db.prepare(`SELECT id, created_at, tabs, json_extract(payload, '$.archiveName') AS archive,
      json_type(payload, '$.undo') IS NOT NULL AS undoable FROM workspace_checkpoints
      WHERE (? IS NULL OR profile = ?) ORDER BY created_at DESC, rowid DESC`)
      .all(profile ?? null, profile ?? null).map(row => ({ id: String(row.id), createdAt: Number(row.created_at), tabs: Number(row.tabs),
        ...(row.archive ? { archiveName: String(row.archive) } : {}),
        ...(row.undoable ? { undoable: true } : {}) }))
  }

  readCheckpoint(profile: string, id: string): string {
    const row = this.db.prepare('SELECT payload FROM workspace_checkpoints WHERE profile = ? AND id = ?').get(profile, id)
    if (!row) throw new Error('Checkpoint unavailable')
    return String(row.payload)
  }

  clearCheckpoints(profile?: string, id?: string) {
    this.db.prepare('DELETE FROM workspace_checkpoints WHERE (? IS NULL OR profile = ?) AND (? IS NULL OR id = ?)')
      .run(profile ?? null, profile ?? null, id ?? null, id ?? null)
  }

  readingProgress(space: string, article: string): number {
    const row = this.db.prepare('SELECT progress FROM reading_progress WHERE space = ? AND article = ?').get(space, article)
    return Number(row?.progress ?? 0)
  }

  saveReadingProgress(space: string, article: string, progress: number): void {
    this.db.prepare('INSERT OR REPLACE INTO reading_progress VALUES (?, ?, ?)').run(space, article, progress)
  }

  hasReadingProgress(space?: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM reading_progress WHERE ? IS NULL OR space = ? LIMIT 1').get(space ?? null, space ?? null)
  }

  clearReadingProgress(space?: string): void {
    this.db.prepare('DELETE FROM reading_progress WHERE ? IS NULL OR space = ?').run(space ?? null, space ?? null)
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
        currentPathId: (r.current_path_id as string) ?? null,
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
        favicon: sanitizeUiImageUrl(r.favicon),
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
        domains: JSON.parse(r.domains as string),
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
    const paths = (this.db.prepare('SELECT * FROM paths').all() as Row[]).map(
      (r): Path => ({
        manualPlacement: !!r.manual_placement,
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
      (r): PathNode => ({
        id: r.id as string,
        pathId: r.path_id as string,
        parentId: (r.parent_id as string) ?? null,
        url: r.url as string,
        title: r.title as string,
        favicon: sanitizeUiImageUrl(r.favicon),
        ...(r.keep_loaded ? { keepLoaded: true } : {}),
        scrollY: (r.scroll_y as number) ?? 0,
        createdAt: r.created_at as number,
        lastVisitedAt: r.last_visited_at as number
      })
    )
    const meta = (key: string) =>
      ((this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as Row | undefined)?.value as string) ?? null
    const currentPathId = meta('currentPathId')
    const activeSpaceId = meta('activeSpaceId')
    this.lastCurrentPathId = currentPathId
    this.lastActiveSpaceId = activeSpaceId
    return { spaces, pins, sections, folders, paths, nodes, currentPathId, activeSpaceId }
  }

  save(c: Changes, currentPathId: string | null, activeSpaceId: string | null, saveHistory?: () => void): void {
    const hasEntityChanges =
      c.spaces.length > 0 ||
      c.deletedSpaceIds.length > 0 ||
      c.pins.length > 0 ||
      c.deletedPinIds.length > 0 ||
      c.sections.length > 0 ||
      c.deletedSectionIds.length > 0 ||
      c.folders.length > 0 ||
      c.deletedFolderIds.length > 0 ||
      c.paths.length > 0 ||
      c.deletedPathIds.length > 0 ||
      c.nodes.length > 0 ||
      c.deletedNodeIds.length > 0
    const pathMetaChanged = currentPathId !== this.lastCurrentPathId
    const spaceMetaChanged = activeSpaceId !== this.lastActiveSpaceId
    if (!saveHistory && !hasEntityChanges && !pathMetaChanged && !spaceMetaChanged) return

    const { upSpace, delSpace, upPin, delPin, upSection, delSection, upFolder, delFolder, upPath, upNode, delPath, delNode, setMeta } =
      this.stmts

    this.db.exec('BEGIN')
    try {
      saveHistory?.()
      for (const s of c.spaces)
        upSpace.run(s.id, s.name, s.icon, s.hue, s.vivid, +s.isolated, s.order, s.currentPathId, s.createdAt)
      for (const id of c.deletedSpaceIds) {
        this.clearCheckpoints(id)
        delSpace.run(id)
      }
      for (const p of c.pins)
        upPin.run(p.id, p.spaceId, p.pinnedUrl, p.url, p.title, +p.customTitle, p.favicon, p.order, p.createdAt)
      for (const id of c.deletedPinIds) delPin.run(id)
      for (const sec of c.sections) upSection.run(sec.id, sec.spaceId, sec.name, sec.icon, +sec.collapsed, sec.order, sec.createdAt)
      for (const id of c.deletedSectionIds) delSection.run(id)
      for (const f of c.folders) upFolder.run(f.id, f.spaceId, f.sectionId, f.name, f.icon, +f.collapsed, f.order, f.createdAt, JSON.stringify(f.domains ?? []))
      for (const id of c.deletedFolderIds) delFolder.run(id)
      for (const t of c.paths)
        upPath.run(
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
          t.order,
          t.manualPlacement ? 1 : 0
        )
      for (const n of c.nodes)
        upNode.run(n.id, n.pathId, n.parentId, n.url, n.title, n.favicon, n.scrollY, n.createdAt, n.lastVisitedAt, n.keepLoaded ? 1 : 0)
      for (const id of c.deletedPathIds) delPath.run(id)
      for (const id of c.deletedNodeIds) delNode.run(id)
      if (pathMetaChanged) setMeta.run('currentPathId', currentPathId)
      if (spaceMetaChanged) setMeta.run('activeSpaceId', activeSpaceId)
      this.db.exec('COMMIT')
      this.lastCurrentPathId = currentPathId
      this.lastActiveSpaceId = activeSpaceId
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  close(): void {
    this.db.close()
    restrictDbFiles(this.dbPath)
  }
}

// Only translate known preference keys. URLs, search shortcuts and other user text are opaque.
function migratePathSettings(raw: string): string {
  let settings: Record<string, unknown>
  try {
    settings = JSON.parse(raw)
  } catch {
    return raw
  }
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return raw
  const rename = (obj: Record<string, unknown>, from: string, to: string) => {
    if (!Object.hasOwn(obj, from)) return
    if (!Object.hasOwn(obj, to)) obj[to] = obj[from]
    delete obj[from]
  }
  rename(settings, 'reuseExistingTrail', 'reuseExistingPath')
  rename(settings, 'roomierTrails', 'roomierPaths')
  rename(settings, 'trailIcons', 'pathIcons')
  rename(settings, 'newTrailPosition', 'newPathPosition')
  rename(settings, 'newTrailInActiveFolder', 'newPathInActiveFolder')
  rename(settings, 'newTrailInActiveSpace', 'newPathInActiveSpace')
  rename(settings, 'autoFoldTrails', 'autoFoldPaths')
  for (const key of ['startupMode', 'cmdClickLink']) {
    if (settings[key] === 'new-trail') settings[key] = 'new-path'
  }
  const shortcuts = settings.shortcuts as Record<string, unknown>
  if (shortcuts && typeof shortcuts === 'object') {
    rename(shortcuts, 'newTrail', 'newPath')
    rename(shortcuts, 'searchTrails', 'searchPaths')
  }
  return JSON.stringify(settings)
}
