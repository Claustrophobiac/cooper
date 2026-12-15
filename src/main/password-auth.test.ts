import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { name: 'Cooper' },
  systemPreferences: { canPromptTouchID: () => false }
}))

import { linuxPolkitPolicyId, verifyLinuxPolkit } from './password-auth'

describe('linuxPolkitPolicyId', () => {
  it('distinguishes stable and beta channels', () => {
    expect(linuxPolkitPolicyId('Cooper')).toBe('com.cooper.browser')
    expect(linuxPolkitPolicyId('Cooper Dev')).toBe('com.cooper.browser')
    expect(linuxPolkitPolicyId('Cooper Beta')).toBe('com.cooper.browser.beta')
  })
})

describe('verifyLinuxPolkit', () => {
  it('uses pkcheck with auth_self policy when the policy file is installed', async () => {
    const exec = vi.fn().mockResolvedValue({ stdout: '', stderr: '' })
    const ok = await verifyLinuxPolkit({
      appName: 'Cooper',
      pid: 4242,
      username: 'alex',
      exists: (p) => p === '/usr/share/polkit-1/actions/com.cooper.browser.policy',
      exec
    })
    expect(ok).toBe(true)
    expect(exec).toHaveBeenCalledOnce()
    expect(exec).toHaveBeenCalledWith(
      'pkcheck',
      ['--action-id', 'com.cooper.browser.unlock-passwords', '--process', '4242', '--allow-user-interaction'],
      { timeout: 60000 }
    )
  })

  it('does not re-prompt via pkexec when the user cancels pkcheck', async () => {
    const exec = vi.fn().mockRejectedValue(Object.assign(new Error('dismissed'), { code: 3, stderr: 'Not authorized.' }))
    const ok = await verifyLinuxPolkit({
      appName: 'Cooper Beta',
      pid: 99,
      username: 'alex',
      exists: (p) => p === '/usr/share/polkit-1/actions/com.cooper.browser.beta.policy' || p === '/usr/bin/true',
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
      exists: (p) => p === '/usr/bin/true',
      exec
    })
    expect(ok).toBe(true)
    expect(exec).toHaveBeenCalledOnce()
    expect(exec).toHaveBeenCalledWith('pkexec', ['--user', 'alex', '/usr/bin/true'], { timeout: 60000 })
  })

  it('rejects invalid usernames before invoking pkexec', async () => {
    const exec = vi.fn()
    const ok = await verifyLinuxPolkit({
      appName: 'Cooper',
      username: 'alex;rm -rf /',
      exists: (p) => p === '/usr/bin/true',
      exec
    })
    expect(ok).toBe(false)
    expect(exec).not.toHaveBeenCalled()
  })
})
