import type { LinkHintKind } from '../../shared/types'
import { IconEye, IconFileText, IconGitBranch, IconPath } from './icons'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { paintRoot } from './tint'

const api = window.cooper

/** Fades a small overlay's label in each time it's shown, in the profile's hue. */
function useShow(ref: React.RefObject<HTMLDivElement | null>, origin: string): void {
  useEffect(
    () =>
      api.onCommand((c) => {
        if (c.type !== 'tip-show') return
        if (c.hue !== undefined) {
          paintRoot(c.hue, c.colorway, c.vivid)
        } else {
          void api.ready().then((s) => {
            const sp = s.spaces.find((x) => x.id === s.activeSpaceId)
            if (sp) paintRoot(sp.hue, s.prefs.colorway, sp.vivid)
          })
        }
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
        ref.current?.animate(
          [
            { opacity: 0, transform: 'scale(0.97)', transformOrigin: origin },
            { opacity: 1, transform: 'none', transformOrigin: origin }
          ],
          { duration: 125, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
        )
      }),
    [ref, origin]
  )
}

function Tip({ origin, className, children }: { origin: string; className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useShow(ref, origin)
  return (
    <div className={className}>
      <div ref={ref} className="resize-tip">
        {children}
      </div>
    </div>
  )
}

/** The sidebar-edge hint, in its own small view so it can sit over the page. */
export function ResizeTip() {
  return (
    <Tip origin="left center" className="resize-tip-view">
      Drag to resize sidebar
    </Tip>
  )
}

/** By the cursor while ⌘ or ⇧ is held over a link: what clicking it does. */
export function LinkHint() {
  const [kind, setKind] = useState<LinkHintKind>('branch')
  useEffect(
    () =>
      api.onCommand((c) => {
        if (c.type === 'tip-show' && c.kind) setKind(c.kind)
      }),
    []
  )
  return (
    <Tip origin="left top" className="link-hint-view">
      {kind === 'peek' ? (
        <>
          <IconEye size={12} aria-hidden />
          Peek this link
        </>
      ) : kind === 'stay' ? (
        <>
          <IconFileText size={12} aria-hidden />
          Stays on this page
        </>
      ) : kind === 'new-path' ? (
        <>
          <IconPath size={12} aria-hidden />
          Opens in a new path
        </>
      ) : (
        <>
          <IconGitBranch size={12} aria-hidden />
          Opens under this page
        </>
      )}
    </Tip>
  )
}
