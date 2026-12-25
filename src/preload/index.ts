import { contextBridge, ipcRenderer } from 'electron'
import { injectBrowserAction } from 'electron-chrome-extensions/browser-action'
import type { CooperApi, Snapshot, UiCommand } from '../shared/types'

const call =
  (name: string) =>
  (...args: unknown[]) =>
    ipcRenderer.invoke('cooper', name, ...args)

const commandListeners = new Set<(c: UiCommand) => void>()
const pendingCommands: UiCommand[] = []
let commandFlushQueued = false
ipcRenderer.on('command', (_: unknown, c: UiCommand) => {
  if (commandListeners.size === 0) {
    pendingCommands.push(c)
    return
  }
  for (const cb of commandListeners) cb(c)
})

const api: CooperApi = {
  platform: process.platform,
  newPath: call('newPath'),
  submitPath: call('submitPath'),
  selectNode: call('selectNode'),
  navigateNode: call('navigateNode'),
  closeNode: call('closeNode'),
  hoverPage: call('hoverPage'),
  unloadNode: call('unloadNode'),
  moveNode: call('moveNode'),
  reorderPath: call('reorderPath'),
  placePath: call('placePath'),
  createFolder: call('createFolder'),
  newPathInFolder: call('newPathInFolder'),
  newPathAfter: call('newPathAfter'),
  newTopPath: call('newTopPath'),
  renameFolder: call('renameFolder'),
  setFolderIcon: call('setFolderIcon'),
  toggleFolder: call('toggleFolder'),
  movePathToFolder: call('movePathToFolder'),
  reorderFolder: call('reorderFolder'),
  placeFolder: call('placeFolder'),
  moveFolder: call('moveFolder'),
  saveFolderDomains: call('saveFolderDomains'),
  undoFiling: call('undoFiling'),
  undoAgentBatch: call('undoAgentBatch') as CooperApi['undoAgentBatch'],
  folderMenu: call('folderMenu'),
  createSection: call('createSection'),
  listSections: call('listSections') as CooperApi['listSections'],
  newPathInSection: call('newPathInSection'),
  renameSection: call('renameSection'),
  setSectionIcon: call('setSectionIcon'),
  toggleSection: call('toggleSection'),
  placeSection: call('placeSection'),
  moveSection: call('moveSection'),
  ungroupSection: call('ungroupSection'),
  deleteSection: call('deleteSection'),
  undoSection: call('undoSection') as CooperApi['undoSection'],
  sectionMenu: call('sectionMenu'),
  pinNode: call('pinNode'),
  pinUrl: call('pinUrl'),
  selectPin: call('selectPin'),
  resetPin: call('resetPin'),
  setPinUrl: call('setPinUrl'),
  navigatePin: call('navigatePin'),
  renamePin: call('renamePin'),
  reloadPin: call('reloadPin'),
  hoverPin: call('hoverPin'),
  unloadPin: call('unloadPin'),
  toggleMutePin: call('toggleMutePin'),
  unpin: call('unpin'),
  reorderPin: call('reorderPin'),
  movePin: call('movePin'),
  pinMenu: call('pinMenu'),
  closePath: call('closePath'),
  closeSelection: call('closeSelection'),
  renamePath: call('renamePath'),
  togglePath: call('togglePath'),
  back: call('back'),
  forward: call('forward'),
  reload: call('reload'),
  reloadNode: call('reloadNode'),
  toggleMute: call('toggleMute'),
  undoClose: call('undoClose'),
  toggleSidebar: call('toggleSidebar'),
  switchSpace: call('switchSpace'),
  createSpace: call('createSpace'),
  renameSpace: call('renameSpace'),
  spaceMenu: call('spaceMenu'),
  nodeMenu: call('nodeMenu'),
  selectionMenu: call('selectionMenu'),
  choosePathMenu: (request, id) => ipcRenderer.send('path-menu-choice', request, id),
  chooseAutofill: (request, id) => ipcRenderer.send('cooper:autofill-choose', request, id),
  tlsErrorAction: (action) => ipcRenderer.send('cooper:tls-error-action', action),
  pathMenu: call('pathMenu'),
  extensionMenu: call('extensionMenu'),
  extensionIconKey: call('extensionIconKey'),
  appMenu: call('appMenu'),
  movePath: call('movePath'),
  setSpaceIsolated: call('setSpaceIsolated'),
  setSpaceColor: call('setSpaceColor'),
  deleteSpace: call('deleteSpace'),
  reportFolded: call('reportFolded'),
  paletteTask: call('paletteTask'),
  paletteContext: call('paletteContext'),
  openPalette: call('openPalette'),
  cyclePointer: (session, action, value) => ipcRenderer.send('cooper:cycle-pointer', session, action, value),
  closePalette: call('closePalette'),
  search: call('search') as CooperApi['search'],
  openResult: call('openResult'),
  openInput: call('openInput'),
  find: call('find'),
  closeFind: call('closeFind'),
  openFind: call('openFind'),
  zoom: call('zoom'),
  openDownload: call('openDownload'),
  revealDownload: call('revealDownload'),
  clearDownload: call('clearDownload'),
  clearAllDownloads: call('clearAllDownloads'),
  openDownloadsFolder: call('openDownloadsFolder'),
  openDownloads: call('openDownloads'),
  closeDownloads: call('closeDownloads'),
  workspaceHistory: (...args) => ipcRenderer.invoke('cooper:workspace-history', ...args),
  agentSessions: () => ipcRenderer.invoke('cooper:agent-sessions'),
  agentActivity: () => ipcRenderer.invoke('cooper:agent-activity'),
  agentProviders: () => ipcRenderer.invoke('cooper:agent-providers'),
  agentConnect: (id, connect) => ipcRenderer.invoke('cooper:agent-connect', id, connect),
  agentPreview: action => ipcRenderer.invoke('cooper:agent-preview', action),
  agentAccess: (action, expected) => ipcRenderer.invoke('cooper:agent-access', action, expected),
  watchAgentTab: tabId => ipcRenderer.invoke('cooper:agent-watch', tabId),
  stopAgent: clientId => ipcRenderer.invoke('cooper:agent-stop', clientId),
  getSettings: call('getSettings') as CooperApi['getSettings'],
  updateSettings: call('updateSettings') as CooperApi['updateSettings'],
  markWhatsNewSeen: call('markWhatsNewSeen'),
  chooseDownloadsDir: call('chooseDownloadsDir') as CooperApi['chooseDownloadsDir'],
  openSettings: call('openSettings'),
  closeSettings: call('closeSettings'),
  openWelcome: call('openWelcome'),
  closeWelcome: call('closeWelcome'),
  detectBrowsers: call('detectBrowsers') as CooperApi['detectBrowsers'],
  importFromBrowser: call('importFromBrowser') as CooperApi['importFromBrowser'],
  importFromFile: call('importFromFile') as CooperApi['importFromFile'],
  undoImport: call('undoImport') as CooperApi['undoImport'],
  lastImport: call('lastImport') as CooperApi['lastImport'],
  undoLastImport: call('undoLastImport') as CooperApi['undoLastImport'],
  openExtensionStoreUrls: call('openExtensionStoreUrls'),
  setRecordingShortcut: call('setRecordingShortcut'),
  getAppInfo: call('getAppInfo') as CooperApi['getAppInfo'],
  retryUpdatesWhenOnline: call('retryUpdatesWhenOnline') as CooperApi['retryUpdatesWhenOnline'],
  checkForUpdates: call('checkForUpdates') as CooperApi['checkForUpdates'],
  installUpdate: call('installUpdate'),
  updateFilters: call('updateFilters') as CooperApi['updateFilters'],
  getPrivacyStats: call('getPrivacyStats') as CooperApi['getPrivacyStats'],
  setDefaultBrowser: call('setDefaultBrowser') as CooperApi['setDefaultBrowser'],
  openDefaultBrowserSettings: call('openDefaultBrowserSettings') as CooperApi['openDefaultBrowserSettings'],
  clearBrowsingData: call('clearBrowsingData'),
  exportHistory: call('exportHistory') as CooperApi['exportHistory'],
  clearHistory: call('clearHistory'),
  setSitePermission: call('setSitePermission') as CooperApi['setSitePermission'],
  forgetSitePermissions: call('forgetSitePermissions') as CooperApi['forgetSitePermissions'],
  getPasswordVaultStatus: call('getPasswordVaultStatus') as CooperApi['getPasswordVaultStatus'],
  unlockPasswords: call('unlockPasswords') as CooperApi['unlockPasswords'],
  lockPasswords: call('lockPasswords'),
  passwordActivity: call('passwordActivity') as CooperApi['passwordActivity'],
  passwordPrompt: call('passwordPrompt') as CooperApi['passwordPrompt'],
  passwordPromptHeight: call('passwordPromptHeight') as CooperApi['passwordPromptHeight'],
  answerPasswordPrompt: call('answerPasswordPrompt') as CooperApi['answerPasswordPrompt'],
  changePasswordEntry: call('changePasswordEntry') as CooperApi['changePasswordEntry'],
  passwordBackup: call('passwordBackup') as CooperApi['passwordBackup'],
  revealPassword: call('revealPassword') as CooperApi['revealPassword'],
  copyPassword: call('copyPassword') as CooperApi['copyPassword'],
  savePassword: call('savePassword') as CooperApi['savePassword'],
  deletePassword: call('deletePassword') as CooperApi['deletePassword'],
  importPasswordsCsv: call('importPasswordsCsv') as CooperApi['importPasswordsCsv'],
  exportPasswordsCsv: call('exportPasswordsCsv') as CooperApi['exportPasswordsCsv'],
  generatePassword: call('generatePassword') as CooperApi['generatePassword'],
  openApplePasswords: call('openApplePasswords'),
  openDataFolder: call('openDataFolder'),
  listExtensions: call('listExtensions') as CooperApi['listExtensions'],
  loadUnpackedExtension: call('loadUnpackedExtension') as CooperApi['loadUnpackedExtension'],
  reloadExtension: call('reloadExtension') as CooperApi['reloadExtension'],
  revealExtension: call('revealExtension'),
  removeExtension: call('removeExtension') as CooperApi['removeExtension'],
  openWebStore: call('openWebStore'),
  openAboutLink: call('openAboutLink'),
  setSidebarWidth: call('setSidebarWidth'),
  endSidebarResize: call('endSidebarResize'),
  resizeLive: (x: number) => ipcRenderer.send('cooper:resize', x),
  resizeTip: (y: number | null) => ipcRenderer.send('cooper:tip', y),
  rowCard: (row, now) => ipcRenderer.send('cooper:row-card', row, now),
  rowCardHover: (over) => ipcRenderer.send('cooper:row-card-hover', over),
  rowCardAct: (act) => ipcRenderer.send('cooper:row-card-act', act),
  peekSidebar: call('peekSidebar'),
  pointerInPeek: call('pointerInPeek'),
  suggest: call('suggest'),
  setWindowColor: call('setWindowColor'),
  windowControl: call('windowControl'),
  peekBackdrop: call('peekBackdrop'),
  raisePeek: call('raisePeek'),
  peekWindowButtons: call('peekWindowButtons'),
  closeLinkPeek: call('closeLinkPeek'),
  expandLinkPeek: call('expandLinkPeek'),
  linkPeekSettled: call('linkPeekSettled'),
  linkPeekBack: call('linkPeekBack'),
  linkPeekForward: call('linkPeekForward'),
  linkPeekReload: call('linkPeekReload'),
  linkPeekCopy: call('linkPeekCopy'),
  mediaControl: call('mediaControl'),
  toggleFloatingVideo: call('toggleFloatingVideo'),
  pipAction: call('pipAction'),
  pipDrag: (phase: 'start' | 'move' | 'end' | 'cancel', vx?: number, vy?: number) =>
    ipcRenderer.send('cooper:pip-drag', phase, vx, vy),
  ready: call('ready') as () => Promise<Snapshot>,
  onSidebarState(cb) {
    const fn = (_: unknown, update: Parameters<typeof cb>[0]) => cb(update)
    ipcRenderer.on('sidebar-state', fn)
    ipcRenderer.send('cooper:sidebar-subscribe')
    return () => ipcRenderer.off('sidebar-state', fn)
  },
  onState(cb) {
    const fn = (_: unknown, s: Snapshot) => cb(s)
    ipcRenderer.on('state', fn)
    return () => ipcRenderer.off('state', fn)
  },
  onCommand(cb) {
    commandListeners.add(cb)
    if (pendingCommands.length > 0 && !commandFlushQueued) {
      commandFlushQueued = true
      queueMicrotask(() => {
        commandFlushQueued = false
        if (commandListeners.size === 0) return
        const queued = pendingCommands.splice(0)
        for (const c of queued) {
          for (const listener of commandListeners) listener(c)
        }
      })
    }
    return () => {
      commandListeners.delete(cb)
    }
  }
}

contextBridge.exposeInMainWorld('cooper', api)

// window.browserAction (run an extension, read its icon) for the sidebar's Extensions popover.
if (!location.hash) injectBrowserAction()

// Extensions' content scripts match any http page, and in development the UI
// is one (localhost). Their injected layers (a password manager's autofill
// root, fixed over everything) can swallow clicks in the palette and sidebar.
// Our pages only ever put #root and plain portals at the top level, so remove
// any custom element an extension adds there.
if (location.protocol === 'http:') {
  const foreign = (n: Node): n is Element => n instanceof Element && n.tagName.includes('-')
  const sweep = (parent: Element | null) => parent && [...parent.children].filter(foreign).forEach((e) => e.remove())
  const watch = () => {
    sweep(document.documentElement)
    sweep(document.body)
    new MutationObserver((records) => {
      for (const r of records) r.addedNodes.forEach((n) => foreign(n) && n.remove())
    }).observe(document.documentElement, { childList: true })
    if (document.body) {
      new MutationObserver((records) => {
        for (const r of records) r.addedNodes.forEach((n) => foreign(n) && n.remove())
      }).observe(document.body, { childList: true })
    }
  }
  if (document.body) watch()
  else document.addEventListener('DOMContentLoaded', watch, { once: true })
}
