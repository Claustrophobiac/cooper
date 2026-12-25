import { lstatSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

/** What a request for a file:// URL needs from Electron's request details. */
export interface LocalRequest {
  url: string
  resourceType: string
  referrer?: string
  webContents?: { opener?: unknown; getURL?: () => string }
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
  { url, resourceType, referrer, webContents }: LocalRequest,
  pageUrl?: string
): boolean {
  const targetUrl = URL.parse(url)
  if (!targetUrl || targetUrl.protocol !== 'file:') return false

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

  const originRaw = pageUrl || webContents?.getURL?.() || referrer || ''
  const originUrl = URL.parse(originRaw)
  if (!originUrl || originUrl.protocol !== 'file:') return false

  try {
    const baseDir = dirname(fileURLToPath(originUrl))
    const targetPath = fileURLToPath(targetUrl)
    return isContainedInDir(baseDir, targetPath)
  } catch {
    return false
  }
}
