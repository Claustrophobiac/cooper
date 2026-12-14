import { expect, it } from 'vitest'
import { PathEngine } from '../../main/paths'
import { visibleRowsInOrder } from './tab-selection'

it('ranges follow visible tab and folder order, skipping space headers and folded descendants', () => {
  const engine = new PathEngine()
  const profile = engine.ensureSpace()
  const space = engine.createSection(profile.id)
  const folder = engine.createFolder(profile.id, 'Reading', space.id)
  const path = engine.createPath(profile.id, folder.id)
  const root = engine.addNode(path.id, null, 'https://example.org', { focus: true })
  const child = engine.addNode(path.id, root.id, 'https://example.org/child', { focus: true })
  const sibling = engine.addNode(path.id, root.id, 'https://example.org/sibling', { focus: true })
  const leaf = engine.addNode(path.id, child.id, 'https://example.org/leaf', { focus: true })
  const overrides = new Map<string, boolean>()
  const order = () => visibleRowsInOrder(
    [{ kind: 'section', item: space }],
    new Map([[space.id, [{ kind: 'folder', item: folder }]]]),
    new Map([[folder.id, [{ ...path, nodes: engine.pathNodes(path.id) }]]]),
    overrides,
    () => true
  )

  expect(order()).toEqual([folder.id, root.id])
  overrides.set(root.id, true)
  expect(order()).toEqual([folder.id, root.id, child.id, leaf.id, sibling.id])
  overrides.set(child.id, false)
  expect(order()).toEqual([folder.id, root.id, child.id, sibling.id])
  folder.collapsed = true
  expect(order()).toEqual([folder.id])
  folder.collapsed = false
  space.collapsed = true
  expect(order()).toEqual([])
})
