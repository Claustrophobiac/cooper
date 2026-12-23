import {
  IconCheck,
  IconChevronRight,
  IconFileText,
  IconExternalLink,
  IconRotateClockwise,
  IconX
} from './icons'
import { AnimatePresence, LazyMotion, MotionConfig, domAnimation, m } from 'motion/react'
import { useEffect, useMemo, useState } from 'react'
import { isLinux, isMac, isWin } from '../../shared/platform'
import type { Settings } from '../../shared/settings'
import type {
  AppInfo,
  DefaultBrowserStatus,
  DetectedBrowserProfile,
  ImportResult,
  Space,
  WelcomeMode
} from '../../shared/types'
import { CooperLogotype, CooperMarkBadge } from './CooperLogo'
import { COLORWAY_CHOICES, GRAPHITE_HUE, colorwayTint, paintRoot } from './tint'
import { ThumbDrawing } from './ThumbDrawing'

const api = window.cooper
const ease = [0.23, 1, 0.32, 1] as const

type Step = 0 | 1 | 2 | 3 | 4
/** Welcome's steps: intro & privacy, links, look, import, default browser. */
const LAST_STEP = 4
const IMPORT_STEP = 3
/** Same-site link choices on Welcome, each drawn as a sidebar: nested or flat. */
const LINK_CHOICES: {
  id: Settings['sameSiteLinks']
  label: string
  /** Each sidebar line as [indent px, width %]. */
  lines: [number, number][]
  /** The line drawn as the open page. */
  current: number
}[] = [
  { id: 'branch', label: 'Cooper Paths', lines: [[0, 80], [6, 70], [12, 60], [6, 74], [0, 66]], current: 2 },
  { id: 'replace', label: 'Classic', lines: [[0, 80], [0, 66], [0, 72]], current: 0 }
]

function LinksThumb({ lines, current }: { lines: [number, number][]; current: number }) {
  return (
    <span className="thumb-drawing thumb-scheme-current">
      <span className="thumb-side">
        {lines.map(([indent, width], i) => (
          <span
            key={i}
            data-current={i === current || undefined}
            style={{ marginLeft: indent, width: `${width}%` }}
          />
        ))}
      </span>
      <span className="thumb-page">
        <span />
        <span />
      </span>
    </span>
  )
}

type ImportField = 'openTabs' | 'bookmarks' | 'pins' | 'history' | 'searchShortcuts' | 'passwords'

function summarizeImport(res: ImportResult): string {
  if (res.error) return res.error
  const bits: string[] = []
  if (res.openTabsAdded > 0) {
    const tabLabel = `${res.openTabsAdded} ${res.openTabsAdded === 1 ? 'open tab' : 'open tabs'}`
    bits.push(
      res.openTabGroupsAdded > 0
        ? `${tabLabel} (${res.openTabGroupsAdded} ${res.openTabGroupsAdded === 1 ? 'group' : 'groups'})`
        : tabLabel
    )
  }
  if (res.pinsAdded > 0) bits.push(`${res.pinsAdded} ${res.pinsAdded === 1 ? 'pin' : 'pins'}`)
  if (res.foldersAdded > 0) {
    bits.push(
      `${res.foldersAdded} ${res.foldersAdded === 1 ? 'folder' : 'folders'} (${res.pathsAdded} ${res.pathsAdded === 1 ? 'page' : 'pages'})`
    )
  } else if (res.pathsAdded > 0) {
    bits.push(`${res.pathsAdded} ${res.pathsAdded === 1 ? 'page' : 'pages'}`)
  }
  if (res.historyAdded > 0) bits.push(`${res.historyAdded.toLocaleString()} searchable pages`)
  if (res.shortcutsAdded > 0) bits.push(`${res.shortcutsAdded} ${res.shortcutsAdded === 1 ? 'shortcut' : 'shortcuts'}`)
  if (res.searchEngineUpdated) bits.push('search engine')
  if (res.passwordsAdded > 0) bits.push(`${res.passwordsAdded} ${res.passwordsAdded === 1 ? 'password' : 'passwords'}`)
  if (bits.length === 0) {
    return res.passwordsNote ? 'No passwords were imported.' : `Everything from ${res.browserName} is already here.`
  }
  return `Brought over ${bits.join(', ')}.`
}

function WelcomeToggle({
  checked,
  disabled,
  label,
  onChange
}: {
  checked: boolean
  disabled?: boolean
  label: string
  onChange: (v: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="settings-toggle"
      onClick={() => !disabled && onChange(!checked)}
    >
      <span />
    </button>
  )
}

/**
 * Calm, Cooper-styled fresh-install Welcome flow (4 steps) and standalone
 * "Bring things over" browser importer when opened from Settings or File menu.
 */
export function WelcomeView() {
  const [mode, setMode] = useState<WelcomeMode>('welcome')
  const [step, setStep] = useState<Step>(0)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [defaultStatus, setDefaultStatus] = useState<DefaultBrowserStatus | null>(null)
  const [spaces, setSpaces] = useState<Space[]>([])
  const [activeSpaceId, setActiveSpaceId] = useState<string>('')

  const [browsers, setBrowsers] = useState<DetectedBrowserProfile[]>([])
  const [loadingBrowsers, setLoadingBrowsers] = useState(true)
  const [selectedBrowserId, setSelectedBrowserId] = useState<string>('')
  const [selectedProfileId, setSelectedProfileId] = useState<string>('')

  const [choices, setChoices] = useState<Record<string, Partial<Record<ImportField, boolean>>>>({})
  const [importFailed, setImportFailed] = useState(false)
  const [targetSpace, setTargetSpace] = useState<string>('active')

  const [importing, setImporting] = useState(false)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [undone, setUndone] = useState(false)

  const syncTheme = (next: Settings, h: number, v: number) => {
    paintRoot(h, next.colorway, v)
    document.documentElement.dataset.theme = next.theme
    document.documentElement.toggleAttribute('data-high-contrast', next.highContrastText)
    document.documentElement.toggleAttribute('data-reduce-motion', next.reduceMotion)
  }

  const refreshData = () => {
    setLoadingBrowsers(true)
    void Promise.all([api.getSettings(), api.getAppInfo(), api.ready(), api.detectBrowsers()]).then(
      ([s, appInfo, snap, detected]) => {
        setSettings(s)
        setInfo(appInfo)
        setSpaces(snap.spaces)
        setActiveSpaceId(snap.activeSpaceId)
        const sp = snap.spaces.find((x) => x.id === snap.activeSpaceId) ?? snap.spaces[0]
        if (sp) {
          syncTheme(s, sp.hue, sp.vivid)
        }
        setBrowsers(detected)
        setLoadingBrowsers(false)
      }
    )
  }

  useEffect(() => {
    refreshData()
    const offCmd = api.onCommand((c) => {
      if (c.type === 'default-browser-changed') {
        setInfo((cur) => (cur ? { ...cur, isDefaultBrowser: c.isDefaultBrowser } : cur))
        if (c.isDefaultBrowser) setDefaultStatus('default')
        return
      }
      if (c.type !== 'welcome-open') return
      setSelectedBrowserId('')
      setChoices({})
      setImportFailed(false)
      setTargetSpace('active')
      setMode(c.mode)
      setStep(c.mode === 'import' ? IMPORT_STEP : 0)
      setResult(null)
      setUndone(false)
      setDefaultStatus(null)
      paintRoot(c.hue, c.colorway, c.vivid)
      refreshData()
    })
    const offState = api.onState((snap) => {
      setSpaces(snap.spaces)
      setActiveSpaceId(snap.activeSpaceId)
      const sp = snap.spaces.find((x) => x.id === snap.activeSpaceId)
      if (sp) {
        paintRoot(sp.hue, snap.prefs.colorway, sp.vivid)
      }
    })
    return () => {
      offCmd()
      offState()
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && document.querySelector('select:open')) return
      if (e.key === 'Escape' && mode === 'import' && !importing) {
        e.preventDefault()
        void api.closeWelcome(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mode, importing])

  // Safari imports bookmarks from a file, without a detected profile.
  const browserGroups = useMemo(() => {
    const map = new Map<string, { browserId: string; browserName: string; profiles: DetectedBrowserProfile[] }>()
    for (const p of browsers) {
      let g = map.get(p.browserId)
      if (!g) {
        g = { browserId: p.browserId, browserName: p.browserName, profiles: [] }
        map.set(p.browserId, g)
      }
      g.profiles.push(p)
    }
    const groups = [...map.values()]
    if (isMac()) {
      const chrome = groups.findIndex((g) => g.browserId === 'chrome')
      groups.splice(chrome + 1, 0, { browserId: 'safari', browserName: 'Safari', profiles: [] })
    }
    return groups
  }, [browsers])

  const activeGroup = browserGroups.find((g) => g.browserId === selectedBrowserId)
  const safari = selectedBrowserId === 'safari'
  const activeProfile = activeGroup?.profiles.find((p) => p.id === selectedProfileId) ?? activeGroup?.profiles[0]

  const selectBrowser = (id: string) => {
    setSelectedBrowserId(id)
    setSelectedProfileId('')
    setImportFailed(false)
    setTargetSpace('active')
    setResult(null)
    setUndone(false)
  }

  const updateSetting = (patch: Partial<Settings>) => {
    if (!settings) return
    const optimistic = { ...settings, ...patch }
    setSettings(optimistic)
    void api.updateSettings(patch).then((saved) => setSettings(saved))
  }

  const options: ReadonlyArray<{ key: ImportField; label: string; sub?: string; defaultOn: boolean }> = [
    { key: 'openTabs', label: 'Open tabs & groups', defaultOn: true },
    { key: 'bookmarks', label: activeProfile?.kind === 'arc' ? 'Spaces & folders' : 'Bookmarks', defaultOn: true },
    { key: 'pins', label: activeProfile?.kind === 'firefox' ? 'Toolbar bookmarks as Pins' : 'Favorites as Pins', defaultOn: true },
    { key: 'history', label: 'History', defaultOn: true },
    { key: 'searchShortcuts', label: 'Search & site shortcuts', defaultOn: true },
    {
      key: 'passwords',
      label: 'Passwords',
      sub: isMac()
        ? 'Asks your Keychain before reading saved logins'
        : 'Copies saved logins into Cooper’s encrypted vault',
      defaultOn: false
    }
  ]
  const availableOptions = options.filter(({ key }) => activeProfile?.capabilities[key])
  const selected = (key: ImportField) => {
    if (!activeProfile?.capabilities[key]) return false
    const choice = choices[activeProfile.id]?.[key]
    if (choice !== undefined) return choice
    return options.find((o) => o.key === key)?.defaultOn ?? true
  }

  const runImport = async () => {
    if (importing) return
    setImporting(true)
    setImportFailed(false)
    try {
      const targetSpaceId = targetSpace === 'active' ? activeSpaceId : targetSpace
      const res = activeProfile
        ? await api.importFromBrowser({
            profileId: activeProfile.id,
            openTabs: selected('openTabs'),
            bookmarks: selected('bookmarks'),
            pins: selected('pins'),
            history: selected('history'),
            searchShortcuts: selected('searchShortcuts'),
            passwords: selected('passwords'),
            targetSpaceId,
            newSpaceName: targetSpace === 'new'
              ? activeProfile.profileName === 'Default' ? activeProfile.browserName : activeProfile.profileName
              : undefined
          })
        : await api.importFromFile(activeSpaceId, safari ? 'safari' : undefined)
      if (res) {
        setResult(res)
        setUndone(false)
      }
    } catch {
      setImportFailed(true)
    } finally {
      setImporting(false)
    }
  }

  const handleUndo = async () => {
    if (!result?.batchId) return
    const ok = await api.undoImport(result.batchId)
    if (ok) setUndone(true)
  }

  const finish = () => {
    void api.closeWelcome(true)
  }

  const installableExtensions = useMemo(
    () => (result?.detectedExtensions ?? []).filter((e) => !e.installed && !e.unsupportedReason),
    [result]
  )
  const unsupportedExtensions = useMemo(
    () => (result?.detectedExtensions ?? []).filter((e) => !e.installed && e.unsupportedReason),
    [result]
  )
  const detectedPasswordExt = useMemo(
    () => (result?.detectedExtensions ?? []).find((e) => e.passwordManager),
    [result]
  )

  const currentStep: Step = mode === 'import' ? IMPORT_STEP : step
  const inBrowser = currentStep === IMPORT_STEP && !!activeGroup
  const showImport = inBrowser && (!result || !!result.error || undone)
  const goBack = () => {
    if (inBrowser) selectBrowser('')
    else setStep(Math.max(0, step - 1) as Step)
  }
  const primaryAction = () => {
    if (showImport) return void runImport()
    if (mode === 'import' || step === LAST_STEP) finish()
    else setStep((step + 1) as Step)
  }
  const primaryLabel = () => {
    if (importing) return 'Importing…'
    if (showImport) return safari ? 'Choose file…' : 'Import selected'
    if (mode === 'import') return 'Done'
    return step === LAST_STEP ? 'Start browsing' : 'Continue'
  }

  // The profile whose color the tint previews are drawn in.
  const shownSpace = spaces.find((x) => x.id === activeSpaceId) ?? spaces[0]

  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion="user">
        <div className="welcome-shell" role="dialog" aria-label={mode === 'import' ? 'Bring things over' : 'Welcome to Cooper'}>
          <header className="welcome-dragbar">
            {mode === 'import' && (
              <button
                type="button"
                className="icon-btn welcome-close-btn"
                aria-label="Close"
                disabled={importing}
                onClick={finish}
              >
                <IconX size={15} aria-hidden />
              </button>
            )}
          </header>

          <main className="welcome-main">
            <div className="welcome-column">
              <AnimatePresence mode="wait" initial={false}>
                {currentStep === 0 && (
                  <m.section
                    key="step-0"
                    className="welcome-step welcome-step-center"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.2, ease }}
                  >
                    <h1 className="welcome-logo-heading">
                      <CooperLogotype className="welcome-logotype" />
                      <span className="sr-only">Cooper</span>
                    </h1>
                    <p className="welcome-lead welcome-lead-center">
                      A browser where every click shapes your path. No tabs to lose — every link branches
                      beneath where you came from, and stays quiet until you need it.
                    </p>

                    {settings && (
                      <div className="welcome-card">
                        <div className="welcome-card-row">
                          <div className="welcome-row-copy">
                            <span className="welcome-row-title">Block ads and trackers</span>
                            <span className="welcome-row-sub">
                              Built-in Ghostery blocking across every profile, quiet from the start.
                            </span>
                          </div>
                          <WelcomeToggle
                            label="Block ads and trackers"
                            checked={settings.adBlock}
                            onChange={(v) => updateSetting({ adBlock: v })}
                          />
                        </div>
                        <div className="welcome-card-row">
                          <div className="welcome-row-copy">
                            <span className="welcome-row-title">Strip tracking links</span>
                            <span className="welcome-row-sub">
                              Cleans utm, fbclid, and click trackers before pages load.
                            </span>
                          </div>
                          <WelcomeToggle
                            label="Strip tracking links"
                            checked={settings.stripTrackingParams}
                            onChange={(v) => updateSetting({ stripTrackingParams: v })}
                          />
                        </div>
                      </div>
                    )}

                    <p className="welcome-footnote">
                      Everything here can be changed anytime in Settings › Privacy.
                    </p>
                  </m.section>
                )}

                {currentStep === 1 && settings && (
                  <m.section
                    key="step-links"
                    className="welcome-step welcome-step-center"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.2, ease }}
                  >
                    <h1 className="welcome-title">How should links open?</h1>
                    <p className="welcome-lead welcome-lead-center">
                      Keep every page you visit in a path, or browse the way you’re used to.
                    </p>
                    <div className="visual-choices welcome-colorways welcome-links" role="radiogroup" aria-label="Links within a website">
                      {LINK_CHOICES.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={settings.sameSiteLinks === opt.id}
                          className="visual-choice"
                          onClick={() => updateSetting({ sameSiteLinks: opt.id })}
                        >
                          <span className="visual-thumb" aria-hidden>
                            <LinksThumb lines={opt.lines} current={opt.current} />
                          </span>
                          <span className="visual-label">{opt.label}</span>
                        </button>
                      ))}
                    </div>
                    <p className="welcome-lead welcome-links-sub" aria-live="polite">
                      {settings.sameSiteLinks === 'branch'
                        ? 'Each link is added under the page you came from.'
                        : 'Links open in the same page, like other browsers. Use Back to return.'}
                    </p>
                    <p className="welcome-footnote">
                      Links to other sites always branch. Change this in Settings › Paths.
                    </p>
                  </m.section>
                )}

                {currentStep === 2 && settings && (
                  <m.section
                    key="step-2"
                    className="welcome-step welcome-step-center"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.2, ease }}
                  >
                    <h1 className="welcome-title">Choose a look.</h1>
                    <p className="welcome-lead welcome-lead-center">
                      Each profile has its own color. Choose how strongly it tints Cooper.
                    </p>
                    <div className="visual-choices welcome-colorways" role="radiogroup" aria-label="Colorway">
                      {COLORWAY_CHOICES.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={settings.colorway === opt.id}
                          className="visual-choice"
                          onClick={() => {
                            if (shownSpace) paintRoot(shownSpace.hue, opt.id, shownSpace.vivid)
                            updateSetting({ colorway: opt.id })
                          }}
                        >
                          <span className="visual-thumb" aria-hidden>
                            <ThumbDrawing
                              scheme="current"
                              colorway={opt.id}
                              {...colorwayTint(shownSpace?.hue ?? GRAPHITE_HUE, opt.id, shownSpace?.vivid)}
                            />
                          </span>
                          <span className="visual-label">{opt.label}</span>
                        </button>
                      ))}
                    </div>
                    <p className="welcome-footnote">You can change this anytime in Settings › Appearance.</p>
                  </m.section>
                )}

                {currentStep === IMPORT_STEP && (
                  <m.section
                    key={selectedBrowserId || 'step-2'}
                    className="welcome-step welcome-import"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.2, ease }}
                  >
                    {!activeGroup ? (
                      <>
                        <h1 className="welcome-title">Choose a browser.</h1>
                        <p className="welcome-lead">
                          {loadingBrowsers ? 'Looking for browsers…' : browserGroups.length
                            ? 'Next, choose which open tabs, bookmarks, history, shortcuts, or passwords to copy.'
                            : 'No browsers found. You can still import from an exported file.'}
                        </p>
                        {!loadingBrowsers && browserGroups.length > 0 && (
                          <div className="welcome-card">
                            {browserGroups.map(({ browserId, browserName }) => (
                              <button
                                key={browserId}
                                type="button"
                                className="welcome-card-row welcome-browser"
                                disabled={importing}
                                onClick={() => selectBrowser(browserId)}
                              >
                                <span className="welcome-row-title">{browserName}</span>
                                <IconChevronRight size={16} aria-hidden />
                              </button>
                            ))}
                          </div>
                        )}
                        <button
                          type="button"
                          className="welcome-file-link"
                          disabled={importing}
                          onClick={() => void runImport()}
                        >
                          Import from a file <IconChevronRight size={16} aria-hidden />
                        </button>
                      </>
                    ) : (
                      <>
                        <h1 className="welcome-title">Import from {activeGroup.browserName}.</h1>
                        <p className="welcome-lead">
                          {safari
                            ? 'Choose a file to copy your Safari bookmarks and favorites.'
                            : `Choose what to copy. Nothing changes in ${activeGroup.browserName}.`}
                        </p>
                        {safari && (
                          <div className="welcome-card">
                            <div className="welcome-card-row welcome-safari">
                              <IconFileText size={24} aria-hidden />
                              <div className="welcome-row-copy">
                                <span className="welcome-row-title">Safari bookmarks</span>
                                <span className="welcome-row-sub">Bookmarks.html or Bookmarks.plist</span>
                              </div>
                            </div>
                          </div>
                        )}
                        {activeProfile && (
                          <fieldset className="welcome-card" disabled={importing || !showImport}>
                            {activeGroup.profiles.length > 1 && (
                              <label className="welcome-card-row">
                                <span className="welcome-row-title">Browser profile</span>
                                <select
                                  className="welcome-select"
                                  value={activeProfile.id}
                                  onChange={(e) => setSelectedProfileId(e.target.value)}
                                >
                                  {activeGroup.profiles.map((p) => (
                                    <option key={p.id} value={p.id}>{p.profileName}</option>
                                  ))}
                                </select>
                              </label>
                            )}
                            {availableOptions.map(({ key, label, sub }) => (
                              <div className="welcome-card-row" key={key}>
                                {sub ? (
                                  <div className="welcome-row-copy">
                                    <span className="welcome-row-title">{label}</span>
                                    <span className="welcome-row-sub">{sub}</span>
                                  </div>
                                ) : (
                                  <span className="welcome-row-title">{label}</span>
                                )}
                                <WelcomeToggle
                                  label={label}
                                  checked={selected(key)}
                                  onChange={(value) => setChoices((prev) => ({
                                    ...prev,
                                    [activeProfile.id]: { ...prev[activeProfile.id], [key]: value }
                                  }))}
                                />
                              </div>
                            ))}
                            {(spaces.length > 1 || mode === 'import') && (
                              <div className="welcome-card-row">
                                <div className="welcome-row-copy">
                                  <span className="welcome-row-title">Destination profile</span>
                                  <span className="welcome-row-sub">Where imported pins and folders land</span>
                                </div>
                                <select
                                  className="welcome-select"
                                  aria-label="Destination profile"
                                  value={targetSpace}
                                  onChange={(e) => setTargetSpace(e.target.value)}
                                >
                                  <option value="active">
                                    {spaces.find((sp) => sp.id === activeSpaceId)?.name ?? 'Current profile'} (current)
                                  </option>
                                  {spaces
                                    .filter((sp) => sp.id !== activeSpaceId)
                                    .map((sp) => (
                                      <option key={sp.id} value={sp.id}>
                                        {sp.name}
                                      </option>
                                    ))}
                                  <option value="new">
                                    New profile “
                                    {activeProfile.profileName !== 'Default'
                                      ? activeProfile.profileName
                                      : activeProfile.browserName}
                                    ”
                                  </option>
                                </select>
                              </div>
                            )}
                          </fieldset>
                        )}
                      </>
                    )}

                    {importFailed && (
                      <p className="welcome-lead" role="alert">Import failed. Check the source and try again.</p>
                    )}
                    <AnimatePresence>
                      {result && (
                        <m.div
                          className="welcome-result"
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          transition={{ duration: 0.16, ease }}
                        >
                          <div className="welcome-result-head">
                            <span className="welcome-result-text" role="status">
                              {undone ? 'Undid that import.' : summarizeImport(result)}
                            </span>
                            {result.batchId && !undone && (
                              <button
                                type="button"
                                className="settings-btn settings-btn-icon"
                                onClick={() => void handleUndo()}
                              >
                                <IconRotateClockwise size={13} aria-hidden />
                                Undo
                              </button>
                            )}
                          </div>

                          {!undone && result.passwordsNote && (
                            <p className="welcome-ext-note">{result.passwordsNote}</p>
                          )}

                          {!undone && detectedPasswordExt && settings?.passwordManager === 'cooper' && (
                            <div className="welcome-ext-banner">
                              <span>
                                {detectedPasswordExt.name} detected — let your extension handle sign-ins instead of
                                Cooper’s built-in vault?
                              </span>
                              <button
                                type="button"
                                className="settings-btn"
                                onClick={() => updateSetting({ passwordManager: 'extension' })}
                              >
                                Use extension
                              </button>
                            </div>
                          )}

                          {!undone && (installableExtensions.length > 0 || unsupportedExtensions.length > 0) && (
                            <div className="welcome-ext-block">
                              <div className="welcome-ext-header">
                                <span>
                                  {installableExtensions.length > 0
                                    ? `${installableExtensions.length} Chrome Web Store ${installableExtensions.length === 1 ? 'extension' : 'extensions'} found`
                                    : 'Extensions detected'}
                                </span>
                                {installableExtensions.length > 0 && (
                                  <button
                                    type="button"
                                    className="settings-btn settings-btn-icon"
                                    onClick={() =>
                                      void api.openExtensionStoreUrls(installableExtensions.map((e) => e.storeUrl))
                                    }
                                  >
                                    <IconExternalLink size={12} aria-hidden />
                                    Open in Web Store
                                  </button>
                                )}
                              </div>
                              <div className="welcome-ext-chips">
                                {installableExtensions.slice(0, 8).map((ext) => (
                                  <span key={ext.id} className="welcome-ext-chip">
                                    {ext.name}
                                  </span>
                                ))}
                                {installableExtensions.length > 8 && (
                                  <span className="welcome-ext-chip welcome-ext-more">
                                    +{installableExtensions.length - 8} more
                                  </span>
                                )}
                              </div>
                              {unsupportedExtensions.map((ext) => (
                                <p key={ext.id} className="welcome-ext-note">
                                  {ext.name}: {ext.unsupportedReason}
                                </p>
                              ))}
                            </div>
                          )}
                        </m.div>
                      )}
                    </AnimatePresence>
                  </m.section>
                )}

                {currentStep === 4 && (
                  <m.section
                    key="step-3"
                    className="welcome-step welcome-step-center"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.2, ease }}
                  >
                    <div className="welcome-emblem" aria-hidden>
                      <CooperMarkBadge className="welcome-mark-badge" />
                    </div>
                    <h1 className="welcome-title">Make Cooper your default?</h1>
                    <p className="welcome-lead">Links from other apps will open in Cooper.</p>

                    <div className="welcome-default-action">
                      <button
                        type="button"
                        className="welcome-pill-primary"
                        disabled={info?.isDefaultBrowser || info?.channel === 'dev'}
                        onClick={async () => {
                          const res = await api.setDefaultBrowser()
                          setDefaultStatus(res.status)
                          setInfo((cur) => (cur ? { ...cur, isDefaultBrowser: res.isDefaultBrowser } : cur))
                        }}
                      >
                        {info?.isDefaultBrowser ? (
                          <>
                            <IconCheck size={14} aria-hidden />
                            {info.channel === 'beta' ? 'Cooper Beta is the default' : 'Cooper is the default'}
                          </>
                        ) : info?.channel === 'beta' ? (
                          'Make Cooper Beta the default'
                        ) : (
                          'Make Cooper the default'
                        )}
                      </button>
                      {!info?.isDefaultBrowser &&
                        (info?.channel === 'dev' ||
                          defaultStatus === 'unsupported-dev' ||
                          defaultStatus === 'prompted' ||
                          defaultStatus === 'opened-settings' ||
                          defaultStatus === 'failed') && (
                          <div className="welcome-default-note">
                            <p className="welcome-default-hint">
                              {info?.channel === 'dev' || defaultStatus === 'unsupported-dev'
                                ? 'Available in the installed Cooper app.'
                                : defaultStatus === 'prompted'
                                  ? isMac()
                                    ? 'Confirm in the macOS prompt to finish switching.'
                                    : 'Confirm in the system prompt to finish switching.'
                                  : defaultStatus === 'opened-settings'
                                    ? isMac()
                                      ? `Choose ${info?.channel === 'beta' ? 'Cooper Beta' : 'Cooper'} under Default web browser in System Settings.`
                                      : isWin()
                                        ? `Choose ${info?.channel === 'beta' ? 'Cooper Beta' : 'Cooper'} and click Set default in Windows Settings.`
                                        : 'Choose Cooper in your system’s Default Apps settings.'
                                    : 'Could not switch automatically. Change it in System Settings.'}
                            </p>
                            {info?.channel !== 'dev' && (isMac() || isWin() || isLinux()) && (
                              <button
                                type="button"
                                className="welcome-link-btn"
                                onClick={() => void api.openDefaultBrowserSettings()}
                              >
                                {isWin() ? 'Open Windows Settings' : 'Open System Settings'}
                              </button>
                            )}
                          </div>
                        )}
                    </div>
                  </m.section>
                )}
              </AnimatePresence>
            </div>
          </main>

          <footer className="welcome-footer">
            <div className="welcome-footer-inner">
              {mode === 'welcome' ? (
                <div className="welcome-dots" role="tablist" aria-label="Welcome steps">
                  {([0, 1, 2, 3, 4] as Step[]).map((idx) => (
                    <button
                      key={idx}
                      type="button"
                      role="tab"
                      aria-selected={step === idx}
                      aria-label={`Step ${idx + 1} of ${LAST_STEP + 1}`}
                      className="welcome-dot"
                      data-active={step === idx || undefined}
                      disabled={importing}
                      onClick={() => setStep(idx)}
                    />
                  ))}
                </div>
              ) : (
                <span className="welcome-footer-note">Nothing in the other browser changes.</span>
              )}
              <div className="welcome-nav-actions">
                {(inBrowser || (mode === 'welcome' && step > 0)) && (
                  <button type="button" className="welcome-link-btn" disabled={importing} onClick={goBack}>
                    Back
                  </button>
                )}
                {mode === 'welcome' && step < LAST_STEP && (
                  <button type="button" className="welcome-link-btn" disabled={importing} onClick={finish}>
                    Skip
                  </button>
                )}
                <button
                  type="button"
                  className="welcome-pill-primary"
                  disabled={importing || (showImport && !safari && !availableOptions.some(({ key }) => selected(key)))}
                  onClick={primaryAction}
                >
                  {primaryLabel()}
                </button>
              </div>
            </div>
          </footer>
        </div>
      </MotionConfig>
    </LazyMotion>
  )
}
