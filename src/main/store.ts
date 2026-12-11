import { DatabaseSync } from 'node:sqlite'
import type { DownloadInfo, Folder, Pin, Section, Space, Trail, TrailNode } from '../shared/types'
import { normalizeSettings, type Settings } from '../shared/settings'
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

/** Local SQLite persistence. Stable ids + timestamps keep it sync-ready. */
export class Store {
  private db: DatabaseSync

  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA journal_mode = WAL;')
    this.db.exec(SCHEMA)
    this.migrate()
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
    this.db
      .prepare('INSERT OR REPLACE INTO downloads (id, filename, url, state, received, total, save_path, started_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(d.id, d.filename, d.url, d.state, d.received, d.total, d.savePath, d.startedAt)
  }

  deleteDownloads(ids: string[] | 'all'): void {
    if (ids === 'all') this.db.exec('DELETE FROM downloads')
    else for (const id of ids) this.db.prepare('DELETE FROM downloads WHERE id = ?').run(id)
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
    this.db
      .prepare(
        `INSERT OR REPLACE INTO passwords
         (id, origin, host, username, password_enc, notes, created_at, updated_at, last_used_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(p.id, p.origin, p.host, p.username, p.passwordEnc, p.notes, p.createdAt, p.updatedAt, p.lastUsedAt)
  }

  deletePassword(id: string): void {
    this.db.prepare('DELETE FROM passwords WHERE id = ?').run(id)
  }

  saveSettings(s: Settings): void {
    this.db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('settings', ?)").run(JSON.stringify(s))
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
    return { spaces, pins, sections, folders, trails, nodes, currentTrailId: meta('currentTrailId'), activeSpaceId: meta('activeSpaceId') }
  }

  save(c: Changes, currentTrailId: string | null, activeSpaceId: string | null): void {
    const upSpace = this.db.prepare(
      `INSERT OR REPLACE INTO spaces (id, name, icon, hue, vivid, isolated, ord, current_trail_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    const delSpace = this.db.prepare('DELETE FROM spaces WHERE id = ?')
    const upPin = this.db.prepare(
      `INSERT OR REPLACE INTO pins (id, space_id, pinned_url, url, title, custom_title, favicon, ord, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    const delPin = this.db.prepare('DELETE FROM pins WHERE id = ?')
    const upSection = this.db.prepare(
      `INSERT OR REPLACE INTO sections (id, space_id, name, icon, collapsed, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    const delSection = this.db.prepare('DELETE FROM sections WHERE id = ?')
    const upFolder = this.db.prepare(
      `INSERT OR REPLACE INTO folders (id, space_id, section_id, name, icon, collapsed, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    const delFolder = this.db.prepare('DELETE FROM folders WHERE id = ?')
    const upTrail = this.db.prepare(
      `INSERT OR REPLACE INTO trails (id, space_id, section_id, folder_id, title, custom_title, collapsed, current_node_id, created_at, last_used_at, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    const upNode = this.db.prepare(
      `INSERT OR REPLACE INTO nodes (id, trail_id, parent_id, url, title, favicon, scroll_y, created_at, last_visited_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    const delTrail = this.db.prepare('DELETE FROM trails WHERE id = ?')
    const delNode = this.db.prepare('DELETE FROM nodes WHERE id = ?')
    const setMeta = this.db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)')

    this.db.exec('BEGIN')
    try {
      for (const s of c.spaces)
        upSpace.run(s.id, s.name, s.icon, s.hue, s.vivid, +s.isolated, s.order, s.currentTrailId, s.createdAt)
      for (const id of c.deletedSpaceIds) delSpace.run(id)
      for (const p of c.pins)
        upPin.run(p.id, p.spaceId, p.pinnedUrl, p.url, p.title, +p.customTitle, p.favicon, p.order, p.createdAt)
      for (const id of c.deletedPinIds) delPin.run(id)
      for (const sec of c.sections) upSection.run(sec.id, sec.spaceId, sec.name, sec.icon, +sec.collapsed, sec.order, sec.createdAt)
      for (const id of c.deletedSectionIds) delSection.run(id)
      for (const f of c.folders) upFolder.run(f.id, f.spaceId, f.sectionId, f.name, f.icon, +f.collapsed, f.order, f.createdAt)
      for (const id of c.deletedFolderIds) delFolder.run(id)
      for (const t of c.trails)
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
      for (const n of c.nodes)
        upNode.run(n.id, n.trailId, n.parentId, n.url, n.title, n.favicon, n.scrollY, n.createdAt, n.lastVisitedAt)
      for (const id of c.deletedTrailIds) delTrail.run(id)
      for (const id of c.deletedNodeIds) delNode.run(id)
      setMeta.run('currentTrailId', currentTrailId)
      setMeta.run('activeSpaceId', activeSpaceId)
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  close(): void {
    this.db.close()
  }
}
