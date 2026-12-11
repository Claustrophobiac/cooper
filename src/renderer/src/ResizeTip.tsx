import { IconEyeFilled, IconGitBranch } from '@tabler/icons-react'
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
  const [kind, setKind] = useState<'branch' | 'peek'>('branch')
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
          <IconEyeFilled size={12} aria-hidden />
          Peek this link
        </>
      ) : (
        <>
          <IconGitBranch size={12} stroke={2} aria-hidden />
          Opens under this page
        </>
      )}
    </Tip>
  )
}

/** Thin loading progress line along the top edge of the active page. */
export function LoadBar() {
  const [p, setP] = useState(0)
  const [done, setDone] = useState(true)

  useEffect(
    () =>
      api.onCommand((c) => {
        if (c.type !== 'load-line') return
        paintRoot(c.hue, c.colorway, c.vivid)
        if (c.progress === null) {
          setP(1)
          setDone(true)
        } else {
          setDone(false)
          setP(c.progress)
        }
      }),
    []
  )

  return (
    <div className="page-load-line" data-done={done || undefined} aria-hidden>
      <span style={{ transform: `scaleX(${p})` }} />
    </div>
  )
}
