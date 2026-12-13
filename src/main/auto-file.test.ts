import { describe, expect, it } from 'vitest'
import { existingMatches, siteDomain } from '../shared/auto-file'
import { PathEngine } from './paths'
import { Store } from './store'

function setup() {
  const engine = new PathEngine()
  const profile = engine.ensureSpace()
  const work = engine.createFolder(profile.id, 'Work')
  const snippets = engine.createFolder(profile.id, 'Snippets')
  function open(host: string, folderId: string | null = null) {
    const path = engine.createPath(profile.id, folderId)
    const node = engine.addNode(path.id, null, 'https://' + host, { focus: true })
    return { path, node }
  }
  return { engine, profile, work, snippets, open }
}

describe('Auto-file Sites', () => {
  it('normalizes pasted URLs and rejects invalid rules', () => {
    expect(siteDomain(' HTTPS://GitHub.COM.:443/org/repo ')).toBe('github.com')
    expect(siteDomain('gist.github.com')).toBe('gist.github.com')
    for (const input of ['not a domain', 'file:///example.com', '*.github.com', 'user@github.com', 'a..b', 'com']) {
      expect(siteDomain(input)).toBeNull()
    }
  })

  it('matches domain boundaries, gives precedence to specific rules and rejects duplicates', () => {
    const { engine, work, snippets, open } = setup()
    expect(engine.saveFolderDomains(work.id, ['github.com'], false)).toBeNull()
    expect(engine.saveFolderDomains(snippets.id, ['github.com'], false)).toContain('Work')
    engine.saveFolderDomains(snippets.id, ['gist.github.com'], false)
    expect(engine.autoFile(open('gist.github.com/a').node, 'top')?.name).toBe('Snippets')
    expect(engine.autoFile(open('docs.github.com').node, 'bottom')?.name).toBe('Work')
    expect(engine.autoFile(open('notgithub.com').node, 'top')).toBeUndefined()
    expect(engine.autoFile(open('github.com.other.org').node, 'top')).toBeUndefined()
  })

  it('keeps child pages and explicitly placed Paths in place', () => {
    const { engine, work, snippets, open } = setup()
    engine.saveFolderDomains(work.id, ['github.com'], false)
    const { path, node } = open('example.org')
    const child = engine.addNode(path.id, node.id, 'https://github.com', { focus: true })
    expect(engine.autoFile(child, 'top')).toBeUndefined()
    const explicit = open('github.com', snippets.id)
    engine.markManualPlacement(explicit.path)
    expect(engine.autoFile(explicit.node, 'top')).toBeUndefined()
    expect(explicit.path.folderId).toBe(snippets.id)
  })

  it('restores inherited placement and leaves a collapsed destination closed', () => {
    const { engine, work, snippets, open } = setup()
    engine.saveFolderDomains(work.id, ['github.com'], false)
    engine.setFolderCollapsed(work.id, true)
    const { path, node } = open('github.com', snippets.id)
    const filing = engine.autoFile(node, 'top')!
    expect(path.folderId).toBe(work.id)
    expect(work.collapsed).toBe(true)
    engine.undoFiling(filing.id)
    expect(path.folderId).toBe(snippets.id)
    const other = open('github.com')
    const second = engine.autoFile(other.node, 'top')!
    engine.placePath(other.path.id, { folderId: snippets.id })
    engine.undoFiling(second.id)
    expect(other.path.folderId).toBe(snippets.id)
  })

  it('only moves the previewed unassigned roots on opt-in', () => {
    const { engine, profile, work, snippets, open } = setup()
    const match = open('github.com')
    const manual = open('github.com')
    engine.placePath(manual.path.id, { folderId: null })
    open('gist.github.com')
    open('github.com', snippets.id)
    engine.saveFolderDomains(snippets.id, ['gist.github.com'], false)
    engine.saveFolderDomains(work.id, ['github.com'], false)
    expect(match.path.folderId).toBeNull()
    const paths = engine.pathsInSpace(profile.id).map(p => ({ ...p, nodes: engine.pathNodes(p.id) }))
    expect(existingMatches(paths, [work, snippets], work).map(p => p.id)).toEqual([match.path.id])
    engine.saveFolderDomains(work.id, ['github.com'], true)
    expect(engine.pathsInFolder(work.id)).toEqual([match.path])
  })

  it('scopes rules to a profile and preserves the destination owner when moving a folder', () => {
    const { engine, work } = setup()
    engine.saveFolderDomains(work.id, ['github.com', 'example.org'], false)
    const other = engine.createSpace('Other')
    const path = engine.createPath(other.id)
    const node = engine.addNode(path.id, null, 'https://github.com', { focus: true })
    expect(engine.autoFile(node, 'top')).toBeUndefined()
    const folder = engine.createFolder(other.id, 'Code')
    expect(engine.saveFolderDomains(folder.id, ['github.com'], false)).toBeNull()
    engine.moveFolder(work.id, other.id)
    expect(work.domains).toEqual(['example.org'])
  })

  it('persists rules and manual placement through SQLite', () => {
    const { engine, work, open } = setup()
    const { path } = open('github.com')
    engine.markManualPlacement(path)
    engine.saveFolderDomains(work.id, ['github.com'], false)
    const store = new Store(':memory:')
    try {
      store.save(engine.drainChanges(), engine.currentPathId, engine.activeSpaceId)
      const restored = new PathEngine(store.load())
      expect(restored.folders.get(work.id)?.domains).toEqual(['github.com'])
      expect(restored.paths.get(path.id)?.manualPlacement).toBe(true)
    } finally {
      store.close()
    }
  })
})
