import { AnimatePresence, motion } from 'motion/react'
import type { DownloadInfo } from '../../shared/types'

const api = window.cooper

function size(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`
  return `${(n / 1024 ** 3).toFixed(2)} GB`
}

function status(d: DownloadInfo): string {
  if (d.state === 'progressing') return d.total ? `${size(d.received)} of ${size(d.total)}` : size(d.received)
  if (d.state === 'completed') return size(d.received || d.total)
  if (d.state === 'cancelled') return 'Cancelled'
  return 'Failed'
}

/** This session's downloads, above the space bar. Hidden when empty. */
export function DownloadsTray({ items }: { items: DownloadInfo[] }) {
  return (
    <AnimatePresence initial={false}>
      {items.length > 0 && (
        <motion.section
          className="downloads"
          aria-label="Downloads"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
        >
          <div className="downloads-inner">
            {items.slice(0, 4).map((d) => {
              const pct = d.total ? Math.min(100, (d.received / d.total) * 100) : 0
              return (
                <div
                  key={d.id}
                  className="row download-row"
                  data-state={d.state}
                  title={d.state === 'completed' ? 'Click to open · ⌥-click to show in Finder' : d.url}
                  onClick={(e) => (e.altKey || d.state !== 'completed' ? api.revealDownload(d.id) : api.openDownload(d.id))}
                >
                  <span className="download-icon" aria-hidden>
                    <svg width="12" height="12" viewBox="0 0 12 12">
                      <path
                        d="M6 1.5v6.5M3 5.5L6 8.5l3-3M2 10.5h8"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                  <span className="download-text">
                    <span className="download-name">{d.filename}</span>
                    <span className="download-status">{status(d)}</span>
                    {d.state === 'progressing' && (
                      <span className="download-bar" role="progressbar" aria-valuenow={Math.round(pct)}>
                        <span style={{ transform: `scaleX(${pct / 100})` }} />
                      </span>
                    )}
                  </span>
                  <button
                    className="close-btn"
                    aria-label={d.state === 'progressing' ? 'Cancel download' : 'Remove from list'}
                    title={d.state === 'progressing' ? 'Cancel' : 'Remove from list'}
                    onClick={(e) => {
                      e.stopPropagation()
                      void api.clearDownload(d.id)
                    }}
                  >
                    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
                      <path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                    </svg>
                  </button>
                </div>
              )
            })}
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  )
}
