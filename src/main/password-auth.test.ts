import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { name: 'Cooper' },
  systemPreferences: { canPromptTouchID: () => false }
}))

import { linuxPolkitPolicyId, linuxPolkitProcessSpec, verifyLinuxPolkit } from './password-auth'

describe('linuxPolkitPolicyId', () => {
  it('distinguishes stable and beta channels', () => {
    expect(linuxPolkitPolicyId('Cooper')).toBe('com.cooper.browser')
    expect(linuxPolkitPolicyId('Cooper Dev')).toBe('com.cooper.browser')
    expect(linuxPolkitPolicyId('Cooper Beta')).toBe('com.cooper.browser.beta')
  })
})

describe('verifyLinuxPolkit', () => {
  it('uses pkcheck with auth_self policy and pid,starttime,uid when /proc stat is available', async () => {
    const exec = vi.fn().mockResolvedValue({ stdout: '', stderr: '' })
    const fakeProcStat = '4242 (cooper (main)) S 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 987654 20 21'
    expect(linuxPolkitProcessSpec(4242, 1000, () => fakeProcStat)).toBe('4242,987654,1000')
    const ok = await verifyLinuxPolkit({
      appName: 'Cooper',
      pid: 4242,
      uid: 1000,
      username: 'alex',
      readProcStat: () => fakeProcStat,
      exists: (p) => p === '/usr/share/polkit-1/actions/com.cooper.browser.policy' || p === '/usr/bin/pkcheck',
      exec
    })
    expect(ok).toBe(true)
    expect(exec).toHaveBeenCalledOnce()
    expect(exec).toHaveBeenCalledWith(
      '/usr/bin/pkcheck',
      ['--action-id', 'com.cooper.browser.unlock-passwords', '--process', '4242,987654,1000', '--allow-user-interaction'],
      { timeout: 60000 }
    )
  })

  it('does not re-prompt via pkexec when the user cancels pkcheck', async () => {
    const exec = vi.fn().mockRejectedValue(Object.assign(new Error('dismissed'), { code: 3, stderr: 'Not authorized.' }))
    const ok = await verifyLinuxPolkit({
      appName: 'Cooper Beta',
      pid: 99,
      username: 'alex',
      exists: (p) =>
        p === '/usr/share/polkit-1/actions/com.cooper.browser.beta.policy' ||
        p === '/usr/bin/pkcheck' ||
        p === '/usr/bin/pkexec' ||
        p === '/usr/bin/true',
      exec
    })
    expect(ok).toBe(false)
    expect(exec).toHaveBeenCalledOnce()
  })

  it('falls back to pkexec --user <username> true on AppImage / dev runs without a policy file', async () => {
    const exec = vi.fn().mockResolvedValue({ stdout: '', stderr: '' })
    const ok = await verifyLinuxPolkit({
      appName: 'Cooper',
      pid: 100,
      username: 'alex',
      exists: (p) => p === '/usr/bin/pkexec' || p === '/usr/bin/true',
      exec
    })
    expect(ok).toBe(true)
    expect(exec).toHaveBeenCalledOnce()
    expect(exec).toHaveBeenCalledWith('/usr/bin/pkexec', ['--user', 'alex', '/usr/bin/true'], { timeout: 60000 })
  })

  it('rejects invalid usernames before invoking pkexec', async () => {
    const exec = vi.fn()
    const ok = await verifyLinuxPolkit({
      appName: 'Cooper',
      username: 'alex;rm -rf /',
      exists: (p) => p === '/usr/bin/pkexec' || p === '/usr/bin/true',
      exec
    })
    expect(ok).toBe(false)
    expect(exec).not.toHaveBeenCalled()
  })
})
