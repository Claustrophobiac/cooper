import { describe, expect, it } from 'vitest'
import { insertionIndex, VIEW_LAYER } from './view-stack'

function applyStack<T>(children: T[], target: T, layerOf: (view: T) => number): T[] {
  const index = insertionIndex(children, target, layerOf)
  const next = children.filter((child) => child !== target)
  next.splice(index, 0, target)
  return next
}

describe('view-stack', () => {
  it('keeps peeking sidebar and overlays above newly attached browser pages', () => {
    let peekRaised = true
    const layers = new Map<string, number>([
      ['pageA', VIEW_LAYER.page],
      ['pageB', VIEW_LAYER.page],
      ['loadBar', VIEW_LAYER.loadBar],
      ['passwordBubble', VIEW_LAYER.popover],
      ['pathMenu', VIEW_LAYER.menu]
    ])
    const layerOf = (id: string) =>
      id === 'sidebar' ? (peekRaised ? VIEW_LAYER.sidebarPeek : VIEW_LAYER.sidebarDocked) : (layers.get(id) ?? VIEW_LAYER.page)

    let stack: string[] = ['pageA', 'passwordBubble', 'sidebar', 'pathMenu']
    // Switching tabs removes pageA and attaches pageB.
    stack = stack.filter((v) => v !== 'pageA')
    stack = applyStack(stack, 'pageB', layerOf)
    expect(stack).toEqual(['pageB', 'passwordBubble', 'sidebar', 'pathMenu'])

    // Load bar attaches above the page, still below popovers, peeking sidebar, and context menu.
    stack = applyStack(stack, 'loadBar', layerOf)
    expect(stack).toEqual(['pageB', 'loadBar', 'passwordBubble', 'sidebar', 'pathMenu'])

    // Ending peek drops sidebar back to index 0 underneath the browser page.
    peekRaised = false
    stack = applyStack(stack, 'sidebar', layerOf)
    expect(stack).toEqual(['sidebar', 'pageB', 'loadBar', 'passwordBubble', 'pathMenu'])
  })

  it('keeps docked sidebar below pages while keeping overlays above pages', () => {
    const layers = new Map<string, number>([
      ['sidebar', VIEW_LAYER.sidebarDocked],
      ['page', VIEW_LAYER.page],
      ['downloads', VIEW_LAYER.downloads],
      ['find', VIEW_LAYER.find],
      ['palette', VIEW_LAYER.palette],
      ['settings', VIEW_LAYER.modal]
    ])
    const layerOf = (id: string) => layers.get(id) ?? VIEW_LAYER.page

    let stack: string[] = []
    stack = applyStack(stack, 'sidebar', layerOf)
    stack = applyStack(stack, 'palette', layerOf)
    stack = applyStack(stack, 'page', layerOf)
    stack = applyStack(stack, 'find', layerOf)
    stack = applyStack(stack, 'downloads', layerOf)
    stack = applyStack(stack, 'settings', layerOf)

    expect(stack).toEqual(['sidebar', 'page', 'downloads', 'find', 'palette', 'settings'])
  })

  it('keeps link peek page above its shell and both below the peeking sidebar', () => {
    const layers = new Map<string, number>([
      ['page', VIEW_LAYER.page],
      ['linkPeekShell', VIEW_LAYER.linkPeekShell],
      ['linkPeekPage', VIEW_LAYER.linkPeekPage],
      ['sidebarPeek', VIEW_LAYER.sidebarPeek]
    ])
    const layerOf = (id: string) => layers.get(id) ?? VIEW_LAYER.page

    let stack = ['page', 'sidebarPeek']
    stack = applyStack(stack, 'linkPeekShell', layerOf)
    stack = applyStack(stack, 'linkPeekPage', layerOf)
    expect(stack).toEqual(['page', 'linkPeekShell', 'linkPeekPage', 'sidebarPeek'])
  })

  it('keeps Windows caption controls above modals and menus', () => {
    const layers = new Map<string, number>([
      ['page', VIEW_LAYER.page],
      ['settings', VIEW_LAYER.modal],
      ['pathMenu', VIEW_LAYER.menu],
      ['winControls', VIEW_LAYER.winControls]
    ])
    const layerOf = (id: string) => layers.get(id) ?? VIEW_LAYER.page

    let stack = ['page', 'settings', 'pathMenu']
    stack = applyStack(stack, 'winControls', layerOf)
    expect(stack).toEqual(['page', 'settings', 'pathMenu', 'winControls'])
  })
})
