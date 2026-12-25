import { describe, expect, it } from 'vitest'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  connectProvider,
  disconnectProvider,
  ensureAgentLauncher,
  findWindowsNode,
  formatManualSetup,
  listProviderStatuses,
  type AgentLauncher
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
        agentJsPath: '/Applications/Cooper Beta.app/Contents/Resources/agent.js',
        configFile: join(dir, 'agent-access-beta.json'),
        platform: 'darwin'
      })
      expect(launcher).toEqual({ command: join(dir, 'bin', 'cooper-mcp'), args: [] })
      const cli = join(dir, 'bin', 'cooper')
      expect(existsSync(cli)).toBe(true)
      // Windows has no executable bit.
      if (process.platform !== 'win32') expect(statSync(cli).mode & 0o111).toBeTruthy()
      const body = readFileSync(launcher.command, 'utf8')
      expect(body).not.toContain('ELECTRON_RUN_AS_NODE')
      expect(body).toContain('exec "$NODE_BIN"')
      expect(body).toContain("'/Applications/Cooper Beta.app/Contents/Resources/agent.js'")
      expect(body).toContain('if [ "$#" -eq 0 ]; then set -- mcp; fi')
      if (process.platform !== 'win32') expect(statSync(launcher.command).mode & 0o111).toBeTruthy()
      const claudeCmd = formatManualSetup('claude', launcher, 'darwin')
      expect(claudeCmd).not.toContain('ELECTRON_RUN_AS_NODE')
      expect(claudeCmd).toBe(`claude mcp add cooper -- '${launcher.command}' mcp`)
      expect(formatManualSetup('cli', launcher, 'darwin')).toBe(`'${launcher.command}' workspace inspect --json`)
      expect(JSON.parse(formatManualSetup('mcp', launcher, 'darwin'))).toEqual({
        mcpServers: { cooper: { command: launcher.command, args: ['mcp'] } }
      })
      expect(JSON.parse(formatManualSetup('opencode', launcher, 'darwin'))).toEqual({
        mcp: { cooper: { type: 'local', command: [launcher.command, 'mcp'] } }
      })
    })
  })

  it('finds Windows node.exe only in absolute drive-letter PATH entries', () => {
    const existing = new Set(['C:\\Program Files\\nodejs\\node.exe'])
    const probed: string[] = []
    const check = (file: string) => {
      probed.push(file)
      return existing.has(file)
    }
    const pathEnv = [
      '',
      '""',
      '"  "',
      '.',
      '.\\node',
      'node',
      'C:relative',
      '\\Windows\\System32',
      '\\\\evil\\share\\node',
      '//evil/share/node',
      '"C:\\Program Files\\nodejs"'
    ].join(';')
    expect(findWindowsNode(pathEnv, check)).toBe('C:\\Program Files\\nodejs\\node.exe')
    expect(probed).toEqual(['C:\\Program Files\\nodejs\\node.exe'])
    expect(findWindowsNode('.;\\\\evil\\share;""', () => true)).toBeNull()
    expect(findWindowsNode('', () => true)).toBeNull()
  })

  it('returns direct node.exe on Windows, locks down cooper-mcp.cmd, removes old cooper.cmd, and falls back when Node is missing', () => {
    withTempDir(dir => {
      const binDir = join(dir, 'bin')
      mkdirSync(binDir, { recursive: true })
      const legacyCli = join(binDir, 'cooper.cmd')
      writeFileSync(legacyCli, '@echo off\r\necho old\r\n')

      const agentJsPath = 'C:\\Program Files\\Cooper\\resources\\agent.js'
      const configFile = 'C:\\Users\\me\\AppData\\Roaming\\Cooper\\agent-access-stable.json'
      const nodeExe = 'C:\\Program Files\\nodejs\\node.exe'

      const launcher = ensureAgentLauncher({
        userDataDir: dir,
        agentJsPath,
        configFile,
        platform: 'win32',
        pathEnv: '.;\\\\evil\\share;"C:\\Program Files\\nodejs"',
        fileExists: file => file === nodeExe
      })
      expect(launcher).toEqual({ command: nodeExe, args: [agentJsPath, configFile] })
      expect(existsSync(legacyCli)).toBe(false)

      const cmdLauncher = join(binDir, 'cooper-mcp.cmd')
      const body = readFileSync(cmdLauncher, 'utf8')
      expect(body).not.toContain('ELECTRON_RUN_AS_NODE')
      expect(body).not.toContain('%*')
      expect(body).toContain('set NoDefaultCurrentDirectoryInExePath=1')
      expect(body).toContain('pushd "%~dp0" || exit /b 1\r\nfor %%I in (node.exe) do set "NODE_BIN=%%~$PATH:I"\r\npopd')
      expect(body).toContain('if "%~1"=="" if "%~2"=="" goto run_mcp')
      expect(body).toContain('if "%~1"=="mcp" if "%~2"=="" goto run_mcp')
      expect(body).toContain('"%NODE_BIN%"')

      // Manual setup on Windows quotes command and args cleanly without .cmd
      expect(formatManualSetup('claude', launcher, 'win32')).toBe(
        `claude mcp add cooper -- "${nodeExe}" "${agentJsPath}" "${configFile}" mcp`
      )
      expect(formatManualSetup('codex', launcher, 'win32')).toBe(
        `codex mcp add cooper -- "${nodeExe}" "${agentJsPath}" "${configFile}" mcp`
      )
      expect(formatManualSetup('cli', launcher, 'win32')).toBe(
        `"${nodeExe}" "${agentJsPath}" "${configFile}" workspace inspect --json`
      )

      // All four provider configs store command + args directly
      const env = { homeDir: dir, appData: join(dir, 'AppData'), platform: 'win32' as const }
      for (const id of ['claude', 'codex', 'opencode', 'antigravity'] as const) {
        expect(connectProvider(id, launcher, env).connected).toBe(true)
      }
      expect(JSON.parse(readFileSync(join(dir, '.claude.json'), 'utf8')).mcpServers.cooper).toEqual({
        type: 'stdio',
        command: nodeExe,
        args: [agentJsPath, configFile, 'mcp']
      })
      expect(JSON.parse(readFileSync(join(dir, 'AppData', 'opencode', 'opencode.json'), 'utf8')).mcp.cooper).toEqual({
        type: 'local',
        command: [nodeExe, agentJsPath, configFile, 'mcp']
      })
      expect(JSON.parse(readFileSync(join(dir, '.gemini', 'antigravity', 'mcp_config.json'), 'utf8')).mcpServers.cooper).toEqual({
        command: nodeExe,
        args: [agentJsPath, configFile, 'mcp']
      })
      const codexToml = readFileSync(join(dir, '.codex', 'config.toml'), 'utf8')
      expect(codexToml).toContain(`command = ${JSON.stringify(nodeExe)}`)
      expect(codexToml).toContain(
        `args = [${JSON.stringify(agentJsPath)}, ${JSON.stringify(configFile)}, "mcp"]`
      )

      // Fallback when Node is not on PATH returns cooper-mcp.cmd with empty args
      const fallback = ensureAgentLauncher({
        userDataDir: dir,
        agentJsPath,
        configFile,
        platform: 'win32',
        pathEnv: 'C:\\Windows\\System32',
        fileExists: () => false
      })
      expect(fallback).toEqual({ command: cmdLauncher, args: [] })
    })
  })

  it('connects and disconnects Claude, Codex, OpenCode, and Antigravity without clobbering existing entries', () => {
    withTempDir(dir => {
      const env = { homeDir: dir, xdgConfigHome: join(dir, '.config'), platform: 'darwin' as const }
      const launcher: AgentLauncher = { command: join(dir, 'bin', 'cooper-mcp'), args: [] }

      // Pre-seed Claude & Codex with existing configs
      writeFileSync(join(dir, '.claude.json'), JSON.stringify({ theme: 'dark', mcpServers: { other: { command: 'other' } } }, null, 2))
      const codexDir = join(dir, '.codex')
      const codexFile = join(codexDir, 'config.toml')
      ensureAgentLauncher({ userDataDir: codexDir, agentJsPath: 'y', configFile: 'z', platform: 'darwin' })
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
      expect(claudeJson.mcpServers.cooper.command).toBe(launcher.command)
      expect(claudeJson.mcpServers.cooper.args).toEqual(['mcp'])
      expect(existsSync(join(dir, '.claude.json.cooper.bak'))).toBe(true)

      const codexToml = readFileSync(codexFile, 'utf8')
      expect(codexToml).toContain('[mcp_servers.other]')
      expect(codexToml).toContain('[mcp_servers.cooper]')
      expect(codexToml).toContain(`command = ${JSON.stringify(launcher.command)}`)
      expect(codexToml).toContain('args = ["mcp"]')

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
      const launcher: AgentLauncher = { command: '/bin/cooper-mcp', args: [] }
      const mode = (file: string) => (statSync(file).mode & 0o777).toString(8)
      mkdirSync(join(dir, 'dotfiles'))
      mkdirSync(join(dir, '.codex'))
      const real = join(dir, 'dotfiles', 'claude.json')
      writeFileSync(real, '{}', { mode: 0o600 })
      symlinkSync(real, join(dir, '.claude.json'))
      const codex = join(dir, '.codex', 'config.toml')
      writeFileSync(codex, 'model = "x"\n', { mode: 0o640 })
      for (const id of ['claude', 'codex', 'opencode'] as const) connectProvider(id, launcher, env)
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
      const launcher: AgentLauncher = { command: '/bin/cooper-mcp', args: [] }
      const files = [join(dir, '.claude.json'), join(dir, '.claude-work', '.claude.json')]
      mkdirSync(join(dir, '.claude-work'))
      mkdirSync(join(dir, '.claude-empty'))
      for (const file of files) writeFileSync(file, '{"theme":"dark"}')
      const has = (file: string) => 'cooper' in (JSON.parse(readFileSync(file, 'utf8')).mcpServers ?? {})
      expect(connectProvider('claude', launcher, env)).toMatchObject({ connected: true, setups: 2 })
      expect(files.map(has)).toEqual([true, true])
      expect(existsSync(join(dir, '.claude-empty', '.claude.json'))).toBe(false)
      expect(disconnectProvider('claude', env).connected).toBe(false)
      expect(files.map(has)).toEqual([false, false])
      writeFileSync(files[1], '{ broken')
      expect(() => connectProvider('claude', launcher, env)).toThrow(/not valid JSON/)
      expect(has(files[0])).toBe(false)
    })
  })

  it('refuses to overwrite malformed JSON configs', () => {
    withTempDir(dir => {
      const env = { homeDir: dir, xdgConfigHome: join(dir, '.config'), platform: 'darwin' as const }
      const launcher: AgentLauncher = { command: '/bin/cooper-mcp', args: [] }
      writeFileSync(join(dir, '.claude.json'), '{ broken json')
      expect(() => connectProvider('claude', launcher, env)).toThrow(/not valid JSON/)
      expect(readFileSync(join(dir, '.claude.json'), 'utf8')).toBe('{ broken json')
    })
  })
})
