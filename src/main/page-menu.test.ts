import { describe, expect, it, vi } from 'vitest'
import {
  buildPageMenu,
  buildTextFragmentUrl,
  extractMailtoAddress,
  extractSelectableUrl,
  type ContextCommand,
  type PageMenuDeps
} from './page-menu'

function labels(cmds: ContextCommand[]): string[] {
  return cmds.map((c) => (c.type === 'separator' ? '---' : c.label))
}

function makeDeps(overrides: Partial<PageMenuDeps> = {}): PageMenuDeps {
  return {
    isMac: true,
    pageUrl: 'https://example.com/article',
    canGoBack: true,
    canGoForward: false,
    canOpenInBranch: true,
    websiteCommands: [],
    extensionNodes: [],
    peekLink: vi.fn(),
    openLinkInBranch: vi.fn(),
    openInNewPath: vi.fn(),
    openMailto: vi.fn(),
    downloadUrl: vi.fn(),
    saveUrlAs: vi.fn(),
    savePageAs: vi.fn(),
    copyLink: vi.fn(),
    copyText: vi.fn(),
    copyImageAt: vi.fn(),
    mediaAction: vi.fn(),
    replaceMisspelling: vi.fn(),
    addToDictionary: vi.fn(),
    showEmojiPanel: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    cut: vi.fn(),
    copy: vi.fn(),
    paste: vi.fn(),
    pasteAndMatchStyle: vi.fn(),
    deleteSelection: vi.fn(),
    selectAll: vi.fn(),
    lookUpSelection: vi.fn(),
    print: vi.fn(),
    goBack: vi.fn(),
    goForward: vi.fn(),
    reload: vi.fn(),
    reloadFrame: vi.fn(),
    inspectElement: vi.fn(),
    ...overrides
  }
}

function makeParams(overrides: Partial<Electron.ContextMenuParams> = {}): Electron.ContextMenuParams {
  return {
    x: 100,
    y: 200,
    frame: null,
    linkURL: '',
    linkText: '',
    pageURL: 'https://example.com/article',
    frameURL: '',
    srcURL: '',
    mediaType: 'none',
    hasImageContents: false,
    isEditable: false,
    selectionText: '',
    titleText: '',
    altText: '',
    suggestedFilename: '',
    selectionRect: { x: 0, y: 0, width: 0, height: 0 },
    selectionStartOffset: 0,
    referrerPolicy: { url: '', policy: 'default' },
    misspelledWord: '',
    dictionarySuggestions: [],
    frameCharset: 'UTF-8',
    formControlType: 'none',
    spellcheckEnabled: false,
    menuSourceType: 'mouse',
    mediaFlags: {
      inError: false,
      isPaused: true,
      isMuted: false,
      hasAudio: true,
      isLooping: false,
      isControlsVisible: true,
      canToggleControls: true,
      canPrint: false,
      canSave: true,
      canShowPictureInPicture: true,
      isShowingPictureInPicture: false,
      canRotate: false,
      canLoop: true
    },
    editFlags: {
      canUndo: true,
      canRedo: false,
      canCut: true,
      canCopy: true,
      canPaste: true,
      canDelete: true,
      canSelectAll: true,
      canEditRichly: true
    },
    ...overrides
  }
}

describe('page-menu helpers', () => {
  it('extracts mailto addresses cleanly', () => {
    expect(extractMailtoAddress('mailto:hello@example.com?subject=Hi')).toBe('hello@example.com')
    expect(extractMailtoAddress('https://example.com')).toBeNull()
  })

  it('detects selectable URLs without false positives', () => {
    expect(extractSelectableUrl('https://example.com/path')).toBe('https://example.com/path')
    expect(extractSelectableUrl('docs.example.org/start')).toBe('https://docs.example.org/start')
    expect(extractSelectableUrl('hello world')).toBeNull()
    expect(extractSelectableUrl('just-a-word')).toBeNull()
  })

  it('builds scroll-to-text-fragment URLs and encodes hyphens', () => {
    expect(buildTextFragmentUrl('https://example.com/p#old', 'well-known phrase')).toBe(
      'https://example.com/p#:~:text=well%2Dknown%20phrase'
    )
    expect(buildTextFragmentUrl('about:blank', 'hello')).toBeNull()
  })
})

describe('buildPageMenu', () => {
  it('builds full link menu and hides Background Branch when unsupported (pins/peek)', () => {
    const deps = makeDeps()
    const cmds = buildPageMenu(makeParams({ linkURL: 'https://dest.test' }), deps)
    expect(labels(cmds)).toEqual([
      'Peek Link',
      'Open Link in Background Branch',
      'Open Link in New Path',
      'Save Link As…',
      'Copy Link',
      '---',
      'Inspect Element'
    ])

    const pinCmds = buildPageMenu(makeParams({ linkURL: 'https://dest.test' }), makeDeps({ canOpenInBranch: false }))
    expect(labels(pinCmds)).not.toContain('Open Link in Background Branch')
  })

  it('shows mailto actions instead of Peek/Branch for email links', () => {
    const deps = makeDeps()
    const cmds = buildPageMenu(makeParams({ linkURL: 'mailto:team@cooper.dev?subject=Hello' }), deps)
    expect(labels(cmds)).toEqual(['Open Mail…', 'Copy Email Address', '---', 'Inspect Element'])
    const copyEmail = cmds.find((c) => c.type !== 'separator' && c.label === 'Copy Email Address')
    if (copyEmail && copyEmail.type !== 'separator' && 'click' in copyEmail) copyEmail.click()
    expect(deps.copyText).toHaveBeenCalledWith('team@cooper.dev')
  })

  it('handles canvas and broken images without leaking page-background items', () => {
    const canvasCmds = buildPageMenu(makeParams({ mediaType: 'canvas' }), makeDeps())
    expect(labels(canvasCmds)).toEqual(['Copy Image', '---', 'Inspect Element'])

    const brokenImgCmds = buildPageMenu(
      makeParams({ mediaType: 'image', hasImageContents: false, srcURL: 'https://cdn.test/broken.png' }),
      makeDeps()
    )
    expect(labels(brokenImgCmds)).not.toContain('Back')
    expect(labels(brokenImgCmds)).toContain('Open Image in New Path')
  })

  it('builds video playback and save/copy actions', () => {
    const deps = makeDeps()
    const cmds = buildPageMenu(
      makeParams({ mediaType: 'video', srcURL: 'https://cdn.test/clip.mp4' }),
      deps
    )
    expect(labels(cmds)).toEqual([
      'Play',
      'Mute',
      'Loop',
      'Show Controls',
      'Picture in Picture',
      '---',
      'Open Video in New Path',
      'Save Video As…',
      'Copy Video Address',
      '---',
      'Inspect Element'
    ])
  })

  it('builds editable field actions with spellcheck, emoji, undo/redo, and paste-match-style', () => {
    const deps = makeDeps({ isMac: true })
    const cmds = buildPageMenu(
      makeParams({ isEditable: true, misspelledWord: 'teh', dictionarySuggestions: ['the', 'tea'] }),
      deps
    )
    expect(labels(cmds)).toEqual([
      'the',
      'tea',
      'Add to Dictionary',
      '---',
      'Emoji & Symbols',
      '---',
      'Undo',
      'Redo',
      '---',
      'Cut',
      'Copy',
      'Paste',
      'Paste and Match Style',
      'Delete',
      'Select All',
      '---',
      'Inspect Element'
    ])
  })

  it('builds selected text actions including Look Up, Go to URL, Search, Highlight, and Print', () => {
    const cmds = buildPageMenu(makeParams({ selectionText: 'https://cooper.dev/docs' }), makeDeps({ isMac: true }))
    expect(labels(cmds)).toEqual([
      'Look Up “https://cooper.dev/docs”',
      'Copy',
      'Go to “https://cooper.dev/docs”',
      'Search for “https://cooper.dev/docs”',
      'Copy Link to Highlight',
      'Print…',
      '---',
      'Inspect Element'
    ])
  })

  it('builds page background, iframe, and extension actions with real icons', () => {
    const cmds = buildPageMenu(
      makeParams({ frameURL: 'https://embed.test/widget' }),
      makeDeps({
        extensionNodes: [
          {
            id: 'save-item',
            extensionId: 'ext1',
            type: 'item',
            label: 'Save to Clipper',
            enabled: true,
            iconDataUrl: 'data:image/png;base64,AAA',
            click: vi.fn()
          }
        ]
      })
    )
    expect(labels(cmds)).toEqual([
      'Back',
      'Forward',
      'Reload',
      '---',
      'Save As…',
      'Print…',
      'Copy Page URL',
      'Select All',
      '---',
      'View Page Source',
      '---',
      'Reload Frame',
      'View Frame Source',
      'Open Frame in New Path',
      '---',
      'Save to Clipper',
      '---',
      'Inspect Element'
    ])
    const extItem = cmds.find((c) => c.type !== 'separator' && c.label === 'Save to Clipper')
    expect(extItem && extItem.type !== 'separator' ? extItem.iconImage : undefined).toBe('data:image/png;base64,AAA')
  })
})
