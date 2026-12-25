// Run after npm run build. Use an empty disposable profile and stub the native consent dialog.
const assert = require('node:assert/strict')
const http = require('node:http')
const { join } = require('node:path')
const { mkdtempSync, rmSync, readFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { spawnSync, execFile } = require('node:child_process')
const { promisify } = require('node:util')

if (!process.versions.electron) {
  const dir = mkdtempSync(join(tmpdir(), 'cooper-agent-test-'))
  const env = { ...process.env, COOPER_E2E: '1' }
  delete env.ELECTRON_RUN_AS_NODE
  try {
    const child = spawnSync(require('electron'), ['--user-data-dir=' + dir, __filename],
      { env, stdio: 'inherit', timeout: 120000 })
    process.exitCode = child.status ?? 1
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
} else {
  const { app, webContents, dialog, clipboard, session } = require('electron')
  const { Client } = require('@modelcontextprotocol/sdk/client/index.js')
  const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js')
  const view = hash => webContents.getAllWebContents().find(w => w.getURL().endsWith('/index.html' + hash))
  const sidebar = code => view('').executeJavaScript(code)
  const settings = code => view('#settings').executeJavaScript(code)
  async function until(test, label) {
    for (let n = 0; n < 120; n++) {
      if (await test()) return
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    throw Error('Timed out waiting for ' + label)
  }
  async function startFixtureServer(getOtherBaseUrl) {
    const server = http.createServer((req, res) => {
      const otherBaseUrl = getOtherBaseUrl()
      if (req.url === '/set-cookie') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Set-Cookie': 'agent_token=alpha-only; Path=/'
        })
        res.end('<!doctype html><html><head><title>Cookie Set</title></head><body><h1>Cookie Set</h1></body></html>')
        return
      }
      if (req.url === '/cookies') {
        const cookie = req.headers.cookie || 'none'
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(`<!doctype html><html><head><title>Cookies</title></head><body><h1>Cookies: ${cookie}</h1></body></html>`)
        return
      }
      if (req.url === '/never.png') return // Holds the load event open forever.
      const extra = {
        '/slow': '<h1>Slow page ready</h1><img src="/never.png">',
        '/framed': '<h1>Framed page</h1><iframe src="/redirect-other"></iframe>',
        '/embed': `<h1>Outer page</h1><div style="height:120px"></div><iframe src="${otherBaseUrl}/pay" style="margin-left:60px;border:7px solid;padding:5px;width:320px;height:200px"></iframe>
          <iframe src="/inner" style="width:300px;height:120px"></iframe><iframe src="${otherBaseUrl}/pay" style="display:none"></iframe>`,
        '/inner': '<p>Same-site words</p><button>Inner button</button>',
        '/private': `<label>Card <input name="cardnumber" value="4242 4242 4242 4242"></label><input id="user_cvv" value="987"><input aria-label="City" value="Istanbul">
          <p>Paid with 4111 1111 1111 1111</p><a href="/x?token=LINKTOKEN">Reset</a><iframe srcdoc="<p>Framed words</p>"></iframe>`,
        '/target': `<div style="height:300px"></div><button id="go" style="margin-left:500px;width:60px;height:24px"
          onclick="document.title='HIT'">Go</button>`,
        '/covered': `<button id="go" onclick="document.title='HIT'">Buy</button>
          <div id="banner" style="position:fixed;inset:0;background:#0008">Accept cookies</div>`,
        '/label': `<label style="position:relative;display:block;width:200px;height:40px"><input id="go" type="checkbox"
          onchange="document.title='HIT'" style="position:absolute;inset:0"><span style="position:absolute;inset:0;background:#eee">Agree</span></label>`,
        '/wrapped': `<p style="width:120px;margin:0;font:16px/40px monospace">aaaaaaa <a id="go" href="#x"
          onclick="document.title='HIT'">bb cccccccccccc</a></p>`
      }[req.url.split('?')[0]]
      if (extra) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end('<!doctype html><title>Extra</title><body style="margin:0">' + extra + '</body>')
        return
      }
      if (req.url === '/redirect-other') {
        res.writeHead(302, { Location: otherBaseUrl + '/' })
        res.end()
        return
      }
      if (req.url === '/devtools') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(`<!doctype html><html><head><title>DevTools Test</title>
          <meta name="viewport" content="width=device-width,initial-scale=1">
          <style>@media (max-width: 500px) { #mode::after { content: 'mobile-layout'; } }</style>
        </head><body>
          <div id="mode"></div>
          <script>
            console.log('info-beacon');
            console.warn('warn-beacon');
            console.error('error-beacon');
            fetch('/api/ok?page=2&token=supersecret').catch(() => {});
            fetch('/api/fail?api_key=leakme').catch(() => {});
          </script>
        </body></html>`)
        return
      }
      if (req.url.startsWith('/api/ok')) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'api_sid=topsecret; Path=/' })
        res.end(JSON.stringify({ ok: true }))
        return
      }
      if (req.url.startsWith('/api/fail')) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'boom' }))
        return
      }
      if (req.url === '/page2') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end('<!doctype html><html><head><title>Page Two</title></head><body><h1>Second Page</h1><p>Arrived on page two.</p></body></html>')
        return
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(`<!doctype html><html><head><title>Fixture Home</title></head><body style="margin:0;padding:24px;background:#f7f5f0">
        <h1>Cooper Test Page</h1>
        <form id="demo-form" onsubmit="event.preventDefault();document.getElementById('out').textContent='Hello '+document.getElementById('name').value">
          <label for="name">Your Name</label>
          <input id="name" type="text" placeholder="Enter name" />
          <label for="pw">Password</label>
          <input id="pw" type="password" value="super-secret-pw" />
          <input id="upload" type="file" />
          <button id="submit-btn" type="submit">Greet</button>
        </form>
        <div id="out"></div>
        <button id="delay-btn" type="button" onclick="setTimeout(()=>{const d=document.createElement('div');d.id='late';d.textContent='Loaded late';document.body.appendChild(d)},200)">Trigger Late</button>
        <button id="hover-btn" type="button" onmouseenter="document.getElementById('hover-out').textContent='Hovered!'">Hover Me</button>
        <div id="hover-out"></div>
        <div id="shadow-host"></div>
        <div id="key-out"></div>
        <script>
          const sh = document.getElementById('shadow-host').attachShadow({ mode: 'open' });
          sh.innerHTML = '<button id="shadow-btn">Shadow Action</button>';
          sh.getElementById('shadow-btn').onclick = () => { document.getElementById('out').textContent = 'Shadow Clicked'; };
          window.addEventListener('keydown', e => { if (e.key === 'Escape') document.getElementById('key-out').textContent = 'Escaped'; });
        </script>
        <a id="next-link" href="/page2">Go to page two</a>
        <div style="height:1800px"></div>
      </body></html>`)
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address()
    return { server, baseUrl: `http://127.0.0.1:${port}` }
  }
  async function run() {
    let copied, prompts = 0, allow = false, allowMode = 1
    const otherOriginServer = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      if (req.url === '/pay') {
        return res.end(`<!doctype html><body style="margin:0"><p>Payment form</p><div style="height:400px"></div>
          <form onsubmit="event.preventDefault();document.getElementById('done').textContent='Paid by '+holder.value">
          <input id="holder" aria-label="Card holder"><button>Pay now</button></form><p id="done"></p></body>`)
      }
      res.end('<!doctype html><html><head><title>Other Origin</title></head><body><h1>Other Origin</h1></body></html>')
    })
    await new Promise(resolve => otherOriginServer.listen(0, '127.0.0.1', resolve))
    const otherBaseUrl = `http://localhost:${otherOriginServer.address().port}`
    const fixture = await startFixtureServer(() => otherBaseUrl)
    const shotFile = join(tmpdir(), `cooper-shot-${Date.now()}.png`)
    clipboard.writeText = value => { copied = value }
    dialog.showMessageBox = async (_, options) => {
      if (options.message.startsWith('Undo this') || options.message.startsWith('Restore into') || options.message.startsWith('Delete this checkpoint')) return { response: 1 }
      assert.match(options.message, /^(Allow (a local tool|“[^”]+”)|Apply \d+ changes?)/)
      prompts++
      return { response: allow ? allowMode : 0 }
    }
    try {
      require(join(__dirname, '../out/main/index.js'))
      await until(() => view('') && !view('').isLoading(), 'sidebar')
      await assert.rejects(sidebar("cooper.agentAccess('enable')"))
      await sidebar("cooper.openSettings('developer')")
      await until(() => view('#settings') && settings("document.body.innerText.includes('Agent Access')"), 'developer settings')
      const toggle = "document.querySelector('.agent-manager [role=switch]')"
      assert.equal(await settings(toggle + ".getAttribute('aria-checked')"), 'false')
      await settings(toggle + '.click()')
      await until(() => settings("!!document.querySelector('.agent-apps')"), 'enabled')
      assert.equal((await settings('cooper.getSettings()')).agentAccessEnabled, true)
      await settings("cooper.agentAccess('cli')")
      const command = copied
      await settings("cooper.agentAccess('claude')")
      assert.match(copied, /^claude mcp add cooper -- /)
      assert.ok(!copied.includes('ELECTRON_RUN_AS_NODE'))
      await settings("cooper.agentAccess('codex')")
      assert.match(copied, /^codex mcp add cooper -- /)
      assert.ok(!copied.includes('ELECTRON_RUN_AS_NODE'))
      await settings("cooper.agentAccess('mcp')")
      const config = JSON.parse(copied).mcpServers.cooper
      assert.ok(!config.env)
      const cliEnv = { ...process.env, COOPER_AGENT_SESSION: `smoke-${Date.now()}` }
      const cliBaseArgs = (config.args || []).at(-1) === 'mcp' ? config.args.slice(0, -1) : (config.args || [])
      const runCli = (group, ...args) => promisify(execFile)(config.command, [...cliBaseArgs, group, ...args, '--json'], { env: cliEnv })
      const cli = (...args) => runCli('workspace', ...(args.length ? args : ['inspect']))
      const browserCli = (...args) => runCli('browser', ...args)

      await assert.rejects(cli(), /Access denied/)
      allow = true
      const read = process.platform === 'win32' ? await cli() : await promisify(execFile)('/bin/sh', ['-c', command], { env: cliEnv })
      const workspace = JSON.parse(read.stdout)
      assert.ok(workspace.profile.id)

      const client = new Client({ name: 'cooper-test', version: '1' })
      await client.connect(new StdioClientTransport(config))
      // MCP server automatically delivers Cooper's skill instructions on handshake
      assert.match(client.getInstructions() || '', /# Cooper Agent Skill/)
      assert.deepEqual((await client.listTools()).tools.map(t => t.name), [
        'workspace_inspect', 'workspace_search', 'workspace_find_duplicates', 'workspace_checkpoint', 'workspace_checkpoints', 'workspace_find_inactive', 'workspace_preview', 'workspace_apply',
        'browser_list', 'browser_open', 'browser_navigate', 'browser_snapshot', 'browser_query', 'browser_inspect_active', 'browser_screenshot', 'browser_console', 'browser_network', 'browser_viewport', 'browser_click', 'browser_hover', 'browser_press_key', 'browser_fill', 'browser_scroll', 'browser_wait', 'browser_back', 'browser_close'
      ])
      const inspect = () => client.callTool({ name: 'workspace_inspect', arguments: {} })
      const result = await inspect()
      assert.equal(JSON.parse(result.content[0].text).profile.id, workspace.profile.id)
      // 1 denied CLI + 1 allowed CLI + 1 allowed MCP pairing = 3 prompts total
      assert.equal(prompts, 3)

      const call = async (name, args = {}) => {
        const res = await client.callTool({ name, arguments: args })
        assert.ok(!res.isError, res.content[0].text)
        return JSON.parse(res.content[0].text)
      }
      // Paired sessions run workspace reads and checkpoints with zero extra prompts
      assert.equal((await call('workspace_find_inactive', { days: 30 })).days, 30)
      assert.ok(Array.isArray((await call('workspace_find_duplicates')).groups))
      assert.equal(JSON.parse((await cli('find-inactive', '--days', '60')).stdout).days, 60)
      const saved = await call('workspace_checkpoint')
      assert.deepEqual(Object.keys(saved).sort(), ['createdAt', 'id', 'tabs'])
      assert.deepEqual(JSON.parse((await cli('checkpoints')).stdout), [saved])
      assert.equal(prompts, 3)

      // Read-only active personal tab inspection ALWAYS prompts once
      await sidebar(`cooper.openInput(${JSON.stringify(fixture.baseUrl + '/page2')})`)
      await until(() => webContents.getAllWebContents().some(w => w.getURL().endsWith('/page2') && !w.isLoading()), 'personal active tab')
      const promptsBeforeActive = prompts
      const activeSnap = await call('browser_inspect_active')
      await until(() => sidebar("!!document.querySelector('.node-row[data-agent=reading],.pin-tile[data-agent=reading]')"), 'active page read mark')
      assert.equal(prompts, promptsBeforeActive + 1)
      assert.equal(activeSnap.readOnly, true)
      assert.ok(activeSnap.text.includes('Arrived on page two.'))

      // Opt-in confirm mode: denying workspace_apply prompts & discards plan
      const steps = [{ op: 'createSpace', alias: 'research', name: 'Smoke Research' }]
      await settings('cooper.updateSettings({ agentConfirmEdits: true })')
      const plan = await call('workspace_preview', { steps })
      assert.equal((await call('workspace_inspect')).spaces.length, workspace.spaces.length)
      allow = false
      await assert.rejects(cli('apply', '--plan', plan.planId), /Access denied/)
      allow = true
      await assert.rejects(cli('apply', '--plan', plan.planId), /Preview again/)

      // Default Apply-with-Undo mode: zero confirmation modal, saves checkpoint + shows Undo toast
      await settings('cooper.updateSettings({ agentConfirmEdits: false })')
      const promptsBeforeApply = prompts
      const approved = JSON.parse((await cli('preview', '--steps', JSON.stringify(steps))).stdout)
      const applied = await call('workspace_apply', { planId: approved.planId })
      assert.equal(prompts, promptsBeforeApply)
      await until(() => sidebar("!!document.querySelector('.section-row[data-agent=updating]')"), 'new Space mark')
      assert.deepEqual(await sidebar(`(() => {
        const row = document.querySelector('.section-row[data-agent=updating]')
        const root = document.documentElement
        const reduced = root.hasAttribute('data-reduce-motion')
        root.setAttribute('data-reduce-motion', '')
        const dots = row.querySelectorAll('.chevron > .agent-twist > i')
        const icon = getComputedStyle(row.querySelector('.chevron'))
        const dot = getComputedStyle(dots[0])
        const result = [getComputedStyle(row.querySelector('.node-title')).animationName,
          dot.animationName, dot.color === icon.color, dots.length, dot.transform !== 'none']
        root.toggleAttribute('data-reduce-motion', reduced)
        return result
      })()`), ['none', 'none', true, 8, true])
      assert.ok((await call('workspace_inspect')).spaces.some(s => s.id === applied.created.research))
      await until(() => sidebar("!!document.querySelector('.section-row[data-agent=updated]')"), 'settled Space mark')
      assert.equal(await sidebar("!!document.querySelector('.section-row .agent-twist')"), false)

      // summaryOnly & spaceId inspect run with zero additional prompts
      const promptsBeforeSummary = prompts
      const summary = await call('workspace_inspect', { summaryOnly: true })
      assert.equal(summary.summaryOnly, true)
      const scoped = await call('workspace_inspect', { spaceId: applied.created.research })
      assert.equal(scoped.spaces.length, 1)
      assert.equal(scoped.spaces[0].id, applied.created.research)
      assert.equal(prompts, promptsBeforeSummary)

      // Browser automation: paired client opens isolated tabs with zero extra prompts
      const promptsBeforeBrowser = prompts
      const opened = await call('browser_open', { url: fixture.baseUrl + '/' })
      assert.ok(opened.tabId.startsWith('tab_'))
      assert.equal(opened.title, 'Fixture Home')
      assert.equal(prompts, promptsBeforeBrowser)

      // Background tabs share one toolbar button and leave path space unchanged
      await until(() => sidebar("document.querySelector('.agent-trigger')?.title.startsWith('1 agent tab')"), 'agent toolbar indicator')
      assert.equal(await sidebar("!!document.querySelector('.agent-trigger[data-face] .agent-face')"), true)

      // The face works while an agent browses, then settles once it goes quiet
      await call('browser_query', { tabId: opened.tabId, selector: 'body' })
      const faceMotion = () => sidebar("getComputedStyle(document.querySelector('.agent-trigger ellipse')).animationName")
      await until(() => sidebar("document.querySelector('.agent-trigger')?.dataset.working === 'true'"), 'working face')
      const stillFace = await sidebar("document.documentElement.hasAttribute('data-reduce-motion') || matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)').matches")
      assert.equal(await faceMotion(), stillFace ? 'none' : 'agent-face-shimmer')
      await sidebar("document.documentElement.setAttribute('data-reduce-motion', '')")
      assert.equal(await faceMotion(), 'none')
      if (!stillFace) await sidebar("document.documentElement.removeAttribute('data-reduce-motion')")
      await until(() => sidebar("document.querySelector('.agent-trigger')?.dataset.face === 'rest' && !document.querySelector('.agent-trigger').dataset.working"), 'resting face')

      // Subsequent browser commands reuse session approval without additional prompts
      const listed = await call('browser_list')
      assert.equal(listed.tabs.length, 1)
      assert.equal(listed.tabs[0].tabId, opened.tabId)

      const snap = await call('browser_snapshot', { tabId: opened.tabId })
      assert.equal(snap.untrusted, true)
      assert.ok(snap.text.includes('Cooper Test Page'))
      const nameInput = snap.elements.find(e => e.name === 'Your Name')
      const pwInput = snap.elements.find(e => e.type === 'password')
      const delayBtn = snap.elements.find(e => e.name === 'Trigger Late')
      const nextLink = snap.elements.find(e => e.name === 'Go to page two')
      assert.ok(nameInput && pwInput && delayBtn && nextLink)
      assert.equal(pwInput.value, '[redacted]')
      assert.ok(!JSON.stringify(snap).includes('super-secret-pw'))

      // File inputs are strictly blocked
      const fileAttempt = await client.callTool({
        name: 'browser_fill',
        arguments: { tabId: opened.tabId, selector: '#upload', value: '/etc/passwd' }
      })
      assert.equal(fileAttempt.isError, true)
      assert.match(fileAttempt.content[0].text, /File inputs cannot be filled/)

      // Fill and submit form
      await call('browser_fill', { tabId: opened.tabId, ref: nameInput.ref, value: 'Ada', submit: true })
      const afterFill = await call('browser_snapshot', { tabId: opened.tabId })
      assert.ok(afterFill.text.includes('Hello Ada'))

      // Click delayed button and wait for text
      await call('browser_click', { tabId: opened.tabId, ref: delayBtn.ref })
      const waited = await call('browser_wait', { tabId: opened.tabId, text: 'Loaded late', timeoutMs: 3000 })
      assert.equal(waited.matched, true)

      // Shadow DOM click, hover, and press_key (Escape)
      const shadowSnap = await call('browser_snapshot', { tabId: opened.tabId })
      const shadowBtn = shadowSnap.elements.find(e => e.name === 'Shadow Action')
      assert.ok(shadowBtn, 'expected open Shadow DOM button in snapshot')
      await call('browser_click', { tabId: opened.tabId, ref: shadowBtn.ref })
      await call('browser_hover', { tabId: opened.tabId, selector: '#hover-btn' })
      await call('browser_press_key', { tabId: opened.tabId, key: 'Escape' })
      const afterInteractions = await call('browser_snapshot', { tabId: opened.tabId })
      assert.ok(afterInteractions.text.includes('Shadow Clicked'))
      assert.ok(afterInteractions.text.includes('Hovered!'))
      assert.ok(afterInteractions.text.includes('Escaped'))

      // Scroll down
      const scrolled = await call('browser_scroll', { tabId: opened.tabId, direction: 'down', amount: 400 })
      assert.ok(scrolled.scrollY > 0)

      // Screenshot via MCP returns native image block (PNG & smaller JPEG)
      const shotRes = await client.callTool({ name: 'browser_screenshot', arguments: { tabId: opened.tabId } })
      assert.ok(!shotRes.isError)
      assert.equal(shotRes.content[0].type, 'image')
      assert.equal(shotRes.content[0].mimeType, 'image/png')
      const pngBytes = Buffer.from(shotRes.content[0].data, 'base64')
      assert.deepEqual([...pngBytes.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47])

      const jpegRes = await client.callTool({ name: 'browser_screenshot', arguments: { tabId: opened.tabId, format: 'jpeg', quality: 75 } })
      assert.ok(!jpegRes.isError)
      assert.equal(jpegRes.content[0].type, 'image')
      assert.equal(jpegRes.content[0].mimeType, 'image/jpeg')
      const jpegBytes = Buffer.from(jpegRes.content[0].data, 'base64')
      assert.deepEqual([...jpegBytes.subarray(0, 2)], [0xff, 0xd8])
      assert.ok(jpegBytes.length > 0)

      // Click link -> navigate to /page2 -> browser_back -> returns to /
      const freshSnap = await call('browser_snapshot', { tabId: opened.tabId })
      const freshLink = freshSnap.elements.find(e => e.name === 'Go to page two')
      const clickedNav = await call('browser_click', { tabId: opened.tabId, ref: freshLink.ref })
      assert.equal(clickedNav.title, 'Page Two')
      assert.equal(clickedNav.canGoBack, true)
      const backed = await call('browser_back', { tabId: opened.tabId })
      assert.equal(backed.navigated, true)
      assert.equal(backed.title, 'Fixture Home')

      // Open a second tab and close it explicitly
      const second = await call('browser_open', { url: fixture.baseUrl + '/' })
      await until(() => sidebar("document.querySelector('.agent-trigger')?.title.startsWith('2 agent tab')"), 'two agent tabs')
      const closed = await call('browser_close', { tabId: second.tabId })
      assert.equal(closed.closed, true)
      await until(() => sidebar("document.querySelector('.agent-trigger')?.title.startsWith('1 agent tab')"), 'back to one agent tab')

      // Still zero extra prompts during the entire paired MCP client browser automation flow
      assert.equal(prompts, promptsBeforeBrowser)

      // CLI is already paired too, cannot touch MCP's tab, and can open/screenshot/navigate/close its own tab
      // Another app's window usually covers the hidden agent window. Screenshots must still work.
      const { workArea } = require('electron').screen.getPrimaryDisplay()
      const cover = new (require('electron').BrowserWindow)({ ...workArea, show: false, focusable: false, frame: false })
      cover.showInactive()
      await new Promise(resolve => setTimeout(resolve, 600))
      const cliTab = JSON.parse((await browserCli('open', fixture.baseUrl + '/')).stdout)
      assert.equal(prompts, promptsBeforeBrowser)
      await assert.rejects(browserCli('screenshot', opened.tabId), /Unknown agent tab/)
      const cliShot = JSON.parse((await browserCli('screenshot', cliTab.tabId, '--out', shotFile)).stdout)
      cover.destroy()
      assert.equal(cliShot.savedTo, shotFile)
      assert.deepEqual([...readFileSync(shotFile).subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47])
      const navigated = JSON.parse((await browserCli('navigate', cliTab.tabId, fixture.baseUrl + '/page2')).stdout)
      assert.equal(navigated.title, 'Page Two')
      assert.equal(JSON.parse((await browserCli('close', cliTab.tabId)).stdout).closed, true)

      // Multi-agent isolation: second MCP client gets its own pairing prompt, tabs, and cookie jar
      await call('browser_navigate', { tabId: opened.tabId, url: fixture.baseUrl + '/set-cookie' })
      await call('browser_navigate', { tabId: opened.tabId, url: fixture.baseUrl + '/cookies' })
      const clientACookies = await call('browser_snapshot', { tabId: opened.tabId })
      assert.ok(clientACookies.text.includes('agent_token=alpha-only'))

      const clientB = new Client({ name: 'cooper-peer', version: '1' })
      await clientB.connect(new StdioClientTransport(config))
      const callB = async (name, args = {}) => {
        const res = await clientB.callTool({ name, arguments: args })
        assert.ok(!res.isError, res.content[0].text)
        return JSON.parse(res.content[0].text)
      }
      const tabB = await callB('browser_open', { url: fixture.baseUrl + '/cookies' })
      // Second distinct MCP agent required its own session pairing prompt
      assert.equal(prompts, promptsBeforeBrowser + 1)
      const clientBCookies = await callB('browser_snapshot', { tabId: tabB.tabId })
      assert.ok(clientBCookies.text.includes('Cookies: none'))
      assert.ok(!clientBCookies.text.includes('alpha-only'))
      // Cross-agent tab isolation: Client B cannot list, snapshot or close Client A's tab
      assert.deepEqual((await callB('browser_list')).tabs.map(t => t.tabId), [tabB.tabId])
      assert.equal((await clientB.callTool({ name: 'browser_snapshot', arguments: { tabId: opened.tabId } })).isError, true)
      assert.equal((await clientB.callTool({ name: 'browser_close', arguments: { tabId: opened.tabId } })).isError, true)
      await sidebar("document.querySelector('.agent-trigger').click()")
      await until(() => sidebar("document.querySelector('.agent-trigger')?.title.startsWith('2 agent tab') && Boolean(document.querySelector('.agent-tab-row[title*=\"cooper-peer\"]'))"), 'multi-agent sidebar indicator')

      await sidebar("window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}))")
      assert.equal(await sidebar("!!document.querySelector('.agent-tabs')"), false)
      // Phase 10: Console inspection, filtered network inspection, responsive viewport & site-scoped authenticated tabs
      const devTab = await call('browser_open', { url: fixture.baseUrl + '/devtools' })
      await call('browser_wait', { tabId: devTab.tabId, timeoutMs: 300 })

      const allConsole = await call('browser_console', { tabId: devTab.tabId })
      assert.ok(allConsole.entries.some(e => e.level === 'info' && e.message.includes('info-beacon')))
      assert.ok(allConsole.entries.some(e => e.level === 'warning' && e.message.includes('warn-beacon')))
      assert.ok(allConsole.entries.some(e => e.level === 'error' && e.message.includes('error-beacon')))
      const errorsOnly = await call('browser_console', { tabId: devTab.tabId, level: 'error', clear: true })
      assert.ok(errorsOnly.entries.every(e => e.level === 'error'))
      assert.equal((await call('browser_console', { tabId: devTab.tabId })).entries.length, 0)

      const allNet = await call('browser_network', { tabId: devTab.tabId })
      const okReq = allNet.entries.find(e => e.url.includes('/api/ok'))
      assert.ok(okReq)
      assert.equal(okReq.statusCode, 200)
      assert.equal(okReq.contentType, 'application/json')
      assert.ok(okReq.url.includes('page=2'))
      assert.ok(okReq.url.includes('token=%5Bredacted%5D'))
      assert.ok(!JSON.stringify(allNet).includes('supersecret'))
      assert.ok(!JSON.stringify(allNet).includes('leakme'))
      assert.ok(!JSON.stringify(allNet).includes('topsecret'))
      const errNet = await call('browser_network', { tabId: devTab.tabId, status: 'error' })
      assert.ok(errNet.entries.some(e => e.url.includes('/api/fail') && e.statusCode === 500))

      const mobileRes = await call('browser_viewport', { tabId: devTab.tabId, preset: 'mobile' })
      assert.deepEqual(mobileRes.viewport, { width: 390, height: 844, mobile: true })
      const mobileSnap = await call('browser_snapshot', { tabId: devTab.tabId })
      assert.equal(mobileSnap.viewport.width, 390)
      const mobileShot = await client.callTool({ name: 'browser_screenshot', arguments: { tabId: devTab.tabId } })
      assert.ok(!mobileShot.isError)
      assert.equal(mobileShot.content[0].type, 'image')
      await call('browser_close', { tabId: devTab.tabId })

      // Site-scoped authenticated browsing: pre-seed a user profile cookie on fixture.baseUrl
      await session.defaultSession.cookies.set({ url: fixture.baseUrl, name: 'user_session', value: 'real-user-cookie', path: '/' })
      // Isolated tab does NOT see user_session
      const isoCookieTab = await call('browser_open', { url: fixture.baseUrl + '/cookies' })
      const isoCookieSnap = await call('browser_snapshot', { tabId: isoCookieTab.tabId })
      assert.ok(!isoCookieSnap.text.includes('real-user-cookie'))
      await call('browser_close', { tabId: isoCookieTab.tabId })

      // Authenticated tab prompts separately for that origin, sees user_session, and is locked to that origin
      const promptsBeforeAuth = prompts
      const authTab = await call('browser_open', { url: fixture.baseUrl + '/cookies', authenticated: true })
      assert.equal(prompts, promptsBeforeAuth + 1)
      assert.equal(authTab.authenticatedOrigin, fixture.baseUrl)
      const authSnap = await call('browser_snapshot', { tabId: authTab.tabId })
      assert.ok(authSnap.text.includes('user_session=real-user-cookie'))
      await until(() => sidebar("!!document.querySelector('.agent-trigger .agent-lock')"), 'authenticated badge in sidebar')
      // Navigating authenticated tab to a different origin is strictly blocked (both direct & HTTP 302 redirect)
      const crossOrigin = await client.callTool({
        name: 'browser_navigate',
        arguments: { tabId: authTab.tabId, url: otherBaseUrl + '/' }
      })
      assert.equal(crossOrigin.isError, true)
      assert.match(crossOrigin.content[0].text, /locked to/)
      const crossRedirect = await client.callTool({
        name: 'browser_navigate',
        arguments: { tabId: authTab.tabId, url: fixture.baseUrl + '/redirect-other' }
      })
      assert.equal(crossRedirect.isError, true)
      assert.match(crossRedirect.content[0].text, /blocked redirect/)

      // Embedded frames may redirect elsewhere without closing a signed-in tab
      const framed = await call('browser_navigate', { tabId: authTab.tabId, url: fixture.baseUrl + '/framed' })
      assert.ok(framed.url.endsWith('/framed'))

      // Clicks land at any zoom, on wrapped links and through labels, and never hit whatever covers the target
      const { hostname } = new URL(fixture.baseUrl)
      const zoom = Math.log(1.5) / Math.log(1.2)
      const personal = webContents.getAllWebContents().find(w => w.getURL().endsWith('/page2'))
      personal.setZoomLevel(zoom)
      for (const path of ['/target', '/label', '/wrapped']) {
        await call('browser_navigate', { tabId: authTab.tabId, url: fixture.baseUrl + path })
        const live = webContents.getAllWebContents().find(w => w.getURL().endsWith(path))
        assert.equal(Math.round(live.getZoomFactor() * 100), 150, 'signed-in tab shares zoom for ' + hostname)
        await call('browser_click', { tabId: authTab.tabId, selector: '#go' })
        await until(() => live.getTitle() === 'HIT', 'zoomed click on ' + path)
      }
      personal.setZoomLevel(0)
      await call('browser_navigate', { tabId: authTab.tabId, url: fixture.baseUrl + '/covered' })
      const covered = await client.callTool({ name: 'browser_click', arguments: { tabId: authTab.tabId, selector: '#go' } })
      assert.equal(covered.isError, true)
      assert.match(covered.content[0].text, /covered by <div> “Accept cookies”/)
      await call('browser_navigate', { tabId: authTab.tabId, url: fixture.baseUrl + '/cookies' })

      // Embedded frames: readable and clickable across sites in isolated tabs, at any scroll position
      const embedTab = await call('browser_open', { url: fixture.baseUrl + '/embed' })
      const embedSnap = await call('browser_snapshot', { tabId: embedTab.tabId })
      assert.equal(embedSnap.frames.length, 2, 'hidden frame skipped')
      const pay = embedSnap.frames.find(f => f.text.includes('Payment form'))
      assert.ok(embedSnap.frames.some(f => f.text.includes('Same-site words')))
      const holder = pay.elements.find(e => e.name === 'Card holder').ref
      assert.match(holder, /^f\d+e\d+$/)
      await call('browser_fill', { tabId: embedTab.tabId, ref: holder, value: 'Ada' })
      await call('browser_click', { tabId: embedTab.tabId, ref: pay.elements.find(e => e.name === 'Pay now').ref })
      await call('browser_wait', { tabId: embedTab.tabId, text: 'Paid by Ada', timeoutMs: 3000 })
      await call('browser_fill', { tabId: embedTab.tabId, ref: holder, value: 'Grace', submit: true })
      await call('browser_wait', { tabId: embedTab.tabId, text: 'Paid by Grace', timeoutMs: 3000 })
      await call('browser_close', { tabId: embedTab.tabId })

      // Signed-in tabs expose only frames on the approved site
      await call('browser_navigate', { tabId: authTab.tabId, url: fixture.baseUrl + '/embed' })
      const authEmbed = await call('browser_snapshot', { tabId: authTab.tabId })
      assert.equal(authEmbed.frames.length, 1)
      assert.ok(!JSON.stringify(authEmbed).includes('Payment form'))
      const intoFrame = await client.callTool({ name: 'browser_click', arguments: { tabId: authTab.tabId, selector: 'iframe' } })
      assert.match(intoFrame.content[0].text, /Embedded frames in a signed-in tab/)
      await call('browser_navigate', { tabId: authTab.tabId, url: fixture.baseUrl + '/cookies' })

      // Reading the personal page hides tokens, card details and codes, and keeps the rest
      await sidebar(`cooper.openInput(${JSON.stringify(fixture.baseUrl + '/private?token=URLTOKEN')})`)
      await until(() => webContents.getAllWebContents().some(w => w.getURL().includes('/private') && !w.isLoading()), 'private page')
      const personalRead = await call('browser_inspect_active')
      assert.equal(personalRead.url, fixture.baseUrl + '/private')
      for (const secret of ['URLTOKEN', 'LINKTOKEN', '4242', '4111', '987']) assert.ok(!JSON.stringify(personalRead).includes(secret), secret)
      assert.ok(personalRead.elements.some(e => e.value === 'Istanbul'))
      assert.ok(personalRead.text.includes('Framed words'))

      // One stuck resource cannot block the page or the commands behind it
      const slowStart = Date.now()
      const slow = await call('browser_open', { url: fixture.baseUrl + '/slow' })
      assert.ok(Date.now() - slowStart < 20000)
      assert.ok((await call('browser_snapshot', { tabId: slow.tabId })).text.includes('Slow page ready'))

      // Isolated tabs follow the user's proxy, including one set while they are open
      const agentSession = webContents.getAllWebContents().find(w => w.getURL().endsWith('/slow')).session
      const setProxy = proxy => settings(`cooper.getSettings().then(s => cooper.updateSettings({ proxy: { ...s.proxy, ...${JSON.stringify(proxy)} } }))`)
      await setProxy({ mode: 'manual', host: '10.9.9.9', port: '3128' })
      await until(async () => await agentSession.resolveProxy('https://example.com') === 'PROXY 10.9.9.9:3128', 'agent proxy')
      const proxied = await clientB.callTool({ name: 'browser_open', arguments: { url: fixture.baseUrl + '/target' } })
      assert.ok(!proxied.isError)
      await setProxy({ mode: 'system' })
      await call('browser_close', { tabId: slow.tabId })

      // Undo reverses the agent's batch after the user keeps browsing
      const [renamed] = (await call('workspace_inspect')).spaces
      const batch = await call('workspace_preview', { steps: [{ op: 'rename', id: renamed.id, name: 'Agent Name' }] })
      const batchDone = await call('workspace_apply', { planId: batch.planId })
      await sidebar(`cooper.openInput(${JSON.stringify(fixture.baseUrl + '/target')})`)
      await until(async () => (await call('workspace_inspect')).tabs.some(t => t.url?.endsWith('/target')), 'later browsing')
      assert.equal(await sidebar(`cooper.undoAgentBatch(${JSON.stringify(batchDone.checkpointId)})`), true)
      const afterUndo = await call('workspace_inspect')
      assert.equal(afterUndo.spaces.find(s => s.id === renamed.id).name, renamed.name)
      assert.ok(afterUndo.tabs.some(t => t.url?.endsWith('/target')))

      await settings(`cooper.workspaceHistory(${JSON.stringify(workspace.profile.id)}, 'delete', ${JSON.stringify(batchDone.checkpointId)})`)

      // Approval stays with the profile it was given for
      const promptsBeforeProfile = prompts
      await sidebar("cooper.createSpace('Second')")
      await until(async () => (await call('workspace_inspect', { summaryOnly: true })).profile.id !== workspace.profile.id, 'second profile')
      assert.equal(prompts, promptsBeforeProfile + 1)
      await sidebar(`cooper.switchSpace(${JSON.stringify(workspace.profile.id)})`)
      await until(async () => (await call('workspace_inspect', { summaryOnly: true })).profile.id === workspace.profile.id, 'first profile')
      assert.equal(prompts, promptsBeforeProfile + 1)

      // Verify Settings sees enriched session metadata & recent activity log
      const sessionsList = await settings('cooper.agentSessions()')
      assert.ok(sessionsList.some(s => s.tabCount >= 1 && s.approvedOrigins.includes(fixture.baseUrl)))
      const activityLog = await settings('cooper.agentActivity()')
      assert.ok(activityLog.length > 0 && activityLog.some(e => e.command === 'browser.open'))

      await sidebar("cooper.openSettings('developer')")
      await until(() => settings("document.querySelectorAll('.agent-activity li').length > 0"), 'activity list')
      if (process.env.COOPER_SHOT) {
        for (const theme of ['light', 'dark']) {
          await settings(`cooper.updateSettings({ theme: '${theme}' })`)
          await settings("document.querySelector('.agent-activity').scrollIntoView({ block: 'center' })")
          await new Promise(resolve => setTimeout(resolve, 700))
          const image = await view('#settings').capturePage()
          require('node:fs').writeFileSync(join(process.env.COOPER_SHOT, `activity-${theme}.png`), image.toPNG())
        }
      }

      // Watch agent tab from sidebar, then click Stop in sidebar to terminate all agents
      await until(() => sidebar("!document.querySelector('[data-agent]')"), 'activity marks cleared')
      await sidebar("document.querySelector('.agent-trigger').click()")
      await until(() => sidebar("!!document.querySelector('.agent-tab-row')"), 'tab picker')
      // Only the tab in use moves. The others keep a still ring.
      const checkTabShimmer = async (watching = false) => {
        assert.equal(await sidebar("document.querySelectorAll('.agent-trigger .agent-ring').length"), 0)
        assert.equal(await sidebar("document.querySelectorAll('.agent-tab-row:first-of-type .agent-ring > i').length"), watching ? 0 : 8)
        await until(() => sidebar("!document.querySelector('.agent-tab-row[data-working]')"), 'quiet tabs')
        const rows = await sidebar(`[...document.querySelectorAll('.agent-tab-row')].map(row => {
          const ring = row.querySelector('.agent-ring')
          return [getComputedStyle(row.querySelector('.space-option-name')).animationName, ring ? getComputedStyle(ring).animationPlayState : 'paused']
        })`)
        const [{ tabId }] = (await call('browser_list')).tabs
        await call('browser_query', { tabId, selector: 'body' })
        await until(() => sidebar("document.querySelectorAll('.agent-tab-row[data-working]').length === 1"), 'one working tab')
        const [skipMotion, normal, quiet] = await sidebar(`(() => {
          const root = document.documentElement
          const reduced = root.hasAttribute('data-reduce-motion')
          const row = document.querySelector('.agent-tab-row[data-working]')
          const targets = [row.querySelector('.space-option-name'), row.querySelector('.agent-ring')].filter(Boolean)
          const names = () => targets.map(target => getComputedStyle(target).animationName)
          const skipMotion = reduced || matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)').matches
          const normal = names()
          root.setAttribute('data-reduce-motion', '')
          const quiet = names()
          root.toggleAttribute('data-reduce-motion', reduced)
          return [skipMotion, normal, quiet]
        })()`)
        const expected = ['agent-sweep', 'agent-spin'].slice(0, normal.length)
        const still = expected.map(() => 'none')
        if (!skipMotion) assert.deepEqual(rows, rows.map(() => ['none', 'paused']))
        assert.deepEqual(normal, skipMotion ? still : expected)
        assert.deepEqual(quiet, still)
      }
      await checkTabShimmer()
      const watchedNow = () => sidebar("document.querySelector('.agent-trigger')?.title.startsWith('Watching')")
      const settingsUp = () => require('electron').BaseWindow.getAllWindows().some(w => w.contentView.children.some(child => child.webContents === view('#settings')))
      // Watching a tab steps Settings aside, and Settings can come back over the tab
      await sidebar("cooper.openSettings()")
      await until(settingsUp, 'settings page')
      const [{ tabId: brief }] = (await call('browser_list')).tabs
      await sidebar(`cooper.watchAgentTab(${JSON.stringify(brief)})`)
      await until(watchedNow, 'watch indicator')
      assert.equal(settingsUp(), false)
      await sidebar("cooper.openSettings()")
      await until(async () => settingsUp() && !await watchedNow(), 'settings over the watched tab')
      // The agent keeps working in the covered tab
      await call('browser_navigate', { tabId: brief, url: fixture.baseUrl + '/' })
      const coveredSnap = await call('browser_snapshot', { tabId: brief })
      const coveredName = coveredSnap.elements.find(e => e.name === 'Your Name')
      await call('browser_fill', { tabId: brief, ref: coveredName.ref, value: 'Covered' })
      await call('browser_click', { tabId: brief, ref: coveredSnap.elements.find(e => e.name === 'Trigger Late').ref })
      assert.equal((await call('browser_snapshot', { tabId: brief })).elements.find(e => e.name === 'Your Name').value, 'Covered')
      const coveredShot = await client.callTool({ name: 'browser_screenshot', arguments: { tabId: brief } })
      assert.ok(!coveredShot.isError && coveredShot.content.some(part => part.type === 'image'), coveredShot.content[0].text)
      assert.equal(settingsUp(), true)
      await sidebar(`cooper.watchAgentTab(${JSON.stringify(brief)})`)
      await until(async () => !settingsUp() && await watchedNow(), 'back to the watched tab')
      // An agent closing the tab leaves you in Settings
      const extra = await call('browser_open', { url: fixture.baseUrl + '/' })
      await sidebar(`cooper.watchAgentTab(${JSON.stringify(extra.tabId)})`)
      await until(watchedNow, 'watching the extra tab')
      await sidebar("cooper.openSettings()")
      await until(settingsUp, 'settings over the extra tab')
      await call('browser_close', { tabId: extra.tabId })
      await until(async () => !(await call('browser_list')).tabs.some(tab => tab.tabId === extra.tabId), 'extra tab closed')
      assert.equal(settingsUp(), true)
      if (!await sidebar("!!document.querySelector('.agent-tab-row')")) await sidebar("document.querySelector('.agent-trigger').click()")
      await until(() => sidebar("!!document.querySelector('.agent-tab-row')"), 'tab picker again')
      await sidebar("document.querySelector('.agent-tab-row').click()")
      await until(watchedNow, 'watch indicator')
      await sidebar("document.querySelector('.agent-trigger').click()")
      await until(() => sidebar("Boolean(document.querySelector('.agent-tab-row[aria-pressed=\"true\"]'))"), 'watching agent tab')
      await checkTabShimmer(true)
      await sidebar("document.querySelector('.agent-stop').click()")
      await until(() => sidebar("!document.querySelector('.agent-trigger')"), 'agent indicator removed after stop')
      await until(() => settings(toggle + ".getAttribute('aria-checked') === 'false'"), 'settings switch synced off')
      assert.equal((await settings('cooper.getSettings()')).agentAccessEnabled, false)

      // Stopping an authenticated agent tab NEVER clears the user's real profile cookies
      const remainingUserCookies = await session.defaultSession.cookies.get({ url: fixture.baseUrl, name: 'user_session' })
      assert.equal(remainingUserCookies.length, 1)
      assert.equal(remainingUserCookies[0].value, 'real-user-cookie')

      const beforeStop = prompts
      assert.equal((await inspect()).isError, true)
      assert.equal((await client.callTool({ name: 'browser_list', arguments: {} })).isError, true)
      assert.equal((await clientB.callTool({ name: 'browser_list', arguments: {} })).isError, true)
      assert.equal(prompts, beforeStop)
      await clientB.close()
      await client.close()

      await sidebar("cooper.openSettings('profiles')")
      await until(() => settings("document.body.innerText.includes('Restore copy')"), 'workspace history')
      const history = (action, id) => settings(`cooper.workspaceHistory(${JSON.stringify(workspace.profile.id)}, '${action}', ${JSON.stringify(id)})`)
      await history('undo', applied.checkpointId)
      assert.equal((await history('delete', applied.checkpointId)).length, 1)
      await history('restore', saved.id)
      await until(() => settings("[...document.querySelectorAll('input')].some(input => input.value.endsWith('(recovered)'))"), 'recovered profile')
      assert.deepEqual(await history('delete', saved.id), [])
      assert.equal((await history('save')).length, 1)
      console.log('Passed Agent Access settings, consent, CLI, MCP, browser automation, watch and stop')
    } finally {
      fixture.server.close()
      otherOriginServer.close()
      rmSync(shotFile, { force: true })
    }
  }
  run().then(() => app.exit(0), error => { console.error(error); app.exit(1) })
}
