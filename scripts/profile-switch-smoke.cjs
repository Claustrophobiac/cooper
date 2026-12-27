// Run after npm run build. Exercise real Electron locks and relaunches with a disposable appData root.
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

async function run() {
  const root = mkdtempSync(join(tmpdir(), 'cooper-switch-'))
  const env = { ...process.env, COOPER_E2E: '1', COOPER_SWITCH_ROOT: root }
  delete env.ELECTRON_RUN_AS_NODE
  function launch(channel) {
    return spawn(require('electron'), [__filename, '--channel=' + channel], { env, stdio: 'inherit' })
  }
  async function wait(name) {
    const file = join(root, name)
    for (let i = 0; i < 200; i++) {
      if (existsSync(file)) return readFileSync(file, 'utf8')
      await delay(100)
    }
    throw new Error('Timed out waiting for ' + name)
  }
  try {
    launch('stable')
    const original = await wait('stable-ready')
    launch('beta')
    await wait('cancelled')
    await wait('beta-waiter-quit')
    process.kill(Number(original), 0)
    launch('beta')
    await wait('beta-resumed')
    launch('stable')
    await wait('stable-resumed')
    await wait('finished')
    console.log('Profile switch passed: cancel, Stable → Beta → Stable, cookies and encrypted storage')
  } finally {
    await delay(500)
    rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  }
}

if (!process.versions.electron) {
  run().catch(error => { console.error(error); process.exitCode = 1 })
} else {
  const { app, dialog, safeStorage, session } = require('electron')
  const root = process.env.COOPER_SWITCH_ROOT
  assert(root && root.includes('cooper-switch-'))
  const channel = app.commandLine.getSwitchValue('channel')
  const mark = name => writeFileSync(join(root, name), String(process.pid))
  app.setPath('appData', root)
  app.setName(channel === 'stable' ? 'Cooper' : 'Cooper Beta')
  Object.defineProperty(app, 'isPackaged', { value: true })
  process.on('uncaughtException', error => { console.error(error); app.exit(1) })
  dialog.showMessageBox = async (_win, opts) => {
    assert.equal(opts.message, channel === 'stable' ? 'Switch to Cooper Beta?' : 'Switch to Cooper?')
    await delay(400)
    if (!existsSync(join(root, 'cancelled'))) {
      mark('cancelled')
      return { response: 1 }
    }
    return { response: 0 }
  }
  require('../out/main/index.js')
  // Verify both channels choose the shared identity before isolating this
  // unsigned Electron test from the installed browser's Keychain item.
  assert.equal(app.name, 'Cooper')
  if (process.platform === 'darwin') app.setName('Cooper Profile Switch Test')
  setTimeout(() => app.exit(2), 45000).unref()
  if (!app.hasSingleInstanceLock()) {
    app.once('quit', () => mark(channel + '-waiter-quit'))
  } else {
    app.whenReady().then(async () => {
      for (const key of ['userData', 'sessionData']) {
        assert.equal(app.getPath(key), join(root, 'Cooper'))
      }
      const url = 'https://example.test/'
      const cookies = session.defaultSession.cookies
      const secret = join(root, 'secret')
      if (!app.commandLine.hasSwitch('cooper-resume')) {
        assert.equal(channel, 'stable')
        await cookies.set({ url, name: 'test', value: 'stable', expirationDate: Date.now() / 1000 + 600 })
        await cookies.flushStore()
        writeFileSync(secret, safeStorage.encryptString('roundtrip'))
        await delay(800)
        mark('stable-ready')
      } else {
        assert.equal(safeStorage.decryptString(readFileSync(secret)), 'roundtrip')
        assert.equal((await cookies.get({ url }))[0].value, channel === 'beta' ? 'stable' : 'beta')
        await cookies.set({ url, name: 'test', value: channel, expirationDate: Date.now() / 1000 + 600 })
        await cookies.flushStore()
        await delay(800)
        mark(channel + '-resumed')
        if (channel === 'stable') {
          app.once('quit', () => mark('finished'))
          app.exit(0)
        }
      }
    }).catch(error => { console.error(error); app.exit(1) })
  }
}
