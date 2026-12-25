import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, win32 } from 'node:path'

export type AgentProviderId = 'claude' | 'codex' | 'opencode' | 'antigravity'

export interface AgentLauncher {
  command: string
  args: string[]
}

export interface AgentProviderStatus {
  id: AgentProviderId
  configPath: string
  /** How many setups of this app Connect covers. */
  setups: number
  detected: boolean
  connected: boolean
}

export interface ConnectEnv {
  homeDir?: string
  claudeConfigDir?: string
  xdgConfigHome?: string
  appData?: string
  platform?: NodeJS.Platform
}

const PROVIDERS: readonly AgentProviderId[] = ['claude', 'codex', 'opencode', 'antigravity']

function shQuote(value: string): string {
  return "'" + value.replaceAll("'", "'\\''") + "'"
}

function cmdQuote(value: string): string {
  return '"' + value.replaceAll('"', '""') + '"'
}

function tomlString(value: string): string {
  return JSON.stringify(value)
}

// These files can hold keys. Keep their permissions, write through symlinked dotfiles,
// and make new ones private.
function atomicWrite(filePath: string, content: string, mode?: number): void {
  mkdirSync(dirname(filePath), { recursive: true })
  const target = existsSync(filePath) ? realpathSync(filePath) : filePath
  const finalMode = mode ?? (existsSync(target) ? statSync(target).mode & 0o777 : 0o600)
  const tmp = `${target}.cooper-${process.pid}-${Date.now()}.tmp`
  writeFileSync(tmp, content, { mode: 0o600, encoding: 'utf8' })
  chmodSync(tmp, finalMode)
  renameSync(tmp, target)
}

function backupOnce(filePath: string): void {
  if (!existsSync(filePath)) return
  const bak = `${filePath}.cooper.bak`
  if (!existsSync(bak)) {
    try { copyFileSync(filePath, bak) } catch { /* best-effort backup */ }
  }
}

/**
 * Finds `node.exe` by scanning absolute drive-letter PATH entries so relative,
 * root-relative (`\foo`) and UNC entries can never hijack the launcher.
 */
export function findWindowsNode(
  pathEnv: string | undefined = process.env.PATH,
  fileExists: (file: string) => boolean = existsSync
): string | null {
  if (!pathEnv) return null
  for (const raw of pathEnv.split(';')) {
    const trimmed = raw.trim()
    const dir = trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2
      ? trimmed.slice(1, -1).trim()
      : trimmed
    if (!dir || dir.includes('"') || !/^[a-zA-Z]:[\\/]/.test(dir)) continue
    const candidate = win32.join(dir, 'node.exe')
    if (fileExists(candidate)) return candidate
  }
  return null
}

export function ensureAgentLauncher(opts: {
  userDataDir: string
  agentJsPath: string
  configFile: string
  platform?: NodeJS.Platform
  pathEnv?: string
  fileExists?: (file: string) => boolean
}): AgentLauncher {
  const platform = opts.platform ?? process.platform
  const binDir = join(opts.userDataDir, 'bin')
  mkdirSync(binDir, { recursive: true })
  // Run agent.js in an unprivileged system Node.js process rather than via
  // ELECTRON_RUN_AS_NODE=1 on Cooper's Electron binary (which is disabled by fuses
  // to prevent local TCC/Keychain hijacking).
  if (platform === 'win32') {
    const launcher = join(binDir, 'cooper-mcp.cmd')
    // Remove legacy cooper.cmd so nothing forwards arbitrary CLI args through cmd.exe.
    rmSync(join(binDir, 'cooper.cmd'), { force: true })
    // Existing configs may still point at cooper-mcp.cmd; keep it MCP-only without %* forwarding.
    const script = [
      '@echo off',
      'setlocal',
      'set NoDefaultCurrentDirectoryInExePath=1',
      'set "NODE_BIN="',
      // Relative PATH entries such as "." resolve here, not in the caller's folder.
      'pushd "%~dp0" || exit /b 1',
      'for %%I in (node.exe) do set "NODE_BIN=%%~$PATH:I"',
      'popd',
      'if not defined NODE_BIN (',
      '  echo Cooper Agent Access requires Node.js on PATH ^(https://nodejs.org^). 1>&2',
      '  exit /b 1',
      ')',
      'if "%~1"=="" if "%~2"=="" goto run_mcp',
      'if "%~1"=="mcp" if "%~2"=="" goto run_mcp',
      'echo Copy the updated Agent Access command from Cooper Settings. 1>&2',
      'exit /b 1',
      ':run_mcp',
      `"%NODE_BIN%" ${cmdQuote(opts.agentJsPath)} ${cmdQuote(opts.configFile)} mcp`,
      ''
    ].join('\r\n')
    atomicWrite(launcher, script)
    const nodeExe = findWindowsNode(opts.pathEnv, opts.fileExists)
    if (nodeExe) return { command: nodeExe, args: [opts.agentJsPath, opts.configFile] }
    return { command: launcher, args: [] }
  }
  const launcher = join(binDir, 'cooper-mcp')
  const cli = join(binDir, 'cooper')
  const posixHeader = [
    '#!/bin/sh',
    'PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.volta/bin:$HOME/.nodenv/shims:$HOME/.asdf/shims:$HOME/.local/share/mise/shims:$HOME/.local/share/fnm/aliases/default/bin:$PATH"',
    'if [ -d "$HOME/.nvm/versions/node" ]; then',
    '  NVM_BIN="$(ls -1d "$HOME/.nvm/versions/node"/*/bin 2>/dev/null | sort -V | tail -n 1)"',
    '  [ -n "$NVM_BIN" ] && PATH="$NVM_BIN:$PATH"',
    'fi',
    'NODE_BIN="$(command -v node 2>/dev/null || true)"',
    'if [ -z "$NODE_BIN" ]; then',
    '  echo "Cooper Agent Access requires Node.js on PATH (https://nodejs.org)." >&2',
    '  exit 1',
    'fi'
  ]
  const script = [
    ...posixHeader,
    'if [ "$#" -eq 0 ]; then set -- mcp; fi',
    `exec "$NODE_BIN" ${shQuote(opts.agentJsPath)} ${shQuote(opts.configFile)} "$@"`,
    ''
  ].join('\n')
  const cliScript = [
    ...posixHeader,
    `exec "$NODE_BIN" ${shQuote(opts.agentJsPath)} ${shQuote(opts.configFile)} "$@"`,
    ''
  ].join('\n')
  atomicWrite(launcher, script, 0o755)
  chmodSync(launcher, 0o755)
  atomicWrite(cli, cliScript, 0o755)
  chmodSync(cli, 0o755)
  return { command: launcher, args: [] }
}

export function providerConfigPath(id: AgentProviderId, env: ConnectEnv = {}): string {
  const home = env.homeDir ?? homedir()
  const platform = env.platform ?? process.platform
  switch (id) {
    case 'claude':
      return join(home, '.claude.json')
    case 'codex':
      return join(home, '.codex', 'config.toml')
    case 'opencode': {
      const base = platform === 'win32'
        ? (env.appData ?? process.env.APPDATA ?? join(home, 'AppData', 'Roaming'))
        : (env.xdgConfigHome ?? process.env.XDG_CONFIG_HOME ?? join(home, '.config'))
      return join(base, 'opencode', 'opencode.json')
    }
    case 'antigravity':
      return join(home, '.gemini', 'antigravity', 'mcp_config.json')
  }
}

/** Claude Code can keep separate setups in folders such as `~/.claude-work`, each with its own config. */
function providerConfigPaths(id: AgentProviderId, env: ConnectEnv): string[] {
  const main = providerConfigPath(id, env)
  if (id !== 'claude') return [main]
  const home = env.homeDir ?? homedir()
  const custom = env.claudeConfigDir ?? (env.homeDir ? undefined : process.env.CLAUDE_CONFIG_DIR)
  let folders: string[] = []
  try { folders = readdirSync(home).filter(name => name.startsWith('.claude')).map(name => join(home, name)) } catch { /* unreadable home */ }
  const found = [main, ...[...(custom ? [custom] : []), ...folders].map(dir => join(dir, '.claude.json'))].filter(file => existsSync(file))
  const unique = new Map(found.map(file => [realpathSync(file), file]))
  return unique.size ? [...unique.values()] : [main]
}

function readJsonObject(filePath: string): Record<string, unknown> {
  if (!existsSync(filePath)) return {}
  const raw = readFileSync(filePath, 'utf8').trim()
  if (!raw) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error(`Could not read ${filePath} because it is not valid JSON.`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Unexpected config format in ${filePath}.`)
  }
  return parsed as Record<string, unknown>
}

const CODEX_COOPER_HEADER = /^\s*\[\s*mcp_servers\.cooper(?:\.[^\]]+)?\s*\]\s*(?:#.*)?$/
const TOML_TABLE_HEADER = /^\s*\[/

function stripCodexCooperBlock(toml: string): { content: string; found: boolean } {
  const lines = toml.split(/\r?\n/)
  const out: string[] = []
  let skipping = false
  let found = false
  for (const line of lines) {
    if (CODEX_COOPER_HEADER.test(line)) {
      skipping = true
      found = true
      continue
    }
    if (skipping && TOML_TABLE_HEADER.test(line)) {
      skipping = false
    }
    if (!skipping) out.push(line)
  }
  const cleaned = out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()
  return { content: cleaned ? cleaned + '\n' : '', found }
}

function hasCodexCooperBlock(toml: string): boolean {
  return toml.split(/\r?\n/).some(line => CODEX_COOPER_HEADER.test(line))
}

function isConnected(id: AgentProviderId, configPath: string): boolean {
  if (!existsSync(configPath)) return false
  try {
    if (id === 'codex') return hasCodexCooperBlock(readFileSync(configPath, 'utf8'))
    const obj = readJsonObject(configPath)
    const map = id === 'opencode' ? obj.mcp : obj.mcpServers
    return !!(map && typeof map === 'object' && !Array.isArray(map) && Object.hasOwn(map, 'cooper'))
  } catch {
    return false
  }
}

export function getProviderStatus(id: AgentProviderId, env: ConnectEnv = {}): AgentProviderStatus {
  const paths = providerConfigPaths(id, env)
  const [configPath] = paths
  const detected = existsSync(configPath) || (id !== 'claude' && existsSync(dirname(configPath)))
  return { id, configPath, setups: paths.length, detected, connected: paths.every(path => isConnected(id, path)) }
}

export function listProviderStatuses(env: ConnectEnv = {}): AgentProviderStatus[] {
  return PROVIDERS.map(id => getProviderStatus(id, env))
}

export function connectProvider(id: AgentProviderId, launcher: AgentLauncher, env: ConnectEnv = {}): AgentProviderStatus {
  const paths = providerConfigPaths(id, env)
  // Check every file first so one broken config never leaves the rest half done.
  if (id !== 'codex') paths.forEach(readJsonObject)
  for (const path of paths) connectConfig(id, launcher, path)
  return getProviderStatus(id, env)
}

function connectConfig(id: AgentProviderId, launcher: AgentLauncher, configPath: string): void {
  backupOnce(configPath)
  const mcpArgs = [...launcher.args, 'mcp']
  if (id === 'codex') {
    const existing = existsSync(configPath) ? readFileSync(configPath, 'utf8') : ''
    const { content } = stripCodexCooperBlock(existing)
    const block = `[mcp_servers.cooper]\ncommand = ${tomlString(launcher.command)}\nargs = [${mcpArgs.map(tomlString).join(', ')}]\n`
    const next = content ? `${content.trimEnd()}\n\n${block}` : block
    atomicWrite(configPath, next)
    return
  }
  const obj = readJsonObject(configPath)
  if (id === 'opencode') {
    const prev = obj.mcp && typeof obj.mcp === 'object' && !Array.isArray(obj.mcp)
      ? (obj.mcp as Record<string, unknown>)
      : {}
    obj.mcp = { ...prev, cooper: { type: 'local', command: [launcher.command, ...mcpArgs] } }
  } else if (id === 'claude') {
    const prev = obj.mcpServers && typeof obj.mcpServers === 'object' && !Array.isArray(obj.mcpServers)
      ? (obj.mcpServers as Record<string, unknown>)
      : {}
    obj.mcpServers = { ...prev, cooper: { type: 'stdio', command: launcher.command, args: mcpArgs } }
  } else {
    const prev = obj.mcpServers && typeof obj.mcpServers === 'object' && !Array.isArray(obj.mcpServers)
      ? (obj.mcpServers as Record<string, unknown>)
      : {}
    obj.mcpServers = { ...prev, cooper: { command: launcher.command, args: mcpArgs } }
  }
  atomicWrite(configPath, JSON.stringify(obj, null, 2) + '\n')
}

export function disconnectProvider(id: AgentProviderId, env: ConnectEnv = {}): AgentProviderStatus {
  const paths = providerConfigPaths(id, env)
  if (id !== 'codex') paths.forEach(readJsonObject)
  for (const path of paths) disconnectConfig(id, path)
  return getProviderStatus(id, env)
}

function disconnectConfig(id: AgentProviderId, configPath: string): void {
  if (!existsSync(configPath)) return
  backupOnce(configPath)
  if (id === 'codex') {
    const existing = readFileSync(configPath, 'utf8')
    const { content, found } = stripCodexCooperBlock(existing)
    if (found) atomicWrite(configPath, content)
    return
  }
  const obj = readJsonObject(configPath)
  const key = id === 'opencode' ? 'mcp' : 'mcpServers'
  const prev = obj[key]
  if (prev && typeof prev === 'object' && !Array.isArray(prev) && Object.hasOwn(prev, 'cooper')) {
    const next = { ...(prev as Record<string, unknown>) }
    delete next.cooper
    obj[key] = next
    atomicWrite(configPath, JSON.stringify(obj, null, 2) + '\n')
  }
}

export function formatManualSetup(
  action: 'claude' | 'codex' | 'opencode' | 'mcp' | 'cli',
  launcher: AgentLauncher,
  platform: NodeJS.Platform = process.platform
): string {
  const quote = platform === 'win32' ? cmdQuote : shQuote
  const quoted = [launcher.command, ...launcher.args].map(quote).join(' ')
  const mcpArgs = [...launcher.args, 'mcp']
  switch (action) {
    case 'claude':
      return `claude mcp add cooper -- ${quoted} mcp`
    case 'codex':
      return `codex mcp add cooper -- ${quoted} mcp`
    case 'opencode':
      return JSON.stringify({ mcp: { cooper: { type: 'local', command: [launcher.command, ...mcpArgs] } } }, null, 2)
    case 'mcp':
      return JSON.stringify({ mcpServers: { cooper: { command: launcher.command, args: mcpArgs } } }, null, 2)
    case 'cli':
      return `${quoted} workspace inspect --json`
  }
}
