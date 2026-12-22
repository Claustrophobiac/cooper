/**
 * Z-order layers for child WebContentsViews inside the main window.
 * Higher numbers sit on top of lower numbers so attaching a browser page or
 * page-scoped layer can never bury an open popover, overlay, or peeking sidebar.
 */
export const VIEW_LAYER = {
  sidebarDocked: 0,
  page: 1,
  downloads: 2,
  linkPeekShell: 3,
  linkPeekPage: 4,
  find: 5,
  swipe: 6,
  tip: 7,
  popover: 8,
  sidebarPeek: 9,
  palette: 10,
  modal: 11,
  cycle: 12,
  menu: 13,
  winControls: 14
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
