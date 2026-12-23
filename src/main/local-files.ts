/** What a request for a file:// URL needs from Electron's request details. */
interface LocalRequest {
  url: string
  resourceType: string
  webContents?: { opener?: unknown }
}

/**
 * Electron lets a file:// page read every other local file. Allow what a saved page
 * needs to display and refuse what would hand it a file's contents, as Chrome does.
 */
export function allowLocalRequest({ url, resourceType, webContents }: LocalRequest): boolean {
  switch (resourceType) {
    // A page can read any local file it opened in a popup.
    case 'mainFrame': return !webContents?.opener
    case 'image':
    case 'media':
    case 'font': return true
    case 'stylesheet': return /\.css$/i.test(new URL(url).pathname)
    // Import attributes can load JSON and text files as modules.
    case 'script': return /\.[cm]?js$/i.test(new URL(url).pathname)
    default: return false
  }
}
