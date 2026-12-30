import type { WebContents } from 'electron'
import { canPrefetch } from './memory'

// Document-scoped signals. Never retain form values, file paths or request bodies.
export const editing = new WeakSet<WebContents>()
/** Pages that refused to close. Only leaving the document clears this. */
const objected = new WeakSet<WebContents>()
export const captureRequested = new WeakSet<WebContents>()
export const cacheableDocument = new WeakMap<WebContents, string>()
export const submittedUrls = new WeakMap<WebContents, Set<string>>()
const uploads = new WeakMap<WebContents, Set<number>>()

export function setEditing(wc: WebContents, draft: boolean): void {
  if (draft) editing.add(wc)
  else if (!objected.has(wc)) editing.delete(wc)
}

export function objectToClose(wc: WebContents): void {
  objected.add(wc)
  editing.add(wc)
}

/** A new document starts with nothing typed and no camera or microphone. */
export function forgetDocument(wc: WebContents): void {
  objected.delete(wc)
  editing.delete(wc)
  captureRequested.delete(wc)
}

export function uploading(wc: WebContents): boolean {
  return !!uploads.get(wc)?.size
}

export function trackRequest(details: Electron.OnBeforeRequestListenerDetails): void {
  const wc = details.webContents
  if (!wc) return
  if (details.resourceType === 'mainFrame') {
    cacheableDocument.delete(wc)
    if (details.method !== 'GET') {
      const urls = submittedUrls.get(wc) ?? new Set<string>()
      urls.add(details.url)
      submittedUrls.set(wc, urls)
    }
  }
  if (!details.uploadData?.length) return
  const ids = uploads.get(wc) ?? new Set<number>()
  ids.add(details.id)
  uploads.set(wc, ids)
}

export function finishRequest(details: Electron.OnCompletedListenerDetails | Electron.OnErrorOccurredListenerDetails): void {
  const wc = details.webContents
  if (!wc) return
  uploads.get(wc)?.delete(details.id)
  if (details.resourceType === 'mainFrame' && 'statusCode' in details && details.statusCode === 200 &&
      canPrefetch(details.url, details.method, details.responseHeaders ?? {})) {
    cacheableDocument.set(wc, details.url)
  }
}
