import { contextBridge, ipcRenderer } from 'electron'

type MenuCall = 'create' | 'update' | 'remove' | 'remove-all'

// Extension code can reach this bridge, so it must never pass a channel name through.
interface CooperCrxBridge {
  menu(call: MenuCall, extensionId: string, ...args: unknown[]): Promise<unknown>
  listen(extensionId: string, eventName: string, handler: (...args: unknown[]) => void): void
  unlisten(extensionId: string, eventName: string): void
}

/**
 * Runs in every extension frame and MV3 service worker right after
 * `electron-chrome-extensions`'s preload:
 *
 * 1. Replaces `chrome.contextMenus` methods with Cooper's full implementation
 *    (working `update`, persistence, checkbox/radio state, accurate contexts).
 * 2. Augments `chrome.runtime.onInstalled` and `chrome.runtime.onStartup` so
 *    MV3/MV2 extensions that register context menus in those hooks actually run.
 * 3. Aliases `globalThis.browser` to `globalThis.chrome` (with `browser.menus`
 *    mapped to `chrome.contextMenus`) for modern cross-browser extensions.
 */
function patchExtensionGlobals(): void {
  const g = globalThis as unknown as {
    __cooperCrx?: CooperCrxBridge
    chrome?: Record<string, unknown> & {
      runtime?: Record<string, unknown> & { id?: string }
      contextMenus?: Record<string, unknown>
    }
    browser?: unknown
  }

  const bridge = g.__cooperCrx
  delete g.__cooperCrx

  const chromeObj = g.chrome
  const extensionId = chromeObj?.runtime?.id
  if (!chromeObj || !extensionId) return

  if (bridge) {
    type Listener = (...args: unknown[]) => void

    const createEvent = (
      eventName: string,
      nativeEvent?: {
        addListener?: (cb: Listener) => void
        removeListener?: (cb: Listener) => void
        hasListener?: (cb: Listener) => boolean
      },
      bufferBeforeFirstListener = false
    ) => {
      const listeners = new Set<Listener>()
      const pending: unknown[][] = []
      let subscribed = false

      const dispatch = (...args: unknown[]) => {
        if (listeners.size === 0 && bufferBeforeFirstListener) {
          pending.push(args)
          return
        }
        for (const fn of [...listeners]) {
          try {
            fn(...args)
          } catch (err) {
            console.error(`[extensions] ${eventName} listener threw`, err)
          }
        }
      }

      if (bufferBeforeFirstListener) {
        // Subscribe eagerly for contextMenus.onClicked so a click that wakes a
        // sleeping MV3 service worker isn't missed before top-level code finishes.
        subscribed = true
        bridge.listen(extensionId, eventName, dispatch)
      }

      return {
        addListener(cb: Listener) {
          if (typeof cb !== 'function') return
          if (!listeners.has(cb)) {
            listeners.add(cb)
            try {
              nativeEvent?.addListener?.(cb)
            } catch {
              /* ignore native event errors */
            }
          }
          if (!subscribed) {
            subscribed = true
            bridge.listen(extensionId, eventName, dispatch)
          }
          if (pending.length > 0) {
            const queued = pending.splice(0, pending.length)
            for (const args of queued) dispatch(...args)
          }
        },
        removeListener(cb: Listener) {
          listeners.delete(cb)
          try {
            nativeEvent?.removeListener?.(cb)
          } catch {
            /* ignore */
          }
          if (listeners.size === 0 && subscribed && !bufferBeforeFirstListener) {
            subscribed = false
            bridge.unlisten(extensionId, eventName)
          }
        },
        hasListener(cb: Listener) {
          return listeners.has(cb)
        },
        hasListeners() {
          return listeners.size > 0
        }
      }
    }

    // 1. Patch chrome.contextMenus in place (the object itself is unfrozen).
    const cm = chromeObj.contextMenus
    if (cm && typeof cm === 'object') {
      let autoId = 0
      const onclickMap = new Map<string, (info: unknown, tab?: unknown) => void>()
      const onClicked = createEvent('contextMenus.onClicked', undefined, true)
      let onclickHooked = false

      const ensureOnclickHook = () => {
        if (onclickHooked) return
        onclickHooked = true
        onClicked.addListener((info: unknown, tab?: unknown) => {
          const itemId = (info as { menuItemId?: string | number } | undefined)?.menuItemId
          if (itemId === undefined) return
          const fn = onclickMap.get(String(itemId))
          if (fn) fn(info, tab)
        })
      }

      const callOrPromise = (
        promise: Promise<unknown>,
        callback?: () => void
      ): Promise<void> | undefined => {
        if (typeof callback === 'function') {
          void promise.then(
            () => callback(),
            () => callback()
          )
          return undefined
        }
        return promise.then(() => undefined)
      }

      cm.create = (createProperties: Record<string, unknown>, callback?: () => void) => {
        const props = createProperties && typeof createProperties === 'object' ? { ...createProperties } : {}
        const id = props.id !== undefined ? props.id : `cooper-cm-${++autoId}`
        props.id = id
        if (typeof props.onclick === 'function') {
          ensureOnclickHook()
          onclickMap.set(String(id), props.onclick as (info: unknown, tab?: unknown) => void)
          delete props.onclick
        }
        const p = bridge.menu('create', extensionId, props)
        if (typeof callback === 'function') {
          void p.then(
            () => callback(),
            () => callback()
          )
        }
        return id
      }

      cm.update = (id: string | number, updateProperties: Record<string, unknown>, callback?: () => void) => {
        const props = updateProperties && typeof updateProperties === 'object' ? { ...updateProperties } : {}
        if (typeof props.onclick === 'function') {
          ensureOnclickHook()
          onclickMap.set(String(id), props.onclick as (info: unknown, tab?: unknown) => void)
          delete props.onclick
        }
        return callOrPromise(bridge.menu('update', extensionId, id, props), callback)
      }

      cm.remove = (id: string | number, callback?: () => void) => {
        onclickMap.delete(String(id))
        return callOrPromise(bridge.menu('remove', extensionId, id), callback)
      }

      cm.removeAll = (callback?: () => void) => {
        onclickMap.clear()
        return callOrPromise(bridge.menu('remove-all', extensionId), callback)
      }

      cm.onClicked = onClicked
    }

    // 2. Patch chrome.runtime.onInstalled and chrome.runtime.onStartup in place.
    const rt = chromeObj.runtime
    if (rt && typeof rt === 'object') {
      type NativeEvt = {
        addListener?: (cb: Listener) => void
        removeListener?: (cb: Listener) => void
        hasListener?: (cb: Listener) => boolean
      }
      rt.onInstalled = createEvent('runtime.onInstalled', rt.onInstalled as NativeEvt | undefined, false)
      rt.onStartup = createEvent('runtime.onStartup', rt.onStartup as NativeEvt | undefined, false)
    }
  }

  // 3. Alias `globalThis.browser` to `globalThis.chrome` with `browser.menus` -> `chrome.contextMenus`.
  const browserProxy = new Proxy(chromeObj, {
    get(target, prop, receiver) {
      if (prop === 'menus') return target.contextMenus
      return Reflect.get(target, prop, receiver)
    },
    has(target, prop) {
      if (prop === 'menus') return 'contextMenus' in target
      return Reflect.has(target, prop)
    }
  })

  try {
    Object.defineProperty(g, 'browser', {
      value: browserProxy,
      writable: true,
      enumerable: true,
      configurable: true
    })
  } catch {
    /* ignore if already non-configurable */
  }
}

const MENU_CALLS: MenuCall[] = ['create', 'update', 'remove', 'remove-all']

const isExtensionContext =
  (process.type as string) === 'service-worker' ||
  (typeof location !== 'undefined' && location.href.startsWith('chrome-extension://'))

if (isExtensionContext) {
  const activeHandlers = new Map<string, (_event: Electron.IpcRendererEvent, ...args: unknown[]) => void>()

  const bridge: CooperCrxBridge = {
    menu: (call, extensionId, ...args) => {
      if (!MENU_CALLS.includes(call)) return Promise.reject(new Error('Unknown menu call'))
      return ipcRenderer.invoke(`cooper-crx-cm-${call}`, extensionId, ...args)
    },
    listen: (extensionId, eventName, handler) => {
      const channel = `cooper-crx-evt:${eventName}`
      const prev = activeHandlers.get(channel)
      if (prev) ipcRenderer.removeListener(channel, prev)
      const wrapped = (_event: Electron.IpcRendererEvent, ...args: unknown[]) => handler(...args)
      activeHandlers.set(channel, wrapped)
      ipcRenderer.on(channel, wrapped)
      ipcRenderer.send('cooper-crx-event-listen', extensionId, eventName)
    },
    unlisten: (extensionId, eventName) => {
      const channel = `cooper-crx-evt:${eventName}`
      const prev = activeHandlers.get(channel)
      if (prev) {
        ipcRenderer.removeListener(channel, prev)
        activeHandlers.delete(channel)
      }
      ipcRenderer.send('cooper-crx-event-unlisten', extensionId, eventName)
    }
  }

  if (!process.contextIsolated) {
    ;(globalThis as unknown as { __cooperCrx?: CooperCrxBridge }).__cooperCrx = bridge
    patchExtensionGlobals()
  } else {
    try {
      contextBridge.exposeInMainWorld('__cooperCrx', bridge)
      contextBridge.executeInMainWorld({ func: patchExtensionGlobals })
    } catch (err) {
      console.error('[extensions] failed to patch extension globals', err)
    }
  }
}
