import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import type { DownloadInfo } from "../../shared/types";

const api = window.cooper;

function size(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

function status(d: DownloadInfo): string {
  if (d.state === "progressing")
    return d.total
      ? `${size(d.received)} of ${size(d.total)}`
      : size(d.received);
  if (d.state === "completed") return size(d.received || d.total);
  if (d.state === "cancelled") return "Cancelled";
  return "Failed";
}

const ARROW = (
  <path
    d="M6 1.5v6.5M3 5.5L6 8.5l3-3M2 10.5h8"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.4"
    strokeLinecap="round"
    strokeLinejoin="round"
  />
);

/**
 * The download button at the bottom-left of the sidebar. Its list pops up
 * above it, opens by itself when a download starts, and closes on Esc or a
 * click anywhere else (including the page, which blurs this window).
 */
export function DownloadsButton({ items }: { items: DownloadInfo[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const seen = useRef(new Set(items.map((d) => d.id)));

  useEffect(() => {
    const fresh = items.some((d) => !seen.current.has(d.id));
    items.forEach((d) => seen.current.add(d.id));
    if (fresh) setOpen(true);
  }, [items]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onDown = (e: PointerEvent) =>
      !ref.current?.contains(e.target as Node) && close();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", close);
    };
  }, [open]);

  // Overall progress of what's still downloading, for the ring.
  const active = items.filter((d) => d.state === "progressing");
  const total = active.reduce((n, d) => n + d.total, 0);
  const pct = total ? active.reduce((n, d) => n + d.received, 0) / total : 0;

  return (
    <div className="downloads-anchor" ref={ref}>
      <button
        className="icon-btn downloads-btn"
        aria-label="Downloads"
        aria-expanded={open}
        title="Downloads"
        data-active={active.length > 0 || undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <svg width="14" height="14" viewBox="0 0 12 12" aria-hidden>
          {ARROW}
        </svg>
        {active.length > 0 && (
          <svg className="downloads-ring" viewBox="0 0 28 28" aria-hidden>
            <circle cx="14" cy="14" r="12" pathLength="100" />
            <circle
              cx="14"
              cy="14"
              r="12"
              pathLength="100"
              strokeDasharray={`${pct * 100} 100`}
            />
          </svg>
        )}
      </button>
      <AnimatePresence>
        {open && (
          <motion.section
            className="downloads-pop"
            aria-label="Downloads"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
          >
            <header className="downloads-head">Downloads</header>
            {items.length === 0 && (
              <p className="downloads-empty">Nothing downloaded yet</p>
            )}
            <div className="downloads-list">
              {items.map((d) => {
                const pct = d.total
                  ? Math.min(100, (d.received / d.total) * 100)
                  : 0;
                return (
                  <div
                    key={d.id}
                    className="row download-row"
                    data-state={d.state}
                    title={
                      d.state === "completed"
                        ? "Click to open · ⌥-click to show in Finder"
                        : d.url
                    }
                    onClick={(e) =>
                      e.altKey || d.state !== "completed"
                        ? api.revealDownload(d.id)
                        : api.openDownload(d.id)
                    }
                  >
                    <span className="download-icon" aria-hidden>
                      <svg width="12" height="12" viewBox="0 0 12 12">
                        {ARROW}
                      </svg>
                    </span>
                    <span className="download-text">
                      <span className="download-name">{d.filename}</span>
                      <span className="download-status">{status(d)}</span>
                      {d.state === "progressing" && (
                        <span
                          className="download-bar"
                          role="progressbar"
                          aria-valuenow={Math.round(pct)}
                        >
                          <span style={{ transform: `scaleX(${pct / 100})` }} />
                        </span>
                      )}
                    </span>
                    <button
                      className="close-btn"
                      aria-label={
                        d.state === "progressing"
                          ? "Cancel download"
                          : "Remove from list"
                      }
                      title={
                        d.state === "progressing"
                          ? "Cancel"
                          : "Remove from list"
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        void api.clearDownload(d.id);
                      }}
                    >
                      <svg
                        width="10"
                        height="10"
                        viewBox="0 0 10 10"
                        aria-hidden
                      >
                        <path
                          d="M2 2l6 6M8 2l-6 6"
                          stroke="currentColor"
                          strokeWidth="1.4"
                          strokeLinecap="round"
                        />
                      </svg>
                    </button>
                  </div>
                );
              })}
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
