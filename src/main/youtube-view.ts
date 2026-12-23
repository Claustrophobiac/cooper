import type { Cookie, CookiesSetDetails, Session } from 'electron'

const KEEP_SECONDS = 365 * 24 * 60 * 60

/**
 * YouTube keeps the theater/default view choice in a session cookie named `wide`, which is lost on
 * quit. Returns the same cookie with an expiry, or null for any cookie that should be left alone.
 */
export function lastingViewCookie(cookie: Cookie, nowMs: number): CookiesSetDetails | null {
  if (cookie.name !== 'wide' || !cookie.session) return null
  const host = (cookie.domain ?? '').replace(/^\./, '')
  if (host !== 'youtube.com' && host !== 'www.youtube.com') return null
  const path = cookie.path ?? '/'
  return {
    url: `https://${host}${path}`,
    name: cookie.name,
    value: cookie.value,
    // A host-only cookie has to stay host-only, or this would add a second one beside it.
    ...(cookie.hostOnly ? {} : { domain: cookie.domain }),
    path,
    secure: cookie.secure,
    httpOnly: cookie.httpOnly,
    sameSite: cookie.sameSite,
    expirationDate: Math.floor(nowMs / 1000) + KEEP_SECONDS
  }
}

/** Keeps YouTube's last view choice across restarts. The saved copy isn't a session cookie, so this never loops. */
export function keepYouTubeView(ses: Session): void {
  ses.cookies.on('changed', (_event, cookie, _cause, removed) => {
    if (removed) return
    const lasting = lastingViewCookie(cookie, Date.now())
    if (!lasting) return
    void ses.cookies.set(lasting).catch((err) => console.error('[youtube-view] could not keep the view choice', err))
  })
}
