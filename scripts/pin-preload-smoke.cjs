// Run after npm run build with node scripts/pin-preload-smoke.cjs.
// Launch Electron without a debugger, which would mark all pages as captured.
const assert = require('node:assert/strict')
const { createServer } = require('node:http')
const { join } = require('node:path')

if (!process.versions.electron) {
  const { mkdtempSync, rmSync } = require('node:fs')
  const { tmpdir } = require('node:os')
  const { spawnSync } = require('node:child_process')
  const dir = mkdtempSync(join(tmpdir(), 'cooper-pin-preload-'))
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
  assert.equal(process.env.COOPER_E2E, '1')
  const { app, webContents } = require('electron')
  const fail = e => { console.error(e); app.exit(1) }
  process.on('uncaughtException', fail)
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
  const hits = []
  const server = createServer((req, res) => {
    hits.push(req.url)
    if (req.url === '/attachment') {
      res.setHeader('Content-Disposition', 'attachment; filename="cooper-test.txt"')
      return res.end('test')
    }
    res.setHeader('Content-Type', 'text/html')
    setTimeout(() => res.end('<title>Pin fixture</title>ready'), 350)
  })
  const sidebar = () => webContents.getAllWebContents().find(w => w.getURL().endsWith('/index.html'))
  const api = (name, ...args) => sidebar().executeJavaScript(`cooper.${name}(...${JSON.stringify(args)})`)
  async function until(test) {
    const end = performance.now() + 10000
    while (performance.now() < end) {
      if (await test()) return
      await delay(10)
    }
    throw Error('Timeout ' + test + ' ' + JSON.stringify(hits))
  }
  async function run() {
    await new Promise(r => server.listen(0, '127.0.0.1', r))
    const origin = 'http://127.0.0.1:' + server.address().port
    const mode = process.env.PIN_MODE || 'smart'
    const db = new (require('node:sqlite').DatabaseSync)(join(app.getPath('userData'), 'cooper.db'))
    db.exec(`CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE spaces(id TEXT PRIMARY KEY, name TEXT, isolated INTEGER, ord INTEGER, created_at INTEGER);
      INSERT INTO spaces VALUES('profile','Test',0,0,1);
      CREATE TABLE pins(id TEXT PRIMARY KEY, space_id TEXT, pinned_url TEXT, url TEXT, title TEXT, custom_title INTEGER, favicon TEXT, ord INTEGER, created_at INTEGER);
      INSERT INTO pins VALUES('pin','profile','${origin}/home','${origin}/away','Pin',0,NULL,0,1);
      INSERT INTO spaces VALUES('other','Other',0,1,2);
      INSERT INTO pins VALUES('otherPin','other','${origin}/inactive','${origin}/inactive','Other',0,NULL,0,1);
      INSERT INTO pins VALUES('download','profile','${origin}/attachment','${origin}/attachment','Download',0,NULL,1,2);
      INSERT INTO meta VALUES('activeSpaceId','profile');
      INSERT INTO meta VALUES('onboardingDone','1')`)
    db.prepare("INSERT INTO meta VALUES('settings',?)").run(JSON.stringify({pinPreload:mode,httpsFirst:false,memoryMode:'performance'}))
    db.close()
    const start = performance.now()
    require(join(__dirname, '..', process.env.PIN_BUILD || 'out', 'main/index.js'))
    await until(() => sidebar() && !sidebar().isLoading())
    const startup = Math.round(performance.now() - start)
    const page = () => webContents.getAllWebContents().find(w => [origin + '/home', origin + '/away'].includes(w.getURL()))
    let escaped = false
    require('electron').session.defaultSession.on('will-download', event => {
      if (!event.defaultPrevented) escaped = true
      event.preventDefault()
    })
    await delay(4200)
    const idleMiB = Math.round(app.getAppMetrics().reduce((n,p) => n + p.memory.workingSetSize,0)/1024)
    const state = await api('ready')
    assert.deepEqual(state.loadingPinIds, [])
    assert.deepEqual(state.livePinIds, [])
    assert.equal(state.pins[0].url, origin + '/away')
    if (mode === 'off') assert.equal(hits.length, 0)
    else {
      await until(() => page() && !page().isLoading())
      assert.equal(page().getURL(), origin + '/home')
      assert.equal(page().isAudioMuted(), true)
    }
    const before = page()
    const click = performance.now()
    await api('selectPin', 'pin')
    await until(() => page() && !page().isLoading())
    const ready = Math.round(performance.now() - click)
    if (before) assert.equal(page(), before)
    assert.equal(page().isAudioMuted(), false)
    assert.equal((await api('ready')).activePinId, 'pin')
    const ram = Math.round(app.getAppMetrics().reduce((n,p) => n + p.memory.workingSetSize,0)/1024)
    console.log({mode, startup, ready, idleMiB, ram, hits})
    await api('unloadPin', 'pin')
    await delay(4000)
    assert.ok(!page())
    assert.ok(!hits.includes('/inactive'))
    if (mode !== 'off') {
      await until(() => hits.includes('/attachment'))
      await delay(500)
      assert.equal(escaped, false)
      assert.deepEqual((await api('ready')).downloads, [])
      assert.equal(hits.filter(path => path === '/attachment').length, 1)
    }
    app.exit(0)
  }
  run().catch(fail)
}
