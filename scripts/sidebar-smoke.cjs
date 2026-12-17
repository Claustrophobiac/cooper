// Run after npm run build with node scripts/sidebar-smoke.cjs.
const assert = require('node:assert/strict')
const { join } = require('node:path')

if (!process.versions.electron) {
  const { mkdtempSync, rmSync } = require('node:fs')
  const { tmpdir } = require('node:os')
  const { spawnSync } = require('node:child_process')
  const dir = mkdtempSync(join(tmpdir(), 'cooper-sidebar-'))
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
  const { app, webContents } = require('electron')
  const fail = e => { console.error(e); app.exit(1) }
  process.on('uncaughtException', fail)
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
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
    if (process.platform !== 'darwin') return
    const { BaseWindow, Menu, screen } = require('electron')
    require(join(__dirname, '../out/main/index.js'))
    await until(() => sidebar() && !sidebar().isLoading(), 'sidebar')
    await delay(800)
    const win = BaseWindow.getAllWindows().find(w => w.isVisible())
    const js = code => sidebar().executeJavaScript(code)
    const phase = () => js('document.documentElement.dataset.peek')
    const focused = () => js(`document.activeElement.matches('.new-path input')`)
    const leave = () => js(`document.documentElement.dispatchEvent(new MouseEvent('mouseleave'))`)
    const { x, y } = win.getContentBounds()
    let cursor = { x: x + 500, y: y + 100 }
    screen.getCursorScreenPoint = () => cursor
    const newPath = Menu.getApplicationMenu().items.flatMap(item => item.submenu?.items ?? [])
      .find(item => item.label === 'New Path')
    assert.ok(newPath)

    await api('createSpace', true)
    await api('createSpace', true)
    const { spaces } = await api('ready')
    const active = async () => (await api('ready')).activeSpaceId
    const wheel = (selector, dx, dy = 0) => js(`
      document.querySelector('${selector}').dispatchEvent(new WheelEvent('wheel', {
        bubbles: true, deltaX: ${dx}, deltaY: ${dy}
      }))
    `)
    await wheel('.space-switch', 90)
    await until(async () => await active() === spaces[1].id, 'profile swipe over footer')
    await wheel('.paths', 80)
    await delay(60)
    assert.equal(await active(), spaces[1].id, 'momentum skips no profiles')
    await wheel('.paths', -60)
    await until(async () => await active() === spaces[0].id, 'quick reverse swipe')
    await wheel('.paths', 80, 150)
    await delay(60)
    assert.equal(await active(), spaces[0].id, 'vertical scroll keeps profile')

    await api('toggleSidebar')
    await delay(500)
    for (let i = 0; i < 2; i++) {
      newPath.click()
      await until(async () => await phase() === 'open' && await focused(), 'focused floating path')
      await leave()
      await delay(600)
      assert.equal(await phase(), 'open')
      await js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
      await until(async () => !await phase(), 'dismiss after Escape')
      assert.equal((await api('ready')).sidebarVisible, false)
    }
    await api('peekSidebar', true)
    await until(async () => await phase() === 'open', 'hover peek')
    const buttons = win.getWindowButtonPosition()
    cursor = { x: x + buttons.x + 6, y: y + buttons.y + 6 }
    await leave()
    await delay(650)
    assert.equal(await phase(), 'open')
    cursor = { x: x - 1, y }
    await until(async () => !await phase(), 'leave directly from native buttons')
    await api('updateSettings', { peekSidebar: false })
    newPath.click()
    await until(async () => await phase() === 'open' && await focused(), 'command with edge hover disabled')
    const server = require('node:http').createServer((_, res) => {
      res.setHeader('Content-Type', 'text/html')
      res.end('<style>body{background:repeating-linear-gradient(45deg,black 0 8px,white 8px 16px)}</style>')
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const url = 'http://127.0.0.1:' + server.address().port + '/'
    await sidebar().insertText(url)
    await js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`)
    await until(async () => !await phase() && (await api('ready')).currentNodeId, 'dismiss after submit')
    await until(() => webContents.getAllWebContents().some(w => w.getURL() === url && !w.isLoading()), 'page loaded')
    server.close()
    await api('updateSettings', { peekSidebar: true })
    await api('peekSidebar', true)
    await until(async () => await phase() === 'open' && await js("!!document.querySelector('.peek-backdrop')"), 'blurred page')
    await delay(350)
    // The backdrop must fully cover the live page even where the blur samples beyond the capture.
    for (const [x, y] of [[12, 100], [120, 12], [256, 100], [120, win.getContentBounds().height - 16]]) {
      const pixels = (await sidebar().capturePage({ x, y, width: 4, height: 4 })).toBitmap()
      assert.ok(pixels.length)
      for (let i = 3; i < pixels.length; i += 4) assert.equal(pixels[i], 255, `page visible through sidebar at ${x},${y}`)
    }
    await leave()
    await until(async () => !await phase(), 'dismiss after checking blur')
    newPath.click()
    await until(async () => await phase() === 'open' && await focused(), 'fresh path over a page')
    console.log('Passed floating New Path, repeated focus, Escape and native control hover')
  }
  run().then(() => app.exit(0)).catch(fail)
}
