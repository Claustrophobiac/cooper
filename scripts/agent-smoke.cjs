// Run after npm run build. Use an empty disposable profile and stub the native consent dialog.
const assert = require('node:assert/strict')
const { join } = require('node:path')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { spawnSync, execFile } = require('node:child_process')
const { promisify } = require('node:util')

if (!process.versions.electron) {
  const dir = mkdtempSync(join(tmpdir(), 'cooper-agent-test-'))
  const env = { ...process.env, COOPER_E2E: '1' }
  delete env.ELECTRON_RUN_AS_NODE
  try {
    const child = spawnSync(require('electron'), ['--user-data-dir=' + dir, __filename],
      { env, stdio: 'inherit', timeout: 30000 })
    process.exitCode = child.status ?? 1
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
} else {
  const { app, webContents, dialog, clipboard } = require('electron')
  const { Client } = require('@modelcontextprotocol/sdk/client/index.js')
  const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js')
  const view = hash => webContents.getAllWebContents().find(w => w.getURL().endsWith('/index.html' + hash))
  const settings = code => view('#settings').executeJavaScript(code)
  async function until(test, label) {
    for (let n = 0; n < 120; n++) {
      if (await test()) return
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    throw Error('Timed out waiting for ' + label)
  }
  async function run() {
    let copied, prompts = 0, allow = false
    clipboard.writeText = value => { copied = value }
    dialog.showMessageBox = async (_, options) => {
      if (options.message.startsWith('Undo this') || options.message.startsWith('Restore into') || options.message.startsWith('Delete this checkpoint')) return { response: 1 }
      assert.match(options.message, /Allow a local tool/)
      prompts++
      return { response: allow ? 1 : 0 }
    }
    require(join(__dirname, '../out/main/index.js'))
    await until(() => view('') && !view('').isLoading(), 'sidebar')
    await assert.rejects(view('').executeJavaScript("cooper.agentAccess('enable')"))
    await view('').executeJavaScript("cooper.openSettings('developer')")
    await until(() => view('#settings') && settings("document.body.innerText.includes('Allow local agents')"), 'developer settings')
    const toggle = "document.querySelector('[role=switch]')"
    assert.equal(await settings(toggle + ".getAttribute('aria-checked')"), 'false')
    await settings(toggle + '.click()')
    await until(() => settings("document.body.innerText.includes('Copy MCP config')"), 'enabled')
    await settings("cooper.agentAccess('cli')")
    const command = copied
    await settings("cooper.agentAccess('mcp')")
    const config = JSON.parse(copied).mcpServers.cooper
    const cli = (...args) => promisify(execFile)(config.command,
      [...config.args.slice(0, -1), 'workspace', ...(args.length ? args : ['inspect']), '--json'],
      { env: { ...process.env, ...config.env } })
    await assert.rejects(cli(), /Access denied/)
    allow = true
    const read = process.platform === 'win32' ? await cli() : await promisify(execFile)('/bin/sh', ['-c', command])
    const workspace = JSON.parse(read.stdout)
    assert.ok(workspace.profile.id)
    const client = new Client({ name: 'cooper-test', version: '1' })
    await client.connect(new StdioClientTransport(config))
    assert.deepEqual((await client.listTools()).tools.map(t => t.name), [
      'workspace_inspect', 'workspace_find_duplicates', 'workspace_checkpoint', 'workspace_checkpoints', 'workspace_find_inactive', 'workspace_preview', 'workspace_apply'
    ])
    const inspect = () => client.callTool({ name: 'workspace_inspect', arguments: {} })
    const result = await inspect()
    assert.equal(JSON.parse(result.content[0].text).profile.id, workspace.profile.id)
    assert.equal(prompts, 3)
    const call = async (name, args = {}) => {
      const result = await client.callTool({ name, arguments: args })
      assert.ok(!result.isError, result.content[0].text)
      return JSON.parse(result.content[0].text)
    }
    assert.equal((await call('workspace_find_inactive', { days: 30 })).days, 30)
    assert.ok(Array.isArray((await call('workspace_find_duplicates')).groups))
    assert.equal(JSON.parse((await cli('find-inactive', '--days', '60')).stdout).days, 60)
    const saved = await call('workspace_checkpoint')
    assert.deepEqual(Object.keys(saved).sort(), ['createdAt', 'id', 'tabs'])
    assert.deepEqual(JSON.parse((await cli('checkpoints')).stdout), [saved])
    assert.equal(prompts, 8)
    const steps = [{ op: 'createSpace', alias: 'research', name: 'Smoke Research' }]
    const plan = await call('workspace_preview', { steps })
    assert.equal((await call('workspace_inspect')).spaces.length, workspace.spaces.length)
    allow = false
    await assert.rejects(cli('apply', '--plan', plan.planId), /Access denied/)
    allow = true
    await assert.rejects(cli('apply', '--plan', plan.planId), /Preview again/)
    const approved = JSON.parse((await cli('preview', '--steps', JSON.stringify(steps))).stdout)
    const applied = await call('workspace_apply', { planId: approved.planId })
    assert.ok((await call('workspace_inspect')).spaces.some(s => s.id === applied.created.research))
    const beforeStop = prompts
    await settings(toggle + '.click()')
    await until(async () => !await settings("cooper.agentAccess('status')"), 'disabled')
    assert.equal((await inspect()).isError, true)
    assert.equal(prompts, beforeStop)
    await client.close()
    await view('').executeJavaScript("cooper.openSettings('profiles')")
    await until(() => settings("document.body.innerText.includes('Restore copy')"), 'workspace history')
    const history = (action, id) => settings(`cooper.workspaceHistory(${JSON.stringify(workspace.profile.id)}, '${action}', ${JSON.stringify(id)})`)
    await history('undo', applied.checkpointId)
    assert.equal((await history('delete', applied.checkpointId)).length, 1)
    await history('restore', saved.id)
    await until(() => settings("[...document.querySelectorAll('input')].some(input => input.value.endsWith('(recovered)'))"), 'recovered profile')
    assert.deepEqual(await history('delete', saved.id), [])
    assert.equal((await history('save')).length, 1)
    console.log('Passed Agent Access settings, consent, CLI, MCP and revocation')
  }
  run().then(() => app.exit(0), error => { console.error(error); app.exit(1) })
}
