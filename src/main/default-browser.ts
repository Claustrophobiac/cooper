import { execFile, spawn } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { DefaultBrowserResult, ReleaseChannel } from '../shared/types'

const execFileAsync = promisify(execFile)

export function linuxDesktopFile(channel: ReleaseChannel): string {
  switch (channel) {
    case 'beta':
      return 'cooper-beta.desktop'
    case 'dev':
      return 'cooper-dev.desktop'
    default:
      return 'cooper.desktop'
  }
}

export interface DefaultBrowserIdentity {
  appName: string
  appId: string
  progId: string
}

export function defaultBrowserIdentity(channel: ReleaseChannel): DefaultBrowserIdentity {
  switch (channel) {
    case 'beta':
      return {
        appName: 'Cooper Beta',
        appId: 'com.cooper.browser.beta',
        progId: 'com.cooper.browser.beta.URL'
      }
    case 'dev':
      return {
        appName: 'Cooper Dev',
        appId: 'com.cooper.browser.dev',
        progId: 'com.cooper.browser.dev.URL'
      }
    default:
      return {
        appName: 'Cooper',
        appId: 'com.cooper.browser',
        progId: 'com.cooper.browser.URL'
      }
  }
}

/** Parses `reg.exe query <key> /v <valueName>` output and returns the value data or null. */
export function parseRegQueryValue(stdout: string, valueName: string): string | null {
  const escaped = valueName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`^\\s*${escaped}\\s+REG_\\w+\\s+(.+?)\\s*$`, 'im')
  const match = re.exec(stdout)
  return match ? match[1].trim() : null
}

export function windowsDefaultAppsUrls(channel: ReleaseChannel): string[] {
  const { appName } = defaultBrowserIdentity(channel)
  return [
    `ms-settings:defaultapps?registeredAppUser=${encodeURIComponent(appName)}`,
    'ms-settings:defaultapps'
  ]
}

export function macDefaultBrowserSettingsUrls(): string[] {
  return [
    'x-apple.systempreferences:com.apple.Desktop-Settings.extension',
    'x-apple.systempreferences:com.apple.preference.general'
  ]
}

/**
 * Returns `reg.exe add` argument lists that idempotently register Cooper under
 * `HKCU\Software\Clients\StartMenuInternet` and `HKCU\Software\RegisteredApplications`
 * so it appears in Windows Settings -> Default apps even after in-place updates.
 */
export function buildWindowsRegistrationArgs(channel: ReleaseChannel, execPath: string): string[][] {
  const { appName, progId } = defaultBrowserIdentity(channel)
  const startMenu = `HKCU\\Software\\Clients\\StartMenuInternet\\${appName}`
  const caps = `${startMenu}\\Capabilities`
  const progKey = `HKCU\\Software\\Classes\\${progId}`
  const icon = `"${execPath}",0`
  const openCmd = `"${execPath}" -- "%1"`
  const launchCmd = `"${execPath}"`

  const rows: string[][] = [
    ['add', progKey, '/ve', '/t', 'REG_SZ', '/d', `${appName} HTML Document`, '/f'],
    ['add', `${progKey}\\DefaultIcon`, '/ve', '/t', 'REG_SZ', '/d', icon, '/f'],
    ['add', `${progKey}\\shell\\open\\command`, '/ve', '/t', 'REG_SZ', '/d', openCmd, '/f'],
    ['add', startMenu, '/ve', '/t', 'REG_SZ', '/d', appName, '/f'],
    ['add', `${startMenu}\\DefaultIcon`, '/ve', '/t', 'REG_SZ', '/d', icon, '/f'],
    ['add', `${startMenu}\\shell\\open\\command`, '/ve', '/t', 'REG_SZ', '/d', launchCmd, '/f'],
    ['add', caps, '/v', 'ApplicationName', '/t', 'REG_SZ', '/d', appName, '/f'],
    [
      'add',
      caps,
      '/v',
      'ApplicationDescription',
      '/t',
      'REG_SZ',
      '/d',
      'A browser where every click shapes your path.',
      '/f'
    ],
    ['add', caps, '/v', 'ApplicationIcon', '/t', 'REG_SZ', '/d', icon, '/f'],
    ['add', `${caps}\\URLAssociations`, '/v', 'http', '/t', 'REG_SZ', '/d', progId, '/f'],
    ['add', `${caps}\\URLAssociations`, '/v', 'https', '/t', 'REG_SZ', '/d', progId, '/f'],
    ['add', 'HKCU\\Software\\RegisteredApplications', '/v', appName, '/t', 'REG_SZ', '/d', `Software\\Clients\\StartMenuInternet\\${appName}\\Capabilities`, '/f']
  ]
  for (const ext of ['.htm', '.html', '.shtml', '.xhtml', '.xht']) {
    rows.push(['add', `${caps}\\FileAssociations`, '/v', ext, '/t', 'REG_SZ', '/d', progId, '/f'])
  }
  return rows
}

export interface DefaultBrowserDeps {
  platform: NodeJS.Platform
  isPackaged: boolean
  channel: ReleaseChannel
  execPath: string
  isDefaultProtocolClient(protocol: string): boolean
  setAsDefaultProtocolClient(protocol: string): boolean
  openExternal(url: string): Promise<void>
  queryWindowsUserChoiceProgId?(scheme: 'http' | 'https'): Promise<string | null>
  registerWindowsBrowser?(channel: ReleaseChannel, execPath: string): Promise<void>
  queryLinuxDefaultBrowser?(): Promise<string | null>
  setLinuxDefaultBrowser?(desktopFile: string): Promise<boolean>
  openLinuxDefaultBrowserSettings?(): Promise<boolean>
}

async function defaultQueryLinuxDefaultBrowser(): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('xdg-settings', ['get', 'default-web-browser'], { timeout: 3_000 })
    const value = stdout.trim()
    return value || null
  } catch {
    return null
  }
}

async function defaultSetLinuxDefaultBrowser(desktopFile: string): Promise<boolean> {
  try {
    await execFileAsync('xdg-settings', ['set', 'default-web-browser', desktopFile], { timeout: 5_000 })
    return true
  } catch {
    return false
  }
}

async function defaultOpenLinuxDefaultBrowserSettings(): Promise<boolean> {
  const candidates: [string, string[]][] = [
    ['gnome-control-center', ['default-apps']],
    ['systemsettings', ['kcm_componentchooser']],
    ['systemsettings5', ['kcm_componentchooser']],
    ['xfce4-mime-settings', []],
    ['cinnamon-settings', ['default']]
  ]
  for (const [cmd, args] of candidates) {
    const launched = await new Promise<boolean>((resolve) => {
      try {
        const child = spawn(cmd, args, { detached: true, stdio: 'ignore' })
        child.once('error', () => resolve(false))
        child.once('spawn', () => {
          child.unref()
          resolve(true)
        })
      } catch {
        resolve(false)
      }
    })
    if (launched) return true
  }
  return false
}

function windowsRegExePath(): string {
  return join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe')
}

async function defaultQueryWindowsUserChoiceProgId(scheme: 'http' | 'https'): Promise<string | null> {
  const base = `HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\${scheme}`
  const regExe = windowsRegExePath()
  // Windows 11 24H2+ writes UserChoiceLatest\ProgId alongside legacy UserChoice.
  for (const key of [`${base}\\UserChoiceLatest\\ProgId`, `${base}\\UserChoice`]) {
    try {
      const { stdout } = await execFileAsync(regExe, ['query', key, '/v', 'ProgId'], {
        timeout: 3_000,
        windowsHide: true
      })
      const progId = parseRegQueryValue(stdout, 'ProgId')
      if (progId) return progId
    } catch {
      // Try next key.
    }
  }
  return null
}

async function defaultRegisterWindowsBrowser(channel: ReleaseChannel, execPath: string): Promise<void> {
  const regExe = windowsRegExePath()
  for (const args of buildWindowsRegistrationArgs(channel, execPath)) {
    try {
      await execFileAsync(regExe, args, { timeout: 3_000, windowsHide: true })
    } catch {
      // Best effort: NSIS installer already writes these keys on normal installs.
    }
  }
}

async function openFirstWorkingUrl(urls: readonly string[], openExternal: (url: string) => Promise<void>): Promise<boolean> {
  for (const url of urls) {
    try {
      await openExternal(url)
      return true
    } catch {
      // Try fallback URL.
    }
  }
  return false
}

/**
 * Accurately checks whether this packaged Cooper build is the OS default browser for both
 * `http` and `https`. Unpackaged dev builds always return `false`.
 */
export async function checkIsDefaultBrowser(deps: DefaultBrowserDeps): Promise<boolean> {
  if (!deps.isPackaged) return false

  if (deps.platform === 'win32') {
    const query = deps.queryWindowsUserChoiceProgId ?? defaultQueryWindowsUserChoiceProgId
    const expectedProgId = defaultBrowserIdentity(deps.channel).progId.toLowerCase()
    const [httpProgId, httpsProgId] = await Promise.all([query('http'), query('https')])
    if (httpProgId || httpsProgId) {
      return (
        httpProgId?.toLowerCase() === expectedProgId &&
        httpsProgId?.toLowerCase() === expectedProgId
      )
    }
    return deps.isDefaultProtocolClient('http') && deps.isDefaultProtocolClient('https')
  }

  if (deps.platform === 'linux') {
    const query = deps.queryLinuxDefaultBrowser ?? defaultQueryLinuxDefaultBrowser
    const current = await query()
    if (current) {
      return current.toLowerCase() === linuxDesktopFile(deps.channel).toLowerCase()
    }
    return deps.isDefaultProtocolClient('http') && deps.isDefaultProtocolClient('https')
  }

  return deps.isDefaultProtocolClient('http') && deps.isDefaultProtocolClient('https')
}

export async function openSystemDefaultBrowserSettings(deps: DefaultBrowserDeps): Promise<boolean> {
  if (deps.platform === 'darwin') {
    return openFirstWorkingUrl(macDefaultBrowserSettingsUrls(), deps.openExternal)
  }
  if (deps.platform === 'win32') {
    if (deps.isPackaged) {
      const register = deps.registerWindowsBrowser ?? defaultRegisterWindowsBrowser
      await register(deps.channel, deps.execPath)
    }
    return openFirstWorkingUrl(windowsDefaultAppsUrls(deps.channel), deps.openExternal)
  }
  if (deps.platform === 'linux') {
    const openSettings = deps.openLinuxDefaultBrowserSettings ?? defaultOpenLinuxDefaultBrowserSettings
    return openSettings()
  }
  return false
}

/**
 * Requests the OS to make Cooper the default web browser.
 *
 * - Dev builds: refuses cleanly instead of attempting to register Electron.app.
 * - macOS: requests only `http` (avoiding a competing `https` prompt; macOS switches both
 *   schemes together when the user confirms the native alert) and falls back to System Settings
 *   if Launch Services rejects the call.
 * - Windows: registers HKCU StartMenuInternet/Capabilities keys and opens Windows Default Apps
 *   straight to Cooper's page (Windows 10/11 blocks silent programmatic UserChoice writes).
 */
export async function requestSetDefaultBrowser(deps: DefaultBrowserDeps): Promise<DefaultBrowserResult> {
  if (!deps.isPackaged) {
    return { isDefaultBrowser: false, status: 'unsupported-dev' }
  }

  if (await checkIsDefaultBrowser(deps)) {
    return { isDefaultBrowser: true, status: 'default' }
  }

  if (deps.platform === 'darwin') {
    const httpDefault = deps.isDefaultProtocolClient('http')
    const requested = httpDefault
      ? deps.setAsDefaultProtocolClient('https')
      : deps.setAsDefaultProtocolClient('http')

    if (!requested) {
      const opened = await openSystemDefaultBrowserSettings(deps)
      return { isDefaultBrowser: false, status: opened ? 'opened-settings' : 'failed' }
    }

    // On macOS 12+, Launch Services shows an asynchronous confirmation sheet and returns
    // immediately. Re-check in case it completed synchronously; otherwise let the UI know
    // confirmation is pending while the main process watches for the user's choice.
    if (await checkIsDefaultBrowser(deps)) {
      return { isDefaultBrowser: true, status: 'default' }
    }
    return { isDefaultBrowser: false, status: 'prompted' }
  }

  if (deps.platform === 'win32') {
    const opened = await openSystemDefaultBrowserSettings(deps)
    return { isDefaultBrowser: false, status: opened ? 'opened-settings' : 'failed' }
  }

  if (deps.platform === 'linux') {
    const setLinux = deps.setLinuxDefaultBrowser ?? defaultSetLinuxDefaultBrowser
    await setLinux(linuxDesktopFile(deps.channel))
    if (await checkIsDefaultBrowser(deps)) {
      return { isDefaultBrowser: true, status: 'default' }
    }
    deps.setAsDefaultProtocolClient('http')
    deps.setAsDefaultProtocolClient('https')
    if (await checkIsDefaultBrowser(deps)) {
      return { isDefaultBrowser: true, status: 'default' }
    }
    const opened = await openSystemDefaultBrowserSettings(deps)
    return { isDefaultBrowser: false, status: opened ? 'opened-settings' : 'failed' }
  }

  const okHttp = deps.setAsDefaultProtocolClient('http')
  const okHttps = deps.setAsDefaultProtocolClient('https')
  const nowDefault = await checkIsDefaultBrowser(deps)
  return {
    isDefaultBrowser: nowDefault,
    status: nowDefault ? 'default' : okHttp || okHttps ? 'prompted' : 'failed'
  }
}
