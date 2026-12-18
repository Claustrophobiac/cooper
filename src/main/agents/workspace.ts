import type { PathEngine } from '../paths'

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

export function inspectWorkspace(engine: PathEngine, profileId: string) {
  const profile = engine.spaces.get(profileId)
  if (!profile || engine.activeSpaceId !== profileId) throw new Error('Profile changed')
  const paths = engine.pathsInSpace(profileId)
  return {
    profile: { id: profile.id, name: profile.name },
    spaces: engine.sectionsInSpace(profileId).map(({ id, name, order }) => ({ id, name, order })),
    folders: engine.foldersInSpace(profileId).map(({ id, name, sectionId, order }) =>
      ({ id, name, spaceId: sectionId, order })),
    pins: engine.pinsInSpace(profileId).map(({ id, title, pinnedUrl, order }) =>
      ({ id, title: displayTitle(title), url: pageUrl(pinnedUrl), order })),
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
  const groups = new Map<string, typeof tabs>()
  const pinned = new Set(engine.pinsInSpace(profileId).flatMap(pin => [pin.pinnedUrl, pin.url]))
  for (const tab of tabs) {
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
  for (const tab of snapshot.tabs) {
    const node = engine.nodes.get(tab.id)!
    const time = Math.max(tab.lastVisitedAt, node.createdAt)
    const protect = engine.currentPath?.currentNodeId === tab.id || !!node.keepLoaded || engine.inDetour(tab.id)
    record(tab.id, time, protect)
    record(tab.pathId, time, protect)
  }
  for (const path of snapshot.paths) {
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
    paths: candidates(snapshot.paths), tabs: candidates(snapshot.tabs)
  }
}
