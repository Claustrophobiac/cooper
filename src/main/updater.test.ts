import { EventEmitter } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { isPackaged: true }, net: {} }))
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

async function start(platform: string, downloadPromise: Promise<string[]> | null = null) {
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
  updater.start()
  await updater.checkForUpdates()
}

afterEach(() => {
  updater?.dispose()
  backend.removeAllListeners()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  vi.resetModules()
})

it('stages Windows updates quietly and only requests a silent relaunch on Restart', async () => {
  await start('win32')
  expect(backend.autoDownload).toBe(true)
  expect(backend.autoInstallOnAppQuit).toBe(true)
  backend.emit('download-progress', { percent: 64 })
  expect(updater.getState()).toMatchObject({ status: 'downloading', progress: null })
  backend.emit('update-downloaded', release)
  await updater.checkForUpdates()
  expect(backend.checkForUpdates).toHaveBeenCalledTimes(1)
  expect(updater.getState().status).toBe('ready')
  expect(backend.quitAndInstall).not.toHaveBeenCalled()
  updater.installUpdate()
  expect(backend.quitAndInstall).toHaveBeenCalledWith(true, true)
})

it('keeps browsing after retrying a failed Windows download', async () => {
  let fail!: (error: Error) => void
  await start('win32', new Promise((_, reject) => { fail = reject }))
  fail(new Error('offline'))
  await Promise.resolve()
  expect(updater.getState().status).toBe('error')
  updater.installUpdate()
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
  expect(updater.getState()).toMatchObject({ status: 'available', manualDownload: false })
})
