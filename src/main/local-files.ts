import { existsSync, lstatSync, realpathSync } from 'node:fs'
import { dirname, extname, isAbsolute, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HTML_FILE_EXTS = new Set(['.html', '.htm', '.xhtml', '.shtml', '.xht'])

/** Extracts existing local HTML file paths from argv as file:// URLs without probing UNC/network paths. */
export function extractLocalHtmlTargets(
  argv: readonly string[],
  fileExists: (path: string) => boolean = existsSync
): string[] {
  const targets: string[] = []
  for (let i = 1; i < argv.length; i++) {
    const raw = argv[i]?.trim()
    if (!raw || raw.startsWith('-') || /^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) continue
    // Skip UNC/network paths (\\host\share, //host/share, or mixed slashes) before existsSync
    // so Windows never contacts another computer.
    if (/^[\\/]{2}/.test(raw)) continue
    if (HTML_FILE_EXTS.has(extname(raw).toLowerCase()) && fileExists(raw)) {
      targets.push(pathToFileURL(raw).toString())
    }
  }
  return targets
}

/** What a request for a file:// URL needs from Electron's request details. */
export interface LocalRequest {
  url: string
  resourceType: string
  webContents?: { opener?: unknown }
}

function isContainedInDir(baseDir: string, targetPath: string): boolean {
  const rel = relative(baseDir, targetPath)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return false

  // If the target or base exists on disk, also verify real paths to block symlink escapes.
  let targetStat: ReturnType<typeof lstatSync> | null = null
  try {
    targetStat = lstatSync(targetPath)
  } catch {
    targetStat = null
  }
  let realBase: string | null = null
  try {
    realBase = realpathSync(baseDir)
  } catch {
    realBase = null
  }

  if (targetStat?.isSymbolicLink()) {
    if (!realBase) return false
    try {
      const realTarget = realpathSync(targetPath)
      const realRel = relative(realBase, realTarget)
      return Boolean(realRel) && !realRel.startsWith('..') && !isAbsolute(realRel)
    } catch {
      return false
    }
  }

  if (realBase && targetStat) {
    try {
      const realTarget = realpathSync(targetPath)
      const realRel = relative(realBase, realTarget)
      return Boolean(realRel) && !realRel.startsWith('..') && !isAbsolute(realRel)
    } catch {
      return false
    }
  }

  return true
}

/**
 * Electron lets a file:// page read every other local file. Allow what a saved page
 * needs to display — strictly scoped to the opened document's own directory — and
 * refuse cross-directory reads, symlink escapes, and any way of reading a file's contents.
 */
export function allowLocalRequest(
  { url, resourceType, webContents }: LocalRequest,
  pageUrl?: string
): boolean {
  const targetUrl = URL.parse(url)
  // A host means another computer. Windows would connect to it and offer the user's sign-in.
  if (!targetUrl || targetUrl.protocol !== 'file:' || targetUrl.hostname) return false

  if (resourceType === 'mainFrame') {
    // A page can read any local file it opened in a popup.
    return !webContents?.opener
  }

  let typeAllowed = false
  switch (resourceType) {
    case 'image':
    case 'media':
    case 'font':
      typeAllowed = true
      break
    case 'stylesheet':
      typeAllowed = /\.css$/i.test(targetUrl.pathname)
      break
    // Import attributes can load JSON and text files as modules.
    case 'script':
      typeAllowed = /\.[cm]?js$/i.test(targetUrl.pathname)
      break
    default:
      return false
  }
  if (!typeAllowed) return false

  const originUrl = URL.parse(pageUrl ?? '')
  if (!originUrl || originUrl.protocol !== 'file:') return false

  try {
    const baseDir = dirname(fileURLToPath(originUrl))
    const targetPath = fileURLToPath(targetUrl)
    return isContainedInDir(baseDir, targetPath)
  } catch {
    return false
  }
}
