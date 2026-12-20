import { EventEmitter } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'

const nativeUpdater = new EventEmitter()
vi.mock('electron', () => ({ autoUpdater: nativeUpdater, app: { isPackaged: true }, net: {} }))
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
