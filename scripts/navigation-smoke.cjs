// Run after npm run build with node scripts/navigation-smoke.cjs.
// Launch Electron without a debugger, which would mark all pages as captured.
const assert = require('node:assert/strict')
const { createServer } = require('node:http')
const { join } = require('node:path')

if (!process.versions.electron) {
  const { mkdtempSync, rmSync } = require('node:fs')
  const { tmpdir } = require('node:os')
  const { spawnSync } = require('node:child_process')
  const dir = mkdtempSync(join(tmpdir(), 'cooper-navigation-'))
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
  let failures = 0
  let posts = 0
  let homeHeaders
  const server = createServer((req, res) => {
    if (req.url === '/home') homeHeaders = req.headers
    if (req.url === '/signals') {
      return res.end(JSON.stringify([req.headers['sec-gpc'], req.headers.dnt]))
    }
    if (req.url === '/failed' && !failures++) return res.writeHead(503).end('Temporary error')
    if (req.method === 'POST') posts++
    if (req.url === '/media.wav') {
      const wav = Buffer.alloc(844)
      wav.write('RIFF')
      wav.writeUInt32LE(wav.length - 8, 4)
      wav.write('WAVEfmt ', 8)
      wav.writeUInt32LE(16, 16)
      wav.writeUInt16LE(1, 20)
      wav.writeUInt16LE(1, 22)
      wav.writeUInt32LE(8000, 24)
      wav.writeUInt32LE(8000, 28)
      wav.writeUInt16LE(1, 32)
      wav.writeUInt16LE(8, 34)
      wav.write('data', 36)
      wav.writeUInt32LE(800, 40)
      wav.fill(128, 44)
      return res.writeHead(200, { 'Content-Type': 'audio/wav' }).end(wav)
    }
    if (req.url === '/private') return res.writeHead(302, { Location: '/login' }).end()
    res.setHeader('Content-Type', 'text/html')
    res.end(`<!doctype html><title>Fixture</title>
      <style>a{display:block;padding:8px}</style>
      <a id="a" href="/watch?v=a">Video A</a>
      <a id="b" href="/watch?v=b">Video B</a>
      <a id="time" href="/watch?v=b&t=3">Timestamp</a>
      <a id="failed" href="/failed">Retry</a>
      <a id="private" href="/private">Private</a>
      <a id="login" href="/login">Log in</a>
      <a id="done" href="/dashboard">Return</a>
      <form action="/results"><input name="q" value="coffee"><button>Search</button></form>
      <form action="/submitted" method="post"><input name="q" value="coffee"><button id="post">Send</button></form>
      <script>
        for (const el of document.querySelectorAll('a:not(#private,#failed)')) el.onclick = event => {
          event.preventDefault()
          history.pushState({}, '', el.href)
        }
      </script>`)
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
    const current = async () => (await api('ready')).currentNodeId
    const nodes = async () => (await api('ready')).paths.flatMap(t => t.nodes)
    async function click(path, id) {
      await until(() => view(path) && !view(path).isLoading(), path)
      const wc = view(path)
      wc.focus()
      // A restored history entry can expose its URL before its first frame is ready for input.
      const { x, y } = await wc.executeJavaScript(`(async () => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        const target = document.querySelector('${id}')
        const r = target.getBoundingClientRect()
        const x = Math.floor(r.x + r.width / 2)
        const y = Math.floor(r.y + r.height / 2)
        if (!target.contains(document.elementFromPoint(x, y))) throw new Error('Target is obscured: ${id}')
        return { x, y }
      })()`)
      for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 })
      await delay(300)
    }
    await api('updateSettings', { httpsFirst: false, sameSiteLinks: 'branch' })
    await api('openInput', origin + '/home')
    await until(() => view('/home') && !view('/home').isLoading(), 'home')
    const agent = homeHeaders['user-agent']
    assert.equal(await view('/home').executeJavaScript('navigator.userAgent'), agent)
    assert.ok(agent.includes(' Chrome/' + process.versions.chrome + ' '))
    assert.doesNotMatch(agent, / (Cooper[^ ]*|Electron)\//i)
    assert.equal(homeHeaders['sec-gpc'], undefined)
    assert.equal(homeHeaders.dnt, undefined)
    assert.equal(await view('/home').executeJavaScript('navigator.globalPrivacyControl === true'), false)
    const signals = () => view('/home').executeJavaScript("fetch('/signals', { cache: 'no-store' }).then(r => r.json())")
    await api('updateSettings', { globalPrivacyControl: true })
    assert.deepEqual(await signals(), ['1', '1'])
    await api('updateSettings', { globalPrivacyControl: false })
    assert.deepEqual(await signals(), [null, null])
    console.log('Passed browser identity and privacy header preferences')
    // Check what a real extension sees when a page opens a native login window.
    const { BrowserWindow } = require('electron')
    const { mkdirSync, writeFileSync } = require('node:fs')
    const dir = join(app.getPath('userData'), 'tabs-probe')
    mkdirSync(dir)
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({
      name: 'Tabs probe', version: '1', manifest_version: 3, permissions: ['tabs'],
      host_permissions: ['https://*/*'], background: { service_worker: 'worker.js' }
    }))
    writeFileSync(join(dir, 'worker.js'), `
      chrome.runtime.onMessage.addListener((query, sender, respond) => {
        chrome.permissions.contains(query).then(respond)
        return true
      })
    `)
    writeFileSync(join(dir, 'probe.html'), '<html></html>')
    const opener = view('/home')
    const { session } = opener
    const extension = await session.extensions.loadExtension(dir)
    const probe = new BrowserWindow({ show: false, webPreferences: { session } })
    await probe.loadURL('chrome-extension://' + extension.id + '/probe.html')
    const tabs = () => probe.webContents.executeJavaScript('new Promise(resolve => chrome.tabs.query({}, resolve))')
    const contains = query => probe.webContents.executeJavaScript(
      `new Promise(resolve => chrome.permissions.contains(${JSON.stringify(query)}, resolve))`)
    const origins = ['https://account.proton.me/*', 'https://pass.proton.me/*']
    assert.equal(await contains({ origins }), true)
    assert.equal(await probe.webContents.executeJavaScript(
      `chrome.runtime.sendMessage(${JSON.stringify({ origins })})`), true)
    console.log('Passed extension page and service worker host checks')
    assert.equal(await contains({ origins: [...origins, 'http://example.com/*'] }), false)
    assert.equal(await contains({ origins, permissions: ['privacy'] }), false)
    await api('updateSettings', { nativeSignIn: true })
    await opener.executeJavaScript("void window.open('/login', 'login', 'width=600,height=500')", true)
    await until(() => view('/login') && !view('/login').isLoading(), 'login popup')
    const popup = view('/login')
    const popupId = popup.id
    const visible = await tabs()
    const loginTab = visible.find(tab => tab.id === popupId)
    assert.equal(loginTab?.url, origin + '/login')
    assert.equal(loginTab.active, true)
    assert.notEqual(loginTab.windowId, visible.find(tab => tab.id === opener.id).windowId)
    assert.equal(await popup.executeJavaScript('!!window.opener'), true)
    BrowserWindow.fromWebContents(popup).close()
    await until(async () => !(await tabs()).some(tab => tab.id === popupId), 'popup tab removal')
    await api('updateSettings', { nativeSignIn: false })
    console.log('Passed native login popup extension visibility and cleanup')

    const home = await current()
    await click('/home', '#a')
    const a = await current()
    assert.notEqual(a, home)
    const owner = view('/watch?v=a')
    await owner.executeJavaScript("void window.open('/login','sheet','popup')", true)
    await until(() => view('/login') && !view('/login').isLoading(), 'sign-in sheet')
    const sheet = view('/login')
    const attached = () => require('electron').BaseWindow.getAllWindows().some(win =>
      win.contentView.children.some(child => child.webContents === sheet))
    await until(attached, 'Peek opening handoff')
    const signInShell = () => webContents.getAllWebContents().find(w => w.getURL().endsWith('#peek'))
    await until(() => signInShell()?.executeJavaScript(`
      document.querySelector('.link-peek-bar[data-sign-in] .link-peek-title')?.textContent === ${JSON.stringify(origin)}
    `), 'sign-in origin in Peek toolbar')
    assert.equal(BrowserWindow.fromWebContents(sheet), BrowserWindow.fromWebContents(owner))
    assert.equal(await sheet.executeJavaScript('!!window.opener'), true)
    assert.equal(attached(), true)
    assert.deepEqual((await api('ready')).signInIds, [a])
    const sheetId = sheet.id
    const activeTab = async id => (await tabs()).find(tab => tab.id === id)?.active
    assert.equal(await activeTab(sheetId), true)
    assert.equal(await activeTab(owner.id), false)
    await sheet.executeJavaScript("window.step = 'verification'")
    await api('selectNode', home)
    assert.equal(attached(), false)
    assert.equal(await activeTab(sheetId), false)
    await api('selectNode', a)
    assert.equal(attached(), true)
    assert.equal(await activeTab(sheetId), true)
    assert.equal(await sheet.executeJavaScript('window.step'), 'verification')
    await api('selectNode', home)
    await sheet.executeJavaScript('window.close()').catch(() => {})
    await until(() => sheet.isDestroyed(), 'provider close')
    assert.deepEqual((await api('ready')).signInIds, [])
    assert.equal(await current(), home)
    await api('selectNode', a)
    await owner.executeJavaScript("void window.open('/login','retry','popup')", true)
    await until(() => signInShell()?.executeJavaScript(`
      document.querySelector('.link-peek-frame')?.dataset.phase === 'open'
    `), 'settled sign-in frame')
    const shell = signInShell()
    const retry = view('/login')
    assert.equal(await shell.executeJavaScript(`!!document.querySelector('[aria-label="Copy link"]')`), false)
    await shell.executeJavaScript(`document.querySelector('.link-peek-backdrop').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`)
    assert.deepEqual((await api('ready')).signInIds, [a])
    await shell.executeJavaScript(`document.querySelector('[aria-label="Close sign-in"]').click()`)
    await until(() => shell.isDestroyed() && retry.isDestroyed(), 'Peek close and provider cleanup')
    assert.deepEqual((await api('ready')).signInIds, [])
    assert.equal(await activeTab(owner.id), true)
    assert.equal(await activeTab(sheetId), undefined)
    probe.destroy()
    session.extensions.removeExtension(extension.id)
    console.log('Passed tab-scoped sign-in, Peek controls, verification state and background completion')
    await click('/watch?v=a', '#b')
    const b = await current()
    assert.notEqual(a, b)
    assert.equal((await nodes()).find(n => n.id === b).parentId, a)
    assert.ok(view('/watch?v=a'))
    assert.equal((await api('ready')).canGoBack, false)
    await api('back')
    assert.equal(await current(), b)
    await click('/watch?v=b', '#time')
    assert.equal(await current(), b)
    await api('back')
    await until(() => view('/watch?v=b'), 'page-local Back')
    await api('forward')
    await until(() => view('/watch?v=b&t=3'), 'page-local Forward')
    await click('/watch?v=b&t=3', '#a')
    assert.equal(await current(), a)
    await click('/watch?v=a', '#b')
    assert.equal(await current(), b)
    assert.equal((await nodes()).length, 3)
    console.log('Passed independent links, parent preservation, history and reuse')

    await api('selectNode', home)
    await click('/home', '#private')
    const login = await current()
    assert.ok((await api('ready')).detourNodeIds.includes(login))
    await api('selectNode', a)
    await api('selectNode', login)
    await click('/login', '#done')
    assert.equal(await current(), login)
    assert.deepEqual((await api('ready')).detourNodeIds, [])
    await api('closeNode', login, 'page')
    assert.equal(await current(), a)
    await api('selectNode', home)
    await click('/home', '#login')
    assert.equal(await current(), home)
    await api('back')
    await until(() => view('/home'), 'sign-in cancellation')
    console.log('Passed sign-in continuity, cancellation and close selection')

    const overlay = hash => webContents.getAllWebContents().find(w => w.getURL().endsWith('#' + hash))
    const press = async (hash, label) => {
      await until(async () => {
        const wc = overlay(hash)
        if (!wc || wc.isLoading()) return false
        return wc.executeJavaScript(`(() => {
          const button = [...document.querySelectorAll('button')].find(b => b.textContent.includes(${JSON.stringify(label)}))
          if (!button) return false
          // A programmatic click can succeed even when the menu clips every row.
          if (button.closest('[role="menu"]')) {
            button.scrollIntoView({ block: 'nearest' })
            const r = button.getBoundingClientRect()
            if (!button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) return false
          }
          button.click()
          return true
        })()`)
      }, label)
    }
    const compatibility = api('nodeMenu', home, { open: false })
    await press('path-menu', 'Site Settings')
    await press('path-menu', 'Site compatibility')
    await press('path-menu', 'Use standard referrer policy')
    await compatibility
    await until(() => view('/home') && !view('/home').isLoading(), 'compatibility reload')
    assert.equal((await api('getSettings')).trimReferrer, true)
    console.log('Passed temporary site control without changing global settings')
    const picked = api('nodeMenu', home, { open: false })
    await press('path-menu', 'Site Settings')
    await press('path-menu', 'Stay on same page')
    await picked
    assert.equal((await api('getSettings')).linkExceptions['127.0.0.1'], 'replace')
    // Exercise the Windows top-left menu through its renderer API on either OS.
    const appMenu = api('appMenu', { x: 12, y: 40 })
    await press('path-menu', 'History')
    await until(() => overlay('path-menu').executeJavaScript(`(() => {
      const panel = document.querySelector('[role="menu"][aria-label="History"]')
      return !!panel && panel.clientHeight >= panel.querySelector('button').offsetHeight
    })()`), 'visible History submenu')
    await overlay('path-menu').executeJavaScript(`
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    `)
    await appMenu
    console.log('Passed context and app menu layout')
    await click('/home', '#a')
    assert.equal(await current(), home)
    await api('back')
    await until(() => view('/home'), 'override Back')
    await api('openSettings', 'browsing')
    await press('settings', 'Website exceptions')
    const settings = overlay('settings')
    await until(() => settings.executeJavaScript(`!!document.querySelector('select[aria-label="Links within 127.0.0.1"]')`), 'exception row')
    await settings.executeJavaScript(`(() => {
      const select = document.querySelector('select[aria-label="Links within 127.0.0.1"]')
      select.value = ''
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
    await until(async () => !Object.keys((await api('getSettings')).linkExceptions).length, 'reset exception')
    await api('closeSettings')
    await click('/home', 'button')
    assert.notEqual(await current(), home)
    assert.ok(view('/results?q=coffee'))
    console.log('Passed website override and GET search')

    // Exercise the real memory timer without allocating enough RAM to pressure the host.
    const now = Date.now
    Date.now = () => now() + 3600000
    process.getSystemMemoryInfo = () => ({ total: 32000000, free: 200000 })
    await until(async () => !(await api('ready')).liveNodeIds.includes(b), 'automatic unloading', 20000)
    await api('selectNode', b)
    await until(() => view('/watch?v=b&t=3') && !view('/watch?v=b&t=3').isLoading(), 'restored page')
    await api('back')
    await until(() => view('/watch?v=b'), 'restored history')
    assert.equal(await current(), b)
    console.log('Passed automatic unload and page-local history restoration')
    Date.now = now
    process.getSystemMemoryInfo = () => ({ total: 32000000, free: 20000000 })
    await click('/watch?v=b', '#failed')
    const failed = await current()
    assert.notEqual(failed, b)
    await api('reload')
    await until(() => failures === 2 && !view('/failed')?.isLoading(), 'retry')
    assert.equal(await current(), failed)
    await click('/failed', '#post')
    assert.equal(posts, 1)
    assert.equal(await current(), failed)
    console.log('Passed failed child retry and single POST')

    await api('selectNode', b)
    const before = (await nodes()).length
    const advance = async (from, to) => {
      await view('/watch?v=' + from).executeJavaScript(`(() => {
        const v = document.createElement('video')
        document.body.append(v)
        v.muted = true
        v.src = '/media.wav'
        v.onended = () => history.pushState({}, '', '/watch?v=${to}')
        return v.play()
      })()`, true)
      await until(() => view('/watch?v=' + to), 'autoplay')
    }
    await advance('b', 'c')
    assert.equal((await nodes()).length, before + 1)
    const player = await current()
    await advance('c', 'd')
    assert.equal(await current(), player)
    assert.equal((await nodes()).length, before + 1)
    assert.equal((await api('ready')).canGoBack, false)
    console.log('Passed autoplay child reuse')
    // The visible collapsed ancestor takes over the active tab's highlight.
    const pathId = (await api('ready')).currentPathId
    await api('createFolder', pathId)
    const folderId = (await api('ready')).paths.find(p => p.id === pathId).folderId
    await api('createSection', { folderId, stay: true })
    const sectionId = (await api('ready')).folders.find(f => f.id === folderId).sectionId
    await api('selectNode', player)
    async function expectActiveRow(kind) {
      await until(() => sidebar().executeJavaScript(`(() => {
        const rows = document.querySelectorAll('.paths .row[data-active]')
        if (rows.length !== 1 || !rows[0].classList.contains('${kind}-row')) return false
        const icon = rows[0].querySelector('.hidden-tab-icon .favicon')
        return '${kind}' === 'node' ? !icon : !!icon && !!rows[0].title
      })()`), 'single active ' + kind + ' row')
    }
    await expectActiveRow('node')
    await api('toggleFolder', folderId)
    await expectActiveRow('folder')
    await api('toggleSection', sectionId)
    await expectActiveRow('section')
    await api('toggleSection', sectionId)
    await expectActiveRow('folder')
    await api('toggleFolder', folderId)
    await expectActiveRow('node')
    console.log('Passed active tab indicator in collapsed folders and Spaces')
    // Only synthetic HTML in this temporary profile. No real provider requests.
    {
      session.protocol.handle('https', request => {
        const url = new URL(request.url)
        if (!['mail.google.com','accounts.google.com'].includes(url.hostname)) return new Response('',{status:404})
        return new Response('<!doctype html><title>Test inbox</title><input id="draft">',{headers:{'Content-Type':'text/html'}})
      })
      const base = 'https://mail.google.com/mail/u/'
      const first = base + '0/#inbox/message'
      const second = base + '1/#inbox'
      const get = url => webContents.getAllWebContents().find(w => w.getURL() === url)
      for (const pin of [true,false]) {
        await api(pin ? 'pinUrl' : 'openInput', first)
        await until(()=>get(first) && !get(first).isLoading(),'first mail')
        const init = await api('ready')
        const id = pin ? init.activePinId : init.currentNodeId
        const selected = async () => {
          const snap=await api('ready')
          return (pin ? snap.pins : snap.paths.flatMap(p=>p.nodes)).find(n=>n.id===id)?.url
        }
        const start = get(first)
        await start.executeJavaScript("document.querySelector('input').value='unsaved'")
        const login='https://accounts.google.com/AddSession'
        await start.executeJavaScript('void window.open('+JSON.stringify(login)+')',true)
        await until(() => get(login) && !get(login).isLoading(), 'account picker')
        await until(() => signInShell()?.executeJavaScript(`
          document.querySelector('.link-peek-frame')?.dataset.phase === 'open'
        `), 'mailbox Peek opening')
        await get(login).executeJavaScript('location.href='+JSON.stringify(second)).catch(()=>{})
        await until(async()=>await selected()===second && !(await api('ready')).signInIds.length,'handoff')
        await until(()=>get(second) && !get(second).isLoading(),'second inbox')
        await get(second).executeJavaScript('void window.open('+JSON.stringify(base+'0/')+')',true)
        await until(async()=>await selected()===first,'restore account')
        assert.equal(await start.executeJavaScript("document.querySelector('input').value"),'unsaved')
        await start.executeJavaScript('void window.open('+JSON.stringify(login)+')',true)
        await until(()=>get(login) && !get(login).isLoading(),'second sign-in')
        const flow=get(login)
        if(pin) await api('unpin',id,false)
        else await api('closeNode',id,'page')
        await until(()=>flow.isDestroyed() && start.isDestroyed() && !get(second),'owner cleanup')
        console.log('Passed mailbox handoff, draft preservation, and cleanup for '+(pin?'pin':'tab'))
      }
    }
  }
  run().then(() => app.exit(0)).catch(fail)
}
