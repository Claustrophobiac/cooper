// Run after npm run build with node scripts/palette-smoke.cjs.
// Launch Electron without a debugger, which would mark all pages as captured.
const assert = require('node:assert/strict')
const { createServer } = require('node:http')
const { join } = require('node:path')

if (!process.versions.electron) {
  const { mkdtempSync, rmSync } = require('node:fs')
  const { tmpdir } = require('node:os')
  const { spawnSync } = require('node:child_process')
  const dir = mkdtempSync(join(tmpdir(), 'cooper-palette-'))
  const env = { ...process.env, COOPER_E2E: '1' }
  delete env.ELECTRON_RUN_AS_NODE
  try {
    const result = spawnSync(require('electron'), ['--user-data-dir=' + dir, __filename], {
      env,
      stdio: 'inherit',
      timeout: 60000
    })
    process.exitCode = result.status ?? 1
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
} else {
  const { app, webContents } = require('electron')
  const fail = (e) => {
    console.error(e)
    app.exit(1)
  }
  process.on('uncaughtException', fail)
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const server = createServer((req, res) => res.end('<title>Test ' + req.url + '</title>'))
  const view = (hash) => webContents.getAllWebContents().find((w) => w.getURL().endsWith('/index.html' + hash))
  const api = (name, ...args) => view('').executeJavaScript(`cooper.${name}(...${JSON.stringify(args)})`)
  const read = (code) => view('#palette').executeJavaScript(code)
  const title = () => read('document.querySelector(".palette-row[aria-selected=true] .palette-title")?.textContent')
  const visible = () => read('!!document.querySelector(".palette-input")')
  async function until(test, label) {
    const end = Date.now() + 5000
    while (Date.now() < end) {
      if (await test()) return
      await delay(40)
    }
    throw Error('Timed out waiting for ' + label + ' ' + (await read('document.body.innerText')))
  }
  async function open() {
    await api('openPalette')
    await until(() => view('#palette') && visible(), 'open')
    await until(() => read('document.activeElement.classList.contains("palette-input")'), 'focus')
  }
  async function query(value) {
    await read(
      `(()=>{const input=document.querySelector('.palette-input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}))})()`
    )
    await delay(90)
  }
  async function key(keyCode, modifiers = []) {
    for (const type of ['keyDown', 'keyUp']) view('#palette').sendInputEvent({ type, keyCode, modifiers })
    await delay(100)
  }
  async function run() {
    await new Promise((r) => server.listen(0, '127.0.0.1', r))
    const origin = 'http://127.0.0.1:' + server.address().port
    require(join(__dirname, '../out/main/index.js'))
    await until(() => view('') && !view('').isLoading(), 'sidebar')
    await delay(600)
    await api('openInput', origin + '/first')
    await delay(400)
    await open()
    await query('new tab')
    assert.equal(await title(), 'New Path')
    await key('K', [process.platform === 'darwin' ? 'meta' : 'control'])
    await until(async () => (await title()) === 'Add to Favorites', 'secondary actions')
    await key('Enter')
    await key('Escape')
    await open()
    assert.equal(await title(), 'New Path')
    await query('new space Design')
    await key('Enter')
    await until(async () => (await title()) === 'Show Space in Sidebar', 'created Space')
    await query('new folder')
    await key('Enter')
    await query('Research')
    await key('Enter')
    await query('move current')
    await key('Enter')
    await until(async () => !(await visible()), 'move')
    const snapshot = await api('ready')
    const folder = snapshot.folders.find((f) => f.name === 'Research')
    assert.equal(folder.sectionId, snapshot.sections.find((sec) => sec.name === 'Design').id)
    assert.equal(snapshot.paths.find((p) => p.id === snapshot.currentPathId).folderId, folder.id)
    await open()
    await query('enable pip')
    await key('Enter')
    assert.equal((await api('getSettings')).pictureInPicture, true)
    await query('turn off auto picture in picture')
    await key('Enter')
    await key('Enter')
    assert.equal((await api('getSettings')).floatingVideo, false)
    assert.equal((await api('getSettings')).pictureInPicture, true)
    await query('/pip')
    await key('Enter')
    assert.equal((await api('getSettings')).pictureInPicture, false)
    await query('/high contrast')
    const before = (await api('getSettings')).highContrastText
    await key('Enter')
    assert.equal((await api('getSettings')).highContrastText, !before)
    await query('new branch ' + origin + '/second')
    await key('Enter')
    const after = await api('ready')
    assert.equal(
      after.paths.flatMap((p) => p.nodes).find((n) => n.id === after.currentNodeId).parentId,
      snapshot.currentNodeId
    )
    await open()
    await query('first')
    await until(async () => await read('!!document.querySelector(".command-more")'), 'page result')
    await key('K', [process.platform === 'darwin' ? 'meta' : 'control'])
    await query('rename path')
    await key('Enter')
    await query('Planning')
    await key('Enter')
    assert.equal((await api('ready')).paths.find((p) => p.id === snapshot.currentPathId).title, 'Planning')
    await open()
    await query('>high contrast')
    await key('K', [process.platform === 'darwin' ? 'meta' : 'control'])
    await query('assign')
    await key('Enter')
    await key('T', [process.platform === 'darwin' ? 'meta' : 'control'])
    assert.match(await read('document.body.innerText'), /Already assigned/)
    await key('F8')
    await until(async () => (await api('getSettings')).shortcuts.highContrastText === 'F8', 'custom shortcut')
    await key('Escape')
    const active = webContents.getAllWebContents().find((w) => w.getURL() === origin + '/second')
    active.focus()
    for (const type of ['keyDown', 'keyUp']) active.sendInputEvent({ type, keyCode: 'F8' })
    await until(async () => (await api('getSettings')).highContrastText === before, 'shortcut invocation')
    await key('Escape')
    await open()
    await query('/memory usage')
    await key('Enter')
    await query('saver')
    await key('Enter')
    assert.equal((await api('getSettings')).memoryMode, 'saver')
    await key('Escape')
    await query('/default zoom')
    await key('Enter')
    await query('125')
    await key('Enter')
    assert.equal((await api('getSettings')).defaultZoom, 125)
    await key('Escape')
    const beforeBlocking = (await api('getSettings')).adBlock
    await query('disable adblock')
    await key('Enter')
    const focusedSetting = (label) =>
      view('#settings')?.executeJavaScript(
        `document.activeElement.querySelector('.settings-row-label')?.textContent.includes(${JSON.stringify(label)})`
      )
    await until(() => focusedSetting('Block ads and trackers'), 'privacy setting')
    assert.equal((await api('getSettings')).adBlock, beforeBlocking)
    await api('closeSettings')
    await open()
    await query('/password lock')
    await key('Enter')
    await until(() => focusedSetting('Lock after inactivity'), 'password setting')
    await api('closeSettings')
    await open()
    await query('@Design')
    assert.equal(await title(), 'Design')
    await key('Escape')
    const { mkdirSync, writeFileSync } = require('node:fs')
    const dir = join(app.getPath('userData'), 'palette-extension')
    mkdirSync(dir)
    const logo = require('electron').nativeImage.createFromBitmap(Buffer.alloc(32 * 32 * 4, 255), {
      width: 32, height: 32
    })
    writeFileSync(join(dir, 'icon.png'), logo.toPNG())
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({
      manifest_version: 3,
      name: 'Palette Test Extension',
      version: '1.0',
      action: { default_popup: 'popup.html', default_icon: 'icon.png' }
    }))
    writeFileSync(join(dir, 'popup.html'), '<title>Palette popup</title>')
    const extension = await view('').session.extensions.loadExtension(dir)
    await open()
    await query(extension.name)
    assert.equal(await title(), extension.name)
    await until(() => read(
      'document.querySelector(".palette-row[aria-selected=true] .command-icon img")?.naturalWidth === 32'
    ), 'extension logo')
    await key('Enter')
    await until(() => webContents.getAllWebContents().some(
      (w) => w.getURL() === extension.url + 'popup.html'
    ), 'extension popup')
    assert.equal(await visible(), false)
    console.log('Passed palette actions, favorites, creation, moves, preferences, branches, page actions and extension launch')
  }
  run()
    .then(() => app.exit(0))
    .catch(fail)
}
