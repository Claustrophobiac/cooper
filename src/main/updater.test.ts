import { EventEmitter } from 'node:events'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'

let fetchUrl = async (_url: string): Promise<Response> => new Response('', { status: 404 })
const trustedKeys = vi.hoisted((): string[] => [])
vi.mock('./update-keys.json', () => ({ default: trustedKeys }))
const nativeUpdater = new EventEmitter()
vi.mock('electron', () => ({ autoUpdater: nativeUpdater, app: { isPackaged: true, getVersion: () => '1.0.0' }, net: { fetch: (url: string) => fetchUrl(url) } }))
vi.mock('electron-updater', () => ({ autoUpdater: backend }))

const backend = Object.assign(new EventEmitter(), {
  autoDownload: false,
  autoInstallOnAppQuit: false,
  checkForUpdates: vi.fn(),
  downloadUpdate: vi.fn().mockResolvedValue([]),
  quitAndInstall: vi.fn()
})
const release = { version: '1.1.0' }
let updater: import('./updater').Updater

async function start(platform: string, downloadPromise: Promise<string[]> | null = null, automatic = true) {
  vi.stubGlobal('process', Object.create(process, { platform: { value: platform } }))
  const { Updater } = await import('./updater')
  backend.checkForUpdates.mockImplementation(async () => {
    backend.emit('update-available', release)
    return { downloadPromise }
  })
  updater = new Updater({
    channel: 'stable',
    currentVersion: '1.0.0',
    onChange: vi.fn(),
    onBeforeInstall: vi.fn(),
    openExternal: vi.fn(),
    openPath: vi.fn(),
    downloadsDir: () => ''
  })
  updater.setAutomatic(automatic)
  updater.start()
  await updater.checkForUpdates()
}

afterEach(() => {
  updater?.dispose()
  trustedKeys.length = 0
  backend.removeAllListeners()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  vi.resetModules()
})

it('stages Windows updates quietly and only requests a silent relaunch on Restart', async () => {
  await start('win32')
  expect(backend.downloadUpdate).toHaveBeenCalledOnce()
  expect(backend.autoInstallOnAppQuit).toBe(true)
  backend.emit('download-progress', { percent: 64 })
  expect(updater.getState()).toMatchObject({ status: 'downloading', progress: null })
  backend.emit('update-downloaded', release)
  await updater.checkForUpdates()
  expect(backend.checkForUpdates).toHaveBeenCalledTimes(2)
  expect(backend.downloadUpdate).toHaveBeenCalledOnce()
  expect(updater.getState().status).toBe('ready')
  expect(backend.quitAndInstall).not.toHaveBeenCalled()
  await updater.installUpdate()
  expect(backend.quitAndInstall).toHaveBeenCalledWith(true, true)
})

it('keeps browsing after retrying a failed Windows download', async () => {
  let fail!: (error: Error) => void
  await start('win32', new Promise((_, reject) => { fail = reject }))
  fail(new Error('offline'))
  await Promise.resolve()
  expect(updater.getState().status).toBe('idle')
  backend.checkForUpdates.mockImplementationOnce(async () => backend.emit('update-available', release))
  updater.retryWhenOnline()
  await updater.checkForUpdates()
  expect(backend.downloadUpdate).toHaveBeenCalledOnce()
  backend.emit('update-downloaded', release)
  expect(updater.getState().status).toBe('ready')
  expect(backend.quitAndInstall).not.toHaveBeenCalled()
})

it('leaves ad-hoc Mac downloads manual', async () => {
  await start('darwin')
  expect(backend.autoDownload).toBe(false)
  expect(backend.autoInstallOnAppQuit).toBe(false)
  expect(updater.getState()).toMatchObject({ status: 'available', manualDownload: true })
  expect(backend.downloadUpdate).not.toHaveBeenCalled()
})

it('enables in-place updates for Linux AppImage builds', async () => {
  const env = { ...process.env, APPIMAGE: '/home/alex/Applications/Cooper.AppImage' }
  vi.stubGlobal('process', Object.create(process, { platform: { value: 'linux' }, env: { value: env } }))
  const { Updater } = await import('./updater')
  backend.checkForUpdates.mockImplementation(async () => {
    backend.emit('update-available', release)
    return { downloadPromise: null }
  })
  updater = new Updater({
    channel: 'stable',
    currentVersion: '1.0.0',
    onChange: vi.fn(),
    onBeforeInstall: vi.fn(),
    openExternal: vi.fn(),
    openPath: vi.fn(),
    downloadsDir: () => ''
  })
  updater.start()
  await updater.checkForUpdates()
  expect(backend.autoDownload).toBe(false)
  expect(backend.autoInstallOnAppQuit).toBe(true)
  expect(backend.downloadUpdate).toHaveBeenCalledOnce()
  expect(updater.getState()).toMatchObject({ status: 'downloading', manualDownload: false, backgroundDownload: true })
})

it('checks while opted out and waits for both manual actions', async () => {
  await start('win32', null, false)
  expect(backend.downloadUpdate).not.toHaveBeenCalled()
  expect(backend.autoInstallOnAppQuit).toBe(false)
  expect(updater.getState().status).toBe('available')
  await updater.installUpdate()
  expect(backend.downloadUpdate).toHaveBeenCalledOnce()
  backend.emit('update-downloaded', release)
  expect(backend.quitAndInstall).not.toHaveBeenCalled()
  await updater.installUpdate()
  expect(backend.quitAndInstall).toHaveBeenCalledOnce()
})

it('honors live changes to automatic updates', async () => {
  await start('win32', null, false)
  updater.setAutomatic(true)
  expect(backend.downloadUpdate).toHaveBeenCalledOnce()
  expect(backend.autoInstallOnAppQuit).toBe(true)
  updater.setAutomatic(false)
  backend.emit('update-downloaded', release)
  expect(backend.autoInstallOnAppQuit).toBe(false)
  expect(backend.quitAndInstall).not.toHaveBeenCalled()
})

it('stages a newer release without restarting', async () => {
  await start('win32')
  backend.emit('update-downloaded', release)
  const newer = { version: '1.2.0' }
  backend.checkForUpdates.mockImplementationOnce(async () => backend.emit('update-available', newer))
  await updater.checkForUpdates()
  expect(backend.downloadUpdate).toHaveBeenCalledTimes(2)
  backend.emit('update-downloaded', newer)
  await updater.checkForUpdates()
  expect(updater.getState()).toMatchObject({ status: 'ready', version: newer.version })
  expect(backend.quitAndInstall).not.toHaveBeenCalled()
})

it('shows a critical reminder after 48 hours without forcing a restart', async () => {
  vi.useFakeTimers()
  const critical = { ...release, cooperCritical: true }
  await start('win32', null, false)
  backend.checkForUpdates.mockImplementation(async () => backend.emit('update-available', critical))
  await updater.checkForUpdates()
  await vi.advanceTimersByTimeAsync(48 * 3600000 - 1)
  expect(updater.getState().criticalReminder).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  expect(updater.getState().criticalReminder).toBe(true)
  expect(backend.quitAndInstall).not.toHaveBeenCalled()
})

it('backs off after a previously successful check and retries on reconnect', async () => {
  vi.useFakeTimers()
  await start('win32')
  backend.emit('update-downloaded', release)
  await vi.advanceTimersByTimeAsync(12000)
  backend.checkForUpdates.mockRejectedValue(new Error('offline'))
  await updater.checkForUpdates()
  expect(updater.getState().status).toBe('ready')
  backend.checkForUpdates.mockClear()
  await vi.advanceTimersByTimeAsync(60000)
  expect(backend.checkForUpdates).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(119999)
  expect(backend.checkForUpdates).toHaveBeenCalledOnce()
  updater.retryWhenOnline()
  await vi.advanceTimersByTimeAsync(1)
  expect(backend.checkForUpdates).toHaveBeenCalledTimes(2)
})

it('waits for native staging of the replacement before restarting a signed Mac build', async () => {
  vi.stubGlobal('process', Object.create(process, {
    execPath: { value: '/Applications/Cooper.app/Contents/MacOS/Cooper' }
  }))
  vi.doMock('node:child_process', () => ({
    execFile: (_name: string, _args: string[], _opts: unknown, done: Function) =>
      done(null, { stdout: '', stderr: 'Authority=Developer ID Application: Cooper' })
  }))
  try {
    await start('darwin')
    expect(backend.downloadUpdate).toHaveBeenCalledOnce()
    expect(backend.autoInstallOnAppQuit).toBe(true)
    backend.emit('update-downloaded', release)
    expect(updater.getState().status).toBe('downloading')
    nativeUpdater.emit('update-downloaded')
    expect(updater.getState()).toMatchObject({ status: 'ready', manualDownload: false })
    expect(backend.quitAndInstall).not.toHaveBeenCalled()
    const newer = { version: '1.3.0' }
    backend.checkForUpdates.mockImplementationOnce(async () => backend.emit('update-available', newer))
    await updater.installUpdate()
    backend.emit('update-downloaded', newer)
    expect(backend.quitAndInstall).not.toHaveBeenCalled()
    nativeUpdater.emit('update-downloaded')
    expect(backend.quitAndInstall).toHaveBeenCalledWith(false, true)
  } finally {
    vi.doUnmock('node:child_process')
  }
})

it('surfaces persistent download errors and recovers without a forced restart', async () => {
  await start('win32')
  for (let i = 0; i < 3; i++) {
    backend.emit('error', new Error('offline'))
    if (i < 2) {
      expect(updater.getState().status).toBe('idle')
      updater.retryWhenOnline()
      await updater.checkForUpdates()
    }
  }
  expect(updater.getState()).toMatchObject({ status: 'error', backgroundDownload: true })
  updater.retryWhenOnline()
  await updater.checkForUpdates()
  backend.emit('update-downloaded', release)
  expect(updater.getState()).toMatchObject({ status: 'ready', error: null })
  expect(backend.quitAndInstall).not.toHaveBeenCalled()
})

it.each([true, false])('checks again and restarts once with the newer release (automatic %s)', async automatic => {
  await start('win32', null, automatic)
  if (!automatic) await updater.installUpdate()
  backend.emit('update-downloaded', release)
  const newer = { version: '1.3.0' }
  backend.checkForUpdates.mockImplementationOnce(async () => backend.emit('update-available', newer))
  await Promise.all([updater.installUpdate(), updater.installUpdate()])
  expect(backend.checkForUpdates).toHaveBeenCalledTimes(2)
  expect(backend.downloadUpdate).toHaveBeenCalledTimes(2)
  expect(updater.getState()).toMatchObject({ status: 'downloading', backgroundDownload: false })
  backend.emit('update-downloaded', release)
  expect(backend.quitAndInstall).not.toHaveBeenCalled()
  backend.emit('update-downloaded', newer)
  expect(updater.getState()).toMatchObject({ status: 'installing', version: newer.version })
  expect(backend.quitAndInstall).toHaveBeenCalledOnce()
})

it('uses the staged update when the final check fails', async () => {
  await start('win32')
  backend.emit('update-downloaded', release)
  backend.checkForUpdates.mockRejectedValueOnce(new Error('offline'))
  await updater.installUpdate()
  expect(backend.quitAndInstall).toHaveBeenCalledOnce()
})

it('bounds the final check and ignores a late release', async () => {
  vi.useFakeTimers()
  await start('win32')
  backend.emit('update-downloaded', release)
  backend.checkForUpdates.mockImplementationOnce(() => new Promise(resolve => setTimeout(resolve, 6000)))
  const restart = updater.installUpdate()
  await vi.advanceTimersByTimeAsync(5000)
  expect(backend.quitAndInstall).toHaveBeenCalledOnce()
  await restart
  backend.emit('update-available', { version: '1.3.0' })
  backend.emit('error', new Error('late response'))
  await vi.advanceTimersByTimeAsync(1000)
  expect(updater.getState().status).toBe('installing')
  expect(backend.downloadUpdate).toHaveBeenCalledOnce()
  expect(backend.quitAndInstall).toHaveBeenCalledOnce()
})

it('cancels the restart if the replacement download fails', async () => {
  await start('win32')
  backend.emit('update-downloaded', release)
  const newer = { version: '1.3.0' }
  backend.checkForUpdates.mockImplementationOnce(async () => backend.emit('update-available', newer))
  backend.downloadUpdate.mockRejectedValueOnce(new Error('offline'))
  await updater.installUpdate()
  expect(updater.getState().status).toBe('error')
  await updater.installUpdate()
  backend.emit('update-downloaded', newer)
  expect(backend.quitAndInstall).not.toHaveBeenCalled()
})

it('opens a Mac update only when it matches the published checksum', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cooper-update-'))
  try {
    const name = 'Cooper-1.1.0-arm64.dmg'
    const good = createHash('sha512').update('installer').digest('base64')
    let manifest = '', downloads = 0
    fetchUrl = async url => {
      if (url.endsWith('/latest-mac.yml')) return manifest ? new Response(manifest) : new Response('', { status: 404 })
      if (url.endsWith('.dmg')) { downloads++; return new Response('installer') }
      return new Response(JSON.stringify({ tag_name: 'v1.1.0', assets: [{ name, browser_download_url: `https://github.com/x/${name}` }] }))
    }
    vi.stubGlobal('process', Object.create(process, { platform: { value: 'darwin' }, arch: { value: 'arm64' } }))
    const { Updater } = await import('./updater')
    backend.checkForUpdates.mockImplementation(async () => { backend.emit('update-available', release); return { downloadPromise: null } })
    const openPath = vi.fn()
    updater = new Updater({
      channel: 'stable', currentVersion: '1.0.0', onChange: vi.fn(), onBeforeInstall: vi.fn(),
      openExternal: vi.fn(), openPath, downloadsDir: () => dir
    })
    updater.start()
    await updater.checkForUpdates()
    const install = async (status: string) => {
      await updater.installUpdate()
      await vi.waitFor(() => expect(updater.getState().status).toBe(status))
    }
    const entry = (sum: string) => `files:\n  - url: ${name}\n    sha512: ${sum}\n`

    await install('error')
    expect(downloads).toBe(0)
    manifest = entry('wrong==')
    await install('error')
    expect(updater.getState().error).toMatch(/could not be verified/)
    expect(openPath).not.toHaveBeenCalled()
    expect(readdirSync(dir)).toEqual([])

    manifest = entry(good)
    await install('ready')
    expect(openPath).toHaveBeenCalledTimes(1)
    // Changed on disk since: downloaded again, not opened as it is.
    writeFileSync(join(dir, name), 'swapped')
    await install('ready')
    await vi.waitFor(() => expect(openPath).toHaveBeenCalledTimes(2))
    expect(downloads).toBe(3)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('downloads an in-place update only when its list is signed and unchanged', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  trustedKeys.push(publicKey.export({ format: 'der', type: 'spki' }).toString('base64'))
  const manifest = 'version: 1.1.0\nfiles:\n  - url: Cooper.exe\n    sha512: good==\n'
  let signature = sign(null, Buffer.from(manifest), privateKey).toString('base64')
  fetchUrl = async url => url.endsWith('/v1.1.0/latest.yml') ? new Response(manifest)
    : url.endsWith('/v1.1.0/latest.yml.sig') && signature ? new Response(signature) : new Response('', { status: 404 })
  let offer: object = {}
  await start('win32', null, false)
  backend.checkForUpdates.mockImplementation(async () => backend.emit('update-available', { version: '1.1.0', ...offer }))
  const attempt = async (next: object) => {
    offer = next
    await updater.checkForUpdates()
    backend.downloadUpdate.mockClear()
    await updater.installUpdate()
    await vi.waitFor(() => expect(updater.getState().status === 'error' || backend.downloadUpdate.mock.calls.length > 0).toBe(true))
    return backend.downloadUpdate.mock.calls.length
  }
  const file = { url: 'Cooper.exe', sha512: 'good==' }
  expect(await attempt({ files: [{ ...file, sha512: 'evil==' }] })).toBe(0)
  expect(updater.getState().error).toMatch(/could not be verified/)
  expect(await attempt({ files: [file, { url: 'extra.exe', sha512: 'evil==' }] })).toBe(0)
  expect(await attempt({ files: [{ url: 'Cooper.exe', sha2: 'evil' }] })).toBe(0)
  expect(await attempt({ files: [] })).toBe(0)
  expect(await attempt({ files: [file], packages: { x64: { path: 'evil.7z' } } })).toBe(0)
  expect(await attempt({ version: '9.0.0', files: [file] })).toBe(0)
  const real = signature
  signature = ''
  expect(await attempt({ files: [file] })).toBe(0)
  signature = sign(null, Buffer.from(manifest), generateKeyPairSync('ed25519').privateKey).toString('base64')
  expect(await attempt({ files: [file] })).toBe(0)
  signature = real
  expect(await attempt({ files: [file] })).toBe(1)
})
