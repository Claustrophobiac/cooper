import type { Pin, Snapshot } from '../shared/types'

const colors = new Map([
  ['web.whatsapp.com', '#087c49'],
  ['web.telegram.org', '#0875ad'],
  ['discord.com', '#5059d5'],
  ['app.slack.com', '#761b58'],
  ['messenger.com', '#0866d9'],
  ['www.messenger.com', '#0866d9'],
  ['mail.google.com', '#bf3026']
])

function activity(url: string, title: string) {
  if (!url.startsWith('https://')) return
  const host = URL.parse(url)?.hostname
  const color = host && colors.get(host)
  if (!color) return
  // Gmail folder counts are only meaningful here for the inbox.
  const match = host === 'mail.google.com'
    ? /^Inbox (\(\d+(?:,\d{3})*\+?\))(?=\s|$)/i.exec(title)
    : /^(\(\d+\+?\))(?=\s|$)/.exec(title)
  if (!match) return
  const count = match[1].slice(1, -1).replaceAll(',', '')
  return { count, color, title: title.replace(match[1], '').replace(/  +/, ' ').trim() }
}

// Keep transient icons and counts with the document, including while its view is
// preloading or parked for account switching. Only save a plain fallback.
export class PinActivity {
  private icon: string | null = null
  private dynamic = false
  private unread?: ReturnType<typeof activity>

  setTitle(url: string, title: string) {
    this.unread = activity(url, title)
    return this.unread?.title ?? title
  }

  setIcon(icon: string | null) {
    if (this.icon && this.icon !== icon) this.dynamic = true
    this.icon = icon
    return !this.dynamic && icon && /^https?:\/\//.test(icon) && !this.unread ? icon : null
  }

  snapshot(pin: Pin): Snapshot['pins'][number] {
    const { unread, icon } = this
    const result: Snapshot['pins'][number] = { ...pin }
    if (icon) result.favicon = icon
    if (unread && parseInt(unread.count, 10) > 0) {
      result.unread = {
        count: unread.count,
        color: unread.color,
        native: !!icon && (this.dynamic || icon.startsWith('data:image/'))
      }
    }
    return result
  }
}

export function restingPin(pin: Pin): Pin {
  const saved = activity(pin.url, pin.title)
  return {
    ...pin,
    title: pin.customTitle ? pin.title : saved?.title ?? pin.title,
    favicon: pin.favicon?.startsWith('data:') || (saved && !pin.customTitle) ? null : pin.favicon
  }
}
