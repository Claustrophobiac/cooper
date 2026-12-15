import { describe, expect, it, vi } from 'vitest'
import {
  buildWindowsRegistrationArgs,
  checkIsDefaultBrowser,
  defaultBrowserIdentity,
  linuxDesktopFile,
  macDefaultBrowserSettingsUrls,
  openSystemDefaultBrowserSettings,
  parseRegQueryValue,
  requestSetDefaultBrowser,
  windowsDefaultAppsUrls,
  type DefaultBrowserDeps
} from './default-browser'

function makeDeps(overrides: Partial<DefaultBrowserDeps> = {}): DefaultBrowserDeps {
  return {
    platform: 'darwin',
    isPackaged: true,
    channel: 'stable',
    execPath: '/Applications/Cooper.app/Contents/MacOS/Cooper',
    isDefaultProtocolClient: () => false,
    setAsDefaultProtocolClient: () => true,
    openExternal: vi.fn().mockResolvedValue(undefined),
    ...overrides
  }
}

describe('defaultBrowserIdentity', () => {
  it('uses distinct names and ProgIds for stable and beta channels', () => {
    expect(defaultBrowserIdentity('stable')).toEqual({
      appName: 'Cooper',
      appId: 'com.cooper.browser',
      progId: 'com.cooper.browser.URL'
    })
    expect(defaultBrowserIdentity('beta')).toEqual({
      appName: 'Cooper Beta',
      appId: 'com.cooper.browser.beta',
      progId: 'com.cooper.browser.beta.URL'
    })
  })
})

describe('parseRegQueryValue', () => {
  it('extracts REG_SZ ProgId values from reg.exe output', () => {
    const stdout = [
      '',
      'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\http\\UserChoice',
      '    Hash    REG_SZ    AbCdEf123==',
      '    ProgId    REG_SZ    com.cooper.browser.URL',
      ''
    ].join('\r\n')
    expect(parseRegQueryValue(stdout, 'ProgId')).toBe('com.cooper.browser.URL')
    expect(parseRegQueryValue(stdout, 'Missing')).toBeNull()
  })
})

describe('URL helpers and Windows registration', () => {
  it('targets Windows 11 registeredAppUser deep link before generic defaultapps', () => {
    expect(windowsDefaultAppsUrls('stable')).toEqual([
      'ms-settings:defaultapps?registeredAppUser=Cooper',
      'ms-settings:defaultapps'
    ])
    expect(windowsDefaultAppsUrls('beta')).toEqual([
      'ms-settings:defaultapps?registeredAppUser=Cooper%20Beta',
      'ms-settings:defaultapps'
    ])
  })

  it('targets macOS Desktop & Dock settings with General fallback', () => {
    expect(macDefaultBrowserSettingsUrls()).toEqual([
      'x-apple.systempreferences:com.apple.Desktop-Settings.extension',
      'x-apple.systempreferences:com.apple.preference.general'
    ])
  })

  it('builds HKCU StartMenuInternet and RegisteredApplications reg commands', () => {
    const cmds = buildWindowsRegistrationArgs('beta', 'C:\\Users\\Me\\AppData\\Local\\Programs\\cooper-beta\\Cooper Beta.exe')
    expect(cmds.some((a) => a.includes('HKCU\\Software\\RegisteredApplications') && a.includes('Cooper Beta'))).toBe(true)
    expect(cmds.some((a) => a.some((s) => s.includes('URLAssociations')) && a.includes('https') && a.includes('com.cooper.browser.beta.URL'))).toBe(true)
    expect(cmds.some((a) => a.some((s) => s.includes('FileAssociations')) && a.includes('.html'))).toBe(true)
  })
})

describe('checkIsDefaultBrowser', () => {
  it('always returns false for unpackaged dev builds', async () => {
    const deps = makeDeps({ isPackaged: false, isDefaultProtocolClient: () => true })
    expect(await checkIsDefaultBrowser(deps)).toBe(false)
  })

  it('requires both http and https on macOS', async () => {
    expect(await checkIsDefaultBrowser(makeDeps({ isDefaultProtocolClient: (p) => p === 'http' }))).toBe(false)
    expect(await checkIsDefaultBrowser(makeDeps({ isDefaultProtocolClient: () => true }))).toBe(true)
  })

  it('checks Windows UserChoice ProgId for both http and https', async () => {
    expect(
      await checkIsDefaultBrowser(
        makeDeps({
          platform: 'win32',
          queryWindowsUserChoiceProgId: async () => 'com.cooper.browser.URL'
        })
      )
    ).toBe(true)

    expect(
      await checkIsDefaultBrowser(
        makeDeps({
          platform: 'win32',
          queryWindowsUserChoiceProgId: async (scheme) => (scheme === 'http' ? 'com.cooper.browser.URL' : 'MSEdgeHTM')
        })
      )
    ).toBe(false)
  })

  it('checks xdg-settings default-web-browser on Linux', async () => {
    expect(linuxDesktopFile('stable')).toBe('cooper.desktop')
    expect(linuxDesktopFile('beta')).toBe('cooper-beta.desktop')
    expect(
      await checkIsDefaultBrowser(
        makeDeps({
          platform: 'linux',
          channel: 'stable',
          queryLinuxDefaultBrowser: async () => 'cooper.desktop'
        })
      )
    ).toBe(true)
    expect(
      await checkIsDefaultBrowser(
        makeDeps({
          platform: 'linux',
          channel: 'beta',
          queryLinuxDefaultBrowser: async () => 'cooper.desktop'
        })
      )
    ).toBe(false)
  })
})

describe('requestSetDefaultBrowser', () => {
  it('returns unsupported-dev without calling OS APIs when unpackaged', async () => {
    const setProto = vi.fn(() => true)
    const openExternal = vi.fn().mockResolvedValue(undefined)
    const res = await requestSetDefaultBrowser(
      makeDeps({ isPackaged: false, setAsDefaultProtocolClient: setProto, openExternal })
    )
    expect(res).toEqual({ isDefaultBrowser: false, status: 'unsupported-dev' })
    expect(setProto).not.toHaveBeenCalled()
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('requests only http on macOS and returns prompted while waiting for OS confirmation', async () => {
    const setProto = vi.fn(() => true)
    const openExternal = vi.fn().mockResolvedValue(undefined)
    const res = await requestSetDefaultBrowser(makeDeps({ setAsDefaultProtocolClient: setProto, openExternal }))
    expect(setProto).toHaveBeenCalledTimes(1)
    expect(setProto).toHaveBeenCalledWith('http')
    expect(openExternal).not.toHaveBeenCalled()
    expect(res).toEqual({ isDefaultBrowser: false, status: 'prompted' })
  })

  it('requests https on macOS when http is already default', async () => {
    const setProto = vi.fn(() => true)
    const res = await requestSetDefaultBrowser(
      makeDeps({
        isDefaultProtocolClient: (p) => p === 'http',
        setAsDefaultProtocolClient: setProto
      })
    )
    expect(setProto).toHaveBeenCalledTimes(1)
    expect(setProto).toHaveBeenCalledWith('https')
    expect(res).toEqual({ isDefaultBrowser: false, status: 'prompted' })
  })

  it('falls back to macOS System Settings when Launch Services rejects the call', async () => {
    const openExternal = vi.fn().mockResolvedValue(undefined)
    const res = await requestSetDefaultBrowser(
      makeDeps({ setAsDefaultProtocolClient: () => false, openExternal })
    )
    expect(openExternal).toHaveBeenCalledWith('x-apple.systempreferences:com.apple.Desktop-Settings.extension')
    expect(res).toEqual({ isDefaultBrowser: false, status: 'opened-settings' })
  })

  it('registers HKCU browser keys and opens Windows 11 deep link on Windows', async () => {
    const registerWindowsBrowser = vi.fn().mockResolvedValue(undefined)
    const openExternal = vi.fn().mockResolvedValue(undefined)
    const setProto = vi.fn(() => true)
    const res = await requestSetDefaultBrowser(
      makeDeps({
        platform: 'win32',
        execPath: 'C:\\Users\\Me\\AppData\\Local\\Programs\\cooper\\Cooper.exe',
        setAsDefaultProtocolClient: setProto,
        registerWindowsBrowser,
        openExternal,
        queryWindowsUserChoiceProgId: async () => 'MSEdgeHTM'
      })
    )
    expect(setProto).not.toHaveBeenCalled()
    expect(registerWindowsBrowser).toHaveBeenCalledWith('stable', 'C:\\Users\\Me\\AppData\\Local\\Programs\\cooper\\Cooper.exe')
    expect(openExternal).toHaveBeenCalledWith('ms-settings:defaultapps?registeredAppUser=Cooper')
    expect(res).toEqual({ isDefaultBrowser: false, status: 'opened-settings' })
  })

  it('falls back to secondary settings URL if the primary one rejects', async () => {
    const openExternal = vi
      .fn()
      .mockRejectedValueOnce(new Error('unsupported'))
      .mockResolvedValueOnce(undefined)
    const ok = await openSystemDefaultBrowserSettings(
      makeDeps({
        platform: 'win32',
        registerWindowsBrowser: vi.fn().mockResolvedValue(undefined),
        openExternal
      })
    )
    expect(ok).toBe(true)
    expect(openExternal).toHaveBeenNthCalledWith(1, 'ms-settings:defaultapps?registeredAppUser=Cooper')
    expect(openExternal).toHaveBeenNthCalledWith(2, 'ms-settings:defaultapps')
  })

  it('sets default-web-browser via xdg-settings on Linux and falls back to desktop settings', async () => {
    let current = 'firefox.desktop'
    const setLinuxDefaultBrowser = vi.fn(async (file: string) => {
      current = file
      return true
    })
    const res = await requestSetDefaultBrowser(
      makeDeps({
        platform: 'linux',
        channel: 'stable',
        queryLinuxDefaultBrowser: async () => current,
        setLinuxDefaultBrowser
      })
    )
    expect(setLinuxDefaultBrowser).toHaveBeenCalledWith('cooper.desktop')
    expect(res).toEqual({ isDefaultBrowser: true, status: 'default' })

    const openLinuxDefaultBrowserSettings = vi.fn().mockResolvedValue(true)
    const fallback = await requestSetDefaultBrowser(
      makeDeps({
        platform: 'linux',
        channel: 'stable',
        queryLinuxDefaultBrowser: async () => 'firefox.desktop',
        setLinuxDefaultBrowser: vi.fn().mockResolvedValue(false),
        openLinuxDefaultBrowserSettings
      })
    )
    expect(openLinuxDefaultBrowserSettings).toHaveBeenCalledOnce()
    expect(fallback).toEqual({ isDefaultBrowser: false, status: 'opened-settings' })
  })
})
