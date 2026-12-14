/**
 * Z-order layers for child WebContentsViews inside the main window.
 * Higher numbers sit on top of lower numbers so attaching a browser page or
 * page-scoped layer can never bury an open popover, overlay, or peeking sidebar.
 */
export const VIEW_LAYER = {
  sidebarDocked: 0,
  page: 1,
  loadBar: 2,
  downloads: 3,
  linkPeekShell: 4,
  linkPeekPage: 5,
  find: 6,
  swipe: 7,
  tip: 8,
  popover: 9,
  sidebarPeek: 10,
  palette: 11,
  modal: 12,
  cycle: 13,
  menu: 14,
  winControls: 15
} as const

/**
 * Returns the target index in `children` at which `target` should be inserted
 * (via `contentView.addChildView(target, index)`) to maintain ascending layer
 * order without disturbing higher-layer views.
 */
export function insertionIndex<T>(
  children: readonly T[],
  target: T,
  layerOf: (view: T) => number
): number {
  const targetLayer = layerOf(target)
  let index = 0
  for (const child of children) {
    if (child === target) continue
    if (layerOf(child) <= targetLayer) index++
    else break
  }
  return index
}
