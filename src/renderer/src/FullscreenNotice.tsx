import { useEffect, useState } from 'react'
import { paintRoot } from './tint'

const api = window.cooper

interface NoticeState {
  seq: number
  host: string
  visible: boolean
  instant: boolean
}

/**
 * Trusted top-centre notice shown briefly when web content enters HTML fullscreen.
 * Drawn in Cooper's own overlay WebContentsView so pages cannot spoof or suppress it.
 */
export function FullscreenNotice() {
  const [notice, setNotice] = useState<NoticeState | null>(null)

  useEffect(
    () =>
      api.onCommand((c) => {
        if (c.type === 'fullscreen-notice') {
          paintRoot(c.hue, c.colorway, c.vivid)
          document.documentElement.toggleAttribute('data-high-contrast', !!c.highContrast)
          document.documentElement.toggleAttribute('data-reduce-motion', !!c.reduceMotion)
          setNotice({ seq: c.seq, host: c.host, visible: true, instant: !!c.reduceMotion })
          return
        }
        if (c.type === 'fullscreen-notice-hide') {
          setNotice((prev) => (prev ? { ...prev, visible: false, instant: !!c.immediate } : null))
        }
      }),
    []
  )

  if (!notice) return null

  return (
    <div className="fs-notice-view" aria-live="polite" role="status">
      <div
        key={notice.seq}
        className="fs-notice-pill"
        data-visible={notice.visible ? 'true' : 'false'}
        data-instant={notice.instant ? 'true' : undefined}
      >
        <span className="fs-notice-site">
          <span className="fs-notice-host"><bdi>{notice.host}</bdi></span>
          <span className="fs-notice-verb"> is full screen</span>
        </span>
        <span className="fs-notice-sep" aria-hidden="true" />
        <span className="fs-notice-hint">
          Press <kbd className="fs-notice-key">Esc</kbd> to exit
        </span>
      </div>
    </div>
  )
}
