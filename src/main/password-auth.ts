import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { systemPreferences, type BaseWindow } from 'electron'

const run = promisify(execFile)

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
  } catch {
    // Cancellation, unavailable providers and execution failures all deny access.
  }
  return false
}
