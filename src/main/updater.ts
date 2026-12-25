import { execFile } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, promises as fsp, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import { app, autoUpdater as nativeUpdater, net } from 'electron'
import { autoUpdater, type UpdateInfo } from 'electron-updater'
import type { ReleaseChannel, UpdateState } from '../shared/types'
import {
  compareSemver,
  friendlyUpdateError,
  GITHUB_OWNER,
  GITHUB_REPO,
  isMacCodeSignatureAdHoc,
  isSignedManifest,
  manifestChecksum,
  pickLinuxAsset,
  pickMacDmgAsset,
  pickNewestGitHubRelease,
  releasePageUrl,
  updateManifestUrl,
  type GitHubReleaseAsset,
  type GitHubReleaseSummary
} from './updater-logic'
import updateKeys from './update-keys.json'

export { detectReleaseChannel } from './updater-logic'

const execFileAsync = promisify(execFile)

const CRITICAL_DELAY_MS = 48 * 60 * 60 * 1000
const INITIAL_CHECK_DELAY_MS = 12_000
const OFFLINE_RETRY_DELAY_MS = 60_000
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000
const STALE_CHECK_MS = 30 * 60 * 1000

function detectLinuxPackageType(): 'deb' | 'rpm' | 'pacman' | null {
  if (process.platform !== 'linux' || !process.resourcesPath) return null
  const identity = join(process.resourcesPath, 'package-type')
  if (!existsSync(identity)) return null
  try {
    const raw = readFileSync(identity, 'utf8').trim()
    if (raw === 'deb' || raw === 'rpm' || raw === 'pacman') return raw
  } catch {
    // Ignore unreadable package-type marker.
  }
  return null
}

async function detectManualDownloadOnly(): Promise<boolean> {
  if (!app.isPackaged) return false
  if (process.platform === 'linux') {
    if (process.env.APPIMAGE) return false
    if (detectLinuxPackageType()) return false
    return true
  }
  if (process.platform !== 'darwin') return false
  // process.execPath is .../Cooper.app/Contents/MacOS/Cooper
  const marker = '.app/Contents/MacOS/'
  const idx = process.execPath.indexOf(marker)
  if (idx === -1) return true
  const bundlePath = process.execPath.slice(0, idx + 4)
  try {
    const { stdout, stderr } = await execFileAsync('codesign', ['-dv', '--verbose=2', bundlePath], {
      timeout: 5_000
    })
    return isMacCodeSignatureAdHoc(`${stdout}\n${stderr}`)
  } catch (err) {
    const stderr = (err as { stderr?: string })?.stderr ?? ''
    return isMacCodeSignatureAdHoc(stderr)
  }
}

function githubHeaders(): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    'User-Agent': `Cooper/${app.getVersion()}`
  }
}

function parseReleaseAssets(raw: unknown): GitHubReleaseAsset[] | undefined {
  if (!Array.isArray(raw)) return undefined
  return raw.filter(
    (a): a is GitHubReleaseAsset =>
      !!a &&
      typeof a === 'object' &&
      typeof (a as GitHubReleaseAsset).name === 'string' &&
      typeof (a as GitHubReleaseAsset).browser_download_url === 'string'
  )
}

async function fetchGitHubReleases(): Promise<GitHubReleaseSummary[]> {
  const url = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases?per_page=20`
  const res = await net.fetch(url, { headers: githubHeaders() })
  if (!res.ok) throw new Error(`GitHub API ${res.status}`)
  const data = (await res.json()) as unknown
  if (!Array.isArray(data)) return []
  return data
    .filter(
      (item): item is GitHubReleaseSummary =>
        !!item && typeof item === 'object' && typeof (item as GitHubReleaseSummary).tag_name === 'string'
    )
    .map((item) => ({
      tag_name: item.tag_name,
      prerelease: Boolean(item.prerelease),
      draft: Boolean(item.draft),
      html_url: item.html_url,
      name: item.name,
      assets: parseReleaseAssets((item as { assets?: unknown }).assets)
    }))
}

async function fetchGitHubReleaseByVersion(version: string): Promise<GitHubReleaseSummary | null> {
  const tag = version.startsWith('v') ? version : `v${version}`
  const url = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/tags/${encodeURIComponent(tag)}`
  const res = await net.fetch(url, { headers: githubHeaders() })
  if (!res.ok) return null
  const item = (await res.json()) as Partial<GitHubReleaseSummary> | null
  if (!item || typeof item.tag_name !== 'string') return null
  return {
    tag_name: item.tag_name,
    prerelease: Boolean(item.prerelease),
    draft: Boolean(item.draft),
    html_url: item.html_url || releasePageUrl(version),
    assets: parseReleaseAssets((item as { assets?: unknown }).assets)
  }
}

const UNVERIFIED = 'The update could not be verified, so it was not opened. Try again later.'

/** The release's list of installers and checksums, once its signature is checked. */
async function fetchManifest(version: string, signal: AbortSignal): Promise<string> {
  const url = updateManifestUrl(version, process.platform, process.arch)
  const get = async (address: string) => {
    const res = await net.fetch(address, { headers: { 'User-Agent': githubHeaders()['User-Agent'] }, signal })
    if (!res.ok) throw new Error(UNVERIFIED)
    return res.text()
  }
  const manifest = await get(url)
  // Builds made without an update key can only compare checksums.
  if (updateKeys.length && !isSignedManifest(manifest, await get(`${url}.sig`), version, updateKeys)) throw new Error(UNVERIFIED)
  return manifest
}

async function fetchChecksum(version: string, name: string, signal: AbortSignal): Promise<string> {
  const checksum = manifestChecksum(await fetchManifest(version, signal), name)
  if (!checksum) throw new Error(UNVERIFIED)
  return checksum
}

/** electron-updater checks the installer against the list it was given. This checks that list. */
async function verifyOffer(info: UpdateInfo): Promise<void> {
  const manifest = await fetchManifest(info.version, AbortSignal.timeout(30_000))
  const listed = info.files?.length && info.files.every(file => file.sha512 && manifestChecksum(manifest, file.url) === file.sha512)
  // Cooper has no web installer, whose extra package wouldn't be covered here.
  if (!listed || 'packages' in info) throw new Error(UNVERIFIED)
}

async function fileChecksum(path: string): Promise<string> {
  const hash = createHash('sha512')
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
  return hash.digest('base64')
}

export interface UpdaterOptions {
  channel: ReleaseChannel
  currentVersion: string
  onChange: (state: UpdateState) => void
  criticalFirstSeen?: (version: string) => number
  onBeforeInstall: () => void
  openExternal: (url: string) => void
  openPath: (filePath: string) => Promise<string> | void
  downloadsDir: () => string
}

export class Updater {
  private state: UpdateState
  private readonly onChange: (state: UpdateState) => void
  private readonly onBeforeInstall: () => void
  private readonly openExternal: (url: string) => void
  private readonly openPath: (filePath: string) => Promise<string> | void
  private readonly downloadsDir: () => string
  private started = false
  private initialTimer: ReturnType<typeof setTimeout> | null = null
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private intervalTimer: ReturnType<typeof setInterval> | null = null
  private inFlight: Promise<UpdateState> | null = null
  private restartVersion: string | null = null
  private restartTimer: ReturnType<typeof setTimeout> | null = null
  private macReady: (() => void) | null = null
  private userInitiatedCheck = false
  private hadSuccessfulCheck = false
  private manualDownloadReady: Promise<boolean> | null = null
  private nativeUnavailable = false
  private automatic = true
  private failures = 0
  private readonly criticalFirstSeen?: UpdaterOptions['criticalFirstSeen']
  private pendingCritical: { version: string; since: number } | null = null
  private reminderTimer: ReturnType<typeof setTimeout> | null = null
  private manualAsset: { version: string; name: string; url: string } | null = null
  private downloadedDmgPath: string | null = null
  private downloadedDmgVersion: string | null = null
  private downloadedChecksum = ''
  /** What electron-updater would download now. */
  private offered: UpdateInfo | null = null
  private downloadAbort: AbortController | null = null

  constructor(opts: UpdaterOptions) {
    this.criticalFirstSeen = opts.criticalFirstSeen
    this.onChange = opts.onChange
    this.onBeforeInstall = opts.onBeforeInstall
    this.openExternal = opts.openExternal
    this.openPath = opts.openPath
    this.downloadsDir = opts.downloadsDir
    this.state = {
      channel: opts.channel,
      currentVersion: opts.currentVersion,
      status: opts.channel === 'dev' ? 'disabled' : 'idle',
      version: null,
      progress: null,
      releaseUrl: null,
      manualDownload: false,
      checkedAt: null,
      error: null
    }
  }

  getState(): UpdateState {
    return { ...this.state }
  }

  private setState(patch: Partial<UpdateState>): UpdateState {
    this.state = { ...this.state, ...patch }
    this.onChange(this.getState())
    return this.getState()
  }

  start(): void {
    if (this.started || this.state.channel === 'dev') return
    this.started = true

    this.manualDownloadReady = detectManualDownloadOnly().then((manual) => {
      this.nativeUnavailable = manual
      if (manual !== this.state.manualDownload) {
        this.setState({ manualDownload: manual })
      }
      this.configureAutoUpdater(manual)
      return manual
    })

    autoUpdater.logger = null
    this.configureAutoUpdater(this.state.manualDownload)
    this.bindEvents()

    this.initialTimer = setTimeout(() => {
      this.initialTimer = null
      void this.checkForUpdates({ userInitiated: false })
    }, INITIAL_CHECK_DELAY_MS)
    this.initialTimer.unref?.()

    this.intervalTimer = setInterval(() => {
      void this.checkForUpdates({ userInitiated: false })
    }, CHECK_INTERVAL_MS)
    this.intervalTimer.unref?.()
  }

  private configureAutoUpdater(manualDownload: boolean): void {
    const isBeta = this.state.channel === 'beta'
    autoUpdater.channel = isBeta ? 'beta' : 'latest'
    autoUpdater.allowPrerelease = isBeta
    autoUpdater.allowDowngrade = false
    // Choose the download after comparing against the already staged version.
    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = this.automatic && !manualDownload
  }

  setAutomatic(enabled: boolean): void {
    if (enabled === this.automatic) return
    this.automatic = enabled
    if (!this.started) return
    this.configureAutoUpdater(this.state.manualDownload)
    if (enabled && !this.state.manualDownload && (this.state.status === 'available' || this.state.status === 'ready')) {
      // Re-stage from cache so the native installer registers its quit handler.
      this.download(true)
    }
  }

  private scheduleReminder(version?: string): void {
    if (this.reminderTimer) clearTimeout(this.reminderTimer)
    this.state.criticalReminder = false
    if (!version) {
      this.pendingCritical = null
      return
    }
    if (this.pendingCritical?.version !== version) {
      this.pendingCritical = { version, since: this.criticalFirstSeen?.(version) ?? Date.now() }
    }
    const delay = this.pendingCritical.since + CRITICAL_DELAY_MS - Date.now()
    if (delay <= 0) {
      this.state.criticalReminder = true
      return
    }
    this.reminderTimer = setTimeout(() => this.setState({ criticalReminder: true }), Math.min(delay, CRITICAL_DELAY_MS))
    this.reminderTimer.unref?.()
  }

  private succeeded(): void {
    this.hadSuccessfulCheck = true
    this.failures = 0
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = null
  }

  retryWhenOnline(): void {
    if (!this.retryTimer) return
    clearTimeout(this.retryTimer)
    this.retryTimer = null
    void this.checkForUpdates()
  }

  private scheduleOfflineRetry(): void {
    if (this.retryTimer || !this.started) return
    const delay = Math.min(CHECK_INTERVAL_MS, OFFLINE_RETRY_DELAY_MS * 2 ** this.failures++)
    this.retryTimer = setTimeout(() => this.retryWhenOnline(), delay)
    this.retryTimer.unref?.()
  }

  private bindEvents(): void {
    autoUpdater.on('update-available', (info) => {
      this.offered = info
      const version = info.version
      const releaseUrl = releasePageUrl(version)
      if (!this.started || this.state.status === 'installing') return
      const ready = this.state.status === 'ready' ? this.state.version : this.restartVersion
      if (!ready || compareSemver(version, ready) >= 0) {
        this.scheduleReminder((info as { cooperCritical?: boolean }).cooperCritical === true ? version : undefined)
      }
      if (ready && compareSemver(version, ready) <= 0) {
        this.succeeded()
        this.setState({ checkedAt: Date.now(), error: null })
        return
      }
      if (this.state.version !== version) {
        this.manualAsset = null
        this.downloadedDmgPath = null
        this.downloadedDmgVersion = null
      }
      const manualDownload = this.nativeUnavailable
      const backgroundDownload = this.automatic && !manualDownload && !this.restartVersion
      if (!backgroundDownload) this.succeeded()
      this.setState({
        status: backgroundDownload || this.restartVersion ? 'downloading' : 'available',
        backgroundDownload,
        manualDownload,
        version,
        releaseUrl,
        progress: null,
        checkedAt: Date.now(),
        error: null
      })
    })

    autoUpdater.on('update-not-available', () => {
      if (!this.started || this.state.status === 'installing') return
      this.succeeded()
      this.cancelRestart()
      this.scheduleReminder()
      this.manualAsset = null
      this.downloadedDmgPath = null
      this.downloadedDmgVersion = null
      this.setState({
        status: 'up-to-date',
        version: null,
        progress: null,
        releaseUrl: null,
        checkedAt: Date.now(),
        error: null
      })
    })

    autoUpdater.on('download-progress', (p) => {
      if (this.state.status !== 'downloading' || this.state.backgroundDownload) return
      const pct = Math.max(0, Math.min(100, Math.round(p.percent)))
      if (this.state.progress === pct) return
      this.setState({
        status: 'downloading',
        progress: pct,
        error: null
      })
    })

    autoUpdater.on('update-downloaded', (info) => {
      if (!this.started || this.state.status !== 'downloading' || info.version !== this.state.version) return
      const ready = () => {
        this.macReady = null
        this.succeeded()
        this.setState({
          status: 'ready',
          version: info.version,
          releaseUrl: releasePageUrl(info.version),
          progress: 100,
          checkedAt: Date.now(),
          error: null
        })
        if (this.restartVersion) this.performQuitAndInstall()
      }
      // MacUpdater emits before Squirrel has staged the ZIP. Its previous
      // installer can still be active until the native event arrives.
      if (process.platform === 'darwin' && autoUpdater.autoInstallOnAppQuit) {
        this.macReady = ready
        nativeUpdater.once('update-downloaded', ready)
      } else {
        ready()
      }
    })

    autoUpdater.on('error', (err) => {
      // Check failures are handled by runCheck, including metadata fallback.
      if (this.inFlight && ['ready', 'checking', 'installing'].includes(this.state.status)) return
      this.downloadFailed(err)
    })
  }

  async checkForUpdates(opts: { userInitiated?: boolean } = {}): Promise<UpdateState> {
    if (!this.started || this.state.channel === 'dev') return this.getState()
    if (this.state.status === 'downloading' || this.state.status === 'installing') return this.getState()
    if (this.inFlight) {
      if (opts.userInitiated) this.userInitiatedCheck = true
      return this.inFlight
    }

    this.userInitiatedCheck = Boolean(opts.userInitiated)
    this.inFlight = this.runCheck().finally(() => {
      this.inFlight = null
      this.userInitiatedCheck = false
    })
    return this.inFlight
  }

  async checkIfStale(maxAgeMs = STALE_CHECK_MS): Promise<UpdateState> {
    if (this.state.channel === 'dev') return this.getState()
    if (
      this.state.status === 'checking' ||
      this.state.status === 'downloading' ||
      this.state.status === 'installing'
    ) {
      return this.getState()
    }
    if (this.hadSuccessfulCheck && this.state.checkedAt && Date.now() - this.state.checkedAt < maxAgeMs) {
      return this.getState()
    }
    return this.checkForUpdates({ userInitiated: false })
  }

  private async checkViaGitHubReleases(channel: 'stable' | 'beta'): Promise<UpdateState> {
    const releases = await fetchGitHubReleases()
    this.succeeded()
    const newer = pickNewestGitHubRelease(releases, channel, this.state.currentVersion)
    const release = releases.find((r) => r.tag_name.replace(/^v/i, '') === newer?.version)
    this.scheduleReminder(release?.name?.startsWith('[Security]') ? newer?.version : undefined)
    if (newer) {
      if (process.platform === 'darwin') {
        const matchingRelease = releases.find((r) => r.tag_name.replace(/^v/i, '') === newer.version)
        const dmg = pickMacDmgAsset(matchingRelease?.assets, process.arch)
        this.manualAsset = dmg ? { version: newer.version, ...dmg } : null
      } else if (process.platform === 'linux') {
        const matchingRelease = releases.find((r) => r.tag_name.replace(/^v/i, '') === newer.version)
        const pkg = detectLinuxPackageType()
        const preferred = pkg === 'deb' || pkg === 'rpm' ? pkg : 'AppImage'
        const asset = pickLinuxAsset(matchingRelease?.assets, process.arch, preferred)
        this.manualAsset = asset ? { version: newer.version, ...asset } : null
      }
      if (this.state.status === 'ready' && this.state.version === newer.version) {
        return this.setState({
          releaseUrl: newer.releaseUrl,
          manualDownload: true,
          checkedAt: Date.now(),
          error: null
        })
      }
      if (this.state.version !== newer.version) {
        this.downloadedDmgPath = null
        this.downloadedDmgVersion = null
      }
      return this.setState({
        status: 'available',
        backgroundDownload: false,
        version: newer.version,
        releaseUrl: newer.releaseUrl,
        manualDownload: true,
        progress: null,
        checkedAt: Date.now(),
        error: null
      })
    }
    this.manualAsset = null
    this.downloadedDmgPath = null
    this.downloadedDmgVersion = null
    return this.setState({
      status: 'up-to-date',
      version: null,
      releaseUrl: null,
      progress: null,
      checkedAt: Date.now(),
      error: null
    })
  }

  private async runCheck(): Promise<UpdateState> {
    const manual = this.manualDownloadReady ? await this.manualDownloadReady : this.state.manualDownload
    this.configureAutoUpdater(manual)
    const hadPending = !!this.restartVersion || this.state.status === 'available' || this.state.status === 'ready'
    if (!hadPending) {
      this.setState({ status: 'checking', error: null, progress: null })
    }

    try {
      // On Linux outside AppImage/deb/rpm, electron-updater's AppImageUpdater.isUpdaterActive()
      // returns false and resolves checkForUpdates() to null without emitting events.
      if (manual && process.platform === 'linux' && (this.state.channel === 'beta' || this.state.channel === 'stable')) {
        return await this.checkViaGitHubReleases(this.state.channel)
      }
      const result = await autoUpdater.checkForUpdates()
      if (this.started && this.state.status === 'downloading') {
        void (result?.downloadPromise ?? this.startDownload()).catch((err) => this.downloadFailed(err))
      }
      return this.getState()
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err ?? '')
      // Fall back to the GitHub Releases API when update yml metadata is missing or on manual-update builds.
      const isChannelMetadataMissing = /404|Cannot find (?:latest|beta)(?:-mac|-linux(?:-arm64)?)?\.yml/i.test(raw)
      if (this.restartVersion || this.state.status === 'installing') return this.getState()
      if (this.state.status === 'ready') {
        this.scheduleOfflineRetry()
        return this.getState()
      }
      if ((isChannelMetadataMissing || manual) && (this.state.channel === 'beta' || this.state.channel === 'stable')) {
        try {
          return await this.checkViaGitHubReleases(this.state.channel)
        } catch {
          // Fall through to normal error handling below.
        }
      }

      this.scheduleOfflineRetry()
      if (!this.userInitiatedCheck && this.failures < 3) {
        if (hadPending) return this.getState()
        return this.setState({ status: 'idle', progress: null, error: null })
      }
      return this.setState({
        status: 'error',
        backgroundDownload: true,
        progress: null,
        checkedAt: Date.now(),
        error: friendlyUpdateError(err)
      })
    }
  }

  private cancelRestart(): void {
    if (this.restartTimer) clearTimeout(this.restartTimer)
    this.restartTimer = null
    this.restartVersion = null
  }

  private async restartWithLatest(version: string): Promise<void> {
    this.restartVersion = version
    this.setState({ status: 'checking', backgroundDownload: false, progress: null })
    // Bound the metadata lookup only. Once a replacement starts downloading,
    // the previous installer may no longer be available.
    const timeout = new Promise<void>(resolve => {
      this.restartTimer = setTimeout(resolve, 5000)
    })
    await Promise.race([this.checkForUpdates({ userInitiated: true }), timeout])
    if (this.restartTimer) clearTimeout(this.restartTimer)
    this.restartTimer = null
    if (this.started && this.restartVersion && this.state.status === 'checking') {
      this.performQuitAndInstall()
    }
  }

  private performQuitAndInstall(): void {
    this.cancelRestart()
    if (this.state.status === 'installing') return
    this.setState({ status: 'installing', progress: 100, error: null })
    this.onBeforeInstall()
    try {
      autoUpdater.quitAndInstall(process.platform === 'win32', true)
    } catch (err) {
      this.downloadFailed(err)
    }
  }

  private async resolveManualAsset(version: string): Promise<{ name: string; url: string } | null> {
    if (process.platform !== 'darwin' && process.platform !== 'linux') return null
    if (this.manualAsset && this.manualAsset.version === version) {
      return { name: this.manualAsset.name, url: this.manualAsset.url }
    }
    try {
      const release = await fetchGitHubReleaseByVersion(version)
      const picked =
        process.platform === 'darwin'
          ? pickMacDmgAsset(release?.assets, process.arch)
          : pickLinuxAsset(
              release?.assets,
              process.arch,
              (() => {
                const pkg = detectLinuxPackageType()
                return pkg === 'deb' || pkg === 'rpm' ? pkg : 'AppImage'
              })()
            )
      if (picked) {
        this.manualAsset = { version, ...picked }
        return picked
      }
    } catch {
      // Fall back to release page when asset lookup fails.
    }
    return null
  }

  private async downloadManualInstaller(): Promise<void> {
    const version = this.state.version
    if (!version) {
      this.openExternal(this.state.releaseUrl || releasePageUrl(null))
      return
    }

    this.setState({ status: 'downloading', progress: 0, error: null })
    // Re-open already downloaded installer if it is still on disk and unchanged.
    if (
      this.downloadedDmgPath &&
      this.downloadedDmgVersion === version &&
      existsSync(this.downloadedDmgPath) &&
      (await fileChecksum(this.downloadedDmgPath).catch(() => '')) === this.downloadedChecksum
    ) {
      this.setState({ status: 'ready', progress: 100, error: null })
      await this.openPath(this.downloadedDmgPath)
      return
    }

    const asset = await this.resolveManualAsset(version)
    if (!asset) {
      this.setState({ status: 'available', progress: null, error: null })
      this.openExternal(this.state.releaseUrl || releasePageUrl(version))
      return
    }

    const controller = new AbortController()
    this.downloadAbort = controller
    const safeName = basename(asset.name).replace(/[/\\]/g, '_')
    const destPath = join(this.downloadsDir(), safeName)
    const partPath = `${destPath}.${randomBytes(8).toString('hex')}.part`

    try {
      const checksum = await fetchChecksum(version, asset.name, controller.signal)
      const res = await net.fetch(asset.url, {
        headers: { 'User-Agent': `Cooper/${app.getVersion()}` },
        credentials: 'omit',
        signal: controller.signal
      })
      if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`)

      const total = Number(res.headers.get('content-length') || 0)
      let received = 0
      let lastPct = 0

      await fsp.mkdir(this.downloadsDir(), { recursive: true })
      // Sweep stale .part files left behind ONLY by Cooper's own crashed manual update downloads
      // (never touching partial downloads from other apps such as Firefox).
      const staleCutoff = Date.now() - 60 * 60 * 1000
      const cooperPartRe = /^Cooper(?:-[A-Za-z0-9._-]+)*\.[0-9a-f]{16}\.part$/i
      for (const name of await fsp.readdir(this.downloadsDir()).catch(() => [])) {
        if (!cooperPartRe.test(name)) continue
        const full = join(this.downloadsDir(), name)
        const st = await fsp.lstat(full).catch(() => null)
        if (st && st.isFile() && st.mtimeMs < staleCutoff) {
          await fsp.unlink(full).catch(() => {})
        }
      }
      const out = createWriteStream(partPath, { flags: 'wx', mode: 0o600 })
      const reader = res.body.getReader()

      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          if (!value) continue
          received += value.byteLength
          if (!out.write(value)) {
            await new Promise<void>((resolve, reject) => {
              out.once('drain', resolve)
              out.once('error', reject)
            })
          }
          if (total > 0) {
            const pct = Math.max(1, Math.min(99, Math.round((received / total) * 100)))
            if (pct !== lastPct) {
              lastPct = pct
              this.setState({ status: 'downloading', progress: pct, error: null })
            }
          }
        }
        await new Promise<void>((resolve, reject) => {
          out.end(() => resolve())
          out.once('error', reject)
        })
      } catch (err) {
        out.destroy()
        throw err
      }

      if (await fileChecksum(partPath) !== checksum) throw new Error(UNVERIFIED)
      try {
        const st = await fsp.lstat(destPath)
        if (st.isSymbolicLink()) await fsp.unlink(destPath)
      } catch {
        /* destination does not exist yet */
      }
      await fsp.rename(partPath, destPath)
      if (await fileChecksum(destPath) !== checksum) {
        await fsp.unlink(destPath).catch(() => {})
        throw new Error(UNVERIFIED)
      }
      this.downloadedChecksum = checksum
      if (process.platform === 'linux' && /\.AppImage$/i.test(destPath)) {
        await fsp.chmod(destPath, 0o755).catch(() => {})
      }
      this.downloadedDmgPath = destPath
      this.downloadedDmgVersion = version
      this.setState({
        status: 'ready',
        progress: 100,
        checkedAt: Date.now(),
        error: null
      })
      await this.openPath(destPath)
    } catch (err) {
      await fsp.unlink(partPath).catch(() => {})
      if (controller.signal.aborted) return
      this.setState({
        status: 'error',
        progress: null,
        checkedAt: Date.now(),
        error: friendlyUpdateError(err)
      })
    } finally {
      if (this.downloadAbort === controller) this.downloadAbort = null
    }
  }

  async installUpdate(): Promise<void> {
    if (this.state.channel === 'dev') return
    if (this.state.status === 'downloading' || this.state.status === 'installing') return

    if (this.state.manualDownload) {
      if (this.state.status === 'available' || this.state.status === 'ready' || (this.state.status === 'error' && this.state.version)) {
        void this.downloadManualInstaller()
      }
      return
    }

    if (this.state.status === 'ready' && this.state.version) {
      return this.restartWithLatest(this.state.version)
    }

    if (this.state.status === 'available' || (this.state.status === 'error' && this.state.version)) {
      this.download(false)
    }
  }

  private download(backgroundDownload: boolean): void {
    this.setState({ status: 'downloading', backgroundDownload, progress: null, error: null })
    void this.startDownload().catch((err) => this.downloadFailed(err))
  }

  /** Nothing is downloaded, and so nothing can be installed, until the update's signature is checked. */
  private async startDownload(): Promise<void> {
    const info = this.offered
    if (updateKeys.length) {
      if (!info) throw new Error(UNVERIFIED)
      await verifyOffer(info)
      if (!this.started || this.state.status !== 'downloading' || this.offered !== info) return
    }
    await autoUpdater.downloadUpdate()
  }

  private downloadFailed(err: unknown): void {
    this.cancelRestart()
    if (this.macReady) nativeUpdater.off('update-downloaded', this.macReady)
    this.macReady = null
    if (!this.started || !['downloading', 'ready', 'installing'].includes(this.state.status)) return
    if (this.state.status === 'installing') {
      this.setState({ status: 'error', backgroundDownload: false, progress: null, error: friendlyUpdateError(err) })
      return
    }
    if (this.state.backgroundDownload && this.automatic) {
      this.scheduleOfflineRetry()
      if (this.failures < 3) {
        this.setState({ status: 'idle', progress: null, error: null })
        return
      }
    }
    this.setState({
      status: 'error',
      progress: null,
      checkedAt: Date.now(),
      error: friendlyUpdateError(err)
    })
  }

  dispose(switchingBuild = false): void {
    if (switchingBuild) autoUpdater.autoInstallOnAppQuit = false
    this.started = false
    this.cancelRestart()
    if (this.macReady) nativeUpdater.off('update-downloaded', this.macReady)
    this.macReady = null
    if (this.reminderTimer) clearTimeout(this.reminderTimer)
    if (this.initialTimer) {
      clearTimeout(this.initialTimer)
      this.initialTimer = null
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer)
      this.retryTimer = null
    }
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer)
      this.intervalTimer = null
    }
    if (this.downloadAbort) {
      this.downloadAbort.abort()
      this.downloadAbort = null
    }
  }
}
