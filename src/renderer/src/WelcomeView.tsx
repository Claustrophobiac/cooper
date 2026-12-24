import {
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconFileText,
  IconExternalLink,
  IconRotateClockwise,
  IconX
} from './icons'
import { AnimatePresence, LazyMotion, MotionConfig, domAnimation, m } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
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
import liquidAppIcon from '../../main/assets/cooper-liquid.png'
import { CooperLogotype } from './CooperLogo'
import { PathsDemo } from './PathsDemo'
import { paintRoot } from './tint'
import { ProfileTint } from './ProfileTint'

const api = window.cooper
const ease = [0.23, 1, 0.32, 1] as const
/** One step fades out, then the next fades in, unhurried and without moving. */
const stepFade = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.5, ease: 'easeInOut' } },
  exit: { opacity: 0, transition: { duration: 0.3, ease: 'easeInOut' } }
} as const

type Step = 0 | 1 | 2 | 3 | 4
/** Welcome's steps: paths, import, look, ad blocking, default browser. */
const IMPORT_STEP = 1
const DEFAULT_STEP = 4
const LINK_CHOICES: { id: Settings['sameSiteLinks']; label: string }[] = [
  { id: 'branch', label: 'Paths' },
  { id: 'replace', label: 'Classic' }
]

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
 * Calm, Cooper-styled fresh-install Welcome flow (4 or 5 steps) and standalone
 * "Bring things over" browser importer when opened from Settings or File menu.
 */
export function WelcomeView() {
  const [mode, setMode] = useState<WelcomeMode>('welcome')
  const [step, setStep] = useState<Step>(0)
  const [settings, setSettings] = useState<Settings | null>(null)
  /** Already the default browser when Welcome opened, so there's nothing to ask. */
  const [skipDefault, setSkipDefault] = useState(false)
  const mainRef = useRef<HTMLElement>(null)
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
        setSkipDefault(appInfo.isDefaultBrowser)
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
    // Arc's sidebar is the closest to Cooper's, so its people find it first.
    return groups.sort((a, b) => Number(b.browserId === 'arc') - Number(a.browserId === 'arc'))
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
        ? 'Your Mac will ask before Cooper can read them'
        : 'They’re kept in Cooper’s encrypted vault',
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

  const lastStep = skipDefault ? DEFAULT_STEP - 1 : DEFAULT_STEP
  const currentStep: Step = mode === 'import' ? IMPORT_STEP : step
  const inBrowser = currentStep === IMPORT_STEP && !!activeGroup
  const showImport = inBrowser && (!result || !!result.error || undone)
  const goBack = () => {
    if (inBrowser) selectBrowser('')
    else setStep(Math.max(0, step - 1) as Step)
  }
  const primaryAction = () => {
    if (showImport) return void runImport()
    if (mode === 'import' || step === lastStep) finish()
    else setStep((step + 1) as Step)
  }
  const primaryLabel = () => {
    if (importing) return 'Importing…'
    if (showImport) return safari ? 'Choose file…' : 'Import selected'
    if (mode === 'import') return 'Done'
    return step === lastStep ? 'Start browsing' : 'Continue'
  }

  const askDefault = async () => {
    const res = await api.setDefaultBrowser()
    setDefaultStatus(res.status)
    setInfo((cur) => (cur ? { ...cur, isDefaultBrowser: res.isDefaultBrowser } : cur))
  }
  const appName = info?.channel === 'beta' ? 'Cooper Beta' : 'Cooper'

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

          <main className="welcome-main" ref={mainRef}>
            <div className="welcome-column">
              {/* Each step starts at its top, also after scrolling in a short window. */}
              <AnimatePresence mode="wait" initial={false} onExitComplete={() => mainRef.current?.scrollTo(0, 0)}>
                {currentStep === 0 && (
                  <m.section
                    key="step-links"
                    className="welcome-step"
                    {...stepFade}
                  >
                    <div className="welcome-head">
                      <h1 className="welcome-title">Hey, welcome to Cooper.</h1>
                      <p className="welcome-lead">
                        Every link you click lands under the page you came from, so you can wander off
                        and still find your way back.
                      </p>
                    </div>
                    {settings && (
                      <div className="welcome-body">
                        <PathsDemo mode={settings.sameSiteLinks} />
                        <p className="welcome-lead welcome-links-sub" aria-live="polite">
                          {settings.sameSiteLinks === 'branch'
                            ? 'Each link tucks in under the page you came from.'
                            : 'Links open in the same page, like other browsers.'}
                        </p>
                        <div className="settings-segmented" role="radiogroup" aria-label="Links within a website">
                          {LINK_CHOICES.map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              role="radio"
                              aria-checked={settings.sameSiteLinks === opt.id}
                              className="settings-seg-btn"
                              onClick={() => updateSetting({ sameSiteLinks: opt.id })}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                        <p className="welcome-footnote">
                          Links to other sites always branch. Switch anytime in Settings › Paths.
                        </p>
                      </div>
                    )}
                  </m.section>
                )}

                {currentStep === IMPORT_STEP && (
                  <m.section
                    key={`import-${selectedBrowserId}`}
                    className="welcome-step welcome-import"
                    {...stepFade}
                  >
                    <div className="welcome-head">
                      {!activeGroup ? (
                        <>
                          <h1 className="welcome-title">Coming from another browser?</h1>
                          <p className="welcome-lead">
                            {loadingBrowsers ? 'Looking for browsers…' : browserGroups.length
                              ? 'Pick it here, then choose what you want to bring along.'
                              : 'Cooper couldn’t find one here, but you can still import from a file.'}
                          </p>
                        </>
                      ) : (
                        <>
                          <h1 className="welcome-title">{safari ? 'Bring your Safari bookmarks.' : `What’s coming from ${activeGroup.browserName}?`}</h1>
                          <p className="welcome-lead">
                            {safari
                              ? 'Pick the file you exported from Safari.'
                              : `Take what you want. ${activeGroup.browserName} stays just as it is.`}
                          </p>
                        </>
                      )}
                    </div>
                    <div className="welcome-body">
                      {!activeGroup ? (
                        <>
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
                                    <span className="welcome-row-sub">Where your pins and folders will go</span>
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
                        <p className="welcome-lead" role="alert">That didn’t work. Check the browser or file and try again.</p>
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
                                  You use {detectedPasswordExt.name}. Want it to handle sign-ins instead of Cooper?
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
                    </div>
                  </m.section>
                )}

                {currentStep === 2 && settings && (
                  <m.section
                    key="step-look"
                    className="welcome-step"
                    {...stepFade}
                  >
                    <div className="welcome-head">
                      <h1 className="welcome-title">Make it yours.</h1>
                      <p className="welcome-lead">
                        Pick how much color you want. It’s all set up already, so skip ahead if you like.
                      </p>
                    </div>
                    <div className="welcome-body">
                      <ProfileTint
                        key={activeSpaceId}
                        className="welcome-colorways"
                        gap={0}
                        smooth
                        space={shownSpace}
                        shared={spaces.length > 1}
                        colorway={settings.colorway}
                        onColorway={(colorway) => {
                          if (shownSpace) paintRoot(shownSpace.hue, colorway, shownSpace.vivid)
                          updateSetting({ colorway })
                        }}
                      />
                      <p className="welcome-footnote">Not sure? You can change it anytime in Settings › Appearance.</p>
                    </div>
                  </m.section>
                )}

                {currentStep === 3 && settings && (
                  <m.section
                    key="step-ads"
                    className="welcome-step"
                    {...stepFade}
                  >
                    <div className="welcome-head">
                      <h1 className="welcome-title">Want a quieter web?</h1>
                      <p className="welcome-lead">Fewer ads, and nobody tagging along from site to site.</p>
                    </div>
                    <div className="welcome-body">
                      <div className="welcome-card">
                        <div className="welcome-card-row">
                          <div className="welcome-row-copy">
                            <span className="welcome-row-title">Block ads and trackers</span>
                            <span className="welcome-row-sub">
                              Ghostery’s blocker is built in, and it works in every profile.
                            </span>
                          </div>
                          <WelcomeToggle
                            label="Block ads and trackers"
                            checked={settings.adBlock}
                            onChange={(v) => updateSetting({ adBlock: v })}
                          />
                        </div>
                      </div>
                      <p className="welcome-footnote">Change your mind anytime in Settings › Privacy.</p>
                    </div>
                  </m.section>
                )}

                {currentStep === DEFAULT_STEP && (
                  <m.section
                    key="step-default"
                    className="welcome-step"
                    {...stepFade}
                  >
                    <div className="welcome-head">
                      <h1 className="welcome-title">Make {appName} your default?</h1>
                      <p className="welcome-lead">Then links from your other apps will open here too.</p>
                    </div>
                    <div className="welcome-body">
                      <img className="welcome-app-icon" src={liquidAppIcon} alt="" draggable={false} />
                      <div className="welcome-default-action">
                        <div className="welcome-card">
                          <button
                            type="button"
                            className="welcome-card-row welcome-browser"
                            disabled={info?.isDefaultBrowser || info?.channel === 'dev'}
                            onClick={() => void askDefault()}
                          >
                            <span className="welcome-row-title">
                              {info?.isDefaultBrowser ? `${appName} is your default` : 'Yes, make it my default'}
                            </span>
                            {info?.isDefaultBrowser ? (
                              <IconCheck size={16} aria-hidden />
                            ) : (
                              <IconChevronRight size={16} aria-hidden />
                            )}
                          </button>
                          {!info?.isDefaultBrowser && (
                            <button type="button" className="welcome-card-row welcome-browser" onClick={finish}>
                              <span className="welcome-row-title">Not now, still trying it</span>
                              <IconChevronRight size={16} aria-hidden />
                            </button>
                          )}
                        </div>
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
                                        ? `Choose ${appName} under Default web browser in System Settings.`
                                        : isWin()
                                          ? `Choose ${appName} and click Set default in Windows Settings.`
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
                    </div>
                  </m.section>
                )}
              </AnimatePresence>
            </div>
          </main>

          <footer className="welcome-footer">
            <div className="welcome-footer-inner">
              <div className="welcome-nav-back">
                <AnimatePresence mode="wait" initial={false}>
                  {inBrowser || (mode === 'welcome' && step > 0) ? (
                    <m.div key="back" {...stepFade}>
                      <button
                        type="button"
                        className="settings-btn settings-btn-icon welcome-pill-secondary welcome-back"
                        disabled={importing}
                        onClick={goBack}
                      >
                        <IconChevronLeft size={16} aria-hidden />
                        Back
                      </button>
                    </m.div>
                  ) : mode === 'welcome' ? (
                    <m.div key="logo" {...stepFade}>
                      <CooperLogotype className="welcome-logotype" />
                    </m.div>
                  ) : null}
                </AnimatePresence>
              </div>
              {mode === 'welcome' ? (
                <div className="welcome-dots" role="tablist" aria-label="Welcome steps">
                  {([0, 1, 2, 3, 4] as Step[]).slice(0, lastStep + 1).map((idx) => (
                    <button
                      key={idx}
                      type="button"
                      role="tab"
                      aria-selected={step === idx}
                      aria-label={`Step ${idx + 1} of ${lastStep + 1}`}
                      className="welcome-dot"
                      data-active={step === idx || undefined}
                      disabled={importing}
                      onClick={() => setStep(idx)}
                    />
                  ))}
                </div>
              ) : (
                <span className="welcome-footer-note">Your other browser stays just as it is.</span>
              )}
              <div className="welcome-nav-actions">
                {mode === 'welcome' && step < lastStep && (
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
