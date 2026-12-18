import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { featuresFor } from '../shared/features'
import { profileName, switchReply, switchTarget } from './profile-switch'
import { PathEngine } from './paths'
import { Store } from './store'

it('shares the production profile but keeps experiments out of stable', () => {
  expect(profileName('stable')).toBe('Cooper')
  expect(profileName('beta')).toBe(profileName('stable'))
  expect(profileName('dev')).toBe('Cooper Dev')
  expect(featuresFor('stable').experimental).toBe(false)
  expect(featuresFor('dev').experimental).toBe(true)
  expect(featuresFor('beta').experimental).toBe(true)
})

it('only offers switching between different packaged builds', () => {
  expect(switchTarget('stable', 'beta')).toBe('Cooper Beta')
  expect(switchTarget('beta', 'stable')).toBe('Cooper')
  expect(switchTarget('dev', 'beta')).toBeNull()
  expect(switchTarget('stable', 'stable')).toBeNull()
  expect(switchTarget('beta', 'dev')).toBeNull()
  expect(switchReply('.', { channel: 'beta', id: '../outside' })).toBeUndefined()
})

it('keeps newer columns and top-level settings when an older build saves', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cooper-roundtrip-'))
  try {
    const file = join(dir, 'cooper.db')
    const beta = new Store(file)
    beta.setMeta('settings', JSON.stringify({ futurePreference: true }))
    const engine = new PathEngine()
    const space = engine.ensureSpace()
    const path = engine.createPath(space.id)
    const node = engine.addNode(path.id, null, 'https://example.test/', { focus: true })
    const pin = engine.createPin(space.id, node.url)
    beta.save(engine.drainChanges(), path.id, space.id)
    beta.close()
    const newer = new DatabaseSync(file)
    newer.exec("ALTER TABLE pins ADD COLUMN future TEXT; UPDATE pins SET future='keep'; PRAGMA user_version=2")
    newer.close()
    const stable = new Store(file)
    stable.saveSettings(stable.loadSettings())
    const restored = new PathEngine(stable.load())
    expect(restored.currentPath?.currentNodeId).toBe(node.id)
    expect(restored.pins.get(pin.id)?.url).toBe(node.url)
    restored.renamePin(pin.id, 'changed')
    stable.save(restored.drainChanges(), path.id, space.id)
    expect(JSON.parse(stable.getMeta('settings')!)).toMatchObject({ futurePreference: true })
    stable.close()
    const check = new DatabaseSync(file)
    expect(check.prepare('SELECT future, title FROM pins').get()).toMatchObject({ future: 'keep', title: 'changed' })
    expect(check.prepare('PRAGMA user_version').get()?.user_version).toBe(2)
    check.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
