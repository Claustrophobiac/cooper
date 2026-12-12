import { IconCheck, IconExternalLink, IconRotateClockwise, IconX } from '@tabler/icons-react'
import { AnimatePresence, LazyMotion, MotionConfig, domAnimation, m } from 'motion/react'
import { useEffect, useMemo, useState } from 'react'
import {
  altModLabel,
  ctrlModLabel,
  isMac,
  modClickLabel,
  modCombo,
  shiftModLabel,
  systemName
} from '../../shared/platform'
import type { Settings } from '../../shared/settings'
import type {
  AppInfo,
  DetectedBrowserProfile,
  ImportResult,
  Space,
  WelcomeMode
} from '../../shared/types'
import { SpaceOrb } from './SpaceOrb'
import { paintRoot } from './tint'

const api = window.cooper
const ease = [0.23, 1, 0.32, 1] as const

type Step = 0 | 1 | 2

function capabilitySummary(profile: DetectedBrowserProfile): string {
  const parts: string[] = []
  if (profile.kind === 'arc') {
    if (profile.capabilities.bookmarks) parts.push('spaces & folders')
    if (profile.capabilities.pins) parts.push('favorites as pins')
  } else {
    if (profile.capabilities.bookmarks) parts.push('bookmarks')
    if (profile.capabilities.pins) parts.push('favorites as pins')
  }
  if (profile.capabilities.history) parts.push('history')
  if (profile.capabilities.searchShortcuts) parts.push('search shortcuts')
  if (profile.capabilities.extensions) parts.push('extensions')
  if (parts.length === 0) return `${profile.browserName} profile detected`
  if (parts.length === 1) return `${profile.browserName} can bring: ${parts[0]}`
  const last = parts.pop()
  return `${profile.browserName} can bring: ${parts.join(', ')}, and ${last}`
}

function summarizeImport(res: ImportResult): string {
  if (res.error) return res.error
  const bits: string[] = []
  if (res.pinsAdded > 0) bits.push(`${res.pinsAdded} ${res.pinsAdded === 1 ? 'pin' : 'pins'}`)
  if (res.foldersAdded > 0) {
    bits.push(
      `${res.foldersAdded} ${res.foldersAdded === 1 ? 'folder' : 'folders'} (${res.trailsAdded} ${res.trailsAdded === 1 ? 'page' : 'pages'})`
    )
  } else if (res.trailsAdded > 0) {
    bits.push(`${res.trailsAdded} ${res.trailsAdded === 1 ? 'page' : 'pages'}`)
  }
  if (res.historyAdded > 0) bits.push(`${res.historyAdded.toLocaleString()} searchable pages`)
  if (res.shortcutsAdded > 0) bits.push(`${res.shortcutsAdded} ${res.shortcutsAdded === 1 ? 'shortcut' : 'shortcuts'}`)
  if (res.searchEngineUpdated) bits.push('search engine')
  if (res.passwordsAdded > 0) bits.push(`${res.passwordsAdded} ${res.passwordsAdded === 1 ? 'password' : 'passwords'}`)
  if (bits.length === 0) return `Everything from ${res.browserName} is already here.`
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
 * Calm, Cooper-styled fresh-install Welcome flow (3 steps) and standalone
 * "Bring things over" browser importer when opened from Settings or File menu.
 */
export function WelcomeView() {
  const [mode, setMode] = useState<WelcomeMode>('welcome')
  const [step, setStep] = useState<Step>(0)
  const [hue, setHue] = useState(110)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [spaces, setSpaces] = useState<Space[]>([])
  const [activeSpaceId, setActiveSpaceId] = useState<string>('')

  const [browsers, setBrowsers] = useState<DetectedBrowserProfile[]>([])
  const [loadingBrowsers, setLoadingBrowsers] = useState(true)
  const [selectedBrowserId, setSelectedBrowserId] = useState<string>('')
  const [selectedProfileId, setSelectedProfileId] = useState<string>('')

  const [optBookmarks, setOptBookmarks] = useState(true)
  const [optPins, setOptPins] = useState(true)
  const [optHistory, setOptHistory] = useState(true)
  const [optSearch, setOptSearch] = useState(true)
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
          setHue(sp.hue)
          syncTheme(s, sp.hue, sp.vivid)
        }
        setBrowsers(detected)
        if (detected.length > 0) {
          setSelectedBrowserId((cur) => (detected.some((d) => d.browserId === cur) ? cur : detected[0].browserId))
          setSelectedProfileId((cur) => (detected.some((d) => d.id === cur) ? cur : detected[0].id))
        }
        setLoadingBrowsers(false)
      }
    )
  }

  useEffect(() => {
    refreshData()
    const offCmd = api.onCommand((c) => {
      if (c.type !== 'welcome-open') return
      setMode(c.mode)
      setStep(c.mode === 'import' ? 1 : 0)
      setHue(c.hue)
      setResult(null)
      setUndone(false)
      paintRoot(c.hue, c.colorway, c.vivid)
      refreshData()
    })
    const offState = api.onState((snap) => {
      setSpaces(snap.spaces)
      setActiveSpaceId(snap.activeSpaceId)
      const sp = snap.spaces.find((x) => x.id === snap.activeSpaceId)
      if (sp) {
        setHue(sp.hue)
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
      if (e.key === 'Escape' && mode === 'import') {
        e.preventDefault()
        void api.closeWelcome(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mode])

  // Group detected profiles by browser for the top segmented pill bar.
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
    return [...map.values()]
  }, [browsers])

  const activeGroup = useMemo(
    () => browserGroups.find((g) => g.browserId === selectedBrowserId) ?? browserGroups[0] ?? null,
    [browserGroups, selectedBrowserId]
  )

  const activeProfile = useMemo(() => {
    if (!activeGroup) return null
    return activeGroup.profiles.find((p) => p.id === selectedProfileId) ?? activeGroup.profiles[0] ?? null
  }, [activeGroup, selectedProfileId])

  const updateSetting = (patch: Partial<Settings>) => {
    if (!settings) return
    const optimistic = { ...settings, ...patch }
    setSettings(optimistic)
    void api.updateSettings(patch).then((saved) => setSettings(saved))
  }

  const runBrowserImport = async () => {
    if (!activeProfile || importing) return
    setImporting(true)
    setUndone(false)
    try {
      const targetSpaceId = targetSpace === 'active' ? activeSpaceId : targetSpace
      const res = await api.importFromBrowser({
        profileId: activeProfile.id,
        bookmarks: optBookmarks && activeProfile.capabilities.bookmarks,
        pins: optPins && activeProfile.capabilities.pins,
        history: optHistory && activeProfile.capabilities.history,
        searchShortcuts: optSearch && activeProfile.capabilities.searchShortcuts,
        targetSpaceId,
        newSpaceName:
          targetSpace === 'new'
            ? activeProfile.profileName !== 'Default'
              ? activeProfile.profileName
              : activeProfile.browserName
            : undefined
      })
      setResult(res)
    } finally {
      setImporting(false)
    }
  }

  const runFileImport = async () => {
    if (importing) return
    setImporting(true)
    setUndone(false)
    try {
      const targetSpaceId = targetSpace === 'active' || targetSpace === 'new' ? activeSpaceId : targetSpace
      const res = await api.importFromFile(targetSpaceId)
      if (res) setResult(res)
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

  const canImportSelected =
    Boolean(activeProfile) &&
    ((optBookmarks && activeProfile!.capabilities.bookmarks) ||
      (optPins && activeProfile!.capabilities.pins) ||
      (optHistory && activeProfile!.capabilities.history) ||
      (optSearch && activeProfile!.capabilities.searchShortcuts))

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

  const tips = useMemo(
    () => [
      { key: modCombo('T'), text: 'A new trail. Type a place, or words to search.' },
      { key: modCombo('K'), text: 'Search every page across trails, spaces, and imported history.' },
      { key: modClickLabel(), text: 'Branch a link in the background; it stays unloaded until you need it.' },
      { key: `${shiftModLabel()}-click`, text: 'Preview any link in a floating Peek card without leaving your trail.' },
      { key: `${modCombo('[')} ${modCombo(']')}`, text: 'Step back to the parent, or forward into a branch. Nothing gets deleted.' },
      {
        key: modCombo('W'),
        text: `Close a page (its oldest child steps up). ${altModLabel()}${modCombo('W')} closes the whole branch.`
      },
      { key: modCombo('S'), text: 'Hide the sidebar. Hover the left edge anytime to peek it back.' },
      { key: `${ctrlModLabel()}1–9`, text: 'Switch profiles, each with its own color and optional isolated sign-ins.' },
      { key: `${shiftModLabel()}${modCombo('P')}`, text: 'Float a playing video in Cooper’s window, or let it follow automatically.' },
      { key: modCombo(','), text: 'Settings: appearance, privacy, passwords, extensions, and shortcuts.' }
    ],
    []
  )

  const currentStep: Step = mode === 'import' ? 1 : step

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
                onClick={finish}
              >
                <IconX size={15} stroke={1.75} aria-hidden />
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
                    <div className="welcome-emblem" aria-hidden>
                      <SpaceOrb hue={hue} />
                    </div>
                    <h1 className="welcome-title welcome-title-hero">Cooper</h1>
                    <p className="welcome-lead welcome-lead-center">
                      A browser where every click continues a trail. No tabs to lose — every link branches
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

                {currentStep === 1 && (
                  <m.section
                    key="step-1"
                    className="welcome-step"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.2, ease }}
                  >
                    <h1 className="welcome-title">Bring things over.</h1>
                    <p className="welcome-lead">
                      Bookmarks land in a collapsed section, favorites become Pins, and history means{' '}
                      {modCombo('K')} and the address field already know where you go. Nothing in the other
                      browser changes.
                    </p>

                    {!loadingBrowsers && browserGroups.length > 0 && (
                      <>
                        <div className="welcome-picker-bar">
                          <div className="welcome-segment" role="tablist" aria-label="Detected browsers">
                            {browserGroups.map((group) => {
                              const active = group.browserId === activeGroup?.browserId
                              return (
                                <button
                                  key={group.browserId}
                                  type="button"
                                  role="tab"
                                  aria-selected={active}
                                  className="welcome-segment-btn"
                                  data-active={active || undefined}
                                  onClick={() => {
                                    setSelectedBrowserId(group.browserId)
                                    setSelectedProfileId(group.profiles[0].id)
                                    setResult(null)
                                    setUndone(false)
                                  }}
                                >
                                  {group.browserName}
                                </button>
                              )
                            })}
                          </div>

                          {activeGroup && activeGroup.profiles.length > 1 && (
                            <select
                              className="welcome-select"
                              aria-label="Browser profile"
                              value={activeProfile?.id ?? ''}
                              onChange={(e) => {
                                setSelectedProfileId(e.target.value)
                                setResult(null)
                                setUndone(false)
                              }}
                            >
                              {activeGroup.profiles.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.profileName}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>

                        {activeProfile && (
                          <p className="welcome-capability">{capabilitySummary(activeProfile)}</p>
                        )}

                        {activeProfile && (
                          <div className="welcome-options">
                            <div className="welcome-option-row" data-disabled={!activeProfile.capabilities.bookmarks || undefined}>
                              <div className="welcome-row-copy">
                                <span className="welcome-row-title">
                                  {activeProfile.kind === 'arc' ? 'Spaces & folders' : 'Bookmarks'}
                                </span>
                                <span className="welcome-row-sub">
                                  Folders and all, tucked inside a collapsed section so your sidebar stays calm
                                </span>
                              </div>
                              <WelcomeToggle
                                label="Bookmarks"
                                checked={optBookmarks && activeProfile.capabilities.bookmarks}
                                disabled={!activeProfile.capabilities.bookmarks}
                                onChange={setOptBookmarks}
                              />
                            </div>

                            <div className="welcome-option-row" data-disabled={!activeProfile.capabilities.pins || undefined}>
                              <div className="welcome-row-copy">
                                <span className="welcome-row-title">Favorites as Pins</span>
                                <span className="welcome-row-sub">
                                  {activeProfile.kind === 'arc'
                                    ? 'Your Arc favorites pinned at the top of the sidebar'
                                    : 'Top Bookmarks Bar sites pinned at the top of the sidebar'}
                                </span>
                              </div>
                              <WelcomeToggle
                                label="Favorites as Pins"
                                checked={optPins && activeProfile.capabilities.pins}
                                disabled={!activeProfile.capabilities.pins}
                                onChange={setOptPins}
                              />
                            </div>

                            <div className="welcome-option-row" data-disabled={!activeProfile.capabilities.history || undefined}>
                              <div className="welcome-row-copy">
                                <span className="welcome-row-title">History</span>
                                <span className="welcome-row-sub">
                                  The last few thousand places, for {modCombo('K')} and finishing addresses
                                </span>
                              </div>
                              <WelcomeToggle
                                label="History"
                                checked={optHistory && activeProfile.capabilities.history}
                                disabled={!activeProfile.capabilities.history}
                                onChange={setOptHistory}
                              />
                            </div>

                            {activeProfile.capabilities.searchShortcuts && (
                              <div className="welcome-option-row">
                                <div className="welcome-row-copy">
                                  <span className="welcome-row-title">Search &amp; site shortcuts</span>
                                  <span className="welcome-row-sub">
                                    Your default search engine and custom site keywords
                                  </span>
                                </div>
                                <WelcomeToggle
                                  label="Search and site shortcuts"
                                  checked={optSearch}
                                  onChange={setOptSearch}
                                />
                              </div>
                            )}

                            {(spaces.length > 1 || mode === 'import') && (
                              <div className="welcome-option-row">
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
                          </div>
                        )}

                        <div className="welcome-import-actions">
                          <button
                            type="button"
                            className="welcome-pill-primary"
                            disabled={importing || !canImportSelected}
                            onClick={() => void runBrowserImport()}
                          >
                            {importing ? 'Bringing them in…' : 'Bring them in'}
                          </button>
                        </div>
                      </>
                    )}

                    {!loadingBrowsers && browserGroups.length === 0 && (
                      <p className="welcome-capability">
                        No other installed browsers were found automatically on this {isMac() ? 'Mac' : 'computer'}.
                        You can import from an exported file below.
                      </p>
                    )}

                    <div className="welcome-file-row">
                      <button
                        type="button"
                        className="welcome-pill-ghost"
                        disabled={importing}
                        onClick={() => void runFileImport()}
                      >
                        From a file another browser exported…
                      </button>
                      <span className="welcome-file-hint">
                        Bookmarks HTML, Passwords CSV, Cooper JSON{isMac() ? ', or Safari Bookmarks.plist' : ''}
                      </span>
                    </div>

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
                            <span className="welcome-result-text">
                              {undone ? 'Undid that import.' : summarizeImport(result)}
                            </span>
                            {result.batchId && !undone && (
                              <button
                                type="button"
                                className="settings-btn settings-btn-icon"
                                onClick={() => void handleUndo()}
                              >
                                <IconRotateClockwise size={13} stroke={1.9} aria-hidden />
                                Undo
                              </button>
                            )}
                          </div>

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
                                    <IconExternalLink size={12} stroke={1.9} aria-hidden />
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

                {currentStep === 2 && (
                  <m.section
                    key="step-2"
                    className="welcome-step"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.2, ease }}
                  >
                    <h1 className="welcome-title">Links from other apps.</h1>
                    <p className="welcome-lead">
                      A click in Mail, in Slack, in a PDF — {systemName()} sends it to whichever browser is the
                      default. It can be this one.
                    </p>

                    <div className="welcome-default-action">
                      <button
                        type="button"
                        className="welcome-pill-primary"
                        disabled={info?.isDefaultBrowser}
                        onClick={async () => {
                          const ok = await api.setDefaultBrowser()
                          setInfo((cur) => (cur ? { ...cur, isDefaultBrowser: ok } : cur))
                        }}
                      >
                        {info?.isDefaultBrowser ? (
                          <>
                            <IconCheck size={14} stroke={2.4} aria-hidden />
                            Cooper is the default
                          </>
                        ) : (
                          'Make Cooper the default'
                        )}
                      </button>
                    </div>

                    <div className="welcome-tips-wrap">
                      <h2 className="welcome-tips-heading">A few things worth knowing</h2>
                      <ul className="welcome-tips">
                        {tips.map((tip) => (
                          <li key={tip.key} className="welcome-tip-row">
                            <span className="welcome-tip-key">
                              <kbd className="settings-kbd">{tip.key}</kbd>
                            </span>
                            <span className="welcome-tip-text">{tip.text}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </m.section>
                )}
              </AnimatePresence>
            </div>
          </main>

          <footer className="welcome-footer">
            <div className="welcome-footer-inner">
              {mode === 'welcome' ? (
                <>
                  <div className="welcome-dots" role="tablist" aria-label="Welcome steps">
                    {([0, 1, 2] as Step[]).map((idx) => (
                      <button
                        key={idx}
                        type="button"
                        role="tab"
                        aria-selected={step === idx}
                        aria-label={`Step ${idx + 1} of 3`}
                        className="welcome-dot"
                        data-active={step === idx || undefined}
                        onClick={() => setStep(idx)}
                      />
                    ))}
                  </div>
                  <div className="welcome-nav-actions">
                    {step > 0 && (
                      <button
                        type="button"
                        className="welcome-link-btn"
                        onClick={() => setStep((s) => Math.max(0, s - 1) as Step)}
                      >
                        Back
                      </button>
                    )}
                    {step < 2 && (
                      <button type="button" className="welcome-link-btn" onClick={finish}>
                        Skip
                      </button>
                    )}
                    <button
                      type="button"
                      className="welcome-pill-primary"
                      onClick={() => {
                        if (step < 2) setStep((s) => (s + 1) as Step)
                        else finish()
                      }}
                    >
                      {step < 2 ? 'Continue' : 'Start browsing'}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <span className="welcome-footer-note">Nothing in the other browser changes.</span>
                  <button type="button" className="welcome-pill-primary" onClick={finish}>
                    Done
                  </button>
                </>
              )}
            </div>
          </footer>
        </div>
      </MotionConfig>
    </LazyMotion>
  )
}
