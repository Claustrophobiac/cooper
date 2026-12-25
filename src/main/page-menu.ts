import type { ContextMenuParams } from 'electron'
import type { PathMenuIcon } from '../shared/types'
import type { ExtensionMenuNode } from './extension-context-menus'

export type ContextCommand =
  | { type: 'separator' }
  | ({
      type?: 'item' | 'checkbox' | 'radio'
      checked?: boolean
      icon: PathMenuIcon | null
      iconImage?: string
      profileHue?: number
      shortcut?: string
      label: string
      enabled?: boolean
      dot?: boolean
    } & ({ click: () => void } | { submenu: ContextCommand[] }))

export type MediaMenuAction =
  | 'toggle-play'
  | 'toggle-mute'
  | 'toggle-loop'
  | 'toggle-controls'
  | 'toggle-pip'

export interface PageMenuDeps {
  isMac: boolean
  pageUrl: string
  canGoBack: boolean
  canGoForward: boolean
  canOpenInBranch: boolean
  websiteCommands: ContextCommand[]
  extensionNodes: ExtensionMenuNode[]
  peekLink: (url: string) => void
  openLinkInBranch: (url: string) => void
  openInNewPath: (input: string, fromPage?: boolean) => void
  openMailto: (url: string) => void
  downloadUrl: (url: string) => void
  saveUrlAs: (url: string) => void
  savePageAs: () => void
  copyLink: (url: string) => void
  copyText: (text: string) => void
  copyImageAt: (x: number, y: number) => void
  mediaAction: (action: MediaMenuAction) => void
  replaceMisspelling: (word: string) => void
  addToDictionary: (word: string) => void
  showEmojiPanel: () => void
  undo: () => void
  redo: () => void
  cut: () => void
  copy: () => void
  paste: () => void
  pasteAndMatchStyle: () => void
  deleteSelection: () => void
  selectAll: () => void
  lookUpSelection: () => void
  print: () => void
  goBack: () => void
  goForward: () => void
  reload: () => void
  reloadFrame: () => void
  inspectElement: () => void
}

export function extractMailtoAddress(url: string): string | null {
  const m = /^mailto:([^?#]+)/i.exec(url.trim())
  if (!m) return null
  try {
    const decoded = decodeURIComponent(m[1]).trim()
    return decoded || null
  } catch {
    return m[1].trim() || null
  }
}

export function extractSelectableUrl(text: string): string | null {
  const trimmed = text.trim()
  if (!trimmed || /\s/.test(trimmed)) return null
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed)
      return parsed.hostname ? parsed.href : null
    } catch {
      return null
    }
  }
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#].*)?$/i.test(trimmed)) {
    try {
      const parsed = new URL(`https://${trimmed}`)
      const parts = parsed.hostname.split('.')
      const tld = parts.at(-1) ?? ''
      if (parts.length >= 2 && /^[a-z]{2,}$/i.test(tld)) return parsed.href
    } catch {
      return null
    }
  }
  return null
}

export function buildTextFragmentUrl(pageUrl: string, selection: string): string | null {
  if (!/^https?:\/\//i.test(pageUrl)) return null
  const normalized = selection.trim().replace(/\s+/g, ' ')
  if (!normalized || normalized.length > 300) return null
  const base = pageUrl.split('#')[0]
  // Text-fragment syntax treats `-` as a prefix/suffix separator, so percent-encode it.
  const encoded = encodeURIComponent(normalized).replace(/-/g, '%2D')
  return `${base}#:~:text=${encoded}`
}

export function extensionNodesToCommands(nodes: ExtensionMenuNode[]): ContextCommand[] {
  const result: ContextCommand[] = []
  for (const node of nodes) {
    if (node.type === 'separator') {
      if (result.length && result.at(-1)?.type !== 'separator') result.push({ type: 'separator' })
      continue
    }
    const base = {
      icon: 'extension' as const,
      iconImage: node.iconDataUrl,
      label: node.label,
      enabled: node.enabled
    }
    if (node.submenu?.length) {
      const submenu = extensionNodesToCommands(node.submenu)
      if (submenu.length) result.push({ ...base, submenu })
    } else if (node.click) {
      const type = node.type === 'checkbox' || node.type === 'radio' ? node.type : 'item'
      result.push({ ...base, type, checked: node.checked, click: node.click })
    }
  }
  while (result.at(-1)?.type === 'separator') result.pop()
  return result
}

function clipText(text: string, max = 24): string {
  const clean = text.trim().replace(/\s+/g, ' ')
  return clean.length > max ? `${clean.slice(0, max)}…` : clean
}

export function buildPageMenu(p: ContextMenuParams, deps: PageMenuDeps): ContextCommand[] {
  const items: ContextCommand[] = []
  const sep = () => {
    if (items.length && items.at(-1)?.type !== 'separator') items.push({ type: 'separator' })
  }

  // 1. Spellcheck suggestions for misspelled words in editable inputs
  if (p.isEditable && p.misspelledWord) {
    const suggestions = p.dictionarySuggestions.slice(0, 5)
    if (suggestions.length) {
      for (const word of suggestions) {
        items.push({ icon: 'spellcheck', label: word, click: () => deps.replaceMisspelling(word) })
      }
    } else {
      items.push({ icon: 'spellcheck', label: 'No Guesses Found', enabled: false, click: () => {} })
    }
    items.push({ icon: 'add', label: 'Add to Dictionary', click: () => deps.addToDictionary(p.misspelledWord) })
    sep()
  }

  // 2. Link actions
  if (p.linkURL) {
    const email = extractMailtoAddress(p.linkURL)
    if (email) {
      items.push(
        { icon: 'mail', label: 'Open Mail…', click: () => deps.openMailto(p.linkURL) },
        { icon: 'copy', label: 'Copy Email Address', click: () => deps.copyText(email) }
      )
    } else {
      items.push({ icon: 'peek', label: 'Peek Link', click: () => deps.peekLink(p.linkURL) })
      if (deps.canOpenInBranch) {
        items.push({
          icon: 'branch',
          label: 'Open Link in Background Branch',
          click: () => deps.openLinkInBranch(p.linkURL)
        })
      }
      items.push(
        { icon: 'add', label: 'Open Link in New Path', click: () => deps.openInNewPath(p.linkURL, true) },
        { icon: 'save', label: 'Save Link As…', click: () => deps.saveUrlAs(p.linkURL) },
        { icon: 'copy', label: 'Copy Link', click: () => deps.copyLink(p.linkURL) }
      )
    }
    sep()
  }

  // 3. Image & canvas actions
  const isImageContext = p.hasImageContents || p.mediaType === 'image' || p.mediaType === 'canvas'
  if (isImageContext) {
    if (p.srcURL) {
      items.push(
        { icon: 'image', label: 'Open Image in New Path', click: () => deps.openInNewPath(p.srcURL, true) },
        { icon: 'download', label: 'Download Image', click: () => deps.downloadUrl(p.srcURL) },
        { icon: 'save', label: 'Save Image As…', click: () => deps.saveUrlAs(p.srcURL) }
      )
    }
    if (p.hasImageContents || p.mediaType === 'canvas') {
      items.push({ icon: 'duplicate', label: 'Copy Image', click: () => deps.copyImageAt(p.x, p.y) })
    }
    if (p.srcURL) {
      items.push({ icon: 'copy', label: 'Copy Image Address', click: () => deps.copyText(p.srcURL) })
    }
    sep()
  }

  // 4. Video & audio actions
  const isMediaContext = p.mediaType === 'video' || p.mediaType === 'audio'
  if (isMediaContext) {
    const kind = p.mediaType === 'video' ? 'Video' : 'Audio'
    const mediaIcon: PathMenuIcon = p.mediaType === 'video' ? 'video' : 'audio'
    const mf = p.mediaFlags
    if (mf && !mf.inError) {
      items.push({
        icon: mf.isPaused ? 'play' : 'pause',
        label: mf.isPaused ? 'Play' : 'Pause',
        click: () => deps.mediaAction('toggle-play')
      })
      if (mf.hasAudio) {
        items.push({
          icon: mf.isMuted ? 'unmute' : 'mute',
          label: mf.isMuted ? 'Unmute' : 'Mute',
          click: () => deps.mediaAction('toggle-mute')
        })
      }
      if (mf.canLoop) {
        items.push({
          type: 'checkbox',
          checked: mf.isLooping,
          icon: 'loop',
          label: 'Loop',
          click: () => deps.mediaAction('toggle-loop')
        })
      }
      if (mf.canToggleControls) {
        items.push({
          type: 'checkbox',
          checked: mf.isControlsVisible,
          icon: 'controls',
          label: 'Show Controls',
          click: () => deps.mediaAction('toggle-controls')
        })
      }
      if (p.mediaType === 'video' && mf.canShowPictureInPicture) {
        items.push({
          type: 'checkbox',
          checked: mf.isShowingPictureInPicture,
          icon: 'pip',
          label: 'Picture in Picture',
          click: () => deps.mediaAction('toggle-pip')
        })
      }
    }
    if (p.srcURL) {
      sep()
      if (/^https?:/i.test(p.srcURL)) {
        items.push({ icon: mediaIcon, label: `Open ${kind} in New Path`, click: () => deps.openInNewPath(p.srcURL, true) })
        if (mf?.canSave) {
          items.push({ icon: 'save', label: `Save ${kind} As…`, click: () => deps.saveUrlAs(p.srcURL) })
        }
      }
      items.push({ icon: 'copy', label: `Copy ${kind} Address`, click: () => deps.copyText(p.srcURL) })
    }
    sep()
  }

  // 5. Editable input actions
  const trimmedSelection = p.selectionText.trim()
  if (p.isEditable) {
    if (deps.isMac) {
      items.push({ icon: 'emoji', label: 'Emoji & Symbols', click: () => deps.showEmojiPanel() })
      sep()
    }
    items.push(
      { icon: 'undo', label: 'Undo', enabled: p.editFlags.canUndo, click: () => deps.undo() },
      { icon: 'redo', label: 'Redo', enabled: p.editFlags.canRedo, click: () => deps.redo() }
    )
    sep()
    items.push(
      { icon: 'cut', label: 'Cut', enabled: p.editFlags.canCut, click: () => deps.cut() },
      { icon: 'duplicate', label: 'Copy', enabled: p.editFlags.canCopy, click: () => deps.copy() },
      { icon: 'paste', label: 'Paste', enabled: p.editFlags.canPaste, click: () => deps.paste() },
      {
        icon: 'paste',
        label: 'Paste and Match Style',
        enabled: p.editFlags.canPaste,
        click: () => deps.pasteAndMatchStyle()
      },
      { icon: 'delete', label: 'Delete', enabled: p.editFlags.canDelete, click: () => deps.deleteSelection() },
      { icon: 'select', label: 'Select All', enabled: p.editFlags.canSelectAll, click: () => deps.selectAll() }
    )
    sep()
  } else if (trimmedSelection) {
    // 6. Selected text actions
    const clipped = clipText(trimmedSelection)
    if (deps.isMac) {
      items.push({ icon: 'lookup', label: `Look Up “${clipped}”`, click: () => deps.lookUpSelection() })
    }
    items.push({ icon: 'duplicate', label: 'Copy', click: () => deps.copy() })
    const selectedUrl = extractSelectableUrl(trimmedSelection)
    if (selectedUrl) {
      items.push({ icon: 'world', label: `Go to “${clipped}”`, click: () => deps.openInNewPath(selectedUrl) })
    }
    items.push({ icon: 'search', label: `Search for “${clipped}”`, click: () => deps.openInNewPath(trimmedSelection) })
    const highlightUrl = buildTextFragmentUrl(p.pageURL || deps.pageUrl, trimmedSelection)
    if (highlightUrl) {
      items.push({ icon: 'highlight', label: 'Copy Link to Highlight', click: () => deps.copyText(highlightUrl) })
    }
    items.push({ icon: 'print', label: 'Print…', click: () => deps.print() })
    sep()
  }

  // 7. Page background actions
  if (!p.linkURL && !isImageContext && !isMediaContext && !p.isEditable && !trimmedSelection) {
    items.push(
      { icon: 'back', label: 'Back', enabled: deps.canGoBack, click: () => deps.goBack() },
      { icon: 'forward', label: 'Forward', enabled: deps.canGoForward, click: () => deps.goForward() },
      { icon: 'reload', label: 'Reload', click: () => deps.reload() }
    )
    sep()
    items.push(
      { icon: 'save', label: 'Save As…', click: () => deps.savePageAs() },
      { icon: 'print', label: 'Print…', click: () => deps.print() }
    )
    if (deps.pageUrl) {
      items.push({ icon: 'copy', label: 'Copy Page URL', click: () => deps.copyLink(deps.pageUrl) })
    }
    items.push({ icon: 'select', label: 'Select All', click: () => deps.selectAll() })
    if (deps.websiteCommands.length) {
      sep()
      items.push(...deps.websiteCommands)
    }
    if (deps.pageUrl && !deps.pageUrl.startsWith('view-source:')) {
      sep()
      items.push({
        icon: 'code',
        label: 'View Page Source',
        click: () => deps.openInNewPath(`view-source:${deps.pageUrl}`)
      })
    }
    sep()
  }

  // 8. Subframe / iframe actions
  if (p.frameURL && p.frameURL !== p.pageURL && p.frameURL !== 'about:blank') {
    items.push({ icon: 'reload', label: 'Reload Frame', click: () => deps.reloadFrame() })
    if (!p.frameURL.startsWith('view-source:')) {
      items.push({
        icon: 'code',
        label: 'View Frame Source',
        click: () => deps.openInNewPath(`view-source:${p.frameURL}`)
      })
    }
    if (/^https?:/i.test(p.frameURL)) {
      items.push({ icon: 'add', label: 'Open Frame in New Path', click: () => deps.openInNewPath(p.frameURL, true) })
    }
    sep()
  }

  // 9. Extension context menu actions
  const ext = extensionNodesToCommands(deps.extensionNodes)
  if (ext.length) {
    items.push(...ext)
    sep()
  }

  // 10. DevTools
  items.push({ icon: 'inspect', label: 'Inspect Element', click: () => deps.inspectElement() })
  return items
}
