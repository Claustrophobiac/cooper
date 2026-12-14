import { ipcRenderer } from 'electron'
import { isProbablyReaderable, Readability } from '@mozilla/readability'
import DOMPurify from 'dompurify'
import { readerStyle, type ReaderOptions, type ReaderStyle } from '../shared/reader'
import css from './reader.css?raw'

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '') {
  const node = document.createElement(tag)
  node.textContent = text
  return node
}

function extract() {
  const copy = document.cloneNode(true) as Document
  copy.querySelectorAll('nav, aside, [hidden], [aria-hidden=true], [role=navigation], [role=banner], [role=dialog], #comments, .comments').forEach(n => n.remove())
  const data = new Readability(copy, { maxElemsToParse: 60000 }).parse()
  if (!data?.content || !data.textContent || data.textContent.trim().length < 300) return
  const body = DOMPurify.sanitize(data.content, {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: ('a abbr article b blockquote br caption cite code dd del details div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 hr i img kbd li mark ol p pre q s samp section small span strong sub summary sup table tbody td tfoot th thead tr u ul var').split(' '),
    ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'lang', 'dir', 'colspan', 'rowspan', 'start', 'id', 'width', 'height'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|#)/i
  })
  if (!body?.textContent?.trim()) return
  for (const a of body.querySelectorAll('a')) {
    a.target = '_self'
    a.rel = 'noreferrer'
  }
  for (const img of body.querySelectorAll('img')) {
    img.referrerPolicy = 'no-referrer'
    img.loading = 'lazy'
  }
  const article = element('article')
  article.dir = data.dir || document.documentElement.dir || 'auto'
  article.lang = data.lang || document.documentElement.lang
  const source = element('div', location.hostname.replace(/^www\./, ''))
  source.className = 'source'
  const title = element('h1', data.title || document.title)
  const date = Date.parse(data.publishedTime || '')
  const minutes = Math.ceil(data.textContent.trim().split(/\s+/).length / 220)
  const meta = element('div', [data.byline, Number.isFinite(date) && new Date(date).toLocaleDateString(undefined, { dateStyle: 'long' }),
    minutes + ' min read'].filter(Boolean).join('  ·  '))
  meta.className = 'meta'
  article.append(source, title, meta, body)
  return article
}

function installFonts(files: Uint8Array<ArrayBuffer>[]) {
  return files.map((bytes, i) => {
    const face = new FontFace('Cooper Newsreader', bytes, { style: i % 2 ? 'italic' : 'normal', weight: '200 800' })
    document.fonts.add(face)
    return face
  })
}

const SVG = 'http://www.w3.org/2000/svg'
// Tabler minus / plus, matching Settings' zoom stepper.
function glyph(d: string) {
  const svg = document.createElementNS(SVG, 'svg')
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: '12', height: '12', fill: 'none', stroke: 'currentColor',
    'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v)
  const path = document.createElementNS(SVG, 'path')
  path.setAttribute('d', d)
  svg.append(path)
  return svg
}

function row(name: string, control: HTMLElement) {
  const line = element('div')
  line.className = 'row'
  const label = element('span', name)
  label.id = 'reader-' + name.toLowerCase().replace(/\W+/g, '-')
  control.setAttribute('aria-labelledby', label.id)
  line.append(label, control)
  return line
}

function appearance(panel: HTMLElement, options: ReaderOptions, apply: () => void, always: (on: boolean) => void) {
  const style = options.style
  const defaults = readerStyle()
  for (const [key, name, choices] of [
    ['theme', 'Theme', ['Paper', 'Sepia', 'Dark']],
    ['font', 'Typeface', ['Newsreader', 'Georgia', 'System']]
  ] as const) {
    const select = element('select')
    for (const choice of choices) select.add(new Option(choice, choice))
    select.value = style[key]
    select.onchange = () => {
      if (key === 'theme') style.theme = select.value as ReaderStyle['theme']
      else style.font = select.value as ReaderStyle['font']
      apply()
    }
    panel.append(row(name, select))
  }
  for (const [key, name, min, max, step, unit, digits] of [
    ['size', 'Text size', 15, 32, 1, 'px', 0],
    ['spacing', 'Line spacing', 1.3, 2.2, 0.1, '', 1],
    ['width', 'Width', 480, 920, 20, 'px', 0]
  ] as const) {
    const stepper = element('div')
    stepper.className = 'stepper'
    stepper.setAttribute('role', 'group')
    const less = element('button')
    const value = element('button')
    const more = element('button')
    less.className = more.className = 'step'
    value.className = 'value'
    value.title = 'Click to reset to ' + defaults[key].toFixed(digits) + unit
    less.setAttribute('aria-label', 'Decrease ' + name.toLowerCase())
    more.setAttribute('aria-label', 'Increase ' + name.toLowerCase())
    less.append(glyph('M5 12l14 0'))
    more.append(glyph('M12 5l0 14M5 12l14 0'))
    const sync = () => {
      value.textContent = style[key].toFixed(digits) + unit
      less.disabled = style[key] <= min
      more.disabled = style[key] >= max
    }
    const set = (n: number) => {
      style[key] = Math.max(min, Math.min(max, Number(n.toFixed(digits))))
      sync()
      apply()
    }
    less.onclick = () => set(style[key] - step)
    more.onclick = () => set(style[key] + step)
    value.onclick = () => { if (style[key] !== defaults[key]) set(defaults[key]) }
    stepper.append(less, value, more)
    sync()
    panel.append(row(name, stepper))
  }
  const toggle = element('button')
  toggle.className = 'toggle'
  toggle.setAttribute('role', 'switch')
  toggle.setAttribute('aria-checked', String(options.always))
  toggle.append(element('span'))
  toggle.onclick = () => {
    const on = toggle.getAttribute('aria-checked') !== 'true'
    toggle.setAttribute('aria-checked', String(on))
    always(on)
  }
  const last = row('Always use Reader Mode on this website', toggle)
  last.classList.add('always')
  panel.append(last)
}

function mount(article: HTMLElement, options: ReaderOptions, send: (action: string, value?: unknown) => void) {
  const host = element('div')
  const root = host.attachShadow({ mode: 'closed' })
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(css)
  root.adoptedStyleSheets = [sheet]
  const dialog = element('dialog')
  dialog.setAttribute('aria-label', 'Reader Mode')
  const header = element('header')
  const exit = element('button', 'Exit Reader Mode')
  const bar = element('aside')
  bar.setAttribute('aria-hidden', 'true')
  header.append(exit)
  let expanded: HTMLButtonElement | undefined
  function dismiss() {
    if (!expanded) return
    expanded.setAttribute('aria-expanded', 'false')
    expanded.nextElementSibling!.setAttribute('hidden', '')
    expanded = undefined
  }
  function menu(name: string, panel: HTMLElement) {
    const button = element('button', name)
    button.setAttribute('aria-expanded', 'false')
    panel.hidden = true
    panel.setAttribute('aria-label', name)
    header.append(button, panel)
    button.onclick = () => {
      const open = expanded !== button
      dismiss()
      if (!open) dialog.focus()
      if (open) {
        expanded = button
        button.setAttribute('aria-expanded', 'true')
        panel.hidden = false
      }
    }
  }
  dialog.onpointerdown = e => {
    if (!header.contains(e.target as Node)) dismiss()
  }
  const headings = article.querySelectorAll('h2,h3')
  if (headings.length >= 3) {
    const nav = element('nav')
    for (const heading of headings) {
      const button = element('button', heading.textContent?.trim())
      button.onclick = () => {
        dismiss()
        heading.scrollIntoView()
      }
      nav.append(button)
    }
    menu('Contents', nav)
  }
  const panel = element('section')
  menu('Appearance', panel)
  const style = options.style
  function paint() {
    dialog.dataset.theme = style.theme
    article.style.setProperty('--face', style.font === 'Newsreader' ? '"Cooper Newsreader"' : style.font === 'System' ? 'system-ui' : 'Georgia')
    article.style.setProperty('--size', style.size + 'px')
    article.style.setProperty('--width', style.width + 'px')
    article.style.setProperty('--spacing', String(style.spacing))
  }
  let styleTimer = 0
  appearance(panel, options, () => {
    const position = progress()
    paint()
    restore(position)
    clearTimeout(styleTimer)
    styleTimer = window.setTimeout(() => { styleTimer = 0; send('style', style) }, 180)
  }, on => send('always', on))
  paint()
  dialog.append(header, bar, article)
  root.append(dialog)
  const fonts = installFonts(options.fonts)
  const print = new CSSStyleSheet()
  print.replaceSync('@media print {html > body {display:none!important} html {overflow:visible!important;height:auto!important}}')
  document.adoptedStyleSheets.push(print)
  document.documentElement.append(host)
  dialog.showModal()
  dialog.focus()

  let previous = 0
  let progressTimer = 0
  let dirty = false
  const extent = () => Math.max(0, dialog.scrollHeight - dialog.clientHeight)
  const progress = () => Math.max(0, Math.min(1, dialog.scrollTop / (extent() || 1)))
  function restore(fraction: number) {
    dialog.scrollTop = fraction * extent()
    previous = dialog.scrollTop
    bar.style.width = progress() * 100 + '%'
  }
  restore(options.progress)
  function save() {
    if (dirty) send('progress', progress())
    dirty = false
  }
  dialog.onscroll = () => {
    header.toggleAttribute('data-hide', !expanded && dialog.scrollTop > 60 && previous < dialog.scrollTop)
    previous = dialog.scrollTop
    bar.style.width = progress() * 100 + '%'
    dirty = true
    clearTimeout(progressTimer)
    progressTimer = window.setTimeout(save, 250)
  }
  const resize = new ResizeObserver(() => { bar.style.width = progress() * 100 + '%' })
  resize.observe(article)
  article.onclick = e => {
    const a = (e.target as Element).closest('a[href]')
    if (!(a instanceof HTMLAnchorElement)) return
    save()
    if (a.hash && a.href.split('#')[0] === location.href.split('#')[0]) {
      e.preventDefault()
      root.getElementById(a.hash.slice(1))?.scrollIntoView()
    }
  }
  function close() {
    clearTimeout(styleTimer)
    clearTimeout(progressTimer)
    save()
    if (styleTimer) send('style', style)
    resize.disconnect()
    dialog.close()
    host.remove()
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== print)
    for (const face of fonts) document.fonts.delete(face)
  }
  exit.onclick = () => leave()
  dialog.oncancel = e => {
    e.preventDefault()
    if (expanded) {
      expanded.focus()
      dismiss()
    } else leave()
  }
  return { close, save, clear: () => { dirty = false } }
}

let reader: ReturnType<typeof mount> | undefined
let current = location.href
let opening = false
let observer: MutationObserver | undefined
let timer = 0

function message(action: string, value?: unknown) {
  return ipcRenderer.invoke('reader:message', current, action, value)
}

function leave() {
  reader?.close()
  reader = undefined
  void message('ready')
}

async function enter(auto: boolean) {
  if (opening || reader) return
  opening = true
  const url = current
  try {
    const options: ReaderOptions | undefined = await message('options', auto)
    if (!options || url !== current) return
    const article = extract()
    if (!article) {
      void message('off')
      return
    }
    reader = mount(article, options, message)
    void message('open')
  } catch {
    void message('off')
  } finally {
    opening = false
  }
}

function detect() {
  if (reader || current !== location.href || !document.body) return
  const readable = isProbablyReaderable(document, { minContentLength: 90, minScore: 12 }) ||
    (document.querySelector<HTMLElement>('article,main')?.innerText?.length ?? 0) > 800
  if (!readable) return
  observer?.disconnect()
  void message('ready')
  void enter(true)
}

function start() {
  observer?.disconnect()
  clearTimeout(timer)
  current = location.href
  if (!/^https?:/.test(current) || document.contentType !== 'text/html') return
  observer = new MutationObserver(() => {
    if (!timer) timer = window.setTimeout(() => { timer = 0; detect() }, 750)
  })
  observer.observe(document.documentElement, { childList: true, subtree: true })
  // Allow late-rendered articles without rescanning live dashboards indefinitely.
  const pending = observer
  window.setTimeout(() => pending.disconnect(), 15000)
  timer = window.setTimeout(() => { timer = 0; detect() }, 250)
}

if (process.isMainFrame) {
  ipcRenderer.on('reader:toggle', () => reader ? leave() : void enter(false))
  ipcRenderer.on('reader:clear', () => reader?.clear())
  ipcRenderer.on('reader:navigate', (_, url: string) => {
    if (url.split('#')[0] === current.split('#')[0]) {
      current = url
      return
    }
    reader?.close()
    reader = undefined
    start()
    void message('off')
  })
  window.addEventListener('DOMContentLoaded', start, { once: true })
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return
    if (reader) void message('open')
    else start()
  })
  window.addEventListener('pagehide', () => reader?.save())
  document.addEventListener('visibilitychange', () => { if (document.hidden) reader?.save() })
}
