import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { app, net } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { ReleaseChannel, UpdateState } from '../shared/types'
import {
  friendlyUpdateError,
  GITHUB_OWNER,
  GITHUB_REPO,
  isMacCodeSignatureAdHoc,
  pickNewestGitHubRelease,
  releasePageUrl,
  type GitHubReleaseSummary
} from './updater-logic'

export { detectReleaseChannel } from './updater-logic'

const execFileAsync = promisify(execFile)

const INITIAL_CHECK_DELAY_MS = 12_000
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000

async function detectMacManualDownloadOnly(): Promise<boolean> {
  if (process.platform !== 'darwin' || !app.isPackaged) return false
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

async function fetchGitHubReleases(): Promise<GitHubReleaseSummary[]> {
  const url = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases?per_page=20`
  const res = await net.fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': `Cooper/${app.getVersion()}`
    }
  })
  if (!res.ok) throw new Error(`GitHub API ${res.status}`)
  const data = (await res.json()) as unknown
  if (!Array.isArray(data)) return []
  return data.filter(
    (item): item is GitHubReleaseSummary =>
      !!item && typeof item === 'object' && typeof (item as GitHubReleaseSummary).tag_name === 'string'
  )
}

export interface UpdaterOptions {
  channel: ReleaseChannel
  currentVersion: string
  onChange: (state: UpdateState) => void
  onBeforeInstall: () => void
  openExternal: (url: string) => void
}

export class Updater {
  private state: UpdateState
  private readonly onChange: (state: UpdateState) => void
  private readonly onBeforeInstall: () => void
  private readonly openExternal: (url: string) => void
  private started = false
  private initialTimer: ReturnType<typeof setTimeout> | null = null
  private intervalTimer: ReturnType<typeof setInterval> | null = null
  private inFlight: Promise<UpdateState> | null = null
  private userInitiatedCheck = false
  private manualDownloadReady: Promise<boolean> | null = null

  constructor(opts: UpdaterOptions) {
    this.onChange = opts.onChange
    this.onBeforeInstall = opts.onBeforeInstall
    this.openExternal = opts.openExternal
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

    this.manualDownloadReady = detectMacManualDownloadOnly().then((manual) => {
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
    autoUpdater.autoDownload = !manualDownload
    autoUpdater.autoInstallOnAppQuit = !manualDownload
  }

  private bindEvents(): void {
    autoUpdater.on('checking-for-update', () => {
      this.setState({ status: 'checking', error: null, progress: null })
    })

    autoUpdater.on('update-available', (info) => {
      const version = info.version
      const releaseUrl = releasePageUrl(version)
      if (this.state.manualDownload) {
        this.setState({
          status: 'available',
          version,
          releaseUrl,
          progress: null,
          checkedAt: Date.now(),
          error: null
        })
      } else {
        this.setState({
          status: 'downloading',
          version,
          releaseUrl,
          progress: 0,
          checkedAt: Date.now(),
          error: null
        })
      }
    })

    autoUpdater.on('update-not-available', () => {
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
      const pct = Math.max(0, Math.min(100, Math.round(p.percent)))
      this.setState({
        status: 'downloading',
        progress: pct,
        error: null
      })
    })

    autoUpdater.on('update-downloaded', (info) => {
      this.setState({
        status: 'ready',
        version: info.version,
        releaseUrl: releasePageUrl(info.version),
        progress: 100,
        checkedAt: Date.now(),
        error: null
      })
    })

    autoUpdater.on('error', (err) => {
      // Background checks fail silently when offline; user-initiated checks surface a clear message.
      if (!this.userInitiatedCheck && this.state.status !== 'downloading') {
        this.setState({ status: 'idle', progress: null, error: null })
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
    if (this.state.status === 'ready' || this.state.status === 'downloading') return this.getState()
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

  private async runCheck(): Promise<UpdateState> {
    const manual = this.manualDownloadReady ? await this.manualDownloadReady : this.state.manualDownload
    this.configureAutoUpdater(manual)
    this.setState({ status: 'checking', error: null, progress: null })

    try {
      await autoUpdater.checkForUpdates()
      return this.getState()
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err ?? '')
      // On GitHub Releases before a dedicated Cloudflare feed is configured, a newer stable tag
      // lacks beta-mac.yml/beta.yml; fall back to the GitHub Releases API so Beta still finds updates.
      const isChannelMetadataMissing = /404|Cannot find (?:latest|beta)(?:-mac)?\.yml/i.test(raw)
      if (this.state.channel === 'beta' && isChannelMetadataMissing) {
        try {
          const releases = await fetchGitHubReleases()
          const newer = pickNewestGitHubRelease(releases, 'beta', this.state.currentVersion)
          if (newer) {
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
          return this.setState({
            status: 'up-to-date',
            version: null,
            releaseUrl: null,
            progress: null,
            checkedAt: Date.now(),
            error: null
          })
        } catch {
          // Fall through to normal error handling below.
        }
      }

      if (!this.userInitiatedCheck) {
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

  installUpdate(): void {
    if (this.state.channel === 'dev') return
    if (this.state.manualDownload && (this.state.status === 'available' || this.state.status === 'ready')) {
      this.openExternal(this.state.releaseUrl || releasePageUrl(this.state.version))
      return
    }
    if (this.state.status === 'ready') {
      this.onBeforeInstall()
      autoUpdater.quitAndInstall(false, true)
    }
  }

  dispose(): void {
    if (this.initialTimer) {
      clearTimeout(this.initialTimer)
      this.initialTimer = null
    }
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer)
      this.intervalTimer = null
    }
  }
}
