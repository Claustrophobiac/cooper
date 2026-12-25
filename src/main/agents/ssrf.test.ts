import { describe, expect, it } from 'vitest'
import { classifyAgentHost, isAgentUrlBlockedBySsrf, resolveAndCheckAgentUrl } from './ssrf'

describe('agent SSRF protection', () => {
  it.each([
    ['example.com', 'public'],
    ['8.8.8.8', 'public'],
    ['198.18.0.1', 'public'], // Fake-IP proxy range (Clash/Surge)
    ['2606:4700:4700::1111', 'public'],
    ['localhost', 'loopback'],
    ['app.localhost', 'loopback'],
    ['127.0.0.1', 'loopback'],
    ['127.42.0.1', 'loopback'],
    ['::1', 'loopback'],
    ['[::1]', 'loopback'],
    ['::ffff:127.0.0.1', 'loopback'],
    ['2002:7f00:1::', 'loopback'],
    ['169.254.169.254', 'private'],
    ['::ffff:169.254.169.254', 'private'],
    ['::ffff:a9fe:a9fe', 'private'],
    ['2002:a9fe:a9fe::', 'private'],
    ['64:ff9b:1::1', 'private'],
    ['fec0::1', 'private'],
    ['metadata.google.internal', 'private'],
    ['10.0.0.1', 'private'],
    ['172.16.5.10', 'private'],
    ['192.168.1.1', 'private'],
    ['100.64.0.1', 'private'],
    ['0.0.0.0', 'private'],
    ['::', 'private'],
    ['fc00::1', 'private'],
    ['fd12:3456::1', 'private'],
    ['fe80::1', 'private'],
    ['printer.local', 'private'],
    ['service.internal', 'private']
  ] as const)('classifies %s as %s', (host, expected) => {
    expect(classifyAgentHost(host)).toBe(expected)
  })

  it('blocks private/metadata hosts and WebSockets, while exempting explicitly approved origins', () => {
    expect(isAgentUrlBlockedBySsrf('http://169.254.169.254/latest/meta-data/', { allowLoopback: true })).toMatch(/Private/)
    expect(isAgentUrlBlockedBySsrf('ws://127.0.0.1:9222/devtools', { allowLoopback: false })).toMatch(/loopback/)
    expect(isAgentUrlBlockedBySsrf('wss://169.254.169.254/ws', { allowLoopback: true })).toMatch(/Private/)
    expect(isAgentUrlBlockedBySsrf('http://192.168.1.1/', { allowLoopback: true })).toMatch(/Private/)
    expect(isAgentUrlBlockedBySsrf('http://0x7f000001/', { allowLoopback: false })).toMatch(/loopback/)
    expect(isAgentUrlBlockedBySsrf('http://localhost:3000/', { allowLoopback: false })).toMatch(/loopback/)
    expect(isAgentUrlBlockedBySsrf('http://localhost:3000/', { allowLoopback: true })).toBeNull()
    expect(isAgentUrlBlockedBySsrf('https://example.com/', { allowLoopback: false })).toBeNull()

    // Explicitly user-approved internal origin is exempted (including HTTPS upgrades of http:// origins)
    const approved = new Set(['https://intranet.internal', 'http://10.0.0.5:8080'])
    expect(isAgentUrlBlockedBySsrf('https://intranet.internal/app', { allowLoopback: false, approvedOrigins: approved })).toBeNull()
    expect(isAgentUrlBlockedBySsrf('wss://intranet.internal/ws', { allowLoopback: false, approvedOrigins: approved })).toBeNull()
    expect(isAgentUrlBlockedBySsrf('https://10.0.0.5:8080/api', { allowLoopback: false, approvedOrigins: approved })).toBeNull()
    expect(isAgentUrlBlockedBySsrf('wss://10.0.0.5:8080/ws', { allowLoopback: false, approvedOrigins: approved })).toBeNull()
  })

  it('catches DNS-rebinding domains resolving to loopback or metadata IPs and skips DNS when proxy is active', async () => {
    const rebindMeta = async () => [{ address: '169.254.169.254' }]
    const rebindLocal = async () => [{ address: '127.0.0.1' }]
    const pub = async () => [{ address: '93.184.216.34' }]

    expect(await resolveAndCheckAgentUrl('https://evil.example/', { allowLoopback: true, lookup: rebindMeta })).toMatch(/private\/metadata/)
    expect(await resolveAndCheckAgentUrl('https://evil.example/', { allowLoopback: false, lookup: rebindLocal })).toMatch(/loopback/)
    expect(await resolveAndCheckAgentUrl('https://example.com/', { allowLoopback: false, lookup: pub })).toBeNull()
    // When proxy is active, skip local DNS so hostnames don't leak past proxy
    expect(await resolveAndCheckAgentUrl('https://evil.example/', { allowLoopback: false, skipDnsLookup: true, lookup: rebindLocal })).toBeNull()
  })
})
