import { describe, expect, it } from 'vitest'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  connectProvider,
  disconnectProvider,
  ensureAgentLauncher,
  formatManualSetup,
  listProviderStatuses
} from './connect'

function withTempDir(fn: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'cooper-connect-test-'))
  try {
    fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('agent launcher & 1-click connect', () => {
  it('writes an executable POSIX launcher using system node without ELECTRON_RUN_AS_NODE', () => {
    withTempDir(dir => {
      const launcher = ensureAgentLauncher({
        userDataDir: dir,
        execPath: '/Applications/Cooper Beta.app/Contents/MacOS/Cooper Beta',
        agentJsPath: '/Applications/Cooper Beta.app/Contents/Resources/agent.js',
        configFile: join(dir, 'agent-access-beta.json'),
        platform: 'darwin'
      })
      expect(launcher).toBe(join(dir, 'bin', 'cooper-mcp'))
      const cli = join(dir, 'bin', 'cooper')
      expect(existsSync(cli)).toBe(true)
      // Windows has no executable bit.
      if (process.platform !== 'win32') expect(statSync(cli).mode & 0o111).toBeTruthy()
      const body = readFileSync(launcher, 'utf8')
      expect(body).not.toContain('ELECTRON_RUN_AS_NODE')
      expect(body).not.toContain('/Applications/Cooper Beta.app/Contents/MacOS/Cooper Beta')
      expect(body).toContain('exec "$NODE_BIN"')
      expect(body).toContain("'/Applications/Cooper Beta.app/Contents/Resources/agent.js'")
      expect(body).toContain('if [ "$#" -eq 0 ]; then set -- mcp; fi')
      if (process.platform !== 'win32') expect(statSync(launcher).mode & 0o111).toBeTruthy()
      const claudeCmd = formatManualSetup('claude', launcher, 'darwin')
      expect(claudeCmd).not.toContain('ELECTRON_RUN_AS_NODE')
      expect(claudeCmd).toContain('cooper-mcp')
    })
  })

  it('writes a hardened Windows .cmd launcher that disables CWD node.exe resolution', () => {
    withTempDir(dir => {
      const launcher = ensureAgentLauncher({
        userDataDir: dir,
        execPath: 'C:\\Program Files\\Cooper\\Cooper.exe',
        agentJsPath: 'C:\\Program Files\\Cooper\\resources\\agent.js',
        configFile: join(dir, 'agent-access-stable.json'),
        platform: 'win32'
      })
      expect(launcher).toBe(join(dir, 'bin', 'cooper-mcp.cmd'))
      const body = readFileSync(launcher, 'utf8')
      expect(body).not.toContain('ELECTRON_RUN_AS_NODE')
      expect(body).toContain('set NoDefaultCurrentDirectoryInExePath=1')
      expect(body).toContain('for %%I in (node.exe) do set "NODE_BIN=%%~$PATH:I"')
      expect(body).toContain('"%NODE_BIN%"')
    })
  })

  it('connects and disconnects Claude, Codex, OpenCode, and Antigravity without clobbering existing entries', () => {
    withTempDir(dir => {
      const env = { homeDir: dir, xdgConfigHome: join(dir, '.config'), platform: 'darwin' as const }
      const launcher = join(dir, 'bin', 'cooper-mcp')

      // Pre-seed Claude & Codex with existing configs
      writeFileSync(join(dir, '.claude.json'), JSON.stringify({ theme: 'dark', mcpServers: { other: { command: 'other' } } }, null, 2))
      const codexDir = join(dir, '.codex')
      const codexFile = join(codexDir, 'config.toml')
      ensureAgentLauncher({ userDataDir: codexDir, execPath: 'x', agentJsPath: 'y', configFile: 'z', platform: 'darwin' })
      writeFileSync(codexFile, 'model = "gpt-5"\n\n[mcp_servers.other]\ncommand = "other-mcp"\n')

      const before = listProviderStatuses(env)
      expect(before.find(p => p.id === 'claude')?.detected).toBe(true)
      expect(before.find(p => p.id === 'claude')?.connected).toBe(false)

      // Connect all four
      for (const id of ['claude', 'codex', 'opencode', 'antigravity'] as const) {
        const st = connectProvider(id, launcher, env)
        expect(st.connected).toBe(true)
      }

      // Existing entries preserved + backups created for pre-existing files
      const claudeJson = JSON.parse(readFileSync(join(dir, '.claude.json'), 'utf8'))
      expect(claudeJson.theme).toBe('dark')
      expect(claudeJson.mcpServers.other).toEqual({ command: 'other' })
      expect(claudeJson.mcpServers.cooper.command).toBe(launcher)
      expect(existsSync(join(dir, '.claude.json.cooper.bak'))).toBe(true)

      const codexToml = readFileSync(codexFile, 'utf8')
      expect(codexToml).toContain('[mcp_servers.other]')
      expect(codexToml).toContain('[mcp_servers.cooper]')
      expect(codexToml).toContain(`command = ${JSON.stringify(launcher)}`)

      // Reconnecting Codex is idempotent (no duplicate sections)
      connectProvider('codex', launcher, env)
      const codexToml2 = readFileSync(codexFile, 'utf8')
      expect(codexToml2.match(/\[mcp_servers\.cooper\]/g)?.length).toBe(1)

      // Disconnect removes only cooper
      for (const id of ['claude', 'codex', 'opencode', 'antigravity'] as const) {
        const st = disconnectProvider(id, env)
        expect(st.connected).toBe(false)
      }
      expect(JSON.parse(readFileSync(join(dir, '.claude.json'), 'utf8')).mcpServers.other).toEqual({ command: 'other' })
      const codexAfter = readFileSync(codexFile, 'utf8')
      expect(codexAfter).toContain('[mcp_servers.other]')
      expect(codexAfter).not.toContain('[mcp_servers.cooper]')
    })
  })

  it.skipIf(process.platform === 'win32')('keeps config permissions and symlinked dotfiles, and creates private files', () => {
    withTempDir(dir => {
      const env = { homeDir: dir, xdgConfigHome: join(dir, '.config'), platform: 'darwin' as const }
      const mode = (file: string) => (statSync(file).mode & 0o777).toString(8)
      mkdirSync(join(dir, 'dotfiles'))
      mkdirSync(join(dir, '.codex'))
      const real = join(dir, 'dotfiles', 'claude.json')
      writeFileSync(real, '{}', { mode: 0o600 })
      symlinkSync(real, join(dir, '.claude.json'))
      const codex = join(dir, '.codex', 'config.toml')
      writeFileSync(codex, 'model = "x"\n', { mode: 0o640 })
      for (const id of ['claude', 'codex', 'opencode'] as const) connectProvider(id, '/bin/cooper-mcp', env)
      expect(lstatSync(join(dir, '.claude.json')).isSymbolicLink()).toBe(true)
      expect(JSON.parse(readFileSync(real, 'utf8')).mcpServers.cooper.command).toBe('/bin/cooper-mcp')
      expect(mode(real)).toBe('600')
      expect(mode(codex)).toBe('640')
      expect(mode(join(dir, '.config', 'opencode', 'opencode.json'))).toBe('600')
      disconnectProvider('claude', env)
      expect(mode(real)).toBe('600')
    })
  })

  it('covers every Claude Code setup, and changes none if one is broken', () => {
    withTempDir(dir => {
      const env = { homeDir: dir, platform: 'darwin' as const }
      const files = [join(dir, '.claude.json'), join(dir, '.claude-work', '.claude.json')]
      mkdirSync(join(dir, '.claude-work'))
      mkdirSync(join(dir, '.claude-empty'))
      for (const file of files) writeFileSync(file, '{"theme":"dark"}')
      const has = (file: string) => 'cooper' in (JSON.parse(readFileSync(file, 'utf8')).mcpServers ?? {})
      expect(connectProvider('claude', '/bin/cooper-mcp', env)).toMatchObject({ connected: true, setups: 2 })
      expect(files.map(has)).toEqual([true, true])
      expect(existsSync(join(dir, '.claude-empty', '.claude.json'))).toBe(false)
      expect(disconnectProvider('claude', env).connected).toBe(false)
      expect(files.map(has)).toEqual([false, false])
      writeFileSync(files[1], '{ broken')
      expect(() => connectProvider('claude', '/bin/cooper-mcp', env)).toThrow(/not valid JSON/)
      expect(has(files[0])).toBe(false)
    })
  })

  it('refuses to overwrite malformed JSON configs', () => {
    withTempDir(dir => {
      const env = { homeDir: dir, xdgConfigHome: join(dir, '.config'), platform: 'darwin' as const }
      writeFileSync(join(dir, '.claude.json'), '{ broken json')
      expect(() => connectProvider('claude', '/bin/cooper-mcp', env)).toThrow(/not valid JSON/)
      expect(readFileSync(join(dir, '.claude.json'), 'utf8')).toBe('{ broken json')
    })
  })
})
