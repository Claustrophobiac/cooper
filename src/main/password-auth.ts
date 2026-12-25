import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { app, systemPreferences, type BaseWindow } from 'electron'

const run = promisify(execFile)

const POLKIT_ACTIONS_DIR = '/usr/share/polkit-1/actions'

export function linuxPolkitPolicyId(appName: string): string {
  return /\bbeta\b/i.test(appName) ? 'com.cooper.browser.beta' : 'com.cooper.browser'
}

export interface LinuxPolkitDeps {
  appName?: string
  pid?: number
  uid?: number
  username?: string
  readProcStat?: (pid: number) => string | null
  exists?: (filePath: string) => boolean
  exec?: (file: string, args: string[], opts: { timeout: number }) => Promise<unknown>
}

/**
 * Formats `pkcheck --process <pid>,<start_time>,<uid>` to prevent Polkit PID-reuse races
 * (CVE-2013-4288). Falls back to `<pid>` only if `/proc/<pid>/stat` is unavailable.
 */
export function linuxPolkitProcessSpec(
  pid: number,
  uid: number | undefined,
  readProcStat: (pid: number) => string | null = (p) => {
    try {
      return readFileSync(`/proc/${p}/stat`, 'utf8')
    } catch {
      return null
    }
  }
): string {
  const stat = readProcStat(pid)
  if (stat) {
    const closeParen = stat.lastIndexOf(')')
    if (closeParen >= 0) {
      // Field 3 (state) is index 0 after ')'; field 22 (starttime) is index 19.
      const fields = stat.slice(closeParen + 1).trim().split(/\s+/)
      const startTime = fields[19]
      if (startTime && /^\d+$/.test(startTime)) {
        return typeof uid === 'number' && Number.isInteger(uid) && uid >= 0
          ? `${pid},${startTime},${uid}`
          : `${pid},${startTime}`
      }
    }
  }
  return String(pid)
}

/**
 * Verifies the desktop user on Linux via Polkit.
 *
 * - Installed `.deb`/`.rpm` builds ship a Polkit `.policy` with `auth_self`, so `pkcheck`
 *   prompts the current user (supporting non-admin users and PAM fingerprint sensors) with
 *   Cooper's custom message.
 * - AppImage and dev runs fall back to `pkexec --user <currentUser> true` so authentication
 *   still goes through the desktop Polkit agent without elevating to root.
 */
export async function verifyLinuxPolkit(deps: LinuxPolkitDeps = {}): Promise<boolean> {
  const exists = deps.exists ?? existsSync
  const exec = deps.exec ?? ((file, args, opts) => run(file, args, opts))
  const policyId = linuxPolkitPolicyId(deps.appName ?? app?.name ?? 'Cooper')
  const actionId = `${policyId}.unlock-passwords`
  const policyFile = `${POLKIT_ACTIONS_DIR}/${policyId}.policy`

  const pkcheckBin = exists('/usr/bin/pkcheck') ? '/usr/bin/pkcheck' : exists('/bin/pkcheck') ? '/bin/pkcheck' : null
  if (exists(policyFile) && pkcheckBin) {
    const pid = deps.pid ?? process.pid
    const uid = deps.uid ?? process.getuid?.()
    const procSpec = linuxPolkitProcessSpec(pid, uid, deps.readProcStat)
    try {
      await exec(
        pkcheckBin,
        ['--action-id', actionId, '--process', procSpec, '--allow-user-interaction'],
        { timeout: 60000 }
      )
      return true
    } catch (err) {
      const code = (err as { code?: string | number })?.code
      const stderr = String((err as { stderr?: string })?.stderr ?? '')
      // Only fall back when pkcheck or the policy action itself is missing; never re-prompt on cancel/deny.
      const missing = code === 'ENOENT' || /not registered|unknown action/i.test(stderr)
      if (!missing) return false
    }
  }

  const pkexecBin = exists('/usr/bin/pkexec') ? '/usr/bin/pkexec' : exists('/bin/pkexec') ? '/bin/pkexec' : null
  const trueBin = exists('/usr/bin/true') ? '/usr/bin/true' : exists('/bin/true') ? '/bin/true' : null
  if (!pkexecBin || !trueBin) return false

  let username = deps.username
  if (!username) {
    try {
      username = userInfo().username
    } catch {
      return false
    }
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(username)) return false

  try {
    await exec(pkexecBin, ['--user', username, trueBin], { timeout: 60000 })
    return true
  } catch {
    return false
  }
}

// LAContext supports the device password on Macs without a biometric sensor.
const macPrompt = `
ObjC.import('LocalAuthentication')
function run(argv) {
  const context = $.LAContext.alloc.init
  let result = 'pending'
  context.evaluatePolicyLocalizedReasonReply($.LAPolicyDeviceOwnerAuthentication, argv[0], function(ok, error) {
    result = Number(ok) === 1 ? 'verified' : 'denied'
  })
  while (result === 'pending') $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.1))
  return result
}`

// Desktop Windows Hello requires the owning HWND. Only a numeric handle enters
// this fixed script. No password, site or account data goes to the subprocess.
function windowsPrompt(handle: bigint): string {
  return `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$verifier = [Windows.Security.Credentials.UI.UserConsentVerifier,Windows.Security.Credentials.UI,ContentType=WindowsRuntime]
$result = [Windows.Security.Credentials.UI.UserConsentVerificationResult,Windows.Security.Credentials.UI,ContentType=WindowsRuntime]
$operation = [Windows.Foundation.IAsyncOperation\`1,Windows.Foundation,ContentType=WindowsRuntime].MakeGenericType($result)
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[ComImport, Guid("39E050C3-4E74-441A-8DC0-B81104DF949C"), InterfaceType(ComInterfaceType.InterfaceIsIInspectable)]
interface IVerifier {
  [return: MarshalAs(UnmanagedType.IInspectable)]
  object RequestVerificationForWindowAsync(IntPtr hwnd, [MarshalAs(UnmanagedType.HString)] string message, ref Guid iid);
}
public static class Consent {
  public static object Verify(object factory, long hwnd, Guid iid) {
    return ((IVerifier)factory).RequestVerificationForWindowAsync(new IntPtr(hwnd), "Verify your identity for Cooper Passwords", ref iid);
  }
}
'@
$factory = [System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeMarshal]::GetActivationFactory($verifier)
$request = [Consent]::Verify($factory, ${handle}, $operation.GUID)
$method = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Length -eq 1 -and $_.GetGenericArguments().Length -eq 1 } | Select-Object -First 1
$task = $method.MakeGenericMethod($result).Invoke($null, @($request))
if ($task.GetAwaiter().GetResult().ToString() -eq 'Verified') { 'verified' }
`
}

export async function verifyDevice(reason: string, win: BaseWindow | null): Promise<boolean> {
  try {
    if (process.platform === 'darwin') {
      if (systemPreferences.canPromptTouchID()) {
        await systemPreferences.promptTouchID(reason)
        return true
      }
      const result = await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', macPrompt, reason], { timeout: 60000 })
      return result.stdout.trim() === 'verified'
    }
    if (process.platform === 'win32' && win && !win.isDestroyed()) {
      const handle = win.getNativeWindowHandle().readBigUInt64LE()
      const script = Buffer.from(windowsPrompt(handle), 'utf16le').toString('base64')
      const exe = join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe')
      const result = await run(exe, ['-NoProfile', '-NonInteractive', '-EncodedCommand', script], {
        windowsHide: true,
        timeout: 60000
      })
      return result.stdout.trim() === 'verified'
    }
    if (process.platform === 'linux') {
      return await verifyLinuxPolkit()
    }
  } catch {
    // Cancellation, unavailable providers and execution failures all deny access.
  }
  return false
}
