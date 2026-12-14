import type { Folder, PathNode, PathWithNodes, Section } from '../../shared/types'

type Child = { kind: 'folder'; item: Folder } | { kind: 'path'; item: PathWithNodes }
type TopItem = Child | { kind: 'section'; item: Section }

export function groupTabs(nodes: PathNode[]) {
  const groups = new Map<string | null, PathNode[]>()
  for (const node of nodes) {
    const siblings = groups.get(node.parentId)
    if (siblings) siblings.push(node)
    else groups.set(node.parentId, [node])
  }
  return groups
}

export function visibleRowsInOrder(
  topItems: TopItem[],
  itemsBySection: Map<string, Child[]>,
  pathsByFolder: Map<string, PathWithNodes[]>,
  openOverrides: Map<string, boolean>,
  isAutoFolded: (path: PathWithNodes) => boolean
): string[] {
  const visibleRowIds: string[] = []
  const collectPath = (path: PathWithNodes) => {
    const groups = groupTabs(path.nodes)
    const autoFold = isAutoFolded(path)
    const visit = (node: PathNode) => {
      visibleRowIds.push(node.id)
      if (openOverrides.get(node.id) ?? (node.parentId !== null || !autoFold)) {
        groups.get(node.id)?.forEach(visit)
      }
    }
    groups.get(null)?.forEach(visit)
  }
  const collectFolder = (folder: Folder) => {
    visibleRowIds.push(folder.id)
    if (folder.collapsed) return
    for (const p of pathsByFolder.get(folder.id) ?? []) collectPath(p)
  }
  for (const entry of topItems) {
    if (entry.kind === 'path') {
      collectPath(entry.item)
    } else if (entry.kind === 'folder') {
      collectFolder(entry.item)
    } else if (!entry.item.collapsed) {
      for (const child of itemsBySection.get(entry.item.id) ?? []) {
        if (child.kind === 'path') collectPath(child.item)
        else collectFolder(child.item)
      }
    }
  }
  return visibleRowIds
}
