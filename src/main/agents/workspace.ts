import type { PathEngine } from '../paths'
import { PlanError } from './server'

// Do not serialize renderer snapshots. They include unrelated personal settings.
function pageUrl(raw: string): string | null {
  try {
    const url = new URL(raw)
    if (!['http:', 'https:'].includes(url.protocol)) return null
    return url.origin + url.pathname
  } catch {
    return null
  }
}

// Untitled pages sometimes inherit the complete URL as a display title.
function displayTitle(title: string): string {
  return title.replace(/(?:https?|file|data|javascript):[^\s]+/gi, raw => pageUrl(raw) ?? '')
}

export interface InspectOptions {
  spaceId?: string
  summaryOnly?: boolean
}

type FullWorkspaceInspection = {
  profile: { id: string; name: string }
  spaces: { id: string; name: string; order: number; folderCount: number; pathCount: number; tabCount: number; lastActivityAt: number }[]
  folders: { id: string; name: string; spaceId: string | null; order: number }[]
  pins: { id: string; title: string; url: string | null; order: number }[]
  paths: { id: string; title: string; spaceId: string | null; folderId: string | null; lastUsedAt: number; order: number }[]
  tabs: { id: string; pathId: string; parentId: string | null; title: string; url: string | null; lastVisitedAt: number }[]
}

type SummaryWorkspaceInspection = {
  profile: { id: string; name: string }
  summaryOnly: true
  spaces: FullWorkspaceInspection['spaces']
  folders: FullWorkspaceInspection['folders']
  pinCount: number
  totalPaths: number
  totalTabs: number
}

export function inspectWorkspace(engine: PathEngine, profileId: string, options?: { spaceId?: string; summaryOnly?: false }): FullWorkspaceInspection
export function inspectWorkspace(engine: PathEngine, profileId: string, options: { spaceId?: string; summaryOnly: true }): SummaryWorkspaceInspection
export function inspectWorkspace(engine: PathEngine, profileId: string, options?: InspectOptions): FullWorkspaceInspection | SummaryWorkspaceInspection
export function inspectWorkspace(engine: PathEngine, profileId: string, options: InspectOptions = {}): FullWorkspaceInspection | SummaryWorkspaceInspection {
  const profile = engine.spaces.get(profileId)
  if (!profile || engine.activeSpaceId !== profileId) throw new Error('Profile changed')
  const allSpaces = engine.sectionsInSpace(profileId)
  const allFolders = engine.foldersInSpace(profileId)
  const allPaths = engine.pathsInSpace(profileId)
  const allPins = engine.pinsInSpace(profileId)

  if (options.spaceId && !allSpaces.some(s => s.id === options.spaceId)) {
    throw new PlanError(`Unknown Space "${options.spaceId}" in active profile.`)
  }

  const folderSpace = new Map(allFolders.map(f => [f.id, f.sectionId]))
  const spaceStats = new Map<string, { folderCount: number; pathCount: number; tabCount: number; lastActivityAt: number }>()
  for (const s of allSpaces) {
    spaceStats.set(s.id, { folderCount: 0, pathCount: 0, tabCount: 0, lastActivityAt: s.createdAt })
  }
  for (const f of allFolders) {
    const st = f.sectionId ? spaceStats.get(f.sectionId) : undefined
    if (st) {
      st.folderCount++
      st.lastActivityAt = Math.max(st.lastActivityAt, f.createdAt)
    }
  }
  let totalTabs = 0
  for (const p of allPaths) {
    const nodes = engine.pathNodes(p.id)
    totalTabs += nodes.length
    const sid = p.sectionId ?? (p.folderId ? folderSpace.get(p.folderId) ?? null : null)
    const st = sid ? spaceStats.get(sid) : undefined
    if (st) {
      st.pathCount++
      st.tabCount += nodes.length
      st.lastActivityAt = Math.max(st.lastActivityAt, p.lastUsedAt, p.createdAt)
      for (const n of nodes) {
        st.lastActivityAt = Math.max(st.lastActivityAt, n.lastVisitedAt, n.createdAt)
      }
    }
  }

  const spaces = (options.spaceId ? allSpaces.filter(s => s.id === options.spaceId) : allSpaces).map(({ id, name, order }) => {
    const st = spaceStats.get(id)!
    return {
      id,
      name,
      order,
      folderCount: st.folderCount,
      pathCount: st.pathCount,
      tabCount: st.tabCount,
      lastActivityAt: st.lastActivityAt
    }
  })

  const folders = (options.spaceId ? allFolders.filter(f => f.sectionId === options.spaceId) : allFolders)
    .map(({ id, name, sectionId, order }) => ({ id, name, spaceId: sectionId, order }))

  if (options.summaryOnly) {
    return {
      profile: { id: profile.id, name: profile.name },
      summaryOnly: true,
      spaces,
      folders,
      pinCount: allPins.length,
      totalPaths: allPaths.length,
      totalTabs
    }
  }

  const paths = options.spaceId
    ? allPaths.filter(p => (p.sectionId ?? (p.folderId ? folderSpace.get(p.folderId) ?? null : null)) === options.spaceId)
    : allPaths

  return {
    profile: { id: profile.id, name: profile.name },
    spaces,
    folders,
    pins: options.spaceId
      ? []
      : allPins.map(({ id, title, pinnedUrl, order }) => ({ id, title: displayTitle(title), url: pageUrl(pinnedUrl), order })),
    paths: paths.map(({ id, title, sectionId, folderId, lastUsedAt, order }) =>
      ({ id, title: displayTitle(title), spaceId: sectionId, folderId, lastUsedAt, order })),
    tabs: paths.flatMap(path => engine.pathNodes(path.id).map(node => {
      const { id, parentId, title, url, lastVisitedAt } = engine.pathEntry(node)
      return { id, pathId: path.id, parentId, title: displayTitle(title), url: pageUrl(url), lastVisitedAt }
    }))
  }
}

// Group before redaction so two different documents or searches never collapse into one.
export function findDuplicates(engine: PathEngine, profileId: string) {
  const { profile, tabs } = inspectWorkspace(engine, profileId)
  const groups = new Map<string, NonNullable<typeof tabs>>()
  const pinned = new Set(engine.pinsInSpace(profileId).flatMap(pin => [pin.pinnedUrl, pin.url]))
  for (const tab of tabs ?? []) {
    if (!tab.url || engine.inDetour(tab.id)) continue
    const raw = engine.nodes.get(tab.id)!.url
    const url = new URL(raw)
    if (url.username || url.password) continue
    const group = groups.get(raw) ?? []
    group.push(tab)
    groups.set(raw, group)
  }
  return {
    profile,
    groups: [...groups].filter(([, items]) => items.length > 1).map(([raw, items]) => ({
      url: items[0].url,
      alsoPinned: pinned.has(raw),
      tabs: items.map(({ id, pathId, parentId, title, lastVisitedAt }) =>
        ({ id, pathId, parentId, title, lastVisitedAt, current: engine.currentPath?.currentNodeId === id }))
    }))
  }
}

export function findInactive(engine: PathEngine, profileId: string, days: number, now = Date.now()) {
  const snapshot = inspectWorkspace(engine, profileId)
  const cutoff = now - days * 86400000
  const last = new Map<string, number>()
  const protectedIds = new Set<string>()
  function record(id: string | null, time: number, protect: boolean) {
    if (!id) return
    last.set(id, Math.max(time, last.get(id) ?? 0))
    if (protect || !(time > 0)) protectedIds.add(id)
  }
  for (const tab of snapshot.tabs ?? []) {
    const node = engine.nodes.get(tab.id)!
    const time = Math.max(tab.lastVisitedAt, node.createdAt)
    const protect = engine.currentPath?.currentNodeId === tab.id || !!node.keepLoaded || engine.inDetour(tab.id)
    record(tab.id, time, protect)
    record(tab.pathId, time, protect)
  }
  for (const path of snapshot.paths ?? []) {
    const time = Math.max(path.lastUsedAt, engine.paths.get(path.id)!.createdAt, last.get(path.id) ?? 0)
    const protect = path.id === engine.currentPathId || protectedIds.has(path.id)
    record(path.id, time, protect)
    record(path.folderId ?? path.spaceId, time, protect)
  }
  for (const folder of snapshot.folders) {
    record(folder.id, engine.folders.get(folder.id)!.createdAt, false)
    record(folder.spaceId, last.get(folder.id)!, protectedIds.has(folder.id))
  }
  for (const space of snapshot.spaces) record(space.id, engine.sections.get(space.id)!.createdAt, false)
  function candidates<T extends { id: string }>(items: T[]) {
    return items.filter(item => !protectedIds.has(item.id) && last.get(item.id)! <= cutoff)
      .map(item => ({ ...item, lastActivityAt: last.get(item.id)! }))
  }
  return {
    profile: snapshot.profile, days, cutoff,
    spaces: candidates(snapshot.spaces), folders: candidates(snapshot.folders),
    paths: candidates(snapshot.paths ?? []), tabs: candidates(snapshot.tabs ?? [])
  }
}
