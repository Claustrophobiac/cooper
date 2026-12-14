// Run after npm run build with node scripts/reader-smoke.cjs.
// Launch Electron without a debugger, which would mark all pages as captured.
const assert = require('node:assert/strict')
const { createServer } = require('node:http')
const { join } = require('node:path')

if (!process.versions.electron) {
  const { mkdtempSync, rmSync } = require('node:fs')
  const { tmpdir } = require('node:os')
  const { spawnSync } = require('node:child_process')
  const dir = mkdtempSync(join(tmpdir(), 'cooper-reader-'))
  const env = { ...process.env, COOPER_E2E: '1' }
  delete env.ELECTRON_RUN_AS_NODE
  try {
    const result = spawnSync(require('electron'), ['--user-data-dir=' + dir, __filename],
      { env, stdio: 'inherit', timeout: 60000 })
    process.exitCode = result.status ?? 1
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
} else {
  const { app, webContents, Menu } = require('electron')
  const fail = e => { console.error(e); app.exit(1) }
  process.on('uncaughtException', fail)
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
  const server = createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Security-Policy': "default-src 'none'" })
    if (req.url === '/empty') return res.end('<title>Home</title><p>Welcome</p>')
    const paragraph = 'Down in the valley, the spring flowers were out. Higher on the mountain the snow was starting to melt. '
    res.end('<!doctype html><title>Changing seasons in the valley</title><nav>Menu</nav><article>' +
      '<h1>Changing seasons in the valley</h1>' + Array.from({ length: 6 }, (_, i) =>
        '<h2>Chapter ' + i + '</h2><p>' + paragraph.repeat(9) + '</p>'
      ).join('') + '</article>')
  })
  const sidebar = () => webContents.getAllWebContents().find(w => w.getURL().endsWith('/index.html'))
  const api = (name, ...args) => sidebar().executeJavaScript(`cooper.${name}(...${JSON.stringify(args)})`)
  async function until(test, label, timeout = 5000) {
    const end = performance.now() + timeout
    while (performance.now() < end) {
      if (await test()) return
      await delay(60)
    }
    throw new Error('Timed out waiting for ' + label)
  }

  async function run() {
    await new Promise(r => server.listen(0, '127.0.0.1', r))
    const origin = 'http://127.0.0.1:' + server.address().port
    require(join(__dirname, '../out/main/index.js'))
    await until(() => sidebar() && !sidebar().isLoading(), 'sidebar')
    await delay(800)
    const view = path => webContents.getAllWebContents().find(w => w.getURL() === origin + path)
    const item = () => Menu.getApplicationMenu().items.find(i => i.label === 'View')
      .submenu.items.find(i => i.label.endsWith('Reader Mode'))
    await api('updateSettings', { httpsFirst: false })
    await api('openInput', origin + '/article')
    await until(() => view('/article') && !view('/article').isLoading(), 'article')
    const wc = view('/article')
    wc.focus()
    await wc.executeJavaScript('scrollTo(0,380)')
    await until(() => item()?.enabled, 'Reader menu')
    assert.equal(item().label, 'Enter Reader Mode')
    if (process.platform !== 'darwin') await delay(500)
    item().click()
    const loaded = () => wc.executeJavaScript("Array.from(document.fonts).some(f => f.family.includes('Newsreader') && f.status === 'loaded')")
    await until(loaded, 'bundled Newsreader under strict CSP')
    if (process.platform === 'darwin') await until(() => item().label === 'Exit Reader Mode', 'Exit menu')
    wc.sendInputEvent({ type: 'mouseWheel', x: 360, y: 350, deltaY: -480, deltaX: 0 })
    await delay(500)
    for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode: 'Escape' })
    await until(async () => !(await loaded()), 'exit')
    assert.equal(await wc.executeJavaScript('scrollY'), 380)
    item().click()
    await until(loaded, 'manual re-entry')
    await wc.loadURL(origin + '/empty')
    await delay(500)
    assert.equal(await loaded(), false)
    wc.navigationHistory.goBack()
    await until(() => view('/article') && loaded(), 'Reader Mode on Back')
    await api('updateSettings', { readerOrigins: [origin] })
    await wc.loadURL(origin + '/empty')
    await delay(500)
    assert.equal(await loaded(), false)
    if (process.platform === 'darwin') assert.equal(item().enabled, false)
    await wc.loadURL(origin + '/second')
    await until(loaded, 'automatic Reader Mode')
    console.log('Passed Reader Mode menu, local fonts, Escape, scroll restoration and automatic reading')
  }
  run().then(() => app.exit(0)).catch(fail)
}
