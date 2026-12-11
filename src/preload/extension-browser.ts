import { contextBridge } from 'electron'

/**
 * Electron 45+ (Chromium) exposes a native `globalThis.browser` WebExtensions
 * namespace as a separate object from `globalThis.chrome`. `electron-chrome-extensions`
 * only patches its API shims (`windows`, `action`, `tabs`, `webNavigation`, etc.) onto
 * `globalThis.chrome`, leaving `globalThis.browser` with only Electron's bare subset.
 *
 * Modern cross-browser MV3 extensions (e.g. WXT-based ones like Fonts Ninja) prefer
 * `globalThis.browser` whenever `browser.runtime.id` is defined, and crash on startup
 * when `browser.windows` / other shimmed APIs are missing.
 *
 * Registered right after `electron-chrome-extensions`'s frame & service-worker preloads,
 * this aliases `globalThis.browser` to the patched `globalThis.chrome` in extension
 * contexts.
 */
function aliasBrowserToChrome(): void {
  const g = globalThis as unknown as { chrome?: { runtime?: { id?: string } }; browser?: unknown }
  if (!g.chrome?.runtime?.id) return
  if (g.browser !== g.chrome) {
    Object.defineProperty(g, 'browser', {
      value: g.chrome,
      writable: true,
      enumerable: true,
      configurable: true
    })
  }
}

const isExtensionContext =
  (process.type as string) === 'service-worker' ||
  (typeof location !== 'undefined' && location.href.startsWith('chrome-extension://'))

if (isExtensionContext) {
  if (!process.contextIsolated) {
    aliasBrowserToChrome()
  } else {
    try {
      contextBridge.executeInMainWorld({ func: aliasBrowserToChrome })
    } catch (err) {
      console.error('[extensions] failed to alias browser namespace', err)
    }
  }
}
