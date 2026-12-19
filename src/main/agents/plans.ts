import { createHash, randomUUID } from 'node:crypto'
import type { Steps } from '../../shared/agent-protocol'
import { PathEngine, type Changes } from '../paths'
import type { Store } from '../store'
import { capture } from './checkpoints'
import { PlanError } from './server'

type Snapshot = ReturnType<typeof capture>
type Plan = { profileId: string; revision: string; steps: Steps; expiresAt: number; summary: string[] }

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

export function formatPlanDetail(summary: string[], maxLines = 8): string {
  const clean = summary.map(line => line.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim()).filter(Boolean)
  if (clean.length <= maxLines) return clean.join('\n')
  const shown = clean.slice(0, maxLines)
  const rest = clean.length - maxLines
  return [...shown, `…and ${plural(rest, 'more change')}`].join('\n')
}

export function summarizePlanToast(steps: Steps): string {
  if (steps.length === 0) return 'Workspace updated'
  const ops = new Set(steps.map(s => s.op))
  if (ops.size === 1) {
    const [only] = ops
    if (only === 'movePath') return `Moved ${plural(steps.length, 'path')}`
    if (only === 'movePaths') {
      const count = steps.reduce((n, s) => n + (s.op === 'movePaths' ? s.ids.length : 0), 0)
      return `Moved ${plural(count, 'path')}`
    }
    if (only === 'closePath') return `Closed ${plural(steps.length, 'path')}`
    if (only === 'closePaths') {
      const count = steps.reduce((n, s) => n + (s.op === 'closePaths' ? s.ids.length : 0), 0)
      return `Closed ${plural(count, 'path')}`
    }
    if (only === 'closeTab') return `Closed ${plural(steps.length, 'tab')}`
    if (only === 'archiveSpace') return `Archived ${plural(steps.length, 'Space')}`
    if (only === 'createSpace') return `Created ${plural(steps.length, 'Space')}`
    if (only === 'createFolder') return `Created ${plural(steps.length, 'folder')}`
    if (only === 'deleteFolder') return `Deleted ${plural(steps.length, 'folder')}`
    if (only === 'rename') return `Renamed ${plural(steps.length, 'item')}`
    if (only === 'reorderSpace' || only === 'reorderFolder' || only === 'reorderPath') {
      return `Reordered ${plural(steps.length, 'item')}`
    }
  }
  return `Organized ${plural(steps.length, 'change')}`
}

function requirePlan(condition: unknown, message = 'Invalid or out-of-profile item'): asserts condition {
  if (!condition) throw new PlanError(message)
}

// Include navigation identity but ignore volatile favicons and scroll positions.
function revision(data: Snapshot, includeActivity = false) {
  const layout = {
    profile: data.profile.id,
    active: includeActivity ? data.profile.currentPathId : undefined,
    sections: data.sections.map(s => [s.id, s.name, s.icon, s.order, s.collapsed]),
    folders: data.folders.map(f => [f.id, f.name, f.icon, f.sectionId, f.order, f.collapsed, f.domains ?? []]),
    paths: data.paths.map(p => [p.id, p.sectionId, p.folderId, p.title, p.customTitle, p.order, !!p.manualPlacement, p.collapsed, includeActivity ? p.lastUsedAt : null]),
    nodes: data.nodes.map(n => [n.id, n.pathId, n.parentId, n.url, !!n.keepLoaded, includeActivity ? n.lastVisitedAt : null])
  }
  // Order is a per-container field. Different containers often have the same ordinal.
  for (const rows of [layout.sections, layout.folders, layout.paths, layout.nodes]) {
    rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])))
  }
  return createHash('sha256').update(JSON.stringify(layout)).digest('hex')
}

function simulate(engine: PathEngine, steps: Steps, loaded: (id: string) => boolean) {
  const before = capture(engine)
  const profileId = before.profile.id
  const draft = new PathEngine(structuredClone({ ...before, spaces: [before.profile], activeSpaceId: profileId,
    currentPathId: engine.currentPathId }))
  const aliases = new Map<string, string>()
  const archives: Snapshot[] = []
  const summary: string[] = []
  const resolve = (id: string) => aliases.get(id) ?? id
  const space = (id: string | null) => {
    if (id === null) return null
    const target = resolve(id)
    requirePlan(draft.sections.has(target))
    return target
  }
  for (const step of steps) {
    if (step.op === 'createSpace' || step.op === 'createFolder') {
      const key = step.alias
      requirePlan(!aliases.has(key) && !engine.sections.has(key) && !engine.folders.has(key) && !engine.paths.has(key), 'Alias already in use')
      const item = step.op === 'createSpace' ? draft.createSection(profileId, step.name)
        : draft.createFolder(profileId, step.name, space(step.spaceId))
      aliases.set(key, item.id)
      summary.push('Create ' + (step.op === 'createSpace' ? 'Space' : 'folder') + ' “' + step.name + '”')
      continue
    }
    if (step.op === 'movePaths') {
      const target = step.destinationId && resolve(step.destinationId)
      const destination = target ? draft.folders.get(target) ?? draft.sections.get(target) : null
      requirePlan(!target || destination)
      const folderId = target && draft.folders.has(target) ? target : null
      const uniqueIds = [...new Set(step.ids.map(resolve))]
      for (const pid of uniqueIds) {
        requirePlan(draft.paths.has(pid))
        draft.placePath(pid, { folderId, sectionId: folderId ? null : target })
      }
      summary.push('Move ' + plural(uniqueIds.length, 'path') + ' to ' + (destination?.name ?? 'top level'))
      continue
    }
    if (step.op === 'closePaths') {
      const uniqueIds = [...new Set(step.ids.map(resolve))]
      let totalTabs = 0
      for (const pid of uniqueIds) {
        requirePlan(draft.paths.has(pid))
        const nodes = draft.pathNodes(pid)
        requirePlan(
          pid !== engine.currentPathId &&
          !nodes.some(n => n.keepLoaded || loaded(n.id) || engine.inDetour(n.id)),
          'Cannot close an active, loaded or protected path'
        )
        totalTabs += nodes.length
        draft.closePath(pid)
      }
      summary.push('Close ' + plural(uniqueIds.length, 'path') + ' (' + plural(totalTabs, 'tab') + ')')
      continue
    }
    const id = resolve(step.id)
    const section = draft.sections.get(id)
    const folder = draft.folders.get(id)
    const path = draft.paths.get(id)
    const node = draft.nodes.get(id)
    requirePlan(section || folder || path || (step.op === 'closeTab' && node))
    const firstNode = path ? draft.pathNodes(id)[0] : undefined
    const hostFallback = firstNode?.url ? (() => { try { return new URL(firstNode.url).hostname } catch { return firstNode.url } })() : ''
    const pathLabel = path ? (path.title || firstNode?.title || hostFallback || 'untitled path') : undefined
    const label = section?.name || folder?.name || node?.title || pathLabel || 'item ' + id
    switch (step.op) {
      case 'rename':
        if (section) draft.renameSection(id, step.name)
        else if (folder) draft.renameFolder(id, step.name)
        else draft.renamePath(id, step.name)
        summary.push('Rename “' + label + '” to “' + step.name + '”')
        break
      case 'moveFolder': {
        requirePlan(folder)
        const target = space(step.spaceId)
        draft.placeFolder(id, { sectionId: target })
        summary.push('Move folder “' + label + '” to ' + (target ? draft.sections.get(target)!.name : 'top level'))
        break
      }
      case 'movePath': {
        requirePlan(path)
        const target = step.destinationId && resolve(step.destinationId)
        const destination = target ? draft.folders.get(target) ?? draft.sections.get(target) : null
        requirePlan(!target || destination)
        const folderId = target && draft.folders.has(target) ? target : null
        draft.placePath(id, { folderId, sectionId: folderId ? null : target })
        summary.push('Move “' + label + '” to ' + (destination?.name ?? 'top level'))
        break
      }
      case 'reorderSpace': {
        const target = space(step.beforeId)
        requirePlan(section && target !== id)
        draft.placeSection(id, target ? { kind: 'section', id: target } : null)
        summary.push('Move “' + label + '” ' + (target ? 'before “' + draft.sections.get(target)!.name + '”' : 'to the end'))
        break
      }
      case 'reorderFolder': {
        requirePlan(folder)
        if (step.beforeId === null) {
          draft.placeFolder(id, { sectionId: folder.sectionId, ref: null })
          summary.push('Move folder “' + label + '” to the end')
        } else {
          const before = resolve(step.beforeId)
          requirePlan(before !== id)
          const targetFolder = draft.folders.get(before)
          const targetPath = draft.paths.get(before)
          if (targetFolder) {
            requirePlan(targetFolder.sectionId === folder.sectionId, 'Target folder is in a different Space')
            draft.placeFolder(id, { sectionId: folder.sectionId, ref: { kind: 'folder', id: before }, pos: 'before' })
            summary.push('Move folder “' + label + '” before “' + targetFolder.name + '”')
          } else if (targetPath) {
            requirePlan(targetPath.folderId === null && targetPath.sectionId === folder.sectionId, 'Target item is in a different Space')
            draft.placeFolder(id, { sectionId: folder.sectionId, ref: { kind: 'path', id: before }, pos: 'before' })
            summary.push('Move folder “' + label + '” before “' + (targetPath.title || before) + '”')
          } else {
            requirePlan(false)
          }
        }
        break
      }
      case 'reorderPath': {
        requirePlan(path)
        if (step.beforeId === null) {
          draft.placePath(id, { folderId: path.folderId, sectionId: path.folderId ? null : path.sectionId, ref: null })
          summary.push('Move “' + label + '” to the end')
        } else {
          const before = resolve(step.beforeId)
          requirePlan(before !== id)
          const targetPath = draft.paths.get(before)
          const targetFolder = draft.folders.get(before)
          if (path.folderId !== null) {
            requirePlan(targetPath && targetPath.folderId === path.folderId, 'Target path is in a different folder')
            draft.placePath(id, { folderId: path.folderId, sectionId: null, ref: { kind: 'path', id: before }, pos: 'before' })
            summary.push('Move “' + label + '” before “' + (targetPath.title || before) + '”')
          } else if (targetPath) {
            requirePlan(targetPath.folderId === null && targetPath.sectionId === path.sectionId, 'Target path is in a different container')
            draft.placePath(id, { folderId: null, sectionId: path.sectionId, ref: { kind: 'path', id: before }, pos: 'before' })
            summary.push('Move “' + label + '” before “' + (targetPath.title || before) + '”')
          } else if (targetFolder) {
            requirePlan(targetFolder.sectionId === path.sectionId, 'Target folder is in a different container')
            draft.placePath(id, { folderId: null, sectionId: path.sectionId, ref: { kind: 'folder', id: before }, pos: 'before' })
            summary.push('Move “' + label + '” before “' + targetFolder.name + '”')
          } else {
            requirePlan(false)
          }
        }
        break
      }
      case 'deleteFolder': {
        requirePlan(folder)
        requirePlan(!folder.domains?.length, 'Cannot delete a folder with automatic filing rules')
        requirePlan(draft.pathsInFolder(id).length === 0, 'Cannot delete a non-empty folder; move or close its paths first')
        draft.ungroupFolder(id)
        summary.push('Delete empty folder “' + label + '”')
        break
      }
      case 'merge': {
        const target = resolve(step.intoId)
        requirePlan(id !== target)
        if (section) {
          const into = draft.sections.get(target)
          requirePlan(into)
          const items = draft.sectionItems(id)
          for (const child of items) {
            if (child.kind === 'folder') draft.placeFolder(child.item.id, { sectionId: target })
            else draft.placePath(child.item.id, { folderId: null, sectionId: target })
          }
          draft.ungroupSection(id)
          summary.push('Merge “' + label + '” into “' + into.name + '” (' + plural(items.length, 'item') + ')')
        } else {
          const into = draft.folders.get(target)
          requirePlan(folder && into)
          requirePlan(!folder.domains?.length, 'Cannot merge away a folder with automatic filing rules')
          const paths = draft.pathsInFolder(id)
          for (const p of paths) draft.placePath(p.id, { folderId: target })
          draft.ungroupFolder(id)
          summary.push('Merge “' + label + '” into “' + into.name + '” (' + plural(paths.length, 'path') + ')')
        }
        break
      }
      case 'archiveSpace': {
        requirePlan(section)
        const paths = draft.allPathsInSection(id)
        const nodes = paths.flatMap(p => draft.pathNodes(p.id))
        requirePlan(!paths.some(p => p.id === engine.currentPathId) &&
          !nodes.some(n => n.keepLoaded || loaded(n.id) || engine.inDetour(n.id)),
          'Cannot archive a Space with active, loaded or protected pages')
        const folders = draft.foldersInSection(id)
        requirePlan(!folders.some(f => f.domains?.length), 'Cannot archive automatic filing rules')
        archives.push({ version: 1, profile: before.profile, sections: [section], folders, paths, nodes, pins: [] })
        draft.closeSection(id)
        summary.push('Archive “' + label + '” (' + plural(paths.length, 'path') + ', ' + plural(nodes.length, 'tab') + ')')
        break
      }
      case 'closePath': {
        requirePlan(path)
        const nodes = draft.pathNodes(id)
        requirePlan(
          id !== engine.currentPathId &&
          !nodes.some(n => n.keepLoaded || loaded(n.id) || engine.inDetour(n.id)),
          'Cannot close an active, loaded or protected path'
        )
        draft.closePath(id)
        summary.push('Close “' + label + '” (' + plural(nodes.length, 'tab') + ')')
        break
      }
      case 'closeTab': {
        requirePlan(node)
        const parentPath = draft.paths.get(node.pathId)
        requirePlan(parentPath)
        requirePlan(
          engine.currentPath?.currentNodeId !== id &&
          !node.keepLoaded && !loaded(id) && !engine.inDetour(id),
          'Cannot close an active, loaded or protected tab'
        )
        requirePlan(draft.children(id, node.pathId).length === 0, 'Cannot close a tab with child tabs; preserve the browsing tree or close the whole path')
        const remaining = draft.pathNodes(node.pathId)
        if (remaining.length <= 1) {
          requirePlan(node.pathId !== engine.currentPathId, 'Cannot close the active path')
          draft.closePath(node.pathId)
        } else {
          draft.closeNode(id, 'page')
        }
        summary.push('Close tab “' + (node.title || id) + '”')
        break
      }
    }
  }
  const afterRevision = revision(capture(draft))
  requirePlan(afterRevision !== revision(before), 'Plan makes no changes')
  const changes = draft.drainChanges()
  // Newly created items consumed later in this same batch never existed in the live engine.
  changes.deletedFolderIds = changes.deletedFolderIds.filter(id => engine.folders.has(id))
  changes.deletedSectionIds = changes.deletedSectionIds.filter(id => engine.sections.has(id))
  return { before, changes, archives, afterRevision, summary, created: Object.fromEntries([...aliases].filter(([, id]) => draft.sections.has(id) || draft.folders.has(id))) }
}

export class WorkspacePlans {
  private plans = new Map<string, Plan>()
  constructor(private loaded: (id: string) => boolean) {}

  clear() { this.plans.clear() }
  discard(id: string) { this.plans.delete(id) }

  preview(engine: PathEngine, steps: Steps) {
    const { before, summary } = simulate(engine, steps, this.loaded)
    const planId = randomUUID()
    const expiresAt = Date.now() + 900000
    if (this.plans.size >= 12) this.plans.delete(this.plans.keys().next().value!)
    this.plans.set(planId, { profileId: before.profile.id, revision: revision(before, true), steps: structuredClone(steps), expiresAt, summary })
    return { planId, expiresAt, steps, summary }
  }

  get(engine: PathEngine, id: string) {
    const plan = this.plans.get(id)
    requirePlan(plan && plan.profileId === engine.activeSpaceId && Date.now() < plan.expiresAt &&
      revision(capture(engine), true) === plan.revision, 'Plan unavailable or workspace changed. Preview again.')
    return plan
  }

  apply(engine: PathEngine, store: Store, id: string) {
    const plan = this.get(engine, id)
    this.plans.delete(id)
    const { before, changes, archives, afterRevision, created } = simulate(engine, plan.steps, this.loaded)
    const profile = before.profile.id
    const checkpointId = randomUUID()
    const archiveIds = archives.map(() => randomUUID())
    store.save(changes, engine.currentPathId, profile, () => {
      store.saveCheckpoint(profile, { id: checkpointId, createdAt: Date.now(), tabs: before.nodes.length },
        JSON.stringify({ ...before, afterRevision, archiveIds }))
      archives.forEach((data, i) => store.saveCheckpoint(profile,
        { id: archiveIds[i], createdAt: Date.now(), tabs: data.nodes.length },
        JSON.stringify({ ...data, archiveName: data.sections[0].name })))
    })
    engine.publishLayout(changes)
    return { checkpointId, archiveIds, created }
  }
}

export function recoverLayout(engine: PathEngine, store: Store, id: string, undo: boolean) {
  const current = capture(engine)
  const profile = current.profile.id
  const data: Snapshot & { afterRevision?: string; archiveName?: string; archiveIds?: string[] } =
    JSON.parse(store.readCheckpoint(profile, id))
  requirePlan(data.version === 1 && data.profile.id === profile)
  if (undo) requirePlan(data.afterRevision === revision(current), 'Workspace changed. Restore a copy instead.')
  else requirePlan(data.archiveName && data.sections.length === 1)
  const missing = <T extends { id: string }>(rows: T[], saved: T[]) => {
    const ids = new Set(saved.map(row => row.id))
    return undo ? rows.filter(row => !ids.has(row.id)).map(row => row.id) : []
  }
  if (!undo) {
    requirePlan(!data.sections.some(s => engine.sections.has(s.id)) && !data.folders.some(f => engine.folders.has(f.id)) &&
      !data.paths.some(p => engine.paths.has(p.id)) && !data.nodes.some(n => engine.nodes.has(n.id)))
  }
  const changes: Changes = {
    spaces: [], pins: [], deletedSpaceIds: [], deletedPinIds: [],
    sections: data.sections, folders: data.folders, deletedSectionIds: missing(current.sections, data.sections),
    deletedFolderIds: missing(current.folders, data.folders), deletedPathIds: [], deletedNodeIds: [],
    nodes: data.nodes.filter(n => !engine.nodes.has(n.id) || engine.nodes.get(n.id)?.parentId !== n.parentId),
    paths: data.paths.map(p => {
      const live = engine.paths.get(p.id)
      return live ? { ...p, manualPlacement: !!p.manualPlacement, currentNodeId: live.currentNodeId, lastUsedAt: live.lastUsedAt } : p
    })
  }
  store.save(changes, engine.currentPathId, profile, () => {
    if (undo) {
      for (const archive of data.archiveIds ?? []) store.clearCheckpoints(profile, archive)
      store.consumeCheckpointUndo(profile, id)
    } else store.clearCheckpoints(profile, id)
  })
  engine.publishLayout(changes)
}
