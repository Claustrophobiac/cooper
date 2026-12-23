import {
  IconPlus,
  IconPuzzle,
  IconStack2,
  IconFolderSolid,
  IconGitBranch,
  IconLayoutSidebarSolid,
  IconWorld,
  IconSearch,
  IconArrowBackUp,
  IconPin,
  IconPinnedOff,
  IconCopy,
  IconClipboard,
  IconCircleArrowDown,
  IconSettings,
  IconPencil,
  IconArrowRight,
  IconX,
  IconLink,
  IconRefresh,
  IconVolume,
  IconMoon,
  IconPalette,
  IconCheck,
  IconWindow,
  IconMaximize,
  IconPlayerPlay,
  IconStar,
  IconKeyboard,
  IconChevronRight,
  IconHistory,
  IconUser,
  IconPath,
  IconZoomIn,
  IconZoomOut,
  type Icon,
  IconAddToFolderSolid,
  IconRemoveFromFolderSolid,
  IconAddToSpace,
  IconRemoveFromSpace
} from './icons'
import { duplicates, matchScore, parseQuery, type PaletteTask } from '../../shared/palette'
import { COLORWAY_CHOICES } from './tint'
import { SETTINGS_LINKS } from '../../shared/settings-links'
import {
  APP_ICON_CHOICES,
  DEFAULT_ZOOM_OPTIONS,
  MAILTO_HANDLERS,
  MEMORY_MODES,
  SIDEBAR_MIN,
  SIDEBAR_MAX,
  SEARCH_ENGINES,
  type Settings
} from '../../shared/settings'
import { SHORTCUT_BY_ID, type ShortcutId } from '../../shared/shortcuts'
import type {
  CooperApi,
  Snapshot,
  SearchHit,
  SettingsSection,
  PathWithNodes,
  PathNode,
  Pin
} from '../../shared/types'
import { siteLabel } from '../../shared/url'

export interface Row {
  id: string
  name: string
  icon: Icon
  run: () => unknown
  aliases?: string
  group?: string
  detail?: string
  shortcut?: ShortcutId
  next?: boolean
  danger?: boolean
  actions?: () => Row[]
  command?: boolean
  url?: string
  favicon?: string | null
  hue?: number
  emoji?: string
  value?: boolean
  score?: number
}
export interface Screen {
  title: string
  placeholder?: string
  rows: (q: string, prefs: Settings) => Row[]
  record?: ShortcutId
  created?: boolean
  form?: boolean
  colors?: boolean
}
export interface Memory {
  favorites: string[]
  recent: string[]
  uses: Record<string, number>
}
export type PaletteContext = Awaited<ReturnType<CooperApi['paletteContext']>>
export interface Context extends PaletteContext {
  api: CooperApi
  s: Snapshot
  prefs: Settings
  memory: Memory
  push: (screen: Screen, text?: string) => void
  back: () => void
  finish: (run: () => unknown) => Promise<void>
  update: (patch: Partial<Settings>) => Promise<void>
  favorite: (id: string) => void
  color: () => string
}

export function ranked(rows: Row[], query: string, memory: Memory) {
  return rows
    .map((r) => {
      const score = r.score ?? matchScore(query, r.name, r.aliases)
      const boost =
        (memory.favorites.includes(r.id) ? 5 : 0) +
        Math.min(4, memory.uses[r.id] || 0) +
        (memory.recent.includes(r.id) ? 2 : 0)
      return { ...r, score: score ? score + boost : 0 }
    })
    .filter((r) => r.score)
    .sort((a, b) => b.score - a.score)
}

// Preserve the top result. Put weaker matches after the best matches of each type.
function grouped(rows: Row[]) {
  const groups = new Map<string, Row[]>()
  for (const r of rows) {
    const key = r.group ?? r.id
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(r)
  }
  const result: Row[] = []
  const more: Row[] = []
  for (const group of groups.values()) {
    const limit = groups.size > 1 && group.some((r) => (r.score ?? 0) > 15) ? 6 : group.length
    result.push(...group.slice(0, limit))
    more.push(...group.slice(limit).map((r) => ({ ...r, group: 'More results' })))
  }
  return [...result, ...more]
}

const sections: Record<SettingsSection, string> = {
  general: 'general preferences',
  appearance: 'theme|colors',
  paths: 'tabs|branches|folders',
  browsing: 'search engines',
  profiles: 'manage profiles|delete profile|manage spaces|separate cookies and logins|profile isolation|profile name',
  privacy: 'privacy preferences|tracking',
  passwords: 'password preferences',
  extensions: 'extension permissions|addons|plugins',
  shortcuts: 'keyboard shortcuts|hotkeys',
  developer: 'agent access|mcp|cli|codex|claude|opencode|antigravity',
  whatsnew: 'whats new|what is new|release notes|changelog|latest updates|new features',
  about: 'about cooper|version|welcome guide|engine version|license|chromium|electron'
}
const titleCase = (name: string) => name[0].toUpperCase() + name.slice(1)
const count = (n: number, unit = 'page') => n + ' ' + unit + (n === 1 ? '' : 's')
export const colors = ['', '🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '⚫', '⚪']

// A snapshot is immutable. Reuse the URL scan for all keystrokes in that session.
const duplicateCache = new WeakMap<Snapshot, PathNode[]>()
function duplicateCandidates(s: Snapshot) {
  let list = duplicateCache.get(s)
  if (!list) {
    list = duplicates(s.paths, s.currentNodeId)
    duplicateCache.set(s, list)
  }
  return list
}

export function buildPalette(c: Context, raw: string, hits: SearchHit[]) {
  const { api, s, prefs, memory, push, finish } = c
  const { text, query: q, shortcut, address, prefix, create } = parseQuery(raw, prefs.siteShortcuts)
  const task = (t: PaletteTask) => api.paletteTask(t)
  const done = (fn: () => unknown) => () => finish(fn)
  const toast = (label: string) => task({ type: 'toast', label })
  const row = (id: string, name: string, icon: Icon, run: Row['run'], extra: Partial<Row> = {}): Row => ({
    id,
    name,
    icon,
    run,
    ...(Object.hasOwn(SHORTCUT_BY_ID, id) ? { shortcut: id as ShortcutId } : {}),
    ...extra
  })
  const action = (id: string, name: string, icon: Icon, fn: Row['run'], extra?: Partial<Row>) =>
    row(id, name, icon, done(fn), extra)
  const menu = (id: string, name: string, icon: Icon, rows: Screen['rows'], extra?: Partial<Row>) =>
    row(id, name, icon, () => push({ title: name, rows }), { next: true, ...extra })
  const form = (
    id: string,
    name: string,
    icon: Icon,
    placeholder: string,
    submit: (v: string) => unknown,
    initial = '',
    label = 'Save'
  ) =>
    row(
      id,
      name,
      icon,
      () =>
        push(
          {
            title: name,
            placeholder,
            form: true,
            rows: (v) => (v ? [action('submit', label + ' “' + v + '”', icon, () => submit(v))] : [])
          },
          initial
        ),
      { next: true }
    )
  const pick = (items: Row[], v: string) => (v ? ranked(items, v, memory) : items)
  const reveal = (id: string) => task({ type: 'reveal', id })
  const createItem = (kind: 'section' | 'folder', initial = '', pathId?: string, sectionId?: string): Row => {
    const space = kind === 'section'
    const noun = space ? 'Space' : 'Folder'
    const icon = space ? IconStack2 : IconFolderSolid
    const make = async (name: string) => {
      const id = await task({ type: 'create', kind, name, pathId, sectionId, icon: space ? c.color() : undefined })
      if (!id) return
      if (pathId) {
        await finish(async () => {
          await reveal(id)
          await toast('Moved Path to ' + name)
        })
        return
      }
      push({
        title: name,
        created: true,
        placeholder: 'Choose a next step',
        rows: (v) =>
          pick(
            [
              action('show', 'Show ' + noun + ' in Sidebar', icon, () => reveal(id)),
              action('newPath', 'New Path in ' + name, IconPlus, () =>
                space ? api.newPathInSection(id) : api.newPathInFolder(id)
              ),
              ...(space ? [createItem('folder', '', undefined, id)] : []),
              ...(s.currentPathId && !s.activePinId
                ? [
                    action('moveHere', 'Move Current Path Here', space ? IconAddToSpace : IconAddToFolderSolid, async () => {
                      await api.placePath(
                        s.currentPathId!,
                        space ? { folderId: null, sectionId: id } : { folderId: id }
                      )
                      await reveal(id)
                      await toast('Moved Path to ' + name)
                    })
                  ]
                : [])
            ],
            v
          )
      })
    }
    const title = 'New ' + noun
    return row(
      space ? 'newSpace' : 'newFolder',
      initial ? 'Create ' + noun + ' “' + initial + '”' : title,
      icon,
      () =>
        initial
          ? make(initial)
          : push({
              title,
              form: true,
              colors: space,
              placeholder: noun + ' name',
              rows: (v) => (v ? [row('create', 'Create ' + noun + ' “' + v + '”', icon, () => make(v))] : [])
            }),
      {
        aliases: space ? 'create space|workspace|new workspace' : 'create folder',
        next: !initial,
        shortcut: initial ? undefined : space ? 'newSpace' : 'newFolder'
      }
    )
  }
  const profile = s.spaces.find((p) => p.id === s.activeSpaceId)!
  const profiles = s.spaces.filter((p) => p !== profile)
  const containers = new Map<string, PathWithNodes[]>()
  const folderParents = new Map(s.folders.map((f) => [f.id, f.sectionId]))
  for (const p of s.paths) {
    for (const id of [p.folderId, p.folderId ? folderParents.get(p.folderId) : p.sectionId]) {
      if (!id) continue
      if (!containers.has(id)) containers.set(id, [])
      containers.get(id)!.push(p)
    }
  }
  const destinations = (kind: 'section' | 'folder', v: string, path?: PathWithNodes): Row[] => {
    const space = kind === 'section'
    const items = space ? s.sections : s.folders
    const noun = space ? 'Space' : 'Folder'
    const icon = space ? IconStack2 : IconFolderSolid
    const rows = items
      .filter((item) => !path || (space ? path.sectionId : path.folderId) !== item.id)
      .map((item) => {
        const { name, id } = item
        const list = containers.get(id) ?? []
        const parent = !space ? s.sections.find((sec) => sec.id === folderParents.get(id)) : null
        const entry = action(
          kind + ':' + id,
          name,
          icon,
          async () => {
            if (path) {
              await api.placePath(path.id, space ? { folderId: null, sectionId: id } : { folderId: id })
              await toast('Moved Path to ' + name)
            } else {
              const last = list.filter((p) => p.currentNodeId).sort((a, b) => b.lastUsedAt - a.lastUsedAt)[0]
              if (last) await api.openResult(last.currentNodeId!, false)
              await reveal(id)
            }
          },
          {
            group: space ? 'Spaces' : 'Folders',
            detail: (parent ? parent.name + ' · ' : '') + count(list.length, 'Path'),
            emoji: colors.includes(item.icon) ? item.icon : undefined,
            hue: space ? profile.hue : undefined
          }
        )
        if (!path)
          entry.actions = () => [
            action('newPath', 'New Path in ' + name, IconPlus, () =>
              space ? api.newPathInSection(id) : api.newPathInFolder(id)
            ),
            ...(space ? [createItem('folder', '', undefined, id)] : []),
            form(
              'rename',
              'Rename ' + noun,
              IconPencil,
              noun + ' name',
              (value) => (space ? api.renameSection(id, value) : api.renameFolder(id, value)),
              name
            ),
            ...(space
              ? [
                  menu('color', 'Change Space Color', IconPalette, () =>
                    colors.map((color, i) =>
                      action('color' + i, color || 'Default', IconPalette, () => api.setSectionIcon(id, color))
                    )
                  )
                ]
              : []),
            action('collapse', (item.collapsed ? 'Expand ' : 'Collapse ') + noun, IconStack2, () =>
              space ? api.toggleSection(id) : api.toggleFolder(id)
            ),
            action('reveal', 'Reveal in Sidebar', IconLayoutSidebarSolid, () => reveal(id)),
            ...(profiles.length
              ? [
                  menu('moveProfile', 'Move ' + noun + ' to Profile…', IconUser, (x) =>
                    pick(
                      profiles.map((p) =>
                        action(p.id, p.name, IconUser, () =>
                          space ? api.moveSection(id, p.id) : api.moveFolder(id, p.id)
                        )
                      ),
                      x
                    )
                  )
                ]
              : [])
          ]
        return entry
      })
    return [
      ...pick(rows, v),
      ...(!items.some((i) => i.name.toLowerCase() === v.toLowerCase()) ? [createItem(kind, v, path?.id)] : [])
    ]
  }
  const copyRows = (url: string, name: string, nodeId?: string) => [
    action('copy', 'Copy Link', IconLink, () => task({ type: 'copy', links: [url] }), {
      aliases: 'copy url|copy address'
    }),
    action('markdown', 'Copy as Markdown', IconCopy, () =>
      task({ type: 'copy', links: [url], markdown: name || url })
    ),
    action('openNew', 'Open in New Path', IconPath, () => api.openInput(url)),
    ...(nodeId
      ? [
          action('duplicate', 'Duplicate Page', IconCopy, () => task({ type: 'duplicate', id: nodeId }), {
            aliases: 'duplicate tab'
          })
        ]
      : [])
  ]
  const mute = (url: string, muted: boolean) =>
    action(
      'mute',
      muted ? 'Unmute Site' : 'Mute Site',
      IconVolume,
      () => task({ type: 'mute', host: siteLabel(url), muted: !muted }),
      { detail: siteLabel(url) }
    )
  const pinActions = (pin: Pin): Row[] => {
    const url = pin.url || pin.pinnedUrl
    return [
      ...copyRows(url, pin.title),
      action('duplicate', 'Duplicate Page', IconCopy, () => api.openInput(url)),
      action('unpin', 'Unpin to Paths', IconPinnedOff, () => api.unpin(pin.id, true)),
      form('renamePin', 'Rename Pin', IconPencil, 'Pin name', (v) => api.renamePin(pin.id, v), pin.title),
      form('openLocation', 'Edit Address', IconLink, 'Address', (v) => api.setPinUrl(pin.id, v), url),
      action('reload', 'Reload Page', IconRefresh, () => api.reloadPin(pin.id)),
      ...(s.livePinIds.includes(pin.id) && siteLabel(url) ? [mute(url, s.mutedPinIds.includes(pin.id))] : []),
      ...(profiles.length
        ? [
            menu('moveProfile', 'Move Pin to Profile…', IconUser, (v) =>
              pick(
                profiles.map((p) => action(p.id, p.name, IconUser, () => api.movePin(pin.id, p.id))),
                v
              )
            )
          ]
        : [])
    ]
  }
  const pathActions = (p: PathWithNodes): Row[] => {
    const root = p.nodes.find((n) => !n.parentId)
    const detail = count(p.nodes.length)
    const rows = [
      form('rename', 'Rename Path', IconPencil, 'Path name', (v) => api.renamePath(p.id, v), p.title),
      menu('moveSpace', 'Move Entire Path to Space…', IconStack2, (v) => destinations('section', v, p), {
        detail,
        aliases: 'move to space'
      }),
      menu('moveFolder', 'Move Entire Path to Folder…', IconFolderSolid, (v) => destinations('folder', v, p), {
        detail,
        aliases: 'move to folder'
      }),
      ...(profiles.length
        ? [
            menu(
              'moveProfile',
              'Move Entire Path to Profile…',
              IconUser,
              (v) =>
                pick(
                  profiles.map((sp) => action(sp.id, sp.name, IconUser, () => api.movePath(p.id, sp.id))),
                  v
                ),
              { detail, aliases: 'move to profile' }
            )
          ]
        : []),
      ...(p.folderId || p.sectionId
        ? [
            action('remove', 'Remove Path from ' + (p.folderId ? 'Folder' : 'Space'), p.folderId ? IconRemoveFromFolderSolid : IconRemoveFromSpace, () =>
              api.placePath(p.id, { folderId: null, sectionId: null })
            )
          ]
        : []),
      ...(root
        ? [
            action(
              'copyPath',
              'Copy All Path Links',
              IconCopy,
              () => task({ type: 'copy', links: p.nodes.map((n) => n.url) }),
              { detail }
            )
          ]
        : []),
      ...(root && p.nodes.length > 1
        ? [
            action('foldPath', (c.folded.includes(root.id) ? 'Expand' : 'Collapse') + ' Path', IconStack2, () =>
              task({ type: 'fold', id: root.id })
            )
          ]
        : []),
      ...(p.nodes.some((n) => s.liveNodeIds.includes(n.id))
        ? [
            action(
              'unloadPath',
              'Unload Path',
              IconMoon,
              () => Promise.all(p.nodes.filter((n) => s.liveNodeIds.includes(n.id)).map((n) => api.unloadNode(n.id))),
              { detail }
            )
          ]
        : []),
      action('closePath', 'Close Entire Path', IconX, () => api.closePath(p.id), {
        danger: true,
        detail,
        aliases: 'close path'
      })
    ]
    return rows
  }
  const nodeActions = (n: PathNode, p: PathWithNodes): Row[] => {
    const name = n.title || siteLabel(n.url)
    const live = s.liveNodeIds.includes(n.id)
    const branch = new Set([n.id])
    const children = new Map<string, string[]>()
    for (const child of p.nodes)
      if (child.parentId) {
        const ids = children.get(child.parentId) ?? []
        ids.push(child.id)
        children.set(child.parentId, ids)
      }
    for (const id of branch) for (const child of children.get(id) ?? []) branch.add(child)
    const pinned = s.pins.find((pin) => pin.pinnedUrl === n.url)
    return [
      form(
        'branch',
        'New Branch',
        IconGitBranch,
        'Address or search from ' + name,
        (v) => task({ type: 'branch', id: n.id, input: v }),
        '',
        'Branch to'
      ),
      ...copyRows(n.url, name, n.id),
      pinned
        ? action('unpin', 'Unpin Page', IconPinnedOff, () => api.unpin(pinned.id))
        : action('pin', 'Pin Page', IconPin, () => api.pinUrl(n.url, { title: name, favicon: n.favicon })),
      form('openLocation', 'Edit Address', IconLink, 'Address or search', (v) => api.navigateNode(n.id, v), n.url),
      action('reload', 'Reload Page', IconRefresh, () => api.reloadNode(n.id), { aliases: 'refresh' }),
      action('reveal', 'Reveal in Sidebar', IconLayoutSidebarSolid, () => reveal(n.id)),
      ...(live && siteLabel(n.url) ? [mute(n.url, s.mutedNodeIds.includes(n.id))] : []),
      action('keep', n.keepLoaded ? 'Stop Keeping Page Loaded' : 'Keep Loaded', IconCheck, () =>
        task({ type: 'keep', id: n.id })
      ),
      ...(live ? [action('unload', 'Unload Page', IconMoon, () => api.unloadNode(n.id))] : []),
      ...(n.parentId
        ? [
            action('detach', 'Move Branch to New Path', IconGitBranch, () => api.moveNode(n.id, null), {
              detail: count(branch.size)
            })
          ]
        : []),
      ...(n.parentId && branch.size > 1
        ? [
            action('foldBranch', (c.folded.includes(n.id) ? 'Expand' : 'Collapse') + ' Branch', IconStack2, () =>
              task({ type: 'fold', id: n.id })
            )
          ]
        : []),
      ...pathActions(p),
      action('closePage', 'Close Page', IconX, () => api.closeNode(n.id, 'page'), {
        danger: true,
        aliases: 'close tab'
      }),
      ...(n.parentId && branch.size > 1
        ? [
            action('closeBranch', 'Close Branch', IconX, () => api.closeNode(n.id, 'branch'), {
              danger: true,
              detail: count(branch.size)
            })
          ]
        : [])
    ]
  }
  const currentPath = s.paths.find((p) => p.id === s.currentPathId)
  const current = currentPath?.nodes.find((n) => n.id === s.currentNodeId)
  const pin = s.pins.find((p) => p.id === s.activePinId)
  const active = pin
    ? pinActions(pin)
    : currentPath && current
      ? nodeActions(current, currentPath)
      : currentPath
        ? pathActions(currentPath)
        : []
  const pathRows = () =>
    s.paths.map((p) =>
      action(
        'path:' + p.id,
        p.title || p.nodes[0]?.title || 'Untitled Path',
        IconPath,
        () => task({ type: 'path', id: p.id }),
        {
          detail: count(p.nodes.length),
          group: 'Paths',
          actions: () => pathActions(p),
          url: p.nodes.find((n) => n.id === p.currentNodeId)?.url
        }
      )
    )
  const pinRows = () =>
    s.pins.map((p) =>
      action('pin:' + p.id, p.title || siteLabel(p.pinnedUrl), IconPin, () => api.selectPin(p.id), {
        group: 'Pins',
        detail: 'Pinned',
        url: p.url || p.pinnedUrl,
        aliases: p.pinnedUrl,
        favicon: p.favicon,
        actions: () => pinActions(p)
      })
    )
  // An explicit direction sets the preference, even if Enter is pressed twice.
  const leading = /^(?:turn |switch )?(on|off|enable|disable|toggle)\s+(.+)$/i.exec(q)
  const trailing = /^(?:(?:turn|switch) )?(.+?)\s+(on|off)$/i.exec(q)
  const direction = (leading?.[1] ?? trailing?.[2])?.toLowerCase()
  const settingQuery = leading?.[2] ?? trailing?.[1] ?? q
  const target = !direction || direction === 'toggle' ? undefined : direction === 'on' || direction === 'enable'
  const toggle = (
    key: { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings] & ShortcutId,
    aliases = ''
  ) => {
    const label = SHORTCUT_BY_ID[key].label
    const name = target === undefined ? label : (target ? 'Turn On ' : 'Turn Off ') + label
    return row(key, name, IconSettings, () => c.update({ [key]: target ?? !prefs[key] }), {
      aliases,
      value: prefs[key],
      detail: (key === 'floatingVideo' || key === 'floatingVideoOverApps') && !prefs.pictureInPicture ? 'Requires PiP' : undefined,
      score: direction ? matchScore(settingQuery, label, aliases) : undefined,
      group: 'Settings'
    })
  }
  function choice<K extends keyof Settings>(
    key: K,
    label: string,
    values: readonly Settings[K][],
    aliases: string,
    display: (v: Settings[K]) => string = (v) => titleCase(String(v))
  ) {
    return menu(
      key,
      label,
      IconPalette,
      (v, now) =>
        pick(
          values.map((val) =>
            row(
              String(val),
              display(val),
              val === now[key] ? IconCheck : IconChevronRight,
              () => c.update({ [key]: val }),
              { detail: val === now[key] ? 'Current' : '' }
            )
          ),
          v
        ),
      { detail: display(prefs[key]), group: 'Settings', aliases }
    )
  }
  const settings = [
    action('settings', 'Settings', IconSettings, () => api.openSettings(), {
      aliases: 'preferences|open settings',
      group: 'Settings'
    }),
    choice(
      'theme',
      'Change Appearance',
      ['system', 'light', 'dark'],
      'theme|dark mode|night mode|light mode|system theme'
    ),
    choice(
      'colorway',
      'Change Colorway',
      COLORWAY_CHOICES.map(({ id }) => id),
      'tint|soft|vivid|graphite|gray|grey|mono|monochrome|black|white|pure|oled',
      (v) => COLORWAY_CHOICES.find((c) => c.id === v)?.label ?? titleCase(v)
    ),
    choice(
      'appIcon',
      'Change App Icon',
      APP_ICON_CHOICES.map(({ id }) => id),
      'icon|dock|logo|chrome|liquid|default',
      (v) => APP_ICON_CHOICES.find((c) => c.id === v)?.label ?? v
    ),
    choice(
      'searchEngine',
      'Change Search Engine',
      Object.keys(SEARCH_ENGINES) as Settings['searchEngine'][],
      'search with|default search|' + Object.keys(SEARCH_ENGINES).join('|'),
      (v) => SEARCH_ENGINES[v].name
    ),
    choice(
      'startupMode',
      'On Startup',
      ['restore', 'new-path'],
      'startup|startup behavior|restore last path|start a new path|launch',
      (v) => (v === 'restore' ? 'Restore last path' : 'Start a new path')
    ),
    choice(
      'pinPreload',
      'Preload Pinned Tabs',
      ['off', 'smart', 'always'],
      'pin preload|pinned tabs|background loading',
      (v) => ({ off: 'Off', smart: 'Smart', always: 'Always' })[v]
    ),
    choice(
      'memoryMode',
      'Memory Usage',
      ['saver', 'balanced', 'performance'],
      'memory management|memory saver|ram|performance|balanced',
      (v) => MEMORY_MODES[v].label
    ),
    choice(
      'defaultZoom',
      'Default Page Zoom',
      DEFAULT_ZOOM_OPTIONS,
      'default zoom|page zoom|scale|text size',
      (v) => v + '%'
    ),
    choice(
      'downloadsClickMode',
      'Downloads Button Behavior',
      ['popover', 'page'],
      'downloads click|open downloads in|downloads popover|download preferences',
      (v) => (v === 'popover' ? 'In a popover' : 'As a Path')
    ),
    choice(
      'shiftReturnEngine',
      'Shift-Return Searches With',
      [null, ...(Object.keys(SEARCH_ENGINES) as Settings['searchEngine'][])],
      'alternate search engine|secondary search engine|shift enter|shift return',
      (v) => (v ? SEARCH_ENGINES[v].name : 'Off')
    ),
    choice(
      'mailtoHandler',
      'Email Links Open In',
      Object.keys(MAILTO_HANDLERS) as Settings['mailtoHandler'][],
      'mailto|mail app|email handler|' + Object.keys(MAILTO_HANDLERS).join('|'),
      (v) => MAILTO_HANDLERS[v].name
    ),
    choice(
      'externalLinksSpaceId',
      'Open Links From Other Apps In',
      [null, ...s.spaces.map((sp) => sp.id)],
      'external links profile|external links|default profile',
      (v) => s.spaces.find((sp) => sp.id === v)?.name ?? 'Current Profile'
    ),
    choice(
      'cmdClickLink',
      'Modified Link Clicks',
      ['background', 'foreground', 'new-path'],
      'cmd click|command click|ctrl click|middle click link|open link in background|link opening behavior',
      (v) => ({ background: 'Background branch', foreground: 'Open and switch to it', 'new-path': 'New Path' })[v]
    ),
    choice(
      'sameSiteLinks',
      'Links Within a Website',
      ['branch', 'replace'],
      'same site links|same-site links|link behavior',
      (v) => (v === 'branch' ? 'Add to Path' : 'Stay on same page')
    ),
    choice(
      'defaultCloseMode',
      'Closing a Page With Children',
      ['page', 'branch'],
      'default close mode|closing behavior|close whole branch|promote oldest child',
      (v) => (v === 'page' ? 'Promote oldest child' : 'Close whole branch')
    ),
    choice(
      'middleClickRow',
      'Middle-Click a Sidebar Row',
      ['unload', 'close', 'none'],
      'middle click|middle click behavior',
      (v) => ({ unload: 'Unload page', close: 'Close page', none: 'Do nothing' })[v]
    ),
    choice(
      'sidebarWidth',
      'Sidebar Width',
      [SIDEBAR_MIN, 260, 280, 320, 360, SIDEBAR_MAX],
      'resize sidebar',
      (v) => v + ' px'
    ),
    toggle('peekSidebar', 'sidebar peek|hover sidebar|show hidden sidebar on hover'),
    choice('newPathPosition', 'New Path Position', ['top', 'bottom'], 'tab position|new paths appear at'),
    choice(
      'autoFoldMode',
      'Auto-Fold Paths',
      ['never', 'older', 'inactive'],
      'collapse inactive|auto-collapse paths|auto collapse paths',
      (v) => ({ never: 'Never', older: 'Older than today', inactive: 'Inactive Paths' })[v]
    ),
    choice('spaceSpacing', 'Space Spacing', ['compact', 'comfortable', 'spacious'], 'density|space separation'),
    choice('pathIcons', 'Path Icons', ['letters', 'favicons'], 'favicons|paths show|letters'),
    toggle('roomierPaths'),
    toggle('highContrastText', 'contrast'),
    toggle('reduceMotion', 'reduce motion|reduced motion'),
    toggle('askWhereToSave', 'download prompts|ask where to save each file'),
    toggle('showSpaceCounts', 'show path count when collapsed'),
    toggle('automaticUpdates', 'automatic updates|background updates|install on quit'),
    toggle('pageCard', 'the page as a card|rounded corners'),
    toggle('forceDarkPages', 'darken pages that stay light'),
    toggle('autoOpenDownloads', 'open downloads list automatically'),
    toggle('pictureInPicture', 'picture in picture|pip|floating video'),
    toggle(
      'floatingVideo',
      'auto picture in picture|automatic picture in picture|auto picture-in-picture|automatic picture-in-picture|' +
        'auto pip|automatic pip|auto floating video|automatically float video|open picture in picture automatically'
    ),
    toggle('floatingVideoOverApps', 'show video over other apps|hide floating video|hide picture in picture|hide pip'),
    toggle('searchSuggestions', 'suggestions from your search engine'),
    toggle('confirmQuit'),
    toggle('alwaysShowDownloadsButton'),
    toggle('snappySpaces'),
    toggle('newPathInActiveFolder', 'new paths in current folder'),
    toggle('newPathInActiveSpace'),
    toggle('singleOpenSpace', 'single open space'),
    toggle('shiftClickPeek', 'shift click peek'),
    toggle('showCmdHint'),
    toggle('restoreScroll', 'restore scroll'),
    toggle('returnTakesTopSuggestion'),
    toggle('reuseExistingPath', 'reuse existing path'),
    toggle('doubleEscFullscreen', 'double escape fullscreen'),
    toggle('swipeNavigation', 'swipe navigation'),
    toggle('swipeSpaces', 'swipe profiles'),
    ...Object.entries(SETTINGS_LINKS).map(([id, { section, group, label, aliases, row }]) => {
      const terms = [aliases, row, group].join('|')
      return action(id, label, IconSettings, () => api.openSettings(section, { group, row }), {
        group: 'Settings',
        detail: 'Open ' + titleCase(section) + ' settings',
        aliases: terms,
        score: direction ? matchScore(settingQuery, label, terms) : undefined
      })
    }),
    ...(Object.keys(sections) as SettingsSection[]).map((key) =>
      action(
        'settings:' + key,
        key === 'about'
          ? 'About Cooper'
          : key === 'shortcuts'
            ? 'Keyboard Shortcuts'
            : key === 'whatsnew'
              ? 'What’s New'
              : titleCase(key) + ' Settings',
        IconSettings,
        () => api.openSettings(key),
        { aliases: sections[key], group: 'Settings' }
      )
    )
  ]
  const dup = duplicateCandidates(s)
  const video = s.mediaSessions.find((m) => m.floating || (m.isActiveTab && m.hasVideo))
  const commands: Row[] = [
    action('newPath', 'New Path', IconPlus, () => api.newPath(), { aliases: 'new tab|create tab|create path' }),
    createItem('section'),
    createItem('folder'),
    form(
      'window',
      'New Window',
      IconWindow,
      'Web address or search',
      (input) => task({ type: 'window', input }),
      '',
      'Open in New Window'
    ),
    menu('switchSpace', 'Switch Space…', IconStack2, (v) => destinations('section', v), {
      aliases: 'go to space|spaces'
    }),
    menu('folder', 'Jump to Folder…', IconFolderSolid, (v) => destinations('folder', v)),
    menu('paths', 'Jump to Path…', IconPath, (v) => [
      ...pick(pathRows(), v),
      action('newPath', 'New Path', IconPlus, () => api.newPath())
    ]),
    ...(profiles.length
      ? [
          menu('switchProfile', 'Switch Profile…', IconUser, (v) =>
            pick(
              profiles.map((p) => action(p.id, p.name, IconUser, () => api.switchSpace(p.id), { hue: p.hue })),
              v
            )
          )
        ]
      : []),
    action('newProfile', 'New Profile', IconUser, () => api.createSpace()),
    ...(s.canUndoClose
      ? [
          action('reopenClosed', 'Reopen Closed Page or Path', IconArrowBackUp, () => api.undoClose(), {
            aliases: 'undo close|restore closed path|reopen closed branch|reopen closed tab'
          })
        ]
      : []),
    action('downloads', 'Downloads', IconCircleArrowDown, () => api.openDownloads(), { aliases: 'open downloads' }),
    action(
      'toggleSidebar',
      (s.sidebarVisible ? 'Hide' : 'Show') + ' Sidebar',
      IconLayoutSidebarSolid,
      () => api.toggleSidebar(),
      { aliases: 'toggle sidebar' }
    ),
    action(
      'fullscreen',
      (c.fullscreen ? 'Exit' : 'Enter') + ' Full Screen',
      IconMaximize,
      () => task({ type: 'fullscreen' }),
      { aliases: 'fullscreen' }
    ),
    ...(s.agentAccessEnabled || s.agentTabs?.length
      ? [
          action('stopAgent', 'Stop Agent', IconX, () => api.stopAgent(), {
            aliases: 'revoke agent access|close agent tabs'
          })
        ]
      : []),
    ...(s.canGoBack ? [action('back', 'Back', IconArrowBackUp, () => api.back())] : []),
    ...(s.canGoForward ? [action('forward', 'Forward', IconArrowRight, () => api.forward())] : []),
    ...(video && prefs.pictureInPicture
      ? [
          action(
            'toggleFloatingVideo',
            video.floating ? 'Exit Floating Video' : 'Floating Video',
            IconPlayerPlay,
            () => api.toggleFloatingVideo(),
            { aliases: 'float current video|toggle pip player' }
          )
        ]
      : []),
    ...(current || pin
      ? [
          action('find', 'Find in Page', IconSearch, () => api.openFind()),
          action('zoomIn', 'Zoom In', IconZoomIn, () => api.zoom(1)),
          action('zoomOut', 'Zoom Out', IconZoomOut, () => api.zoom(-1)),
          action('zoomReset', 'Actual Size', IconZoomIn, () => api.zoom(0), { aliases: 'reset zoom' })
        ]
      : []),
    ...active,
    action('clipboard', 'Open Clipboard URL', IconClipboard, () => task({ type: 'clipboard' })),
    action('searchClipboard', 'Search Clipboard', IconClipboard, () => task({ type: 'searchClipboard' })),
    ...(s.paths.some((p) => p !== currentPath && p.nodes.some((n) => s.liveNodeIds.includes(n.id)))
      ? [action('unloadOthers', 'Unload Other Paths', IconMoon, () => task({ type: 'unloadOthers' }))]
      : []),
    ...(dup.length
      ? [
          menu(
            'duplicates',
            'Close Duplicate Pages…',
            IconX,
            () => [
              row('cancel', 'Cancel', IconArrowBackUp, c.back),
              action(
                'confirm',
                'Close ' + count(dup.length, 'duplicate'),
                IconX,
                async () => {
                  const latest = await api.ready()
                  const fresh = duplicates(latest.paths, latest.currentNodeId)
                  const ids = dup.filter((d) => fresh.some((n) => n.id === d.id && n.url === d.url)).map((d) => d.id)
                  if (ids.length) await api.closeSelection(ids)
                },
                { danger: true }
              ),
              ...dup.map((n) =>
                action(n.id, n.title || n.url, IconWorld, () => api.openResult(n.id, false), {
                  detail: n.url,
                  group: 'Pages to close'
                })
              )
            ],
            { detail: count(dup.length), danger: true }
          )
        ]
      : []),
    action('updates', 'Check for Updates', IconRefresh, async () => {
      await api.openSettings('about')
      await api.checkForUpdates()
    }),
    ...c.extensions.map(({ id, name, icon }) => {
      const label = name.trim() || 'Unnamed extension'
      return action('extension:' + id, label, IconPuzzle, () => task({ type: 'activate-extension', id }), {
        group: 'Extensions',
        favicon: icon,
        detail: 'Extension',
        aliases: 'open ' + label + '|extensions'
      })
    }),
    ...settings
  ]
  for (const cmd of commands) {
    cmd.command = true
    cmd.group ??= 'Actions'
    cmd.actions = () => [
      ...(!cmd.danger
        ? [
            row(
              'favorite',
              memory.favorites.includes(cmd.id) ? 'Remove from Favorites' : 'Add to Favorites',
              IconStar,
              () => {
                c.favorite(cmd.id)
                c.back()
              }
            )
          ]
        : []),
      ...(cmd.shortcut
        ? [
            row('record', 'Assign Keyboard Shortcut…', IconKeyboard, () =>
              push({ title: cmd.name, record: cmd.shortcut, placeholder: 'Press a shortcut', rows: () => [] })
            )
          ]
        : [])
    ]
  }
  if (prefix === '@' || prefix === '#') return destinations(prefix === '@' ? 'section' : 'folder', q)
  if (prefix === '/') {
    const matches = ranked(settings, q, memory)
    return matches.length ? matches : [settings[0]]
  }
  const pages = hits.map((h, i) => {
    const p = s.paths.find((path) => path.id === h.pathId)
    const n = p?.nodes.find((node) => node.id === h.nodeId)
    const zone = s.sections.find((sec) => sec.id === (p?.sectionId || (p?.folderId && folderParents.get(p.folderId))))
    const name = h.title || siteLabel(h.url) || h.url
    return action(
      h.nodeId,
      name,
      h.source === 'history' ? IconHistory : IconWorld,
      () => api.openResult(h.nodeId, false),
      {
        url: h.url,
        favicon: h.favicon,
        group: q ? 'Pages' : 'Recent',
        detail:
          h.source === 'history'
            ? 'History'
            : h.spaceId !== s.activeSpaceId
              ? h.spaceName
              : zone?.name || siteLabel(h.url),
        score:
          (name.toLowerCase() === q.toLowerCase() ? 99 : name.toLowerCase().startsWith(q.toLowerCase()) ? 88 : 72) -
          i / 10,
        actions: () => (p && n ? nodeActions(n, p) : copyRows(h.url, name))
      }
    )
  })
  if (!text) {
    const favorites = memory.favorites.flatMap((id) =>
      commands.filter((r) => r.id === id && !r.danger).map((r) => ({ ...r, group: 'Favorites' }))
    )
    const quick = ranked(
      commands.filter(
        (r) =>
          !r.danger &&
          !memory.favorites.includes(r.id) &&
          (['newPath', 'reopenClosed', 'settings', 'newSpace'].includes(r.id) || memory.uses[r.id])
      ),
      '',
      memory
    )
      .slice(0, 3)
      .map((r) => ({ ...r, group: 'Quick actions' }))
    return [...favorites, ...pages.slice(0, 4), ...quick, ...pages.slice(4).map((r) => ({ ...r, group: 'Earlier' }))]
  }
  const matches = ranked(commands, q, memory)
  if (create) {
    const kind = create[1].toLowerCase(),
      arg = create[2]
    if (kind === 'folder' || kind === 'space' || kind === 'workspace')
      matches.unshift({ ...createItem(kind === 'folder' ? 'folder' : 'section', arg), score: 125 })
    else if (kind !== 'branch' || (current && !pin))
      matches.unshift({
        ...action(
          'createInput',
          kind === 'branch' ? 'Branch to “' + arg + '”' : 'Open “' + arg + '” in New Path',
          IconPlus,
          () => (kind === 'branch' ? task({ type: 'branch', id: current!.id, input: arg }) : api.openInput(arg))
        ),
        score: 125
      })
  }
  if (prefix === '>') {
    if (matches.length) return grouped(matches)
    const near = ranked(commands, q.slice(0, 2), memory).filter((r) => !r.danger)
    return (near.length ? near : ranked(commands, '', memory).filter((r) => !r.danger))
      .slice(0, 5)
      .map((r) => ({ ...r, group: near.length ? 'Suggestions' : 'Available commands' }))
  }
  const web = action(
    'web',
    shortcut
      ? 'Search ' + shortcut.shortcut.name + ' for “' + shortcut.query + '”'
      : address
        ? 'Open ' + text
        : 'Search the web for “' + text + '”',
    IconSearch,
    () => api.openInput(text),
    { detail: 'New Path', score: address || shortcut ? 150 : 10 }
  )
  if (shortcut || address) return [web, ...pages]
  const entities = [...destinations('section', q), ...destinations('folder', q)].filter((r) => r.group)
  const results: Row[] = [...matches, ...pages, ...entities, ...ranked([...pathRows(), ...pinRows()], q, memory), web]
  if (
    !create &&
    q.length > 1 &&
    q.length < 50 &&
    !matches.length &&
    !s.sections.some((i) => i.name.toLowerCase() === q.toLowerCase())
  )
    results.push({ ...createItem('section', q), score: 1 })
  return grouped(results.sort((a, b) => (b.score ?? 0) - (a.score ?? 0)))
}
