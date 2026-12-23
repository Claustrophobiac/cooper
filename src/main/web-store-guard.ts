import type { IpcMain, IpcMainInvokeEvent } from 'electron'

const STORE_ORIGIN = 'https://chromewebstore.google.com'
const STORE_CHANNEL = /^(chromeWebstore|chrome\.(management|runtime))\./

type Listener = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown

export function isExtensionId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-p]{32}$/.test(id)
}

/** Whether a Web Store call comes from the real store, about a real extension ID. */
export function allowStoreCall(channel: string, event: IpcMainInvokeEvent, args: unknown[]): boolean {
  const frame = event.senderFrame
  if (!frame || frame !== event.sender.mainFrame || frame.origin !== STORE_ORIGIN) return false
  if (channel === 'chromeWebstore.beginInstall') return isExtensionId((args[0] as { id?: unknown } | null)?.id)
  if (channel === 'chrome.management.uninstall') return isExtensionId(args[0])
  return true
}

/**
 * electron-chrome-web-store 0.13 accepts any origin that starts with the store's,
 * so chromewebstore.google.com.evil.com passes, and it joins the page's extension ID
 * into a path it deletes. It has no hook for either, so check its handlers as they register.
 */
export function guardWebStore(ipc: Pick<IpcMain, 'handle'>): void {
  const handle = ipc.handle.bind(ipc)
  ipc.handle = (channel: string, listener: Listener) => handle(channel, !STORE_CHANNEL.test(channel) ? listener :
    (event, ...args) => allowStoreCall(channel, event, args) ? listener(event, ...args) : undefined)
}
