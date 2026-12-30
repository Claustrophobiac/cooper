import { WorkspacePlans, formatPlanDetail, recoverLayout, summarizePlanToast } from './agents/plans'
import { listenForAgents } from './agents/server'
import { AgentBrowser } from './agents/browser'
import { originOfHttpUrl } from './agents/devtools'
import { AgentCoordinator } from './agents/sessions'
import {
  connectProvider,
  disconnectProvider,
  ensureAgentLauncher,
  formatManualSetup,
  listProviderStatuses,
  type AgentLauncher,
  type AgentProviderId
} from './agents/connect'
import { extractLocalHtmlTargets } from './local-files'
import { checkpoint, restoreCopy } from './agents/checkpoints'
import { inspectWorkspace, searchWorkspace, findDuplicates, findInactive } from './agents/workspace'
import { isBrowserRequest } from '../shared/agent-protocol'
import cooperAgentSkill from '../../docs/skills/cooper/SKILL.md?raw'
import {
  app,
  BaseWindow,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  powerMonitor,
  net,
  shell,
  screen,
  session,
  systemPreferences,
  webContents,
  WebContentsView,
  type WebContents
} from 'electron'
import { isDeepStrictEqual } from 'node:util'
import { budget, eligible, hoverOnly, rankedPins, speculative, weight, type PinUsage } from './pin-preload'
import { PinActivity } from './pin-activity'
import { evictionBatch, pressureLevel, sleepyPin, type Pressure, type Candidate } from './memory'
import { insertionIndex, VIEW_LAYER } from './view-stack'
import {
  HARDENED_POPUP_WINDOW_OPTIONS,
  isAllowedPageNavigation,
  isAllowedWindowOpenUrl,
  isExternalAppScheme,
  isHttpUrl,
  sanitizeUiImageUrl
} from './url-policy'
import { buildTlsErrorPayload } from './tls-error-page'
import { formatPopupWindowTitle, fullscreenNoticeHost } from './popup-title'
import { permissionKeyInvolvesOrigin } from '../shared/permission-keys'
import {
  buildAutofillMenu,
  computeAutofillBounds,
  parseAutofillOpenRequest,
  type AutofillAction,
  type AutofillOpenRequest
} from './autofill-overlay'
import { createSpentSwipe, SWIPE_GO, swipeCoast, swipeThrow, swipeTravel, type SwipeStep } from './swipe-gesture'
import {
  initialWinControlsState,
  stepWinControls,
  WIN_CONTROLS_POLL_MS,
  winControlsBounds,
  type WinControlsState
} from './win-controls'
import { cacheableDocument, captureRequested, editing, forgetDocument, objectToClose, setEditing, submittedUrls, uploading } from './page-activity'
import roman from '@fontsource-variable/newsreader/files/newsreader-latin-standard-normal.woff2?asset'
import italic from '@fontsource-variable/newsreader/files/newsreader-latin-standard-italic.woff2?asset'
import extended from '@fontsource-variable/newsreader/files/newsreader-latin-ext-standard-normal.woff2?asset'
import extendedItalic from '@fontsource-variable/newsreader/files/newsreader-latin-ext-standard-italic.woff2?asset'
import { readerStyle } from '../shared/reader'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  checkIsDefaultBrowser,
  openSystemDefaultBrowserSettings,
  requestSetDefaultBrowser,
  type DefaultBrowserDeps
} from './default-browser'
import {
  DEFAULT_SETTINGS,
  linkHost,
  normalizeSettings,
  SEARCH_ENGINES,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
  SIDEBAR_TOGGLE_MS,
  type AppIcon,
  type Colorway,
  type PermissionDecision,
  type SearchEngineId,
  type Settings,
  type SitePermissionKind
} from '../shared/settings'
import { PALETTE_COMMANDS, eventToAccelerator, resolveShortcut, shortcutHint, type ShortcutId } from '../shared/shortcuts'
import type {
  AppInfo,
  ClearDataScope,
  CloseMode,
  DefaultBrowserResult,
  DetectedBrowserProfile,
  FloatingVideoState,
  PipSnapshot,
  ImportedHistoryItem,
  ImportRecord,
  ImportRequest,
  ImportResult,
  ItemRef,
  LinkHintKind,
  LinkPeekState,
  LinkPeekStep,
  MediaControlAction,
  MediaSourceKind,
  PeekBackdrop,
  PlacePos,
  PasswordVaultStatus,
  VaultChange,
  PrivacyStats,
  SavedPasswordSummary,
  SavePasswordInput,
  SectionSummary,
  SettingsSection,
  SettingsTarget,
  SiteControlsState,
  Snapshot,
  Suggestions,
  PathMenuItem,
  PathNode,
  UnpinPlace,
  UiCommand,
  WelcomeMode,
  AboutLink
} from '../shared/types'
import { searchSuggestions } from './suggest'
import { extractExternalUrls, resolveInput as resolveRaw, resolveMailto, siteLabel } from '../shared/url'
import { MailAccounts, mailbox } from './mail-accounts'
import { LINK_PEEK_FALLBACK_MS, peekRect } from './peek-frame'
import { signInControl, hasSignIn, layoutSignIns, popupPolicy, signInLayer, signInPage, inboxTarget } from './sign-in-popup'
import { decideNavigation, isAuthUrl, siteOf } from './detour'
import { branchLink, linkMode, modClickStays, relatedPage, safeHistory, videoTransition } from './navigation'
import { AdBlock } from './adblock'
import { Downloads } from './downloads'
import { Extensions } from './extensions'
import { hasUnseenChangelog, LATEST_CHANGELOG_VERSION } from '../shared/changelog'
import { buildPageMenu, extensionNodesToCommands, type ContextCommand, type MediaMenuAction } from './page-menu'
import { MediaTracker, type MediaTabContext } from './media'
import {
  PIP_MAX_HEIGHT,
  PIP_MAX_WIDTH,
  PIP_MIN_HEIGHT,
  PIP_MIN_WIDTH,
  PipDismissalTracker,
  clampAspectRatio,
  computeAspectAdjustedBounds,
  computePipBounds,
  decideOnTabChange,
  enterPipInWebContents,
  exitPipInWebContents,
  samePipTarget,
  settlePipPosition,
  shouldAutoFloatVideo,
  shouldAutoReturnOnWindowFocus,
  waitForPipFrame,
  type PipBounds,
  type PipTarget,
  type PipTrigger,
  type RememberedPipRect
} from './pip'
import { minimumSize, restoreWindowState } from './window-state'
import { peekPage } from './peek'
import { PasswordVault } from './passwords'
import { browserIdentity } from './ua'
import { siteOrigin, type Exception } from './compatibility'
import { PrivacyManager } from './privacy'
import { buildProxyConfig, formatHistoryHtml, formatHistoryJson } from './privacy-rules'
import { PageFrame } from './page-frame'
import { cubicBezier, easeOut, tween, type Tween } from './tween'
import {
  detectInstalledBrowsers,
  extractBrowserProfile,
  MAX_TOTAL_BOOKMARK_PATHS,
  parseCooperHistoryJson,
  parseNetscapeBookmarksHtml,
  readSafariBookmarksPlist,
  type BrowserImportPayload
} from './importer'
import { historyUrlFromHitId, searchNodes } from './search'
import { Store } from './store'
import { PagePictures } from './page-pictures'
import { cardsThatFit, RecentTabs, tabProfile, type TabCycle } from './tab-cycle'
import { SPACE_HUES, PathEngine, type TabRef } from './paths'
import { SidebarStream } from '../shared/sidebar-state'
import { windowColor } from '../shared/tint'
import { SPACE_VIVID_MAX, SPACE_VIVID_MIN } from '../shared/types'
import stableMacIcon from './assets/cooper.png?asset'
import betaMacIcon from './assets/cooper-beta.png?asset'
import devMacIcon from './assets/cooper-dev.png?asset'
import devDockIcon from './assets/cooper-dev-dock.png?asset'
import stableWinIcon from './assets/cooper-win.png?asset'
import betaWinIcon from './assets/cooper-beta-win.png?asset'
import devWinIcon from './assets/cooper-dev-win.png?asset'
import chromeIcon from './assets/cooper-chrome.png?asset'
import chromeDockIcon from './assets/cooper-chrome-dock.png?asset'
import liquidIcon from './assets/cooper-liquid.png?asset'
import liquidDockIcon from './assets/cooper-liquid-dock.png?asset'
import { profileName, requestProfile, switchReply, switchTarget } from './profile-switch'
import { detectReleaseChannel, Updater } from './updater'
import { compareSemver } from './updater-logic'

const RELEASE_CHANNEL = detectReleaseChannel(app.isPackaged, app.getVersion(), app.name)

// Set both paths before the single-instance lock or any Chromium session starts.
const cooperWindowIcon =
  process.platform !== 'darwin'
    ? RELEASE_CHANNEL === 'stable'
      ? stableWinIcon
      : RELEASE_CHANNEL === 'beta'
        ? betaWinIcon
        : devWinIcon
    : RELEASE_CHANNEL === 'stable'
      ? stableMacIcon
      : RELEASE_CHANNEL === 'beta'
        ? betaMacIcon
        : devMacIcon
const cooperDevDockIcon = devDockIcon

function resolveWindowIcon(icon: AppIcon): string {
  if (icon === 'chrome') return chromeIcon
  if (icon === 'liquid') return liquidIcon
  return cooperWindowIcon
}

function applyAppIcon(icon: AppIcon, initial = false): void {
  if (IS_MAC) {
    if (icon === 'chrome') app.dock?.setIcon(chromeDockIcon)
    else if (icon === 'liquid') app.dock?.setIcon(liquidDockIcon)
    else if (!app.isPackaged) app.dock?.setIcon(cooperDevDockIcon)
    else if (!initial) app.dock?.setIcon(nativeImage.createEmpty())
    return
  }
  const next = resolveWindowIcon(icon)
  if (win && !win.isDestroyed()) win.setIcon(next)
  for (const bw of BrowserWindow.getAllWindows()) {
    if (!bw.isDestroyed()) bw.setIcon(next)
  }
}
const displayName = RELEASE_CHANNEL === 'beta' ? 'Cooper Beta' : profileName(RELEASE_CHANNEL)
// Electron also uses this name for Keychain and Linux secret storage.
app.setName(profileName(RELEASE_CHANNEL))
if (!app.commandLine.hasSwitch('user-data-dir')) {
  const profile = join(app.getPath('appData'), app.name)
  mkdirSync(profile, { recursive: true })
  app.setPath('userData', profile)
  app.setPath('sessionData', profile)
}
const gotSingleInstanceLock = requestProfile(app, RELEASE_CHANNEL)
// Electron exposes Chromium's FedCM Web API without implementing its dialog UI,
// causing federated sign-in prompts (e.g. Google Identity Services) to reject
// silently instead of falling back to standard OAuth popups.
{
  const disabled = app.commandLine
    .getSwitchValue('disable-features')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  if (!disabled.includes('FedCm')) {
    app.commandLine.appendSwitch('disable-features', [...disabled, 'FedCm'].join(','))
  }
}
if (process.platform === 'win32') {
  app.setAppUserModelId(
    RELEASE_CHANNEL === 'stable'
      ? 'com.cooper.browser'
      : RELEASE_CHANNEL === 'beta'
        ? 'com.cooper.browser.beta'
        : 'com.cooper.browser.dev'
  )
}

const IS_MAC = process.platform === 'darwin'
const IS_WIN = process.platform === 'win32'
const IS_LINUX = process.platform === 'linux'
const HAS_CAPTION_CONTROLS = IS_WIN || IS_LINUX
const PRIMARY_MOD_KEY = IS_MAC ? 'Meta' : 'Control'
const INSET = 4
/** Concentric with the outer window corners (frameless Windows/Linux use 4px). */
const PAGE_RADIUS = IS_MAC ? 10 : 4
const TRAFFIC_LIGHTS = { x: 16, y: 16 }
/** Chromium zoom levels are log base 1.2 of the factor; we step through these. */
const ZOOM_STEPS = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500]
/** A navigation this soon after a real click/keypress counts as the person's. */
const GESTURE_MS = 1000

let win: BaseWindow
let sidebar: WebContentsView
/** ⌘K palette: a transparent view stacked above the page when open. */
let palette: WebContentsView | null = null
let paletteOpen = false
/** ⌘F bar: a small transparent view over the page's top-right corner. */
let findBar: WebContentsView | null = null
let findOpen = false
/** ⌘, settings: a full-window transparent view, like the palette. */
let settingsView: WebContentsView | null = null
let tipView: WebContentsView | null = null
let rowCardView: WebContentsView | null = null
let swipeView: WebContentsView | null = null
let linkHintView: WebContentsView | null = null
let winControlsView: WebContentsView | null = null
let settingsOpen = false
/** Settings has a row in the sidebar, whether or not it's the page showing. */
let settingsRow = false
let welcomeView: WebContentsView | null = null
let welcomeOpen = false
let welcomeMode: WelcomeMode = 'welcome'
let importedHistoryCache: ImportedHistoryItem[] = []
let detectedBrowsersCache: DetectedBrowserProfile[] = []
interface ImportBatchUndo {
  label: string
  createdAt: number
  createdSpaceId: string | null
  sectionId: string | null
  pinIds: string[]
  folderIds?: string[]
  pathIds?: string[]
  passwordIds?: string[]
  historyBatchId: string
  addedShortcutKeywords: string[]
  prevSearchEngine: SearchEngineId | null
}
const importBatches = new Map<string, ImportBatchUndo>()
/** How many past imports stay undoable; older ones are forgotten. */
const MAX_IMPORT_BATCHES = 10

const updater = new Updater({
  channel: RELEASE_CHANNEL,
  currentVersion: app.getVersion(),
  onChange: (update) => {
    if (installingUpdate && update.status !== 'installing' && !appQuitting) {
      installingUpdate = false
      quitConfirmed = false
    }
    if (engine && !appQuitting) changed()
  },
  criticalFirstSeen: (version) => {
    const now = Date.now()
    if (storeClosed) return now
    const [pending, since] = (store.getMeta('criticalUpdate') ?? '').split(':')
    if (pending === version && Number(since) > 0 && Number(since) <= now) return Number(since)
    store.setMeta('criticalUpdate', version + ':' + now)
    return now
  },
  onBeforeInstall: () => {
    quitConfirmed = true
    installingUpdate = true
  },
  openExternal: (url) => {
    if (engine && win && !win.isDestroyed()) openInNewPath(url)
    else void shell.openExternal(url)
  },
  openPath: (filePath) => shell.openPath(filePath),
  downloadsDir: () => app.getPath('downloads')
})

/** Undo records live in the database, so an import stays undoable after a restart. */
function loadImportBatches(): void {
  importBatches.clear()
  try {
    const raw = JSON.parse(store.getMeta('importBatches') ?? '[]') as Array<ImportBatchUndo & { batchId: string }>
    for (const { batchId, ...batch } of raw) {
      if (typeof batchId === 'string' && Array.isArray(batch.pinIds)) importBatches.set(batchId, batch)
    }
  } catch {
    // A damaged record only costs the ability to undo old imports.
  }
}

function saveImportBatches(): void {
  const entries = [...importBatches.entries()].sort((a, b) => a[1].createdAt - b[1].createdAt)
  while (entries.length > MAX_IMPORT_BATCHES) importBatches.delete(entries.shift()![0])
  store.setMeta('importBatches', JSON.stringify(entries.map(([batchId, batch]) => ({ batchId, ...batch }))))
}

function latestImportBatch(): [string, ImportBatchUndo] | null {
  let latest: [string, ImportBatchUndo] | null = null
  for (const entry of importBatches) if (!latest || entry[1].createdAt > latest[1].createdAt) latest = entry
  return latest
}
let downloadsView: WebContentsView | null = null
let downloadsOpen = false
/** Downloads has a row in the sidebar, whether or not it's the page showing. */
let downloadsRow = false
/** Arc-style Shift+Click Peek: dimmed shell + floating rounded live page above it (scoped to pageRect). */
let linkPeekShell: WebContentsView | null = null
let linkPeekPage: WebContentsView | null = null
let linkPeekOpen = false
let linkPeekShellAttached = false
let linkPeekPhase: LinkPeekState['phase'] = 'open'
let linkPeekBackdrop: string | null = null
let linkPeekSnapshot: string | null = null
let linkPeekSeq = 0
let linkPeekTimer: ReturnType<typeof setTimeout> | null = null
// The step the shell renderer must ack next; the timer above is its fallback.
let linkPeekPending: { seq: number; step: LinkPeekStep; run: () => void } | null = null
// A peek page kept on screen until the shell's snapshot has painted over it.
let linkPeekDying: WebContentsView | null = null
let linkPeekUrl = ''
let linkPeekTitle = ''
let linkPeekFavicon: string | null = null
let linkPeekLoading = false
let linkPeekProgress = 0
let linkPeekParentNodeId: string | null = null
let shiftHeld = false
/** Floating video (Picture-in-Picture): always-on-top window hosting the live video tab + hover controls. */
let pipWin: BaseWindow | null = null
let pipOverlay: WebContentsView | null = null
let pipPlaceholderView: WebContentsView | null = null
let pipPlaceholderAttached = false
let pipSnapshot: PipSnapshot | null = null
let pipTarget: PipTarget | null = null
let pipTrigger: PipTrigger | null = null
let pipFrameId: number | null = null
let pipAspect = 16 / 9
let pipRemembered: RememberedPipRect | null = null
let pipSeq = 0
let pipBlurTimer: ReturnType<typeof setTimeout> | null = null
let pipResizing = false
let pipWarmed = false
/** Whether Cooper is the app in front. */
let appActive = true
let pipAnimTween: Tween | null = null
let pipClosing: { target: PipTarget; view: WebContentsView; frameId: number | null; finalize: () => void } | null = null
let pipRestorePending: { target: PipTarget; view: WebContentsView; frameId: number | null } | null = null
let pipRevealSeq = 0
let appQuitting = false
const pipDismissals = new PipDismissalTracker()
let engine: PathEngine
let store: Store
let accounts: MailAccounts
let settings: Settings
/** Newest What's New version the user has opened; '' = never. */
const changelogKey = RELEASE_CHANNEL === 'beta' ? 'lastBetaChangelog' : 'lastSeenChangelog'
let lastSeenChangelog = ''
let downloads: Downloads
let extensions: Extensions
let adblock: AdBlock
let privacy: PrivacyManager
let passwords: PasswordVault
let sidebarVisible = true
/** Hidden sidebar shown floating over the page while the pointer is on it. */
let peeking = false
/** The peek card is drawn and lifted above the page (the renderer asks once it has painted). */
let peekRaised = false
/** The renderer shows the traffic lights on the card as it lands and hides them as it leaves. */
let peekButtons = false
/** The floating sidebar keeps its own width, whatever the docked one is. */
const PEEK_W = 260
const PEEK_MARGIN = 8

function resolveInput(input: string, engineId?: SearchEngineId): string {
  const id = engineId && engineId in SEARCH_ENGINES ? engineId : settings.searchEngine
  return resolveRaw(input, SEARCH_ENGINES[id].url, settings.siteShortcuts)
}

/** nodeId → live page. A node without a view is "unloaded". */
const pages = new Map<string, WebContentsView>()
const activity = new WeakMap<PathNode, { since: number; visits: number }>()
const unloadedHistories = new WeakMap<PathNode, Electron.RestoreOptions>()
const prefetchable = new WeakMap<PathNode, string>()
let attached: string | null = null
/** The page on screen that was middle-clicked: stays current but unloaded until opened again. */
let parked: string | null = null
const loading = new Set<string>()
/**
 * Pages don't report how far along they are: an estimate stepped forward by
 * load events (start → response → DOM ready → main frame loaded).
 */
const progress = new Map<string, number>()
/** Pages making sound right now. */
const audible = new Set<string>()
/** Pages muted from their row's speaker. */
const muted = new Set<string>()
function bumpProgress(nodeId: string, to: number): void {
  if (!loading.has(nodeId) || (progress.get(nodeId) ?? 0) >= to) return
  progress.set(nodeId, to)
  changed()
}

interface PageMeta {
  nodeId: string
  /** The next commit is a load we started, not the user clicking. */
  programmatic: boolean
  /** Last trusted click/keypress in the page. */
  lastGesture: number
  traversing: boolean
  endedAt: number
  autoplay: boolean
}
const metaOf = new WeakMap<WebContents, PageMeta>()

/** Pinned favorite tabs (top of sidebar): views that sleep after a long time unused, external links → Peek. */
const pinViews = new Map<string, WebContentsView>()
const pinActivity = new WeakMap<WebContents, PinActivity>()
const pinMeta = new WeakMap<WebContents, { pinId: string; lastGesture: number }>()
let activePinId: string | null = null
const pinLoading = new Set<string>()
const pinAudible = new Set<string>()
const pinMuted = new Set<string>()

const media = new MediaTracker(() => {
  changed()
  syncPipUi()
  if (!pipWarmed && settings?.pictureInPicture && media.findBestVideoSession()?.playing) {
    warmPipViews()
  }
})

function resolveMediaTab(kind: MediaSourceKind, targetId: string): MediaTabContext | null {
  if (kind === 'pin') {
    const pin = engine.pins.get(targetId)
    const view = pinViews.get(targetId)
    if (!pin || !view || view.webContents.isDestroyed()) return null
    return {
      spaceId: pin.spaceId,
      title: pin.title,
      favicon: pin.favicon,
      url: pin.url || pin.pinnedUrl,
      muted: pinMuted.has(targetId),
      isActiveTab: !downloadsOpen && !settingsOpen && activePinId === targetId
    }
  }
  const node = engine.node(targetId)
  const path = node && engine.paths.get(node.pathId)
  const view = pages.get(targetId)
  if (!node || !path || !view || view.webContents.isDestroyed()) return null
  return {
    spaceId: path.spaceId,
    title: node.title,
    favicon: node.favicon,
    url: node.url,
    muted: muted.has(targetId),
    isActiveTab: !downloadsOpen && !settingsOpen && !activePinId && attached === targetId
  }
}

function activeWebContents(): WebContents | undefined {
  return activePageView()?.webContents
}

function activePageView(): WebContentsView | undefined {
  const view = activePinId ? pinViews.get(activePinId) : attached ? pages.get(attached) : undefined
  return view && !view.webContents.isDestroyed() ? view : undefined
}

// Reader lives in the isolated page preload. Resolve the profile and URL here,
// never from article markup or a subframe.
type ReaderState = 'off' | 'ready' | 'open'
const readerStates = new WeakMap<WebContents, ReaderState>()
const readerEntries = new WeakMap<WebContents, Set<string>>()

function readerState(): ReaderState {
  const wc = activeWebContents()
  return wc && !downloadsOpen && !settingsOpen && !welcomeOpen ? readerStates.get(wc) ?? 'off' : 'off'
}

function toggleReader(): void {
  const wc = activeWebContents()
  if (wc && readerState() !== 'off') wc.send('reader:toggle')
}

function watchReader(wc: WebContents): void {
  const reset = () => {
    readerStates.delete(wc)
    changed()
  }
  wc.on('did-navigate', reset)
  wc.on('did-navigate-in-page', (_, url, main) => {
    if (main) wc.send('reader:navigate', url)
  })
}

ipcMain.handle('reader:message', (event, url: string, action: string, value: unknown) => {
  const wc = event.sender
  if (wc.isDestroyed() || event.senderFrame !== wc.mainFrame || wc.getURL() !== url || !/^https?:\/\//.test(url)) return
  const node = engine.node(metaOf.get(wc)?.nodeId ?? '')
  const space = node ? engine.paths.get(node.pathId)?.spaceId : engine.pins.get(pinMeta.get(wc)?.pinId ?? '')?.spaceId
  if (!space) return
  const { origin } = new URL(url)
  const article = createHash('sha256').update(url.split('#')[0]).digest('hex')
  const entry = wc.navigationHistory.getActiveIndex() + ':' + article
  const entries = readerEntries.get(wc) ?? new Set<string>()
  const state = readerStates.get(wc)
  if (action === 'ready' || action === 'open' || action === 'off') {
    if (action === 'open') {
      entries.add(entry)
      readerEntries.set(wc, entries)
    } else if (state === 'open') entries.delete(entry)
    readerStates.set(wc, action)
    if ((state === 'open') !== (action === 'open')) syncPageDark(wc)
    if (state !== action) changed()
  } else if (action === 'options') {
    const always = settings.readerOrigins.includes(origin)
    if (value === true && !always && !entries.has(entry)) return
    const progress = store.readingProgress(space, article)
    return Promise.all([roman, italic, extended, extendedItalic].map(file => readFile(file)))
      .then(fonts => ({ style: settings.readerStyle, always, progress, fonts }))
  } else if (state === 'open') {
    if (action === 'progress' && typeof value === 'number' && value >= 0 && value <= 1) {
      store.saveReadingProgress(space, article, value)
    } else if (action === 'style' && value && typeof value === 'object') {
      saveSettings({ readerStyle: readerStyle(value) })
    } else if (action === 'always' && typeof value === 'boolean') {
      const sites = settings.readerOrigins.filter(o => o !== origin)
      saveSettings({ readerOrigins: value ? [...sites, origin] : sites })
    }
  }
})

// ── state broadcast & persistence ────────────────────────────

const sidebarStream = new SidebarStream()

// Initial state and subsequent updates use the same ordered IPC channel.
ipcMain.on('cooper:sidebar-subscribe', (event) => {
  if (!sidebar || event.sender !== sidebar.webContents) return
  event.sender.send('sidebar-state', sidebarStream.reset(snapshot()))
})

let pendingSend = false
let saveTimer: NodeJS.Timeout | null = null

let lastSavedPathId: string | null | undefined = undefined
let lastSavedSpaceId: string | null | undefined = undefined

function activeTint(): { hue: number; vivid: number; colorway: Colorway } {
  const sp = engine?.activeSpace
  return {
    hue: sp?.hue ?? 110,
    vivid: sp?.vivid ?? 1,
    colorway: settings?.colorway ?? DEFAULT_SETTINGS.colorway
  }
}

function scheduleSave(delayMs = 250): void {
  if (
    !engine.hasChanges() &&
    engine.currentPathId === lastSavedPathId &&
    engine.activeSpaceId === lastSavedSpaceId
  ) {
    return
  }
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(flush, delayMs)
}

function changed(): void {
  if (!pendingSend) {
    pendingSend = true
    setImmediate(() => {
      pendingSend = false
      schedulePins()
      const snap = snapshot()
      if (IS_MAC && !appQuitting && menuKey(snap) !== lastMenuKey) buildMenu()
      if (!sidebar.webContents.isDestroyed()) sidebar.webContents.send('sidebar-state', sidebarStream.next(snap))
      // Settings lists the profiles; keep it in step while it's open.
      if (settingsOpen && settingsView && !settingsView.webContents.isDestroyed()) settingsView.webContents.send('state', snap)
      if (welcomeOpen && welcomeView && !welcomeView.webContents.isDestroyed()) welcomeView.webContents.send('state', snap)
      if (downloadsOpen && downloadsView && !downloadsView.webContents.isDestroyed()) downloadsView.webContents.send('state', snap)
    })
  }
  scheduleSave()
}

function flush(): void {
  saveTimer = null
  const c = engine.drainChanges()
  if (accounts.hasEntries()) {
    for (const id of [...c.deletedNodeIds, ...c.deletedPinIds]) accounts.release(id, true)
  }
  if (c.deletedPinIds.length) {
    for (const id of c.deletedPinIds) deferredPins.delete(id)
    savePinUsage()
  }
  store.save(c, engine.currentPathId, engine.activeSpaceId)
  lastSavedPathId = engine.currentPathId
  lastSavedSpaceId = engine.activeSpaceId
}

function command(c: UiCommand, focus = true): void {
  if (focus) sidebar.webContents.focus()
  sidebar.webContents.send('command', c)
}

function visibleSignIn() {
  return signInPage(linkPeekPage?.webContents ?? activeWebContents())
}

function traverseHistory(offset: -1 | 1): void {
  const wc = visibleSignIn() ?? activeWebContents()
  if (!wc?.navigationHistory.canGoToOffset(offset)) return
  const meta = metaOf.get(wc)
  if (meta) meta.traversing = true
  wc.navigationHistory.goToOffset(offset)
}

function attachedHistory(): Electron.NavigationHistory | null {
  const wc = visibleSignIn() ?? activeWebContents()
  return wc ? wc.navigationHistory : null
}

// Keep brief agent feedback on the item it touched. No sidebar list changes.
let agentMark: Snapshot['agentMark']
let markTimer: NodeJS.Timeout | undefined
function markAgentWork(label: string, ids: string[], update = false) {
  if (!ids.length || !agentServer || appQuitting) return
  clearTimeout(markTimer)
  // A folded parent represents its hidden children. Never expand it just to show activity.
  const visible = ids.map(id => {
    const path = engine.paths.get(engine.nodes.get(id)?.pathId ?? id)
    const folder = engine.folders.get(path?.folderId ?? id)
    const section = engine.sections.get(folder?.sectionId ?? path?.sectionId ?? '')
    return section?.collapsed ? section.id : folder?.collapsed ? folder.id : id
  })
  const targets = [...new Set(visible)]
  const clear = () => {
    agentMark = undefined
    if (!appQuitting) changed()
  }
  agentMark = { label, ids: targets, phase: update ? 'updating' : 'reading' }
  changed()
  // Local writes commit synchronously. Give the feedback one pass without delaying the operation.
  markTimer = setTimeout(() => {
    if (!update || appQuitting) return clear()
    agentMark = { ids: targets, label: 'Updated by agent', phase: 'updated' }
    changed()
    markTimer = setTimeout(clear, 1600)
  }, 2250)
}

// Agents pause to think between commands. Hold the working face so it doesn't fall asleep each time.
const BROWSING_HOLD_MS = 2500
/** Agent tabs in use, or a stand-in key while a new tab opens. */
const browsing = new Map<string, { commands: number; timer?: NodeJS.Timeout }>()
async function whileBrowsing<T>(key: string, work: () => Promise<T>): Promise<T> {
  const use = browsing.get(key) ?? { commands: 0 }
  use.commands++
  clearTimeout(use.timer)
  if (!browsing.has(key)) {
    browsing.set(key, use)
    changed()
  }
  let opened: string | undefined
  try {
    const result = await work()
    // A new tab takes over from the stand-in key.
    if (key === 'new') opened = (result as { tabId?: string } | undefined)?.tabId
    if (opened && browsing.has(key)) void whileBrowsing(opened, async () => {})
    return result
  } finally {
    // Stopping agents empties the map, so a late result can't start it again.
    if (!--use.commands && browsing.get(key) === use) {
      if (opened) browsing.delete(key)
      else use.timer = setTimeout(() => {
        browsing.delete(key)
        if (!appQuitting) changed()
      }, BROWSING_HOLD_MS)
    }
  }
}
function endBrowsing() {
  for (const use of browsing.values()) clearTimeout(use.timer)
  browsing.clear()
}

function snapshot(): Snapshot {
  const space = engine.activeSpace
  const h = attachedHistory()
  const back = !!h?.canGoBack()
  const fwd = !!h?.canGoForward()
  return {
    spaces: engine.orderedSpaces(),
    activeSpaceId: space.id,
    pins: engine.pinsInSpace(space.id).map(pin => {
      const wc = pinViews.get(pin.id)?.webContents
      const activity = wc && !warming.has(pin.id) && !wc.isDestroyed() && pinActivity.get(wc)
      return activity ? activity.snapshot(pin) : pin
    }),
    activePinId,
    livePinIds: [...pinViews.keys()].filter(id => !warming.has(id)),
    signInIds: [...pages, ...pinViews].filter(([, view]) => hasSignIn(view.webContents)).map(([id]) => id),
    loadingPinIds: [...pinLoading].filter(id => !warming.has(id)),
    mutedPinIds: [...pinMuted],
    sections: engine.sectionsInSpace(space.id),
    folders: engine.foldersInSpace(space.id),
    paths: engine.pathsInSpace(space.id).map((t) => ({ ...t, nodes: engine.pathNodes(t.id).map(n => engine.pathEntry(n)) })),
    currentPathId: engine.currentPathId,
    currentNodeId: engine.currentNode?.id ?? null,
    liveNodeIds: [...pages.keys()],
    loadingNodeIds: [...loading],
    loadProgress: Object.fromEntries(progress),
    // Sound level alone would blink the speaker off in every quiet scene.
    audibleNodeIds: [...pages.keys()].filter(id => audible.has(id) || media.hasSound('node', id)),
    mutedNodeIds: [...muted],
    detourNodeIds: engine.detourNodeIds,
    canGoBack: !!back,
    canGoForward: !!fwd,
    canUndoClose: engine.canUndoClose,
    sidebarVisible,
    sidebarWidth: settings.sidebarWidth,
    prefs: {
      pictureInPicture: settings.pictureInPicture,
      autoFoldMode: settings.autoFoldMode,
      defaultCloseMode: settings.defaultCloseMode,
      cmdClickLink: settings.cmdClickLink,
      middleClickRow: settings.middleClickRow,
      autoOpenDownloads: settings.autoOpenDownloads,
      alwaysShowDownloadsButton: settings.alwaysShowDownloadsButton,
      downloadsClickMode: settings.downloadsClickMode,
      swipeSpaces: settings.swipeSpaces,
      roomierPaths: settings.roomierPaths,
      pageCard: settings.pageCard,
      highContrastText: settings.highContrastText,
      pathIcons: settings.pathIcons,
      snappySpaces: settings.snappySpaces,
      reduceMotion: settings.reduceMotion,
      siteShortcuts: settings.siteShortcuts,
      shiftReturnEngine: settings.shiftReturnEngine,
      returnTakesTopSuggestion: settings.returnTakesTopSuggestion,
      shortcuts: settings.shortcuts,
      spaceSpacing: settings.spaceSpacing,
      showSpaceCounts: settings.showSpaceCounts,
      colorway: settings.colorway
    },
    whatsNewUnseen: hasUnseenChangelog(lastSeenChangelog),
    peeking,
    downloadsOpen,
    downloadsRow,
    settingsOpen,
    settingsRow,
    downloads: downloads.list(),
    mediaSessions: media.list(resolveMediaTab, isFloatingTarget),
    agentAccessEnabled: !!agentServer,
    agentTabs: agentBrowser.listTabs().map(tab => ({ ...tab, working: browsing.has(tab.id) })),
    agentMark,
    agentBrowsing: browsing.size > 0,
    agentAsking: agentCoordinator.isPrompting,
    watchingAgentTabId: settingsOpen || downloadsOpen ? null : watchingAgentTabId,
    update: updater.getState()
  }
}

// ── page views ───────────────────────────────────────────────

/** While dragging or animating the sidebar edge: where the page starts. */
let edgeX: number | null = null
let edgeTween: Tween | null = null
const sidebarToggleEase = cubicBezier(0.48, 0.01, 0.01, 1)
/** Dragging this far below the minimum width hides the sidebar on release. */
const COLLAPSE_PAST = 72

function reducedMotion(): boolean {
  return settings.reduceMotion || systemPreferences.getAnimationSettings().prefersReducedMotion
}

const pageFrame = new PageFrame(INSET, PAGE_RADIUS)

function pageInset(): number {
  return pageFrame.bounds(settings.pageCard).inset
}

function pageRadius(): number {
  return pageFrame.bounds(settings.pageCard).radius
}

/** Slides the page's left edge to `to`, then settles (edgeX back to the setting). */
function moveEdge(to: number, ms: number, done?: () => void, ease?: (t: number) => number): void {
  edgeTween?.cancel()
  const from = edgeX ?? pageRect().x
  edgeTween = tween(from, to, reducedMotion() ? 0 : ms, (v) => {
    const next = Math.round(v)
    if (next === edgeX) return
    edgeX = next
    layout()
  }, () => {
    edgeTween = null
    edgeX = null
    done?.()
    layout()
  }, { ease })
}

function pageRect(bounds?: { width: number; height: number }) {
  const { width, height } = bounds ?? win.getContentBounds()
  const inset = pageInset()
  const x = edgeX ?? (sidebarVisible ? settings.sidebarWidth : inset)
  return { x, y: inset, width: Math.max(0, width - x - inset), height: Math.max(0, height - inset * 2) }
}

// HTML fullscreen belongs to a page, independently of the window's native
// fullscreen state (the window may already be fullscreen when playback starts).
let fullscreenPage: WebContentsView | null = null

let videoWindow: (Electron.Rectangle & { maximized: boolean }) | null = null
let resizingVideo = false
const usedSimpleFullscreen = new WeakSet<WebContentsView>()

// After simple fullscreen, Chromium can retain stale fullscreen state when
// macOS moves the same page into a native Space. Refresh its visibility in
// one main-process turn so the next requestFullscreen() can complete.
function refreshFullscreenView(): void {
  if (!IS_MAC || fullscreenPage) return
  const view = linkPeekPage ?? (activePinId ? pinViews.get(activePinId) : attached ? pages.get(attached) : undefined)
  if (!view || !usedSimpleFullscreen.delete(view) || !win.contentView.children.includes(view) || !view.getVisible()) return
  const focused = view.webContents.isFocused()
  view.setVisible(false)
  view.setVisible(true)
  if (focused) view.webContents.focus()
}

// AppKit animates simple fullscreen even when the page requests an instant
// change. Size the window first so there is no distance left to animate.
// Suppress synchronous resize callbacks until both operations have finished.
function resizeVideoWindow(enter: boolean): void {
  resizingVideo = true
  try {
    if (enter) {
      videoWindow = { ...win.getNormalBounds(), maximized: win.isMaximized() }
      win.setBounds(screen.getDisplayMatching(win.getBounds()).bounds, false)
      win.setSimpleFullScreen(true)
    } else if (videoWindow) {
      win.setSimpleFullScreen(false)
      const { maximized, ...normal } = videoWindow
      if (maximized) {
        // setBounds(workArea) loses AppKit's zoom restore frame. Rebuild it
        // while hidden so maximize doesn't animate from the normal size.
        const focused = win.isFocused()
        const visible = win.isVisible()
        if (visible) win.hide()
        try {
          win.setBounds(normal, false)
          win.maximize()
        } finally {
          if (focused) win.show()
          else if (visible) win.showInactive()
          else win.hide()
        }
      } else {
        win.setBounds(normal, false)
      }
    }
  } finally {
    resizingVideo = false
  }
}

function clearFullscreenPage(): void {
  const view = fullscreenPage
  hideFullscreenNotice(true)
  if (videoWindow && !win.isDestroyed()) resizeVideoWindow(false)
  videoWindow = null
  fullscreenPage = null
  if (view?.webContents && !view.webContents.isDestroyed()) {
    view.setBorderRadius(view === linkPeekPage ? 14 : pageRadius())
  }
}

let fullscreenNoticeView: WebContentsView | null = null
let fullscreenNoticeVisible = false
let fullscreenNoticeHideTimer: ReturnType<typeof setTimeout> | undefined
let fullscreenNoticeRemoveTimer: ReturnType<typeof setTimeout> | undefined
let fullscreenNoticeSeq = 0
const FULLSCREEN_NOTICE_MS = 4000

function fullscreenNoticeBounds(bounds?: Electron.Rectangle): Electron.Rectangle {
  const { width } = bounds ?? win.getContentBounds()
  const w = Math.min(520, Math.max(220, width - 32))
  return { x: Math.round((width - w) / 2), y: 14, width: w, height: 68 }
}

function ensureFullscreenNoticeView(): WebContentsView {
  if (!fullscreenNoticeView || fullscreenNoticeView.webContents.isDestroyed()) {
    fullscreenNoticeView = overlayView('fullscreen-notice')
    fullscreenNoticeView.webContents.on('focus', () => {
      if (fullscreenPage && !fullscreenPage.webContents.isDestroyed()) {
        fullscreenPage.webContents.focus()
      }
    })
    fullscreenNoticeView.webContents.on('before-input-event', (e, i) => {
      if (i.type === 'keyDown' && i.key === 'Escape' && fullscreenPage && !fullscreenPage.webContents.isDestroyed()) {
        e.preventDefault()
        void fullscreenPage.webContents.executeJavaScript('document.exitFullscreen?.()', true).catch(() => {})
      }
    })
  }
  return fullscreenNoticeView
}

function showFullscreenNotice(host: string): void {
  if (!win || win.isDestroyed()) return
  clearTimeout(fullscreenNoticeHideTimer)
  clearTimeout(fullscreenNoticeRemoveTimer)
  const seq = ++fullscreenNoticeSeq
  const view = ensureFullscreenNoticeView()
  fullscreenNoticeVisible = true
  view.setBounds(fullscreenNoticeBounds())
  sendOverlay(view, {
    type: 'fullscreen-notice',
    seq,
    host,
    ...activeTint(),
    highContrast: settings.highContrastText,
    reduceMotion: reducedMotion()
  })
  const attach = () => {
    if (!fullscreenNoticeVisible || seq !== fullscreenNoticeSeq || win.isDestroyed() || view.webContents.isDestroyed()) return
    view.setBounds(fullscreenNoticeBounds())
    stackView(view)
  }
  if (overlayLoaded.has(view.webContents)) attach()
  else view.webContents.once('did-finish-load', attach)
  fullscreenNoticeHideTimer = setTimeout(() => {
    if (seq === fullscreenNoticeSeq) hideFullscreenNotice(false)
  }, FULLSCREEN_NOTICE_MS)
}

function hideFullscreenNotice(immediate = false): void {
  clearTimeout(fullscreenNoticeHideTimer)
  clearTimeout(fullscreenNoticeRemoveTimer)
  fullscreenNoticeHideTimer = undefined
  fullscreenNoticeRemoveTimer = undefined
  const wasVisible = fullscreenNoticeVisible
  fullscreenNoticeVisible = false
  const view = fullscreenNoticeView
  if (!view || !win || win.isDestroyed()) return
  if (!wasVisible) {
    if (win.contentView.children.includes(view)) win.contentView.removeChildView(view)
    return
  }
  const instant = immediate || reducedMotion() || view.webContents.isDestroyed()
  if (!view.webContents.isDestroyed()) {
    sendOverlay(view, { type: 'fullscreen-notice-hide', immediate: instant })
  }
  if (instant) {
    if (win.contentView.children.includes(view)) win.contentView.removeChildView(view)
    return
  }
  fullscreenNoticeRemoveTimer = setTimeout(() => {
    fullscreenNoticeRemoveTimer = undefined
    if (!fullscreenNoticeVisible && fullscreenNoticeView && !win.isDestroyed()) {
      if (win.contentView.children.includes(fullscreenNoticeView)) {
        win.contentView.removeChildView(fullscreenNoticeView)
      }
    }
  }, 200)
}

function watchPageFullscreen(view: WebContentsView): void {
  const wc = view.webContents
  wc.on('enter-html-full-screen', () => {
    if (win.isDestroyed() || !win.contentView.children.includes(view)) return
    const requestingUrl = privacy.consumeFullscreenRequestUrl(wc.id)
    const host = fullscreenNoticeHost(requestingUrl, wc.getURL())
    clearFullscreenPage()
    fullscreenPage = view
    lastFullscreenEsc = 0
    setPeek(false)
    if (IS_MAC && !win.isFullScreen() && !win.isSimpleFullScreen()) {
      syncWindowButtons()
      setImmediate(() => {
        if (fullscreenPage !== view || win.isDestroyed()) return
        usedSimpleFullscreen.add(view)
        resizeVideoWindow(true)
        layout()
        showFullscreenNotice(host)
      })
      return
    }
    layout()
    showFullscreenNotice(host)
  })
  wc.on('did-navigate', () => {
    if (fullscreenPage === view) hideFullscreenNotice(true)
  })
  const leave = () => {
    if (fullscreenPage !== view) return
    clearFullscreenPage()
    if (!win.isDestroyed()) layout()
  }
  wc.on('leave-html-full-screen', () => setImmediate(leave))
  wc.once('destroyed', leave)
}

function layout(): void {
  if (resizingVideo) return
  if (fullscreenPage && !win.contentView.children.includes(fullscreenPage)) clearFullscreenPage()
  const bounds = win.getContentBounds()
  const { width, height } = bounds
  // While peeking, the sidebar floats above the page but must not cover it.
  // Room beside the card for its shadow.
  sidebar.setBounds(peekRaised ? { x: 0, y: 0, width: PEEK_W + PEEK_MARGIN + 32, height } : { x: 0, y: 0, width, height })
  if (pendingPathMenu) pathMenuView?.setBounds({ x: 0, y: 0, width, height })
  if (cycleVisible) cycleView?.setBounds({ x: 0, y: 0, width, height })
  if (paletteOpen) palette?.setBounds({ x: 0, y: 0, width, height })
  if (welcomeOpen) welcomeView?.setBounds({ x: 0, y: 0, width, height })
  const r = pageRect(bounds)
  layoutSignIns(downloadsOpen || settingsOpen ? undefined : linkPeekPage?.webContents ?? activeWebContents(), r)
  if (linkPeekShellAttached) {
    linkPeekShell?.setBounds(r)
    if (linkPeekPage && linkPeekPhase === 'open' && linkPeekPage !== fullscreenPage) linkPeekPage.setBounds(linkPeekPageBounds())
    syncLinkPeek()
  }
  if (findOpen) findBar?.setBounds({ x: r.x + r.width - 372, y: r.y + 6, width: 366, height: 60 })
  const view = watchingAgentTabId
    ? agentBrowser.getView(watchingAgentTabId)
    : activePinId ? pinViews.get(activePinId) : attached ? pages.get(attached) : undefined
  // macOS can drop the view on top for a frame when it starts to scroll, so the
  // site behind Settings or Downloads is hidden rather than only covered.
  const covered = settingsOpen || downloadsOpen
  if (view && win.contentView.children.includes(view)) {
    if (watchingAgentTabId) {
      // An agent may still be working in it, and hiding it would stop it drawing. Move it out of sight.
      view.setBounds(covered ? { ...r, x: -r.width } : r)
    } else {
      if (view !== fullscreenPage) view.setBounds(r)
      if (view.getVisible() === covered) view.setVisible(!covered)
    }
  }
  if (fullscreenPage) {
    fullscreenPage.setBorderRadius(0)
    fullscreenPage.setBounds({ x: 0, y: 0, width, height })
  }
  if (fullscreenNoticeVisible && fullscreenNoticeView && !fullscreenNoticeView.webContents.isDestroyed()) {
    fullscreenNoticeView.setBounds(fullscreenNoticeBounds(bounds))
  }
  if (pipPlaceholderAttached && pipPlaceholderView) {
    pipPlaceholderView.setBounds(r)
    pipPlaceholderView.setVisible(!covered)
  }
  syncTlsErrorOverlay(r, covered)
  if (downloadsOpen) downloadsView?.setBounds(r)
  if (settingsOpen) settingsView?.setBounds(r)
  if (passwordBubble && !passwordBubble.webContents.isDestroyed()) {
    placePasswordBubble()
  }
  if (HAS_CAPTION_CONTROLS && winControlsState.shown && winControlsView && !winControlsView.webContents.isDestroyed()) {
    winControlsView.setBounds(winControlsBounds(bounds))
  }
  // The docked buttons wait for the sliding page edge to uncover them.
  syncWindowButtons()
}

function viewLayer(view: WebContentsView): number {
  const authLayer = signInLayer(view)
  if (authLayer) return authLayer
  if (view === sidebar) return peekRaised ? VIEW_LAYER.sidebarPeek : VIEW_LAYER.sidebarDocked
  if (view === tlsErrorView) return VIEW_LAYER.page + 0.5
  if (view === downloadsView || view === settingsView) return VIEW_LAYER.downloads
  if (view === linkPeekShell) return VIEW_LAYER.linkPeekShell
  if (view === linkPeekPage) return VIEW_LAYER.linkPeekPage
  if (view === findBar) return VIEW_LAYER.find
  if (view === swipeView) return VIEW_LAYER.swipe
  if (view === tipView || view === linkHintView || view === fullscreenNoticeView) return VIEW_LAYER.tip
  // Beside the sidebar, so it rides with the sidebar when that floats over the page.
  if (view === rowCardView) return VIEW_LAYER.sidebarPeek
  if (view === passwordBubble || view === autofillView) return VIEW_LAYER.popover
  if (view === palette) return VIEW_LAYER.palette
  if (view === welcomeView) return VIEW_LAYER.modal
  if (view === cycleView) return VIEW_LAYER.cycle
  if (view === pathMenuView) return VIEW_LAYER.menu
  if (view === winControlsView) return VIEW_LAYER.winControls
  return VIEW_LAYER.page
}

/** Inserts or reorders a child view according to its z-order layer. */
function stackView(view: WebContentsView): void {
  const index = insertionIndex(win.contentView.children as WebContentsView[], view, viewLayer)
  win.contentView.addChildView(view, index)
  overlayIdle.delete(view)
}

const overlayIdle = new WeakMap<WebContentsView, number>()

/** Closed overlays keep a whole process alive, so let go of the ones nobody has come back to. */
function releaseOverlays(): void {
  if (appQuitting || win.isDestroyed()) return
  const now = Date.now()
  const release = (view: WebContentsView | null, minutes: number, keep = false): WebContentsView | null => {
    if (!view) return null
    if (keep || win.contentView.children.includes(view)) {
      overlayIdle.delete(view)
      return view
    }
    const since = overlayIdle.get(view) ?? now
    overlayIdle.set(view, since)
    if (now - since < minutes * 60_000) return view
    view.webContents?.close()
    return null
  }
  // While its row is in the sidebar, a page comes back as you left it.
  settingsView = release(settingsView, 1, settingsRow)
  downloadsView = release(downloadsView, 1, downloadsRow)
  welcomeView = release(welcomeView, 1, welcomeOpen)
  findBar = release(findBar, 1, findOpen)
  // These answer a gesture, where a wait would show. The palette always stays.
  pathMenuView = release(pathMenuView, 10, !!pendingPathMenu)
  cycleView = release(cycleView, 10, !!cycle)
  rowCardView = release(rowCardView, 10, !!rowCardNode)
  linkPeekShell = release(linkPeekShell, 10, linkPeekShellAttached)
  tipView = release(tipView, 10, tipOpen)
  linkHintView = release(linkHintView, 10, !!linkHintFollow)
  swipeView = release(swipeView, 10, swipeViewOpen)
}

const FORCE_DARK_CSS = `
html {
  color-scheme: dark !important;
  filter: invert(0.92) hue-rotate(180deg) !important;
  background-color: #fff !important;
}
img, video, picture, canvas, iframe, [style*="background-image"] {
  filter: invert(1) hue-rotate(180deg) !important;
}
`
/** The dark style on each page. It has no key until Electron has added it. */
const darkStyles = new WeakMap<WebContents, { key?: string }>()

/** Darkens pages that have no dark theme of their own when Cooper is dark. */
function syncPageDark(wc: WebContents): void {
  if (wc.isDestroyed()) return
  const want = readerStates.get(wc) !== 'open' && !!settings?.forceDarkPages && nativeTheme.shouldUseDarkColors
  const existing = darkStyles.get(wc)
  if (!want) {
    if (existing) {
      darkStyles.delete(wc)
      if (existing.key) void wc.removeInsertedCSS(existing.key).catch(() => {})
    }
    return
  }
  if (existing) return
  void wc
    .executeJavaScript(
      `(() => {
        const lum = (c) => {
          const m = c && c.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/);
          if (!m) return null;
          if (m[4] !== undefined && parseFloat(m[4]) === 0) return null;
          return (0.2126 * +m[1] + 0.7152 * +m[2] + 0.0722 * +m[3]) / 255;
        };
        const b = lum(getComputedStyle(document.body || document.documentElement).backgroundColor);
        const h = lum(getComputedStyle(document.documentElement).backgroundColor);
        const bg = b ?? h;
        return bg === null || bg > 0.45;
      })()`
    )
    .then(async (isLight) => {
      if (!isLight || readerStates.get(wc) === 'open' || wc.isDestroyed() || darkStyles.has(wc) || !settings.forceDarkPages || !nativeTheme.shouldUseDarkColors) return
      // Claimed before the wait, so a second check can't add the style twice.
      const style: { key?: string } = {}
      darkStyles.set(wc, style)
      try {
        style.key = await wc.insertCSS(FORCE_DARK_CSS)
      } catch {
        if (darkStyles.get(wc) === style) darkStyles.delete(wc)
        return
      }
      // Turned off, or the page changed, while it was being added.
      if (!wc.isDestroyed() && darkStyles.get(wc) !== style) await wc.removeInsertedCSS(style.key)
    })
    .catch(() => {})
}

/** A new page starts without the style. Frames loading inside the page don't count. */
function forgetDarkOnNavigation(wc: WebContents): void {
  wc.on('did-start-navigation', (e) => {
    if (e.isMainFrame && !e.isSameDocument) darkStyles.delete(wc)
  })
}

function syncAllDark(): void {
  for (const view of pages.values()) syncPageDark(view.webContents)
  for (const view of pinViews.values()) syncPageDark(view.webContents)
}

const overlayLoaded = new WeakSet<WebContents>()
const overlayPending = new WeakMap<WebContents, UiCommand[]>()

function sendOverlay(view: WebContentsView | null, cmd: UiCommand): void {
  // Closing the window clears view.webContents before the quit steps run.
  const wc = view?.webContents
  if (!wc || wc.isDestroyed()) return
  if (overlayLoaded.has(wc)) {
    wc.send('command', cmd)
    return
  }
  let q = overlayPending.get(wc)
  if (!q) {
    q = []
    overlayPending.set(wc, q)
  }
  q.push(cmd)
}

/** Overlay views (palette, find, settings, etc.) share one transparent setup and load lazily. */
function overlayView(hash: string, onReload?: () => void): WebContentsView {
  const v = new WebContentsView({
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: true, contextIsolation: true }
  })
  v.setBackgroundColor('#00000000')
  let loadedOnce = false
  v.webContents.on('did-finish-load', () => {
    overlayLoaded.add(v.webContents)
    if (!loadedOnce) {
      loadedOnce = true
      const q = overlayPending.get(v.webContents)
      if (q) {
        overlayPending.delete(v.webContents)
        for (const cmd of q) if (!v.webContents.isDestroyed()) v.webContents.send('command', cmd)
      }
    } else {
      onReload?.()
    }
  })
  loadUi(v, hash)
  return v
}

function ensurePalette(): WebContentsView {
  if (!palette || palette.webContents.isDestroyed()) {
    palette = overlayView('palette', () => {
      if (paletteOpen) closePalette()
    })
    palette.webContents.on('blur', closePalette)
  }
  return palette
}

function ensureFindBar(): WebContentsView {
  if (!findBar || findBar.webContents.isDestroyed()) {
    findBar = overlayView('find', () => {
      if (findOpen) closeFind()
    })
  }
  return findBar
}

function ensureSettingsView(): WebContentsView {
  if (!settingsView || settingsView.webContents.isDestroyed()) {
    settingsView = overlayView('settings', () => {
      if (settingsOpen) sendOverlay(settingsView, { type: 'settings-open' })
    })
    settingsView.setBorderRadius(pageRadius())
    settingsView.webContents.on('blur', () => setRecordingShortcut(false))
  }
  return settingsView
}

function ensureWelcomeView(): WebContentsView {
  if (!welcomeView || welcomeView.webContents.isDestroyed()) {
    welcomeView = overlayView('welcome', () => {
      if (welcomeOpen) {
        const sp = engine.activeSpace
        sendOverlay(welcomeView, {
          type: 'welcome-open',
          mode: welcomeMode,
          hue: sp.hue,
          vivid: sp.vivid,
          colorway: settings.colorway
        })
      }
    })
  }
  return welcomeView
}

function ensureDownloadsView(): WebContentsView {
  if (!downloadsView || downloadsView.webContents.isDestroyed()) {
    downloadsView = overlayView('downloads')
    downloadsView.setBorderRadius(pageRadius())
  }
  return downloadsView
}

function ensureLinkPeekShell(): WebContentsView {
  if (!linkPeekShell || linkPeekShell.webContents.isDestroyed()) {
    linkPeekShell = overlayView('peek', () => {
      if (linkPeekShellAttached) syncLinkPeek()
    })
    linkPeekShell.setBorderRadius(pageRadius())
  }
  return linkPeekShell
}

function ensureTipView(): WebContentsView {
  if (!tipView || tipView.webContents.isDestroyed()) tipView = overlayView('tip')
  return tipView
}

function ensureSwipeView(): WebContentsView {
  if (!swipeView || swipeView.webContents.isDestroyed()) swipeView = overlayView('swipe')
  return swipeView
}

function ensureLinkHintView(): WebContentsView {
  if (!linkHintView || linkHintView.webContents.isDestroyed()) linkHintView = overlayView('link-hint')
  return linkHintView
}

function ensureWinControlsView(): WebContentsView {
  if (!winControlsView || winControlsView.webContents.isDestroyed()) {
    winControlsView = overlayView('win-controls', () => {
      if (winControlsState.shown) syncWinControls(false)
    })
  }
  return winControlsView
}

function ensurePipPlaceholder(): WebContentsView {
  if (!pipPlaceholderView || pipPlaceholderView.webContents.isDestroyed()) {
    pipPlaceholderView = overlayView('pip-placeholder', () => {
      if (pipPlaceholderAttached) syncPipUi(true)
    })
    pipPlaceholderView.setBorderRadius(pageRadius())
  }
  return pipPlaceholderView
}

interface TlsBlockedInfo {
  url: string
  originalHttpUrl?: string
  errorCode: number
  errorDescription: string
}
const tlsBlocked = new WeakMap<WebContents, TlsBlockedInfo>()
let tlsErrorView: WebContentsView | null = null

function ensureTlsErrorView(): WebContentsView {
  if (!tlsErrorView || tlsErrorView.webContents.isDestroyed()) {
    tlsErrorView = overlayView('tls-error', () => syncTlsErrorOverlay())
    tlsErrorView.setBorderRadius(pageRadius())
  }
  return tlsErrorView
}

function clearTlsError(wc: WebContents): void {
  if (!tlsBlocked.delete(wc)) return
  if (win && !win.isDestroyed()) syncTlsErrorOverlay()
}

function syncTlsErrorOverlay(bounds?: Electron.Rectangle, covered = settingsOpen || downloadsOpen): void {
  if (!win || win.isDestroyed()) return
  const wc = activeWebContents()
  const info = wc && !covered && !watchingAgentTabId && !linkPeekOpen ? tlsBlocked.get(wc) : undefined
  if (!info || !wc) {
    if (tlsErrorView && win.contentView.children.includes(tlsErrorView)) {
      sendOverlay(tlsErrorView, { type: 'tls-error-hide' })
      win.contentView.removeChildView(tlsErrorView)
    }
    return
  }
  const view = ensureTlsErrorView()
  const r = bounds ?? pageRect()
  view.setBorderRadius(pageRadius())
  view.setBounds(r)
  if (!win.contentView.children.includes(view)) stackView(view)
  const payload = buildTlsErrorPayload({
    url: info.url,
    originalHttpUrl: info.originalHttpUrl,
    errorCode: info.errorCode,
    errorDescription: info.errorDescription,
    canGoBack: wc.navigationHistory.canGoBack()
  })
  sendOverlay(view, {
    type: 'tls-error',
    host: payload.host,
    title: payload.title,
    summary: payload.summary,
    codeLabel: payload.codeLabel,
    canGoBack: payload.canGoBack,
    canClose: Boolean(nodeIdOf(wc)),
    canContinueHttp: payload.canContinueHttp,
    ...activeTint(),
    highContrast: settings.highContrastText,
    reduceMotion: settings.reduceMotion
  })
}

function reloadWebContents(wc: WebContents | undefined, ignoreCache = false): void {
  if (!wc || wc.isDestroyed()) return
  privacy.clearNavigationInitiator(wc.id)
  const blocked = tlsBlocked.get(wc)
  if (blocked) {
    clearTlsError(wc)
    if (blocked.originalHttpUrl) {
      privacy.preserveHttpsUpgrade(wc.id, blocked.url, blocked.originalHttpUrl)
    }
    void wc.loadURL(blocked.url).catch(() => {})
    return
  }
  if (ignoreCache) wc.reloadIgnoringCache()
  else wc.reload()
}

function activeTabTarget(): PipTarget | null {
  if (downloadsOpen || settingsOpen) return null
  if (activePinId) return { kind: 'pin', targetId: activePinId }
  if (attached) return { kind: 'node', targetId: attached }
  return null
}

function viewOfTarget(target: PipTarget): WebContentsView | undefined {
  return target.kind === 'pin' ? pinViews.get(target.targetId) : pages.get(target.targetId)
}

function isFloatingTarget(kind: MediaSourceKind, targetId: string): boolean {
  return !!pipTarget && pipTarget.kind === kind && pipTarget.targetId === targetId
}

function pipTrackSignature(target: PipTarget): string {
  const s = media.getSession(target.kind, target.targetId)
  const tab = resolveMediaTab(target.kind, target.targetId)
  return `${tab?.url ?? ''}|${s?.title ?? ''}|${s?.artist ?? ''}|${s?.artwork ?? ''}`
}

function removePipPlaceholder(): void {
  pipRevealSeq++
  if (!pipPlaceholderAttached || !pipPlaceholderView || !win || win.isDestroyed()) {
    pipPlaceholderAttached = false
    return
  }
  const idx = win.contentView.children.indexOf(pipPlaceholderView)
  if (idx >= 0) win.contentView.removeChildView(pipPlaceholderView)
  pipPlaceholderAttached = false
}

function cancelPipAnim(): void {
  pipAnimTween?.cancel()
  pipAnimTween = null
}

function finishPendingPipClose(): void {
  if (!pipClosing) return
  const c = pipClosing
  pipClosing = null
  cancelPipAnim()
  c.finalize()
}

function warmPipViews(): void {
  if (pipWarmed || appQuitting || !settings?.pictureInPicture || !win || win.isDestroyed()) return
  pipWarmed = true
  ensurePipWindow()
  ensurePipPlaceholder()
}

// Inset both edges equally so the native frame and shadow shrink around
// the same center as the video, even for odd-sized windows.
function pipDismissBounds(b: PipBounds): PipBounds {
  const dx = Math.round(b.width * 0.05)
  const dy = Math.round(b.height * 0.05)
  return { x: b.x + dx, y: b.y + dy, width: b.width - 2 * dx, height: b.height - 2 * dy }
}

function animatePipWindow(opts: {
  fromBounds?: PipBounds
  toBounds?: PipBounds
  fromOpacity?: number
  toOpacity?: number
  opacityEase?: (t: number) => number
  ms: number
  onDone?: () => void
}): void {
  cancelPipAnim()
  if (!pipWin || pipWin.isDestroyed()) {
    opts.onDone?.()
    return
  }
  const applyFinal = () => {
    if (!pipWin || pipWin.isDestroyed()) return
    if (opts.toBounds) {
      const cur = pipWin.getBounds()
      if (cur.width === opts.toBounds.width && cur.height === opts.toBounds.height) {
        if (cur.x !== opts.toBounds.x || cur.y !== opts.toBounds.y) {
          pipWin.setPosition(opts.toBounds.x, opts.toBounds.y, false)
        }
      } else {
        pipWin.setBounds(opts.toBounds, false)
      }
    }
    if (opts.toOpacity !== undefined) pipWin.setOpacity(opts.toOpacity)
  }
  if (reducedMotion() || opts.ms <= 0) {
    applyFinal()
    opts.onDone?.()
    return
  }
  const fb = opts.fromBounds
  const tb = opts.toBounds
  const sameSize = !!fb && !!tb && fb.width === tb.width && fb.height === tb.height
  let lastX = fb ? fb.x : Number.NaN
  let lastY = fb ? fb.y : Number.NaN
  let lastW = fb ? fb.width : Number.NaN
  let lastH = fb ? fb.height : Number.NaN
  let lastOp = -1

  pipAnimTween = tween(
    0,
    1,
    opts.ms,
    (t) => {
      const p = easeOut(t)
      if (!pipWin || pipWin.isDestroyed()) {
        cancelPipAnim()
        return
      }
      if (fb && tb) {
        const x = Math.round(fb.x + (tb.x - fb.x) * p)
        const y = Math.round(fb.y + (tb.y - fb.y) * p)
        if (sameSize) {
          if (x !== lastX || y !== lastY) {
            lastX = x
            lastY = y
            pipWin.setPosition(x, y, false)
          }
        } else {
          const width = Math.round(fb.width + (tb.width - fb.width) * p)
          const height = Math.round(fb.height + (tb.height - fb.height) * p)
          if (x !== lastX || y !== lastY || width !== lastW || height !== lastH) {
            lastX = x
            lastY = y
            lastW = width
            lastH = height
            pipWin.setBounds({ x, y, width, height }, false)
          }
        }
      }
      if (opts.fromOpacity !== undefined && opts.toOpacity !== undefined) {
        const fade = opts.opacityEase?.(t) ?? p
        const op = Math.min(1, Math.max(0, opts.fromOpacity + (opts.toOpacity - opts.fromOpacity) * fade))
        if (Math.abs(op - lastOp) > 0.004 || p >= 1) {
          lastOp = op
          pipWin.setOpacity(op)
        }
      }
    },
    () => {
      pipAnimTween = null
      applyFinal()
      opts.onDone?.()
    },
    { tickMs: 8, ease: (t) => t }
  )
}

/**
 * Keeps the placeholder card directly above `view` while `exitPipInWebContents`
 * strips the PiP CSS, restores scroll, and paints 2 frames at full tab bounds.
 * Eliminates the black full-viewport video flash and scroll jump on return.
 */
function coverTabWhileRestoring(view: WebContentsView, frameId: number | null): void {
  if (!win || win.isDestroyed() || view.webContents.isDestroyed()) return
  const rseq = ++pipRevealSeq
  const viewIdx = win.contentView.children.indexOf(view)
  if (viewIdx >= 0) {
    const placeholder = ensurePipPlaceholder()
    const phIdx = win.contentView.children.indexOf(placeholder)
    if (phIdx < 0) {
      win.contentView.addChildView(placeholder, viewIdx + 1)
    } else if (phIdx < viewIdx) {
      win.contentView.addChildView(placeholder, viewIdx)
    }
    pipPlaceholderAttached = true
    placeholder.setBounds(pageRect())
  }
  void exitPipInWebContents(view.webContents, frameId, { timeoutMs: 140 }).finally(() => {
    if (rseq !== pipRevealSeq || pipTarget) return
    removePipPlaceholder()
  })
}

function applyPendingPipRestore(target: PipTarget): void {
  if (!pipRestorePending || !samePipTarget(pipRestorePending.target, target)) return
  const { view, frameId } = pipRestorePending
  pipRestorePending = null
  coverTabWhileRestoring(view, frameId)
}

function rememberPipPosition(): void {
  if (!pipWin || pipWin.isDestroyed() || !pipWin.isVisible() || pipAnimTween || pipClosing || pipDrag) return
  const b = pipWin.getBounds()
  if (b.width >= PIP_MIN_WIDTH && b.height >= PIP_MIN_HEIGHT) {
    pipRemembered = { x: b.x, y: b.y, width: b.width }
  }
}

type MacAddon = {
  setPreventsActivation: (handle: Buffer, prevents?: boolean) => boolean
  watchScrollTouch: (cb: (touch: number) => void) => boolean
}
let macAddonLoaded: Partial<MacAddon> | null | undefined

/** Cooper's native helper (native/pip-panel.mm). Optional: everything using it has a fallback. */
function macAddon(): Partial<MacAddon> | null {
  if (!IS_MAC) return null
  if (macAddonLoaded === undefined) {
    macAddonLoaded = null
    const addonPath = join(app.isPackaged ? process.resourcesPath : __dirname, 'pip-panel.node')
    if (existsSync(addonPath)) {
      try {
        const mod = { exports: {} as Partial<MacAddon> }
        process.dlopen(mod, addonPath)
        macAddonLoaded = mod.exports
      } catch {
        // Left out.
      }
    }
  }
  return macAddonLoaded
}

function preventMacPipActivation(window: BaseWindow): void {
  try {
    // Without it, Electron's type: 'panel' has to do.
    macAddon()?.setPreventsActivation?.(window.getNativeWindowHandle(), true)
  } catch {
    /* ignore */
  }
}

/** The floating window's corners. Matches --radius-xl on .pip-overlay in styles.css. */
const PIP_RADIUS = 14

function ensurePipWindow(): BaseWindow {
  if (pipWin && !pipWin.isDestroyed()) return pipWin
  const wa = screen.getDisplayMatching(win.getBounds()).workArea
  const initBounds = computePipBounds({ aspectRatio: pipAspect, workArea: wa, remembered: pipRemembered })
  pipWin = new BaseWindow({
    ...initBounds,
    minWidth: PIP_MIN_WIDTH,
    minHeight: PIP_MIN_HEIGHT,
    maxWidth: PIP_MAX_WIDTH,
    maxHeight: PIP_MAX_HEIGHT,
    frame: false,
    hasShadow: true,
    roundedCorners: true,
    resizable: true,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    // A nonactivating panel lets × dismiss the player without bringing Cooper's
    // source window forward. Back to tab explicitly focuses it when requested.
    ...(IS_MAC ? { type: 'panel' } : {}),
    acceptFirstMouse: true,
    backgroundColor: '#000000',
    show: false
  })
  pipWin.setAlwaysOnTop(true, 'floating')
  if (IS_MAC) {
    pipWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    preventMacPipActivation(pipWin)
  }
  pipOverlay = overlayView('pip', () => syncPipUi(true))
  pipOverlay.setBorderRadius(PIP_RADIUS)
  pipOverlay.webContents.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown') return
    if (i.key === 'Escape') {
      e.preventDefault()
      closeFloatingVideo({ dismiss: true, instant: true })
    } else if (i.key === ' ' && !i.meta && !i.control && !i.alt) {
      e.preventDefault()
      void actions.pipAction('toggle')
    } else if (
      i.shift && !i.meta && !i.control && !i.alt &&
      (i.key === 'ArrowLeft' || i.key === 'ArrowRight' || i.key === 'ArrowUp' || i.key === 'ArrowDown')
    ) {
      e.preventDefault()
      if (!pipWin || !pipTarget || pipDrag || pipClosing || pipResizing) return
      const bounds = pipWin.getBounds()
      const workArea = screen.getDisplayMatching(bounds).workArea
      const next = settlePipPosition({ bounds, workArea, dock: i.key })
      cancelPipAnim()
      pipWin.setOpacity(1)
      pipWin.setPosition(next.x, next.y, false)
      rememberPipPosition()
      syncPipUi()
    } else if (i.key === 'ArrowLeft' && !i.meta && !i.control && !i.alt) {
      e.preventDefault()
      void actions.pipAction('prev')
    } else if (i.key === 'ArrowRight' && !i.meta && !i.control && !i.alt) {
      e.preventDefault()
      void actions.pipAction('next')
    } else if ((i.key === 'm' || i.key === 'M') && !i.meta && !i.control && !i.alt) {
      e.preventDefault()
      void actions.pipAction('mute')
    }
  })
  pipWin.contentView.addChildView(pipOverlay)
  // Lay out both surfaces in the same native layout pass, including during
  // live resize and when swapping tabs without changing the window size.
  const root = pipWin.contentView
  root.setLayout({
    calculateProposedLayout: (size) => ({
      size,
      layouts: root.children.map((view) => ({ view, bounds: { x: 0, y: 0, ...size }, visible: true }))
    })
  })
  pipWin.on('will-resize', () => {
    if (!pipTarget || pipResizing) return
    pipResizing = true
    cancelPipAnim()
    pipWin?.setOpacity(1)
  })
  trackAppActive(pipWin)
  pipWin.on('moved', rememberPipPosition)
  pipWin.on('resized', () => {
    const manual = pipResizing
    pipResizing = false
    rememberPipPosition()
    if (manual) syncPipUi()
  })
  pipWin.on('close', (e) => {
    if (appQuitting) return
    e.preventDefault()
    closeFloatingVideo({ dismiss: true })
  })
  pipWin.on('closed', () => {
    cancelPipAnim()
    pipClosing = null
    pipWin = null
    pipOverlay = null
    pipWarmed = false
  })
  return pipWin
}

function buildFloatingVideoState(): FloatingVideoState {
  const tint = activeTint()
  if (!pipTarget) {
    return {
      open: false,
      kind: 'node',
      targetId: '',
      title: '',
      subtitle: '',
      favicon: null,
      playing: false,
      muted: false,
      currentTime: 0,
      duration: 0,
      playbackRate: 1,
      updatedAt: Date.now(),
      canPrevious: false,
      canNext: false,
      ...tint
    }
  }
  const tab = resolveMediaTab(pipTarget.kind, pipTarget.targetId)
  const s = media.getSession(pipTarget.kind, pipTarget.targetId)
  const mutedTab = pipTarget.kind === 'pin' ? pinMuted.has(pipTarget.targetId) : muted.has(pipTarget.targetId)
  return {
    open: true,
    kind: pipTarget.kind,
    targetId: pipTarget.targetId,
    title: s?.title || tab?.title || 'Floating video',
    subtitle: s?.artist || s?.album || (tab?.url ? hostOf(tab.url).replace(/^www\./, '') : ''),
    favicon: tab?.favicon ?? null,
    playing: s?.playing ?? (pipTarget.kind === 'pin' ? pinAudible.has(pipTarget.targetId) : audible.has(pipTarget.targetId)),
    muted: mutedTab,
    currentTime: s?.currentTime ?? 0,
    duration: s?.duration ?? 0,
    playbackRate: s?.playbackRate ?? 1,
    updatedAt: s?.updatedAt ?? Date.now(),
    canPrevious: s?.canPrevious ?? false,
    canNext: s?.canNext ?? false,
    ...tint
  }
}

const lastPipState = new WeakMap<WebContentsView, FloatingVideoState>()

function syncPipUi(force = false): void {
  if (!pipOverlay && !pipPlaceholderAttached) return
  if (pipTarget && !pipResizing && !pipDrag) {
    const s = media.getSession(pipTarget.kind, pipTarget.targetId)
    if (s && s.videoWidth >= 80 && s.videoHeight >= 60 && pipWin && !pipWin.isDestroyed()) {
      const nextAspect = clampAspectRatio(s.videoWidth, s.videoHeight)
      if (Math.abs(nextAspect - pipAspect) > 0.08) {
        pipAspect = nextAspect
        pipWin.setAspectRatio(pipAspect)
        const cur = pipWin.getBounds()
        const wa = screen.getDisplayMatching(cur).workArea
        const next = computeAspectAdjustedBounds({ current: cur, aspectRatio: pipAspect, workArea: wa })
        if (pipWin.isVisible()) {
          animatePipWindow({ fromBounds: cur, toBounds: next, ms: 160 })
        } else {
          pipWin.setBounds(next, false)
        }
        pipRemembered = { x: next.x, y: next.y, width: next.width }
      }
    }
  }
  const state = buildFloatingVideoState()
  for (const view of [pipOverlay, pipPlaceholderAttached ? pipPlaceholderView : null]) {
    if (!view || view.webContents.isDestroyed()) continue
    if (view === pipOverlay && pipClosing) continue
    const previous = lastPipState.get(view)
    if (!force && previous && ((!state.open && !previous.open) || isDeepStrictEqual(previous, state))) continue
    lastPipState.set(view, state)
    sendOverlay(view, { type: 'pip-state', state })
  }
}

/** A still of the tab as it is now, taken before the video is isolated, for the Wake placeholder. */
async function capturePipSnapshot(view: WebContentsView): Promise<PipSnapshot | null> {
  try {
    const img = await view.webContents.capturePage()
    if (img.isEmpty()) return null
    const b = view.getBounds()
    return {
      src: `data:image/jpeg;base64,${img.toJPEG(82).toString('base64')}`,
      width: b.width,
      height: b.height,
      videoRect: null,
      shortcut: shortcutHint('toggleFloatingVideo', settings.shortcuts)
    }
  } catch {
    return null
  }
}

function pipMayShow(): boolean {
  return settings.floatingVideoOverApps || appActive
}

/** Hides the floating video behind other apps, or brings it back, without ending it. */
function syncPipAppVisibility(): void {
  if (!pipTarget || pipClosing || !pipWin || pipWin.isDestroyed()) return
  if (!pipMayShow()) {
    if (pipWin.isVisible()) pipWin.hide()
  } else if (!pipWin.isVisible()) {
    pipWin.setOpacity(1)
    pipWin.showInactive()
  }
}

function setAppActive(active: boolean): void {
  if (appActive === active) return
  appActive = active
  syncPipAppVisibility()
}

/** macOS reports app activation itself; elsewhere it follows the focused window. */
function trackAppActive(window: BaseWindow): void {
  if (IS_MAC) return
  window.on('focus', () => setAppActive(true))
  // Focus moving between Cooper's own windows blurs one before focusing the next.
  window.on('blur', () => setTimeout(() => setAppActive(!!BaseWindow.getFocusedWindow()), 80))
}

async function openFloatingVideo(target: PipTarget, trigger: PipTrigger): Promise<boolean> {
  if (!settings.pictureInPicture) return false
  finishPendingPipClose()
  const view = viewOfTarget(target)
  if (!view || view.webContents.isDestroyed()) return false
  if (samePipTarget(pipTarget, target)) {
    if (trigger === 'manual') pipTrigger = 'manual'
    syncPipUi()
    syncPipAppVisibility()
    return true
  }

  const seq = ++pipSeq
  const session = media.getSession(target.kind, target.targetId)
  // Only a tab that's on screen gets a still; it must be taken before the video is isolated.
  const onScreen = !!win && !win.isDestroyed() && win.contentView.children.includes(view)
  const snapshot = onScreen ? await capturePipSnapshot(view) : null
  if (seq !== pipSeq || view.webContents.isDestroyed()) return false
  const entered = await enterPipInWebContents(view.webContents, {
    preferredFrameId: session?.frameTreeNodeId ?? null,
    requirePlaying: trigger !== 'manual'
  })
  if (seq !== pipSeq || view.webContents.isDestroyed() || !entered.ok) return false

  // Re-verify auto-trigger conditions in case focus/tab changed while probing.
  if (!settings.pictureInPicture || (trigger !== 'manual' && !settings.floatingVideo) ||
      (trigger === 'tab-switch' && samePipTarget(target, activeTabTarget()))) {
    void exitPipInWebContents(view.webContents, entered.frameTreeNodeId)
    return false
  }
  if (trigger === 'blur' && win && !win.isDestroyed() && win.isFocused()) {
    void exitPipInWebContents(view.webContents, entered.frameTreeNodeId)
    return false
  }

  if (pipTarget) {
    closeFloatingVideo({ keepWindow: true })
  }

  pipRevealSeq++
  pipRestorePending = null
  pipTarget = target
  pipTrigger = trigger
  pipFrameId = entered.frameTreeNodeId
  pipAspect = entered.aspectRatio
  pipDismissals.clear(target)
  if (snapshot && entered.videoRect) {
    const z = view.webContents.getZoomFactor() || 1
    const r = entered.videoRect
    snapshot.videoRect = { x: r.x * z, y: r.y * z, width: r.width * z, height: r.height * z }
  }
  pipSnapshot = snapshot
  sendOverlay(ensurePipPlaceholder(), { type: 'pip-snapshot', snapshot: pipSnapshot })

  const w = ensurePipWindow()
  const wasVisible = w.isVisible()
  const wa = screen.getDisplayMatching(win.getBounds()).workArea
  const bounds = computePipBounds({ aspectRatio: pipAspect, workArea: wa, remembered: pipRemembered })

  // If this tab is currently shown inside Cooper's main window, swap in the sleek placeholder card.
  if (win && !win.isDestroyed()) {
    const idx = win.contentView.children.indexOf(view)
    if (idx >= 0) {
      const placeholder = ensurePipPlaceholder()
      if (!win.contentView.children.includes(placeholder)) {
        win.contentView.addChildView(placeholder, idx)
      }
      win.contentView.removeChildView(view)
      pipPlaceholderAttached = true
      placeholder.setBounds(pageRect())
      placeholder.setVisible(!settingsOpen && !downloadsOpen)
    }
  }

  view.setVisible(true) // it may come from behind Settings or Downloads
  view.setBorderRadius(PIP_RADIUS)
  if (!w.contentView.children.includes(view)) {
    w.contentView.addChildView(view, 0)
  }
  w.setAspectRatio(pipAspect)

  if (!wasVisible) {
    const animateIn = !reducedMotion()
    const maxStartY = Math.max(wa.y, wa.y + wa.height - bounds.height - 6)
    const startBounds: PipBounds = animateIn
      ? { ...bounds, y: Math.min(maxStartY, bounds.y + 12) }
      : bounds
    cancelPipAnim()
    w.setOpacity(0)
    w.setBounds(startBounds, false)
    syncPipUi()
    if (pipMayShow()) w.showInactive()
    changed()

    // Wait briefly for Chromium to paint the isolated video at PiP dimensions before fading in.
    await waitForPipFrame(view.webContents, pipFrameId, 55)
    if (seq !== pipSeq || !pipWin || pipWin.isDestroyed() || !samePipTarget(pipTarget, target)) {
      return false
    }
    if (pipResizing || pipDrag) {
      w.setOpacity(1)
      return true
    }
    if (animateIn) {
      animatePipWindow({
        fromBounds: startBounds,
        toBounds: bounds,
        fromOpacity: 0,
        toOpacity: 1,
        ms: 165
      })
    } else {
      w.setOpacity(1)
    }
  } else {
    const cur = w.getBounds()
    syncPipUi()
    changed()
    animatePipWindow({
      fromBounds: cur,
      toBounds: bounds,
      fromOpacity: 1,
      toOpacity: 1,
      ms: 150
    })
  }
  return true
}

function closeFloatingVideo(
  opts: {
    dismiss?: boolean
    instant?: boolean
    returnToTab?: boolean
    keepWindow?: boolean
    skipReattach?: boolean
    destroying?: boolean
  } = {}
): void {
  pipSeq++
  finishPendingPipClose()
  if (!pipTarget) {
    removePipPlaceholder()
    if (!opts.keepWindow && pipWin && !pipWin.isDestroyed() && pipWin.isVisible()) {
      pipWin.hide()
      pipWin.setOpacity(1)
    }
    return
  }

  const target = pipTarget
  const frameId = pipFrameId
  const view = viewOfTarget(target)

  if (opts.dismiss) {
    pipDismissals.mark(target, pipTrackSignature(target))
  }

  pipDrag = null
  pipResizing = false
  pipTarget = null
  pipTrigger = null
  pipFrameId = null

  const reattachViewToActiveTab = (): void => {
    if (!view || view.webContents.isDestroyed() || !win || win.isDestroyed()) return
    if (!win.contentView.children.includes(view)) {
      const phIdx =
        pipPlaceholderAttached && pipPlaceholderView ? win.contentView.children.indexOf(pipPlaceholderView) : -1
      if (phIdx >= 0) win.contentView.addChildView(view, phIdx)
      else stackView(view)
    }
    layout()
    coverTabWhileRestoring(view, frameId)
  }

  const canAnimate =
    !opts.instant &&
    !opts.keepWindow &&
    !opts.skipReattach &&
    !opts.destroying &&
    !appQuitting &&
    !reducedMotion() &&
    !!pipWin &&
    !pipWin.isDestroyed() &&
    pipWin.isVisible()

  if (canAnimate && view && !view.webContents.isDestroyed()) {
    // Bring Cooper forward right away on "Back to tab" while pipWin smoothly fades/glides out
    // with the live video still inside it (never flashing a black empty frame).
    if (opts.returnToTab && win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    }
    const fromBounds = opts.dismiss ? pipWin!.getBounds() : undefined
    const toBounds = fromBounds && pipDismissBounds(fromBounds)
    // Allow even a minimum-sized player to shrink during dismissal.
    if (toBounds) pipWin!.setMinimumSize(Math.min(PIP_MIN_WIDTH, toBounds.width), Math.min(PIP_MIN_HEIGHT, toBounds.height))

    const finalize = () => {
      if (pipWin && !pipWin.isDestroyed()) {
        if (pipWin.contentView.children.includes(view)) pipWin.contentView.removeChildView(view)
        if (pipWin.isVisible()) pipWin.hide()
        if (fromBounds) {
          pipWin.setBounds(fromBounds, false)
          pipWin.setMinimumSize(PIP_MIN_WIDTH, PIP_MIN_HEIGHT)
        }
        pipWin.setOpacity(1)
      }
      if (!view.webContents.isDestroyed()) {
        view.setBorderRadius(pageRadius())
      }
      if (opts.returnToTab) {
        if (samePipTarget(target, activeTabTarget())) {
          reattachViewToActiveTab()
        } else {
          if (!view.webContents.isDestroyed()) {
            pipRestorePending = { target, view, frameId }
          }
          if (target.kind === 'pin') showPin(target.targetId)
          else actions.openResult(target.targetId, false)
        }
        if (win && !win.isDestroyed()) {
          if (win.isMinimized()) win.restore()
          win.show()
          win.focus()
        }
      } else if (samePipTarget(target, activeTabTarget())) {
        reattachViewToActiveTab()
      } else {
        removePipPlaceholder()
        if (!view.webContents.isDestroyed()) {
          void exitPipInWebContents(view.webContents, frameId)
        }
      }
      syncPipUi()
      changed()
    }

    pipClosing = { target, view, frameId, finalize }
    syncPipUi()
    changed()
    animatePipWindow({
      fromBounds,
      toBounds,
      fromOpacity: pipWin!.getOpacity(),
      toOpacity: 0,
      ms: opts.dismiss ? 200 : opts.returnToTab ? 110 : 130,
      // Hold opacity for the first 35% of the shrink, as Peek does.
      opacityEase: opts.dismiss ? (t) => easeOut(Math.max(0, (t - 0.35) / 0.65)) : undefined,
      onDone: () => {
        if (pipClosing?.finalize === finalize) pipClosing = null
        finalize()
      }
    })
    return
  }

  // Immediate / synchronous path (tab-click switch, view teardown, keepWindow, reduced motion).
  cancelPipAnim()
  if (pipWin && !pipWin.isDestroyed() && view && pipWin.contentView.children.includes(view)) {
    pipWin.contentView.removeChildView(view)
  }
  if (!opts.keepWindow && pipWin && !pipWin.isDestroyed() && pipWin.isVisible()) {
    pipWin.hide()
    pipWin.setOpacity(1)
  }
  if (view && !view.webContents.isDestroyed()) {
    view.setBorderRadius(pageRadius())
  }

  if (opts.skipReattach && !opts.destroying && !opts.keepWindow && !appQuitting && view && !view.webContents.isDestroyed()) {
    // Caller (showNode / showPin) is about to attach `view` at full pageRect(); defer restoration
    // until immediately after attach so `view` settles behind the placeholder with zero flash.
    pipRestorePending = { target, view, frameId }
    syncPipUi()
    changed()
    return
  }

  if (opts.returnToTab) {
    if (samePipTarget(target, activeTabTarget())) {
      reattachViewToActiveTab()
    } else {
      if (view && !view.webContents.isDestroyed()) {
        pipRestorePending = { target, view, frameId }
      }
      if (target.kind === 'pin') showPin(target.targetId)
      else actions.openResult(target.targetId, false)
    }
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    }
  } else if (!opts.skipReattach && !opts.destroying && samePipTarget(target, activeTabTarget())) {
    reattachViewToActiveTab()
  } else {
    removePipPlaceholder()
    if (view && !view.webContents.isDestroyed()) {
      void exitPipInWebContents(view.webContents, frameId)
    }
  }

  syncPipUi()
  changed()
}

function isTargetAutoFloatable(target: PipTarget): boolean {
  const s = media.getSession(target.kind, target.targetId)
  if (!s) return false
  const tabMuted = target.kind === 'pin' ? pinMuted.has(target.targetId) : muted.has(target.targetId)
  const tabAudible = target.kind === 'pin' ? pinAudible.has(target.targetId) : audible.has(target.targetId)
  return shouldAutoFloatVideo(
    {
      hasVideo: s.hasVideo,
      playing: s.playing,
      unmutedVideoPlaying: s.unmutedVideoPlaying,
      isShortVideo: s.isShortVideo,
      videoWidth: s.videoWidth,
      videoHeight: s.videoHeight,
      tabMuted,
      audible: tabAudible
    },
    {
      enabled: settings.pictureInPicture && settings.floatingVideo,
      dismissed: pipDismissals.isDismissed(target, pipTrackSignature(target))
    }
  )
}

function maybeAutoFloatTarget(target: PipTarget | null, trigger: Exclude<PipTrigger, 'manual'>): void {
  if (!target || !settings.pictureInPicture || !settings.floatingVideo || samePipTarget(target, pipTarget)) return
  if (trigger === 'tab-switch' && samePipTarget(target, activeTabTarget())) return
  if (trigger === 'blur' && !settings.floatingVideoOverApps) return
  const view = viewOfTarget(target)
  if (!view || view.webContents.isDestroyed()) return
  const tabMuted = target.kind === 'pin' ? pinMuted.has(target.targetId) : muted.has(target.targetId)
  if (tabMuted) return

  if (isTargetAutoFloatable(target)) {
    void openFloatingVideo(target, trigger)
    return
  }

  // If audio just started and the initial video probe hasn't settled yet, probe once immediately.
  const tabAudible =
    target.kind === 'pin'
      ? pinAudible.has(target.targetId) || view.webContents.isCurrentlyAudible()
      : audible.has(target.targetId) || view.webContents.isCurrentlyAudible()
  if (!tabAudible) return
  void media.probe(target.kind, target.targetId, view.webContents, 'playing').then(() => {
    if (trigger === 'tab-switch' && samePipTarget(target, activeTabTarget())) return
    if (trigger === 'blur' && win && !win.isDestroyed() && win.isFocused()) return
    if (isTargetAutoFloatable(target)) void openFloatingVideo(target, trigger)
  })
}

function handleTabTransitionBeforeAttach(nextActive: PipTarget | null): void {
  if (pipClosing && samePipTarget(pipClosing.target, nextActive)) {
    finishPendingPipClose()
  }
  const decision = decideOnTabChange({ currentTarget: pipTarget, currentTrigger: pipTrigger, nextActive })
  if (decision === 'return-inline') {
    closeFloatingVideo({ skipReattach: true })
  } else if (decision === 'upgrade-to-tab-switch') {
    pipTrigger = 'tab-switch'
  }
}

async function toggleFloatingVideo(): Promise<void> {
  if (!settings.pictureInPicture) return
  const active = activeTabTarget()
  if (pipTarget) {
    if (samePipTarget(pipTarget, active)) {
      closeFloatingVideo()
      return
    }
    // On another tab while something is floating: if the active tab itself has a video, float it instead.
    if (active) {
      const ok = await openFloatingVideo(active, 'manual')
      if (ok) return
    }
    closeFloatingVideo({ dismiss: true })
    return
  }
  if (active) {
    const ok = await openFloatingVideo(active, 'manual')
    if (ok) return
  }
  const best = media.findBestVideoSession()
  if (best) {
    const ok = await openFloatingVideo({ kind: best.kind, targetId: best.targetId }, 'manual')
    if (ok) return
  }
  command({ type: 'toast', label: 'No video found to float' }, false)
}

/** Isolated spaces get their own cookies and storage. */
function partitionFor(nodeId: string): string | undefined {
  const path = engine.paths.get(engine.node(nodeId)?.pathId ?? '')
  const space = path && engine.spaces.get(path.spaceId)
  if (!space?.isolated) return undefined
  const partition = `persist:space-${space.id}`
  const s = session.fromPartition(partition)
  downloads.hook(s)
  privacy.hookSession(s, partition)
  void extensions.ensure(s)
  return partition
}

/**
 * Closes pages that moved to a profile with other cookies. They load again, signed in as that profile.
 * True if the page on screen was one of them.
 */
function closeMovedViews(): boolean {
  const showing = attached
  for (const [nodeId, view] of [...pages]) {
    if (!engine.node(nodeId) || !view.webContents || view.webContents.isDestroyed()) continue
    const partition = partitionFor(nodeId)
    if (view.webContents.session === (partition ? session.fromPartition(partition) : session.defaultSession)) continue
    accounts.release(nodeId, true)
    destroyView(nodeId)
  }
  return showing !== attached
}

/** Paths about to move to another profile drop the mailboxes they had open in this one. */
function forgetMovedAccounts(paths: ReturnType<PathEngine['pathsInFolder']>, spaceId: string): void {
  for (const path of paths) {
    if (path.spaceId === spaceId) continue
    for (const node of engine.pathNodes(path.id)) accounts.release(node.id, true)
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

function zoomLevelForPct(pct: number): number {
  return Math.log(pct / 100) / Math.log(1.2)
}

function applyZoom(wc: WebContents, url: string): void {
  wc.setZoomLevel(settings.zoom[hostOf(url)] ?? zoomLevelForPct(settings.defaultZoom))
}

/** Opens a mail link. Pass the page when a page followed it, or null when the person chose to write an email. */
function handleMailto(url: string, page: WebContents | null): boolean {
  if (!/^mailto:/i.test(url)) return false
  const webmail = resolveMailto(url, settings.mailtoHandler)
  if (webmail) openInNewPath(webmail)
  else if (!page) void shell.openExternal(url)
  else void privacy.confirmExternal(page, url, page.getURL()).then(ok => { if (ok) void shell.openExternal(url) })
  return true
}

function protectAccount(wc: WebContents) {
  return closing.has(wc) || editing.has(wc) || captureRequested.has(wc) || uploading(wc) ||
    wc.isBeingCaptured() || wc.isCurrentlyAudible() || hasSignIn(wc)
}

function hasProtectedAccount(id: string) {
  for (const [key, entry] of accounts.parked) {
    if (key.startsWith(id + '|') && protectAccount(entry.view.webContents)) return true
  }
  return false
}

function switchMailboxLink(wc: WebContents, url: string) {
  const target = inboxTarget(wc.getURL(), url)
  if (!target || !mailbox(wc.getURL()) || mailbox(target) === mailbox(wc.getURL())) return false
  setImmediate(() => { if (!wc.isDestroyed()) activateMailbox(wc, target) })
  return true
}

function activateMailbox(wc: WebContents, target: string) {
  privacy.clearNavigationInitiator(wc.id)
  const pin = pinMeta.get(wc)?.pinId
  const id = pin ?? metaOf.get(wc)?.nodeId
  if (!id) { void wc.loadURL(target).catch(() => {}); return }
  const views = pin ? pinViews : pages
  const current = views.get(id)
  if (current?.webContents !== wc) return
  const root = mailbox(wc.getURL())
  if (root && root === mailbox(target)) return
  if (!root || !mailbox(target) || !accounts.park(id, current)) {
    void wc.loadURL(target).catch(() => {})
    return
  }
  const visible = activeWebContents() === wc
  if (win.contentView.children.includes(current)) win.contentView.removeChildView(current)
  views.delete(id)
  const next = accounts.take(id, target)
  if (next.view) views.set(id, next.view)
  const patch = { url: next.url, title: next.view?.webContents.getTitle() || new URL(target).hostname }
  if (pin) {
    pinLoading.delete(id)
    const wc = next.view?.webContents
    if (wc) patch.title = pinActivity.get(wc)?.setTitle(next.url, patch.title) ?? patch.title
    engine.updatePin(id, patch)
  } else {
    loading.delete(id)
    progress.delete(id)
    engine.updateNode(id, { ...patch, scrollY: 0 })
  }
  const view = pin ? ensurePinView(id) : ensureView(id)
  if (view && visible) {
    stackView(view)
    selectExtensionTab(view.webContents)
    layout()
    if (!downloadsOpen && !linkPeekOpen && !settingsOpen && !paletteOpen) view.webContents.focus()
  }
  changed()
}

/** Remembers the initiating page URL for unloaded or newly created nodes until their first load. */
const pendingNodeInitiators = new WeakMap<PathNode, { initiatorUrl: string; targetUrl: string }>()

function recordNodeInitiator(node: PathNode, initiatorUrl: string | undefined, targetUrl = node.url): void {
  if (!initiatorUrl) return
  pendingNodeInitiators.set(node, { initiatorUrl, targetUrl })
}

function pagePopups(wc: WebContents) {
  return popupPolicy(wc, {
    shell: reload => overlayView('peek', reload),
    paint: (view, state) => sendOverlay(view, { type: 'link-peek', state }),
    theme: () => ({ ...activeTint(), reduceMotion: reducedMotion(), pageRadius: pageRadius() }),
    snapshot: capturePeekSnapshot, backdrop: capturePeekBackdrop,
    parent: win, extensions, attach: stackView, hosts: () => settings.signInHosts, native: () => settings.nativeSignIn,
    changed() { if (!appQuitting && !win.isDestroyed()) { layout(); changed() } },
    account: url => activateMailbox(wc, url),
    path(url, initiatorUrl) {
      const node = engine.node(metaOf.get(wc)?.nodeId ?? '')
      const spaceId = engine.pins.get(pinMeta.get(wc)?.pinId ?? '')?.spaceId ??
        engine.paths.get(node?.pathId ?? '')?.spaceId ?? engine.activeSpace.id
      const focus = !downloadsOpen && !settingsOpen && !paletteOpen && wc === (linkPeekPage?.webContents ?? activeWebContents())
      const path = engine.createPath(spaceId, null, { position: settings.newPathPosition, background: !focus })
      const target = engine.addNode(path.id, null, url, { focus })
      recordNodeInitiator(target, initiatorUrl || wc.getURL(), url)
      if (focus) showNode(target.id, true)
      else changed()
    }
  })
}

function createPage(nodeId: string): WebContentsView {
  const view = new WebContentsView({
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      disableHtmlFullscreenWindowResize: IS_MAC,
      scrollBounce: IS_MAC,
      preload: join(__dirname, '../preload/page.js'),
      partition: partitionFor(nodeId)
    }
  })
  view.setBorderRadius(pageRadius())
  view.setBackgroundColor('#ffffff')
  watchPageFullscreen(view)
  const wc = view.webContents
  privacy.attachWebContents(wc)
  wc.on('before-input-event', (e, i) => {
    if (readerStates.get(wc) !== 'open' && handleFullscreenEsc(i)) e.preventDefault()
  })
  wc.on('update-target-url', (_e, url) => {
    if (pages.get(meta.nodeId) !== view) return
    if (meta.nodeId !== attached) return
    setHoveredLink(url)
  })
  wc.on('did-navigate', () => {
    if (pages.get(meta.nodeId) === view && meta.nodeId === attached) setHoveredLink('')
  })
  extensions.addTab(wc)
  wc.on('context-menu', (_e, params) => pageMenu(wc, params))
  const meta: PageMeta = { nodeId, programmatic: false, lastGesture: 0, traversing: false, endedAt: 0, autoplay: false }
  metaOf.set(wc, meta)
  watchReader(wc)
  watchPicture(wc)

  wc.on('will-navigate', (e, url) => {
    if (switchMailboxLink(wc, url)) { e.preventDefault(); return }
    if (handleMailto(url, wc)) e.preventDefault()
  })
  wc.on('did-navigate', (_e, url) => {
    if (pages.get(meta.nodeId) !== view) return
    clearTlsError(wc)
    forgetDocument(wc)
    if (isFloatingTarget('node', meta.nodeId)) closeFloatingVideo()
    pipDismissals.clear({ kind: 'node', targetId: meta.nodeId })
    media.onNavigated('node', meta.nodeId)
    applyZoom(wc, url)
    onNavigate(meta, url)
    bumpProgress(meta.nodeId, 0.45)
  })
  wc.on('dom-ready', () => {
    if (pages.get(meta.nodeId) !== view) return
    bumpProgress(meta.nodeId, 0.75)
    syncPageDark(wc)
  })
  wc.on('did-finish-load', () => syncPageDark(wc))
  forgetDarkOnNavigation(wc)
  wc.on('did-frame-finish-load', (_e, isMainFrame) => isMainFrame && bumpProgress(meta.nodeId, 0.9))
  wc.on('found-in-page', (_e, r) => {
    if (pages.get(meta.nodeId) !== view) return
    if (findOpen && attached === meta.nodeId)
      sendOverlay(findBar, {
        type: 'find-result',
        result: { active: r.activeMatchOrdinal, total: r.matches }
      })
  })
  wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    if (pages.get(meta.nodeId) !== view) return
    if (!isMainFrame) return
    onNavigate(meta, url, true)
    if (media.isActive('node', meta.nodeId)) {
      setTimeout(() => !wc.isDestroyed() && void media.probe('node', meta.nodeId, wc), 350)
    }
    if (isFloatingTarget('node', meta.nodeId)) {
      setTimeout(() => {
        if (!wc.isDestroyed() && isFloatingTarget('node', meta.nodeId)) {
          void enterPipInWebContents(wc, { preferredFrameId: pipFrameId, requirePlaying: false })
        }
      }, 400)
    }
    changed()
  })
  wc.on('page-title-updated', (_e, title) => {
    if (pages.get(meta.nodeId) !== view) return
    engine.updateNode(meta.nodeId, { title })
    changed()
  })
  wc.on('page-favicon-updated', (_e, icons) => {
    rememberIcon(wc, icons[0])
    if (pages.get(meta.nodeId) !== view) return
    engine.updateNode(meta.nodeId, { favicon: sanitizeUiImageUrl(icons[0]) })
    changed()
  })
  wc.on('audio-state-changed', (e) => {
    if (pages.get(meta.nodeId) !== view) return
    if (e.audible) audible.add(meta.nodeId)
    else audible.delete(meta.nodeId)
    media.onAudioState('node', meta.nodeId, wc, e.audible)
    changed()
  })
  wc.on('media-started-playing', () => {
    if (pages.get(meta.nodeId) !== view) return
    pipDismissals.clear({ kind: 'node', targetId: meta.nodeId })
    media.onMediaStarted('node', meta.nodeId, wc)
  })
  wc.on('media-paused', () => {
    if (pages.get(meta.nodeId) !== view) return
    media.onMediaPaused('node', meta.nodeId, wc)
  })
  wc.on('did-start-loading', () => {
    if (pages.get(meta.nodeId) !== view) return
    clearTlsError(wc)
    loading.add(meta.nodeId)
    progress.set(meta.nodeId, 0.12)
    changed()
  })
  wc.on('did-stop-loading', () => {
    if (pages.get(meta.nodeId) !== view) return
    loading.delete(meta.nodeId)
    if (attached === meta.nodeId && pinReadyAt !== Infinity) pinReadyAt = Date.now() + 3000
    progress.delete(meta.nodeId)
    changed()
  })
  const handlePopup = pagePopups(wc)
  wc.setWindowOpenHandler(details => {
    const decision = handlePopup(details)
    if (decision) return decision
    const { url, disposition } = details
    const initiator = details.referrer?.url || wc.getURL()
    if (handleMailto(url, wc)) return { action: 'deny' }
    if (isExternalAppScheme(url)) {
      void privacy.confirmExternal(wc, url, wc.getURL()).then(ok => { if (ok) void shell.openExternal(url) })
      return { action: 'deny' }
    }
    const openerIsLocal = URL.parse(wc.getURL())?.protocol === 'file:'
    if (disposition === 'new-window') {
      if (settings.shiftClickPeek && shiftHeld) {
        if (isHttpUrl(url)) openLinkPeek(url, meta.nodeId, initiator)
        return { action: 'deny' }
      }
      if (!isAllowedWindowOpenUrl(url, {
        allowBlank: true,
        allowWebBlob: true,
        canOpenExtension: u => extensions.mayOpen(wc, u)
      })) return { action: 'deny' }
      // Real popups (OAuth, payment) need their opener, so let them open.
      return { action: 'allow', overrideBrowserWindowOptions: HARDENED_POPUP_WINDOW_OPTIONS }
    }
    if (!isAllowedWindowOpenUrl(url, {
      allowWebBlob: true,
      allowLocalFile: openerIsLocal,
      canOpenExtension: u => extensions.mayOpen(wc, u)
    })) {
      return { action: 'deny' }
    }
    const parent = engine.node(meta.nodeId)
    if (!parent) return { action: 'deny' }
    // Middle-click arrives as background-tab, and so does a ⌘-click that didn't stay on the page.
    if (disposition === 'background-tab') {
      if (settings.cmdClickLink === 'new-path') {
        openInNewPath(url, undefined, initiator)
        return { action: 'deny' }
      }
      const child = engine.addNode(parent.pathId, parent.id, url, { focus: false })
      recordNodeInitiator(child, initiator, url)
      if (settings.cmdClickLink === 'foreground') showNode(child.id)
      else {
        peekTitle(child.id)
        changed()
      }
      return { action: 'deny' }
    }
    const child = engine.addNode(parent.pathId, parent.id, url, { focus: false })
    recordNodeInitiator(child, initiator, url)
    showNode(child.id)
    return { action: 'deny' }
  })
  return view
}

/**
 * A page opened in the background isn't loaded, so fetch just its head for
 * a real title and icon. Skipped if the page loads (and names itself) first.
 * Concurrency-limited so startup doesn't burst dozens of parallel fetches.
 */
const MAX_PEEK_CONCURRENCY = 4
const peekQueue: string[] = []
const peekQueued = new Set<string>()
let peekRunning = 0

function pumpPeekQueue(): void {
  while (peekRunning < MAX_PEEK_CONCURRENCY && peekQueue.length > 0) {
    const nodeId = peekQueue.shift()!
    peekQueued.delete(nodeId)
    const node = engine.node(nodeId)
    if (!node || node.title || pages.has(nodeId)) continue
    const url = node.url
    const partition = partitionFor(nodeId)
    const pendingInit = pendingNodeInitiators.get(node)
    const initiatorUrl = pendingInit && pendingInit.targetUrl === url ? pendingInit.initiatorUrl : undefined
    peekRunning++
    void peekPage(partition ? session.fromPartition(partition) : session.defaultSession, url, initiatorUrl)
      .then((head) => {
        const n = engine.node(nodeId)
        if (!head?.title || !n || n.title || n.url !== url || pages.has(nodeId)) return
        engine.updateNode(nodeId, { title: head.title, favicon: n.favicon ?? sanitizeUiImageUrl(head.icon) })
        changed()
      })
      .finally(() => {
        peekRunning--
        pumpPeekQueue()
      })
  }
}

function peekTitle(nodeId: string): void {
  const node = engine.node(nodeId)
  if (!node || node.title || pages.has(nodeId) || peekQueued.has(nodeId)) return
  peekQueued.add(nodeId)
  peekQueue.push(nodeId)
  pumpPeekQueue()
}

// Plain links are handled before commit. A committed form, redirect or history
// traversal already belongs to this page and must never be replayed as a GET.
function onNavigate(meta: PageMeta, url: string, inPage = false): void {
  const node = engine.node(meta.nodeId)
  const wc = pages.get(meta.nodeId)?.webContents
  if (!node || !wc) return
  const initial = meta.programmatic
  meta.programmatic = false
  const from = node.url
  const detour = engine.inDetour(node.id)
  const decision = decideNavigation({
    fromUrl: from, toUrl: url, inDetour: detour, userGesture: false, replaced: false,
    extraAuthHosts: settings.signInHosts
  })
  const traversal = meta.traversing
  meta.traversing = false
  const autoplay = !initial && !traversal && decision === 'merge' &&
    Date.now() - meta.endedAt < 10_000 && meta.lastGesture <= meta.endedAt &&
    videoTransition(from, url) && linkMode(from, settings) === 'branch'
  if (url !== from) meta.endedAt = 0

  if (decision === 'detour-start') {
    engine.startDetour(node.id)
  } else if (decision === 'detour-end') {
    engine.endDetour(node.id)
    // Don't expose intermediate login screens through Back or Forward.
    const h = wc.navigationHistory
    for (let i = h.length() - 1; i >= 0; i--) {
      if (i !== h.getActiveIndex() && isAuthUrl(h.getEntryAtIndex(i).url, settings.signInHosts)) h.removeEntryAtIndex(i)
    }
  }

  const mayTransfer = !node.keepLoaded && !editing.has(wc) && !uploading(wc) && !captureRequested.has(wc)
  if (autoplay && !meta.autoplay && mayTransfer) {
    // The player already advanced. Transfer it once, keeping the original row.
    const child = engine.addNode(node.pathId, node.id, url, { focus: false })
    meta.autoplay = true
    rekey(node.id, child.id)
    if (attached === child.id) engine.select(child.id)
    wc.navigationHistory.clear()
  } else {
    if (autoplay && meta.autoplay) wc.navigationHistory.clear()
    else if (!inPage && !initial) meta.autoplay = false
    if (url !== from) engine.updateNode(node.id, { url })
  }
  changed()
}

/** The view that showed `from` now shows `to`; `from` becomes unloaded. */
function rekey(from: string, to: string): void {
  const view = pages.get(from)
  if (!view) return
  pages.delete(from)
  pages.set(to, view)
  metaOf.get(view.webContents)!.nodeId = to
  const target = engine.node(to)
  if (target) activity.set(target, { since: Date.now(), visits: (activity.get(target)?.visits ?? 0) + 1 })
  if (attached === from) {
    attached = to
    recentTabs.visit('node', to)
  }
  if (loading.delete(from)) loading.add(to)
  if (audible.delete(from)) audible.add(to)
  if (muted.delete(from)) muted.add(to)
  media.rekeyNode(from, to)
  pipDismissals.rekeyNode(from, to)
  if (pipTarget?.kind === 'node' && pipTarget.targetId === from) {
    pipTarget = { kind: 'node', targetId: to }
  }
  if (pipClosing?.target.kind === 'node' && pipClosing.target.targetId === from) {
    pipClosing.target = { kind: 'node', targetId: to }
  }
  if (pipRestorePending?.target.kind === 'node' && pipRestorePending.target.targetId === from) {
    pipRestorePending.target = { kind: 'node', targetId: to }
  }
  const p = progress.get(from)
  if (p !== undefined) {
    progress.delete(from)
    progress.set(to, p)
  }
}

/** Pages Cooper itself is closing; their 'destroyed' is not an extension closing a tab. */
const closing = new WeakSet<WebContents>()

function destroyView(nodeId: string): void {
  accounts.release(nodeId)
  const view = pages.get(nodeId)
  if (!view) return
  if (pipClosing && samePipTarget(pipClosing.target, { kind: 'node', targetId: nodeId })) finishPendingPipClose()
  if (pipRestorePending && samePipTarget(pipRestorePending.target, { kind: 'node', targetId: nodeId })) pipRestorePending = null
  if (isFloatingTarget('node', nodeId)) closeFloatingVideo({ skipReattach: true, destroying: true })
  pipDismissals.clear({ kind: 'node', targetId: nodeId })
  // After an automatic close Electron has already cleared view.webContents.
  const wc = view.webContents
  if (wc) closing.add(wc)
  pages.delete(nodeId)
  loading.delete(nodeId)
  progress.delete(nodeId)
  audible.delete(nodeId)
  muted.delete(nodeId)
  media.remove('node', nodeId)
  if (attached === nodeId) {
    if (win.contentView.children.includes(view)) win.contentView.removeChildView(view)
    removePipPlaceholder()
    attached = null
    setHoveredLink('')
  }
  if (wc && !wc.isDestroyed()) wc.close()
}

function detach(): void {
  dismissAutofill()
  if (watchingAgentTabId) {
    const aview = agentBrowser.getView(watchingAgentTabId)
    if (aview && win.contentView.children.includes(aview)) win.contentView.removeChildView(aview)
    agentBrowser.returnFromWatch(watchingAgentTabId)
    watchingAgentTabId = null
    resumeAfterWatch = null
  }
  void takePicture()
  const leaving = attached && engine.node(attached)
  if (leaving) activity.set(leaving, { since: Date.now(), visits: activity.get(leaving)?.visits ?? 1 })
  removePipPlaceholder()
  const view = attached ? pages.get(attached) : undefined
  if (view && win.contentView.children.includes(view)) win.contentView.removeChildView(view)
  attached = null
  const pview = activePinId ? pinViews.get(activePinId) : undefined
  if (pview && win.contentView.children.includes(pview)) win.contentView.removeChildView(pview)
  activePinId = null
  setHoveredLink('')
  layoutSignIns(undefined, pageRect())
}

const pinUsage = new Map<string, PinUsage>()
const warming = new Map<string, { started: number; left?: number }>()
const deferredPins = new Set<string>()
let hoverPinId: string | null = null
let pinHoverTimer: ReturnType<typeof setTimeout> | undefined
let pinTimer: ReturnType<typeof setTimeout> | undefined
let systemGiB = 0
let pinReadyAt = Infinity
let nextPinAt = 0
let lastForeground: number | undefined
let lastProfile: string | null = null

function savePinUsage() {
  for (const id of pinUsage.keys()) if (!engine.pins.has(id)) pinUsage.delete(id)
  store.setMeta('pinUsage', JSON.stringify([...pinUsage]))
}

function schedulePins(delay = 0) {
  if (appQuitting || pinReadyAt === Infinity || (!engine.pins.size && !warming.size)) return
  clearTimeout(pinTimer)
  pinTimer = setTimeout(preparePins, delay)
  pinTimer.unref()
}

function preparePins() {
  if (appQuitting || win.isDestroyed()) return
  const now = Date.now()
  const foreground = activeWebContents()
  const profile = engine.activeSpace.id
  if (foreground?.id !== lastForeground || lastProfile !== profile || foreground?.isLoadingMainFrame()) {
    lastForeground = foreground?.id
    lastProfile = profile
    pinReadyAt = now + 3000
  }
  const limit = budget(settings, systemGiB, powerMonitor.isOnBatteryPower())
  const onHover = hoverOnly(settings)
  let count = 0
  let loading = false
  let leaving = false
  for (const [id, state] of warming) {
    const pin = engine.pins.get(id)
    const keep = pinUsage.get(id)?.keep
    const busy = pinLoading.has(id) || pinViews.get(id)?.webContents.isLoadingMainFrame()
    if (busy && now - state.started > 30000) deferredPins.add(id)
    if (pin?.spaceId !== profile) state.left ??= now
    else state.left = undefined
    if (!pin || deferredPins.has(id) || (state.left && (busy || now - state.left >= 5000)) ||
        (!keep && (pressure !== 'normal' || count >= limit ||
          (onHover && id !== hoverPinId && (hoverPinId || now - state.started > 30000))))) {
      destroyPinView(id)
      continue
    }
    if (state.left) leaving = true
    if (!keep) count++
    if (busy) loading = true
  }
  if (loading || leaving) return schedulePins(1000)
  if (pressure !== 'normal' || win.isMinimized() || !win.isVisible()) return
  if (foreground?.isLoadingMainFrame()) return schedulePins(500)
  const wait = Math.max(pinReadyAt, nextPinAt) - now
  if (wait > 0) return schedulePins(wait)
  const pins = rankedPins(engine.pinsInSpace(profile), pinUsage, hoverPinId, now)
  const candidate = pins.find(p => (pinUsage.get(p.id)?.keep || (count < limit && (!onHover || p.id === hoverPinId))) &&
    !pinViews.has(p.id) && !deferredPins.has(p.id) && eligible(p.pinnedUrl, settings.signInHosts))
  if (!candidate) return
  samplePressure()
  if (pressure !== 'normal') return schedulePins()
  warming.set(candidate.id, { started: now })
  ensurePinView(candidate.id, true)
  schedulePins(1000)
}

/** When each pin was last on screen. */
const pinSeen = new WeakMap<WebContentsView, number>()

function reclaimPins() {
  const now = Date.now()
  const candidates = []
  for (const [id, view] of pinViews) {
    const wc = view.webContents
    if (id === activePinId || !pinSeen.has(view)) pinSeen.set(view, now)
    if (warming.has(id) || wc.isDestroyed()) continue
    if (id !== activePinId && editing.has(wc)) wc.send('cooper:check-drafts')
    candidates.push({
      id, idleMs: now - pinSeen.get(view)!,
      protected: id === activePinId || !!pinUsage.get(id)?.keep ||
        closing.has(wc) || hasSignIn(wc) || hasProtectedAccount(id) || isFloatingTarget('pin', id) ||
        editing.has(wc) || uploading(wc) || captureRequested.has(wc) || wc.isBeingCaptured() ||
        pinAudible.has(id) || wc.isCurrentlyAudible() || media.isPlaying('pin', id)
    })
  }
  const id = sleepyPin(settings.memoryMode, pressure, candidates)
  if (!id) return
  const view = pinViews.get(id)!
  const wc = view.webContents
  closing.add(wc)
  const complete = () => {
    if (appQuitting || pinViews.get(id) !== view) return
    const selected = activePinId === id
    destroyPinView(id)
    deferredPins.add(id) // or preloading would wake it again
    if (selected) showPin(id)
    else changed()
  }
  wc.once('will-prevent-unload', () => {
    closing.delete(wc)
    objectToClose(wc)
    wc.off('destroyed', complete)
  })
  wc.once('destroyed', complete)
  wc.close({ waitForBeforeUnload: true })
}

function destroyPinView(pinId: string): void {
  warming.delete(pinId)
  accounts.release(pinId)
  const view = pinViews.get(pinId)
  if (!view) return
  if (pipClosing && samePipTarget(pipClosing.target, { kind: 'pin', targetId: pinId })) finishPendingPipClose()
  if (pipRestorePending && samePipTarget(pipRestorePending.target, { kind: 'pin', targetId: pinId })) pipRestorePending = null
  if (isFloatingTarget('pin', pinId)) closeFloatingVideo({ skipReattach: true, destroying: true })
  pipDismissals.clear({ kind: 'pin', targetId: pinId })
  // After an automatic close Electron has already cleared view.webContents.
  const wc = view.webContents
  if (wc) closing.add(wc)
  pinViews.delete(pinId)
  pinLoading.delete(pinId)
  pinAudible.delete(pinId)
  pinMuted.delete(pinId)
  media.remove('pin', pinId)
  if (activePinId === pinId) {
    if (win.contentView.children.includes(view)) win.contentView.removeChildView(view)
    removePipPlaceholder()
    activePinId = null
    setHoveredLink('')
  }
  if (wc && !wc.isDestroyed()) wc.close()
}

function partitionForSpace(spaceId: string): string | undefined {
  const space = engine.spaces.get(spaceId)
  if (!space?.isolated) return undefined
  const partition = `persist:space-${space.id}`
  const s = session.fromPartition(partition)
  downloads.hook(s)
  privacy.hookSession(s, partition)
  void extensions.ensure(s)
  return partition
}

/** Creates and loads a Pinned Tab's live view. External/new-tab links open in Peek instead of spawning paths. */
function ensurePinView(pinId: string, background = false): WebContentsView | null {
  const existing = pinViews.get(pinId)
  if (existing && !existing.webContents.isDestroyed()) return existing
  const pin = engine.pins.get(pinId)
  if (!pin) return null

  const view = new WebContentsView({
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      disableHtmlFullscreenWindowResize: IS_MAC,
      scrollBounce: IS_MAC,
      preload: join(__dirname, '../preload/page.js'),
      partition: partitionForSpace(pin.spaceId)
    }
  })
  view.setBorderRadius(pageRadius())
  view.setBackgroundColor('#ffffff')
  watchPageFullscreen(view)
  const wc = view.webContents
  privacy.attachWebContents(wc)
  extensions.addTab(wc)
  const pmeta = { pinId, lastGesture: 0 }
  pinMeta.set(wc, pmeta)
  pinActivity.set(wc, new PinActivity())
  watchReader(wc)
  watchPicture(wc)
  pinViews.set(pinId, view)
  if (background) {
    wc.setAudioMuted(true)
    const defer = () => {
      if (!speculative.has(wc) || pinViews.get(pinId) !== view) return
      deferredPins.add(pinId)
      schedulePins()
    }
    speculative.set(wc, defer)
    wc.on('will-redirect', (event, url) => {
      if (speculative.has(wc) && !eligible(url, settings.signInHosts)) {
        event.preventDefault()
        defer()
      }
    })
    wc.on('render-process-gone', defer)
    wc.on('did-fail-load', (_e, code, _reason, _url, main) => {
      if (main && code !== -3) defer()
    })
  }

  wc.on('before-input-event', (e, i) => {
    if (readerStates.get(wc) !== 'open' && handleFullscreenEsc(i)) e.preventDefault()
  })
  wc.on('update-target-url', (_e, url) => {
    if (pinViews.get(pinId) !== view || speculative.has(wc)) return
    if (activePinId !== pinId) return
    setHoveredLink(url)
  })
  wc.on('did-navigate', () => {
    if (pinViews.get(pinId) === view && activePinId === pinId) setHoveredLink('')
  })
  wc.on('context-menu', (_e, params) => pageMenu(wc, params))
  wc.on('will-navigate', (e, url) => {
    if (speculative.has(wc)) {
      if (!eligible(url, settings.signInHosts)) { e.preventDefault(); speculative.get(wc)?.() }
      return
    }
    if (switchMailboxLink(wc, url)) { e.preventDefault(); return }
    if (handleMailto(url, wc)) {
      e.preventDefault()
      return
    }
    const curPin = engine.pins.get(pinId)
    if (!curPin) return
    const isGesture = Date.now() - pmeta.lastGesture < GESTURE_MS
    if (!isGesture) return
    const targetSite = siteOf(url)
    const homeSite = siteOf(curPin.pinnedUrl)
    const curSite = siteOf(curPin.url)
    if (targetSite && targetSite !== homeSite && targetSite !== curSite &&
        !isAuthUrl(curPin.url, settings.signInHosts) && !isAuthUrl(url, settings.signInHosts)) {
      e.preventDefault()
      openLinkPeek(url, undefined, wc.getURL())
    }
  })
  wc.on('did-start-loading', () => {
    if (pinViews.get(pinId) !== view) return
    pinLoading.add(pinId)
    if (speculative.has(wc)) return
    changed()
  })
  wc.on('did-stop-loading', () => {
    if (pinViews.get(pinId) !== view) return
    pinLoading.delete(pinId)
    if (speculative.has(wc)) {
      nextPinAt = Date.now() + 2000
      schedulePins()
      return
    }
    if (activePinId === pinId) {
      if (pinReadyAt !== Infinity) pinReadyAt = Date.now() + 3000
    }
    changed()
  })
  wc.on('did-start-loading', () => {
    if (pinViews.get(pinId) !== view || speculative.has(wc)) return
    clearTlsError(wc)
  })
  wc.on('did-navigate', (_e, url) => {
    pinActivity.set(wc, new PinActivity())
    forgetDocument(wc)
    if (pinViews.get(pinId) !== view || speculative.has(wc)) return
    clearTlsError(wc)
    if (isFloatingTarget('pin', pinId)) closeFloatingVideo()
    pipDismissals.clear({ kind: 'pin', targetId: pinId })
    media.onNavigated('pin', pinId)
    applyZoom(wc, url)
    engine.updatePin(pinId, { url })
    changed()
  })
  wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    if (pinViews.get(pinId) !== view || speculative.has(wc)) return
    if (!isMainFrame) return
    engine.updatePin(pinId, { url })
    if (media.isActive('pin', pinId)) {
      setTimeout(() => !wc.isDestroyed() && void media.probe('pin', pinId, wc), 350)
    }
    if (isFloatingTarget('pin', pinId)) {
      setTimeout(() => {
        if (!wc.isDestroyed() && isFloatingTarget('pin', pinId)) {
          void enterPipInWebContents(wc, { preferredFrameId: pipFrameId, requirePlaying: false })
        }
      }, 400)
    }
    changed()
  })
  wc.on('page-title-updated', (_e, title) => {
    const plainTitle = pinActivity.get(wc)!.setTitle(wc.getURL(), title)
    if (pinViews.get(pinId) !== view || speculative.has(wc)) return
    if (!pin.customTitle && pin.title !== plainTitle) engine.updatePin(pinId, { title: plainTitle })
    changed()
  })
  wc.on('page-favicon-updated', (_e, icons) => {
    rememberIcon(wc, icons[0])
    const fallback = pinActivity.get(wc)!.setIcon(sanitizeUiImageUrl(icons[0]))
    if (pinViews.get(pinId) !== view || speculative.has(wc)) return
    if (fallback && fallback !== pin.favicon) engine.updatePin(pinId, { favicon: fallback })
    changed()
  })
  wc.on('audio-state-changed', (e) => {
    if (pinViews.get(pinId) !== view || speculative.has(wc)) return
    if (e.audible) pinAudible.add(pinId)
    else pinAudible.delete(pinId)
    media.onAudioState('pin', pinId, wc, e.audible)
    changed()
  })
  wc.on('media-started-playing', () => {
    speculative.get(wc)?.()
    if (pinViews.get(pinId) !== view || speculative.has(wc)) return
    pipDismissals.clear({ kind: 'pin', targetId: pinId })
    media.onMediaStarted('pin', pinId, wc)
    changed()
  })
  wc.on('media-paused', () => {
    if (pinViews.get(pinId) !== view || speculative.has(wc)) return
    media.onMediaPaused('pin', pinId, wc)
    changed()
  })
  wc.on('dom-ready', () => syncPageDark(wc))
  wc.on('did-finish-load', () => syncPageDark(wc))
  forgetDarkOnNavigation(wc)
  wc.on('found-in-page', (_e, r) => {
    if (pinViews.get(pinId) !== view || speculative.has(wc)) return
    if (findOpen && activePinId === pinId) {
      sendOverlay(findBar, {
        type: 'find-result',
        result: { active: r.activeMatchOrdinal, total: r.matches }
      })
    }
  })
  const handlePopup = pagePopups(wc)
  wc.setWindowOpenHandler(details => {
    if (speculative.has(wc)) { speculative.get(wc)?.(); return { action: 'deny' } }
    const decision = handlePopup(details)
    if (decision) return decision
    const { url, disposition } = details
    const initiator = details.referrer?.url || wc.getURL()
    if (handleMailto(url, wc)) return { action: 'deny' }
    if (isExternalAppScheme(url)) {
      void privacy.confirmExternal(wc, url, wc.getURL()).then(ok => { if (ok) void shell.openExternal(url) })
      return { action: 'deny' }
    }
    const openerIsLocal = URL.parse(wc.getURL())?.protocol === 'file:'
    if (disposition === 'new-window') {
      if (settings.shiftClickPeek && shiftHeld) {
        if (isHttpUrl(url)) openLinkPeek(url, undefined, initiator)
        return { action: 'deny' }
      }
      if (!isAllowedWindowOpenUrl(url, {
        allowBlank: true,
        allowWebBlob: true,
        canOpenExtension: u => extensions.mayOpen(wc, u)
      })) return { action: 'deny' }
      return { action: 'allow', overrideBrowserWindowOptions: HARDENED_POPUP_WINDOW_OPTIONS }
    }
    if (!isAllowedWindowOpenUrl(url, {
      allowWebBlob: true,
      allowLocalFile: openerIsLocal,
      canOpenExtension: u => extensions.mayOpen(wc, u)
    })) {
      return { action: 'deny' }
    }
    if (disposition === 'background-tab') {
      openInNewPath(url, undefined, initiator)
      return { action: 'deny' }
    }
    // New-tab links from a pinned tab always open in Peek (no path clutter).
    if (isHttpUrl(url)) openLinkPeek(url, undefined, initiator)
    else openInNewPath(url, undefined, initiator)
    return { action: 'deny' }
  })

  if (background) {
    void wc.loadURL(pin.pinnedUrl).catch(() => {
      // Chromium aborts navigation before will-download. Keep the initiator alive
      // through that event so the session can identify and cancel the transfer.
      setTimeout(() => {
        if (!wc.isDestroyed() && !wc.isLoading() && !wc.getURL()) speculative.get(wc)?.()
      }, 1500)
    })
  } else void wc.loadURL(pin.url || pin.pinnedUrl)
  return view
}

function showPin(pinId: string): void {
  const pin = engine.pins.get(pinId)
  if (!pin) return
  const leaving = activeTabTarget()
  const nextTarget: PipTarget = { kind: 'pin', targetId: pinId }
  handleTabTransitionBeforeAttach(nextTarget)
  closeLinkPeek(false, true)
  hideDownloads(false)
  if (settingsOpen && !holdSettings) hideSettings(false)
  if (engine.activeSpaceId !== pin.spaceId) engine.switchSpace(pin.spaceId)
  const usage = pinUsage.get(pinId) ?? {}
  if (activePinId !== pinId) {
    const now = Date.now()
    pinUsage.set(pinId, { keep: usage.keep, score: weight(usage, now) + 1, last: now })
    savePinUsage()
  }
  clearTimeout(pinHoverTimer)
  hoverPinId = null
  if (deferredPins.delete(pinId) && warming.has(pinId)) {
    destroyPinView(pinId)
    engine.resetPin(pinId)
  }
  if (warming.delete(pinId)) {
    const wc = pinViews.get(pinId)!.webContents
    speculative.delete(wc)
    wc.setAudioMuted(false)
    const url = wc.getURL() || pin.pinnedUrl
    engine.updatePin(pinId, { url, title: pinActivity.get(wc)!.setTitle(url, wc.getTitle()) || pin.title })
    applyZoom(wc, url)
  }
  const view = ensurePinView(pinId)
  if (!view) return
  recentTabs.visit('pin', pinId)
  if (activePinId !== pinId) {
    closeFind()
    detach()
    stackView(view)
    activePinId = pinId
    selectExtensionTab(view.webContents)
  }
  layout()
  applyPendingPipRestore(nextTarget)
  changed()
  focusPage()
  maybeAutoFloatTarget(leaving, 'tab-switch')
}

/** The node's live page, creating and loading it if it was unloaded. */
function ensureView(nodeId: string): WebContentsView | null {
  const node = engine.node(nodeId)
  if (!node) return null
  let view = pages.get(nodeId)
  if (!view) {
    view = createPage(nodeId)
    pages.set(nodeId, view)
    metaOf.get(view.webContents)!.programmatic = true
    restoreScroll(view.webContents, node.scrollY)
    const saved = unloadedHistories.get(node)
    unloadedHistories.delete(node)
    const pendingInit = pendingNodeInitiators.get(node)
    pendingNodeInitiators.delete(node)
    if (saved && saved.entries[saved.index ?? 0]?.url === node.url) {
      privacy.clearNavigationInitiator(view.webContents.id)
      void view.webContents.navigationHistory.restore(saved)
    } else {
      if (pendingInit && pendingInit.targetUrl === node.url) {
        privacy.setNavigationInitiator(view.webContents.id, pendingInit.initiatorUrl, node.url)
      } else {
        privacy.clearNavigationInitiator(view.webContents.id)
      }
      void view.webContents.loadURL(node.url)
    }
    prefetchable.delete(node)
    activity.set(node, { since: Date.now(), visits: activity.get(node)?.visits ?? 0 })
  }
  return view
}

let pressure: Pressure = 'normal'
let hoverTimer: NodeJS.Timeout | undefined
let prefetch: AbortController | undefined

function cancelPrefetch(): void {
  clearTimeout(hoverTimer)
  prefetch?.abort()
  prefetch = undefined
}

function hoverPage(id: string | null): void {
  cancelPrefetch()
  if (!id || pressure !== 'normal' || settings.memoryMode === 'saver') return
  const node = engine.node(id)
  if (!node || pages.has(id) || prefetchable.get(node) !== node.url || isAuthUrl(node.url, settings.signInHosts)) return
  hoverTimer = setTimeout(async () => {
    if (engine.node(id) !== node || pages.has(id) || prefetchable.get(node) !== node.url || !win.isFocused()) return
    const partition = partitionFor(id)
    const ses = partition ? session.fromPartition(partition) : session.defaultSession
    const controller = new AbortController()
    prefetch = controller
    const timeout = setTimeout(() => controller.abort(), 5000)
    try {
      // Warm the HTTP cache without running scripts, opening a tab or sending credentials.
      const response = await ses.fetch(node.url, {
        credentials: 'omit', redirect: 'error', signal: controller.signal, headers: { Purpose: 'prefetch' }
      })
      const reader = response.body?.getReader()
      if (!reader) return
      let bytes = 0
      while (bytes < 2 * 1024 * 1024) {
        const { done, value } = await reader.read()
        if (done) return
        bytes += value.byteLength
      }
      await reader.cancel()
    } catch {
      // Hover cancellation, redirects and offline pages use normal navigation on click.
    } finally {
      clearTimeout(timeout)
      if (prefetch === controller) prefetch = undefined
    }
  }, 300)
}

function samplePressure() {
  const info = process.getSystemMemoryInfo()
  const available = info.available || info.free + (info.fileBacked || 0)
  const sizes = new Map(app.getAppMetrics().map((p) => [p.pid, p.memory.workingSetSize]))
  const footprint = [...sizes.values()].reduce((a, b) => a + b, 0)
  pressure = pressureLevel(info.total, available, footprint, pressure)
  return sizes
}

function manageMemory(): void {
  if (appQuitting || win.isDestroyed() || (!pages.size && !accounts.parked.size && !engine.pins.size)) return
  const sizes = samplePressure()
  schedulePins()
  reclaimPins()
  if (pressure !== 'normal' || settings.memoryMode === 'saver') cancelPrefetch()
  const current = attached ? engine.node(attached) : null
  const now = Date.now()
  const candidates: Candidate[] = []
  for (const [id, view] of pages) {
    const node = engine.node(id)
    const wc = view.webContents
    if (!node || wc.isDestroyed()) continue
    const history = activity.get(node)
    const path = engine.paths.get(node.pathId)
    const samePath = current?.pathId === node.pathId
    if (id !== attached && editing.has(wc)) wc.send('cooper:check-drafts')
    candidates.push({
      id, samePath,
      neighbor: samePath && (current?.parentId === id || node.parentId === current?.id || node.parentId === current?.parentId),
      collapsed: !!path?.collapsed,
      visits: history?.visits ?? 0,
      idleMs: now - (history?.since ?? node.lastVisitedAt),
      size: sizes.get(wc.getOSProcessId()) ?? 0,
      protected: hasSignIn(wc) || hasProtectedAccount(id) || id === attached || engine.inDetour(id) || !!node.keepLoaded || closing.has(wc) || isFloatingTarget('node', id) ||
        editing.has(wc) || captureRequested.has(wc) || uploading(wc) || wc.isBeingCaptured() ||
        audible.has(id) || wc.isCurrentlyAudible() || media.isPlaying('node', id)
    })
  }
  for (const [id, entry] of accounts.parked) {
    const wc = entry.view.webContents
    if (wc.isDestroyed()) continue
    candidates.push({ id, idleMs: now - entry.since, visits: 1, samePath: false, neighbor: false,
      collapsed: true, size: sizes.get(wc.getOSProcessId()) ?? 0, protected: protectAccount(wc) })
  }
  for (const id of evictionBatch(settings.memoryMode, pressure, candidates)) {
    const parked = accounts.parked.get(id)
    if (parked) {
      const wc = parked.view.webContents
      wc.once('will-prevent-unload', () => objectToClose(wc))
      wc.close({ waitForBeforeUnload: true })
      continue
    }
    const view = pages.get(id)!
    const wc = view.webContents
    const node = engine.node(id)!
    const eligible = cacheableDocument.get(wc) === node.url
    const h = wc.navigationHistory
    const history = safeHistory(h.getAllEntries(), h.getActiveIndex(), settings.signInHosts, submittedUrls.get(wc))
    closing.add(wc)
    // Keep the row live until Chromium confirms the close. Honor beforeunload vetoes.
    const veto = () => {
      closing.delete(wc)
      objectToClose(wc)
      wc.off('destroyed', complete)
    }
    const complete = () => {
      if (pages.get(id) !== view || appQuitting) return
      if (history) unloadedHistories.set(node, history)
      if (eligible) prefetchable.set(node, node.url)
      const selectedWhileClosing = attached === id
      destroyView(id)
      if (selectedWhileClosing) showNode(id)
      else changed()
    }
    wc.once('will-prevent-unload', veto)
    wc.once('destroyed', complete)
    wc.close({ waitForBeforeUnload: true })
  }
}

function autoFileRoot(node: PathNode): void {
  const move = engine.autoFile(node, settings.newPathPosition)
  if (move) command({ type: 'toast', label: 'Moved to ' + move.name, filingId: move.id }, false)
}

function showNode(nodeId: string, newRoot = false): void {
  const leaving = activeTabTarget()
  const nextTarget: PipTarget = { kind: 'node', targetId: nodeId }
  handleTabTransitionBeforeAttach(nextTarget)
  closeLinkPeek(false, true)
  const node = engine.select(nodeId)
  if (!node) return
  if (newRoot) autoFileRoot(node)
  recentTabs.visit('node', nodeId)
  if (settings.singleOpenSpace) {
    const path = engine.paths.get(node.pathId)
    const secId = path ? engine.sectionOfPath(path) : null
    if (path && secId) engine.collapseOtherSections(path.spaceId, secId)
  }
  parked = null
  hideDownloads(false)
  if (settingsOpen && !holdSettings) hideSettings(false)
  const view = ensureView(nodeId)!
  if (attached !== nodeId) {
    closeFind()
    detach()
    stackView(view)
    attached = nodeId
    selectExtensionTab(view.webContents)
  }
  layout()
  // Taking the old page away leaves nothing focused, so letting go of ⌘ after
  // a ⌘-click would go unseen. Focus in the sidebar or an overlay stays put.
  if (win.isFocused() && !webContents.getFocusedWebContents()) focusPage()
  applyPendingPipRestore(nextTarget)

  cancelPrefetch()
  activity.set(node, { since: Date.now(), visits: (activity.get(node)?.visits ?? 0) + 1 })
  changed()
  maybeAutoFloatTarget(leaving, 'tab-switch')
}

/**
 * A page that never showed anything because its address was a file
 * download leaves no trace: its node goes, quietly.
 */
function dropDownloadOnlyNode(wc: WebContents): void {
  const meta = metaOf.get(wc)
  if (!meta?.programmatic) return // the page had loaded; the download came from a link on it
  const node = engine.node(meta.nodeId)
  if (!node || engine.children(node.id, node.pathId).length) return
  const onlyPage = engine.pathNodes(node.pathId).length === 1
  setImmediate(() => {
    destroyView(node.id)
    if (onlyPage) engine.closePath(node.pathId)
    else engine.closeNode(node.id, 'page')
    showCurrent()
  })
}

/** An unloaded page comes back where you left it. */
function restoreScroll(wc: WebContents, y: number): void {
  if (!settings.restoreScroll || y <= 0) return
  const js = `window.scrollTo(0, ${Math.round(y)})`
  wc.once('did-finish-load', () => {
    void wc.executeJavaScript(js).catch(() => {})
    // Late layout (images, fonts) can shorten the page at first; try once more.
    setTimeout(() => !wc.isDestroyed() && void wc.executeJavaScript(js).catch(() => {}), 600)
  })
}

function afterClose(wasActive: boolean): void {
  if (!wasActive) return changed()
  const previous = recentTabs.start(engine, null)?.tabs[0]
  if (previous?.kind === 'pin') showPin(previous.targetId)
  else if (previous) showNode(previous.targetId)
  else showCurrent()
}

function showCurrent(): void {
  const node = engine.currentNode
  if (node && node.id === parked) {
    const leaving = activeTabTarget()
    handleTabTransitionBeforeAttach(null)
    detach()
    clearHeldModifiers() // no page to focus, so a key-up may never arrive
    changed()
    maybeAutoFloatTarget(leaving, 'tab-switch')
  } else if (node) showNode(node.id)
  else {
    const leaving = activeTabTarget()
    handleTabTransitionBeforeAttach(null)
    detach()
    clearHeldModifiers() // no page to focus, so a key-up may never arrive
    changed()
    maybeAutoFloatTarget(leaving, 'tab-switch')
  }
}

// ── actions (sidebar + menu) ─────────────────────────────────

/** ⌘1–⌘8 jump to that tab (pins first, then paths as the sidebar lists them); ⌘9 goes to the last one. */
function goToTab(n: number): void {
  const tabs = engine.tabOrder(engine.activeSpace.id)
  const tab = n === 9 ? tabs[tabs.length - 1] : tabs[n - 1]
  if (tab) showTab(tab)
}

const pagePictures = new PagePictures()
let picturesCleared = 0

/** Pictures the page on screen for the Ctrl+Tab strip. The view may be taken away while this runs. */
async function takePicture(): Promise<void> {
  const target = activeTabTarget()
  const wc = target && viewOfTarget(target)?.webContents
  if (!wc || wc.isDestroyed() || wc.isLoadingMainFrame() || isFloatingTarget(target.kind, target.targetId)) return
  const page = target.kind === 'pin' ? engine.pins.get(target.targetId) : engine.node(target.targetId)
  if (!page?.url) return
  const { url } = page
  const address = wc.getURL()
  const cleared = picturesCleared
  try {
    const img = await wc.capturePage()
    // The page may have moved on, leaving a picture of something else.
    if (img.isEmpty() || cleared !== picturesCleared || wc.isDestroyed() || wc.getURL() !== address) return
    const { width, height } = img.getSize()
    // Cover the 224 x 140 card at twice its size.
    const scale = Math.min(1, Math.max(448 / width, 280 / height))
    const small = img.resize({ width: Math.round(width * scale), quality: 'good' })
    pagePictures.set(target.targetId, url, 'data:image/jpeg;base64,' + small.toJPEG(80).toString('base64'))
    if (cycleVisible) renderCycle()
  } catch {
    // The card shows the site's icon instead.
  }
}

function clearPictures(): void {
  picturesCleared++
  pagePictures.clear()
}

/** Following a link reuses the view, so picture a page once it settles and again as it goes. */
function watchPicture(wc: WebContents): void {
  let timer: NodeJS.Timeout | undefined
  const settled = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (activeWebContents() === wc) void takePicture()
    }, 500)
  }
  wc.on('did-stop-loading', settled)
  wc.on('did-navigate-in-page', (_e, _url, main) => { if (main) settled() })
  wc.on('did-start-navigation', e => {
    if (!e.isMainFrame || e.isSameDocument) return
    clearTimeout(timer)
    if (activeWebContents() === wc) void takePicture()
  })
  wc.once('destroyed', () => clearTimeout(timer))
}

let recentTabs: RecentTabs
let cycle: TabCycle | null = null
let cycleView: WebContentsView | null = null
let cycleVisible = false
let cycleInput: WebContents | null = null
let cycleTimer: NodeJS.Timeout | undefined

function renderCycle(): void {
  if (!cycle || !cycleView) return
  const { tabs, index, session, start, first, visible } = cycle
  // Send only the cards in and beside the strip, even for profiles with thousands of pages.
  const rows = cycle.shownTabs.map(({ kind, targetId }) => {
    const pin = kind === 'pin' ? engine.pins.get(targetId) : undefined
    const node = kind === 'node' ? engine.node(targetId) : undefined
    const page = pin ?? node
    const title = page?.title || page?.url || 'Closed page'
    const path = node && engine.paths.get(node.pathId)?.title
    return {
      title,
      favicon: page?.favicon ?? null,
      picture: pagePictures.get(targetId, page?.url ?? ''),
      subtitle: pin ? 'Pinned' : path && path !== title ? path : siteLabel(page?.url ?? '') || 'Path'
    }
  })
  sendOverlay(cycleView, {
    type: 'tab-cycle', session, rows, index, start, first, visible, total: tabs.length, ...activeTint(),
    highContrast: settings.highContrastText, reduceMotion: settings.reduceMotion
  })
}

ipcMain.on('cooper:cycle-pointer', (event, session, action, value) => {
  if (!cycleVisible || !cycle || event.sender !== cycleView?.webContents || session !== cycle.session) return
  if (action === 'cancel') return finishCycle(false)
  if (action === 'step' && (value === 1 || value === -1)) {
    cycle.step(value)
    renderCycle()
  } else if ((action === 'hover' || action === 'select') && cycle.pointAt(value)) {
    if (action === 'select') finishCycle(true)
    else renderCycle()
  }
})

function finishCycle(commit: boolean): void {
  if (!cycle) return
  const { tabs, index, profile } = cycle
  cycle = null
  clearTimeout(cycleTimer)
  if (cycleInput && !cycleInput.isDestroyed()) cycleInput.setIgnoreMenuShortcuts(false)
  const restore = cycleVisible && cycleView?.webContents.isFocused() ? cycleInput : null
  cycleInput = null
  if (cycleVisible && cycleView) win.contentView.removeChildView(cycleView)
  cycleVisible = false
  // A mouse press can move native focus to the temporary overlay.
  if (restore && !restore.isDestroyed() && win.isFocused() && !restore.isFocused()) restore.focus()
  const target = tabs[index]
  if (!commit || engine.activeSpace.id !== profile || tabProfile(engine, target) !== profile) return
  if (samePipTarget(target, activeTabTarget())) return
  closePalette()
  if (target.kind === 'pin') showPin(target.targetId)
  else showNode(target.targetId)
  focusPage()
}

function cycleTab(direction: 1 | -1, held = false): void {
  if (welcomeOpen || recordingShortcut || (cycle && !held)) return
  if (!cycle) {
    cycle = recentTabs.start(engine, activeTabTarget(), cardsThatFit(win.getContentBounds().width))
    if (!cycle) return
    if (held) {
      void takePicture()
      cycleTimer = setTimeout(() => {
        if (!cycle || win.isDestroyed()) return
        if (!cycleView || cycleView.webContents.isDestroyed()) {
          cycleView = overlayView('tab-cycle', renderCycle)
        }
        cycleVisible = true
        const { width, height } = win.getContentBounds()
        cycleView.setBounds({ x: 0, y: 0, width, height })
        renderCycle()
        stackView(cycleView)
      }, 180)
    }
  }
  cycle.step(direction)
  if (!held) finishCycle(true)
  else if (cycleVisible) renderCycle()
}

function showTab(tab: TabRef): void {
  if (tab.kind === 'pin') return showPin(tab.id)
  const path = engine.paths.get(tab.id)
  const nodeId = path?.currentNodeId ?? engine.pathNodes(tab.id)[0]?.id
  if (nodeId) showNode(nodeId)
}

// Explicit New Path commands need the address row even when edge hover is off.
function newPathFromCommand(): void {
  setPeek(true)
  newPath()
}

function newPath(folderId?: string | null, sectionId?: string | null): ReturnType<PathEngine['createPath']> {
  const cur = engine.currentPath
  const space = engine.activeSpace
  const targetFolder =
    folderId !== undefined
      ? folderId
      : sectionId !== undefined
        ? null
        : settings.newPathInActiveFolder && cur?.spaceId === space.id
          ? cur.folderId
          : null
  const targetSection =
    targetFolder !== null
      ? null
      : sectionId !== undefined
        ? sectionId
        : settings.newPathInActiveSpace && cur?.spaceId === space.id
          ? engine.sectionOfPath(cur)
          : null
  const path =
    cur &&
    cur.spaceId === space.id &&
    cur.folderId === targetFolder &&
    cur.sectionId === targetSection &&
    engine.pathNodes(cur.id).length === 0
      ? cur
      : engine.createPath(space.id, targetFolder, { position: settings.newPathPosition, sectionId: targetSection })
  if (path === cur) {
    // Reusing an empty row skips createPath's usual ancestor expansion.
    if (path.folderId) engine.setFolderCollapsed(path.folderId, false)
    const section = engine.sectionOfPath(path)
    if (section) engine.setSectionCollapsed(section, false)
  }
  if (folderId !== undefined || sectionId !== undefined) engine.markManualPlacement(path)
  if (settings.singleOpenSpace) {
    const activeSec = engine.sectionOfPath(path)
    if (activeSec) engine.collapseOtherSections(space.id, activeSec)
  }
  const leaving = activeTabTarget()
  handleTabTransitionBeforeAttach(null)
  detach()
  changed()
  command({ type: 'edit-path', pathId: path.id })
  maybeAutoFloatTarget(leaving, 'tab-switch')
  return path
}

function openInNewPath(input: string, engineId?: SearchEngineId, initiatorUrl?: string): void {
  const url = resolveInput(input, engineId)
  if (!url) return
  const path = engine.createPath(engine.activeSpace.id, null, { position: settings.newPathPosition })
  const node = engine.addNode(path.id, null, url, { focus: true })
  if (initiatorUrl) recordNodeInitiator(node, initiatorUrl, url)
  showNode(node.id, true)
}

/** Cooper's own views, the only ones allowed to call its actions. */
const uiContents = new WeakSet<WebContents>()

function loadUi(view: WebContentsView, hash?: string): void {
  uiContents.add(view.webContents)
  privacy.ignoreWebContents(view.webContents)
  const devUrl = !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined
  if (devUrl) void view.webContents.loadURL(devUrl + (hash ? `#${hash}` : ''))
  else void view.webContents.loadFile(join(__dirname, '../renderer/index.html'), hash ? { hash } : undefined)
}

function openPalette(commandId?: string): void {
  dismissAutofill()
  closeLinkPeek(false, true)
  if (paletteOpen) return
  paletteOpen = true
  const view = ensurePalette()
  stackView(view)
  layout()
  view.webContents.focus()
  sendOverlay(view, { type: 'palette-open', commandId, ...activeTint() })
}

function focusPage(): void {
  const over = settingsOpen ? settingsView : downloadsOpen ? downloadsView : null
  const wc = over?.webContents ?? visibleSignIn() ?? activeWebContents()
  if (wc) wc.focus()
  else sidebar.webContents.focus()
}

function closePalette(): void {
  if (!paletteOpen) return
  paletteOpen = false
  if (win.isDestroyed()) return
  setRecordingShortcut(false)
  if (palette && !palette.webContents.isDestroyed()) sendOverlay(palette, { type: 'palette-close' })
  if (palette) win.contentView.removeChildView(palette)
  focusPage()
}

// ── find in page ──

let lastFind = ''

function openFind(): void {
  if (!activeWebContents() || settingsOpen || downloadsOpen) return
  const view = ensureFindBar()
  if (!findOpen) {
    findOpen = true
    stackView(view)
    layout()
  }
  view.webContents.focus()
  sendOverlay(view, { type: 'find-open', text: lastFind })
}

function closeFind(): void {
  if (!findOpen) return
  findOpen = false
  if (findBar) win.contentView.removeChildView(findBar)
  activeWebContents()?.stopFindInPage('clearSelection')
  focusPage()
}

function findStep(forward: boolean): void {
  const wc = activeWebContents()
  if (!wc || !lastFind) return openFind()
  wc.findInPage(lastFind, { forward, findNext: false })
}

// ── zoom ──

function zoom(dir: 1 | -1 | 0): void {
  const wc = activeWebContents()
  if (!wc) return
  const host = hostOf(wc.getURL())
  const current = Math.round(Math.pow(1.2, wc.getZoomLevel()) * 100)
  let pct = settings.defaultZoom
  if (dir > 0) pct = ZOOM_STEPS.find((p) => p > current + 1) ?? ZOOM_STEPS.at(-1)!
  if (dir < 0) pct = [...ZOOM_STEPS].reverse().find((p) => p < current - 1) ?? ZOOM_STEPS[0]
  const level = zoomLevelForPct(pct)
  wc.setZoomLevel(level)
  const z = { ...settings.zoom }
  if (pct === settings.defaultZoom) delete z[host]
  else z[host] = level
  saveSettings({ zoom: z })
  command({ type: 'toast', label: `Zoom ${pct}%${host ? ` on ${host.replace(/^www\./, '')}` : ''}` }, false)
}

// ── settings ──

function paintPageFrame(settled: boolean): void {
  const r = pageRadius()
  // Only the visible page needs intermediate frames. Sync cached tabs once.
  if (settled) {
    for (const [id, view] of pages) if (!isFloatingTarget('node', id)) view.setBorderRadius(r)
    for (const [id, view] of pinViews) if (!isFloatingTarget('pin', id)) view.setBorderRadius(r)
  } else {
    const view = activePinId ? pinViews.get(activePinId) : attached ? pages.get(attached) : undefined
    if (view && win.contentView.children.includes(view)) view.setBorderRadius(r)
  }
  downloadsView?.setBorderRadius(r)
  settingsView?.setBorderRadius(r)
  linkPeekShell?.setBorderRadius(r)
  pipPlaceholderView?.setBorderRadius(r)
  layout()
}

function saveSettings(patch: Partial<Settings>, animatePageFrame = false): Settings {
  const prevPip = settings.pictureInPicture
  const prevWidth = settings.sidebarWidth
  const prevTheme = settings.theme
  const prevAppIcon = settings.appIcon
  const prevPageCard = settings.pageCard
  const prevForceDark = settings.forceDarkPages
  const prevDefaultZoom = settings.defaultZoom
  const prevZoom = settings.zoom
  settings = normalizeSettings({ ...settings, ...patch })
  updater.setAutomatic(settings.automaticUpdates)
  store.saveSettings(settings)
  if (settings.memoryMode === 'saver') cancelPrefetch()
  if (pipTarget && (!settings.pictureInPicture || (!settings.floatingVideo && pipTrigger !== 'manual'))) {
    closeFloatingVideo()
  }
  syncPipAppVisibility()
  if (settings.pageCard !== prevPageCard) {
    pageFrame.change(settings.pageCard, animatePageFrame && !reducedMotion(), paintPageFrame)
  } else if (settings.sidebarWidth !== prevWidth) {
    layout()
  }
  if (settings.theme !== prevTheme) {
    nativeTheme.themeSource = settings.theme
    syncAllDark()
  } else if (settings.forceDarkPages !== prevForceDark) {
    syncAllDark()
  }
  if (settings.appIcon !== prevAppIcon) applyAppIcon(settings.appIcon)
  if (settings.defaultZoom !== prevDefaultZoom || settings.zoom !== prevZoom) {
    for (const [id, view] of pages) {
      const n = engine.node(id)
      if (n && !view.webContents.isDestroyed()) applyZoom(view.webContents, n.url)
    }
    for (const [id, view] of pinViews) {
      const p = engine.pins.get(id)
      if (p && !view.webContents.isDestroyed()) applyZoom(view.webContents, p.url)
    }
  }
  if (patch.peekSidebar === false && peeking) setPeek(false)
  if (!settings.showCmdHint) setCmdHeld(false)
  if (!settings.shiftClickPeek) setShiftHeld(false)
  if (patch.shortcuts !== undefined || prevPip !== settings.pictureInPicture) buildMenu()
  const liveWcs: WebContents[] = []
  for (const v of pages.values()) liveWcs.push(v.webContents)
  for (const v of pinViews.values()) liveWcs.push(v.webContents)
  if (linkPeekPage) liveWcs.push(linkPeekPage.webContents)
  privacy.syncSettings(liveWcs)
  changed()
  return settings
}

function setRecordingShortcut(on: boolean): void {
  if (recordingShortcut === on) return
  recordingShortcut = on
  buildMenu()
}

// Settings stands where the page does, like Downloads: only one of them is up.
// Picking another page leaves its row in the sidebar until it's closed.
function openSettings(section?: SettingsSection, target?: SettingsTarget): void {
  dismissAutofill()
  const leaving = activeTabTarget()
  closeWelcome(false)
  closeLinkPeek(false, true)
  closeFind()
  const view = ensureSettingsView()
  if (!settingsOpen) {
    settingsOpen = true
    settingsRow = true
    hideDownloads(false)
    handleTabTransitionBeforeAttach(null)
    stackView(view)
    layout()
    changed()
    maybeAutoFloatTarget(leaving, 'tab-switch')
  }
  view.webContents.focus()
  sendOverlay(view, { type: 'settings-open', section, target })
}

/** Steps aside for another page. Its row stays in the sidebar, and it comes back as you left it. */
function hideSettings(refocus = true): void {
  setRecordingShortcut(false)
  passwords?.lock()
  if (!settingsOpen) return
  settingsOpen = false
  // It can be left from anywhere (a click in the sidebar, a shortcut), so it's told to save its drafts.
  sendOverlay(settingsView, { type: 'settings-hide' })
  if (refocus) layout() // brings the page back first, so there's no gap
  if (settingsView) win.contentView.removeChildView(settingsView)
  if (pipTarget && pipTrigger === 'tab-switch' && samePipTarget(pipTarget, activeTabTarget())) {
    closeFloatingVideo()
  }
  changed()
  if (refocus) focusPage()
}

/** Closes it for good, row and all. */
function closeSettings(): void {
  if (!settingsRow) return
  settingsRow = false
  if (settingsOpen) hideSettings()
  sendOverlay(settingsView, { type: 'settings-close' })
  changed()
}

let holdSettings = false

/** Re-shows the page after an edit that can come from Settings, which stays up over it. */
function refreshCurrent(): void {
  holdSettings = settingsOpen
  try {
    showCurrent()
  } finally {
    holdSettings = false
  }
}

function openWelcome(mode: WelcomeMode = 'welcome'): void {
  hideSettings()
  closePalette()
  closeLinkPeek(false, true)
  welcomeMode = mode
  const view = ensureWelcomeView()
  if (!welcomeOpen) {
    welcomeOpen = true
    changed()
    stackView(view)
    layout()
  }
  view.webContents.focus()
  const sp = engine.activeSpace
  sendOverlay(view, {
    type: 'welcome-open',
    mode,
    hue: sp.hue,
    vivid: sp.vivid,
    colorway: settings.colorway
  })
}

function closeWelcome(markDone = true): void {
  if (markDone) store.setMeta('onboardingDone', '1')
  if (!welcomeOpen) return
  welcomeOpen = false
  changed()
  if (welcomeView) win.contentView.removeChildView(welcomeView)
  focusPage()
}

async function applyImportPayload(
  payload: BrowserImportPayload,
  opts: {
    openTabs?: boolean
    bookmarks: boolean
    pins: boolean
    history: boolean
    searchShortcuts: boolean
    passwords?: boolean
    targetSpaceId?: string | 'new'
    newSpaceName?: string
  }
): Promise<ImportResult> {
  const prevPathId = engine.currentPathId
  const prevSpaceId = engine.activeSpaceId
  const batchId = randomUUID()

  let createdSpaceId: string | null = null
  let targetSpaceId =
    opts.targetSpaceId && opts.targetSpaceId !== 'new' && engine.spaces.has(opts.targetSpaceId)
      ? opts.targetSpaceId
      : engine.activeSpace.id

  if (opts.targetSpaceId === 'new') {
    const label = (opts.newSpaceName || payload.profileName || payload.browserName).trim() || 'Imported'
    const sp = engine.createSpace(label)
    targetSpaceId = sp.id
    createdSpaceId = sp.id
  }

  const createdPinIds: string[] = []
  let pinsAdded = 0
  if (opts.pins && payload.bookmarks.pins.length > 0) {
    const existingPinUrls = new Set(engine.pinsInSpace(targetSpaceId).map((p) => p.pinnedUrl))
    for (const item of payload.bookmarks.pins) {
      if (existingPinUrls.has(item.url)) continue
      const pin = engine.createPin(targetSpaceId, item.url, { title: item.title })
      existingPinUrls.add(item.url)
      createdPinIds.push(pin.id)
      pinsAdded++
    }
  }

  let sectionId: string | null = null
  let foldersAdded = 0
  let pathsAdded = 0
  if (opts.bookmarks && payload.bookmarks.folders.length > 0) {
    const existingUrls = new Set<string>()
    for (const tr of engine.pathsInSpace(targetSpaceId)) {
      for (const n of engine.pathNodes(tr.id)) existingUrls.add(n.url)
    }
    const section = engine.createSection(targetSpaceId, `Imported from ${payload.browserName}`, 'icon:bookmark')
    sectionId = section.id

    for (const folder of payload.bookmarks.folders) {
      if (pathsAdded >= MAX_TOTAL_BOOKMARK_PATHS) break
      const uniqueLinks = folder.links.filter((l) => !existingUrls.has(l.url))
      if (uniqueLinks.length === 0) continue
      const f = engine.createFolder(targetSpaceId, folder.name, section.id)
      foldersAdded++
      for (const link of uniqueLinks) {
        if (pathsAdded >= MAX_TOTAL_BOOKMARK_PATHS) break
        const tr = engine.createPath(targetSpaceId, f.id, { position: 'bottom' })
        const node = engine.addNode(tr.id, null, link.url, { focus: false })
        if (link.title) engine.updateNode(node.id, { title: link.title })
        existingUrls.add(link.url)
        pathsAdded++
      }
      engine.setFolderCollapsed(f.id, true)
    }

    if (foldersAdded === 0) {
      engine.closeSection(section.id)
      sectionId = null
    } else {
      engine.setSectionCollapsed(section.id, true)
    }
  }

  const createdOpenFolderIds: string[] = []
  const createdPathIds: string[] = []
  let openTabsAdded = 0
  let openTabGroupsAdded = 0
  if (opts.openTabs && (payload.openTabs.tabs.length > 0 || payload.openTabs.groups.length > 0)) {
    const existingOpenUrls = new Set<string>()
    for (const tr of engine.pathsInSpace(targetSpaceId)) {
      if (tr.sectionId !== null) continue
      for (const n of engine.pathNodes(tr.id)) existingOpenUrls.add(n.url)
    }

    for (const group of payload.openTabs.groups) {
      const uniqueLinks = group.links.filter((l) => !existingOpenUrls.has(l.url))
      if (uniqueLinks.length === 0) continue
      const folder = engine.createFolder(targetSpaceId, group.name, null)
      createdOpenFolderIds.push(folder.id)
      openTabGroupsAdded++
      for (const tab of uniqueLinks) {
        const tr = engine.createPath(targetSpaceId, folder.id, { position: 'bottom' })
        const node = engine.addNode(tr.id, null, tab.url, { focus: false })
        if (tab.title) engine.updateNode(node.id, { title: tab.title })
        existingOpenUrls.add(tab.url)
        openTabsAdded++
      }
      if (group.collapsed) engine.setFolderCollapsed(folder.id, true)
    }

    for (const tab of payload.openTabs.tabs) {
      if (existingOpenUrls.has(tab.url)) continue
      const tr = engine.createPath(targetSpaceId, null, { position: 'bottom' })
      const node = engine.addNode(tr.id, null, tab.url, { focus: false })
      if (tab.title) engine.updateNode(node.id, { title: tab.title })
      createdPathIds.push(tr.id)
      existingOpenUrls.add(tab.url)
      openTabsAdded++
    }
  }

  // Keep the user's current path and space untouched by background bookmark creation.
  if (prevSpaceId && engine.spaces.has(prevSpaceId) && engine.activeSpaceId !== prevSpaceId) {
    engine.switchSpace(prevSpaceId)
  }
  if (prevPathId && engine.paths.has(prevPathId)) {
    engine.selectPath(prevPathId)
  }

  let historyAdded = 0
  if (opts.history && payload.history.length > 0) {
    const tagged = payload.history.map((h) => ({ ...h, batchId }))
    historyAdded = store.saveImportedHistory(tagged)
    importedHistoryCache = store.loadImportedHistory()
  }

  let shortcutsAdded = 0
  let searchEngineUpdated = false
  const addedShortcutKeywords: string[] = []
  let prevSearchEngine: SearchEngineId | null = null
  if (opts.searchShortcuts) {
    const existingKws = new Set(settings.siteShortcuts.map((s) => s.keyword.toLowerCase()))
    const nextShortcuts = [...settings.siteShortcuts]
    for (const sc of payload.search.shortcuts) {
      if (existingKws.has(sc.keyword.toLowerCase())) continue
      existingKws.add(sc.keyword.toLowerCase())
      nextShortcuts.push(sc)
      addedShortcutKeywords.push(sc.keyword.toLowerCase())
      shortcutsAdded++
    }
    const patch: Partial<Settings> = {}
    if (shortcutsAdded > 0) patch.siteShortcuts = nextShortcuts
    if (payload.search.searchEngine && payload.search.searchEngine !== settings.searchEngine) {
      prevSearchEngine = settings.searchEngine
      patch.searchEngine = payload.search.searchEngine
      searchEngineUpdated = true
    }
    if (Object.keys(patch).length > 0) saveSettings(patch)
  }

  let passwordsAdded = 0
  let createdPasswordIds: string[] = []
  if (opts.passwords && payload.passwords.length > 0) {
    const pw = await passwords.importEntries(payload.passwords)
    passwordsAdded = pw.imported
    createdPasswordIds = pw.createdIds
  }

  const changedAnything =
    openTabsAdded > 0 ||
    openTabGroupsAdded > 0 ||
    pinsAdded > 0 ||
    foldersAdded > 0 ||
    pathsAdded > 0 ||
    historyAdded > 0 ||
    shortcutsAdded > 0 ||
    searchEngineUpdated ||
    passwordsAdded > 0
  if (changedAnything) {
    importBatches.set(batchId, {
      label:
        payload.profileName && payload.profileName !== 'Default'
          ? `${payload.browserName} · ${payload.profileName}`
          : payload.browserName,
      createdAt: Date.now(),
      createdSpaceId,
      sectionId,
      pinIds: createdPinIds,
      folderIds: createdOpenFolderIds,
      pathIds: createdPathIds,
      passwordIds: createdPasswordIds,
      historyBatchId: batchId,
      addedShortcutKeywords,
      prevSearchEngine
    })
    saveImportBatches()
    changed()
  }

  return {
    browserName: payload.browserName,
    profileName: payload.profileName,
    openTabsAdded,
    openTabGroupsAdded,
    pinsAdded,
    foldersAdded,
    pathsAdded,
    historyAdded,
    shortcutsAdded,
    searchEngineUpdated,
    passwordsAdded,
    passwordsNote: payload.passwordsNote,
    detectedExtensions: payload.extensions,
    batchId: changedAnything ? batchId : null
  }
}

// The downloads page stands where the page does, over it. Like Settings, it keeps
// its row in the sidebar while you're on another page, until it's closed.
function openDownloads(): void {
  dismissAutofill()
  const leaving = activeTabTarget()
  closeLinkPeek(false, true)
  closeFind()
  void downloads.refreshMissing()
  const view = ensureDownloadsView()
  const fresh = !downloadsRow
  if (!downloadsOpen) {
    downloadsOpen = true
    downloadsRow = true
    hideSettings(false)
    handleTabTransitionBeforeAttach(null)
    stackView(view)
    layout()
    changed()
    maybeAutoFloatTarget(leaving, 'tab-switch')
  }
  view.webContents.focus()
  sendOverlay(view, { type: 'downloads-open', fresh })
}

/** Steps aside for another page; its row stays in the sidebar. */
function hideDownloads(refocus = true): void {
  if (!downloadsOpen) return
  downloadsOpen = false
  if (refocus) layout() // brings the page back first, so there's no gap
  if (downloadsView) win.contentView.removeChildView(downloadsView)
  if (pipTarget && pipTrigger === 'tab-switch' && samePipTarget(pipTarget, activeTabTarget())) {
    closeFloatingVideo()
  }
  changed()
  if (refocus) focusPage()
}

/** Closes it for good, row and all. */
function closeDownloads(): void {
  if (!downloadsRow) return
  downloadsRow = false
  if (downloadsOpen) hideDownloads()
  else changed()
}

// ── Arc-style Shift+Click Link Peek ──
// Lives strictly inside `pageRect()` (never covers the sidebar) with generous
// breathing room around the card and Arc-style open, close & expand transitions.

function linkPeekPageBounds(): { x: number; y: number; width: number; height: number } {
  const r = pageRect()
  const local = peekRect(r)
  return { x: r.x + local.x, y: r.y + local.y, width: local.width, height: local.height }
}

function clearLinkPeekTimer(): void {
  if (linkPeekTimer) {
    clearTimeout(linkPeekTimer)
    linkPeekTimer = null
  }
  linkPeekPending = null
  dropDyingPeekPage()
}

function dropDyingPeekPage(): void {
  if (!linkPeekDying) return
  destroyPeekPage(linkPeekDying)
  linkPeekDying = null
  syncActiveExtensionTab()
}

/** Run `run` once the shell acks `step` for this `seq`, or after the fallback delay. */
function awaitLinkPeek(seq: number, step: LinkPeekStep, run: () => void): void {
  if (linkPeekTimer) clearTimeout(linkPeekTimer)
  linkPeekPending = { seq, step, run }
  linkPeekTimer = setTimeout(() => linkPeekSettled(seq, step), LINK_PEEK_FALLBACK_MS[step])
}

function linkPeekSettled(seq: number, step: LinkPeekStep): void {
  const p = linkPeekPending
  if (!p || p.seq !== seq || p.step !== step || seq !== linkPeekSeq) return
  linkPeekPending = null
  if (linkPeekTimer) {
    clearTimeout(linkPeekTimer)
    linkPeekTimer = null
  }
  p.run()
}

function linkPeekState(): LinkPeekState {
  const wc = linkPeekPage?.webContents
  const hist = wc && !wc.isDestroyed() ? wc.navigationHistory : null
  return {
    open: linkPeekShellAttached,
    phase: linkPeekPhase,
    seq: linkPeekSeq,
    reduceMotion: reducedMotion(),
    url: linkPeekUrl,
    title: linkPeekTitle,
    favicon: linkPeekFavicon,
    backdrop: linkPeekBackdrop,
    snapshot: linkPeekSnapshot,
    loading: linkPeekLoading,
    progress: linkPeekProgress,
    canGoBack: !!hist?.canGoBack(),
    canGoForward: !!hist?.canGoForward(),
    canBranch: !!(linkPeekParentNodeId && engine.node(linkPeekParentNodeId)),
    hue: engine.activeSpace.hue,
    vivid: engine.activeSpace.vivid,
    colorway: settings.colorway,
    pageRadius: pageRadius(),
    rect: peekRect(pageRect())
  }
}

function syncLinkPeek(): void {
  if (!linkPeekShell || linkPeekShell.webContents.isDestroyed()) return
  sendOverlay(linkPeekShell, { type: 'link-peek', state: linkPeekState() })
}

function selectExtensionTab(page: WebContents): void {
  extensions.selectTab(signInPage(page) ?? page)
}

function syncActiveExtensionTab(): void {
  if (linkPeekOpen && linkPeekPage && !linkPeekPage.webContents.isDestroyed()) {
    selectExtensionTab(linkPeekPage.webContents)
    return
  }
  if (activePinId) {
    const pview = pinViews.get(activePinId)
    if (pview && !pview.webContents.isDestroyed()) selectExtensionTab(pview.webContents)
    return
  }
  if (attached) {
    const view = pages.get(attached)
    if (view && !view.webContents.isDestroyed()) selectExtensionTab(view.webContents)
  }
}

function destroyPeekPage(view: WebContentsView | null): void {
  if (!view) return
  closing.add(view.webContents)
  win.contentView.removeChildView(view)
  if (!view.webContents.isDestroyed()) view.webContents.close()
}

function detachPeekShell(): void {
  if (!linkPeekShellAttached) return
  linkPeekShellAttached = false
  linkPeekBackdrop = null
  linkPeekSnapshot = null
  linkPeekParentNodeId = null
  syncLinkPeek()
  if (linkPeekShell) win.contentView.removeChildView(linkPeekShell)
}

function openLinkPeek(url: string, fromNodeId?: string, initiatorUrl?: string): void {
  if (!isHttpUrl(url)) return
  dismissAutofill()
  setShiftHeld(false)
  closePalette()
  closeFind()
  hideSettings()

  if (linkPeekOpen && linkPeekPage && !linkPeekPage.webContents.isDestroyed()) {
    // The current page stays up until the next one arrives, so the address waits too.
    linkPeekLoading = true
    linkPeekProgress = 0.12
    syncLinkPeek()
    if (initiatorUrl) privacy.setNavigationInitiator(linkPeekPage.webContents.id, initiatorUrl, url)
    else privacy.clearNavigationInitiator(linkPeekPage.webContents.id)
    void linkPeekPage.webContents.loadURL(url)
    if (linkPeekPhase === 'open') linkPeekPage.webContents.focus()
    return
  }

  clearLinkPeekTimer()
  const seq = ++linkPeekSeq
  if (linkPeekPage) {
    destroyPeekPage(linkPeekPage)
    linkPeekPage = null
  }

  linkPeekOpen = true
  linkPeekPhase = 'opening'
  linkPeekBackdrop = null
  const source = activeWebContents()
  if (source) void captureLinkPeekBackdrop(source, seq)
  linkPeekSnapshot = null
  linkPeekUrl = url
  linkPeekTitle = ''
  linkPeekFavicon = null
  linkPeekLoading = true
  linkPeekProgress = 0.12
  linkPeekParentNodeId = fromNodeId ?? null

  const space = engine.activeSpace
  let partition: string | undefined
  if (space.isolated) {
    partition = `persist:space-${space.id}`
    const s = session.fromPartition(partition)
    downloads.hook(s)
    privacy.hookSession(s, partition)
    void extensions.ensure(s)
  }

  const view = new WebContentsView({
    webPreferences: {
      disableHtmlFullscreenWindowResize: IS_MAC,
      scrollBounce: IS_MAC,
      preload: join(__dirname, '../preload/page.js'),
      sandbox: true,
      contextIsolation: true,
      partition
    }
  })
  view.setBorderRadius(14)
  view.setBackgroundColor('#ffffff')
  watchPageFullscreen(view)
  const wc = view.webContents
  privacy.attachWebContents(wc)
  extensions.addTab(wc)
  extensions.selectTab(wc)

  wc.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown') return
    if (fullscreenPage !== view && i.key === 'Escape' && !i.meta && !i.control && !i.alt && !i.shift) {
      e.preventDefault()
      closeLinkPeek()
      return
    }
    if ((i.meta || i.control) && !i.alt && !i.shift && i.key.toLowerCase() === 'o') {
      e.preventDefault()
      void expandLinkPeek(false)
    }
  })
  wc.on('context-menu', (_e, params) => pageMenu(wc, params))
  wc.on('did-start-loading', () => {
    linkPeekLoading = true
    linkPeekProgress = 0.12
    syncLinkPeek()
  })
  wc.on('did-stop-loading', () => {
    linkPeekLoading = false
    syncLinkPeek()
  })
  wc.on('did-navigate', (_e, u) => {
    linkPeekUrl = u
    applyZoom(wc, u)
    linkPeekProgress = Math.max(linkPeekProgress, 0.45)
    syncLinkPeek()
  })
  wc.on('did-navigate-in-page', (_e, u, isMainFrame) => {
    if (!isMainFrame) return
    linkPeekUrl = u
    syncLinkPeek()
  })
  wc.on('page-title-updated', (_e, title) => {
    linkPeekTitle = title
    syncLinkPeek()
  })
  wc.on('page-favicon-updated', (_e, icons) => {
    const clean = sanitizeUiImageUrl(icons[0])
    if (clean) {
      linkPeekFavicon = clean
      syncLinkPeek()
    }
  })
  const bump = (to: number) => {
    if (linkPeekPage !== view || !linkPeekLoading || linkPeekProgress >= to) return
    linkPeekProgress = to
    syncLinkPeek()
  }
  wc.on('dom-ready', () => {
    bump(0.75)
    syncPageDark(wc)
  })
  wc.on('did-finish-load', () => syncPageDark(wc))
  forgetDarkOnNavigation(wc)
  wc.on('did-frame-finish-load', (_e, isMainFrame) => isMainFrame && bump(0.9))
  const handlePopup = pagePopups(wc)
  wc.setWindowOpenHandler(details => {
    const decision = handlePopup(details)
    if (decision) return decision
    const { url: nextUrl, disposition } = details
    if (handleMailto(nextUrl, wc)) return { action: 'deny' }
    if (isExternalAppScheme(nextUrl)) {
      void privacy.confirmExternal(wc, nextUrl, wc.getURL()).then(ok => { if (ok) void shell.openExternal(nextUrl) })
      return { action: 'deny' }
    }
    if (disposition === 'new-window') {
      if (!isAllowedWindowOpenUrl(nextUrl, {
        allowBlank: true,
        allowWebBlob: true,
        canOpenExtension: u => extensions.mayOpen(wc, u)
      })) return { action: 'deny' }
      return { action: 'allow', overrideBrowserWindowOptions: HARDENED_POPUP_WINDOW_OPTIONS }
    }
    if (isHttpUrl(nextUrl)) {
      const nextInitiator = details.referrer?.url || wc.getURL()
      privacy.setNavigationInitiator(wc.id, nextInitiator, nextUrl)
      void wc.loadURL(nextUrl)
    }
    return { action: 'deny' }
  })

  linkPeekPage = view
  const r = pageRect()
  const shellView = ensureLinkPeekShell()
  shellView.setBorderRadius(pageRadius())
  shellView.setBounds(r)
  linkPeekShellAttached = true
  stackView(shellView)
  syncLinkPeek()
  if (initiatorUrl) privacy.setNavigationInitiator(wc.id, initiatorUrl, url)
  else privacy.clearNavigationInitiator(wc.id)
  void wc.loadURL(url)

  const settle = () => {
    if (seq !== linkPeekSeq || !linkPeekOpen || linkPeekPage !== view || wc.isDestroyed()) return
    linkPeekPhase = 'open'
    view.setBounds(linkPeekPageBounds())
    stackView(view)
    syncLinkPeek()
    wc.focus()
  }

  // Place the native page view once the shell's pop spring has settled (overshoot included),
  // or the live page would snap in at a slightly different scale.
  if (reducedMotion()) settle()
  else awaitLinkPeek(seq, 'opened', settle)
}

// The shell cannot sample another WebContentsView with backdrop-filter.
// Capture before covering the page and let Peek open without waiting on a frame.
async function capturePeekBackdrop(source: WebContents): Promise<string | null> {
  try {
    const frame = await source.capturePage()
    if (frame.isEmpty()) return null
    const width = Math.max(1, Math.round(pageRect().width / 4))
    const small = frame.resize({ width, quality: 'good' })
    return 'data:image/jpeg;base64,' + small.toJPEG(75).toString('base64')
  } catch {
    return null
  }
}

async function captureLinkPeekBackdrop(source: WebContents, seq: number): Promise<void> {
  const image = await capturePeekBackdrop(source)
  if (!image || seq !== linkPeekSeq || source !== activeWebContents()) return
  linkPeekBackdrop = image
  syncLinkPeek()
}

async function capturePeekSnapshot(view: WebContentsView | null, maxWidth?: number): Promise<string | null> {
  if (!view || view.webContents.isDestroyed()) return null
  try {
    let img = await view.webContents.capturePage()
    if (!img || img.isEmpty()) return null
    // A shrinking, fading frame doesn't need retina pixels, and a smaller image decodes sooner.
    if (maxWidth && img.getSize().width > maxWidth) img = img.resize({ width: maxWidth, quality: 'good' })
    return `data:image/jpeg;base64,${img.toJPEG(85).toString('base64')}`
  } catch {
    return null
  }
}

function closeLinkPeek(refocus = true, immediate = false): void {
  if (!linkPeekOpen && !linkPeekShellAttached) return
  clearLinkPeekTimer()
  const seq = ++linkPeekSeq
  const wasOpen = linkPeekPhase === 'open'
  linkPeekOpen = false
  const view = linkPeekPage
  linkPeekPage = null

  if (immediate || reducedMotion()) {
    destroyPeekPage(view)
    detachPeekShell()
    syncActiveExtensionTab()
    if (refocus) focusPage()
    return
  }

  void (async () => {
    const shot = wasOpen ? await capturePeekSnapshot(view, view?.getBounds().width) : null
    if (seq !== linkPeekSeq) {
      destroyPeekPage(view)
      return
    }
    linkPeekSnapshot = shot
    linkPeekPhase = 'closing'
    linkPeekDying = view
    syncLinkPeek()
    const finish = () => {
      detachPeekShell()
      if (refocus) focusPage()
    }
    const startExit = () => {
      dropDyingPeekPage()
      awaitLinkPeek(seq, 'closed', finish)
    }
    // Keep the live page over the shell until its snapshot has painted underneath,
    // so the exit animation starts from an exact stand-in instead of an empty frame.
    if (shot) awaitLinkPeek(seq, 'snapshot', startExit)
    else startExit()
  })()
}

async function expandLinkPeek(asNewPath = false): Promise<void> {
  if (!linkPeekOpen) return
  clearLinkPeekTimer()
  const seq = ++linkPeekSeq
  const url = linkPeekUrl
  const title = linkPeekTitle
  const favicon = linkPeekFavicon
  const parentId = linkPeekParentNodeId
  const wasOpen = linkPeekPhase === 'open'
  const view = linkPeekPage
  linkPeekOpen = false
  linkPeekPage = null

  const animate = !reducedMotion() && wasOpen
  const shot = animate && url ? await capturePeekSnapshot(view) : null
  if (seq !== linkPeekSeq) {
    destroyPeekPage(view)
    return
  }

  if (!url) {
    destroyPeekPage(view)
    detachPeekShell()
    return
  }

  if (!shot) {
    destroyPeekPage(view)
    detachPeekShell()
    openExpandedPeek(url, title, favicon, parentId, asNewPath, false)
    return
  }

  // Keep the live page up until the shell has painted the snapshot under it, then swap in
  // the real page underneath and let the snapshot grow to fill it.
  linkPeekSnapshot = shot
  linkPeekPhase = 'expanding'
  linkPeekDying = view
  syncLinkPeek()
  awaitLinkPeek(seq, 'snapshot', () => {
    dropDyingPeekPage()
    openExpandedPeek(url, title, favicon, parentId, asNewPath, true)
    awaitLinkPeek(seq, 'expanded', () => {
      detachPeekShell()
      focusPage()
    })
  })
}

function openExpandedPeek(
  url: string,
  title: string,
  favicon: string | null,
  parentId: string | null,
  asNewPath: boolean,
  keepShell: boolean
): void {

  const parent = !asNewPath && parentId ? engine.node(parentId) : undefined
  let newNodeId: string
  if (parent) {
    const child = engine.addNode(parent.pathId, parent.id, url, { focus: true })
    if (title || favicon) engine.updateNode(child.id, { ...(title ? { title } : {}), ...(favicon ? { favicon } : {}) })
    newNodeId = child.id
  } else {
    const path = engine.createPath(engine.activeSpace.id, null, { position: settings.newPathPosition })
    const node = engine.addNode(path.id, null, url, { focus: true })
    if (title || favicon) engine.updateNode(node.id, { ...(title ? { title } : {}), ...(favicon ? { favicon } : {}) })
    newNodeId = node.id
  }

  // Temporarily clear flag so showNode doesn't detach our expanding shell.
  if (keepShell) linkPeekShellAttached = false
  showNode(newNodeId, !parent)

  if (!keepShell) return

  // Re-stack the shell directly above the newly opened page so the snapshot expands over it.
  linkPeekShellAttached = true
  const shellView = ensureLinkPeekShell()
  shellView.setBorderRadius(pageRadius())
  shellView.setBounds(pageRect())
  stackView(shellView)
  syncLinkPeek()
}

// ── page context menu ──

function nodeIdOf(wc: WebContents): string | undefined {
  return metaOf.get(wc)?.nodeId
}

function compatibilityMenu(url: string, wc: WebContents): ContextCommand[] {
  const origin = siteOrigin(url)
  const page = privacy.pageCompatibility(wc.id)
  if (!origin || !page || page.origin !== origin) return []
  const current = () => !wc.isDestroyed() && siteOrigin(wc.getURL()) === origin && page.origin === origin
  const reload = () => {
    if (current() && !editing.has(wc) && !uploading(wc)) wc.reload()
  }
  const toggle = (key: Exception, label: string, enabled: boolean): ContextCommand => ({
    type: 'checkbox', icon: 'privacy', label, enabled,
    checked: page.exceptions.has(key),
    click: () => {
      if (!current()) return
      if (page.exceptions.has(key)) page.exceptions.delete(key)
      else page.exceptions.add(key)
      reload()
    }
  })
  return [{
    label: 'Site compatibility', icon: 'privacy',
    submenu: [
      {
        label: 'Show page diagnostics…', icon: 'privacy',
        click: () => {
          if (!current()) return
          void dialog.showMessageBox(win, {
            message: origin, detail: page.report(wc.getTitle()), buttons: ['Done']
          })
        }
      },
      { type: 'separator' },
      { label: 'For this page until you leave the site', icon: 'privacy', enabled: false, click: () => {} },
      toggle('ads', 'Pause ad and tracker blocking', settings.adBlock && !adblock.isAllowlisted(url)),
      toggle('cookies', 'Allow third-party cookies', settings.blockThirdPartyCookies),
      toggle('referrer', 'Use standard referrer policy', settings.trimReferrer),
      { type: 'separator' },
      {
        label: 'Reset site data and permissions…', icon: 'privacy',
        click: async () => {
          if (!current()) return
          const { response } = await dialog.showMessageBox(win, {
            message: `Reset ${origin}?`,
            detail: 'Deletes site storage and cookies in this profile, which may sign you out of related subdomains. Saved permissions for this origin will reset across profiles.',
            buttons: ['Cancel', 'Reset'], cancelId: 0, defaultId: 0
          })
          if (response !== 1 || !current()) return
          try {
            await wc.session.clearData({
              origins: [origin], originMatchingMode: 'origin-in-all-contexts',
              dataTypes: ['cookies', 'indexedDB', 'localStorage', 'serviceWorkers', 'fileSystems', 'webSQL']
            })
            const next = { ...settings.sitePermissions }
            for (const key of Object.keys(next)) {
              if (permissionKeyInvolvesOrigin(key, origin)) delete next[key]
            }
            saveSettings({ sitePermissions: next })
            if (current()) page.exceptions.clear()
            reload()
          } catch {
            void dialog.showMessageBox(win, { message: 'Could not reset all site data.', buttons: ['OK'] })
          }
        }
      }
    ]
  }]
}

function websiteMenu(url: string, wc?: WebContents, opts?: { inlineLinks?: boolean }): ContextCommand[] {
  const host = linkHost(url)
  if (!host) return []
  const selected = settings.linkExceptions[host]
  const choice = (label: string, mode?: Settings['sameSiteLinks']): ContextCommand => ({
    type: 'radio', icon: 'branch', label, checked: selected === mode,
    click: () => {
      const next = { ...settings.linkExceptions }
      if (mode) next[host] = mode
      else delete next[host]
      saveSettings({ linkExceptions: next })
    }
  })
  const items: ContextCommand[] = []
  if (settings.adBlock) {
    const exact = new URL(url).hostname
    const hostname = settings.adBlockAllowlist.includes(exact) ? exact : host
    const allowed = adblock.isAllowlisted(url)
    const inherited = allowed && !settings.adBlockAllowlist.includes(hostname)
    items.push({
      icon: 'privacy', type: 'checkbox', checked: !allowed,
      label: inherited ? 'Ad blocking off for parent domain' : 'Block ads and trackers on this site',
      enabled: !inherited,
      click: () => {
        const sites = settings.adBlockAllowlist
        saveSettings({ adBlockAllowlist: allowed ? sites.filter(site => site !== hostname) : [...sites, hostname] })
        if (wc && !wc.isDestroyed() && wc.getURL() === url && !editing.has(wc) && !uploading(wc)) wc.reload()
      }
    })
  }
  if (wc && !wc.isDestroyed()) items.push(...compatibilityMenu(url, wc))
  const links = [
    choice(`Use default · ${settings.sameSiteLinks === 'branch' ? 'Add to path' : 'Stay on same page'}`),
    choice('Add to path', 'branch'),
    choice('Stay on same page', 'replace')
  ]
  // Inside the path menu's Site Settings submenu the choices sit under a label instead of nesting another level.
  if (opts?.inlineLinks) {
    return [
      ...items,
      { type: 'separator' },
      { icon: 'branch', label: 'Links within this website', enabled: false, click: () => {} },
      ...links
    ]
  }
  return [...items, { icon: 'branch', label: 'Links within this website', submenu: links }]
}

async function savePageAs(wc: WebContents): Promise<void> {
  if (wc.isDestroyed()) return
  const rawTitle = (wc.getTitle() || siteLabel(wc.getURL()) || 'page').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'page'
  const filename = /\.(html?|mhtml)$/i.test(rawTitle) ? rawTitle : `${rawTitle}.html`
  const dir = settings.downloadsDir || app.getPath('downloads')
  const res = await dialog.showSaveDialog(win, {
    defaultPath: join(dir, filename),
    filters: [
      { name: 'Webpage, Complete', extensions: ['html', 'htm'] },
      { name: 'Webpage, Single File', extensions: ['mhtml'] }
    ]
  })
  if (res.canceled || !res.filePath || wc.isDestroyed()) return
  const saveType = res.filePath.toLowerCase().endsWith('.mhtml') ? 'MHTML' : 'HTMLComplete'
  try {
    await wc.savePage(res.filePath, saveType)
  } catch (err) {
    console.error('[page] savePage failed', err)
  }
}

function runMediaAction(wc: WebContents, p: Electron.ContextMenuParams, action: MediaMenuAction): void {
  if (wc.isDestroyed()) return
  const targetFrame = p.frame && !p.frame.isDestroyed() ? p.frame : wc.mainFrame
  if (!targetFrame || targetFrame.isDestroyed()) return
  const isMain = !p.frameURL || p.frameURL === p.pageURL
  const script = `(() => {
    const tag = ${JSON.stringify(p.mediaType === 'audio' ? 'audio' : 'video')};
    const src = ${JSON.stringify(p.srcURL || '')};
    const isMain = ${JSON.stringify(isMain)};
    const x = ${JSON.stringify(p.x)};
    const y = ${JSON.stringify(p.y)};
    const action = ${JSON.stringify(action)};
    const collect = (root, out) => {
      for (const el of root.querySelectorAll(tag)) out.push(el);
      for (const el of root.querySelectorAll('*')) {
        if (el.shadowRoot) collect(el.shadowRoot, out);
      }
    };
    let media = null;
    if (isMain && typeof document.elementsFromPoint === 'function') {
      const stack = document.elementsFromPoint(x, y);
      for (const el of stack) {
        if (el.tagName && el.tagName.toLowerCase() === tag) { media = el; break; }
        const closest = el.closest && el.closest(tag);
        if (closest) { media = closest; break; }
      }
    }
    if (!media) {
      const all = [];
      collect(document, all);
      if (isMain) {
        media = all.find((el) => {
          const r = el.getBoundingClientRect();
          return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
        }) || null;
      }
      if (!media && src) {
        media = all.find((el) => el.currentSrc === src || el.src === src) || null;
      }
      if (!media && all.length === 1) media = all[0];
    }
    if (!media) return;
    if (action === 'toggle-play') {
      if (media.paused) void media.play().catch(() => {});
      else media.pause();
    } else if (action === 'toggle-mute') {
      media.muted = !media.muted;
    } else if (action === 'toggle-loop') {
      media.loop = !media.loop;
    } else if (action === 'toggle-controls') {
      media.controls = !media.controls;
    } else if (action === 'toggle-pip' && tag === 'video') {
      if (document.pictureInPictureElement === media) void document.exitPictureInPicture().catch(() => {});
      else if (typeof media.requestPictureInPicture === 'function') void media.requestPictureInPicture().catch(() => {});
    }
  })()`
  void targetFrame.executeJavaScript(script, true).catch(() => {})
}

function pageMenu(wc: WebContents, p: Electron.ContextMenuParams): void {
  const parentId = nodeIdOf(wc)
  const isLinkPeek = wc === linkPeekPage?.webContents
  const pageUrl = wc.getURL()
  const initiator = p.frameURL && p.frameURL !== 'about:blank' ? p.frameURL : pageUrl
  const items = buildPageMenu(p, {
    isMac: IS_MAC,
    pageUrl,
    canGoBack: wc.navigationHistory.canGoBack(),
    canGoForward: wc.navigationHistory.canGoForward(),
    canOpenInBranch: !!(parentId && engine.node(parentId)),
    websiteCommands: metaOf.has(wc) && !engine.inDetour(metaOf.get(wc)!.nodeId) ? websiteMenu(pageUrl, wc) : [],
    extensionNodes: extensions.contextMenuNodes(wc, p),
    peekLink: (url) => openLinkPeek(url, parentId, initiator),
    openLinkInBranch: (url) => {
      if (!isAllowedWindowOpenUrl(url, { allowWebBlob: true, allowLocalFile: URL.parse(pageUrl)?.protocol === 'file:' })) return
      const parent = parentId && engine.node(parentId)
      if (parent) {
        const child = engine.addNode(parent.pathId, parent.id, url, { focus: false })
        recordNodeInitiator(child, initiator, url)
        peekTitle(child.id)
        changed()
      }
    },
    openInNewPath: (input, fromPage) => {
      if (!isAllowedWindowOpenUrl(input, { allowWebBlob: true, allowLocalFile: URL.parse(pageUrl)?.protocol === 'file:' })) return
      openInNewPath(input, undefined, fromPage ? initiator : undefined)
    },
    openMailto: (url) => { handleMailto(url, null) },
    downloadUrl: (url) => downloads.downloadURL(wc, url),
    saveUrlAs: (url) => downloads.downloadURL(wc, url, { ask: true }),
    savePageAs: () => { void savePageAs(wc) },
    copyLink: (url) => clipboard.writeText(privacy.cleanLinkForCopy(url)),
    copyText: (text) => clipboard.writeText(text),
    copyImageAt: (x, y) => wc.copyImageAt(x, y),
    mediaAction: (action) => runMediaAction(wc, p, action),
    replaceMisspelling: (word) => wc.replaceMisspelling(word),
    addToDictionary: (word) => { wc.session.addWordToSpellCheckerDictionary(word) },
    showEmojiPanel: () => app.showEmojiPanel(),
    undo: () => wc.undo(),
    redo: () => wc.redo(),
    cut: () => wc.cut(),
    copy: () => wc.copy(),
    paste: () => wc.paste(),
    pasteAndMatchStyle: () => wc.pasteAndMatchStyle(),
    deleteSelection: () => wc.delete(),
    selectAll: () => wc.selectAll(),
    lookUpSelection: () => wc.showDefinitionForSelection(),
    print: () => wc.print(),
    goBack: () => (isLinkPeek ? wc.navigationHistory.goBack() : actions.back()),
    goForward: () => (isLinkPeek ? wc.navigationHistory.goForward() : actions.forward()),
    reload: () => reloadWebContents(wc),
    reloadFrame: () => {
      if (p.frame && !p.frame.isDestroyed()) p.frame.reload()
      else wc.reload()
    },
    inspectElement: () => wc.inspectElement(p.x, p.y)
  })
  void popupMenu(items, wc)
}

/** Extensions' chrome.tabs calls, mapped onto paths. */
const tabHost = {
  window: () => win,
  isToolbarSender: (wc: WebContents) => !!sidebar && wc === sidebar.webContents,
  sessionForPartition(partition: string) {
    const space = engine.spaces.get(/^persist:space-(.+)$/.exec(partition)?.[1] ?? '')
    return space?.isolated ? session.fromPartition(`persist:space-${space.id}`) : null
  },
  tabInfo(wc: WebContents) {
    return {
      id: wc.id,
      windowId: win.id,
      url: wc.getURL(),
      title: wc.getTitle(),
      active: wc === activeWebContents(),
      pinned: pinMeta.has(wc),
      loading: wc.isLoading(),
      audible: wc.isCurrentlyAudible(),
      muted: wc.isAudioMuted()
    }
  },
  createTab(url: string, active: boolean) {
    const parent = engine.currentNode
    const node = parent
      ? engine.addNode(parent.pathId, parent.id, url, { focus: false })
      : engine.addNode(
          engine.createPath(engine.activeSpace.id, null, { position: settings.newPathPosition }).id,
          null,
          url,
          { focus: false }
        )
    if (active) showNode(node.id, !parent)
    else {
      if (!parent) autoFileRoot(node)
      ensureView(node.id)
      changed()
    }
    return pages.get(node.id)?.webContents ?? null
  },
  selectTab(wc: WebContents) {
    // The extensions library echoes our own selectTab (syncActiveExtensionTab) back here.
    // Re-showing the tab that's already on screen would cut short a closing Peek, so skip it.
    const id = nodeIdOf(wc)
    if (id) {
      if (id === attached && !activePinId && !linkPeekOpen) return
      actions.openResult(id, false)
      return
    }
    const pmeta = pinMeta.get(wc)
    if (pmeta) {
      if (pmeta.pinId === activePinId && !linkPeekOpen) return
      showPin(pmeta.pinId)
    }
  },
  removeTab(wc: WebContents) {
    // The extensions library also calls this when any page is destroyed,
    // including pages we unload; only a real chrome.tabs.remove closes a node.
    if (closing.has(wc) || wc.isDestroyed()) return
    const id = nodeIdOf(wc)
    if (id) {
      actions.closeNode(id, 'page')
      return
    }
    if (wc === linkPeekPage?.webContents) closeLinkPeek()
  }
}

// ── Windows caption buttons ──
// No native titleBarOverlay: Electron's native caption buttons stay clickable
// even when painted transparent, causing accidental window closes over top-right
// webpage controls. Instead, attach a compact overlay view only while the cursor
// intentionally activates the narrow top-right edge strip.

let winControlsState: WinControlsState = initialWinControlsState()
let winControlsTimer: ReturnType<typeof setInterval> | null = null

function syncWinControls(animate: boolean): void {
  if (!HAS_CAPTION_CONTROLS || !winControlsView || winControlsView.webContents.isDestroyed() || !win || win.isDestroyed()) return
  const sp = engine?.activeSpace
  sendOverlay(winControlsView, {
    type: 'win-controls',
    maximized: win.isMaximized(),
    hue: sp?.hue ?? 110,
    vivid: sp?.vivid ?? 1,
    colorway: settings?.colorway ?? DEFAULT_SETTINGS.colorway,
    highContrast: !!settings?.highContrastText,
    reduceMotion: !!settings?.reduceMotion,
    animate
  })
}

function setWinControlsShown(show: boolean): void {
  if (!HAS_CAPTION_CONTROLS || !win || win.isDestroyed()) return
  if (show) {
    const view = ensureWinControlsView()
    if (view.webContents.isDestroyed()) return
    stackView(view)
    view.setBounds(winControlsBounds(win.getContentBounds()))
    syncWinControls(true)
  } else if (winControlsView && !winControlsView.webContents.isDestroyed()) {
    const hadFocus = winControlsView.webContents.isFocused()
    if (win.contentView.children.includes(winControlsView)) {
      win.contentView.removeChildView(winControlsView)
    }
    if (hadFocus) focusPage()
  }
}

function hideWinControlsNow(): void {
  const wasShown = winControlsState.shown
  winControlsState = initialWinControlsState()
  if (wasShown) setWinControlsShown(false)
}

function watchWinControls(): void {
  if (winControlsTimer) clearInterval(winControlsTimer)
  winControlsTimer = setInterval(() => {
    if (!win || win.isDestroyed()) {
      if (winControlsTimer) clearInterval(winControlsTimer)
      winControlsTimer = null
      return
    }
    const eligible = win.isVisible() && !win.isMinimized() && !win.isFullScreen()
    const prevShown = winControlsState.shown
    winControlsState = stepWinControls(winControlsState, {
      bounds: win.getContentBounds(),
      point: screen.getCursorScreenPoint(),
      eligible,
      now: Date.now()
    })
    if (winControlsState.shown !== prevShown) {
      setWinControlsShown(winControlsState.shown)
    }
  }, WIN_CONTROLS_POLL_MS)
}

// ── sidebar peek ──

/** Three 12px buttons 8px apart, plus breathing room: the page edge must be past this to uncover them. */
const TRAFFIC_LIGHTS_CLEAR = TRAFFIC_LIGHTS.x + 52 + 12
let windowButtonsState = ''

/**
 * The traffic lights live in the sidebar's top bar; with no sidebar they'd
 * float over the page. They're native, so they can't slide: they appear once
 * the sidebar is under them and go the moment it starts to leave.
 */
function syncWindowButtons(): void {
  if (process.platform !== 'darwin') return
  // Docked: wait for the sliding page edge to uncover them.
  const docked = sidebarVisible && (edgeX === null || edgeX >= TRAFFIC_LIGHTS_CLEAR)
  const floating = !sidebarVisible && peekRaised && peekButtons
  const show = !fullscreenPage && (docked || floating)
  const key = !show ? 'hidden' : floating ? 'peek' : 'docked'
  if (key === windowButtonsState) return
  windowButtonsState = key
  win.setWindowButtonVisibility(show)
  // macOS puts the buttons back at their default spot when they reappear.
  // On the floating card they sit in its top bar.
  if (show)
    win.setWindowButtonPosition(
      floating ? { x: TRAFFIC_LIGHTS.x + PEEK_MARGIN, y: TRAFFIC_LIGHTS.y + PEEK_MARGIN } : TRAFFIC_LIGHTS
    )
}

function setPeek(on: boolean): void {
  if ((on && fullscreenPage) || sidebarVisible || peeking === on) return
  peeking = on
  // Showing waits for raisePeek(): the renderer lifts the card once it has
  // painted it, so the page never sees a frame of the docked layout on top.
  if (!on && peekRaised) {
    peekRaised = false
    stackView(sidebar)
  }
  peekButtons = false
  syncWindowButtons()
  layout()
  changed()
}

let foldedRows: string[] = []

function revealRow(id: string) {
  const node = engine.node(id)
  const path = node && engine.paths.get(node.pathId)
  const folderId = path?.folderId ?? (engine.folders.has(id) ? id : null)
  const sectionId = folderId ? engine.folders.get(folderId)?.sectionId : path?.sectionId ?? id
  if (folderId) engine.setFolderCollapsed(folderId, false)
  if (sectionId && engine.sections.has(sectionId)) {
    engine.setSectionCollapsed(sectionId, false)
    if (settings.singleOpenSpace) engine.collapseOtherSections(engine.activeSpace.id, sectionId)
  }
  if (!sidebarVisible) actions.toggleSidebar()
  const parents: string[] = []
  let parent = node?.parentId
  while (parent) {
    parents.push(parent)
    parent = engine.node(parent)?.parentId
  }
  changed()
  setImmediate(() => command({ type: 'reveal-row', id, parents }, false))
}

async function runPaletteTask(task: import('../shared/palette').PaletteTask): Promise<string | undefined> {
  const profile = engine.activeSpace.id
  switch (task.type) {
    case 'create': {
      const name = task.name.trim()
      if (!name) return
      const item = task.kind === 'section'
        ? engine.createSection(profile, name, task.icon)
        : engine.createFolder(profile, name, task.sectionId ?? null)
      if (task.pathId) actions.placePath(task.pathId, task.kind === 'section'
        ? { folderId: null, sectionId: item.id } : { folderId: item.id })
      revealRow(item.id)
      return item.id
    }
    case 'activate-extension': command({ type: 'activate-extension', id: task.id }, false); break
    case 'reveal': revealRow(task.id); break
    case 'path':
      if (engine.paths.has(task.id)) {
        engine.selectPath(task.id)
        showCurrent()
        if (!engine.currentNode) command({type:'edit-path',pathId:task.id})
      }
      break
    case 'duplicate': {
      const copy = engine.duplicateNode(task.id)
      if (copy) showNode(copy.id)
      break
    }
    case 'branch': {
      const parent = engine.node(task.id)
      const url = resolveInput(task.input)
      if (parent && url) showNode(engine.addNode(parent.pathId, parent.id, url, {focus:true}).id)
      break
    }
    case 'window': {
      const url = resolveInput(task.input)
      if (!/^https?:\/\//i.test(url)) return
      const child = new BrowserWindow({width: 1050, height: 760, parent: win, icon: resolveWindowIcon(settings.appIcon),
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: partitionForSpace(profile) }})
      child.webContents.on('before-input-event', (event, input) => {
        if (input.type !== 'keyDown' || !(IS_MAC ? input.meta : input.control)) return
        if (input.key.toLowerCase() === 'w') { event.preventDefault(); child.close() }
        if (input.key.toLowerCase() === 'r') { event.preventDefault(); child.reload() }
      })
      privacy.attachWebContents(child.webContents)
      child.webContents.on('context-menu', (_event, params) => pageMenu(child.webContents, params))
      void child.loadURL(url)
      break
    }
    case 'keep': {
      const node = engine.node(task.id)
      if (!node) return
      engine.setKeepLoaded(node.id, !node.keepLoaded)
      if (node.keepLoaded && !pages.has(node.id)) {
        if (parked === node.id) showNode(node.id)
        else ensureView(node.id)
      }
      changed()
      break
    }
    case 'fold': command({type:'toggle-fold',nodeId:task.id},false); break
    case 'toast': command({type:'toast',label:task.label},false); break
    case 'copy': {
      const links = task.links.map(url => privacy.cleanLinkForCopy(url))
      await clipboard.writeText(task.markdown === undefined ? links.join('\n') :
        '[' + task.markdown.replace(/[\\[\]]/g, '\\$&') + '](' + links[0].replaceAll('(', '%28').replaceAll(')', '%29') + ')')
      command({type:'toast',label:task.markdown ? 'Copied Markdown' : links.length > 1 ? 'Copied links' : 'Copied link'},false)
      break
    }
    case 'clipboard':
    case 'searchClipboard': {
      const text = (await clipboard.readText()).trim()
      const url = task.type === 'clipboard' ? resolveRaw(text, '') :
        SEARCH_ENGINES[settings.searchEngine].url + encodeURIComponent(text)
      if (!text || !/^https?:\/\//i.test(url) || !URL.canParse(url)) {
        command({type:'toast',label:'No matching clipboard content'},false)
        return
      }
      openInNewPath(url)
      break
    }
    case 'fullscreen': win.setFullScreen(!win.isFullScreen()); break
    case 'mute': {
      for (const path of engine.pathsInSpace(profile)) for (const n of engine.pathNodes(path.id)) {
        const wc = pages.get(n.id)?.webContents
        if (wc && siteLabel(n.url) === task.host && wc.isAudioMuted() !== task.muted) actions.toggleMute(n.id)
      }
      for (const pin of engine.pinsInSpace(profile)) {
        const wc = pinViews.get(pin.id)?.webContents
        if (wc && siteLabel(pin.url || pin.pinnedUrl) === task.host && wc.isAudioMuted() !== task.muted) actions.toggleMutePin(pin.id)
      }
      break
    }
    case 'unloadOthers':
      for (const [id,view] of pages) {
        const node = engine.node(id)
        const wc = view.webContents
        if (!node || node.pathId === engine.currentPathId || engine.paths.get(node.pathId)?.spaceId !== profile ||
          node.keepLoaded || engine.inDetour(id) || editing.has(wc) || uploading(wc) || captureRequested.has(wc) ||
          wc.isBeingCaptured() || isFloatingTarget('node',id) || wc.isCurrentlyAudible() || media.isPlaying('node',id)) continue
        actions.unloadNode(id)
      }
      break
  }
}

/** The only pages Settings → About may open: the renderer names a link, never a URL. */
const ABOUT_LINKS: Record<AboutLink, string> = {
  creator: 'https://markalp.design',
  license: 'https://github.com/Claustrophobiac/cooper/blob/main/LICENSE',
  chromium: 'https://www.chromium.org/',
  electron: 'https://www.electronjs.org/',
  credits: 'https://github.com/Claustrophobiac/cooper/blob/main/package.json'
}

function refreshHistory() {
  if (settingsOpen) sendOverlay(settingsView, { type: 'workspace-history-changed' })
}

ipcMain.handle('cooper:workspace-history', async (event, profileId, action, id) => {
  if (event.sender !== settingsView?.webContents || event.senderFrame !== event.sender.mainFrame ||
      appQuitting || !profileId || profileId !== engine.activeSpaceId) throw new Error('Profile unavailable')
  if (action === 'save') checkpoint(engine, store)
  else if (action === 'restore' || action === 'undo' || action === 'delete') {
    if (typeof id !== 'string' || !id) throw new Error('Checkpoint required')
    const restoring = action === 'restore'
    const archive = restoring && store.checkpoints(profileId).some(item => item.id === id && item.archiveName)
    const undo = action === 'undo'
    const { response } = await dialog.showMessageBox(win, {
      type: restoring ? 'question' : 'warning',
      message: undo ? 'Undo this workspace change?' : archive ? 'Restore this Space to the active profile?' : restoring ? 'Restore into a new isolated profile?' : 'Delete this checkpoint?',
      detail: undo ? 'Only what the agent changed is reversed. Pages you opened or closed since stay as they are.'
        : archive ? 'The Space and its saved tabs will return to this profile.'
        : restoring ? 'Your current profile stays unchanged. The recovered copy has separate cookies and logins.'
        : 'This permanently removes the saved copy. Your current tabs stay open.',
      buttons: ['Cancel', undo ? 'Undo' : archive ? 'Restore Space' : restoring ? 'Restore copy' : 'Delete'],
      defaultId: 0, cancelId: 0
    })
    if (appQuitting || profileId !== engine.activeSpaceId) throw new Error('Profile changed')
    if (response === 1) {
      if (restoring || undo) {
        if (saveTimer) clearTimeout(saveTimer)
        flush()
        if (archive || undo) recoverLayout(engine, store, id, undo)
        else restoreCopy(engine, store, id)
        if (closeMovedViews()) refreshCurrent()
        else changed()
      } else store.clearCheckpoints(profileId, id)
    }
  } else if (action !== 'list') throw new Error('Unknown action')
  return store.checkpoints(profileId)
})

const workspacePlans = new WorkspacePlans(id => pages.has(id))
const agentCoordinator = new AgentCoordinator()
// The toolbar face asks while a native approval prompt is open.
agentCoordinator.onPromptChange = () => { if (!appQuitting) changed() }
let agentServer: Awaited<ReturnType<typeof listenForAgents>> | undefined
let startingAgentServer = false
let watchingAgentTabId: string | null = null
let resumeAfterWatch: { kind: 'node' | 'pin'; id: string } | null = null

function restoreAfterAgentWatch(resume: { kind: 'node' | 'pin'; id: string } | null): void {
  if (appQuitting || !win || win.isDestroyed()) return
  // An agent can close its tab at any time. That mustn't take you out of Settings.
  holdSettings = settingsOpen
  try {
    if (resume?.kind === 'pin' && engine.pins.has(resume.id)) showPin(resume.id)
    else if (resume?.kind === 'node' && engine.node(resume.id)) showNode(resume.id)
    else if (engine.currentNode) showNode(engine.currentNode.id)
    else {
      layout()
      changed()
    }
  } finally {
    holdSettings = false
  }
}

const agentBrowser = new AgentBrowser(
  {
    // Fail closed: no agent page loads until the user's proxy is in place.
    session: async ses => {
      privacy.hookSession(ses)
      await ses.setProxy(buildProxyConfig(settings.proxy))
    },
    page: wc => privacy.attachWebContents(wc)
  },
  () => {
    if (!appQuitting && win && !win.isDestroyed()) changed()
  },
  (tabId, view) => {
    if (watchingAgentTabId !== tabId) return
    if (win && !win.isDestroyed() && win.contentView.children.includes(view)) {
      win.contentView.removeChildView(view)
    }
    watchingAgentTabId = null
    const resume = resumeAfterWatch
    resumeAfterWatch = null
    restoreAfterAgentWatch(resume)
  }
)

function watchAgentTab(tabId: string | null): void {
  if (appQuitting || !win || win.isDestroyed()) return
  // Settings or Downloads may be standing over the watched tab. Picking it again brings it back.
  const covered = settingsOpen || downloadsOpen
  if (tabId) {
    hideDownloads(false)
    hideSettings(false)
    if (covered && tabId === watchingAgentTabId) return layout()
  }
  if (!tabId || tabId === watchingAgentTabId) {
    if (!watchingAgentTabId) return
    const prevId = watchingAgentTabId
    const prevView = agentBrowser.getView(prevId)
    if (prevView && win.contentView.children.includes(prevView)) win.contentView.removeChildView(prevView)
    agentBrowser.returnFromWatch(prevId)
    watchingAgentTabId = null
    const resume = resumeAfterWatch
    resumeAfterWatch = null
    restoreAfterAgentWatch(resume)
    return
  }
  const saved = watchingAgentTabId
    ? resumeAfterWatch
    : activePinId
      ? { kind: 'pin' as const, id: activePinId }
      : attached
        ? { kind: 'node' as const, id: attached }
        : null
  detach()
  const view = agentBrowser.detachForWatch(tabId)
  if (!view) {
    if (saved?.kind === 'pin' && engine.pins.has(saved.id)) showPin(saved.id)
    else if (saved?.kind === 'node' && engine.node(saved.id)) showNode(saved.id)
    return
  }
  resumeAfterWatch = saved
  watchingAgentTabId = tabId
  view.setBorderRadius(pageRadius())
  stackView(view)
  view.setBounds(pageRect())
  changed()
}

function stopAgents(persistOff = true) {
  clearTimeout(markTimer)
  agentMark = undefined
  endBrowsing()
  agentCoordinator.clear()
  workspacePlans.clear()
  agentBrowser.closeAll()
  agentServer?.stop()
  agentServer = undefined
  if (persistOff && settings?.agentAccessEnabled && !storeClosed) {
    saveSettings({ agentAccessEnabled: false })
  }
  sendOverlay(settingsView, { type: 'agent-access-changed', enabled: false })
  if (!appQuitting && win && !win.isDestroyed()) {
    buildMenu()
    changed()
  }
}

function ensureCurrentAgentLauncher(): AgentLauncher {
  const userDataDir = app.getPath('userData')
  const configFile = agentServer?.file ?? join(userDataDir, `agent-access-${RELEASE_CHANNEL}.json`)
  return ensureAgentLauncher({
    userDataDir,
    agentJsPath: join(app.isPackaged ? process.resourcesPath : __dirname, 'agent.js'),
    configFile
  })
}

ipcMain.handle('cooper:agent-watch', (event, tabId: unknown) => {
  if (event.sender !== sidebar?.webContents || event.senderFrame !== event.sender.mainFrame || appQuitting) {
    throw new Error('Only Cooper sidebar can watch agent tabs')
  }
  if (tabId !== null && typeof tabId !== 'string') throw new Error('Invalid agent tab ID')
  watchAgentTab(tabId)
})

ipcMain.handle('cooper:agent-sessions', event => {
  if (event.sender !== settingsView?.webContents || event.senderFrame !== event.sender.mainFrame || appQuitting) {
    throw new Error('Only Cooper settings can list agent sessions')
  }
  return agentCoordinator.listSessions().map(({ id, name, lastSeenAt, approvedOrigins }) => ({
    id,
    name,
    lastSeenAt,
    tabCount: agentBrowser.countTabsForClient(id),
    approvedOrigins
  }))
})

ipcMain.handle('cooper:agent-activity', event => {
  if (event.sender !== settingsView?.webContents || event.senderFrame !== event.sender.mainFrame || appQuitting) {
    throw new Error('Only Cooper settings can read agent activity')
  }
  return agentCoordinator.listActivity()
})

const VALID_AGENT_PROVIDERS = new Set<AgentProviderId>(['claude', 'codex', 'opencode', 'antigravity'])

ipcMain.handle('cooper:agent-providers', event => {
  if (event.sender !== settingsView?.webContents || event.senderFrame !== event.sender.mainFrame || appQuitting) {
    throw new Error('Only Cooper settings can read connected apps')
  }
  return listProviderStatuses()
})

ipcMain.handle('cooper:agent-connect', (event, id: unknown, connect: unknown) => {
  if (event.sender !== settingsView?.webContents || event.senderFrame !== event.sender.mainFrame || appQuitting) {
    throw new Error('Only Cooper settings can connect agent apps')
  }
  if (typeof id !== 'string' || !VALID_AGENT_PROVIDERS.has(id as AgentProviderId) || typeof connect !== 'boolean') {
    throw new Error('Invalid agent provider request')
  }
  const providerId = id as AgentProviderId
  if (!connect) return disconnectProvider(providerId)
  const launcher = ensureCurrentAgentLauncher()
  return connectProvider(providerId, launcher)
})

ipcMain.handle('cooper:agent-stop', (event, clientId?: unknown) => {
  const allowedSender = event.sender === sidebar?.webContents || event.sender === palette?.webContents ||
    event.sender === settingsView?.webContents
  if (!allowedSender || event.senderFrame !== event.sender.mainFrame || appQuitting) {
    throw new Error('Only Cooper UI can stop agent access')
  }
  if (typeof clientId === 'string' && clientId.length > 0) {
    agentCoordinator.revokeClient(clientId)
    agentBrowser.closeClient(clientId)
    changed()
    return
  }
  stopAgents(true)
})

function agentSetupText(action: unknown): string {
  if (action !== 'claude' && action !== 'codex' && action !== 'opencode' && action !== 'mcp' && action !== 'cli') {
    throw new Error('Unknown agent setup action')
  }
  return formatManualSetup(action, ensureCurrentAgentLauncher())
}

ipcMain.handle('cooper:agent-preview', (event, action: unknown) => {
  if (event.sender !== settingsView?.webContents || event.senderFrame !== event.sender.mainFrame || appQuitting || !agentServer) {
    throw new Error('Agent setup unavailable')
  }
  return agentSetupText(action)
})

async function startAgentServer(persistOn = false): Promise<void> {
  if (agentServer || startingAgentServer || appQuitting) return
  startingAgentServer = true
  try {
    agentServer = await listenForAgents(app.getPath('userData'), RELEASE_CHANNEL, async (signal, operation, client) => {
      agentCoordinator.touch(client)
      const clientLabel = client.name && client.name !== 'Local tool'
        ? client.name.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim()
        : ''
      const reported = clientLabel ? ' Reported client: “' + clientLabel + '”.' : ''
      // One prompt per profile. Switching profiles never carries access along.
      const askToConnect = async (): Promise<void> => {
        const profile = engine.activeSpace
        const profileName = profile.name.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim()
        const { response } = await agentCoordinator.withApprovalPrompt(() => dialog.showMessageBox(win, {
          signal,
          type: 'question',
          message: `Allow ${clientLabel ? `“${clientLabel}”` : 'a local tool'} to use your “${profileName}” profile?`,
          detail: 'Cooper can’t verify who is asking. Allow only if you just asked an agent to work with Cooper.\n\n' +
            'Until you stop it or quit Cooper, it can:\n' +
            '• Read the titles and addresses of every tab and pin in this profile, and share them with its AI provider\n' +
            (settings.agentConfirmEdits
              ? '• Suggest moving, renaming or closing tabs, and ask you before each change\n'
              : '• Move, rename and close tabs without asking again. You can undo each change\n') +
            '• Browse the web in separate, signed-out tabs',
          buttons: ['Deny', 'Allow for this session'],
          defaultId: 0,
          cancelId: 0
        }))
        if (response !== 1 || signal.aborted || appQuitting) throw new Error('Denied')
        agentCoordinator.approveProfile(client.id, profile.id)
      }
      const runWithLog = async <T>(detail: string | undefined, fn: () => Promise<T>): Promise<T> => {
        try {
          const res = await fn()
          agentCoordinator.recordActivity(client, operation.command, 'allowed', detail)
          return res
        } catch (error) {
          const denied = error instanceof Error && error.message === 'Denied'
          agentCoordinator.recordActivity(client, operation.command, denied ? 'denied' : 'error', detail)
          throw error
        }
      }
      if (isBrowserRequest(operation)) {
        return agentCoordinator.serializeClient(client.id, signal, async () => {
          if (operation.command === 'browser.inspect_active') {
            const wc = activeWebContents()
            if (!wc) throw new Error('No active page')
            const activeOrigin = originOfHttpUrl(wc.getURL())
            if (!activeOrigin) throw new Error('Active page is not a web page')
            const safeTitle = (wc.getTitle() || activeOrigin).replace(/[\p{Cc}\p{Cf}]/gu, ' ').slice(0, 120)
            return runWithLog(activeOrigin, async () => {
              const { response } = await agentCoordinator.withApprovalPrompt(() => dialog.showMessageBox(win, {
                signal,
                type: 'question',
                message: 'Allow a local tool to read your active tab “' + safeTitle + '” once?',
                detail: 'The caller is unverified.' + reported + ' Allow only if you just requested this. Cooper will share read-only visible elements and text from ' + activeOrigin + ' (password fields are redacted). The tool cannot click, type or read cookies on your personal tab.',
                buttons: ['Deny', 'Allow once'],
                defaultId: 0,
                cancelId: 0
              }))
              if (response !== 1 || signal.aborted || appQuitting) throw new Error('Denied')
              // Approval was for this site. The page can move on while the prompt is open or being read.
              const stillApproved = (): boolean =>
                activeWebContents() === wc && originOfHttpUrl(wc.getURL()) === activeOrigin
              if (!stillApproved()) throw new Error('Active tab changed')
              const target = activePinId ?? attached
              const result = await agentBrowser.inspectReadOnlyWebContents(wc, signal)
              if (!stillApproved()) throw new Error('Active tab changed')
              if (target) markAgentWork('Read by agent', [target])
              return result
            })
          }
          if (operation.command === 'browser.open' && operation.authenticated) {
            const origin = originOfHttpUrl(operation.url)
            if (!origin) throw new Error('Invalid URL')
            const origins = [origin, ...(operation.allowedOrigins ?? []).filter(o => o !== origin)]
            const profile = engine.activeSpace
            return runWithLog(origins.join(', '), async () => {
              const unapproved = origins.filter(o => !agentCoordinator.isOriginApproved(client.id, profile.id, o))
              if (unapproved.length > 0) {
                const originList = origins.length === 1
                  ? `“${origin}”`
                  : `${origins.length} sites (${origins.join(', ')})`
                const { response } = await agentCoordinator.withApprovalPrompt(() => dialog.showMessageBox(win, {
                  signal,
                  type: 'question',
                  message: `Allow a local tool to open ${originList} using your “${profile.name}” session?`,
                  detail: 'The caller is unverified.' + reported + ' Allow only if you just requested this.\n\nThe agent will be signed in as you. It can read these pages, click, type and submit forms, including sending messages, changing settings or buying things.\n\nThe tab can’t leave ' + origins.join(', ') + '. Saved passwords, cookies, downloads, device permissions and file uploads stay blocked. Stop Agent ends access immediately.',
                  buttons: ['Deny', origins.length === 1 ? 'Allow for this site' : 'Allow for these sites'],
                  defaultId: 0,
                  cancelId: 0
                }))
                if (response !== 1 || signal.aborted || appQuitting) throw new Error('Denied')
                if (engine.activeSpaceId !== profile.id) throw new Error('Profile changed')
                for (const o of unapproved) agentCoordinator.approveOrigin(client.id, profile.id, o)
              }
              const profilePartition = profile.isolated ? `persist:space-${profile.id}` : undefined
              const profileSession = profilePartition
                ? session.fromPartition(profilePartition)
                : session.defaultSession
              privacy.hookSession(profileSession, profilePartition)
              downloads.hook(profileSession)
              return await whileBrowsing('new', () => agentBrowser.execute(signal, operation, client, {
                session: profileSession,
                origin,
                allowedOrigins: origins
              }))
            })
          }
          const detail = operation.command === 'browser.open' || operation.command === 'browser.navigate'
            ? originOfHttpUrl(operation.url) ?? undefined
            : 'tabId' in operation ? agentBrowser.tabOrigin(operation.tabId, client.id) : undefined
          return runWithLog(detail, async () => {
            if (!agentCoordinator.mayRunBrowserCommand(client.id, operation.command)) await askToConnect()
            const run = () => agentBrowser.execute(signal, operation, client)
            // Listing and closing tabs is housekeeping, not work worth waking the face for.
            return await (operation.command === 'browser.list' || operation.command === 'browser.close' ? run()
              : whileBrowsing('tabId' in operation ? operation.tabId : 'new', run))
          })
        })
      }
      return agentCoordinator.serializeWorkspace(signal, async () => {
        const profile = engine.activeSpace
        const response = await runWithLog(profile.name, async () => {
          const plan = operation.command === 'workspace.apply' ? workspacePlans.get(engine, operation.planId) : null
          if (!agentCoordinator.isProfileApproved(client.id, profile.id)) await askToConnect()
          if (plan && operation.command === 'workspace.apply' && settings.agentConfirmEdits) {
            const { response } = await agentCoordinator.withApprovalPrompt(() => dialog.showMessageBox(win, {
              signal,
              type: 'question',
              message: `Apply ${plan.steps.length} ${plan.steps.length === 1 ? 'change' : 'changes'} to “${profile.name}”?`,
              detail: 'Cooper saves a local checkpoint first so you can undo in one click.\n\n' + formatPlanDetail(plan.summary, 8),
              buttons: ['Deny', 'Apply'],
              defaultId: 0,
              cancelId: 0
            }))
            if (response !== 1 || signal.aborted || appQuitting) {
              workspacePlans.discard(operation.planId)
              throw new Error('Denied')
            }
          }
          if (engine.activeSpaceId !== profile.id) throw new Error('Profile changed')
          switch (operation.command) {
            case 'workspace.preview': return workspacePlans.preview(engine, operation.steps)
            case 'workspace.apply': {
              if (saveTimer) clearTimeout(saveTimer)
              flush()
              const result = workspacePlans.apply(engine, store, operation.planId)
              const targets = new Set(Object.values(result.created))
              for (const step of plan?.steps ?? []) {
                if ('id' in step) targets.add(step.id)
                if ('ids' in step) for (const itemId of step.ids) targets.add(itemId)
                if ('intoId' in step) targets.add(step.intoId)
              }
              const ids = [...targets].filter(id => engine.sections.has(id) || engine.folders.has(id) || engine.paths.has(id))
              markAgentWork('Updating workspace', ids.length ? ids : [profile.id], true)
              refreshHistory()
              changed()
              if (plan) {
                command({ type: 'toast', label: summarizePlanToast(plan.steps), checkpointId: result.checkpointId }, false)
              }
              return result
            }
            case 'workspace.inspect': return inspectWorkspace(engine, profile.id, {
              spaceId: operation.spaceId,
              summaryOnly: operation.summaryOnly,
              activePinId
            })
            case 'workspace.search': return searchWorkspace(engine, profile.id, operation.query, operation.limit, activePinId)
            case 'workspace.find_duplicates': return findDuplicates(engine, profile.id)
            case 'workspace.find_inactive': return findInactive(engine, profile.id, operation.days)
            case 'workspace.checkpoints': return store.checkpoints(profile.id)
            case 'workspace.checkpoint': {
              const summary = checkpoint(engine, store, true)
              refreshHistory()
              return summary
            }
          }
        })
        if (operation.command !== 'workspace.apply') {
          const target = operation.command === 'workspace.inspect' && operation.spaceId
          const saving = operation.command === 'workspace.checkpoint'
          if (saving || !agentMark || agentMark.phase === 'reading') {
            markAgentWork(saving ? 'Saving checkpoint' : 'Inspected by agent', [target || profile.id], saving)
          }
        }
        return response
      })
    }, { concurrent: true })
    ensureCurrentAgentLauncher()
    if (appQuitting) stopAgents(false)
    else {
      if (persistOn && !settings.agentAccessEnabled) saveSettings({ agentAccessEnabled: true })
      buildMenu()
      changed()
    }
  } finally {
    startingAgentServer = false
  }
}

ipcMain.handle('cooper:agent-access', async (event, action: unknown, expected?: string) => {
  if (event.sender !== settingsView?.webContents || event.senderFrame !== event.sender.mainFrame || appQuitting) {
    throw new Error('Only Cooper settings can manage agent access')
  }
  if (action === 'skill') {
    clipboard.writeText(cooperAgentSkill)
    return !!agentServer
  }
  if (action === 'enable') await startAgentServer(true)
  if (action === 'disable') stopAgents(true)
  if (agentServer && (action === 'cli' || action === 'mcp' || action === 'claude' || action === 'codex' || action === 'opencode')) {
    const text = agentSetupText(action)
    if (expected !== undefined && expected !== text) throw new Error('Agent setup changed')
    clipboard.writeText(text)
  }
  return !!agentServer
})

const actions = {
  paletteTask: runPaletteTask,
  paletteContext: () => ({
    fullscreen: win.isFullScreen(),
    folded: foldedRows,
    extensions: extensions.list()
      .filter((ext) => !ext.error)
      .map(({ id, name, icon }) => ({ id, name, icon }))
  }),
  reportFolded(ids: string[]) { foldedRows = ids },
  newPath,
  openPalette: () => openPalette(),
  closePalette,
  search(query: string) {
    return searchNodes(engine, query, { history: importedHistoryCache })
  },
  /** What a new path's address row offers below it as you type. */
  async suggest(query: string): Promise<Suggestions> {
    const seen = new Set<string>()
    const pages = searchNodes(engine, query, { limit: 20, history: importedHistoryCache })
      .filter((h) => !seen.has(h.url) && seen.add(h.url))
      .slice(0, query.trim() ? 4 : 6)
    const searches = settings.searchSuggestions
      ? await searchSuggestions(settings.searchEngine, query, (u, init) => net.fetch(u, init))
      : []
    return { searches, pages }
  },
  openResult(nodeId: string, newPath: boolean) {
    const histUrl = historyUrlFromHitId(nodeId)
    if (histUrl) {
      closePalette()
      openInNewPath(histUrl)
      return
    }
    const node = engine.node(nodeId)
    if (!node) return
    closePalette()
    if (newPath) return openInNewPath(node.url)
    const spaceId = engine.paths.get(node.pathId)?.spaceId
    if (spaceId && spaceId !== engine.activeSpaceId) {
      detach()
      engine.switchSpace(spaceId)
    }
    showNode(nodeId)
  },
  openInput(input: string, engineId?: SearchEngineId) {
    closePalette()
    openInNewPath(input, engineId)
  },
  find(text: string, opts: { forward: boolean; newSearch: boolean }) {
    const wc = activeWebContents()
    if (!wc) return
    lastFind = text
    if (!text) {
      wc.stopFindInPage('clearSelection')
      sendOverlay(findBar, { type: 'find-result', result: { active: 0, total: 0 } })
      return
    }
    wc.findInPage(text, { forward: opts.forward, findNext: opts.newSearch })
  },
  closeFind,
  openFind,
  zoom: (dir: 1 | -1 | 0) => zoom(dir),
  openDownload: (id: string) => downloads.open(id),
  revealDownload: (id: string) => downloads.reveal(id),
  clearDownload: (id: string) => downloads.clear(id),
  clearAllDownloads: () => downloads.clearAll(),
  openDownloadsFolder: () => void shell.openPath(settings.downloadsDir || app.getPath('downloads')),
  openDownloads,
  closeDownloads: () => closeDownloads(),
  getSettings: () => settings,
  updateSettings: (patch: Partial<Settings>, animatePageFrame?: boolean) => saveSettings(patch, animatePageFrame),
  markWhatsNewSeen() {
    if (lastSeenChangelog === LATEST_CHANGELOG_VERSION) return
    lastSeenChangelog = LATEST_CHANGELOG_VERSION
    store.setMeta(changelogKey, lastSeenChangelog)
    changed()
  },
  async chooseDownloadsDir() {
    const r = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: settings.downloadsDir || app.getPath('downloads')
    })
    return r.canceled || !r.filePaths[0] ? settings : saveSettings({ downloadsDir: r.filePaths[0] })
  },
  openSettings,
  closeSettings: () => closeSettings(),
  openWelcome,
  closeWelcome,
  detectBrowsers(): DetectedBrowserProfile[] {
    detectedBrowsersCache = detectInstalledBrowsers()
    return detectedBrowsersCache
  },
  async importFromBrowser(req: ImportRequest): Promise<ImportResult> {
    if (detectedBrowsersCache.length === 0) detectedBrowsersCache = detectInstalledBrowsers()
    const profile = detectedBrowsersCache.find((p) => p.id === req.profileId)
    if (!profile) {
      return {
        browserName: '',
        profileName: '',
        openTabsAdded: 0,
        openTabGroupsAdded: 0,
        pinsAdded: 0,
        foldersAdded: 0,
        pathsAdded: 0,
        historyAdded: 0,
        shortcutsAdded: 0,
        searchEngineUpdated: false,
        passwordsAdded: 0,
        detectedExtensions: [],
        batchId: null,
        error: 'Could not find that browser profile on disk.'
      }
    }
    const installedIds = new Set(extensions.list().map((e) => e.id))
    const payload = await extractBrowserProfile(profile, {
      openTabs: Boolean(req.openTabs),
      bookmarks: req.bookmarks,
      pins: req.pins,
      history: req.history,
      searchShortcuts: req.searchShortcuts,
      passwords: Boolean(req.passwords),
      installedExtensionIds: installedIds
    })
    return applyImportPayload(payload, {
      openTabs: Boolean(req.openTabs),
      bookmarks: req.bookmarks,
      pins: req.pins,
      history: req.history,
      searchShortcuts: req.searchShortcuts,
      passwords: Boolean(req.passwords),
      targetSpaceId: req.targetSpaceId,
      newSpaceName: req.newSpaceName
    })
  },
  async importFromFile(targetSpaceId?: string, source?: 'safari'): Promise<ImportResult | null> {
    const res = await dialog.showOpenDialog(win, {
      title: source === 'safari' ? 'Import Safari Bookmarks' : 'Import from a Browser Export File',
      properties: ['openFile'],
      filters: source === 'safari' ? [
        { name: 'Safari Bookmarks', extensions: ['html', 'htm', 'plist'] }
      ] : [
        { name: 'Browser Exports', extensions: IS_MAC ? ['html', 'htm', 'json', 'csv', 'plist'] : ['html', 'htm', 'json', 'csv'] },
        { name: 'Bookmarks HTML', extensions: ['html', 'htm'] },
        { name: 'Passwords CSV', extensions: ['csv'] },
        { name: 'Cooper JSON Archive', extensions: ['json'] },
        ...(IS_MAC ? [{ name: 'Safari Bookmarks', extensions: ['plist'] }] : [])
      ]
    })
    if (res.canceled || !res.filePaths[0]) return null
    const filePath = res.filePaths[0]
    const ext = extname(filePath).toLowerCase()
    if (source === 'safari' && !['.html', '.htm', '.plist'].includes(ext)) return null
    const label = basename(filePath, ext) || 'File'

    if (ext === '.csv') {
      const pw = await passwords.importCsvFromFile(filePath)
      return {
        browserName: label,
        profileName: 'CSV',
        openTabsAdded: 0,
        openTabGroupsAdded: 0,
        pinsAdded: 0,
        foldersAdded: 0,
        pathsAdded: 0,
        historyAdded: 0,
        shortcutsAdded: 0,
        searchEngineUpdated: false,
        passwordsAdded: pw.imported,
        detectedExtensions: [],
        batchId: null,
        error: pw.imported === 0 ? 'No passwords found in that CSV file.' : undefined
      }
    }

    if (ext === '.plist') {
      const bookmarks = readSafariBookmarksPlist(filePath)
      return applyImportPayload(
        {
          browserName: 'Safari',
          profileName: label,
          openTabs: { tabs: [], groups: [] },
          bookmarks,
          history: [],
          search: { searchEngine: null, shortcuts: [] },
          passwords: [],
          extensions: []
        },
        { bookmarks: true, pins: true, history: false, searchShortcuts: false, targetSpaceId }
      )
    }

    const rawText = await readFile(filePath, 'utf8')
    if (ext === '.json') {
      let parsedJson: unknown = null
      try {
        parsedJson = JSON.parse(rawText)
      } catch {
        return {
          browserName: label,
          profileName: 'JSON',
          openTabsAdded: 0,
          openTabGroupsAdded: 0,
          pinsAdded: 0,
          foldersAdded: 0,
          pathsAdded: 0,
          historyAdded: 0,
          shortcutsAdded: 0,
          searchEngineUpdated: false,
          passwordsAdded: 0,
          detectedExtensions: [],
          batchId: null,
          error: 'That file is not valid JSON.'
        }
      }
      const cooperArchive = parseCooperHistoryJson(parsedJson)
      return applyImportPayload(
        {
          browserName: 'Cooper Archive',
          profileName: label,
          openTabs: { tabs: [], groups: [] },
          bookmarks: cooperArchive.bookmarks,
          history: cooperArchive.history,
          search: { searchEngine: null, shortcuts: [] },
          passwords: [],
          extensions: []
        },
        { bookmarks: true, pins: false, history: true, searchShortcuts: false, targetSpaceId }
      )
    }

    const bookmarks = parseNetscapeBookmarksHtml(rawText)
    return applyImportPayload(
      {
        browserName: 'Bookmarks File',
        profileName: label,
        openTabs: { tabs: [], groups: [] },
        bookmarks,
        history: [],
        search: { searchEngine: null, shortcuts: [] },
        passwords: [],
        extensions: []
      },
      { bookmarks: true, pins: true, history: false, searchShortcuts: false, targetSpaceId }
    )
  },
  async undoImport(batchId: string): Promise<boolean> {
    const batch = importBatches.get(batchId)
    if (!batch) return false
    if (batch.passwordIds?.length && !await passwords.removeByIds(batch.passwordIds)) return false
    importBatches.delete(batchId)
    saveImportBatches()
    const showing = { pin: activePinId, node: attached, path: engine.currentPathId }
    for (const pid of batch.pinIds) {
      destroyPinView(pid)
      engine.removePin(pid)
    }
    for (const fid of batch.folderIds ?? []) {
      if (!engine.folders.has(fid)) continue
      const removedNodes = engine.closeFolder(fid)
      for (const nid of removedNodes) destroyView(nid)
    }
    for (const pathId of batch.pathIds ?? []) {
      if (!engine.paths.has(pathId)) continue
      for (const n of engine.pathNodes(pathId)) destroyView(n.id)
      engine.closePath(pathId)
    }

    if (batch.sectionId && engine.sections.has(batch.sectionId)) {
      const removedNodes = engine.closeSection(batch.sectionId)
      for (const nid of removedNodes) destroyView(nid)
    }
    if (batch.createdSpaceId && engine.spaces.has(batch.createdSpaceId) && engine.spaces.size > 1) {
      store.clearReadingProgress(batch.createdSpaceId)
      for (const p of engine.pinsInSpace(batch.createdSpaceId)) {
        accounts.release(p.id, true)
        destroyPinView(p.id)
      }
      const removedNodes = engine.deleteSpace(batch.createdSpaceId)
      for (const nid of removedNodes) destroyView(nid)
    }
    store.deleteImportedHistoryByBatch(batch.historyBatchId)
    importedHistoryCache = store.loadImportedHistory()

    const patch: Partial<Settings> = {}
    if (batch.addedShortcutKeywords.length > 0) {
      const drop = new Set(batch.addedShortcutKeywords)
      patch.siteShortcuts = settings.siteShortcuts.filter((s) => !drop.has(s.keyword.toLowerCase()))
    }
    if (batch.prevSearchEngine) {
      patch.searchEngine = batch.prevSearchEngine
    }
    if (Object.keys(patch).length > 0) saveSettings(patch)
    // Only when the undo took away the page on screen.
    const lost = activePinId !== showing.pin || attached !== showing.node ||
      (!activePinId && engine.currentPathId !== showing.path)
    if (lost) refreshCurrent()
    else changed()
    command({ type: 'toast', label: 'Undid browser import' }, false)
    return true
  },
  lastImport(): ImportRecord | null {
    const latest = latestImportBatch()
    return latest ? { batchId: latest[0], label: latest[1].label, createdAt: latest[1].createdAt } : null
  },
  async undoLastImport(): Promise<boolean> {
    const latest = latestImportBatch()
    if (!latest) return false
    const [batchId, batch] = latest
    const parts: string[] = []
    if (batch.folderIds && batch.folderIds.length > 0) {
      parts.push(`${batch.folderIds.length} tab group ${batch.folderIds.length === 1 ? 'folder' : 'folders'}`)
    }
    if (batch.pathIds && batch.pathIds.length > 0) {
      parts.push(`${batch.pathIds.length} ${batch.pathIds.length === 1 ? 'open tab' : 'open tabs'}`)
    }
    if (batch.pinIds.length > 0) parts.push(`${batch.pinIds.length} ${batch.pinIds.length === 1 ? 'pin' : 'pins'}`)
    if (batch.sectionId && engine.sections.has(batch.sectionId)) {
      parts.push(`the “${engine.sections.get(batch.sectionId)!.name}” space, including anything you've added to it since`)
    }
    if (batch.createdSpaceId && engine.spaces.has(batch.createdSpaceId)) parts.push('the profile it created')
    if (batch.passwordIds && batch.passwordIds.length > 0) {
      parts.push(`${batch.passwordIds.length} ${batch.passwordIds.length === 1 ? 'password' : 'passwords'}`)
    }
    parts.push('its imported history')
    const last = parts.pop()
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      message: `Undo the import from ${batch.label}?`,
      detail: `This removes ${parts.length ? `${parts.join(', ')}, and ${last}` : last}. ${batch.label} itself isn't changed.`,
      buttons: ['Undo Import', 'Cancel'],
      defaultId: 1,
      cancelId: 1
    })
    if (response !== 0) return false
    return actions.undoImport(batchId)
  },
  openExtensionStoreUrls(urls: string[]): void {
    const clean = urls.filter((u) => typeof u === 'string' && u.startsWith('https://chromewebstore.google.com/')).slice(0, 10)
    if (clean.length === 0) return
    closeWelcome(true)
    for (const url of clean) openInNewPath(url)
  },
  setRecordingShortcut,
  async getAppInfo(): Promise<AppInfo> {
    return {
      version: app.getVersion(),
      channel: RELEASE_CHANNEL,
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      arch: process.arch,
      isDefaultBrowser: await checkIsDefaultBrowser(defaultBrowserDeps()),
      counts: {
        spaces: engine.spaces.size,
        sections: engine.sections.size,
        folders: engine.folders.size,
        paths: engine.paths.size,
        nodes: engine.nodes.size
      }
    }
  },
  retryUpdatesWhenOnline() {
    updater.retryWhenOnline()
  },
  checkForUpdates() {
    return updater.checkForUpdates({ userInitiated: true })
  },
  installUpdate(): void {
    updater.installUpdate()
  },
  async updateFilters(): Promise<PrivacyStats> {
    await adblock.updates.check(true)
    return privacy.getStats()
  },
  getPrivacyStats(): PrivacyStats {
    return privacy.getStats()
  },
  async setDefaultBrowser(): Promise<DefaultBrowserResult> {
    const result = await requestSetDefaultBrowser(defaultBrowserDeps())
    if (result.isDefaultBrowser) {
      stopDefaultBrowserWatch()
      broadcastDefaultBrowser(true)
    } else if (result.status === 'prompted' || result.status === 'opened-settings') {
      startDefaultBrowserWatch()
    }
    return result
  },
  async openDefaultBrowserSettings(): Promise<boolean> {
    const opened = await openSystemDefaultBrowserSettings(defaultBrowserDeps())
    if (opened && app.isPackaged) startDefaultBrowserWatch()
    return opened
  },
  async clearBrowsingData(kind: 'cache' | 'site-data', scope: ClearDataScope = 'active'): Promise<void> {
    const space = engine.activeSpace
    const allSessions = (): Electron.Session[] => {
      const set = new Set<Electron.Session>([session.defaultSession])
      for (const sp of engine.spaces.values()) {
        if (sp.isolated) set.add(session.fromPartition(`persist:space-${sp.id}`))
      }
      return [...set]
    }
    const targetSessions =
      scope === 'all'
        ? allSessions()
        : [space.isolated ? session.fromPartition(`persist:space-${space.id}`) : session.defaultSession]

    if (kind === 'cache') {
      await Promise.all(targetSessions.map((ses) => ses.clearCache()))
      command({ type: 'toast', label: scope === 'all' ? 'Cleared cache for all profiles' : 'Cleared cache' }, false)
      return
    }
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      message:
        scope === 'all'
          ? 'Sign out of every site across all profiles?'
          : `Clear cookies and site data for “${space.name}”?`,
      detail:
        scope === 'all'
          ? 'You will be signed out of websites and stored site data will be cleared in every profile.'
          : space.isolated
            ? 'You will be signed out of websites in this profile.'
            : 'You will be signed out of websites in all shared profiles.',
      buttons: ['Clear Data', 'Cancel'],
      defaultId: 1,
      cancelId: 1
    })
    if (response !== 0) return
    await Promise.all(targetSessions.map((ses) => ses.clearStorageData()))
    clearPictures()
    command(
      { type: 'toast', label: scope === 'all' ? 'Cleared cookies and site data for all profiles' : 'Cleared cookies and site data' },
      false
    )
  },
  async exportHistory(format: 'json' | 'html'): Promise<boolean> {
    const ext = format === 'html' ? 'html' : 'json'
    const res = await dialog.showSaveDialog(win, {
      title: 'Export Cooper History',
      defaultPath: join(app.getPath('downloads'), `cooper-history.${ext}`),
      filters:
        format === 'html'
          ? [{ name: 'HTML Bookmarks', extensions: ['html'] }]
          : [{ name: 'JSON Archive', extensions: ['json'] }]
    })
    if (res.canceled || !res.filePath) return false
    const spaces = [...engine.spaces.values()]
    const paths = [...engine.paths.values()]
    const nodes = [...engine.nodes.values()].map(n => engine.pathEntry(n))
    const content = format === 'html' ? formatHistoryHtml(spaces, paths, nodes) : formatHistoryJson(spaces, paths, nodes)
    await writeFile(res.filePath, content, 'utf8')
    command({ type: 'toast', label: 'Exported history' }, false)
    return true
  },
  async clearHistory(scope: ClearDataScope = 'active'): Promise<void> {
    const space = engine.activeSpace
    const targetPaths = [...engine.paths.values()].filter((t) => scope === 'all' || t.spaceId === space.id)
    const pageCount = targetPaths.reduce((sum, t) => sum + engine.pathNodes(t.id).length, 0)
    const importedCount = scope === 'all' ? importedHistoryCache.length : 0
    const progressScope = scope === 'all' ? undefined : space.id
    const visitedPins = [...pinUsage].filter(([id, usage]) =>
      usage.last && (!progressScope || engine.pins.get(id)?.spaceId === progressScope))
    if (!visitedPins.length && pageCount === 0 && importedCount === 0 && !store.hasReadingProgress(progressScope) && !store.checkpoints(progressScope).length) {
      command({ type: 'toast', label: 'No saved pages to clear' }, false)
      return
    }
    const detail =
      scope === 'all' && importedCount > 0
        ? `This closes ${targetPaths.length} ${targetPaths.length === 1 ? 'path' : 'paths'} (${pageCount} ${pageCount === 1 ? 'page' : 'pages'}) and clears ${importedCount.toLocaleString()} imported history entries. Pinned tabs and profiles stay intact.`
        : `This closes ${targetPaths.length} ${targetPaths.length === 1 ? 'path' : 'paths'} (${pageCount} ${pageCount === 1 ? 'page' : 'pages'}). Pinned tabs and profiles stay intact.`
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      message: scope === 'all' ? 'Clear history across all profiles?' : `Clear history for “${space.name}”?`,
      detail: detail + ' Saved reading positions, workspace checkpoints and archived Spaces will also be cleared.',
      buttons: ['Clear History', 'Cancel'],
      defaultId: 1,
      cancelId: 1
    })
    if (response !== 0) return
    for (const [id, { keep, unloaded }] of visitedPins) pinUsage.set(id, { keep, unloaded })
    if (visitedPins.length) savePinUsage()
    clearPictures()
    workspacePlans.clear()
    store.clearCheckpoints(progressScope)
    refreshHistory()
    store.clearReadingProgress(progressScope)
    for (const [id, view] of pinViews) {
      if (!progressScope || engine.pins.get(id)?.spaceId === progressScope) {
        accounts.release(id, true)
        readerEntries.delete(view.webContents)
        if (!view.webContents.isDestroyed()) view.webContents.send('reader:clear')
      }
    }
    for (const t of targetPaths) {
      for (const n of engine.pathNodes(t.id)) destroyView(n.id)
      engine.closePath(t.id)
    }
    if (scope === 'all' && importedCount > 0) {
      store.clearImportedHistory()
      importedHistoryCache = []
    }
    if (!engine.currentPath) newPath()
    else refreshCurrent()
    command({ type: 'toast', label: scope === 'all' ? 'Cleared history for all profiles' : 'Cleared history' }, false)
  },
  getSiteControls(): SiteControlsState | null {
    if (settingsOpen || downloadsOpen || welcomeOpen || watchingAgentTabId) return null
    const wc = activeWebContents()
    const wcUrl = wc?.getURL() || ''
    const fallbackUrl = activePinId
      ? (engine.pins.get(activePinId)?.url ?? '')
      : (attached ?? parked)
        ? (engine.node((attached ?? parked)!)?.url ?? '')
        : ''
    const origin = siteOrigin(wcUrl || fallbackUrl)
    if (!origin) return null
    // Unloaded pages have no session of their own yet, so ask for their profile's.
    const partition = partitionForSpace(engine.activeSpace.id)
    const key = privacy.permissionKey(wc?.session ?? (partition ? session.fromPartition(partition) : session.defaultSession), origin, origin)!
    const saved = settings.sitePermissions[key]
    return {
      key,
      host: new URL(origin).host,
      permissions: saved ? { ...saved } : {},
      allowNotifications: settings.allowNotifications
    }
  },
  setSitePermission(origin: string, kind: SitePermissionKind, value: PermissionDecision | null): Settings {
    const next = { ...settings.sitePermissions }
    const existing = { ...(next[origin] ?? {}) }
    if (value === null) delete existing[kind]
    else existing[kind] = value
    if (Object.keys(existing).length === 0) delete next[origin]
    else next[origin] = existing
    return saveSettings({ sitePermissions: next })
  },
  forgetSitePermissions(origin?: string): Settings {
    if (!origin) return saveSettings({ sitePermissions: {} })
    const next = { ...settings.sitePermissions }
    delete next[origin]
    return saveSettings({ sitePermissions: next })
  },
  getPasswordVaultStatus(): PasswordVaultStatus {
    return passwords.getStatus()
  },
  unlockPasswords(): Promise<SavedPasswordSummary[] | null> {
    return passwords.unlock()
  },
  lockPasswords(): void {
    passwords.lock()
  },
  passwordActivity() { passwords.activity() },
  passwordPrompt() { return passwords.prompt() },
  /** The view catches every click inside it, so it's kept to the card's own height. */
  passwordPromptHeight(height: number) {
    if (!Number.isFinite(height)) return
    passwordBubbleHeight = Math.round(Math.min(400, Math.max(100, height)))
    placePasswordBubble()
  },
  answerPasswordPrompt(choice: 'save' | 'never' | 'cancel', username: string) {
    return passwords.answer(choice, username)
  },
  changePasswordEntry(id: string, change: VaultChange) { return passwords.change(id, change) },
  passwordBackup(mode: 'backup' | 'restore', passphrase: string) { return passwords.backup(mode, passphrase) },
  revealPassword(id: string, historyIndex?: number): Promise<string | null> {
    return passwords.reveal(id, historyIndex)
  },
  copyPassword(id: string): Promise<boolean> {
    return passwords.copy(id)
  },
  savePassword(input: SavePasswordInput): Promise<SavedPasswordSummary[]> {
    return passwords.save(input)
  },
  importPasswordsCsv(): Promise<{ imported: number; skipped: number } | null> {
    return passwords.importCsv()
  },
  exportPasswordsCsv(): Promise<boolean> {
    return passwords.exportCsv()
  },
  generatePassword(length?: number, mode?: 'random' | 'letters' | 'phrase'): string {
    return passwords.generate(length, mode)
  },
  openApplePasswords(): Promise<void> {
    return passwords.openApplePasswords()
  },
  openDataFolder() {
    void shell.openPath(app.getPath('userData'))
  },
  listExtensions: () => extensions.list(),
  async loadUnpackedExtension() {
    const res = await extensions.pickAndLoadUnpacked()
    if (res.loadedName) {
      command({ type: 'toast', label: `${res.reloaded ? 'Reloaded' : 'Loaded'} “${res.loadedName}”` }, false)
    }
    return res
  },
  async reloadExtension(id: string) {
    const res = await extensions.reloadUnpacked(id)
    if (res.loadedName) {
      command({ type: 'toast', label: `Reloaded “${res.loadedName}”` }, false)
    }
    return res
  },
  revealExtension(id: string) {
    const dir = extensions.getUnpackedPath(id)
    if (!dir || !existsSync(dir)) {
      command({ type: 'toast', label: 'Extension folder not found on disk' }, false)
      return
    }
    void shell.openPath(dir)
  },
  async removeExtension(id: string) {
    await extensions.remove(id)
    return extensions.list()
  },
  openAboutLink(link: AboutLink) {
    const target = ABOUT_LINKS[link]
    if (!target) return
    hideSettings()
    openInNewPath(target)
  },
  openWebStore(url?: string) {
    hideSettings()
    const target =
      typeof url === 'string' && url.startsWith('https://chromewebstore.google.com/')
        ? url
        : 'https://chromewebstore.google.com/category/extensions'
    openInNewPath(target)
  },
  /** Double-click on the edge, or a settled drag: glide the edge to `width`. */
  setSidebarWidth(width: number) {
    const w = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.round(width)))
    const from = edgeX ?? settings.sidebarWidth
    settings = { ...settings, sidebarWidth: w }
    changed()
    store.saveSettings(settings)
    if (sidebarVisible) moveEdge(w, from === w ? 0 : 220)
  },
  /**
   * A drag on the sidebar edge ended at `raw` (the unclamped pointer width).
   * Past the minimum by enough, the sidebar slides shut; otherwise it settles
   * within the limits, springing back if it was stretched past one.
   */
  endSidebarResize(raw: number) {
    if (raw < SIDEBAR_MIN - COLLAPSE_PAST) {
      // The traffic lights go as the page edge slides over them (syncWindowButtons).
      moveEdge(pageInset(), 200, () => {
        sidebarVisible = false
        syncWindowButtons()
        changed()
      })
      return
    }
    actions.setSidebarWidth(raw)
  },
  peekSidebar(on: boolean) {
    if (!on || settings.peekSidebar) setPeek(on)
  },
  /** The card has (nearly) landed, or has started to leave: show or hide its traffic lights. */
  peekWindowButtons(show: boolean) {
    if (!peeking) return
    peekButtons = !!show
    syncWindowButtons()
  },
  pointerInPeek() {
    if (!peekRaised || !win.isFocused()) return false
    // Native macOS titlebar buttons sit above the web view and trigger DOM mouseleave.
    const cursor = screen.getCursorScreenPoint()
    const { x, y } = win.getContentBounds()
    const { width, height } = sidebar.getBounds()
    return cursor.x >= x && cursor.x < x + width && cursor.y >= y && cursor.y < y + height
  },
  setWindowColor(hex: string) {
    if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) return
    win.setBackgroundColor(hex)
    if (HAS_CAPTION_CONTROLS && winControlsState.shown) syncWinControls(false)
  },
  windowControl(action: 'minimize' | 'maximize' | 'close') {
    if (!HAS_CAPTION_CONTROLS || !win || win.isDestroyed()) return
    if (action === 'minimize') {
      hideWinControlsNow()
      win.minimize()
    } else if (action === 'maximize') {
      if (win.isMaximized()) win.unmaximize()
      else win.maximize()
    } else if (action === 'close') {
      win.close()
    }
  },
  /**
   * A small, blurred-to-be copy of the page behind where the card will float:
   * the card is a separate view, so CSS can't blur the page through it.
   */
  async peekBackdrop(): Promise<PeekBackdrop | null> {
    const view = attached ? pages.get(attached) : undefined
    if (!peeking || !view || view.webContents.isDestroyed()) return null
    const r = pageRect()
    const { height } = win.getContentBounds()
    const pad = 32
    const x0 = Math.max(r.x, PEEK_MARGIN - pad)
    const y0 = Math.max(r.y, PEEK_MARGIN - pad)
    const x1 = Math.min(r.x + r.width, PEEK_MARGIN + PEEK_W + pad)
    const y1 = Math.min(r.y + r.height, height - PEEK_MARGIN + pad)
    if (x1 - x0 < 8 || y1 - y0 < 8) return null
    try {
      // A page that isn't painting (loading, occluded) may never answer: don't hold the card.
      const img = await Promise.race([
        view.webContents.capturePage({ x: x0 - r.x, y: y0 - r.y, width: x1 - x0, height: y1 - y0 }),
        new Promise<null>((r) => setTimeout(() => r(null), 150))
      ])
      if (!img || img.isEmpty()) return null
      const small = img.resize({ width: Math.max(8, Math.round((x1 - x0) / 4)), quality: 'good' })
      return { url: 'data:image/jpeg;base64,' + small.toJPEG(70).toString('base64'), x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
    } catch {
      return null
    }
  },
  /** The renderer has painted the card's starting state: lift it over the page. */
  raisePeek() {
    if (!peeking || peekRaised || sidebarVisible) return
    peekRaised = true
    stackView(sidebar)
    layout()
    syncWindowButtons()
  },
  closeLinkPeek: () => closeLinkPeek(),
  linkPeekSettled: (seq: number, step: LinkPeekStep) => linkPeekSettled(seq, step),
  expandLinkPeek: (asNewPath?: boolean) => expandLinkPeek(!!asNewPath),
  linkPeekBack() {
    const wc = linkPeekPage?.webContents
    if (wc && !wc.isDestroyed() && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
  },
  linkPeekForward() {
    const wc = linkPeekPage?.webContents
    if (wc && !wc.isDestroyed() && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward()
  },
  linkPeekReload() {
    const wc = linkPeekPage?.webContents
    if (wc && !wc.isDestroyed()) reloadWebContents(wc)
  },
  linkPeekCopy() {
    if (!linkPeekUrl) return
    clipboard.writeText(privacy.cleanLinkForCopy(linkPeekUrl))
    command({ type: 'toast', label: 'Copied link' }, false)
  },
  async mediaControl(
    target: { kind: MediaSourceKind; targetId: string },
    action: MediaControlAction,
    value?: number
  ) {
    if (!target || (target.kind !== 'node' && target.kind !== 'pin')) return
    if (action === 'focus') {
      if (target.kind === 'pin') showPin(target.targetId)
      else actions.openResult(target.targetId, false)
      return
    }
    if (action === 'mute') {
      if (target.kind === 'pin') actions.toggleMutePin(target.targetId)
      else actions.toggleMute(target.targetId)
      return
    }
    if (action === 'dismiss') {
      media.dismiss(target.kind, target.targetId)
      return
    }
    if (action === 'float') {
      if (isFloatingTarget(target.kind, target.targetId)) {
        closeFloatingVideo({ dismiss: true })
      } else {
        await openFloatingVideo(target, 'manual')
      }
      return
    }
    const wc =
      target.kind === 'pin'
        ? pinViews.get(target.targetId)?.webContents
        : pages.get(target.targetId)?.webContents
    if (!wc || wc.isDestroyed()) return
    await media.control(target.kind, target.targetId, wc, action, value)
  },
  async toggleFloatingVideo() {
    await toggleFloatingVideo()
  },
  async pipAction(
    action: 'toggle' | 'prev' | 'next' | 'mute' | 'seek' | 'return' | 'close',
    value?: number
  ) {
    if (!pipTarget) return
    if (action === 'return') {
      closeFloatingVideo({ returnToTab: true })
      return
    }
    if (action === 'close') {
      closeFloatingVideo({ dismiss: true })
      return
    }
    const target = pipTarget
    if (action === 'mute') {
      if (target.kind === 'pin') actions.toggleMutePin(target.targetId)
      else actions.toggleMute(target.targetId)
      syncPipUi()
      return
    }
    const wc = viewOfTarget(target)?.webContents
    if (!wc || wc.isDestroyed()) return
    await media.control(target.kind, target.targetId, wc, action, value, pipFrameId)
    if (action === 'prev' || action === 'next') {
      setTimeout(() => {
        if (!wc.isDestroyed() && isFloatingTarget(target.kind, target.targetId)) {
          void enterPipInWebContents(wc, { preferredFrameId: pipFrameId, requirePlaying: false })
        }
      }, 450)
    }
    syncPipUi()
  },
  submitPath(pathId: string, input: string, engineId?: SearchEngineId) {
    const url = resolveInput(input, engineId)
    if (!url || !engine.paths.has(pathId)) return
    showNode(engine.addNode(pathId, null, url, { focus: true }).id, true)
  },
  selectNode(nodeId: string) {
    showNode(nodeId)
  },
  /** Drag and drop: move a page and its branch under another page, or out into a new path. */
  moveNode(
    nodeId: string,
    parentId: string | null,
    beforePathId: string | null = null,
    opts?: {
      folderId?: string | null
      sectionId?: string | null
      beforeFolderId?: string | null
      ref?: ItemRef | null
      pos?: PlacePos
    }
  ) {
    if (engine.moveNode(nodeId, parentId, beforePathId, opts)) {
      closeMovedViews()
      if (opts?.folderId) {
        engine.setFolderCollapsed(opts.folderId, false)
        const secId = engine.folders.get(opts.folderId)?.sectionId
        if (secId) engine.setSectionCollapsed(secId, false)
      } else if (opts?.sectionId) {
        engine.setSectionCollapsed(opts.sectionId, false)
      }
      showCurrent()
    }
  },
  placePath(
    pathId: string,
    target: { folderId: string | null; sectionId?: string | null; ref?: ItemRef | null; pos?: PlacePos }
  ) {
    engine.placePath(pathId, target)
    if (target.folderId) {
      engine.setFolderCollapsed(target.folderId, false)
      const secId = engine.folders.get(target.folderId)?.sectionId
      if (secId) engine.setSectionCollapsed(secId, false)
    } else if (target.sectionId) {
      engine.setSectionCollapsed(target.sectionId, false)
    }
    changed()
  },
  createFolder(pathId?: string, sectionId?: string | null) {
    const folder = pathId
      ? engine.createFolderWithPath(pathId)
      : engine.createFolder(engine.activeSpace.id, 'New folder', sectionId ?? null)
    if (!folder) return
    changed()
    command({ type: 'rename-folder', folderId: folder.id })
  },
  newPathInFolder(folderId: string) {
    const folder = engine.folders.get(folderId)
    if (!folder) return
    newPath(folder.id, null)
  },
  newTopPath() {
    // An empty path left behind is reused rather than adding another blank one:
    // bring it to the top level and make it current so newPath picks it up.
    const empty = engine.pathsInSpace(engine.activeSpace.id).find((t) => engine.pathNodes(t.id).length === 0)
    if (empty) {
      if (empty.folderId || empty.sectionId) engine.placePath(empty.id, { folderId: null, sectionId: null })
      engine.selectPath(empty.id)
    }
    const path = newPath(null, null)
    const first = engine.topItems(path.spaceId).find((x) => !(x.kind === 'path' && x.item.id === path.id))
    engine.placePath(path.id, {
      folderId: null,
      sectionId: null,
      ref: first ? { kind: first.kind, id: first.item.id } : null,
      pos: 'before'
    })
    changed()
  },
  newPathAfter(pathId: string) {
    if (!engine.paths.has(pathId)) return
    const slot = engine.afterPathTarget(pathId)
    const path = newPath(slot.folderId, slot.sectionId)
    // newPath adds at the container's start or end; move it to sit right below the source path.
    engine.placePath(path.id, { folderId: slot.folderId, sectionId: slot.sectionId, ref: slot.before, pos: 'before' })
    changed()
  },
  renameFolder(folderId: string, name: string) {
    engine.renameFolder(folderId, name)
    changed()
  },
  setFolderIcon(folderId: string, icon: string) {
    engine.setFolderIcon(folderId, icon)
    changed()
  },
  toggleFolder(folderId: string) {
    engine.toggleFolder(folderId)
    changed()
  },
  placeFolder(folderId: string, target: { sectionId: string | null; ref?: ItemRef | null; pos?: PlacePos }) {
    engine.placeFolder(folderId, target)
    if (target.sectionId) engine.setSectionCollapsed(target.sectionId, false)
    changed()
  },
  moveFolder(folderId: string, spaceId: string) {
    const paths = engine.pathsInFolder(folderId)
    const wasCurrent = paths.some((t) => t.id === engine.currentPathId)
    forgetMovedAccounts(paths, spaceId)
    engine.moveFolder(folderId, spaceId)
    closeMovedViews()
    if (wasCurrent) {
      detach()
      if (engine.currentPath) showCurrent()
      else newPath()
    } else changed()
  },
  createSection(initial?: { pathId?: string; folderId?: string; spaceId?: string; stay?: boolean }) {
    const spaceId = initial?.spaceId && engine.spaces.has(initial.spaceId) ? initial.spaceId : engine.activeSpace.id
    const sec =
      initial?.pathId || initial?.folderId
        ? engine.createSectionWith(initial, 'New space')
        : engine.createSection(spaceId, 'New space')
    if (!sec) return
    if (settings.singleOpenSpace) engine.collapseOtherSections(sec.spaceId, sec.id)
    changed()
    if (!initial?.stay) command({ type: 'rename-section', sectionId: sec.id })
  },
  listSections(): SectionSummary[] {
    const out: SectionSummary[] = []
    for (const sp of engine.orderedSpaces()) {
      for (const sec of engine.sectionsInSpace(sp.id)) {
        out.push({
          ...sec,
          folderCount: engine.foldersInSection(sec.id).length,
          pathCount: engine.allPathsInSection(sec.id).length
        })
      }
    }
    return out
  },
  newPathInSection(sectionId: string) {
    if (!engine.sections.has(sectionId)) return
    newPath(null, sectionId)
  },
  renameSection(sectionId: string, name: string) {
    engine.renameSection(sectionId, name)
    changed()
  },
  setSectionIcon(sectionId: string, icon: string) {
    engine.setSectionIcon(sectionId, icon)
    changed()
  },
  toggleSection(sectionId: string) {
    engine.toggleSection(sectionId)
    const sec = engine.sections.get(sectionId)
    if (settings.singleOpenSpace && sec && !sec.collapsed) {
      engine.collapseOtherSections(sec.spaceId, sec.id)
    }
    changed()
  },
  placeSection(sectionId: string, ref: ItemRef | null, pos: PlacePos = 'before') {
    engine.placeSection(sectionId, ref, pos)
    changed()
  },
  moveSection(sectionId: string, spaceId: string) {
    const paths = engine.allPathsInSection(sectionId)
    const wasCurrent = paths.some((t) => t.id === engine.currentPathId)
    forgetMovedAccounts(paths, spaceId)
    engine.moveSection(sectionId, spaceId)
    closeMovedViews()
    if (wasCurrent) {
      detach()
      if (engine.currentPath) refreshCurrent()
      else newPath()
    } else changed()
  },
  ungroupSection(sectionId: string) {
    if (!engine.sections.has(sectionId)) return
    engine.ungroupSection(sectionId)
    changed()
  },
  deleteSection(sectionId: string) {
    if (!engine.sections.has(sectionId)) return
    engine.closeSection(sectionId).forEach(destroyView)
    refreshCurrent()
  },
  /** Reverses the last delete, ungroup or move of a Space (Undo in Settings). */
  undoSection(sectionId: string): boolean {
    const showing = engine.currentPathId
    if (!engine.undoSection(sectionId)) return false
    if (closeMovedViews() || engine.currentPathId !== showing) refreshCurrent()
    else changed()
    return true
  },

  // ── pinned tabs ──

  pinNode(nodeId: string, opts?: { beforePinId?: string | null }) {
    const node = engine.node(nodeId)
    const path = node && engine.paths.get(node.pathId)
    if (!node || !path) return
    const pin = engine.createPin(path.spaceId, node.url, {
      title: node.parentId === null && path.customTitle ? path.title : node.title,
      favicon: node.favicon,
      beforePinId: opts?.beforePinId
    })
    destroyView(nodeId)
    if (engine.pathNodes(path.id).length <= 1) {
      engine.closePath(path.id)
    } else {
      // Promote the next child in line to take this page's place (same as closing a single page).
      engine.closeNode(nodeId, 'page')
    }
    showPin(pin.id)
  },
  pinUrl(url: string, opts?: { title?: string; favicon?: string | null; beforePinId?: string | null }) {
    const clean = resolveInput(url)
    if (!clean) return
    const pin = engine.createPin(engine.activeSpace.id, clean, opts)
    showPin(pin.id)
  },
  selectPin(pinId: string) {
    showPin(pinId)
  },
  resetPin(pinId: string) {
    const pin = engine.resetPin(pinId)
    if (!pin) return
    const view = pinViews.get(pinId)
    if (view && !view.webContents.isDestroyed()) {
      privacy.clearNavigationInitiator(view.webContents.id)
      void view.webContents.loadURL(pin.pinnedUrl)
    }
    changed()
  },
  setPinUrl(pinId: string, input: string) {
    const url = resolveInput(input)
    if (!url || !engine.pins.has(pinId)) return
    if (warming.has(pinId)) destroyPinView(pinId)
    deferredPins.delete(pinId)
    engine.setPinUrl(pinId, url)
    const view = pinViews.get(pinId)
    if (view && !view.webContents.isDestroyed()) {
      privacy.clearNavigationInitiator(view.webContents.id)
      void view.webContents.loadURL(url)
    }
    changed()
  },
  navigatePin(pinId: string, input: string) {
    const url = resolveInput(input)
    if (!url || !engine.pins.has(pinId)) return
    if (warming.has(pinId)) destroyPinView(pinId)
    deferredPins.delete(pinId)
    engine.updatePin(pinId, { url })
    const view = pinViews.get(pinId)
    if (view && !view.webContents.isDestroyed()) {
      privacy.clearNavigationInitiator(view.webContents.id)
      void view.webContents.loadURL(url)
    }
    showPin(pinId)
    changed()
  },
  renamePin(pinId: string, title: string) {
    engine.renamePin(pinId, title)
    changed()
  },
  reloadPin(pinId: string) {
    if (warming.has(pinId)) return showPin(pinId)
    const view = pinViews.get(pinId)
    if (view && !view.webContents.isDestroyed()) reloadWebContents(view.webContents)
    else showPin(pinId)
  },
  hoverPin(pinId: string | null) {
    clearTimeout(pinHoverTimer)
    hoverPinId = null
    if (pinId) pinHoverTimer = setTimeout(() => {
      hoverPinId = pinId
      schedulePins()
    }, 300)
  },
  unloadPin(pinId: string) {
    if (!engine.pins.has(pinId)) return
    pinUsage.set(pinId, { ...pinUsage.get(pinId), unloaded: true })
    savePinUsage()
    const wasActive = activePinId === pinId
    destroyPinView(pinId)
    if (wasActive) showCurrent()
    else changed()
  },
  toggleMutePin(pinId: string) {
    const wc = pinViews.get(pinId)?.webContents
    if (!wc || wc.isDestroyed()) return
    const next = !wc.isAudioMuted()
    wc.setAudioMuted(next)
    if (next) pinMuted.add(pinId)
    else pinMuted.delete(pinId)
    changed()
  },
  unpin(pinId: string, asPath = true, place?: UnpinPlace) {
    const wasActive = activePinId === pinId
    // Dropped under a page: that page must still exist, in the pin's space.
    const parent = place && 'parentNodeId' in place ? engine.nodes.get(place.parentNodeId) : undefined
    const pin = engine.removePin(pinId)
    destroyPinView(pinId)
    if (!pin) return changed()
    if (asPath) {
      let node: PathNode
      if (parent && engine.paths.get(parent.pathId)?.spaceId === pin.spaceId) {
        node = engine.addNode(parent.pathId, parent.id, pin.url || pin.pinnedUrl, { focus: true })
      } else {
        const path = engine.createPath(pin.spaceId, null, { position: settings.newPathPosition })
        node = engine.addNode(path.id, null, pin.url || pin.pinnedUrl, { focus: true })
        // Dropped at a spot in the list: land there, like a dragged path.
        if (place && !('parentNodeId' in place)) {
          engine.placePath(path.id, place)
          if (place.folderId) engine.setFolderCollapsed(place.folderId, false)
          const secId = place.folderId ? engine.folders.get(place.folderId)?.sectionId : place.sectionId
          if (secId) engine.setSectionCollapsed(secId, false)
        }
      }
      if (pin.title || pin.favicon) {
        engine.updateNode(node.id, { ...(pin.title ? { title: pin.title } : {}), ...(pin.favicon ? { favicon: pin.favicon } : {}) })
      }
      if (wasActive || pin.spaceId === engine.activeSpaceId) showNode(node.id)
      else changed()
    } else if (wasActive) {
      showCurrent()
    } else {
      changed()
    }
  },
  reorderPin(pinId: string, beforePinId: string | null) {
    engine.reorderPin(pinId, beforePinId)
    changed()
  },
  movePin(pinId: string, spaceId: string) {
    const pin = engine.pins.get(pinId)
    if (!pin || pin.spaceId === spaceId) return
    const wasActive = activePinId === pinId
    const fromIsolated = engine.spaces.get(pin.spaceId)?.isolated
    const toIsolated = engine.spaces.get(spaceId)?.isolated
    accounts.release(pinId, true)
    if (fromIsolated || toIsolated) destroyPinView(pinId)
    else if (wasActive) detach()
    engine.movePin(pinId, spaceId)
    if (wasActive) showCurrent()
    else changed()
  },
  pinMenu(pinId: string) {
    const pin = engine.pins.get(pinId)
    if (!pin) return Promise.resolve()
    const live = pinViews.has(pinId) && !warming.has(pinId)
    const isMuted = pinMuted.has(pinId)
    const awayFromHome = pin.url !== pin.pinnedUrl
    const otherSpaces = engine.orderedSpaces().filter((sp) => sp.id !== pin.spaceId)

    const items: ContextCommand[] = [
      {
        icon: 'reset',
        label: 'Go Back to Pinned URL',
        enabled: awayFromHome || live,
        click: () => actions.resetPin(pinId)
      },
      { icon: 'reload', label: 'Reload', click: () => actions.reloadPin(pinId) },
      {
        type: 'checkbox', icon: 'hourglass', label: 'Keep Loaded',
        checked: !!pinUsage.get(pinId)?.keep,
        click: () => {
          const usage = pinUsage.get(pinId) ?? {}
          pinUsage.set(pinId, { ...usage, keep: !usage.keep })
          savePinUsage()
          schedulePins()
        }
      },
      { icon: 'branch', label: 'Open in New Path', click: () => openInNewPath(pin.url || pin.pinnedUrl) }
    ]
    if (live) {
      items.push(
        { icon: isMuted ? 'unmute' : 'mute', label: isMuted ? 'Unmute Tab' : 'Mute Tab', click: () => actions.toggleMutePin(pinId) },
        { icon: 'unload', label: 'Unload Tab', click: () => actions.unloadPin(pinId) }
      )
    }
    items.push(
      { type: 'separator' },
      {
        icon: 'copy',
        label: 'Copy Link',
        click: () => {
          clipboard.writeText(privacy.cleanLinkForCopy(pin.url || pin.pinnedUrl))
          command({ type: 'toast', label: 'Copied link' }, false)
        }
      },
      ...(awayFromHome
        ? [
            {
              icon: 'copy' as const,
              label: 'Copy Pinned URL',
              click: () => {
                clipboard.writeText(pin.pinnedUrl)
                command({ type: 'toast', label: 'Copied pinned URL' }, false)
              }
            }
          ]
        : []),
      { icon: 'edit', label: 'Edit Pinned URL…', click: () => command({ type: 'edit-pin-url', pinId }) },
      { icon: 'rename', label: 'Rename…', click: () => command({ type: 'rename-pin', pinId }) },
      ...(awayFromHome
        ? [
            {
              icon: 'pin' as const,
              label: 'Set Current Page as Pinned URL',
              click: () => {
                engine.updatePin(pinId, { pinnedUrl: pin.url })
                changed()
                command({ type: 'toast', label: 'Updated pinned URL' }, false)
              }
            }
          ]
        : []),
      { type: 'separator' },
      ...(otherSpaces.length
        ? [
            {
              icon: 'profile' as const,
              label: 'Move to Profile',
              submenu: otherSpaces.map((sp) => ({
                icon: 'profile' as const, profileHue: sp.hue,
                label: sp.name,
                click: () => actions.movePin(pinId, sp.id)
              }))
            }
          ]
        : []),
      { icon: 'branch', label: 'Unpin to Paths', click: () => actions.unpin(pinId, true) },
      { icon: 'close', label: 'Remove Pin', click: () => actions.unpin(pinId, false) }
    )
    return popupMenu(items)
  },
  hoverPage,
  /** Middle-click: frees the page's memory; it reloads when next opened. */
  unloadNode(nodeId: string) {
    if (!engine.node(nodeId)) return
    if (engine.currentNode?.id === nodeId) {
      // Unload in place: the row stays selected, the page area shows a reload prompt.
      parked = nodeId
      closeFind()
      detach()
    }
    engine.revertDetour(nodeId)
    destroyView(nodeId)
    changed()
  },
  /** ⌘L: change this node's page in place. */
  navigateNode(nodeId: string, input: string) {
    const url = resolveInput(input)
    const node = engine.node(nodeId)
    if (!url || !node) return
    pendingNodeInitiators.delete(node)
    engine.endDetour(nodeId)
    engine.updateNode(nodeId, { url, title: '', favicon: null })
    const view = pages.get(nodeId)
    if (view) {
      privacy.clearNavigationInitiator(view.webContents.id)
      metaOf.get(view.webContents)!.programmatic = true
      void view.webContents.loadURL(url)
    }
    showNode(nodeId)
  },
  closeNode(nodeId: string, mode: CloseMode) {
    const node = engine.node(nodeId)
    if (!node) return
    const gone = mode === 'page' ? [nodeId] : engine.subtree(nodeId)
    // Nothing left after this close: close the path itself.
    if (gone.length === engine.pathNodes(node.pathId).length) return actions.closePath(node.pathId)
    const active = !activePinId && gone.includes(engine.currentNode?.id ?? '')
    engine.closeNode(nodeId, mode)
    gone.forEach(destroyView)
    afterClose(active)
    command({ type: 'closed', label: engine.peekUndoLabel() ?? 'Page' })
  },
  closePath(pathId: string) {
    const nodes = engine.pathNodes(pathId)
    const active = !activePinId && engine.currentPathId === pathId
    nodes.forEach((n) => destroyView(n.id))
    engine.closePath(pathId)
    afterClose(active)
    // An empty path closes quietly: there's nothing to undo.
    if (nodes.length) command({ type: 'closed', label: engine.peekUndoLabel() ?? 'Path' })
  },
  closeSelection(rowIds: string[]) {
    const current = engine.currentNode?.id
    const currentPath = engine.currentPathId
    const hasFolder = rowIds.some((id) => engine.folders.has(id))
    const removed = engine.closeSelection(rowIds)
    if (!removed.length && !hasFolder) return
    removed.forEach(destroyView)
    afterClose(!activePinId && (currentPath !== engine.currentPathId || (!!current && removed.includes(current))))
    command({ type: 'closed', label: engine.peekUndoLabel() ?? 'Tabs' })
  },
  renamePath(pathId: string, title: string) {
    engine.renamePath(pathId, title)
    changed()
  },
  back() {
    traverseHistory(-1)
  },
  forward() {
    traverseHistory(1)
  },
  reload() {
    const sheet = visibleSignIn()
    if (sheet) return sheet.reload()
    if (activePinId) actions.reloadPin(activePinId)
    else if (parked) showNode(parked)
    else if (attached) reloadWebContents(pages.get(attached)?.webContents)
  },
  /** Reload that bypasses the HTTP cache (Cmd/Ctrl+Shift+R). */
  hardReload() {
    const sheet = visibleSignIn()
    if (sheet) return sheet.reloadIgnoringCache()
    if (activePinId) {
      const wc = pinViews.get(activePinId)?.webContents
      if (wc && !wc.isDestroyed()) reloadWebContents(wc, true)
      else showPin(activePinId)
    } else if (parked) showNode(parked)
    else if (attached) reloadWebContents(pages.get(attached)?.webContents, true)
  },
  /** The speaker on a row's favicon: mutes or unmutes that page. */
  toggleMute(nodeId: string) {
    const wc = pages.get(nodeId)?.webContents
    if (!wc || wc.isDestroyed()) return
    const next = !wc.isAudioMuted()
    wc.setAudioMuted(next)
    if (next) muted.add(nodeId)
    else muted.delete(nodeId)
    changed()
  },
  /** The refresh button on a row's favicon: reloads that page, on screen or not. */
  reloadNode(nodeId: string) {
    const wc = pages.get(nodeId)?.webContents
    if (wc && !wc.isDestroyed()) reloadWebContents(wc)
    // Unloaded (or parked): opening it loads it fresh.
    else if (engine.node(nodeId)) showNode(nodeId)
  },
  undoClose() {
    const id = engine.undoClose()
    if (id) showNode(id)
    else showCurrent()
  },
  toggleSidebar() {
    if (peeking) {
      // Pinning a peeking sidebar: it's already on top; put it back underneath.
      peeking = false
      peekRaised = false
      peekButtons = false
      stackView(sidebar)
    }
    edgeX = edgeX ?? pageRect().x
    sidebarVisible = !sidebarVisible
    syncWindowButtons()
    const target = sidebarVisible ? settings.sidebarWidth : pageInset()
    moveEdge(target, SIDEBAR_TOGGLE_MS, undefined, sidebarToggleEase)
    changed()
  },
  ready() {
    return snapshot()
  },

  // ── spaces ──
  switchSpace(spaceId: string) {
    if (spaceId === engine.activeSpaceId || !engine.spaces.has(spaceId)) return
    const leaving = activeTabTarget()
    closeLinkPeek(false, true)
    detach()
    engine.switchSpace(spaceId)
    if (engine.currentPath) showCurrent()
    else newPath()
    maybeAutoFloatTarget(leaving, 'tab-switch')
  },
  /** From Settings (`stay`), the new profile is just added; elsewhere you go to it and name it. */
  createSpace(stay?: boolean) {
    const space = engine.createSpace(`Profile ${engine.spaces.size + 1}`)
    if (stay === true) return changed()
    actions.switchSpace(space.id)
    command({ type: 'rename-space', spaceId: space.id })
  },
  renameSpace(spaceId: string, name: string) {
    engine.updateSpace(spaceId, { name })
    changed()
  },
  movePath(pathId: string, spaceId: string) {
    const wasCurrent = engine.currentPathId === pathId
    const path = engine.paths.get(pathId)
    if (path) forgetMovedAccounts([path], spaceId)
    engine.movePath(pathId, spaceId)
    closeMovedViews()
    if (wasCurrent) {
      detach()
      if (engine.currentPath) showCurrent()
      else newPath()
    } else changed()
  },
  setSpaceIsolated(spaceId: string, isolated: boolean) {
    setIsolated(spaceId, isolated)
  },
  setSpaceColor(spaceId: string, hue: number, vivid: number) {
    if (!Number.isFinite(hue) || !Number.isFinite(vivid)) return
    engine.updateSpace(spaceId, {
      hue: ((Math.round(hue) % 360) + 360) % 360,
      vivid: Math.round(Math.min(SPACE_VIVID_MAX, Math.max(SPACE_VIVID_MIN, vivid)) * 100) / 100
    })
    changed()
  },
  deleteSpace(spaceId: string) {
    return deleteSpace(spaceId)
  },
  spaceMenu(spaceId: string) {
    const space = engine.spaces.get(spaceId)
    if (!space) return Promise.resolve()
    return popupMenu([
      { icon: 'rename', label: 'Rename…', click: () => command({ type: 'rename-space', spaceId }) },
      {
        icon: 'profile' as const, profileHue: space.hue,
        label: 'Color',
        submenu: SPACE_HUES.map((hue, i) => ({
          icon: 'profile' as const, profileHue: hue,
          label: HUE_NAMES[i],
          type: 'radio' as const,
          checked: Math.round(space.hue) === hue,
          click: () => {
            engine.updateSpace(spaceId, { hue })
            changed()
          }
        }))
      },
      {
        icon: 'cookies',
        label: 'Separate Cookies & Logins',
        type: 'checkbox',
        checked: space.isolated,
        click: () => setIsolated(spaceId, !space.isolated)
      },
      { type: 'separator' },
      { icon: 'add', label: 'New Profile', click: () => actions.createSpace() },
      { icon: 'settings', label: 'Profile Settings…', click: () => openSettings('profiles') },
      {
        icon: 'close',
        label: 'Delete Profile…',
        enabled: engine.spaces.size > 1,
        click: () => void deleteSpace(spaceId)
      }
    ])
  },
  nodeMenu(nodeId: string, opts: { open: boolean }) {
    const raw = engine.node(nodeId)
    const node = raw && engine.pathEntry(raw)
    const path = node && engine.paths.get(node.pathId)
    if (!node || !path) return Promise.resolve()

    const isTop = node.parentId === null
    const live = pages.has(nodeId)
    const isMuted = muted.has(nodeId)
    const pathNodes = engine.pathNodes(path.id)
    const pathLiveIds = pathNodes.filter((n) => pages.has(n.id)).map((n) => n.id)
    const hasChildren = engine.children(nodeId, path.id).length > 0
    const isWholePath = engine.subtree(nodeId).length === pathNodes.length
    const otherSpaces = engine.orderedSpaces().filter((sp) => sp.id !== path.spaceId)
    const foldersInSpace = engine.foldersInSpace(path.spaceId)
    const sectionsInSpace = engine.sectionsInSpace(path.spaceId)
    const pathSectionId = engine.sectionOfPath(path)

    const items: ContextCommand[] = []
    const sep = () => items.length && items.at(-1)?.type !== 'separator' && items.push({ type: 'separator' })

    // Page actions
    items.push(
      { icon: 'reload', label: 'Reload', click: () => actions.reloadNode(nodeId) },
      {
        icon: 'copy',
        label: 'Copy Link',
        click: () => {
          clipboard.writeText(privacy.cleanLinkForCopy(node.url))
          command({ type: 'toast', label: 'Copied link' }, false)
        }
      },
      {
        icon: 'duplicate',
        label: 'Duplicate',
        click: () => {
          void runPaletteTask({ type: 'duplicate', id: nodeId })
        }
      },
      {
        icon: 'edit',
        label: 'Edit Address…',
        click: () => command({ type: 'edit-node', nodeId })
      }
    )

    // Page state, and the site's settings
    sep()
    if (live) {
      items.push({
        icon: isMuted ? 'unmute' : 'mute',
        label: isMuted ? 'Unmute Page' : 'Mute Page',
        click: () => actions.toggleMute(nodeId)
      })
    }
    items.push({
      type: 'checkbox',
      icon: 'hourglass',
      label: 'Keep Loaded',
      checked: !!node.keepLoaded,
      click: () => {
        void runPaletteTask({type: 'keep', id: nodeId})
      }
    })
    items.push({
      icon: 'unload',
      label: 'Unload Page',
      enabled: live,
      click: () => actions.unloadNode(nodeId)
    })
    if (pathLiveIds.length > 1 || (!live && pathLiveIds.length > 0)) {
      items.push({
        icon: 'unload',
        label: 'Unload Path',
        click: () => pathLiveIds.forEach((id) => actions.unloadNode(id))
      })
    }
    if (engine.inDetour(nodeId)) {
      items.push({
        icon: 'back', label: 'Cancel and Return',
        click: () => {
          if (!engine.revertDetour(nodeId)) return
          const visible = attached === nodeId
          destroyView(nodeId)
          if (visible) showNode(nodeId)
          else changed()
        }
      })
    } else {
      const site = websiteMenu(node.url, pages.get(node.id)?.webContents, { inlineLinks: true })
      const host = linkHost(node.url)
      if (site.length && host) {
        items.push({
          icon: 'world',
          label: 'Site Settings',
          submenu: [{ icon: 'world', label: host, enabled: false, click: () => {} }, ...site]
        })
      }
    }

    // Organizing the path
    sep()
    items.push({ icon: 'pin', label: 'Pin to Top', click: () => actions.pinNode(nodeId) })
    if (hasChildren) {
      items.push({
        icon: opts.open ? 'collapse' : 'expand',
        label: isTop ? (opts.open ? 'Collapse Path' : 'Expand Path') : opts.open ? 'Collapse Branch' : 'Expand Branch',
        click: () => command({ type: 'toggle-fold', nodeId }, false)
      })
    }
    if (!isTop) {
      items.push({
        icon: 'branch',
        label: 'Move to New Path',
        click: () => {
          const slot = engine.afterPathTarget(path.id)
          actions.moveNode(nodeId, null, null, {
            folderId: slot.folderId,
            sectionId: slot.sectionId,
            ref: slot.before,
            pos: 'before'
          })
        }
      })
    }
    items.push({
      icon: 'rename',
      label: 'Rename Path…',
      click: () => command({ type: 'rename-path', pathId: path.id })
    })
    if (path.customTitle) {
      items.push({
        icon: 'reset',
        label: 'Reset Path Name',
        click: () => actions.renamePath(path.id, '')
      })
    }
    if (foldersInSpace.length === 0) {
      items.push({
        icon: 'folderPlus',
        label: isTop ? 'Move to New Folder…' : 'Move Path to New Folder…',
        click: () => actions.createFolder(path.id)
      })
    } else {
      const folderSubmenu: ContextCommand[] = []
      const otherFolders = foldersInSpace.filter((f) => f.id !== path.folderId)
      if (path.folderId) {
        folderSubmenu.push({
          icon: 'folderMinus',
          label: 'Remove from Folder',
          click: () => {
            const folder = engine.folders.get(path.folderId!)
            const secId = folder?.sectionId ?? null
            actions.placePath(path.id, {
              folderId: null,
              sectionId: secId,
              ref: { kind: 'folder', id: path.folderId! },
              pos: 'after'
            })
          }
        })
        if (otherFolders.length) folderSubmenu.push({ type: 'separator' })
      }
      for (const f of otherFolders) {
        folderSubmenu.push({
          icon: 'folder',
          label: f.name,
          click: () => actions.placePath(path.id, { folderId: f.id, ref: null })
        })
      }
      if (folderSubmenu.length) folderSubmenu.push({ type: 'separator' })
      folderSubmenu.push({
        icon: 'folderPlus',
        label: 'New Folder with Path…',
        click: () => actions.createFolder(path.id)
      })
      items.push({
        icon: 'folder',
        label: isTop ? 'Move to Folder' : 'Move Path to Folder',
        submenu: folderSubmenu
      })
    }
    if (sectionsInSpace.length === 0) {
      items.push({
        icon: 'spacePlus',
        label: isTop ? 'Move to New Space…' : 'Move Path to New Space…',
        click: () => actions.createSection({ pathId: path.id })
      })
    } else {
      const sectionSubmenu: ContextCommand[] = []
      const otherSections = sectionsInSpace.filter((sec) => sec.id !== pathSectionId || path.folderId !== null)
      if (pathSectionId) {
        sectionSubmenu.push({
          icon: 'spaceMinus',
          label: 'Remove from Space',
          click: () =>
            actions.placePath(path.id, {
              folderId: null,
              sectionId: null,
              ref: { kind: 'section', id: pathSectionId },
              pos: 'after'
            })
        })
        if (otherSections.length) sectionSubmenu.push({ type: 'separator' })
      }
      for (const sec of otherSections) {
        sectionSubmenu.push({
          icon: 'space',
          label: sec.name,
          click: () => actions.placePath(path.id, { folderId: null, sectionId: sec.id, ref: null })
        })
      }
      if (sectionSubmenu.length) sectionSubmenu.push({ type: 'separator' })
      sectionSubmenu.push({
        icon: 'spacePlus',
        label: 'New Space with Path…',
        click: () => actions.createSection({ pathId: path.id })
      })
      items.push({
        icon: 'space',
        label: isTop ? 'Move to Space' : 'Move Path to Space',
        submenu: sectionSubmenu
      })
    }
    if (otherSpaces.length) {
      items.push({
        icon: 'profile',
        label: isTop ? 'Move to Profile' : 'Move Path to Profile',
        submenu: otherSpaces.map((sp) => ({
          icon: 'profile',
          profileHue: sp.hue,
          label: sp.name,
          click: () => {
            actions.movePath(path.id, sp.id)
            command({ type: 'toast', label: `Moved to “${sp.name}”` }, false)
          }
        }))
      })
    }

    sep()
    if (pathNodes.length > 1) {
      items.push({
        icon: 'close',
        label: 'Close Page',
        click: () => actions.closeNode(nodeId, 'page')
      })
    }
    if (hasChildren && !isWholePath) {
      items.push({
        icon: 'close',
        label: 'Close Branch',
        click: () => actions.closeNode(nodeId, 'branch')
      })
    }
    items.push({
      icon: 'close',
      label: 'Close Path',
      click: () => actions.closePath(path.id)
    })

    return popupMenu(items)
  },
  selectionMenu(rowIds: string[]) {
    const { folders, groups } = engine.resolveSelection(rowIds)
    const tabs = [...groups.values()].flat()
    if (!tabs.length && !folders.length) return Promise.resolve()
    const liveIds = tabs.map((n) => n.id).filter((id) => pages.has(id))
    const label = tabs.length === 1 ? 'Tab' : `${tabs.length} Tabs`
    const items: ContextCommand[] = []
    if (liveIds.length) {
      items.push({
        icon: 'unload',
        label: `Unload ${label}`,
        click: () => liveIds.forEach((id) => actions.unloadNode(id))
      })
    }
    const close: ContextCommand = {
      icon: 'close',
      label: folders.length
        ? `Close ${folders.length} ${folders.length === 1 ? 'Folder' : 'Folders'} and ${tabs.length} ${tabs.length === 1 ? 'Tab' : 'Tabs'}`
        : `Close ${label}`,
      click: () => actions.closeSelection(rowIds)
    }

    // Moves operate on whole paths. Never move unselected siblings or descendants.
    const valid = [...groups.keys()]
    const ids = valid.map((path) => path.id)
    if (folders.length || ids.reduce((sum, id) => sum + engine.pathNodes(id).length, 0) !== tabs.length) {
      return popupMenu([...items, close])
    }
    const count = ids.length
    const spaceId = valid[0].spaceId
    const foldersInSpace = engine.foldersInSpace(spaceId)
    const sectionsInSpace = engine.sectionsInSpace(spaceId)
    const otherSpaces = engine.orderedSpaces().filter((sp) => sp.id !== spaceId)

    const folderSub: ContextCommand[] = []
    if (valid.some((p) => p.folderId !== null)) {
      folderSub.push({
        icon: 'folderMinus',
        label: 'Remove from Folder',
        click: () => {
          // Leaves the folder but stays in the folder's Space.
          for (const p of valid) {
            if (p.folderId) actions.placePath(p.id, { folderId: null, sectionId: engine.sectionOfPath(p), ref: null })
          }
        }
      })
      if (foldersInSpace.length) folderSub.push({ type: 'separator' })
    }
    for (const f of foldersInSpace) {
      folderSub.push({
        icon: 'folder',
        label: f.name,
        click: () => {
          for (const id of ids) actions.placePath(id, { folderId: f.id, ref: null })
        }
      })
    }
    if (folderSub.length) folderSub.push({ type: 'separator' })
    folderSub.push({
      icon: 'folderPlus',
      label: count === 1 ? 'New Folder with Path…' : `New Folder with ${count} Paths…`,
      click: () => {
        const f = engine.createFolder(spaceId, 'New Folder', null)
        for (const id of ids) engine.placePath(id, { folderId: f.id, ref: null })
        changed()
        command({ type: 'rename-folder', folderId: f.id })
      }
    })
    items.push({ icon: 'folder', label: 'Move to Folder', submenu: folderSub })

    if (sectionsInSpace.length) {
      const secSub: ContextCommand[] = []
      if (valid.some((p) => engine.sectionOfPath(p))) {
        secSub.push({
          icon: 'spaceMinus',
          label: 'Remove from Space',
          click: () => {
            for (const p of valid) {
              if (engine.sectionOfPath(p)) actions.placePath(p.id, { folderId: null, sectionId: null, ref: null })
            }
          }
        })
        secSub.push({ type: 'separator' })
      }
      for (const sec of sectionsInSpace) {
        secSub.push({
          icon: 'space',
          label: sec.name,
          click: () => {
            for (const id of ids) actions.placePath(id, { folderId: null, sectionId: sec.id, ref: null })
          }
        })
      }
      items.push({ icon: 'space', label: 'Move to Space', submenu: secSub })
    }

    if (otherSpaces.length) {
      items.push({
        icon: 'profile',
        label: 'Move to Profile',
        submenu: otherSpaces.map((sp) => ({
          icon: 'profile',
          profileHue: sp.hue,
          label: sp.name,
          click: () => {
            for (const id of ids) actions.movePath(id, sp.id)
            command({ type: 'toast', label: `Moved ${count} ${count === 1 ? 'path' : 'paths'} to “${sp.name}”` }, false)
          }
        }))
      })
    }

    items.push({ type: 'separator' })
    items.push(close)
    return popupMenu(items)
  },
  saveFolderDomains(folderId: string, domains: string[], moveExisting: boolean) {
    const error = engine.saveFolderDomains(folderId, domains, moveExisting)
    if (!error) changed()
    return error
  },
  undoFiling(id: string) {
    engine.undoFiling(id)
    changed()
  },
  undoAgentBatch(checkpointId: string) {
    if (typeof checkpointId !== 'string' || !checkpointId) return false
    try {
      if (saveTimer) clearTimeout(saveTimer)
      flush()
      recoverLayout(engine, store, checkpointId, true)
      refreshHistory()
      if (closeMovedViews()) refreshCurrent()
      else changed()
      command({ type: 'toast', label: 'Undid workspace changes' }, false)
      return true
    } catch {
      command({ type: 'toast', label: 'Could not undo. Those items changed again' }, false)
      return false
    }
  },
  folderMenu(folderId: string) {
    const folder = engine.folders.get(folderId)
    if (!folder) return Promise.resolve()
    const paths = engine.pathsInFolder(folderId)
    const liveIds = paths.flatMap((t) => engine.pathNodes(t.id)).filter((n) => pages.has(n.id)).map((n) => n.id)
    const otherSpaces = engine.orderedSpaces().filter((sp) => sp.id !== folder.spaceId)
    const sectionsInSpace = engine.sectionsInSpace(folder.spaceId)

    const items: ContextCommand[] = [
      { icon: 'add', label: 'New Path', click: () => actions.newPathInFolder(folderId) },
      {
        icon: folder.collapsed ? 'expand' : 'collapse',
        label: folder.collapsed ? 'Expand Folder' : 'Collapse Folder',
        click: () => actions.toggleFolder(folderId)
      },
      { type: 'separator' },
      { icon: 'world', label: 'Auto-file Sites…', click: () => command({ type: 'auto-file', folderId }) },
      { icon: 'rename', label: 'Rename Folder…', click: () => command({ type: 'rename-folder', folderId }) },
      { icon: 'icons', label: 'Choose Icon…', click: () => command({ type: 'pick-folder-icon', folderId }) }
    ]
    if (sectionsInSpace.length === 0) {
      items.push({
        icon: 'spacePlus',
        label: 'Move to New Space…',
        click: () => actions.createSection({ folderId })
      })
    } else {
      const sub: ContextCommand[] = []
      const otherSections = sectionsInSpace.filter((sec) => sec.id !== folder.sectionId)
      if (folder.sectionId) {
        sub.push({
          icon: 'spaceMinus',
          label: 'Remove from Space',
          click: () =>
            actions.placeFolder(folderId, {
              sectionId: null,
              ref: { kind: 'section', id: folder.sectionId! },
              pos: 'after'
            })
        })
        if (otherSections.length) sub.push({ type: 'separator' })
      }
      for (const sec of otherSections) {
        sub.push({
          icon: 'space',
          label: sec.name,
          click: () => actions.placeFolder(folderId, { sectionId: sec.id, ref: null })
        })
      }
      if (sub.length) sub.push({ type: 'separator' })
      sub.push({
        icon: 'spacePlus',
        label: 'New Space with Folder…',
        click: () => actions.createSection({ folderId })
      })
      items.push({ icon: 'space', label: 'Move to Space', submenu: sub })
    }
    if (otherSpaces.length) {
      items.push({
        icon: 'profile' as const,
        label: 'Move to Profile',
        submenu: otherSpaces.map((sp) => ({
          icon: 'profile' as const, profileHue: sp.hue,
          label: sp.name,
          click: () => {
            actions.moveFolder(folderId, sp.id)
            command({ type: 'toast', label: `Moved “${folder.name}” to ${sp.name}` }, false)
          }
        }))
      })
    }
    items.push({ type: 'separator' })
    if (liveIds.length) {
      items.push({
        icon: 'unload',
        label: 'Unload Paths',
        click: () => liveIds.forEach((id) => actions.unloadNode(id))
      })
    }
    if (paths.length) {
      items.push({
        icon: 'ungroup',
        label: 'Ungroup Folder',
        click: () => {
          engine.ungroupFolder(folderId)
          changed()
        }
      })
    }
    items.push({
      icon: 'close',
      label: paths.length ? 'Close Folder & Paths' : 'Delete Folder',
      click: () => {
        const hadPages = paths.some((t) => engine.pathNodes(t.id).length > 0)
        const removed = engine.closeFolder(folderId)
        removed.forEach(destroyView)
        showCurrent()
        if (hadPages) command({ type: 'closed', label: engine.peekUndoLabel() ?? folder.name })
      }
    })
    return popupMenu(items)
  },
  sectionMenu(sectionId: string) {
    const sec = engine.sections.get(sectionId)
    if (!sec) return Promise.resolve()
    const folders = engine.foldersInSection(sectionId)
    const paths = engine.allPathsInSection(sectionId)
    const hasItems = folders.length > 0 || paths.length > 0
    const liveIds = paths.flatMap((t) => engine.pathNodes(t.id)).filter((n) => pages.has(n.id)).map((n) => n.id)
    const otherSpaces = engine.orderedSpaces().filter((sp) => sp.id !== sec.spaceId)

    const items: ContextCommand[] = [
      { icon: 'add', label: 'New Path', click: () => actions.newPathInSection(sectionId) },
      { icon: 'folderPlus', label: 'New Folder', click: () => actions.createFolder(undefined, sectionId) },
      {
        icon: sec.collapsed ? 'expand' : 'collapse',
        label: sec.collapsed ? 'Expand Space' : 'Collapse Space',
        click: () => actions.toggleSection(sectionId)
      },
      { type: 'separator' },
      { icon: 'rename', label: 'Rename Space…', click: () => command({ type: 'rename-section', sectionId }) }
    ]
    if (otherSpaces.length) {
      items.push({
        icon: 'profile' as const,
        label: 'Move to Profile',
        submenu: otherSpaces.map((sp) => ({
          icon: 'profile' as const, profileHue: sp.hue,
          label: sp.name,
          click: () => {
            actions.moveSection(sectionId, sp.id)
            command({ type: 'toast', label: `Moved “${sec.name}” to ${sp.name}` }, false)
          }
        }))
      })
    }
    items.push({ type: 'separator' })
    if (liveIds.length) {
      items.push({
        icon: 'unload',
        label: 'Unload Paths',
        click: () => liveIds.forEach((id) => actions.unloadNode(id))
      })
    }
    if (hasItems) {
      items.push({
        icon: 'ungroup',
        label: 'Ungroup Space',
        click: () => {
          engine.ungroupSection(sectionId)
          changed()
        }
      })
    }
    items.push({
      icon: 'close',
      label: paths.length ? 'Close Space & Paths' : 'Delete Space',
      click: () => {
        const hadPages = paths.some((t) => engine.pathNodes(t.id).length > 0)
        const removed = engine.closeSection(sectionId)
        removed.forEach(destroyView)
        showCurrent()
        if (hadPages) command({ type: 'closed', label: engine.peekUndoLabel() ?? sec.name })
      }
    })
    return popupMenu(items)
  },
  pathMenu(target: { kind: 'empty'; pathId: string } | { kind: 'downloads' } | { kind: 'settings' } | { kind: 'list' }) {
    if (target.kind === 'empty') {
      if (!engine.paths.has(target.pathId)) return Promise.resolve()
      return popupMenu([{ icon: 'close', label: 'Close Path', click: () => actions.closePath(target.pathId) }])
    }
    if (target.kind === 'downloads') {
      return popupMenu([
        { icon: 'folder', label: 'Open Downloads Folder', click: () => actions.openDownloadsFolder() },
        { type: 'separator' },
        { icon: 'close', label: 'Close Downloads', click: () => actions.closeDownloads() }
      ])
    }
    if (target.kind === 'settings') {
      return popupMenu([{ icon: 'close', label: 'Close Settings', click: () => closeSettings() }])
    }
    return popupMenu([
      { icon: 'add', label: 'New Path', click: () => actions.newPath() },
      { icon: 'folderPlus', label: 'New Folder', click: () => actions.createFolder() },
      { icon: 'spacePlus', label: 'New Space', click: () => actions.createSection() },
      { icon: 'reset', label: 'Reopen Closed', enabled: engine.canUndoClose, click: () => actions.undoClose() },
      { type: 'separator' },
      { icon: 'search', label: 'Search and Commands…', click: () => actions.openPalette() }
    ])
  },
  extensionIconKey: () => extensions.iconKey,
  extensionMenu(extensionId: string, partition?: string) {
    const ses = partition && partition !== '_self' ? session.fromPartition(partition) : session.defaultSession
    const activeWc = activeWebContents() ?? undefined
    const extItems = extensionNodesToCommands(extensions.actionContextMenuNodes(ses, extensionId, activeWc))
    const items: ContextCommand[] = []
    if (extItems.length) {
      items.push(...extItems, { type: 'separator' })
    }
    if (extensions.hasOptionsPage(extensionId)) {
      items.push({ icon: 'settings', label: 'Options', click: () => { extensions.openOptionsPage(extensionId) } })
    }
    if (extensions.isUnpacked(extensionId)) {
      items.push({ icon: 'reload', label: 'Reload Extension', click: () => { void actions.reloadExtension(extensionId) } })
    }
    items.push(
      { icon: 'extension', label: 'Manage Extensions…', click: () => { actions.openSettings('extensions') } },
      { type: 'separator' },
      { icon: 'close', label: 'Remove Extension', click: () => { void actions.removeExtension(extensionId) } }
    )
    return popupMenu(items)
  },
  appMenu(anchor?: { x: number; y: number }) {
    const page = () => activeWebContents()
    const hasPage = !!page()
    const h = attachedHistory()
    const canGoBack = !!h?.canGoBack()
    const canGoForward = !!h?.canGoForward()
    const hint = (id: ShortcutId): string | undefined => shortcutHint(id, settings.shortcuts) || undefined
    const openLocation = () => {
      if (activePinId) {
        command({ type: 'edit-pin-address', pinId: activePinId })
        return
      }
      const n = engine.currentNode
      if (n) command({ type: 'edit-node', nodeId: n.id })
      else newPath()
    }
    const pinCommand: ContextCommand = activePinId
      ? { icon: 'pin', label: 'Unpin to Paths', click: () => { if (activePinId) actions.unpin(activePinId) } }
      : {
          icon: 'pin',
          label: 'Pin Current Page',
          enabled: !!engine.currentNode,
          click: () => {
            const node = engine.currentNode
            if (node && !activePinId) actions.pinNode(node.id)
          }
        }
    return popupMenu(
      [
        { icon: 'add', label: 'New Path', shortcut: hint('newPath'), click: newPathFromCommand },
        { icon: 'folderPlus', label: 'New Folder', shortcut: hint('newFolder'), click: () => actions.createFolder() },
        { icon: 'spacePlus', label: 'New Space', shortcut: hint('newSpace'), click: () => actions.createSection() },
        { icon: 'search', label: 'Search and Commands…', shortcut: hint('searchPaths'), click: () => (paletteOpen ? sendOverlay(palette, { type: 'palette-actions' }) : openPalette()) },
        { type: 'separator' },
        {
          icon: 'history',
          label: 'History',
          submenu: [
            { icon: 'reset', label: 'Reopen Closed', shortcut: hint('reopenClosed'), enabled: engine.canUndoClose, click: () => actions.undoClose() },
            { type: 'separator' },
            { icon: 'back', label: 'Back', shortcut: hint('back'), enabled: canGoBack, click: () => actions.back() },
            { icon: 'forward', label: 'Forward', shortcut: hint('forward'), enabled: canGoForward, click: () => actions.forward() },
            { type: 'separator' },
            { icon: 'save', label: 'Export History…', click: () => void actions.exportHistory('html') },
            { icon: 'privacy', label: 'Privacy Settings…', click: () => openSettings('privacy') }
          ]
        },
        { icon: 'download', label: 'Downloads', shortcut: hint('downloads'), click: () => openDownloads() },
        {
          icon: 'extension',
          label: 'Extensions',
          submenu: [
            { icon: 'extension', label: 'Manage Extensions…', click: () => openSettings('extensions') },
            { icon: 'world', label: 'Chrome Web Store', click: () => actions.openWebStore() }
          ]
        },
        { type: 'separator' },
        { icon: 'search', label: 'Find in Page…', shortcut: hint('find'), enabled: hasPage, click: openFind },
        {
          icon: 'view',
          label: 'View',
          submenu: [
            { icon: null, label: readerState() === 'open' ? 'Exit Reader Mode' : 'Enter Reader Mode',
              shortcut: hint('readerMode'), enabled: readerState() !== 'off', click: toggleReader },
            { type: 'separator' },
            { icon: 'zoomIn', label: 'Zoom In', shortcut: hint('zoomIn'), enabled: hasPage, click: () => zoom(1) },
            { icon: 'zoomOut', label: 'Zoom Out', shortcut: hint('zoomOut'), enabled: hasPage, click: () => zoom(-1) },
            { icon: 'zoomReset', label: 'Actual Size', shortcut: hint('zoomReset'), enabled: hasPage, click: () => zoom(0) },
            { type: 'separator' },
            { icon: 'reload', label: 'Reload', shortcut: hint('reload'), enabled: hasPage || !!parked, click: () => actions.reload() },
            { icon: 'edit', label: 'Open Location…', shortcut: hint('openLocation'), click: openLocation },
            pinCommand,
            { icon: 'pip', label: 'Floating Video', shortcut: hint('toggleFloatingVideo'), enabled: settings.pictureInPicture, click: () => void toggleFloatingVideo() },
            { icon: 'sidebar', label: 'Toggle Sidebar', shortcut: hint('toggleSidebar'), click: () => actions.toggleSidebar() },
            { type: 'separator' },
            { icon: 'inspect', label: 'Developer Tools', shortcut: hint('devTools'), enabled: hasPage, click: () => page()?.toggleDevTools() },
            {
              icon: 'inspect',
              label: 'Sidebar Developer Tools',
              shortcut: hint('sidebarDevTools'),
              click: () => sidebar.webContents.openDevTools({ mode: 'detach' })
            }
          ]
        },
        { icon: 'import', label: 'Import from Another Browser…', click: () => openWelcome('import') },
        { type: 'separator' },
        { icon: 'settings', label: 'Settings…', shortcut: hint('settings'), click: () => openSettings() },
        ...(hasUnseenChangelog(lastSeenChangelog)
          ? [{ icon: 'whatsnew' as const, label: 'What’s New…', dot: true, click: () => openSettings('whatsnew') }]
          : []),
        {
          icon: 'help',
          label: 'Help',
          submenu: [
            { icon: 'welcome', label: 'Welcome to Cooper…', click: () => openWelcome('welcome') },
            { icon: 'whatsnew', label: 'What’s New…', click: () => openSettings('whatsnew') },
            { icon: 'shortcuts', label: 'Keyboard & Mouse Shortcuts…', click: () => openSettings('shortcuts') },
            ...(RELEASE_CHANNEL !== 'dev' ? [windowsUpdateMenuCommand()] : []),
            { icon: 'info', label: `About ${displayName}…`, click: () => openSettings('about') }
          ]
        },
        { type: 'separator' },
        { icon: 'close', label: 'Quit Cooper', click: () => app.quit() }
      ],
      sidebar.webContents,
      { anchor, label: 'Cooper menu' }
    )
  }
}

let pathMenuView: WebContentsView | null = null
let pathMenuRequest = 0
let pendingPathMenu: { source: WebContents; request: number; callbacks: Map<number, () => void>; resolve: () => void } | null = null

function dismissPathMenu(): void {
  const pending = pendingPathMenu
  if (!pending) return
  pendingPathMenu = null
  if (pathMenuView && !win.isDestroyed()) {
    sendOverlay(pathMenuView, { type: 'path-menu-dismiss' })
    const restore = win.isFocused() && pathMenuView.webContents.isFocused()
    if (win.contentView.children.includes(pathMenuView)) win.contentView.removeChildView(pathMenuView)
    if (restore && !pending.source.isDestroyed()) pending.source.focus()
  }
  pending.source.off('destroyed', dismissPathMenu)
  pending.source.off('did-navigate', dismissPathMenu)
  pending.resolve()
}

// Only the current overlay can invoke a command. Closures stay in main, including
// the right-clicked node and destination IDs captured when the menu opened.
ipcMain.on('path-menu-choice', (event, request: number, id?: number) => {
  const pending = pendingPathMenu
  if (!pending || pending.request !== request || event.sender !== pathMenuView?.webContents) return
  const run = id === undefined ? undefined : pending.callbacks.get(id)
  dismissPathMenu()
  run?.()
})

function popupMenu(
  template: ContextCommand[],
  source = sidebar.webContents,
  opts?: { anchor?: { x: number; y: number }; label?: string }
): Promise<void> {
  dismissPathMenu()
  if (!pathMenuView || pathMenuView.webContents.isDestroyed()) {
    pathMenuView = overlayView('path-menu', dismissPathMenu)
    const wc = pathMenuView.webContents
    const discard = () => {
      if (pathMenuView?.webContents !== wc) return
      dismissPathMenu()
      pathMenuView = null
      if (!wc.isDestroyed()) wc.close()
    }
    wc.on('did-fail-load', discard)
    wc.on('render-process-gone', discard)
  }
  const view = pathMenuView
  const callbacks = new Map<number, () => void>()
  let nextId = 0
  function serialize(commands: ContextCommand[]): PathMenuItem[] {
    return commands.map((item): PathMenuItem => {
      if (item.type === 'separator') return item
      const id = nextId++
      if ('click' in item && item.enabled !== false) callbacks.set(id, item.click)
      return {
        type: 'item', id, label: item.label, icon: item.icon, iconImage: item.iconImage, profileHue: item.profileHue, shortcut: item.shortcut, disabled: item.enabled === false, dot: item.dot,
        check: item.type === 'radio' || item.type === 'checkbox' ? item.type : undefined,
        checked: item.checked,
        submenu: 'submenu' in item ? serialize(item.submenu) : undefined
      }
    })
  }
  const request = ++pathMenuRequest
  const bounds = win.getContentBounds()
  const anchor = opts?.anchor
  const useAnchor = anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.y)
  const cursor = useAnchor ? null : screen.getCursorScreenPoint()
  const x = useAnchor ? Math.round(anchor.x) : cursor!.x - bounds.x
  const y = useAnchor ? Math.round(anchor.y) : cursor!.y - bounds.y
  return new Promise((resolve) => {
    pendingPathMenu = { source, request, callbacks, resolve }
    source.once('destroyed', dismissPathMenu)
    source.once('did-navigate', dismissPathMenu)
    const show = () => {
      if (pendingPathMenu?.request !== request || win.isDestroyed() || view.webContents.isDestroyed()) return
      const current = win.getContentBounds()
      view.setBounds({ x: 0, y: 0, width: current.width, height: current.height })
      stackView(view)
      view.webContents.focus()
    }
    sendOverlay(view, {
      type: 'path-menu', request, items: serialize(template),
      x, y, label: opts?.label, ...activeTint(),
      highContrast: settings.highContrastText, reduceMotion: settings.reduceMotion
    })
    if (overlayLoaded.has(view.webContents)) {
      show()
    } else {
      // Keep the newly created overlay detached until its document finishes loading
      // so an uninitialized full-window WebContentsView never flashes over the browser.
      view.setBounds({ x: 0, y: 0, width: bounds.width, height: bounds.height })
      view.webContents.once('did-finish-load', show)
    }
  })
}


const HUE_NAMES = ['Olive', 'Blue', 'Rose', 'Teal', 'Amber', 'Violet', 'Green', 'Coral']

function spaceNodeIds(spaceId: string): string[] {
  return engine.pathsInSpace(spaceId).flatMap((t) => engine.pathNodes(t.id).map((n) => n.id))
}

/** Switching cookie jars means every live page of the space must reload. */
function setIsolated(spaceId: string, isolated: boolean): void {
  engine.updateSpace(spaceId, { isolated })
  spaceNodeIds(spaceId).forEach(id => { accounts.release(id, true); destroyView(id) })
  engine.pinsInSpace(spaceId).forEach(p => { accounts.release(p.id, true); destroyPinView(p.id) })
  if (spaceId === engine.activeSpaceId) refreshCurrent()
  else changed()
}

async function deleteSpace(spaceId: string): Promise<void> {
  const space = engine.spaces.get(spaceId)
  if (!space) return
  const count = engine.pathsInSpace(spaceId).length
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    message: `Delete “${space.name}”?`,
    detail: (count > 0
        ? `Its ${count} path${count === 1 ? '' : 's'} will be deleted too. This can't be undone.`
        : "This can't be undone.") + ' Saved workspace checkpoints and archived Spaces will also be deleted.',
    buttons: ['Delete Profile', 'Cancel'],
    defaultId: 1,
    cancelId: 1
  })
  if (response !== 0) return
  spaceNodeIds(spaceId).forEach(id => { accounts.release(id, true); destroyView(id) })
  engine.pinsInSpace(spaceId).forEach(p => { accounts.release(p.id, true); destroyPinView(p.id) })
  const wasActive = engine.activeSpaceId === spaceId
  store.clearReadingProgress(spaceId)
  engine.deleteSpace(spaceId)
  if (wasActive) {
    if (engine.currentPath) refreshCurrent()
    else newPath()
  } else changed()
}

type ActionName = keyof typeof actions

// Live sidebar-edge drags: only the page view moves, no state broadcast.
// The floating window is dragged by hand rather than with -webkit-app-region:
// macOS swallows mouse-moves over drag regions, which kept hover from working
// anywhere but the buttons. The overlay reports the gesture; the cursor's
// screen position (not the renderer's) drives the window, so moving the window
// under the pointer can't feed back into the drag.
let pipDrag: { cx: number; cy: number; x: number; y: number; lastX: number; lastY: number } | null = null
ipcMain.on('cooper:pip-drag', (e, phase: unknown, vx: unknown, vy: unknown) => {
  if (!pipWin || pipWin.isDestroyed() || !pipOverlay || e.sender !== pipOverlay.webContents) return
  const c = screen.getCursorScreenPoint()
  if (!pipTarget) return
  if (phase === 'start') {
    cancelPipAnim()
    pipWin.setOpacity(1)
    const b = pipWin.getBounds()
    // Start at the press, preserving movement across the drag threshold.
    pipDrag = {
      cx: typeof vx === 'number' && Number.isFinite(vx) ? vx : c.x,
      cy: typeof vy === 'number' && Number.isFinite(vy) ? vy : c.y,
      x: b.x, y: b.y, lastX: b.x, lastY: b.y
    }
  }
  if ((phase === 'start' || phase === 'move' || phase === 'end') && pipDrag) {
    const nx = Math.round(pipDrag.x + c.x - pipDrag.cx)
    const ny = Math.round(pipDrag.y + c.y - pipDrag.cy)
    if (nx !== pipDrag.lastX || ny !== pipDrag.lastY) {
      pipDrag.lastX = nx
      pipDrag.lastY = ny
      pipWin.setPosition(nx, ny, false)
    }
    // The final pointer sample may arrive before the next move event.
    if (phase !== 'end') return
    pipDrag = null
    const b = pipWin.getBounds()
    const wa = screen.getDisplayNearestPoint(c).workArea
    const next = settlePipPosition({
      bounds: b,
      workArea: wa,
      velocityX: typeof vx === 'number' ? vx : 0,
      velocityY: typeof vy === 'number' ? vy : 0
    })
    pipRemembered = { x: next.x, y: next.y, width: next.width }
    const dist = Math.hypot(next.x - b.x, next.y - b.y)
    if (dist >= 1) {
      const ms = Math.min(260, Math.max(140, Math.round(130 + dist * 0.22)))
      animatePipWindow({ fromBounds: b, toBounds: next, ms, onDone: () => syncPipUi() })
    } else {
      syncPipUi()
    }
  } else if (phase === 'cancel' && pipDrag) {
    const { x, y } = pipDrag
    pipWin.setPosition(x, y, false)
    pipDrag = null
    rememberPipPosition()
    syncPipUi()
  }
})

ipcMain.on('cooper:resize', (e, x: number) => {
  if (e.sender !== sidebar.webContents || typeof x !== 'number' || !sidebarVisible) return
  edgeTween?.cancel()
  edgeTween = null
  const next = Math.max(pageInset(), Math.round(x))
  if (next === edgeX) return
  edgeX = next
  layout()
})

// The sidebar-edge hint lives in its own view so it can sit over the page.
let tipOpen = false
ipcMain.on('cooper:tip', (e, y: number | null) => {
  if (e.sender !== sidebar.webContents) return
  if (typeof y !== 'number' || !sidebarVisible) {
    if (tipOpen && tipView) win.contentView.removeChildView(tipView)
    tipOpen = false
    return
  }
  const view = ensureTipView()
  view.setBounds({ x: pageRect().x + 6, y: Math.round(y) - 24, width: 200, height: 48 })
  if (tipOpen) return
  tipOpen = true
  stackView(view)
  sendOverlay(view, { type: 'tip-show', ...activeTint() })
})

// The hover card beside a sidebar page row. The sidebar reports the row the
// pointer is on; the card waits a beat before its first appearance, then
// follows from row to row at once, and stays while the pointer is on it.
const ROW_CARD_PAD = 28 // room around the card for its shadow
// Less on the left: the card sits 10px from the row, and a view covering the row takes its hover.
const ROW_CARD_PAD_LEFT = 8
const ROW_CARD_W = 70 // two 32px buttons, a 2px gap and a 2px inset
const ROW_CARD_OPEN_MS = 800
const ROW_CARD_CLOSE_MS = 140
const ROW_CARD_WARM_MS = 350
let rowCardNode: string | null = null
let rowCardSeq = 0
let rowCardTimer: ReturnType<typeof setTimeout> | undefined
let rowCardRemoveTimer: ReturnType<typeof setTimeout> | undefined
let rowCardWarmUntil = 0
let rowCardOver = false

function ensureRowCardView(): WebContentsView {
  if (!rowCardView || rowCardView.webContents.isDestroyed()) {
    rowCardView = overlayView('row-card', () => hideRowCard(true))
  }
  return rowCardView
}

function hideRowCard(now = false): void {
  clearTimeout(rowCardTimer)
  rowCardOver = false
  if (!rowCardNode) return
  rowCardNode = null
  rowCardWarmUntil = Date.now() + ROW_CARD_WARM_MS
  const view = rowCardView
  if (!view || win.isDestroyed()) return
  sendOverlay(view, { type: 'row-card-hide' })
  const remove = () => {
    if (!rowCardNode && win.contentView.children.includes(view)) win.contentView.removeChildView(view)
  }
  clearTimeout(rowCardRemoveTimer)
  if (now) remove()
  else rowCardRemoveTimer = setTimeout(remove, 120) // lets it fade out
}

function sendRowCard(nodeId: string, enter: boolean): void {
  const node = engine.node(nodeId)
  if (!node || !rowCardView) return
  if (enter) rowCardSeq++
  sendOverlay(rowCardView, {
    type: 'row-card', seq: rowCardSeq, nodeId, title: node.title, url: node.url,
    live: pages.has(nodeId), ...activeTint(),
    highContrast: settings.highContrastText, reduceMotion: settings.reduceMotion
  })
}

function showRowCard(row: { nodeId: string; x: number; y: number; height: number }, enter: boolean): void {
  if (!engine.node(row.nodeId) || win.isDestroyed()) return
  const view = ensureRowCardView()
  const { width: winW, height: winH } = win.getContentBounds()
  // As tall as the row it belongs to, and level with it.
  const cardH = Math.round(Math.min(Math.max(row.height, 24), 48))
  const x = Math.min(Math.round(row.x), winW - ROW_CARD_W - 8) - ROW_CARD_PAD_LEFT
  const y = Math.max(8, Math.min(Math.round(row.y), winH - cardH - 8)) - ROW_CARD_PAD
  view.setBounds({ x, y, width: ROW_CARD_W + ROW_CARD_PAD_LEFT + ROW_CARD_PAD, height: cardH + ROW_CARD_PAD * 2 })
  clearTimeout(rowCardRemoveTimer)
  rowCardNode = row.nodeId
  sendRowCard(row.nodeId, enter)
  const attach = () => {
    if (rowCardNode && !win.isDestroyed() && !win.contentView.children.includes(view)) stackView(view)
  }
  // Like the menus: never attach an overlay before its document has loaded.
  if (overlayLoaded.has(view.webContents)) attach()
  else view.webContents.once('did-finish-load', attach)
}

ipcMain.on('cooper:row-card', (e, row: { nodeId: string; x: number; y: number; height: number } | null, now?: boolean) => {
  if (e.sender !== sidebar.webContents) return
  clearTimeout(rowCardTimer)
  if (!row || typeof row.nodeId !== 'string' || ![row.x, row.y, row.height].every(Number.isFinite)) {
    if (now) hideRowCard(true)
    else rowCardTimer = setTimeout(() => { if (!rowCardOver) hideRowCard() }, ROW_CARD_CLOSE_MS)
    return
  }
  if (rowCardNode || Date.now() < rowCardWarmUntil) showRowCard(row, !rowCardNode)
  else rowCardTimer = setTimeout(() => { if (win.isFocused()) showRowCard(row, true) }, ROW_CARD_OPEN_MS)
})

ipcMain.on('cooper:row-card-hover', (e, over: boolean) => {
  if (e.sender !== rowCardView?.webContents) return
  rowCardOver = !!over
  clearTimeout(rowCardTimer)
  if (!over) rowCardTimer = setTimeout(() => hideRowCard(), ROW_CARD_CLOSE_MS)
})

ipcMain.on('cooper:row-card-act', (e, act: 'sleep' | 'copy') => {
  if (e.sender !== rowCardView?.webContents || !rowCardNode) return
  const node = engine.node(rowCardNode)
  if (!node) return hideRowCard(true)
  if (act === 'copy') clipboard.writeText(privacy.cleanLinkForCopy(node.url))
  if (act === 'sleep' && pages.has(node.id)) {
    actions.unloadNode(node.id)
    sendRowCard(node.id, false)
  }
})

ipcMain.on('cooper:editing', (e, draft: boolean) => {
  if (metaOf.has(e.sender) || pinMeta.has(e.sender)) setEditing(e.sender, draft !== false)
})

ipcMain.on('cooper:scroll', (e, y: number) => {
  const meta = metaOf.get(e.sender)
  if (!meta || typeof y !== 'number') return
  const node = engine.node(meta.nodeId)
  if (!node || Math.abs((node.scrollY ?? 0) - y) < 8) return
  engine.updateNode(meta.nodeId, { scrollY: y })
  scheduleSave(1500)
})

/**
 * Keeps a page-opened native popup window's title prefixed with the real punycode-safe
 * host of its current page, updated on navigation and title changes and not overridable.
 * Only a committed page counts: until then the opener can still draw in the window, so
 * naming the address being loaded would put a trusted name on the opener's content.
 */
function lockPopupWindowTitle(popupWin: BrowserWindow, openerUrl: string): void {
  const wc = popupWin.webContents
  let currentUrl = ''
  let currentTitle = ''
  const apply = () => {
    if (popupWin.isDestroyed()) return
    popupWin.setTitle(formatPopupWindowTitle({ url: currentUrl, pageTitle: currentTitle, openerUrl }))
  }
  apply()
  popupWin.on('page-title-updated', (event, title) => {
    event.preventDefault()
    currentTitle = title
    apply()
  })
  wc.on('did-navigate', (_e, url) => {
    currentUrl = url
    currentTitle = wc.isDestroyed() ? '' : wc.getTitle()
    apply()
  })
  wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    if (!isMainFrame) return
    currentUrl = url
    currentTitle = wc.isDestroyed() ? '' : wc.getTitle()
    apply()
  })
}

// ⌘ / ⇧ held anywhere in the window: the sidebar marks where a modified link click will land.
let cmdHeld = false
// Tracked for every webContents in the window (pages, pins, sidebar, palette,
// settings, Peek…): a shortcut like ⌘T or ⌘W moves focus mid-press, so the
// key-up lands somewhere else. Every key event carries the modifier flags too,
// so any key pressed or released afterwards also corrects a missed one.
app.on('web-contents-created', (_e, wc) => {
  // Never allow <webview> guests in any WebContents.
  wc.on('will-attach-webview', (event) => {
    event.preventDefault()
  })
  wc.on('did-create-window', (popupWin) => {
    if (uiContents.has(wc)) return
    if (privacy && !popupWin.webContents.isDestroyed()) {
      privacy.attachWebContents(popupWin.webContents)
    }
    lockPopupWindowTitle(popupWin, wc.getURL())
  })
  // Default hardened popup handler for child windows opened via `{ action: 'allow' }`.
  // Cooper's own pages, pins, peek, sign-in, and extension windows override this after creation.
  wc.setWindowOpenHandler(({ url }) => {
    if (uiContents.has(wc)) return { action: 'deny' }
    if (handleMailto(url, wc)) return { action: 'deny' }
    if (isExternalAppScheme(url)) {
      void privacy.confirmExternal(wc, url, wc.getURL()).then(ok => { if (ok) void shell.openExternal(url) })
      return { action: 'deny' }
    }
    if (
      !isAllowedWindowOpenUrl(url, {
        allowBlank: true,
        allowWebBlob: true,
        canOpenExtension: u => (extensions ? extensions.mayOpen(wc, u) : false)
      })
    ) {
      return { action: 'deny' }
    }
    return { action: 'allow', overrideBrowserWindowOptions: HARDENED_POPUP_WINDOW_OPTIONS }
  })
  // Guard renderer-initiated navigations & redirects on every non-UI WebContents.
  const guardNavigation = (event: Electron.Event, targetUrl: string) => {
    if (uiContents.has(wc)) {
      const devUrl = !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined
      if (!devUrl || !targetUrl.startsWith(devUrl)) event.preventDefault()
      return
    }
    if (
      !isAllowedPageNavigation(wc.getURL(), targetUrl, {
        canOpenExtension: u => (extensions ? extensions.mayOpen(wc, u) : false)
      })
    ) {
      event.preventDefault()
    }
  }
  wc.on('will-navigate', (event, targetUrl) => {
    if (!uiContents.has(wc) && !metaOf.has(wc) && !pinMeta.has(wc) && handleMailto(targetUrl, wc)) {
      event.preventDefault()
      return
    }
    guardNavigation(event, targetUrl)
  })
  wc.on('will-redirect', guardNavigation)
  if (wc.opener && privacy) {
    privacy.attachWebContents(wc)
  }

  wc.on('before-input-event', (event, i) => {
    if (!win || win.isDestroyed() || BaseWindow.getFocusedWindow() !== win) return
    if (pendingAutofill && wc === pendingAutofill.wc && i.type === 'keyDown') {
      if (handleAutofillKey(i.key)) {
        event.preventDefault()
        return
      }
    }
    setCmdHeld(i.key === PRIMARY_MOD_KEY ? i.type !== 'keyUp' : IS_MAC ? i.meta : i.control)
    setShiftHeld(i.key === 'Shift' ? i.type !== 'keyUp' : i.shift)
    if (cycle) {
      if ((i.type === 'keyUp' && i.key === 'Control') || !i.control) {
        finishCycle(i.type === 'keyUp')
        return
      }
      if (i.type === 'keyDown' && i.key === 'Escape') {
        event.preventDefault()
        finishCycle(false)
        return
      }
      if (i.type === 'keyDown' && !['Shift', 'Control', 'Tab'].includes(i.key)) finishCycle(false)
    }
    // Preventing a held Tab keydown in Electron also drops subsequent keyups,
    // including Control. Suppress the native menu shortcut instead until release.
    if (i.type !== 'keyDown' || recordingShortcut || welcomeOpen) return
    if (i.code !== 'Tab' && (!paletteBindings.size || paletteOpen)) return
    const key = eventToAccelerator({
      key: i.key, code: i.code, ctrlKey: i.control, shiftKey: i.shift, altKey: i.alt, metaKey: i.meta
    })
    if (!key) return
    const paletteCommand = paletteBindings.get(key)
    if (paletteCommand && !paletteOpen) {
      event.preventDefault()
      if (!i.isAutoRepeat) openPalette(paletteCommand)
      return
    }
    if (i.code !== 'Tab') return
    for (const id of ['nextTab', 'previousTab'] as const) {
      if (key !== resolveShortcut(id, settings.shortcuts)) continue
      cycleTab(id === 'nextTab' ? 1 : -1, i.control)
      if (cycle && i.control) {
        if (cycleInput !== wc) {
          if (cycleInput && !cycleInput.isDestroyed()) cycleInput.setIgnoreMenuShortcuts(false)
          cycleInput = wc
          wc.setIgnoreMenuShortcuts(true)
        }
      } else event.preventDefault()
      return
    }
  })
})
// The mouse moving over a page also says which of them are down, which clears a
// key-up nobody saw. A report can be older than a press that just happened.
let modifierPressedAt = 0
ipcMain.on('cooper:modifiers', (e, held: { meta: boolean; ctrl: boolean; shift: boolean }) => {
  if (e.sender !== activeWebContents() || Date.now() - modifierPressedAt < 500) return
  if (!(IS_MAC ? held.meta : held.ctrl)) setCmdHeld(false)
  if (!held.shift) setShiftHeld(false)
})
function clearHeldModifiers(): void {
  setCmdHeld(false)
  setShiftHeld(false)
}
function setCmdHeld(held: boolean): void {
  const next = held && settings.showCmdHint
  if (next === cmdHeld) return
  cmdHeld = next
  if (next) modifierPressedAt = Date.now()
  syncLinkHint()
}

function setShiftHeld(held: boolean): void {
  const next = held && settings.shiftClickPeek && !linkPeekOpen
  if (next === shiftHeld) return
  shiftHeld = next
  if (next) modifierPressedAt = Date.now()
  sidebar.webContents.send('command', { type: 'shift-held', held: next } satisfies UiCommand)
  syncLinkHint()
}

// ⌘ or ⇧ held over a link: a label by the cursor says what clicking it does.
// Its own small view, so it can sit over the page; it follows the cursor
// while it's up, off to the lower right so the pointer stays on the page.
const LINK_HINT = { width: 180, height: 44, dx: 12, dy: 16 } // room for the shadow
let hoveredLink = ''
let linkHintFollow: ReturnType<typeof setInterval> | null = null
let linkHintKind: LinkHintKind | null = null
function setHoveredLink(url: string): void {
  hoveredLink = url
  syncLinkHint()
}
/** Whether a ⌘-click on this link stays on the page. Pins and sign-in steps keep their own behavior. */
function staysOnModClick(wc: WebContents, url: string): boolean {
  const node = engine.node(metaOf.get(wc)?.nodeId ?? '')
  return !!node && node.id === attached && !engine.inDetour(node.id) && modClickStays(wc.getURL(), url, settings)
}
ipcMain.on('cooper:mod-click-stays', (e, url: unknown) => {
  e.returnValue = typeof url === 'string' && e.senderFrame === e.sender.mainFrame && staysOnModClick(e.sender, url)
})
/** The ordinary link under the cursor in each page, or '' for none. */
const plainLinks = new WeakMap<WebContents, string>()
ipcMain.on('cooper:plain-link', (e, url: unknown) => {
  if (typeof url !== 'string' || e.senderFrame !== e.sender.mainFrame) return
  plainLinks.set(e.sender, url)
  // Leaving a link: Chromium clears its address a moment later, so wait rather than flash another label.
  if (e.sender === activeWebContents()) setTimeout(syncLinkHint, url ? 0 : 100)
})
/** What a ⌘-click does: on the link under the cursor, or on this website's links in general. */
function cmdClickKind(): LinkHintKind {
  const wc = activeWebContents()
  if (wc) {
    const link = plainLinks.get(wc)
    const node = engine.node(metaOf.get(wc)?.nodeId ?? '')
    if (hoveredLink ? !!link && staysOnModClick(wc, link)
      : !!node && !engine.inDetour(node.id) && linkMode(node.url, settings) === 'branch') return 'stay'
  }
  return settings.cmdClickLink === 'new-path' ? 'new-path' : 'branch'
}
let sentCmdKind: LinkHintKind | null = null
function syncLinkHint(): void {
  const cmdKind = cmdHeld ? cmdClickKind() : null
  if (cmdKind !== sentCmdKind) {
    sentCmdKind = cmdKind
    sidebar.webContents.send('command', { type: 'cmd-held', kind: cmdKind } satisfies UiCommand)
  }
  const kind: LinkHintKind | null =
    !hoveredLink || !win.isFocused() || linkPeekOpen ? null : cmdKind ?? (shiftHeld ? 'peek' : null)
  if (kind === linkHintKind) return
  linkHintKind = kind
  if (!kind) {
    if (linkHintFollow) {
      clearInterval(linkHintFollow)
      linkHintFollow = null
      if (linkHintView) win.contentView.removeChildView(linkHintView)
    }
    return
  }
  const view = ensureLinkHintView()
  let lastHintX = NaN
  let lastHintY = NaN
  const place = () => {
    const c = win.getContentBounds()
    const p = screen.getCursorScreenPoint()
    const x = Math.round(Math.min(p.x - c.x + LINK_HINT.dx, c.width - LINK_HINT.width - 4))
    const y = Math.round(Math.min(p.y - c.y + LINK_HINT.dy, c.height - LINK_HINT.height - 4))
    if (x === lastHintX && y === lastHintY) return
    lastHintX = x
    lastHintY = y
    view.setBounds({ x, y, width: LINK_HINT.width, height: LINK_HINT.height })
  }
  if (!linkHintFollow) {
    place()
    linkHintFollow = setInterval(place, 16)
    stackView(view)
  }
  sendOverlay(view, { type: 'tip-show', kind, ...activeTint() })
}

// ── swipe back/forward ──
// A two-finger swipe's movement arrives from the page (preload/page.ts). The
// page stays put; a bubble with a chevron comes in from the side it's going,
// in its own small view over the page, and fills in past the threshold.
// It's decided when the fingers lift, which macOS reports (swipeTouch). Where
// nothing does, Chromium's end of the scroll gesture is a lift, and so are a
// few frames of momentum: smooth where fingers usually aren't. Past the
// threshold, or thrown hard enough to get there, it goes; short of it,
// nothing happens.
// Load once outside the wheel handler so the first threshold crossing stays responsive.
function loadSwipeHaptic(): (() => void) | undefined {
  if (process.platform !== 'darwin') return
  try {
    return require('macos-haptics').performAlignment
  } catch {
    // The optional native module may be absent. Navigation still works.
    return
  }
}
const swipeHaptic = loadSwipeHaptic()
const SWIPE_REST = 2000 // ms without movement before a held swipe is dropped
const SWIPE_VIEW = { width: 72, height: 72 }
let swipe: {
  nodeId: string
  wc: WebContents
  onInput: (_e: Electron.Event, ev: Electron.InputEvent) => void
  dx: number
  haptic: (() => void) | undefined
  side: 'back' | 'forward' | null
  recent: SwipeStep[]
  fallback: ReturnType<typeof setTimeout> | null
  lift: ReturnType<typeof setTimeout> | null
} | null = null
// After a swipe is decided, the rest of that gesture (momentum mostly) is spent.
const spentSwipe = createSpentSwipe()
// The page's last steps arrive a little after the lift does.
const SWIPE_LATE = 32 // ms
/** Whether fingers are on the trackpad; null when the device doesn't say. */
let swipeTouch: boolean | null = null

function swipeLifted(): void {
  if (!swipe || swipe.lift) return
  const at = Date.now()
  swipe.lift = setTimeout(() => finishSwipe(swipe ? swipeThrow(swipe.recent, at) : 0), SWIPE_LATE)
}

try {
  macAddon()?.watchScrollTouch?.((touch) => {
    swipeTouch = touch === 2 ? null : touch === 1
    if (touch === 0) swipeLifted()
    if (touch === 1) {
      // Down again before the last one was settled: settle it, then start clean.
      if (swipe) finishSwipe(swipe.lift ? swipeThrow(swipe.recent, Date.now()) : 0, !swipe.lift)
      spentSwipe.reset()
    }
  })
} catch {
  // Swipes fall back to Chromium's gesture end.
}
let swipeViewOpen = false
let swipeViewClose: ReturnType<typeof setTimeout> | null = null

function canSwipe(dir: 'back' | 'forward'): boolean {
  const h = attachedHistory()
  return dir === 'back' ? !!h?.canGoBack() : !!h?.canGoForward()
}

function swipeSend(c: Extract<UiCommand, { type: 'swipe' }>): void {
  sendOverlay(swipeView, c)
}

function placeSwipeView(dir: 'back' | 'forward'): void {
  const view = ensureSwipeView()
  const r = pageRect()
  const x = dir === 'back' ? r.x : r.x + r.width - SWIPE_VIEW.width
  view.setBounds({ x, y: Math.round(r.y + (r.height - SWIPE_VIEW.height) / 2), ...SWIPE_VIEW })
  if (swipeViewClose) clearTimeout(swipeViewClose)
  swipeViewClose = null
  if (swipeViewOpen) return
  swipeViewOpen = true
  stackView(view)
}

function swipeMoved(d: number): void {
  if (!settings.swipeNavigation || !attached || !d) return
  // Another tab came up mid-swipe: what's left of the gesture isn't for it.
  if (swipe && swipe.nodeId !== attached) finishSwipe()
  if (spentSwipe.swallows(d, Date.now())) return
  if (!swipe) {
    // Fingers moving right scroll content right (d < 0): back.
    if (!canSwipe(d < 0 ? 'back' : 'forward')) return
    const wc = pages.get(attached)?.webContents
    if (!wc || wc.isDestroyed()) return
    // Attach `input-event` only for the duration of an active swipe so normal
    // mousemove/typing never crosses C++→JS into the main process.
    const onInput = (_e: Electron.Event, ev: Electron.InputEvent) => {
      // Chromium can end its gesture early; the trackpad knows better.
      if (ev.type === 'gestureScrollEnd' && swipeTouch === null) finishSwipe()
    }
    wc.on('input-event', onInput)
    swipe = { nodeId: attached, wc, onInput, dx: 0, haptic: swipeHaptic, side: null, recent: [], fallback: null, lift: null }
  }
  swipe.dx = swipeTravel(swipe.dx, d, canSwipe('back'), canSwipe('forward'))
  const dir = swipe.dx ? (swipe.dx < 0 ? 'back' : 'forward') : (swipe.side ?? (d < 0 ? 'back' : 'forward'))
  if (swipe.side !== dir) {
    swipe.side = dir
    placeSwipeView(dir)
  }
  const progress = Math.abs(swipe.dx) / SWIPE_GO
  swipeSend({ type: 'swipe', phase: 'move', dir, progress, reduceMotion: reducedMotion(), ...activeTint() })
  // Tick once as the arrow fills, even if the fingers cross the threshold again.
  if (progress >= 1 && swipe.haptic) {
    swipe.haptic()
    swipe.haptic = undefined
  }
  // Resting fingers can take their time. If the end never comes, put the
  // bubble away without going anywhere: nobody let go.
  if (swipe.fallback) clearTimeout(swipe.fallback)
  swipe.fallback = setTimeout(() => finishSwipe(0, true), SWIPE_REST)
  swipe.recent.push({ d, at: Date.now() })
  if (swipe.recent.length > 12) swipe.recent.shift()
  if (swipeTouch === null) {
    const coast = swipeCoast(swipe.recent.map((s) => s.d))
    if (coast !== null) finishSwipe(coast)
  } else if (!swipeTouch) {
    // A busy page passed the swipe on after the fingers had already left.
    swipeLifted()
  }
}

/** Decide the swipe. `coast` is how much further its momentum would carry it. */
function finishSwipe(coast = 0, abandoned = false): void {
  const s = swipe
  swipe = null
  if (!s) return
  if (!s.wc.isDestroyed()) s.wc.off('input-event', s.onInput)
  if (s.fallback) clearTimeout(s.fallback)
  if (s.lift) clearTimeout(s.lift)
  spentSwipe.spend(Date.now())
  const dir = s.dx < 0 ? 'back' : 'forward'
  const reach = (s.dx + coast) * Math.sign(s.dx)
  const go = !abandoned && s.nodeId === attached && reach >= SWIPE_GO && canSwipe(dir)
  swipeSend({ type: 'swipe', phase: 'end', go })
  if (go) {
    if (dir === 'back') actions.back()
    else actions.forward()
  }
  // The bubble fades out, then its view goes.
  if (swipeViewClose) clearTimeout(swipeViewClose)
  swipeViewClose = setTimeout(() => {
    swipeViewClose = null
    if (swipeViewOpen && swipeView) win.contentView.removeChildView(swipeView)
    swipeViewOpen = false
  }, 340)
}

ipcMain.on('cooper:swipe', (e, d: unknown) => {
  if (typeof d === 'number' && metaOf.get(e.sender)?.nodeId === attached) swipeMoved(d)
})

ipcMain.on('cooper:page-flags', (e) => {
  e.returnValue = {
    gpc: Boolean(settings?.globalPrivacyControl),
    allowPasskeys: settings?.allowPasskeys !== false
  }
})

const QUERYABLE_PERMISSIONS = new Set<SitePermissionKind>(['camera', 'microphone', 'geolocation', 'clipboard'])

ipcMain.handle('cooper:permission-state', (e, kind: unknown): 'granted' | 'denied' | 'prompt' => {
  const wc = e.sender
  const frame = e.senderFrame
  if (!privacy || wc.isDestroyed() || !frame || frame.isDestroyed() || frame.detached) return 'denied'
  if (typeof kind !== 'string' || !QUERYABLE_PERMISSIONS.has(kind as SitePermissionKind)) return 'denied'
  if (speculative.has(wc) || privacy.isAgentWebContents(wc.id)) return 'denied'
  const isPage = metaOf.has(wc) || pinMeta.has(wc) || wc === linkPeekPage?.webContents
  if (!isPage) return 'denied'
  return privacy.permissionState(wc.session, wc.getURL(), frame.url, kind as SitePermissionKind)
})

/** Each page's icon with the site that set it. A row keeps its old icon after moving to another site; the password prompt mustn't. */
const pageIcons = new WeakMap<WebContents, { origin: string; icon: string | null }>()
function rememberIcon(wc: WebContents, icon: string | undefined): void {
  const url = wc.getURL()
  if (URL.canParse(url)) pageIcons.set(wc, { origin: new URL(url).origin, icon: sanitizeUiImageUrl(icon) })
}

let passwordBubble: WebContentsView | null = null
let autofillView: WebContentsView | null = null
let autofillRequest = 0
interface PendingAutofill {
  request: number
  token: number
  openedAt: number
  wc: WebContents
  page: { url: string; context: { profile: string; section: string | null } }
  req: AutofillOpenRequest
  items: ReturnType<typeof buildAutofillMenu>['items']
  actions: Map<number, AutofillAction>
  selected: number
}
const AUTOFILL_INPUT_DELAY_MS = 450
let pendingAutofill: PendingAutofill | null = null

function dismissAutofill(notifyPage = true): void {
  const pending = pendingAutofill
  if (!pending) return
  pendingAutofill = null
  pending.wc.off('destroyed', onAutofillPageGone)
  pending.wc.off('did-navigate', onAutofillPageGone)
  pending.wc.off('did-navigate-in-page', onAutofillPageGone)
  if (autofillView && !win.isDestroyed()) {
    sendOverlay(autofillView, { type: 'autofill-menu-hide' })
    if (win.contentView.children.includes(autofillView)) win.contentView.removeChildView(autofillView)
  }
  if (notifyPage && !pending.wc.isDestroyed()) {
    pending.wc.send('cooper:autofill-closed', pending.token)
  }
}

function onAutofillPageGone(): void {
  dismissAutofill(false)
}

function renderAutofillOverlay(pending: PendingAutofill): void {
  if (!autofillView || autofillView.webContents.isDestroyed()) {
    autofillView = overlayView('autofill', () => dismissAutofill())
    const wc = autofillView.webContents
    const discard = () => {
      if (autofillView?.webContents !== wc) return
      dismissAutofill()
      autofillView = null
      if (!wc.isDestroyed()) wc.close()
    }
    wc.on('did-fail-load', discard)
    wc.on('render-process-gone', discard)
  }
  const view = autofillView
  const pageView = activePageView()
  if (!pageView || pageView.webContents !== pending.wc || win.isDestroyed()) {
    dismissAutofill()
    return
  }
  const bounds = computeAutofillBounds({
    anchor: pending.req.rect,
    viewBounds: pageView.getBounds(),
    winBounds: win.getContentBounds(),
    zoomFactor: pending.wc.getZoomFactor(),
    itemCount: pending.items.length
  })
  const show = () => {
    if (pendingAutofill?.request !== pending.request || win.isDestroyed() || view.webContents.isDestroyed()) return
    view.setBounds(bounds)
    if (!win.contentView.children.includes(view)) stackView(view)
  }
  sendOverlay(view, {
    type: 'autofill-menu',
    request: pending.request,
    items: pending.items,
    selected: pending.selected,
    ...activeTint(),
    highContrast: settings.highContrastText,
    reduceMotion: settings.reduceMotion
  })
  if (overlayLoaded.has(view.webContents)) {
    show()
  } else {
    view.setBounds(bounds)
    view.webContents.once('did-finish-load', show)
  }
}

function openAutofillForPage(
  wc: WebContents,
  page: { url: string; context: { profile: string; section: string | null } },
  req: AutofillOpenRequest
): void {
  dismissAutofill(false)
  const data = passwords.queryForPage(page.url, page.context)
  const { items, actions } = buildAutofillMenu(req, data, hostOf(page.url))
  if (items.length === 0) {
    if (!wc.isDestroyed()) wc.send('cooper:autofill-closed', req.token)
    return
  }
  const pending: PendingAutofill = {
    request: ++autofillRequest,
    token: req.token,
    openedAt: Date.now(),
    wc,
    page,
    req,
    items,
    actions,
    selected: -1
  }
  pendingAutofill = pending
  wc.once('destroyed', onAutofillPageGone)
  wc.once('did-navigate', onAutofillPageGone)
  wc.once('did-navigate-in-page', onAutofillPageGone)
  renderAutofillOverlay(pending)
}

async function runAutofillChoice(pending: PendingAutofill, id: number): Promise<void> {
  const action = pending.actions.get(id)
  if (!action) return
  const { wc, page, req, token } = pending
  dismissAutofill(false)

  const stillValid = (): boolean => {
    if (wc.isDestroyed() || wc !== activeWebContents() || settingsOpen || welcomeOpen) return false
    const path = !activePinId && attached ? engine.paths.get(engine.node(attached)?.pathId ?? '') : undefined
    const ctx = { profile: path?.spaceId ?? engine.activeSpaceId ?? '', section: path ? engine.sectionOfPath(path) : null }
    return wc.mainFrame.url === page.url && ctx.profile === page.context.profile && ctx.section === page.context.section
  }

  if (action.kind === 'unlock') {
    if (!stillValid() || !passwords.queryForPage(page.url, page.context).locked) {
      if (!wc.isDestroyed()) wc.send('cooper:autofill-closed', token)
      return
    }
    const unlocked = await passwords.unlock()
    if (!unlocked || !stillValid()) {
      if (!wc.isDestroyed()) wc.send('cooper:autofill-closed', token)
      return
    }
    openAutofillForPage(wc, page, req)
    if (!wc.isDestroyed()) wc.focus()
    return
  }

  if (action.kind === 'account') {
    const cred = await passwords.fillCredential(action.accountId, page.url, page.context, stillValid)
    if (!cred || !stillValid()) {
      if (!wc.isDestroyed()) wc.send('cooper:autofill-closed', token)
      return
    }
    wc.send('cooper:autofill-apply', { token, kind: 'credential', username: cred.username, password: cred.password })
    wc.focus()
    return
  }

  if (action.kind === 'generate') {
    if (!stillValid() || !passwords.queryForPage(page.url, page.context).allowGenerate) {
      if (!wc.isDestroyed()) wc.send('cooper:autofill-closed', token)
      return
    }
    const password = passwords.generate(20)
    if (!password) return
    wc.send('cooper:autofill-apply', { token, kind: 'generated', password })
    wc.focus()
    return
  }

  if (action.kind === 'contact') {
    if (!stillValid()) {
      if (!wc.isDestroyed()) wc.send('cooper:autofill-closed', token)
      return
    }
    wc.send('cooper:autofill-apply', { token, kind: 'contact', contact: action.contact, fieldKind: action.fieldKind })
    wc.focus()
  }
}

function handleAutofillKey(key: string): boolean {
  const pending = pendingAutofill
  if (!pending) return false
  if (key === 'Escape') {
    dismissAutofill()
    return true
  }
  if (key === 'Tab') {
    dismissAutofill()
    return false
  }
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    const n = pending.items.length
    if (n === 0) return false
    pending.selected =
      pending.selected < 0 ? (key === 'ArrowDown' ? 0 : n - 1) : (pending.selected + (key === 'ArrowDown' ? 1 : -1) + n) % n
    renderAutofillOverlay(pending)
    return true
  }
  if (key === 'Enter' && pending.selected >= 0) {
    const item = pending.items[pending.selected]
    if (item) void runAutofillChoice(pending, item.id)
    return true
  }
  return false
}

let passwordBubbleHeight = 214
function placePasswordBubble(): void {
  const available = win.getContentBounds().width
  const width = Math.min(354, available)
  passwordBubble?.setBounds({ x: Math.max(0, available - width - 12), y: 40, width, height: passwordBubbleHeight })
}
function displayPasswordPrompt(visible: boolean): void {
  if (passwordBubble) {
    const old = passwordBubble
    passwordBubble = null
    if (!win.isDestroyed()) win.contentView.removeChildView(old)
    if (old.webContents && !old.webContents.isDestroyed()) old.webContents.close()
  }
  if (!visible || win.isDestroyed()) return
  passwordBubble = overlayView('password-prompt')
  placePasswordBubble()
  stackView(passwordBubble)
}

function credentialPage(e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) {
  if (!passwords || e.sender.isDestroyed() || e.sender !== activeWebContents() ||
      e.senderFrame !== e.sender.mainFrame || settingsOpen || welcomeOpen) return null
  const path = !activePinId && attached ? engine.paths.get(engine.node(attached)?.pathId ?? '') : undefined
  const profile = path?.spaceId ?? engine.activeSpaceId ?? ''
  const isolated = Boolean(engine.spaces.get(profile)?.isolated)
  const context = { profile, section: path ? engine.sectionOfPath(path) : null, isolated }
  return { url: e.sender.mainFrame.url, context }
}

ipcMain.on('cooper:autofill-open', (e, raw: unknown) => {
  const page = credentialPage(e)
  const req = parseAutofillOpenRequest(raw)
  if (!page || !req) return
  openAutofillForPage(e.sender, page, req)
})

ipcMain.on('cooper:autofill-close', (e, token: unknown) => {
  if (!pendingAutofill || e.sender !== pendingAutofill.wc) return
  if (token === undefined || token === pendingAutofill.token) dismissAutofill(false)
})

ipcMain.on('cooper:tls-error-action', (e, action: unknown) => {
  if (!tlsErrorView || e.sender !== tlsErrorView.webContents || e.senderFrame !== tlsErrorView.webContents.mainFrame) {
    return
  }
  const wc = activeWebContents()
  const info = wc ? tlsBlocked.get(wc) : undefined
  if (!wc || !info) {
    syncTlsErrorOverlay()
    return
  }
  if (action === 'back') {
    clearTlsError(wc)
    if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
    return
  }
  if (action === 'close') {
    const nodeId = nodeIdOf(wc)
    clearTlsError(wc)
    if (nodeId) actions.closeNode(nodeId, 'page')
    return
  }
  if (action === 'retry') {
    reloadWebContents(wc)
    return
  }
  if (action === 'continue-http' && info.originalHttpUrl) {
    clearTlsError(wc)
    privacy.clearNavigationInitiator(wc.id)
    privacy.allowHttpDowngradeForHost(info.originalHttpUrl)
    void wc.loadURL(info.originalHttpUrl).catch(() => {})
  }
})

ipcMain.on('cooper:autofill-choose', (e, request: unknown, id: unknown) => {
  const pending = pendingAutofill
  if (
    !pending ||
    !autofillView ||
    e.sender !== autofillView.webContents ||
    e.senderFrame !== autofillView.webContents.mainFrame ||
    request !== pending.request
  ) {
    return
  }
  if (typeof id !== 'number') {
    dismissAutofill()
    return
  }
  // Ignore pointer clicks right after the overlay appears to defeat double-click clickjacking.
  if (Date.now() - pending.openedAt < AUTOFILL_INPUT_DELAY_MS) return
  void runAutofillChoice(pending, id)
})

ipcMain.on('cooper:login-submitted', (e, payload: unknown) => {
  const page = credentialPage(e)
  if (!page || !payload || typeof payload !== 'object') return
  const p = payload as { username?: unknown; password?: unknown }
  if (typeof p.password !== 'string' || !p.password) return
  const known = pageIcons.get(e.sender)
  const favicon = known?.origin === new URL(page.url).origin ? known.icon : null
  passwords.onLoginSubmitted(page.url, typeof p.username === 'string' ? p.username : '', p.password, page.context, favicon)
})

ipcMain.on('cooper:video-ended', (event) => {
  const meta = metaOf.get(event.sender)
  if (meta && event.senderFrame === event.sender.mainFrame) meta.endedAt = Date.now()
})

ipcMain.on('cooper:destination', (event, url: unknown) => {
  const wc = event.sender
  const meta = metaOf.get(wc)
  const source = meta && engine.node(meta.nodeId)
  if (typeof url === 'string' && event.senderFrame === wc.mainFrame && switchMailboxLink(wc, url)) {
    event.returnValue = 'open'
    return
  }
  if (!source || source.id !== attached || event.senderFrame !== wc.mainFrame ||
      typeof url !== 'string' || engine.inDetour(source.id) || !branchLink(wc.getURL(), url, settings)) {
    event.returnValue = false
    return
  }

  // Return before showing another WebContents so the renderer can finish the click.
  const initiator = event.senderFrame?.url || wc.getURL()
  event.returnValue = videoTransition(source.url, url) ? 'pause' : 'open'
  setImmediate(() => {
    if (engine.node(source.id) !== source || wc.isDestroyed()) return
    const existing = relatedPage(engine, source, url)
    const target = existing ?? engine.addNode(source.pathId, source.id, url, { focus: false })
    if (!existing) recordNodeInitiator(target, initiator, url)
    if (attached === source.id) showNode(target.id)
    else changed()
  })
})

ipcMain.on('cooper:gesture', (e) => {
  const meta = metaOf.get(e.sender)
  if (meta) meta.lastGesture = Date.now()
  const pmeta = pinMeta.get(e.sender)
  if (pmeta) pmeta.lastGesture = Date.now()
})

ipcMain.on('cooper:media-event', (e, eventType: unknown) => {
  if (speculative.has(e.sender)) return
  const ev = typeof eventType === 'string' ? eventType : undefined
  const meta = metaOf.get(e.sender)
  if (meta) {
    if (ev === 'play') pipDismissals.clear({ kind: 'node', targetId: meta.nodeId })
    media.onMediaEvent('node', meta.nodeId, e.sender, ev)
    return
  }
  const pmeta = pinMeta.get(e.sender)
  if (pmeta) {
    if (ev === 'play') pipDismissals.clear({ kind: 'pin', targetId: pmeta.pinId })
    media.onMediaEvent('pin', pmeta.pinId, e.sender, ev)
  }
})

ipcMain.on('cooper:peek-link', (e, url: unknown) => {
  if (!isHttpUrl(url)) return
  if (e.senderFrame !== e.sender.mainFrame || uiContents.has(e.sender)) return
  const fromNode = nodeIdOf(e.sender) ?? (e.sender === linkPeekPage?.webContents ? (linkPeekParentNodeId ?? undefined) : undefined)
  const isKnownPage = Boolean(fromNode || pinMeta.has(e.sender) || e.sender === linkPeekPage?.webContents)
  if (!isKnownPage) return
  const initiator = e.senderFrame?.url || e.sender.getURL()
  if (!settings.shiftClickPeek) {
    // If Shift+Click Peek is disabled in Settings, fall back to opening as a child branch.
    const parentId = nodeIdOf(e.sender)
    const parent = parentId ? engine.node(parentId) : undefined
    if (parent) {
      const child = engine.addNode(parent.pathId, parent.id, url, { focus: true })
      recordNodeInitiator(child, initiator, url)
      showNode(child.id)
    } else {
      openInNewPath(url, undefined, initiator)
    }
    return
  }
  openLinkPeek(url, fromNode, initiator)
})

ipcMain.handle('cooper', (_e, name: ActionName, ...args: unknown[]) => {
  if (!uiContents.has(_e.sender) || _e.senderFrame !== _e.sender.mainFrame) throw new Error('Access denied')
  if (typeof name !== 'string' || !Object.hasOwn(actions, name)) throw new Error('Unknown action')
  if (signInControl(_e.sender, name, args)) return
  if (name === 'paletteTask' && (_e.sender !== palette?.webContents || _e.senderFrame !== _e.sender.mainFrame)) throw new Error('Access denied')
  if (/password/i.test(name)) {
    const prompt = name === 'passwordPrompt' || name === 'passwordPromptHeight' || name === 'answerPasswordPrompt'
    const expected = prompt ? passwordBubble : settingsOpen ? settingsView : null
    if (_e.sender !== expected?.webContents || _e.senderFrame !== _e.sender.mainFrame) throw new Error('Access denied')
  }
  const fn = actions[name] as ((...a: unknown[]) => unknown) | undefined
  if (!fn) throw new Error(`Unknown action ${String(name)}`)
  return fn(...args)
})

// ── menu ─────────────────────────────────────────────────────

let recordingShortcut = false
const paletteBindings = new Map<string, string>()

type MenuEntry = Electron.MenuItemConstructorOptions

// Loading progress and favicons change frequently. Only rebuild native menus
// when the displayed names, order, selection or available actions change.
type MenuState = Pick<Snapshot, 'spaces' | 'activeSpaceId' | 'pins' | 'activePinId' | 'currentNodeId'> & {
  update?: Snapshot['update']
}

function triggerMenuUpdateCheck(): void {
  openSettings('about')
  void updater.checkForUpdates({ userInitiated: true })
}

function nativeUpdateMenuItem(): Electron.MenuItemConstructorOptions {
  const u = updater.getState()
  if (u.status === 'installing') {
    return {
      label: 'Restarting to Update…',
      enabled: false
    }
  }
  if (u.status === 'downloading') {
    return {
      label: u.progress !== null ? `Downloading Update (${u.progress}%)…` : 'Downloading Update…',
      enabled: false
    }
  }
  if (u.status === 'ready' && !u.manualDownload) {
    return {
      label: u.version ? `Restart to Update (v${u.version})…` : 'Restart to Update…',
      click: () => updater.installUpdate()
    }
  }
  if (u.status === 'available' || (u.manualDownload && u.status === 'ready')) {
    const verb = u.manualDownload ? (u.status === 'ready' ? 'Open Installer' : 'Download Update') : 'Update Cooper'
    return {
      label: u.version ? `${verb} (v${u.version})…` : `${verb}…`,
      click: () => updater.installUpdate()
    }
  }
  return {
    label: u.status === 'checking' ? 'Checking for Updates…' : 'Check for Updates…',
    enabled: u.channel !== 'dev' && u.status !== 'checking',
    click: triggerMenuUpdateCheck
  }
}

function windowsUpdateMenuCommand(): ContextCommand {
  const u = updater.getState()
  if (u.status === 'installing') {
    return {
      icon: 'download',
      label: 'Restarting to Update…',
      enabled: false,
      click: () => {}
    }
  }
  if (u.status === 'downloading') {
    return {
      icon: 'download',
      label: u.progress !== null ? `Downloading Update (${u.progress}%)…` : 'Downloading Update…',
      enabled: false,
      click: () => {}
    }
  }
  if (u.status === 'ready' && !u.manualDownload) {
    return {
      icon: 'download',
      label: u.version ? `Restart to Update (v${u.version})…` : 'Restart to Update…',
      click: () => updater.installUpdate()
    }
  }
  if (u.status === 'available' || (u.manualDownload && u.status === 'ready')) {
    const verb = u.manualDownload ? (u.status === 'ready' ? 'Open Installer' : 'Download Update') : 'Update Cooper'
    return {
      icon: 'download',
      label: u.version ? `${verb} (v${u.version})…` : `${verb}…`,
      click: () => updater.installUpdate()
    }
  }
  return {
    icon: 'reload',
    label: u.status === 'checking' ? 'Checking for Updates…' : 'Check for Updates…',
    enabled: u.channel !== 'dev' && u.status !== 'checking',
    click: triggerMenuUpdateCheck
  }
}

let lastMenuKey = ''
function menuKey(state: MenuState): string {
  const u = state.update ?? updater.getState()
  return JSON.stringify([
    state.spaces.map(s => [s.id, s.name]), state.activeSpaceId,
    state.pins.map(p => [p.id, p.title || p.pinnedUrl]), state.activePinId, !!state.currentNodeId,
    attachedHistory()?.canGoBack(), attachedHistory()?.canGoForward(),
    readerState(), u.status, u.version, u.manualDownload
  ])
}

function buildMenu(): void {
  const page = () => activeWebContents()
  const acc = (id: ShortcutId): string | undefined => {
    if (recordingShortcut) return undefined
    return resolveShortcut(id, settings.shortcuts) || undefined
  }
  paletteBindings.clear()
  for (const id of Object.keys(PALETTE_COMMANDS)) {
    const key = acc(id as ShortcutId)
    if (key) paletteBindings.set(key, id)
  }
  const zoomInAcc = acc('zoomIn')
  const searchPaths: MenuEntry = {
    label: 'Search and Commands…', accelerator: acc('searchPaths'),
    click: () => (paletteOpen ? sendOverlay(palette, { type: 'palette-actions' }) : openPalette())
  }
  const reopen: MenuEntry = { label: 'Reopen Closed', accelerator: acc('reopenClosed'), click: actions.undoClose }
  const backForward: MenuEntry[] = [
    { label: 'Back', accelerator: acc('back'), enabled: !!attachedHistory()?.canGoBack(), click: actions.back },
    { label: 'Forward', accelerator: acc('forward'), enabled: !!attachedHistory()?.canGoForward(), click: actions.forward }
  ]
  const positions = [1, 2, 3, 4, 5, 6, 7, 8, 9]
  const tabs: MenuEntry[] = [
    { label: 'Next Tab', accelerator: acc('nextTab'), click: () => cycleTab(1) },
    { label: 'Previous Tab', accelerator: acc('previousTab'), click: () => cycleTab(-1) },
    { type: 'separator' },
    ...positions.map(n => ({
      label: n === 9 ? 'Last Tab' : `Tab ${n}`,
      accelerator: recordingShortcut ? undefined : `CmdOrCtrl+${n}`,
      click: () => goToTab(n)
    }))
  ]
  const profiles: MenuEntry[] = [
    { label: 'New Profile', accelerator: acc('newProfile'), click: () => actions.createSpace() }
  ]
  const navigationMenus: MenuEntry[] = []
  if (IS_MAC) {
    const spaces = engine.orderedSpaces()
    const activeSpaceId = engine.activeSpace.id
    const pins = engine.pinsInSpace(activeSpaceId)
    const currentNodeId = engine.currentNode?.id ?? null
    lastMenuKey = menuKey({ spaces, activeSpaceId, pins, activePinId, currentNodeId })
    profiles.push(
      { label: 'Manage Profiles & Spaces…', click: () => openSettings('profiles') },
      { type: 'separator' },
      ...spaces.map((space, i): MenuEntry => ({
        label: space.name,
        type: 'radio',
        checked: space.id === activeSpaceId,
        accelerator: !recordingShortcut && i < 9 ? `Ctrl+${i + 1}` : undefined,
        click: () => actions.switchSpace(space.id)
      }))
    )
    const pinCommands: MenuEntry[] = activePinId
      ? [{ label: 'Unpin to Paths', click: () => { if (activePinId) actions.unpin(activePinId) } }]
      : [{
          label: 'Pin Current Page', enabled: !!currentNodeId,
          click: () => {
            const node = engine.currentNode
            if (node && !activePinId) actions.pinNode(node.id)
          }
        }]
    if (pins.length) pinCommands.push(
      { type: 'separator' },
      ...pins.map((pin): MenuEntry => ({
        label: pin.title || pin.pinnedUrl,
        type: 'checkbox',
        checked: pin.id === activePinId,
        click: (item) => {
          item.checked = true
          actions.selectPin(pin.id)
        }
      }))
    )
    navigationMenus.push(
      {
        label: 'Paths',
        submenu: [
          searchPaths,
          { label: 'Path Settings…', click: () => openSettings('paths') },
          { type: 'separator' },
          ...tabs
        ]
      },
      { label: 'Pins', submenu: pinCommands },
      {
        label: 'History',
        submenu: [
          ...backForward, { type: 'separator' }, reopen,
          { label: 'Export History…', click: () => void actions.exportHistory('html') },
          { label: 'Privacy Settings…', click: () => openSettings('privacy') }
        ]
      },
      { label: 'Profiles', submenu: profiles },
      {
        label: 'Extensions',
        submenu: [
          { label: 'Manage Extensions…', click: () => openSettings('extensions') },
          { label: 'Chrome Web Store', click: () => actions.openWebStore() }
        ]
      }
    )
  } else {
    profiles.push({ type: 'separator' }, ...positions.map(n => ({
      label: `Profile ${n}`,
      accelerator: recordingShortcut ? undefined : `Ctrl+${n}`,
      click: () => {
        const space = engine.orderedSpaces()[n - 1]
        if (space) actions.switchSpace(space.id)
      }
    })))
    navigationMenus.push(
      { label: 'Profiles', submenu: profiles },
      { label: 'Go', submenu: [...backForward, { type: 'separator' }, ...tabs] }
    )
  }
  const appMenu: Electron.MenuItemConstructorOptions[] = IS_MAC
    ? [
        {
          label: displayName,
          submenu: [
            { role: 'about' },
            ...(RELEASE_CHANNEL !== 'dev' ? [nativeUpdateMenuItem()] : []),
            { type: 'separator' },
            { label: 'Welcome to Cooper…', click: () => openWelcome('welcome') },
            { label: 'Settings…', accelerator: acc('settings'), click: () => openSettings() },
            { type: 'separator' },
            { role: 'services' },
            { type: 'separator' },
            { role: 'hide' },
            { role: 'hideOthers' },
            { role: 'unhide' },
            { type: 'separator' },
            { role: 'quit' }
          ]
        }
      ]
    : []
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...appMenu,
      {
        label: 'File',
        submenu: [
          { label: 'New Path', accelerator: acc('newPath'), click: newPathFromCommand },
          { label: 'New Folder', accelerator: acc('newFolder'), click: () => actions.createFolder() },
          { label: 'New Space', accelerator: acc('newSpace'), click: () => actions.createSection() },
          ...(!IS_MAC ? [searchPaths] : []),
          {
            label: 'Open Location…',
            accelerator: acc('openLocation'),
            click: () => {
              if (activePinId) {
                command({ type: 'edit-pin-address', pinId: activePinId })
                return
              }
              const n = engine.currentNode
              if (n) command({ type: 'edit-node', nodeId: n.id })
              else newPath()
            }
          },
          { type: 'separator' },
          {
            label: 'Close Page',
            accelerator: acc('closePage'),
            click: () => {
              if (settingsOpen) return closeSettings()
              if (downloadsOpen) return closeDownloads()
              if (activePinId) {
                const pin = engine.pins.get(activePinId)
                if (pin && pin.url !== pin.pinnedUrl) actions.resetPin(activePinId)
                else actions.unloadPin(activePinId)
                return
              }
              const n = engine.currentNode
              if (n) actions.closeNode(n.id, settings.defaultCloseMode)
              else if (engine.currentPath) actions.closePath(engine.currentPath.id)
            }
          },
          {
            label: 'Close Branch',
            accelerator: acc('closeBranch'),
            click: () => {
              const n = engine.currentNode
              if (n) actions.closeNode(n.id, 'branch')
            }
          },
          ...(!IS_MAC ? [reopen] : []),
          { type: 'separator' },
          { label: 'Import from Another Browser…', click: () => openWelcome('import') },
          ...(!IS_MAC
            ? [
                { type: 'separator' as const },
                ...(RELEASE_CHANNEL !== 'dev' ? [nativeUpdateMenuItem()] : []),
                { label: 'Welcome to Cooper…', click: () => openWelcome('welcome') },
                { label: 'Settings…', accelerator: acc('settings'), click: () => openSettings() },
                { role: 'quit' as const }
              ]
            : [])
        ]
      },
      {
        label: 'Edit',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'pasteAndMatchStyle' },
          { role: 'selectAll' },
          { type: 'separator' },
          { label: 'Find…', accelerator: acc('find'), click: openFind },
          { label: 'Find Next', accelerator: acc('findNext'), click: () => findStep(true) },
          { label: 'Find Previous', accelerator: acc('findPrev'), click: () => findStep(false) }
        ]
      },
      {
        label: 'View',
        submenu: [
          { label: readerState() === 'open' ? 'Exit Reader Mode' : 'Enter Reader Mode',
            enabled: !IS_MAC || readerState() !== 'off', accelerator: acc('readerMode'), click: toggleReader },
          { label: 'Toggle Sidebar', accelerator: acc('toggleSidebar'), click: () => actions.toggleSidebar() },
          { label: 'Floating Video', enabled: settings.pictureInPicture, accelerator: acc('toggleFloatingVideo'), click: () => void toggleFloatingVideo() },
          { label: 'Reload', accelerator: acc('reload'), click: actions.reload },
          { label: 'Hard Reload', accelerator: acc('hardReload'), click: () => actions.hardReload() },
          { label: 'Downloads', accelerator: acc('downloads'), click: () => openDownloads() },
          { type: 'separator' },
          { label: 'Zoom In', accelerator: zoomInAcc, click: () => zoom(1) },
          ...(zoomInAcc === 'CmdOrCtrl+Plus'
            ? [{ label: 'Zoom In', accelerator: 'CmdOrCtrl+=', click: () => zoom(1), visible: false }]
            : []),
          { label: 'Zoom Out', accelerator: acc('zoomOut'), click: () => zoom(-1) },
          { label: 'Actual Size', accelerator: acc('zoomReset'), click: () => zoom(0) },
          { type: 'separator' },
          { label: 'Developer Tools', accelerator: acc('devTools'), click: () => page()?.toggleDevTools() },
          {
            label: 'Sidebar Developer Tools',
            accelerator: acc('sidebarDevTools'),
            click: () => sidebar.webContents.openDevTools({ mode: 'detach' })
          },
          {
            label: 'Stop Agent',
            enabled: !!agentServer,
            accelerator: acc('stopAgent'),
            click: () => stopAgents()
          }
        ]
      },
      ...navigationMenus,
      // Windows/Linux `windowMenu` adds Close on Ctrl+W, which would beat "Close page".
      IS_MAC
        ? { role: 'windowMenu' }
        : {
            label: 'Window',
            submenu: [{ role: 'minimize' }, { label: 'Close Window', click: () => win?.close() }]
          },
      ...(IS_MAC ? [{
        role: 'help' as const,
        label: 'Help',
        submenu: [
          { label: 'Welcome to Cooper…', click: () => openWelcome('welcome') },
          { label: 'What’s New…', click: () => openSettings('whatsnew') },
          { label: 'Keyboard & Mouse Shortcuts…', click: () => openSettings('shortcuts') },
          { label: 'About Cooper…', click: () => openSettings('about') }
        ]
      }] : [])
    ])
  )
}

// ── app lifecycle ────────────────────────────────────────────

let switchingBuild = false

function extractExternalTargets(argv: readonly string[]): string[] {
  return [...extractExternalUrls(argv), ...extractLocalHtmlTargets(argv)]
}

let defaultBrowserWatchTimer: ReturnType<typeof setInterval> | null = null
let defaultBrowserWatchChecks = 0
let defaultBrowserRequestedHttps = false

function defaultBrowserDeps(): DefaultBrowserDeps {
  return {
    platform: process.platform,
    isPackaged: app.isPackaged,
    channel: RELEASE_CHANNEL,
    execPath: process.execPath,
    isDefaultProtocolClient: (protocol) => app.isDefaultProtocolClient(protocol),
    setAsDefaultProtocolClient: (protocol) => app.setAsDefaultProtocolClient(protocol),
    openExternal: (url) => shell.openExternal(url)
  }
}

function stopDefaultBrowserWatch(): void {
  if (defaultBrowserWatchTimer) {
    clearInterval(defaultBrowserWatchTimer)
    defaultBrowserWatchTimer = null
  }
  defaultBrowserWatchChecks = 0
  defaultBrowserRequestedHttps = false
}

function broadcastDefaultBrowser(isDefaultBrowser: boolean): void {
  const msg: UiCommand = { type: 'default-browser-changed', isDefaultBrowser }
  if (settingsOpen && settingsView && !settingsView.webContents.isDestroyed()) {
    settingsView.webContents.send('command', msg)
  }
  if (welcomeOpen && welcomeView && !welcomeView.webContents.isDestroyed()) {
    welcomeView.webContents.send('command', msg)
  }
}

async function syncDefaultBrowserStatus(): Promise<boolean> {
  const deps = defaultBrowserDeps()
  if (
    IS_MAC &&
    app.isPackaged &&
    !defaultBrowserRequestedHttps &&
    app.isDefaultProtocolClient('http') &&
    !app.isDefaultProtocolClient('https')
  ) {
    defaultBrowserRequestedHttps = true
    app.setAsDefaultProtocolClient('https')
  }
  const isDefault = await checkIsDefaultBrowser(deps)
  broadcastDefaultBrowser(isDefault)
  if (isDefault) stopDefaultBrowserWatch()
  return isDefault
}

function startDefaultBrowserWatch(): void {
  stopDefaultBrowserWatch()
  defaultBrowserWatchTimer = setInterval(() => {
    defaultBrowserWatchChecks++
    if (defaultBrowserWatchChecks > 60 || appQuitting) {
      stopDefaultBrowserWatch()
      return
    }
    void syncDefaultBrowserStatus()
  }, 500)
  defaultBrowserWatchTimer.unref()
}

let shellReady = false
const pendingUrls: string[] = extractExternalTargets(process.argv)

function queueOrOpenExternal(url: string): void {
  if (shellReady && win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    openExternal(url)
  } else {
    pendingUrls.push(url)
  }
}

app.on('open-url', (e, url) => {
  // Links from outside (Slack, Mail…) always start a new path; only http(s) URLs are allowed.
  e.preventDefault()
  if (!isHttpUrl(url)) return
  queueOrOpenExternal(url)
})
app.on('open-file', (e, filePath) => {
  e.preventDefault()
  queueOrOpenExternal(pathToFileURL(filePath).toString())
})
app.on('second-instance', async (_e, argv, _cwd, data) => {
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }
  const reply = switchReply(app.getPath('userData'), data)
  const target = switchTarget(RELEASE_CHANNEL, reply?.channel)
  const urls = extractExternalTargets(argv)
  // External links should open in the active browser without interrupting work.
  if (reply && target && !urls.length) {
    if (switchingBuild || appQuitting || installingUpdate || confirmingQuit || !win || win.isDestroyed()) {
      reply.send('cancel')
      return
    }
    switchingBuild = true
    reply.send('waiting')
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      message: `Switch to ${target}?`,
      detail: `${displayName} will close and save your paths and pins. Both builds use the same profile.` +
        (settings.clearOnQuit !== 'off' ? ' Your clear-on-quit settings will apply.' : ''),
      buttons: [`Switch to ${target}`, 'Cancel'],
      cancelId: 1,
      defaultId: 0
    })
    if (response !== 0 || appQuitting || installingUpdate || !reply.send('waiting')) {
      switchingBuild = false
      reply.send('cancel')
      return
    }
    quitConfirmed = true
    app.once('quit', () => reply.send('switch'))
    app.quit()
    return
  }
  reply?.send('cancel')
  for (const url of urls) {
    queueOrOpenExternal(url)
  }
})

let lastFullscreenEsc = 0
function handleFullscreenEsc(i: Electron.Input): boolean {
  if (fullscreenPage || !settings?.doubleEscFullscreen || !win?.isFullScreen()) return false
  if (i.type !== 'keyDown' || i.key !== 'Escape' || i.isAutoRepeat) return false
  const now = Date.now()
  if (now - lastFullscreenEsc < 1200) {
    lastFullscreenEsc = 0
    win.setFullScreen(false)
    return true
  }
  lastFullscreenEsc = now
  command({ type: 'toast', label: 'Press Esc again to leave full screen' }, false)
  return true
}

function sameUrl(a: string, b: string): boolean {
  return a.replace(/\/+$/, '') === b.replace(/\/+$/, '')
}

/** Links from other apps open in the space chosen in Settings, else the active one. */
function openExternal(url: string): void {
  const target = settings.externalLinksSpaceId
  if (settings.reuseExistingPath) {
    const preferredSpace = target && engine.spaces.has(target) ? target : engine.activeSpaceId
    const matches = [...engine.nodes.values()].filter((n) => sameUrl(n.url, url))
    const hit =
      matches.find((n) => engine.paths.get(n.pathId)?.spaceId === preferredSpace) ??
      matches.sort((a, b) => (b.lastVisitedAt || b.createdAt) - (a.lastVisitedAt || a.createdAt))[0]
    if (hit) {
      actions.openResult(hit.id, false)
      return
    }
  }
  if (target && engine.spaces.has(target) && target !== engine.activeSpaceId) {
    detach()
    engine.switchSpace(target)
  }
  openInNewPath(url)
}

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return
  if (app.isPackaged) {
    // Move CWD out of potentially untrusted download/archive folders (e.g. opening an HTML file from a ZIP).
    try { process.chdir(app.getPath('userData')) } catch { /* ignore */ }
    if (app.commandLine.hasSwitch('no-sandbox')) {
      console.warn('[security] Cooper is running with --no-sandbox; Chromium renderer sandboxing is disabled.')
      // The AppImage launcher adds this switch by itself where the system blocks user namespaces.
      if (process.platform === 'linux' && process.env.APPIMAGE) {
        const choice = dialog.showMessageBoxSync({
          type: 'warning',
          message: 'Cooper can’t protect you from harmful websites here',
          detail: 'Your system blocks a safety feature that keeps websites away from your files, and the AppImage can’t work around it.\n\nInstall the .deb or .rpm version from cooperbrowser.com instead. Your tabs and settings will still be there.',
          buttons: ['Quit', 'Open Without Protection'],
          defaultId: 0,
          cancelId: 0,
          noLink: true
        })
        if (choice !== 1) {
          app.exit(0)
          return
        }
      }
    }
  }
  const nativeUserAgent = app.userAgentFallback
  app.userAgentFallback = browserIdentity(nativeUserAgent)
  store = new Store(join(app.getPath('userData'), 'cooper.db'))
  importedHistoryCache = store.loadImportedHistory()
  loadImportBatches()
  const freshInstall = !store.hasSettings()
  settings = store.loadSettings()
  applyAppIcon(settings.appIcon, true)
  updater.setAutomatic(settings.automaticUpdates)
  // New users have nothing to catch up on; only updates should light the What's New dot.
  lastSeenChangelog = store.getMeta(changelogKey) ?? ''
  if (freshInstall) {
    lastSeenChangelog = LATEST_CHANGELOG_VERSION
    store.setMeta(changelogKey, lastSeenChangelog)
    store.saveSettings(settings)
  }
  nativeTheme.themeSource = settings.theme
  engine = new PathEngine(store.load())
  try {
    for (const [id, usage] of JSON.parse(store.getMeta('pinUsage') ?? '[]')) {
      if (engine.pins.has(id) && usage) pinUsage.set(id, usage)
    }
  } catch { pinUsage.clear() }
  app.on('login', (event, wc, _details, _auth, callback) => {
    if (wc && speculative.has(wc)) {
      event.preventDefault()
      callback()
      speculative.get(wc)?.()
    }
  })
  accounts = new MailAccounts(data => store.setMeta('mailAccounts', data), store.getMeta('mailAccounts'))
  engine.ensureSpace()
  recentTabs = new RecentTabs(engine)
  // Spaces are called profiles now: carry over the old default names.
  for (const sp of engine.spaces.values()) {
    const m = /^Space (\d+)$/.exec(sp.name)
    if (m) engine.updateSpace(sp.id, { name: `Profile ${m[1]}` })
  }
  downloads = new Downloads(() => settings, changed, dropDownloadOnlyNode, {
    load: () => store.loadDownloads(500),
    save: (d) => store.saveDownload(d),
    remove: (ids) => store.deleteDownloads(ids)
  }, () => win ?? null)
  downloads.hook(session.defaultSession)
  downloads.setBlockedWebContents(wcId => agentBrowser.ownsWebContents(wcId))
  adblock = new AdBlock(join(app.getPath('userData'), 'adblock.bin'))
  privacy = new PrivacyManager(
    adblock,
    () => settings,
    (origin, kinds, decision) => {
      const next = { ...settings.sitePermissions }
      const entry = { ...(next[origin] ?? {}) }
      for (const k of kinds) entry[k] = decision
      next[origin] = entry
      saveSettings({ sitePermissions: next })
    },
    () => win ?? null,
    nativeUserAgent,
    (wc, info) => {
      if (wc.isDestroyed() || uiContents.has(wc)) return
      tlsBlocked.set(wc, info)
      wc.once('destroyed', () => tlsBlocked.delete(wc))
      syncTlsErrorOverlay()
    }
  )
  privacy.setUiRendererDir(join(__dirname, '../renderer'))
  privacy.setAgentHooks(
    wcId => agentBrowser.ownsWebContents(wcId),
    details => agentBrowser.recordNetworkEvent(details),
    (ses, wcId, url) => agentBrowser.shouldBlockRequest(ses, wcId, url)
  )
  passwords = new PasswordVault(
    store,
    () => settings,
    (host) => {
      if (!settings.passwordNeverSaveHosts.includes(host)) {
        saveSettings({ passwordNeverSaveHosts: [...settings.passwordNeverSaveHosts, host] })
      }
    },
    () => win ?? null,
    () => settings.downloadsDir || app.getPath('downloads'),
    (label) => command({ type: 'toast', label }, false),
    () => {
      dismissAutofill()
      // This also runs while quitting, after a closed window has cleared view.webContents.
      const ui = settingsView?.webContents
      if (ui && !ui.isDestroyed()) ui.send('command', { type: 'vault-locked' })
      for (const { webContents: wc } of [...pages.values(), ...pinViews.values()]) {
        if (wc && !wc.isDestroyed()) wc.send('cooper:vault-locked')
      }
    },
    displayPasswordPrompt
  )
  app.on('did-become-active', () => setAppActive(true))
  app.on('did-resign-active', () => setAppActive(false))
  powerMonitor.on('lock-screen', () => passwords.lock())
  powerMonitor.on('suspend', () => passwords.lock())
  powerMonitor.on('user-did-resign-active', () => passwords.lock())
  privacy.hookSession(session.defaultSession)
  for (const sp of engine.spaces.values()) {
    if (sp.isolated) {
      const part = `persist:space-${sp.id}`
      privacy.hookSession(session.fromPartition(part), part)
    }
  }
  const isE2e = !app.isPackaged && process.env.COOPER_E2E === '1'
  powerMonitor.on('resume', () => {
    void adblock.updates.check()
    if (!isE2e) void updater.checkIfStale()
  })
  adblock.init({
    enabled: settings.adBlock,
    allowlist: settings.adBlockAllowlist,
    customFiltersEnabled: settings.adBlockCustomFiltersEnabled,
    customFilters: settings.adBlockCustomFilters
  })
  extensions = new Extensions(tabHost, join(app.getPath('userData'), 'Extensions'), session.defaultSession, {
    load: () => store.loadUnpackedExtensions(),
    save: (paths) => store.saveUnpackedExtensions(paths)
  })
  // Extensions should be loaded before the first page, so their content scripts run.
  // Only await the active space's session at startup; inactive isolated spaces initialize
  // lazily when first opened (via partitionFor/partitionForSpace).
  const activeSpace = engine.activeSpace
  const extensionsReady = extensions
    .init()
    .then(() =>
      activeSpace.isolated ? extensions.ensure(session.fromPartition(`persist:space-${activeSpace.id}`)) : undefined
    )
    .catch((err) => console.error('[extensions]', err))

  const primary = screen.getPrimaryDisplay()
  const displays = [primary, ...screen.getAllDisplays().filter((d) => d.id !== primary.id)]
  const { bounds, maximized } = restoreWindowState(store.getMeta('mainWindow'), displays.map((d) => d.workArea))
  win = new BaseWindow({
    icon: resolveWindowIcon(settings.appIcon),
    ...bounds,
    ...minimumSize,
    show: !maximized,
    ...(IS_MAC
      // Allow the instant fullscreen bounds to extend under the menu bar.
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: TRAFFIC_LIGHTS, enableLargerThanScreen: true }
      : IS_WIN
        ? { titleBarStyle: 'hidden' as const, autoHideMenuBar: true }
        : { frame: false, autoHideMenuBar: true }),
    backgroundColor: windowColor(engine.activeSpace, settings.colorway, nativeTheme.shouldUseDarkColors)
  })
  if (maximized) win.maximize()
  win.on('close', saveWindowState)
  if (!IS_MAC) win.setMenuBarVisibility(false)
  sidebar = new WebContentsView({
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      // macOS's own elastic overscroll on the sidebar's lists (Electron leaves it off by default).
      scrollBounce: IS_MAC
    }
  })
  sidebar.setBackgroundColor('#00000000')
  sidebar.webContents.on('before-input-event', (e, i) => {
    if (handleFullscreenEsc(i)) e.preventDefault()
  })
  sidebar.webContents.on('focus', () => dismissAutofill())
  win.on('enter-full-screen', () => {
    refreshFullscreenView()
    hideWinControlsNow()
    layout()
  })
  win.on('leave-full-screen', () => {
    lastFullscreenEsc = 0
    layout()
  })
  if (HAS_CAPTION_CONTROLS) {
    const onWinSizeState = () => {
      layout()
      if (winControlsState.shown) syncWinControls(false)
    }
    win.on('maximize', onWinSizeState)
    win.on('unmaximize', onWinSizeState)
    win.on('hide', hideWinControlsNow)
  }
  trackAppActive(win)
  // A ⌘/⇧ let go of elsewhere never comes back up here.
  win.on('blur', () => {
    if (resizingVideo) return
    if (IS_LINUX) hideWinControlsNow()
    finishCycle(false)
    dismissPathMenu()
    dismissAutofill()
    hideRowCard(true)
    clearHeldModifiers()
    setRecordingShortcut(false)
    if (pipBlurTimer) clearTimeout(pipBlurTimer)
    pipBlurTimer = setTimeout(() => {
      pipBlurTimer = null
      if (!settings?.floatingVideo || !win || win.isDestroyed() || win.isFocused()) return
      if (pipWin && !pipWin.isDestroyed() && pipWin.isFocused()) return
      if (BaseWindow.getFocusedWindow()) return
      if (paletteOpen || settingsOpen || welcomeOpen || downloadsOpen || linkPeekOpen) return
      const active = activeTabTarget()
      maybeAutoFloatTarget(active, 'blur')
    }, 80)
  })
  win.on('minimize', () => {
    hideWinControlsNow()
    if (!settings?.floatingVideo) return
    const active = activeTabTarget()
    maybeAutoFloatTarget(active, 'blur')
  })
  const onWinReturnFocus = () => {
    if (resizingVideo) return
    if (pipBlurTimer) {
      clearTimeout(pipBlurTimer)
      pipBlurTimer = null
    }
    if (
      shouldAutoReturnOnWindowFocus({
        currentTarget: pipTarget,
        currentTrigger: pipTrigger,
        activeTarget: activeTabTarget()
      })
    ) {
      closeFloatingVideo()
    }
    if (settingsOpen || welcomeOpen || defaultBrowserWatchTimer) {
      void syncDefaultBrowserStatus()
    }
  }
  win.on('focus', onWinReturnFocus)
  win.on('restore', onWinReturnFocus)
  stackView(sidebar)

  // Wait for extensions.init() before loading the sidebar on session.defaultSession:
  // loading Chrome extensions concurrently resets Chromium's URLLoaderFactory on active
  // renderers in that session, which can abort in-flight ES module fetches at startup.
  void extensionsReady.finally(() => {
    if (!sidebar.webContents.isDestroyed()) loadUi(sidebar)
    if (HAS_CAPTION_CONTROLS && win && !win.isDestroyed()) watchWinControls()
  })

  // Overlays are created lazily on first use so cold startup only boots the sidebar
  // and active tab (cutting ~9 idle Chromium views from startup CPU & RAM).
  nativeTheme.on('updated', syncAllDark)

  win.on('resize', () => {
    dismissAutofill()
    layout()
  })
  // Three-finger swipe between pages, when macOS is set up for it (no peek: macOS gives no travel).
  win.on('swipe', (_e, dir) => {
    if (dir === 'right') actions.back()
    else if (dir === 'left') actions.forward()
  })
  win.on('closed', () => {
    pageFrame.cancel()
    clearTimeout(cycleTimer)
    if (winControlsTimer) {
      clearInterval(winControlsTimer)
      winControlsTimer = null
    }
    stopDefaultBrowserWatch()
    appQuitting = true
    if (pipWin && !pipWin.isDestroyed()) pipWin.destroy()
    pipWin = null
    app.quit()
  })
  layout()
  buildMenu()

  sidebar.webContents.once('did-finish-load', async () => {
    await extensionsReady
    systemGiB = process.getSystemMemoryInfo().total / 1048576
    pinReadyAt = Date.now() + 3000
    win.on('restore', () => schedulePins())
    powerMonitor.on('on-battery', () => schedulePins())
    powerMonitor.on('on-ac', () => schedulePins())
    schedulePins()
    setInterval(manageMemory, 15_000).unref()
    setInterval(releaseOverlays, 15_000).unref()
    const versionKey = RELEASE_CHANNEL === 'beta' ? 'lastBetaVersion' : 'lastAppVersion'
    const previousVersion = store.getMeta(versionKey)
    const upgraded = app.isPackaged && previousVersion && compareSemver(app.getVersion(), previousVersion) > 0
    if (!upgraded && !app.commandLine.hasSwitch('cooper-resume') && settings.startupMode === 'new-path') newPath()
    else showCurrent()
    // Rows opened in the background before titles were peeked: name them now (active space first).
    const activeSid = engine.activeSpaceId
    for (const t of engine.pathsInSpace(activeSid ?? '')) {
      for (const n of engine.pathNodes(t.id)) if (!n.title) peekTitle(n.id)
    }
    for (const n of engine.nodes.values()) if (!n.title) peekTitle(n.id)
    shellReady = true
    for (const url of pendingUrls.splice(0)) openExternal(url)
    if (!engine.currentPath) newPath()
    // Show the calm 3-step Welcome flow once on a brand-new install (never interrupts existing users or E2E).
    if (store.getMeta('onboardingDone') !== '1') {
      if (engine.nodes.size > 0 || engine.pins.size > 0) {
        store.setMeta('onboardingDone', '1')
      } else if (!isE2e) {
        openWelcome('welcome')
      }
    }
    // Refresh completed download existence asynchronously in the background.
    void downloads.refreshMissing()
    if (settings.agentAccessEnabled) void startAgentServer(false)
    if (!isE2e) {
      updater.start()
      if (app.isPackaged && previousVersion !== app.getVersion()) store.setMeta(versionKey, app.getVersion())
    }
    // Pre-warm only ⌘K palette after the initial tab starts so it stays instant.
    setTimeout(() => {
      if (win && !win.isDestroyed()) ensurePalette()
    }, 800)
  })
})

// Window close and app quit can happen in either order. Save while both window and store are available.
function saveWindowState(): void {
  if (storeClosed || !win || win.isDestroyed()) return
  const state = videoWindow ?? { ...win.getNormalBounds(), maximized: !win.isFullScreen() && win.isMaximized() }
  store.setMeta('mainWindow', JSON.stringify(state))
}

let storeClosed = false
let quitConfirmed = false
let installingUpdate = false
let confirmingQuit = false
let clearedOnQuit = false
let clearingOnQuit = false
app.on('before-quit', (e) => {
  if (settings?.confirmQuit && !quitConfirmed && win && !win.isDestroyed()) {
    e.preventDefault()
    if (confirmingQuit) return
    confirmingQuit = true
    void dialog
      .showMessageBox(win, {
        type: 'question',
        message: 'Quit Cooper?',
        detail: 'Your paths and folders are saved and will be restored next time.',
        buttons: ['Quit', 'Cancel'],
        defaultId: 0,
        cancelId: 1
      })
      .then(({ response }) => {
        confirmingQuit = false
        if (response === 0) {
          quitConfirmed = true
          app.quit()
        }
      })
    return
  }
  if (settings && settings.clearOnQuit !== 'off' && !clearedOnQuit && !installingUpdate && engine) {
    e.preventDefault()
    if (clearingOnQuit) return
    clearingOnQuit = true
    const mode = settings.clearOnQuit
    const allSes = new Set<Electron.Session>([session.defaultSession])
    for (const sp of engine.spaces.values()) {
      if (sp.isolated) allSes.add(session.fromPartition(`persist:space-${sp.id}`))
    }
    void Promise.all(
      [...allSes].map(async (ses) => {
        await ses.clearCache().catch(() => {})
        if (mode === 'cookies-and-cache') await ses.clearStorageData().catch(() => {})
      })
    ).finally(() => {
      clearedOnQuit = true
      clearingOnQuit = false
      app.quit()
    })
    return
  }
  if (!engine || storeClosed) return
  appQuitting = true
  stopAgents(false)
  stopDefaultBrowserWatch()
  updater.dispose(switchingBuild)
  if (pipBlurTimer) clearTimeout(pipBlurTimer)
  if (pipWin && !pipWin.isDestroyed()) {
    closeFloatingVideo({ skipReattach: true, destroying: true })
    pipWin.destroy()
    pipWin = null
  }
  media.dispose()
  passwords?.dispose()
  if (saveTimer) clearTimeout(saveTimer)
  engine.revertAllDetours()
  flush()
  saveWindowState()
  store.close()
  storeClosed = true
})

app.on('window-all-closed', () => app.quit())
