import { ipcRenderer, webFrame } from 'electron'

// Apply page-level privacy flags (GPC + Passkeys toggle) and MediaSession hook in a single main-world script.
{
  let flags: { gpc?: boolean; allowPasskeys?: boolean } | null = null
  try {
    flags = ipcRenderer.sendSync('cooper:page-flags') as { gpc?: boolean; allowPasskeys?: boolean } | null
  } catch {
    // Ignore if main IPC is unavailable.
  }
  const parts: string[] = [
    `const KEY = '__cooperMediaHandlers';
    if (!window[KEY] && typeof MediaSession !== 'undefined') {
      const map = Object.create(null);
      Object.defineProperty(window, KEY, { value: map, configurable: false, enumerable: false });
      const orig = MediaSession.prototype.setActionHandler;
      if (typeof orig === 'function') {
        MediaSession.prototype.setActionHandler = function(action, handler) {
          if (typeof action === 'string') {
            if (typeof handler === 'function') map[action] = handler;
            else delete map[action];
          }
          return orig.call(this, action, handler);
        };
      }
    }`
  ]
  // Electron exposes FedCM but dismisses ArtStation's Google prompt. Let
  // gapi.auth2 detect that it's unavailable and use its own OAuth popup.
  if (location.origin === 'https://www.artstation.com' || location.origin === 'https://artstation.com') {
    parts.push('Reflect.deleteProperty(window, "IdentityCredential");')
  }
  if (flags?.gpc) {
    parts.push(`try {
      Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', {
        get: () => true,
        configurable: true,
        enumerable: true
      });
    } catch {}`)
  }
  if (flags?.allowPasskeys === false) {
    parts.push(`try {
      const creds = navigator.credentials;
      if (creds) {
        const block = (orig) => function(options) {
          if (options && 'publicKey' in options) {
            return Promise.reject(new DOMException('Passkeys are disabled in Cooper settings.', 'NotAllowedError'));
          }
          return orig.apply(this, arguments);
        };
        if (typeof creds.get === 'function') creds.get = block(creds.get);
        if (typeof creds.create === 'function') creds.create = block(creds.create);
      }
    } catch {}`)
  }
  void webFrame.executeJavaScript(`(() => { ${parts.join('\n')} })()`).catch(() => {})
}

/**
 * Runs in every web page (isolated world). Tells Cooper when the person
 * really clicked or pressed a key, so script redirects can be told apart
 * from links they followed. Only trusted (real) events count.
 */
let lastGestureAt = 0
const ping = (e: Event) => {
  if (!e.isTrusted) return
  const now = performance.now()
  if (now - lastGestureAt < 200) return
  lastGestureAt = now
  ipcRenderer.send('cooper:gesture')
}

function peekableLink(target: EventTarget | null): string | null {
  const el = target instanceof Element ? target : null
  if (!el) return null
  if (el.closest('input, textarea, [contenteditable="true"], [contenteditable=""]')) return null
  const a = el.closest('a[href]') as HTMLAnchorElement | null
  if (!a || !a.href) return null
  let parsed: URL
  try {
    parsed = new URL(a.href, location.href)
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  // Pure same-page #hash jump shouldn't open Peek.
  if (
    parsed.hash &&
    parsed.origin === location.origin &&
    parsed.pathname === location.pathname &&
    parsed.search === location.search
  ) {
    return null
  }
  return parsed.href
}

// Decide before a site router handles a plain link. Leave modifier clicks, popups,
// downloads, form actions and controls with their native handlers.
function openDestination(url: string, e: Event): void {
  const result = ipcRenderer.sendSync('cooper:destination', url)
  if (!result) return
  e.preventDefault()
  e.stopImmediatePropagation()
  if (result === 'pause') {
    // Pause the primary player, leaving unrelated audio and floating video alone.
    const playing = [...document.querySelectorAll('video')].filter(video =>
      !video.paused && !video.ended && video !== document.pictureInPictureElement
    )
    playing.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0]?.pause()
  }
}

window.addEventListener('click', (e) => {
  if (!e.isTrusted || !e.cancelable || e.defaultPrevented || e.button || e.metaKey || e.shiftKey || e.ctrlKey || e.altKey) return
  const target = e.composedPath()[0]
  if (!(target instanceof Element) || target.closest('button,input,select,textarea,[contenteditable],[role="button"],[role="tab"],[aria-expanded]')) return
  const link = target.closest('a[href]')
  if (!(link instanceof HTMLAnchorElement) || link.matches('[download],[ping],[data-method],[data-turbo-method],[data-confirm]')) return
  const frame = link.target || document.querySelector('base')?.target
  if (frame && frame !== '_self') return
  const url = peekableLink(target)
  if (url && url !== location.href) openDestination(url, e)
}, true)

window.addEventListener('submit', (e) => {
  const form = e.target
  if (!e.isTrusted || !e.cancelable || e.defaultPrevented || !(form instanceof HTMLFormElement)) return
  if (!navigator.userActivation.isActive || form.method !== 'get') return
  const frame = form.target || document.querySelector('base')?.target
  if ((frame && frame !== '_self') || form.querySelector('input[type=password], input[type=file]')) return
  if (e.submitter?.matches('[formmethod],[formaction],[formtarget]')) return
  if (!form.querySelector('input[name=q],input[name=search_query],input[name=query],input[type=search]')) return
  const url = new URL(form.action)
  if (url.origin !== location.origin) return
  url.search = ''
  for (const [key, value] of new FormData(form, e.submitter)) {
    if (typeof value !== 'string' || /token|password|secret/i.test(key)) return
    url.searchParams.append(key, value)
  }
  openDestination(url.href, e)
}, true)

document.addEventListener('ended', (e) => {
  if (e.isTrusted && e.target instanceof HTMLVideoElement) ipcRenderer.send('cooper:video-ended')
}, true)

// Shift+Click on a link opens Cooper's Arc-style floating Peek preview.
window.addEventListener(
  'mousedown',
  (e) => {
    if (!e.isTrusted || e.button !== 0 || !e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return
    if (peekableLink(e.target)) e.preventDefault()
  },
  true
)
window.addEventListener(
  'click',
  (e) => {
    if (!e.isTrusted || e.button !== 0 || !e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return
    const url = peekableLink(e.target)
    if (!url) return
    e.preventDefault()
    e.stopImmediatePropagation()
    ipcRenderer.send('cooper:peek-link', url)
  },
  true
)

window.addEventListener('pointerdown', ping, { capture: true, passive: true })
window.addEventListener('submit', ping, { capture: true, passive: true })
window.addEventListener(
  'keydown',
  (e) => {
    if (e.key === 'Enter') ping(e)
    else if (e.key === ' ') {
      const t = e.target as HTMLElement | null
      if (!t || (t.tagName !== 'INPUT' && t.tagName !== 'TEXTAREA' && !t.isContentEditable)) ping(e)
    }
  },
  { capture: true, passive: true }
)
// Clicks inside iframes (e.g. "Sign in with Google" buttons) blur this window.
window.addEventListener('blur', (e) => {
  if (document.activeElement?.tagName === 'IFRAME') ping(e)
})

// Report HTML <video> / <audio> lifecycle events (coalesced) so Cooper's sidebar media player stays live.
let mediaPingTimer: ReturnType<typeof setTimeout> | null = null
let pendingMediaEvent = ''
const pingMedia = (e: Event) => {
  const t = e.target
  if (!(t instanceof HTMLMediaElement)) return
  pendingMediaEvent = e.type === 'play' ? 'play' : pendingMediaEvent || e.type
  if (mediaPingTimer) return
  mediaPingTimer = setTimeout(() => {
    const kind = pendingMediaEvent
    pendingMediaEvent = ''
    mediaPingTimer = null
    ipcRenderer.send('cooper:media-event', kind)
  }, 80)
}
for (const ev of ['play', 'pause', 'ended', 'loadedmetadata', 'durationchange', 'emptied'] as const) {
  document.addEventListener(ev, pingMedia, true)
}

// Report scroll position (throttled) so an unloaded page can come back to it.
let scrollTimer: ReturnType<typeof setTimeout> | null = null
window.addEventListener(
  'scroll',
  () => {
    if (scrollTimer) return
    scrollTimer = setTimeout(() => {
      scrollTimer = null
      ipcRenderer.send('cooper:scroll', Math.round(window.scrollY))
    }, 400)
  },
  { passive: true }
)

/**
 * Two-finger swipe left/right goes back/forward, like Chrome and Safari.
 * The page passes a sideways swipe's movement on to Cooper, which slides
 * the page aside and decides when the fingers lift whether it goes.
 * Not when something under the pointer can scroll that way (a carousel, a
 * wide table) or the page took the wheel itself (maps, editors).
 */
let swipeOn = false
let swipeBlocked = false
let lastWheelTs = 0

function canScrollX(from: EventTarget | null, dx: number): boolean {
  for (let el = from instanceof Element ? from : null; el; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth) continue
    const scrollable = el === document.scrollingElement || /(auto|scroll)/.test(getComputedStyle(el).overflowX)
    if (!scrollable) continue
    if (dx < 0 ? el.scrollLeft > 0 : el.scrollLeft + el.clientWidth < el.scrollWidth - 1) return true
  }
  return false
}

window.addEventListener(
  'wheel',
  (e) => {
    if (!e.isTrusted || e.ctrlKey) return
    const now = performance.now()
    if (now - lastWheelTs > 160) {
      swipeOn = false
      swipeBlocked = false
    }
    lastWheelTs = now
    if (swipeBlocked) return
    if (!swipeOn) {
      const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.5
      if (!sideways) {
        // A mostly vertical gesture never turns into a swipe.
        if (Math.abs(e.deltaY) > 4) swipeBlocked = true
        return
      }
      if (e.defaultPrevented || canScrollX(e.target, e.deltaX)) {
        swipeBlocked = true
        return
      }
      swipeOn = true
    }
    ipcRenderer.send('cooper:swipe', e.deltaX)
  },
  { passive: true }
)

// ── Password & contact autofill + login capture ──

interface AutofillAccount {
  id: string
  username: string
  host: string
}
interface ContactProfile {
  fullName: string
  email: string
  phone: string
  street: string
  city: string
  postalCode: string
  country: string
}
interface AutofillQuery {
  accounts: AutofillAccount[]
  contact: ContactProfile | null
  allowGenerate: boolean
}

const nativeInputValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set

function setInputValue(el: HTMLInputElement, value: string): void {
  if (!value) return
  if (nativeInputValueSetter) nativeInputValueSetter.call(el, value)
  else el.value = value
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

function isVisibleInput(el: HTMLInputElement): boolean {
  if (el.disabled || el.readOnly) return false
  const r = el.getBoundingClientRect()
  return r.width > 12 && r.height > 12
}

function fieldHints(el: HTMLInputElement): string {
  return [el.autocomplete, el.name, el.id, el.placeholder, el.getAttribute('aria-label'), el.type]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

function isPasswordInput(el: HTMLInputElement): boolean {
  return el.type === 'password'
}

function isNewPasswordInput(el: HTMLInputElement, hints = fieldHints(el)): boolean {
  if (el.type !== 'password') return false
  return hints.includes('new-password') || hints.includes('confirm') || hints.includes('signup') || hints.includes('register')
}

function isUsernameInput(el: HTMLInputElement, hints = fieldHints(el)): boolean {
  if (el.type !== 'text' && el.type !== 'email') return false
  return (
    hints.includes('username') ||
    hints.includes('email') ||
    hints.includes('login') ||
    hints.includes('userid') ||
    hints.includes('account')
  )
}

function contactKindOf(el: HTMLInputElement, hints = fieldHints(el)): keyof ContactProfile | null {
  if (el.type === 'password' || el.type === 'hidden' || el.type === 'checkbox' || el.type === 'radio') return null
  const ac = (el.autocomplete || '').toLowerCase()
  if (el.type === 'email' || ac.includes('email') || /\be-?mail\b/.test(hints)) return 'email'
  if (el.type === 'tel' || ac.includes('tel') || /\b(phone|mobile|tel)\b/.test(hints)) return 'phone'
  if (ac.includes('postal-code') || /\b(zip|postal|postcode)\b/.test(hints)) return 'postalCode'
  if (ac.includes('street-address') || ac.includes('address-line1') || /\b(street|address)\b/.test(hints)) return 'street'
  if (ac.includes('address-level2') || /\bcity\b/.test(hints)) return 'city'
  if (ac.includes('country') || /\bcountry\b/.test(hints)) return 'country'
  if (ac === 'name' || /\b(full.?name|your.?name)\b/.test(hints)) return 'fullName'
  return null
}

function findScopeInputs(el: HTMLInputElement): HTMLInputElement[] {
  const root: ParentNode = el.form ?? document
  return Array.from(root.querySelectorAll('input')).filter(isVisibleInput)
}

const pairedUsernameCache = new WeakMap<HTMLInputElement, HTMLInputElement | null>()

function findPairedUsername(pwInput: HTMLInputElement, useCache = false): HTMLInputElement | null {
  if (useCache && pairedUsernameCache.has(pwInput)) {
    const cached = pairedUsernameCache.get(pwInput) ?? null
    if (!cached || cached.isConnected) return cached
  }
  const root: ParentNode = pwInput.form ?? document
  const raw = root.querySelectorAll('input')
  let idx = -1
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === pwInput) {
      idx = i
      break
    }
  }
  let found: HTMLInputElement | null = null
  for (let i = idx - 1; i >= 0; i--) {
    const cand = raw[i]
    if ((cand.type === 'email' || cand.type === 'text' || cand.type === 'tel') && isVisibleInput(cand)) {
      found = cand
      break
    }
  }
  if (!found) {
    for (let i = 0; i < raw.length; i++) {
      const x = raw[i]
      if (x !== pwInput && isUsernameInput(x) && isVisibleInput(x)) {
        found = x
        break
      }
    }
  }
  pairedUsernameCache.set(pwInput, found)
  return found
}

function findPairedPassword(userInput: HTMLInputElement): HTMLInputElement | null {
  const root: ParentNode = userInput.form ?? document
  const raw = root.querySelectorAll('input[type="password"]')
  if (raw.length === 0) return null
  for (let i = 0; i < raw.length; i++) {
    const cand = raw[i] as HTMLInputElement
    if (isVisibleInput(cand)) return cand
  }
  return null
}

// Shadow DOM autofill popover
let autofillHost: HTMLDivElement | null = null
let autofillTarget: HTMLInputElement | null = null
let autofillDismissAttached = false

const onAutofillMouseDown = (e: MouseEvent) => {
  if (autofillHost && e.target !== autofillTarget && e.target !== autofillHost) hideAutofill()
}
const onAutofillKeyDown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && autofillHost) hideAutofill()
}
const onAutofillScroll = () => {
  if (autofillHost) hideAutofill()
}

function hideAutofill(): void {
  if (autofillHost) {
    autofillHost.remove()
    autofillHost = null
  }
  autofillTarget = null
  if (autofillDismissAttached) {
    autofillDismissAttached = false
    window.removeEventListener('mousedown', onAutofillMouseDown, true)
    window.removeEventListener('keydown', onAutofillKeyDown, true)
    window.removeEventListener('scroll', onAutofillScroll, true)
  }
}

interface MenuItem {
  title: string
  subtitle?: string
  action: () => void
}

function showAutofillMenu(target: HTMLInputElement, items: MenuItem[]): void {
  hideAutofill()
  if (items.length === 0 || !document.documentElement) return
  autofillTarget = target

  const rect = target.getBoundingClientRect()
  const host = document.createElement('div')
  host.style.position = 'fixed'
  host.style.left = `${Math.max(8, Math.min(window.innerWidth - 268, rect.left))}px`
  host.style.top = `${Math.min(window.innerHeight - 160, rect.bottom + 4)}px`
  host.style.width = `${Math.max(220, Math.min(320, rect.width))}px`
  host.style.zIndex = '2147483647'
  host.style.pointerEvents = 'auto'

  const shadow = host.attachShadow({ mode: 'closed' })
  const style = document.createElement('style')
  style.textContent = `
    .box {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
      background: #ffffff;
      color: #1c1c1e;
      border-radius: 10px;
      padding: 4px;
      box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.1), 0 10px 28px rgba(0, 0, 0, 0.18);
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    @media (prefers-color-scheme: dark) {
      .box {
        background: #232325;
        color: #f2f2f4;
        box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.12), 0 12px 32px rgba(0, 0, 0, 0.5);
      }
      .sub { color: #9c9ca4; }
      .item:hover { background: rgba(255, 255, 255, 0.09); }
    }
    .item {
      all: unset;
      box-sizing: border-box;
      width: 100%;
      padding: 6px 9px;
      border-radius: 7px;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 1px;
    }
    .item:hover { background: rgba(0, 0, 0, 0.06); }
    .title { font-size: 12.5px; font-weight: 500; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sub { font-size: 11px; color: #6e6e73; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  `
  const box = document.createElement('div')
  box.className = 'box'

  for (const item of items) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'item'
    const t = document.createElement('span')
    t.className = 'title'
    t.textContent = item.title
    btn.appendChild(t)
    if (item.subtitle) {
      const sub = document.createElement('span')
      sub.className = 'sub'
      sub.textContent = item.subtitle
      btn.appendChild(sub)
    }
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      hideAutofill()
      item.action()
    })
    box.appendChild(btn)
  }

  shadow.appendChild(style)
  shadow.appendChild(box)
  document.documentElement.appendChild(host)
  autofillHost = host
  if (!autofillDismissAttached) {
    autofillDismissAttached = true
    window.addEventListener('mousedown', onAutofillMouseDown, true)
    window.addEventListener('keydown', onAutofillKeyDown, true)
    window.addEventListener('scroll', onAutofillScroll, { passive: true, capture: true })
  }
}

async function handleFocusForAutofill(target: HTMLInputElement): Promise<void> {
  if (!isVisibleInput(target)) return
  const isPw = isPasswordInput(target)
  const hints = fieldHints(target)
  const isUser = !isPw && isUsernameInput(target, hints)
  const contactKind = !isPw ? contactKindOf(target, hints) : null
  if (!isPw && !isUser && !contactKind) return

  const data = (await ipcRenderer.invoke('cooper:autofill-query')) as AutofillQuery | null
  if (!data || document.activeElement !== target) return

  const items: MenuItem[] = []
  const hasLoginContext = isPw || (isUser && (data.accounts.length > 0 || findPairedPassword(target) !== null))

  if (hasLoginContext) {
    for (const acc of data.accounts.slice(0, 5)) {
      items.push({
        title: acc.username || acc.host,
        subtitle: `Fill password for ${acc.host}`,
        action: () => {
          void ipcRenderer.invoke('cooper:autofill-fill', acc.id).then((cred: { username: string; password: string } | null) => {
            if (!cred) return
            if (isPw) {
              const userEl = findPairedUsername(target)
              if (userEl && cred.username) setInputValue(userEl, cred.username)
              setInputValue(target, cred.password)
            } else {
              if (cred.username) setInputValue(target, cred.username)
              const pwEl = findPairedPassword(target)
              if (pwEl) setInputValue(pwEl, cred.password)
            }
          })
        }
      })
    }
    if (isNewPasswordInput(target) && data.allowGenerate) {
      items.push({
        title: 'Use strong password',
        subtitle: 'Generate a 20-character random password',
        action: () => {
          void ipcRenderer.invoke('cooper:autofill-generate').then((pw: string) => {
            if (!pw) return
            const inputs = findScopeInputs(target).filter((x) => x.type === 'password')
            for (const pwEl of inputs) setInputValue(pwEl, pw)
            trackDraftPassword(target)
          })
        }
      })
    }
  }

  if (contactKind && data.contact && data.contact[contactKind]) {
    const c = data.contact
    const summary = [c.fullName, c.email, c.phone].filter(Boolean).slice(0, 2).join(' · ')
    items.push({
      title: `Fill ${c[contactKind]}`,
      subtitle: summary ? `Contact details (${summary})` : 'Saved contact details',
      action: () => {
        const inputs = findScopeInputs(target)
        let filledAny = false
        for (const inp of inputs) {
          const k = contactKindOf(inp)
          if (k && c[k]) {
            setInputValue(inp, c[k])
            filledAny = true
          }
        }
        if (!filledAny) setInputValue(target, c[contactKind])
      }
    })
  }

  if (items.length > 0) showAutofillMenu(target, items)
}

// Track entered password credentials for save prompt on submit / navigation
let lastDraftCredential: { username: string; password: string } | null = null
let reportedCredentialKey = ''

function trackDraftPassword(pwInput: HTMLInputElement): void {
  const password = pwInput.value
  if (!password) return
  const userEl = findPairedUsername(pwInput, true)
  lastDraftCredential = { username: userEl?.value.trim() ?? '', password }
}

function flushSubmittedCredential(form?: HTMLFormElement | null): void {
  let username = ''
  let password = ''
  if (form) {
    const inputs = Array.from(form.querySelectorAll('input'))
    const pw = inputs.find((x) => x.type === 'password' && x.value)
    if (pw) {
      password = pw.value
      const user = findPairedUsername(pw)
      username = user?.value.trim() ?? ''
    }
  }
  if (!password && lastDraftCredential) {
    username = lastDraftCredential.username
    password = lastDraftCredential.password
  }
  if (!password) return
  const key = `${location.origin}|${username}|${password}`
  if (key === reportedCredentialKey) return
  reportedCredentialKey = key
  lastDraftCredential = null
  ipcRenderer.send('cooper:login-submitted', { username, password })
}

window.addEventListener(
  'focusin',
  (e) => {
    if (e.target instanceof HTMLInputElement) void handleFocusForAutofill(e.target)
  },
  { capture: true, passive: true }
)

window.addEventListener(
  'input',
  (e) => {
    if (e.target instanceof HTMLInputElement && e.target.type === 'password') {
      trackDraftPassword(e.target)
    }
  },
  { capture: true, passive: true }
)

window.addEventListener(
  'submit',
  (e) => {
    hideAutofill()
    if (e.target instanceof HTMLFormElement) flushSubmittedCredential(e.target)
  },
  { capture: true, passive: true }
)

window.addEventListener('pagehide', () => {
  hideAutofill()
  if (lastDraftCredential) flushSubmittedCredential(null)
})


// A trusted edit is a conservative reason to keep this document until navigation.
// Report only the first edit, without inspecting or serializing the field value.
let reportedEdit = false
function reportEdit(event: Event): void {
  if (reportedEdit || !event.isTrusted) return
  const target = event.composedPath()[0]
  if (!(target instanceof HTMLElement) || !(target.isContentEditable || target.matches('input, textarea, select'))) return
  reportedEdit = true
  ipcRenderer.send('cooper:editing')
}
window.addEventListener('input', reportEdit, true)
window.addEventListener('change', reportEdit, true)
