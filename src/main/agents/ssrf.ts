import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'

export type HostNetworkClass = 'public' | 'loopback' | 'private'

const METADATA_HOSTS = new Set([
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'instance-data',
  'instance-data.ec2.internal'
])

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split('.')
  if (parts.length !== 4) return null
  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : -1))
  if (nums.some((n) => n < 0 || n > 255)) return null
  return nums as [number, number, number, number]
}

function classifyIpv4(octets: [number, number, number, number]): HostNetworkClass {
  const [a, b, c] = octets
  // 127.0.0.0/8 loopback
  if (a === 127) return 'loopback'
  // 0.0.0.0/8 unspecified ("this network")
  if (a === 0) return 'private'
  // 10.0.0.0/8 RFC1918
  if (a === 10) return 'private'
  // 100.64.0.0/10 CGNAT + 100.100.100.200 cloud metadata
  if (a === 100 && b >= 64 && b <= 127) return 'private'
  // 169.254.0.0/16 link-local & AWS/GCP/Azure metadata
  if (a === 169 && b === 254) return 'private'
  // 172.16.0.0/12 RFC1918
  if (a === 172 && b >= 16 && b <= 31) return 'private'
  // 192.168.0.0/16 RFC1918
  if (a === 192 && b === 168) return 'private'
  // 192.0.0.0/24, 192.0.2.0/24, 224.0.0.0/4 multicast, 240.0.0.0/4 reserved
  // Note: 198.18.0.0/15 is intentionally not blocked because Clash/Surge TUN fake-IP proxies use it.
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return 'private'
  if (a >= 224) return 'private'
  return 'public'
}

function expandIpv6(raw: string): number[] | null {
  let addr = raw.toLowerCase()
  // Strip zone ID (e.g. fe80::1%en0)
  const zoneIdx = addr.indexOf('%')
  if (zoneIdx >= 0) addr = addr.slice(0, zoneIdx)

  // Convert embedded IPv4 tail (e.g. ::ffff:127.0.0.1) to two 16-bit hextets
  const lastColon = addr.lastIndexOf(':')
  if (lastColon >= 0 && addr.slice(lastColon + 1).includes('.')) {
    const v4 = parseIpv4Octets(addr.slice(lastColon + 1))
    if (!v4) return null
    const hi = ((v4[0] << 8) | v4[1]).toString(16)
    const lo = ((v4[2] << 8) | v4[3]).toString(16)
    addr = `${addr.slice(0, lastColon)}:${hi}:${lo}`
  }

  const halves = addr.split('::')
  if (halves.length > 2) return null
  const left = halves[0] ? halves[0].split(':') : []
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0
  if (missing < 0 || (halves.length === 1 && left.length !== 8)) return null

  const groups = [...left, ...Array(missing).fill('0'), ...right]
  if (groups.length !== 8) return null
  const nums = groups.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : -1))
  return nums.some((n) => n < 0) ? null : nums
}

function classifyIpv6(raw: string): HostNetworkClass {
  const g = expandIpv6(raw)
  if (!g) return 'private'
  const allZeroPrefix6 = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0
  // :: unspecified
  if (allZeroPrefix6 && g[5] === 0 && g[6] === 0 && g[7] === 0) return 'private'
  // ::1 loopback
  if (allZeroPrefix6 && g[5] === 0 && g[6] === 0 && g[7] === 1) return 'loopback'
  // ::ffff:a.b.c.d IPv4-mapped IPv6 & ::a.b.c.d IPv4-compatible IPv6
  if (allZeroPrefix6 && (g[5] === 0xffff || g[5] === 0)) {
    return classifyIpv4([g[6] >>> 8, g[6] & 0xff, g[7] >>> 8, g[7] & 0xff])
  }
  // 64:ff9b::/96 well-known NAT64 prefix
  if (g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
    return classifyIpv4([g[6] >>> 8, g[6] & 0xff, g[7] >>> 8, g[7] & 0xff])
  }
  // 64:ff9b:1::/48 local-use NAT64 prefix (RFC 8215)
  if (g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0x0001) return 'private'
  // 2002::/16 6to4 tunneling embeds an IPv4 address in g[1], g[2]
  if (g[0] === 0x2002) {
    return classifyIpv4([g[1] >>> 8, g[1] & 0xff, g[2] >>> 8, g[2] & 0xff])
  }
  // 100::/64 discard prefix, 2001:db8::/32 documentation
  if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return 'private'
  if (g[0] === 0x2001 && g[1] === 0x0db8) return 'private'
  // fc00::/7 unique local addresses
  if ((g[0] & 0xfe00) === 0xfc00) return 'private'
  // fe80::/10 link-local & fec0::/10 deprecated site-local
  if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0) return 'private'
  // ff00::/8 multicast
  if ((g[0] & 0xff00) === 0xff00) return 'private'
  return 'public'
}

/** Classifies a URL hostname or IP literal as public, loopback, or private/link-local/metadata. */
export function classifyAgentHost(rawHost: string): HostNetworkClass {
  const trimmed = rawHost.trim().toLowerCase().replace(/\.+$/, '')
  if (!trimmed) return 'private'
  const unwrapped = trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed.slice(1, -1) : trimmed

  if (unwrapped === 'localhost' || unwrapped.endsWith('.localhost')) return 'loopback'
  if (METADATA_HOSTS.has(unwrapped) || unwrapped.endsWith('.local') || unwrapped.endsWith('.internal')) {
    return 'private'
  }

  const v4 = parseIpv4Octets(unwrapped)
  if (v4) return classifyIpv4(v4)
  if (unwrapped.includes(':')) return classifyIpv6(unwrapped)

  return 'public'
}

function originOfAnyWebUrl(parsed: URL): string | null {
  if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.origin
  if (parsed.protocol === 'ws:') return `http://${parsed.host}`
  if (parsed.protocol === 'wss:') return `https://${parsed.host}`
  return null
}

/**
 * Returns true if `webOrigin` matches an approved origin or is the HTTPS upgrade
 * of an approved `http://` origin (matching `allowsOrigin` in AgentBrowser).
 */
export function isApprovedAgentOrigin(
  approvedOrigins: ReadonlySet<string> | null | undefined,
  webOrigin: string | null
): boolean {
  if (!approvedOrigins || !webOrigin) return false
  if (approvedOrigins.has(webOrigin)) return true
  return webOrigin.startsWith('https://') && approvedOrigins.has(`http://${webOrigin.slice('https://'.length)}`)
}

/**
 * Synchronous SSRF check on a target URL's host (supports http, https, ws, wss).
 * - Explicitly user-approved origins (`approvedOrigins`) are exempted (including HTTPS upgrades)
 *   so authenticated intranet apps continue to work.
 * - Private/LAN/link-local/cloud-metadata addresses are blocked.
 * - Loopback (`localhost`, `127.0.0.0/8`, `::1`) is blocked unless `allowLoopback` is true.
 */
export function isAgentUrlBlockedBySsrf(
  rawUrl: string,
  opts: { allowLoopback: boolean; approvedOrigins?: ReadonlySet<string> | null }
): string | null {
  const parsed = URL.parse(rawUrl)
  if (
    !parsed ||
    (parsed.protocol !== 'http:' &&
      parsed.protocol !== 'https:' &&
      parsed.protocol !== 'ws:' &&
      parsed.protocol !== 'wss:')
  ) {
    return 'Only http://, https://, ws://, and wss:// URLs are allowed.'
  }
  const webOrigin = originOfAnyWebUrl(parsed)
  if (isApprovedAgentOrigin(opts.approvedOrigins, webOrigin)) return null

  const kind = classifyAgentHost(parsed.hostname)
  if (kind === 'private') {
    return 'Private network, link-local, and metadata addresses are blocked in agent tabs.'
  }
  if (kind === 'loopback' && !opts.allowLoopback) {
    return 'Public agent tabs cannot navigate or request localhost/loopback addresses.'
  }
  return null
}

export type DnsLookupFn = (hostname: string) => Promise<readonly { address: string }[]>

const defaultLookup: DnsLookupFn = (hostname) => dnsLookup(hostname, { all: true })

/**
 * Checks both the URL host and its resolved DNS records (defending against DNS-rebinding
 * hosts like `169.254.169.254.nip.io` or `127.0.0.1.nip.io`).
 * Skips local DNS resolution when `skipDnsLookup` is true (e.g., an active proxy resolves DNS remotely).
 */
export async function resolveAndCheckAgentUrl(
  rawUrl: string,
  opts: {
    allowLoopback: boolean
    approvedOrigins?: ReadonlySet<string> | null
    skipDnsLookup?: boolean
    lookup?: DnsLookupFn
  }
): Promise<string | null> {
  const syncReason = isAgentUrlBlockedBySsrf(rawUrl, opts)
  if (syncReason) return syncReason
  const parsed = URL.parse(rawUrl)!
  const webOrigin = originOfAnyWebUrl(parsed)
  if (isApprovedAgentOrigin(opts.approvedOrigins, webOrigin)) return null
  if (opts.skipDnsLookup) return null

  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (isIP(host) !== 0 || host === 'localhost' || host.endsWith('.localhost')) return null
  try {
    const records = await (opts.lookup ?? defaultLookup)(host)
    for (const rec of records) {
      const kind = classifyAgentHost(rec.address)
      if (kind === 'private') {
        return `Host "${host}" resolves to a blocked private/metadata address.`
      }
      if (kind === 'loopback' && !opts.allowLoopback) {
        return `Host "${host}" resolves to a blocked loopback address.`
      }
    }
  } catch {
    // Allow DNS failures to fall through to Chromium/proxy.
  }
  return null
}
