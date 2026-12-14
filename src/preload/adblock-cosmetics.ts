import { ipcRenderer } from 'electron'

const INJECT_CHANNEL = '@ghostery/adblocker/inject-cosmetic-filters'
const SCRIPT_ID = 'ghostery-adblocker-script'
const IGNORED_TAGS = new Set(['br', 'head', 'link', 'meta', 'script', 'style', 's'])
const FEATURE_SELECTOR =
  '[id]:not(html):not(body),[class]:not(html):not(body),[href]:not(html):not(body)'

interface DomFeatures {
  classes: string[]
  hrefs: string[]
  ids: string[]
}

function isElement(node: Node): node is Element {
  return node.nodeType === 1
}

function collectElementFeatures(
  el: Element,
  ids: Set<string>,
  classes: Set<string>,
  hrefs: Set<string>
): void {
  if (IGNORED_TAGS.has(el.nodeName.toLowerCase())) return
  const id = el.getAttribute('id')
  if (id) ids.add(id)
  const cl = el.classList
  for (let i = 0; i < cl.length; i++) classes.add(cl[i])
  const href = el.getAttribute('href')
  if (href) hrefs.add(href)
}

/**
 * Extracts cosmetic filter features from mutated DOM nodes.
 * Unlike the stock Ghostery preload, attribute mutations only inspect the
 * mutated element itself rather than re-querying its entire descendant subtree.
 */
function extractFeatures(attrNodes: Set<Element>, addedSubtrees: Set<Element>): DomFeatures {
  const ids = new Set<string>()
  const classes = new Set<string>()
  const hrefs = new Set<string>()
  const seen = new Set<Element>()

  for (const el of attrNodes) {
    if (seen.has(el)) continue
    seen.add(el)
    collectElementFeatures(el, ids, classes, hrefs)
  }

  for (const root of addedSubtrees) {
    if (!seen.has(root)) {
      seen.add(root)
      collectElementFeatures(root, ids, classes, hrefs)
    }
    const descendants = root.querySelectorAll(FEATURE_SELECTOR)
    for (let i = 0; i < descendants.length; i++) {
      const el = descendants[i]
      if (seen.has(el)) continue
      seen.add(el)
      collectElementFeatures(el, ids, classes, hrefs)
    }
  }

  return {
    classes: Array.from(classes),
    hrefs: Array.from(hrefs),
    ids: Array.from(ids)
  }
}

function startDomMonitor(): () => void {
  const knownIds = new Set<string>()
  const knownClasses = new Set<string>()
  const knownHrefs = new Set<string>()

  const dispatchNew = (features: DomFeatures): void => {
    const ids: string[] = []
    const classes: string[] = []
    const hrefs: string[] = []
    for (const id of features.ids) {
      if (!knownIds.has(id)) {
        knownIds.add(id)
        ids.push(id)
      }
    }
    for (const cls of features.classes) {
      if (!knownClasses.has(cls)) {
        knownClasses.add(cls)
        classes.push(cls)
      }
    }
    for (const href of features.hrefs) {
      if (!knownHrefs.has(href)) {
        knownHrefs.add(href)
        hrefs.push(href)
      }
    }
    if (ids.length || classes.length || hrefs.length) {
      void ipcRenderer.invoke(INJECT_CHANNEL, window.location.href, {
        type: 'features',
        classes,
        hrefs,
        ids
      })
    }
  }

  if (document.documentElement) {
    dispatchNew(extractFeatures(new Set(), new Set([document.documentElement])))
  }

  if (typeof MutationObserver === 'undefined' || !document.documentElement) {
    return () => {}
  }

  const attrNodes = new Set<Element>()
  const addedSubtrees = new Set<Element>()
  let debounceTimer: ReturnType<typeof setTimeout> | undefined
  let maxWaitTimer: ReturnType<typeof setTimeout> | undefined

  const flush = (): void => {
    if (debounceTimer !== undefined) {
      clearTimeout(debounceTimer)
      debounceTimer = undefined
    }
    if (maxWaitTimer !== undefined) {
      clearTimeout(maxWaitTimer)
      maxWaitTimer = undefined
    }
    if (attrNodes.size === 0 && addedSubtrees.size === 0) return
    const features = extractFeatures(attrNodes, addedSubtrees)
    attrNodes.clear()
    addedSubtrees.clear()
    dispatchNew(features)
  }

  const schedule = (): void => {
    if (attrNodes.size + addedSubtrees.size > 512) {
      flush()
      return
    }
    if (maxWaitTimer === undefined) maxWaitTimer = setTimeout(flush, 1000)
    if (debounceTimer !== undefined) clearTimeout(debounceTimer)
    debounceTimer = setTimeout(flush, 40)
  }

  const observer = new MutationObserver((mutations) => {
    for (let i = 0; i < mutations.length; i++) {
      const m = mutations[i]
      if (m.type === 'attributes') {
        if (isElement(m.target)) attrNodes.add(m.target)
      } else if (m.type === 'childList') {
        for (let j = 0; j < m.addedNodes.length; j++) {
          const added = m.addedNodes[j]
          if (isElement(added) && added.id !== SCRIPT_ID) addedSubtrees.add(added)
        }
      }
    }
    if (attrNodes.size > 0 || addedSubtrees.size > 0) schedule()
  })

  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'id', 'href'],
    childList: true,
    subtree: true
  })

  return () => {
    observer.disconnect()
    if (debounceTimer !== undefined) clearTimeout(debounceTimer)
    if (maxWaitTimer !== undefined) clearTimeout(maxWaitTimer)
    attrNodes.clear()
    addedSubtrees.clear()
  }
}

if (
  window === window.top &&
  (window.location.protocol === 'http:' || window.location.protocol === 'https:')
) {
  // Initial IPC injects base + hostname CSS and scriptlets, and tells us whether
  // generic DOM-based cosmetic hiding is active for this site (false on $generichide
  // sites like YouTube and GitHub, avoiding all DOM scanning and MutationObserver work).
  const needsDomMonitor = ipcRenderer
    .invoke(INJECT_CHANNEL, window.location.href)
    .then((res) => res === true)
    .catch(() => false)

  let stopMonitor: (() => void) | null = null
  const cleanup = (): void => {
    stopMonitor?.()
    stopMonitor = null
  }

  const onReady = (): void => {
    void needsDomMonitor.then((enabled) => {
      if (enabled && !stopMonitor) stopMonitor = startDomMonitor()
    })
  }

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', onReady, { once: true, passive: true })
  } else {
    onReady()
  }
  window.addEventListener('pagehide', cleanup, { once: true, passive: true })
  window.addEventListener('unload', cleanup, { once: true, passive: true })
}
