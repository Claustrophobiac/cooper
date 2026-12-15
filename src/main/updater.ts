import { execFile } from 'node:child_process'
import { createWriteStream, existsSync, promises as fsp, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import { app, net } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { ReleaseChannel, UpdateState } from '../shared/types'
import {
  friendlyUpdateError,
  GITHUB_OWNER,
  GITHUB_REPO,
  isMacCodeSignatureAdHoc,
  pickLinuxAsset,
  pickMacDmgAsset,
  pickNewestGitHubRelease,
  releasePageUrl,
  type GitHubReleaseAsset,
  type GitHubReleaseSummary
} from './updater-logic'

export { detectReleaseChannel } from './updater-logic'

const execFileAsync = promisify(execFile)

const backgroundDownload = process.platform === 'win32'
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

export interface UpdaterOptions {
  channel: ReleaseChannel
  currentVersion: string
  onChange: (state: UpdateState) => void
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
  private userInitiatedCheck = false
  private hadSuccessfulCheck = false
  private manualDownloadReady: Promise<boolean> | null = null
  private installAfterDownload = false
  private manualAsset: { version: string; name: string; url: string } | null = null
  private downloadedDmgPath: string | null = null
  private downloadedDmgVersion: string | null = null
  private downloadAbort: AbortController | null = null

  constructor(opts: UpdaterOptions) {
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
    autoUpdater.autoDownload = backgroundDownload
    autoUpdater.autoInstallOnAppQuit = !manualDownload
  }

  private scheduleOfflineRetry(): void {
    if (this.hadSuccessfulCheck || this.retryTimer || !this.started) return
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      if (!this.hadSuccessfulCheck) void this.checkForUpdates({ userInitiated: false })
    }, OFFLINE_RETRY_DELAY_MS)
    this.retryTimer.unref?.()
  }

  private bindEvents(): void {
    autoUpdater.on('checking-for-update', () => {
      // Avoid flickering an already-visible Update pill during quiet background checks.
      const hasPending = this.state.status === 'available' || this.state.status === 'ready'
      if (!this.userInitiatedCheck && hasPending) return
      this.setState({ status: 'checking', error: null, progress: null })
    })

    autoUpdater.on('update-available', (info) => {
      this.hadSuccessfulCheck = true
      const version = info.version
      const releaseUrl = releasePageUrl(version)
      if (this.state.status === 'ready' && this.state.version === version) {
        this.setState({ checkedAt: Date.now(), error: null })
        return
      }
      if (this.state.version !== version) {
        this.manualAsset = null
        this.downloadedDmgPath = null
        this.downloadedDmgVersion = null
      }
      this.setState({
        status: backgroundDownload ? 'downloading' : 'available',
        manualDownload: backgroundDownload ? false : this.state.manualDownload,
        version,
        releaseUrl,
        progress: null,
        checkedAt: Date.now(),
        error: null
      })
    })

    autoUpdater.on('update-not-available', () => {
      this.hadSuccessfulCheck = true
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
      if (backgroundDownload) return
      const pct = Math.max(0, Math.min(100, Math.round(p.percent)))
      if (this.state.status === 'downloading' && this.state.progress === pct) return
      this.setState({
        status: 'downloading',
        progress: pct,
        error: null
      })
    })

    autoUpdater.on('update-downloaded', (info) => {
      this.hadSuccessfulCheck = true
      const shouldInstall = this.installAfterDownload
      this.installAfterDownload = false
      this.setState({
        status: 'ready',
        version: info.version,
        releaseUrl: releasePageUrl(info.version),
        progress: 100,
        checkedAt: Date.now(),
        error: null
      })
      if (shouldInstall) {
        this.performQuitAndInstall()
      }
    })

    autoUpdater.on('error', (err) => {
      const wasDownloading = this.state.status === 'downloading'
      this.installAfterDownload = false
      // Background checks fail silently when offline; user-initiated checks and downloads surface a clear message.
      if (!this.userInitiatedCheck && !wasDownloading) {
        const hasPending = this.state.status === 'available' || this.state.status === 'ready'
        if (!hasPending) {
          this.setState({ status: 'idle', progress: null, error: null })
          this.scheduleOfflineRetry()
        }
        return
      }
      this.setState({
        status: 'error',
        progress: null,
        checkedAt: Date.now(),
        error: friendlyUpdateError(err)
      })
    })
  }

  async checkForUpdates(opts: { userInitiated?: boolean } = {}): Promise<UpdateState> {
    if (this.state.channel === 'dev') return this.getState()
    if (this.state.status === 'downloading' || this.state.status === 'installing') return this.getState()
    if (backgroundDownload && this.state.status === 'ready') return this.getState()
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
    this.hadSuccessfulCheck = true
    const newer = pickNewestGitHubRelease(releases, channel, this.state.currentVersion)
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
    const hadPending = this.state.status === 'available' || this.state.status === 'ready'
    if (this.userInitiatedCheck || !hadPending) {
      this.setState({ status: 'checking', error: null, progress: null })
    }

    try {
      // On Linux outside AppImage/deb/rpm, electron-updater's AppImageUpdater.isUpdaterActive()
      // returns false and resolves checkForUpdates() to null without emitting events.
      if (manual && process.platform === 'linux' && (this.state.channel === 'beta' || this.state.channel === 'stable')) {
        return await this.checkViaGitHubReleases(this.state.channel)
      }
      const result = await autoUpdater.checkForUpdates()
      // The download outlives the check. Its errors are also emitted by electron-updater.
      void result?.downloadPromise?.catch((err) => this.downloadFailed(err))
      return this.getState()
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err ?? '')
      // Fall back to the GitHub Releases API when update yml metadata is missing or on manual-update builds.
      const isChannelMetadataMissing = /404|Cannot find (?:latest|beta)(?:-mac|-linux(?:-arm64)?)?\.yml/i.test(raw)
      if ((isChannelMetadataMissing || manual) && (this.state.channel === 'beta' || this.state.channel === 'stable')) {
        try {
          return await this.checkViaGitHubReleases(this.state.channel)
        } catch {
          // Fall through to normal error handling below.
        }
      }

      if (!this.userInitiatedCheck) {
        if (hadPending) return this.getState()
        this.scheduleOfflineRetry()
        return this.setState({ status: 'idle', progress: null, error: null })
      }
      return this.setState({
        status: 'error',
        progress: null,
        checkedAt: Date.now(),
        error: friendlyUpdateError(err)
      })
    }
  }

  private performQuitAndInstall(): void {
    if (this.state.status === 'installing') return
    this.setState({ status: 'installing', progress: 100, error: null })
    this.onBeforeInstall()
    autoUpdater.quitAndInstall(backgroundDownload, true)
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

    // Re-open already downloaded installer if it is still on disk.
    if (
      this.downloadedDmgPath &&
      this.downloadedDmgVersion === version &&
      existsSync(this.downloadedDmgPath)
    ) {
      this.setState({ status: 'ready', progress: 100, error: null })
      await this.openPath(this.downloadedDmgPath)
      return
    }

    this.setState({ status: 'downloading', progress: 0, error: null })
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
    const partPath = `${destPath}.part`

    try {
      const res = await net.fetch(asset.url, {
        headers: { 'User-Agent': `Cooper/${app.getVersion()}` },
        signal: controller.signal
      })
      if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`)

      const total = Number(res.headers.get('content-length') || 0)
      let received = 0
      let lastPct = 0

      await fsp.mkdir(this.downloadsDir(), { recursive: true })
      const out = createWriteStream(partPath)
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

      await fsp.rename(partPath, destPath)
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

  installUpdate(): void {
    if (this.state.channel === 'dev') return
    if (this.state.status === 'downloading' || this.state.status === 'installing') return

    if (this.state.manualDownload) {
      if (this.state.status === 'available' || this.state.status === 'ready' || (this.state.status === 'error' && this.state.version)) {
        void this.downloadManualInstaller()
      }
      return
    }

    if (this.state.status === 'ready') {
      this.performQuitAndInstall()
      return
    }

    if (this.state.status === 'available' || (this.state.status === 'error' && this.state.version)) {
      // Retrying an automatic download must never restart the browser.
      this.installAfterDownload = !backgroundDownload
      this.setState({ status: 'downloading', progress: null, error: null })
      void autoUpdater.downloadUpdate().catch((err) => this.downloadFailed(err))
    }
  }

  private downloadFailed(err: unknown): void {
    if (this.state.status !== 'downloading') return
    this.installAfterDownload = false
    this.setState({
      status: 'error',
      progress: null,
      checkedAt: Date.now(),
      error: friendlyUpdateError(err)
    })
  }

  dispose(): void {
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
