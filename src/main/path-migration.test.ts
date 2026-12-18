import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { Store } from './store'
import { formatHistoryJson } from './privacy-rules'
import { parseCooperHistoryJson } from './importer'

it('upgrades a legacy profile once without rewriting user content', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cooper-paths-'))
  try {
    const file = join(dir, 'cooper.db')
    const old = new DatabaseSync(file)
    old.exec(`
      CREATE TABLE spaces (id TEXT PRIMARY KEY, name TEXT, isolated INTEGER, ord INTEGER, created_at INTEGER, current_trail_id TEXT);
      INSERT INTO spaces VALUES ('s','Trails',0,0,1,'t');
      CREATE TABLE trails (id TEXT PRIMARY KEY, space_id TEXT, title TEXT, custom_title INTEGER, collapsed INTEGER,
        current_node_id TEXT, created_at INTEGER, last_used_at INTEGER, sort_order REAL);
      INSERT INTO trails VALUES ('t','s','Trail maps',1,0,'b',1,3,42);
      CREATE TABLE nodes (id TEXT PRIMARY KEY, trail_id TEXT, parent_id TEXT, url TEXT, title TEXT, favicon TEXT,
        created_at INTEGER, last_visited_at INTEGER);
      CREATE INDEX nodes_trail ON nodes(trail_id);
      INSERT INTO nodes VALUES ('a','t',NULL,'https://example.com/trail','Trail',NULL,1,2),
        ('b','t','a','https://example.com/b','B',NULL,2,3);
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
      INSERT INTO meta VALUES ('currentTrailId','t'),('activeSpaceId','s');
    `)
    old.prepare("INSERT INTO meta VALUES ('settings', ?)").run(JSON.stringify({
      startupMode: 'new-trail', cmdClickLink: 'new-trail', trailIcons: 'letters',
      newTrailPosition: 'bottom', roomierTrails: true, newTrailInActiveSpace: false,
      reuseExistingTrail: true, newTrailInActiveFolder: true, downloadsDir: '/trail/new-trail',
      shortcuts: { newTrail: '', searchTrails: 'CmdOrCtrl+9' }
    }))
    old.close()
    for (let launch = 0; launch < 2; launch++) {
      const store = new Store(file)
      try {
        const backup = new DatabaseSync(file + '.pre-migration', { readOnly: true })
        expect(backup.prepare('SELECT title FROM trails').get()?.title).toBe('Trail maps')
        backup.close()
        const data = store.load()
        expect(data.currentPathId).toBe('t')
        expect(data.spaces[0]).toMatchObject({ name: 'Trails', currentPathId: 't' })
        expect(data.paths[0]).toMatchObject({ id: 't', title: 'Trail maps', currentNodeId: 'b', customTitle: true })
        expect(data.nodes).toContainEqual(expect.objectContaining({ id: 'b', parentId: 'a', pathId: 't' }))
        expect(store.loadSettings()).toMatchObject({
          startupMode: 'new-path', cmdClickLink: 'new-path', pathIcons: 'letters',
          newPathPosition: 'bottom', roomierPaths: true, newPathInActiveSpace: false,
          reuseExistingPath: true, newPathInActiveFolder: true, downloadsDir: '/trail/new-trail',
          shortcuts: { newPath: '', searchPaths: 'CmdOrCtrl+9' }
        })
        const archive = JSON.parse(formatHistoryJson(data.spaces, data.paths, data.nodes))
        const { history } = parseCooperHistoryJson(archive)
        expect(history[0]).toMatchObject({ url: 'https://example.com/trail', lastVisitedAt: 2 })
        const legacy = [{ trails: archive.profiles[0].paths }]
        expect(parseCooperHistoryJson({ profiles: legacy }).history).toEqual(history)
        expect(parseCooperHistoryJson({ spaces: legacy }).history).toEqual(history)
      } finally {
        store.close()
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('recovers cleanly when an empty paths table already exists alongside legacy trails', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cooper-paths-clash-'))
  try {
    const file = join(dir, 'cooper.db')
    const old = new DatabaseSync(file)
    old.exec(`
      CREATE TABLE spaces (id TEXT PRIMARY KEY, name TEXT, isolated INTEGER, ord INTEGER, created_at INTEGER, current_trail_id TEXT);
      INSERT INTO spaces VALUES ('s','Personal',0,0,1,'t1');
      CREATE TABLE trails (id TEXT PRIMARY KEY, space_id TEXT, title TEXT, custom_title INTEGER, collapsed INTEGER,
        current_node_id TEXT, created_at INTEGER, last_used_at INTEGER, sort_order REAL);
      INSERT INTO trails VALUES ('t1','s','Saved Trail',1,0,'n1',1,3,10);
      CREATE TABLE paths (id TEXT PRIMARY KEY, space_id TEXT, title TEXT, custom_title INTEGER, collapsed INTEGER,
        current_node_id TEXT, created_at INTEGER, last_used_at INTEGER);
      CREATE TABLE nodes (id TEXT PRIMARY KEY, trail_id TEXT, parent_id TEXT, url TEXT, title TEXT, favicon TEXT,
        created_at INTEGER, last_visited_at INTEGER);
      CREATE INDEX nodes_trail ON nodes(trail_id);
      INSERT INTO nodes VALUES ('n1','t1',NULL,'https://example.com','Example',NULL,1,2);
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
      INSERT INTO meta VALUES ('currentTrailId','t1'),('activeSpaceId','s');
    `)
    old.close()

    const store = new Store(file)
    try {
      const data = store.load()
      expect(data.currentPathId).toBe('t1')
      expect(data.paths).toHaveLength(1)
      expect(data.paths[0]).toMatchObject({ id: 't1', title: 'Saved Trail' })
      expect(data.nodes).toHaveLength(1)
      expect(data.nodes[0]).toMatchObject({ id: 'n1', pathId: 't1' })
    } finally {
      store.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
