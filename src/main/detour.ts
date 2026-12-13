/**
 * Sign-in and payment flows ("detours") and script redirects should not
 * grow the trail. This decides what a committed navigation does.
 */

/** Hosts that are always sign-in / payment / verification plumbing. */
const KNOWN_HOSTS = [
  'accounts.google.com',
  'accounts.youtube.com',
  'appleid.apple.com',
  'idmsa.apple.com',
  'login.microsoftonline.com',
  'login.microsoft.com',
  'login.live.com',
  'auth0.com',
  'okta.com',
  'oktapreview.com',
  'onelogin.com',
  'duosecurity.com',
  'clerk.accounts.dev',
  'accounts.dev',
  'amazoncognito.com',
  'checkout.stripe.com',
  'hooks.stripe.com',
  'pay.stripe.com',
  'hcaptcha.com',
  'challenges.cloudflare.com'
]

/** Host + path prefixes for providers whose main site is a normal site. */
const KNOWN_PATHS: [host: string, path: RegExp][] = [
  ['github.com', /^\/(login|session|sessions)(\/|$)/],
  ['www.paypal.com', /^\/(checkoutnow|signin|webapps\/hermes|pay|authflow)/],
  ['paypal.com', /^\/(checkoutnow|signin|webapps\/hermes|pay|authflow)/],
  ['www.google.com', /^\/recaptcha\//],
  ['www.facebook.com', /^\/(v[\d.]+\/)?dialog\/oauth/],
  ['discord.com', /^\/oauth2\//],
  ['slack.com', /^\/(oauth|openid)\//]
]

const AUTH_PATH = /(^|[/])(oauth2?|authorize|signin|sign-in|login|log-in|sso|saml|openid|3ds|threeds|3d_secure|callback|checkout|payment|mfa|2fa|two-factor|verify)([/_.]|$)/i
const AUTH_HOST = /^(login|auth|sso|signin|accounts|id|secure)\./i
const AUTH_PARAMS = ['code', 'state', 'id_token', 'access_token', 'SAMLRequest', 'SAMLResponse', 'ticket', 'oauth_token']

function parse(url: string): URL | null {
  try {
    return new URL(url)
  } catch {
    return null
  }
}

function hostMatches(host: string, known: string): boolean {
  return host === known || host.endsWith(`.${known}`)
}

/** True for pages that are sign-in, payment or verification steps. */
export function isAuthUrl(url: string, extraHosts: readonly string[] = []): boolean {
  const u = parse(url)
  if (!u || !/^https?:$/.test(u.protocol)) return false
  const host = u.hostname.toLowerCase()
  if (KNOWN_HOSTS.some((k) => hostMatches(host, k))) return true
  if (extraHosts.some((k) => hostMatches(host, k))) return true
  if (KNOWN_PATHS.some(([h, p]) => host === h && p.test(u.pathname))) return true
  if (AUTH_HOST.test(host) || AUTH_PATH.test(u.pathname)) return true
  // An OAuth/SAML return lands on the app with these in the query.
  const params = u.searchParams
  if (params.has('code') && params.has('state')) return true
  const hash = new URLSearchParams(u.hash.slice(1))
  return AUTH_PARAMS.slice(2).some((p) => params.has(p) || hash.has(p))
}

const TWO_PART_TLDS = /\.(co|com|org|net|ac|gov|edu)\.[a-z]{2}$/i

/** Rough registrable domain: "app.example.com" → "example.com". */
export function siteOf(url: string): string {
  const host = parse(url)?.hostname.toLowerCase() ?? ''
  const parts = host.split('.')
  const keep = TWO_PART_TLDS.test(host) ? 3 : 2
  return parts.slice(-keep).join('.')
}

export type NavDecision =
  /** Update the current node in place (script redirect, replace). */
  | 'merge'
  /** A normal page sent us into a sign-in flow: remember it, update in place. */
  | 'detour-start'
  /** Still inside the flow: update in place, keep the original row. */
  | 'detour-step'
  /** Back on a normal page: the node becomes this page. */
  | 'detour-end'
  /** A real step: child node (or back-to-parent / existing child). */
  | 'branch'

export interface NavInput {
  fromUrl: string
  toUrl: string
  inDetour: boolean
  /** A trusted click/keypress in the page shortly before the navigation. */
  userGesture: boolean
  /** The navigation replaced the history entry (location.replace etc). */
  replaced: boolean
  /** User-added sign-in hosts from Settings. */
  extraAuthHosts?: readonly string[]
  /** Whether clicking a link on the same site branches or stays on the current page. */
  sameSiteLinks?: 'branch' | 'replace'
}

export function decideNavigation(n: NavInput): NavDecision {
  const toAuth = isAuthUrl(n.toUrl, n.extraAuthHosts)
  if (n.inDetour) return toAuth ? 'detour-step' : 'detour-end'
  // Direct browsing within an account provider can continue normally.
  if (toAuth && (!isAuthUrl(n.fromUrl, n.extraAuthHosts) || siteOf(n.toUrl) !== siteOf(n.fromUrl))) return 'detour-start'
  if (!n.userGesture || n.replaced) return 'merge'
  if (n.sameSiteLinks === 'replace' && siteOf(n.toUrl) && siteOf(n.toUrl) === siteOf(n.fromUrl)) return 'merge'
  return 'branch'
}
