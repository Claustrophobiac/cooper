import type { WebContents, WebFrameMain } from 'electron'
import type { MediaSourceKind } from '../shared/types'
import { mediaKey } from './media'

export type PipTrigger = 'tab-switch' | 'blur' | 'manual'

export interface PipTarget {
  kind: MediaSourceKind
  targetId: string
}

export interface PipBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface WorkArea {
  x: number
  y: number
  width: number
  height: number
}

export interface RememberedPipRect {
  x: number
  y: number
  width: number
}

export interface PipVideoCandidate {
  hasVideo: boolean
  playing: boolean
  unmutedVideoPlaying: boolean
  isShortVideo: boolean
  videoWidth: number
  videoHeight: number
  tabMuted: boolean
  audible: boolean
}

export interface EnterPipResult {
  ok: boolean
  frameTreeNodeId: number | null
  videoWidth: number
  videoHeight: number
  aspectRatio: number
}

export const PIP_MIN_WIDTH = 240
export const PIP_MAX_WIDTH = 760
export const PIP_MIN_HEIGHT = 135
export const PIP_MAX_HEIGHT = 560
export const PIP_DEFAULT_WIDTH = 400
export const PIP_MARGIN = 24

/**
 * Where a dragged floating window settles: the work-area corner nearest to
 * where it was headed. Velocity (px/ms, screen space) projects the release
 * point forward, so a flick carries the window across the screen.
 */
export function snapPipToCorner(opts: {
  bounds: PipBounds
  workArea: WorkArea
  velocityX?: number
  velocityY?: number
  margin?: number
}): PipBounds {
  const { bounds: b, workArea: wa } = opts
  const m = opts.margin ?? PIP_MARGIN
  const lead = 160 // ms of travel to project
  const vx = Number.isFinite(opts.velocityX) ? (opts.velocityX as number) : 0
  const vy = Number.isFinite(opts.velocityY) ? (opts.velocityY as number) : 0
  const cx = b.x + b.width / 2 + vx * lead
  const cy = b.y + b.height / 2 + vy * lead
  const left = cx < wa.x + wa.width / 2
  const top = cy < wa.y + wa.height / 2
  return {
    x: Math.round(left ? wa.x + m : wa.x + wa.width - b.width - m),
    y: Math.round(top ? wa.y + m : wa.y + wa.height - b.height - m),
    width: b.width,
    height: b.height
  }
}

export function samePipTarget(a: PipTarget | null | undefined, b: PipTarget | null | undefined): boolean {
  return !!a && !!b && a.kind === b.kind && a.targetId === b.targetId
}

/** Clamp a video's aspect ratio to sensible floating-window proportions. */
export function clampAspectRatio(width: number, height: number): number {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return 16 / 9
  }
  const ratio = width / height
  if (!Number.isFinite(ratio) || ratio <= 0) return 16 / 9
  return Math.min(2.4, Math.max(0.5, ratio))
}

/**
 * Decides whether a video playing in a tab being left (or blurred) should
 * automatically pop out into the floating window.
 * Muted autoplay hero videos, short looping clips, and muted tabs never auto-float.
 */
export function shouldAutoFloatVideo(
  candidate: PipVideoCandidate,
  opts: { enabled: boolean; dismissed: boolean }
): boolean {
  if (!opts.enabled || opts.dismissed || candidate.tabMuted) return false
  if (!candidate.hasVideo || !candidate.playing || candidate.isShortVideo) return false
  if (candidate.unmutedVideoPlaying) return true
  return candidate.audible && candidate.videoWidth >= 160 && candidate.videoHeight >= 90
}

/**
 * Computes initial or restored floating window bounds inside `workArea`,
 * preserving `aspectRatio` and never spawning off-screen.
 */
export function computePipBounds(opts: {
  aspectRatio: number
  workArea: WorkArea
  remembered?: RememberedPipRect | null
}): PipBounds {
  const aspect = clampAspectRatio(opts.aspectRatio, 1)
  const wa = opts.workArea
  const maxW = Math.min(PIP_MAX_WIDTH, Math.max(PIP_MIN_WIDTH, wa.width - PIP_MARGIN * 2))
  const maxH = Math.min(PIP_MAX_HEIGHT, Math.max(PIP_MIN_HEIGHT, wa.height - PIP_MARGIN * 2))

  let width: number
  if (opts.remembered && Number.isFinite(opts.remembered.width)) {
    width = Math.round(Math.min(maxW, Math.max(PIP_MIN_WIDTH, opts.remembered.width)))
  } else if (aspect < 1) {
    // Portrait video (Shorts / Reels): cap height so it stays compact.
    width = Math.round(Math.min(maxW, Math.max(PIP_MIN_WIDTH, Math.round(380 * aspect))))
  } else {
    width = Math.round(Math.min(maxW, Math.max(PIP_MIN_WIDTH, PIP_DEFAULT_WIDTH)))
  }

  let height = Math.round(width / aspect)
  if (height > maxH) {
    height = maxH
    width = Math.round(Math.min(maxW, Math.max(PIP_MIN_WIDTH, height * aspect)))
  } else if (height < PIP_MIN_HEIGHT) {
    height = PIP_MIN_HEIGHT
    width = Math.round(Math.min(maxW, Math.max(PIP_MIN_WIDTH, height * aspect)))
  }

  const inset = 12
  let x = wa.x + wa.width - width - PIP_MARGIN
  let y = wa.y + wa.height - height - PIP_MARGIN

  if (opts.remembered && Number.isFinite(opts.remembered.x) && Number.isFinite(opts.remembered.y)) {
    x = Math.round(opts.remembered.x)
    y = Math.round(opts.remembered.y)
    const minX = wa.x + inset
    const maxX = Math.max(minX, wa.x + wa.width - width - inset)
    const minY = wa.y + inset
    const maxY = Math.max(minY, wa.y + wa.height - height - inset)
    x = Math.min(maxX, Math.max(minX, x))
    y = Math.min(maxY, Math.max(minY, y))
  }

  return { x, y, width, height }
}

/**
 * When the active tab inside Cooper changes while a video is floating:
 * - Returning to the floating video's own tab brings it back inline.
 * - Switching to another tab while floated by window-blur upgrades the trigger
 *   to `'tab-switch'` so focusing Cooper later doesn't close it prematurely.
 */
export function decideOnTabChange(opts: {
  currentTarget: PipTarget | null
  currentTrigger: PipTrigger | null
  nextActive: PipTarget | null
}): 'return-inline' | 'upgrade-to-tab-switch' | 'keep' {
  if (!opts.currentTarget) return 'keep'
  if (samePipTarget(opts.currentTarget, opts.nextActive)) return 'return-inline'
  if (opts.currentTrigger === 'blur') return 'upgrade-to-tab-switch'
  return 'keep'
}

/**
 * When the main Cooper window regains focus:
 * Auto-return ONLY if the floating window was popped out because Cooper lost
 * focus (`trigger === 'blur'`) and we're still on that same tab.
 * Manually floated (`⇧⌘P`) and tab-switched videos stay floating.
 */
export function shouldAutoReturnOnWindowFocus(opts: {
  currentTarget: PipTarget | null
  currentTrigger: PipTrigger | null
  activeTarget: PipTarget | null
}): boolean {
  if (!opts.currentTarget || opts.currentTrigger !== 'blur') return false
  return samePipTarget(opts.currentTarget, opts.activeTarget)
}

/**
 * Remembers tabs whose floating video was explicitly dismissed (`×`) so
 * subsequent tab switches / blurs don't nag the user until playback resumes
 * or a new video starts.
 */
export class PipDismissalTracker {
  private dismissed = new Map<string, string>()

  mark(target: PipTarget, signature: string): void {
    this.dismissed.set(mediaKey(target.kind, target.targetId), signature)
  }

  isDismissed(target: PipTarget, signature: string): boolean {
    const key = mediaKey(target.kind, target.targetId)
    const saved = this.dismissed.get(key)
    if (saved === undefined) return false
    if (saved !== signature) {
      this.dismissed.delete(key)
      return false
    }
    return true
  }

  clear(target: PipTarget): void {
    this.dismissed.delete(mediaKey(target.kind, target.targetId))
  }

  rekeyNode(fromId: string, toId: string): void {
    const fromKey = mediaKey('node', fromId)
    const saved = this.dismissed.get(fromKey)
    if (saved === undefined) return
    this.dismissed.delete(fromKey)
    this.dismissed.set(mediaKey('node', toId), saved)
  }

  reset(): void {
    this.dismissed.clear()
  }
}

// ── Page video isolation scripts ─────────────────────────────

const PIP_ISOLATION_CSS = `
:host([data-cooper-pip-ancestor="1"]),
[data-cooper-pip-ancestor="1"],
:has([data-cooper-pip-video="1"]) {
  position: static !important;
  transform: none !important;
  will-change: auto !important;
  filter: none !important;
  backdrop-filter: none !important;
  perspective: none !important;
  contain: none !important;
  content-visibility: visible !important;
  clip: auto !important;
  clip-path: none !important;
  mask: none !important;
  -webkit-mask: none !important;
  overflow: visible !important;
  opacity: 1 !important;
  visibility: visible !important;
  z-index: auto !important;
  isolation: auto !important;
}
html[data-cooper-pip="1"],
html[data-cooper-pip="1"] body {
  overflow: hidden !important;
  background: #000 !important;
  filter: none !important;
  margin: 0 !important;
  padding: 0 !important;
  width: 100vw !important;
  height: 100vh !important;
}
html[data-cooper-pip="1"] body > :not([data-cooper-pip-video="1"]):not([data-cooper-pip-ancestor="1"]):not(:has([data-cooper-pip-video="1"])),
[data-cooper-pip-ancestor="1"] > :not([data-cooper-pip-video="1"]):not([data-cooper-pip-ancestor="1"]):not(:has([data-cooper-pip-video="1"])),
:has([data-cooper-pip-video="1"]) > :not([data-cooper-pip-video="1"]):not([data-cooper-pip-ancestor="1"]):not(:has([data-cooper-pip-video="1"])) {
  visibility: hidden !important;
  pointer-events: none !important;
}
[data-cooper-pip-video="1"] {
  position: fixed !important;
  inset: 0 !important;
  left: 0 !important;
  top: 0 !important;
  right: 0 !important;
  bottom: 0 !important;
  width: 100vw !important;
  height: 100vh !important;
  max-width: none !important;
  max-height: none !important;
  min-width: 0 !important;
  min-height: 0 !important;
  margin: 0 !important;
  padding: 0 !important;
  border: 0 !important;
  border-radius: 0 !important;
  object-fit: contain !important;
  background: #000 !important;
  filter: none !important;
  z-index: 2147483647 !important;
  visibility: visible !important;
  opacity: 1 !important;
  transform: none !important;
  display: block !important;
  pointer-events: none !important;
}
`

function buildEnterPipFrameJs(requirePlaying: boolean): string {
  const cssJson = JSON.stringify(PIP_ISOLATION_CSS)
  return `((cssText, requirePlaying) => {
    const collectVideos = (root, depth, out) => {
      if (!root || depth > 5) return;
      try {
        for (const v of root.querySelectorAll('video')) out.push(v);
        for (const node of root.querySelectorAll('*')) {
          if (node.shadowRoot) collectVideos(node.shadowRoot, depth + 1, out);
        }
      } catch {}
    };
    const videos = [];
    collectVideos(document, 0, videos);
    let best = null;
    let bestScore = -1;
    for (const v of videos) {
      const vw = v.videoWidth || 0;
      const vh = v.videoHeight || 0;
      const playing = !v.paused && !v.ended && v.readyState >= 2;
      if (requirePlaying && !playing) continue;
      if (vw < 80 || vh < 60) {
        if (!playing || v.readyState < 1) continue;
      }
      const unmuted = !v.muted && v.volume > 0;
      const r = v.getBoundingClientRect();
      const area = Math.max(0, r.width) * Math.max(0, r.height);
      let sc = 0;
      if (playing) sc += 2000;
      if (playing && unmuted) sc += 1000;
      if (vw >= 160 && vh >= 90) sc += 300;
      if (v.readyState >= 2) sc += 150;
      sc += Math.min(200, Math.sqrt(area) / 4);
      if (sc > bestScore) {
        bestScore = sc;
        best = v;
      }
    }
    if (!best) return { ok: false, videoWidth: 0, videoHeight: 0 };

    // Clean any previous markings (e.g. if video element was swapped on track change).
    const prev = window.__cooperPipState;
    if (prev && prev.marked) {
      for (const el of prev.marked) {
        try {
          el.removeAttribute('data-cooper-pip-video');
          el.removeAttribute('data-cooper-pip-ancestor');
        } catch {}
      }
    }

    const state = prev || {
      scrollX: window.scrollX || 0,
      scrollY: window.scrollY || 0,
      styles: [],
      marked: []
    };
    state.marked = [];
    window.__cooperPipState = state;

    const ensureStyle = (container) => {
      if (!container) return;
      if (container.querySelector && container.querySelector('style[data-cooper-pip-style="1"]')) return;
      const s = document.createElement('style');
      s.setAttribute('data-cooper-pip-style', '1');
      s.textContent = cssText;
      container.appendChild(s);
      state.styles.push(s);
    };

    ensureStyle(document.head || document.documentElement);
    document.documentElement.setAttribute('data-cooper-pip', '1');
    best.setAttribute('data-cooper-pip-video', '1');
    state.marked.push(best);

    let cur = best;
    while (cur) {
      let parent = cur.parentElement;
      if (!parent) {
        const root = cur.getRootNode && cur.getRootNode();
        if (root && root instanceof ShadowRoot) {
          ensureStyle(root);
          parent = root.host;
        }
      }
      if (!parent || parent === document.documentElement) break;
      if (parent !== document.body) {
        parent.setAttribute('data-cooper-pip-ancestor', '1');
        state.marked.push(parent);
      }
      cur = parent;
    }

    return {
      ok: true,
      videoWidth: best.videoWidth || Math.round(best.getBoundingClientRect().width) || 16,
      videoHeight: best.videoHeight || Math.round(best.getBoundingClientRect().height) || 9
    };
  })(${cssJson}, ${JSON.stringify(requirePlaying)})`
}

function buildEnterPipIframeHostJs(targetFrameUrl: string): string {
  const cssJson = JSON.stringify(PIP_ISOLATION_CSS)
  const urlJson = JSON.stringify(targetFrameUrl)
  return `((cssText, targetUrl) => {
    const iframes = Array.from(document.querySelectorAll('iframe'));
    let chosen = null;
    for (const f of iframes) {
      if (!targetUrl) break;
      try {
        const resolved = new URL(f.src || '', location.href).href;
        if (resolved === targetUrl) { chosen = f; break; }
      } catch {}
    }
    if (!chosen && targetUrl) {
      let host = '';
      try { host = new URL(targetUrl).hostname; } catch {}
      let bestArea = -1;
      for (const f of iframes) {
        const r = f.getBoundingClientRect();
        const area = Math.max(0, r.width) * Math.max(0, r.height);
        if (area < 10000) continue;
        let match = false;
        try { match = !!host && new URL(f.src || '', location.href).hostname === host; } catch {}
        const score = area + (match ? 1e9 : 0);
        if (score > bestArea) {
          bestArea = score;
          chosen = f;
        }
      }
    }
    if (!chosen) return false;

    const state = window.__cooperPipState || {
      scrollX: window.scrollX || 0,
      scrollY: window.scrollY || 0,
      styles: [],
      marked: []
    };
    window.__cooperPipState = state;
    const ensureStyle = (container) => {
      if (!container) return;
      if (container.querySelector && container.querySelector('style[data-cooper-pip-style="1"]')) return;
      const s = document.createElement('style');
      s.setAttribute('data-cooper-pip-style', '1');
      s.textContent = cssText;
      container.appendChild(s);
      state.styles.push(s);
    };
    ensureStyle(document.head || document.documentElement);
    document.documentElement.setAttribute('data-cooper-pip', '1');
    chosen.setAttribute('data-cooper-pip-video', '1');
    state.marked.push(chosen);
    let cur = chosen.parentElement;
    while (cur && cur !== document.documentElement) {
      if (cur !== document.body) {
        cur.setAttribute('data-cooper-pip-ancestor', '1');
        state.marked.push(cur);
      }
      cur = cur.parentElement;
    }
    return true;
  })(${cssJson}, ${urlJson})`
}

const EXIT_PIP_FRAME_JS = `(() => {
  const state = window.__cooperPipState;
  document.documentElement.removeAttribute('data-cooper-pip');
  for (const el of document.querySelectorAll('[data-cooper-pip-video], [data-cooper-pip-ancestor]')) {
    el.removeAttribute('data-cooper-pip-video');
    el.removeAttribute('data-cooper-pip-ancestor');
  }
  for (const s of document.querySelectorAll('style[data-cooper-pip-style="1"]')) {
    s.remove();
  }
  if (state) {
    if (Array.isArray(state.marked)) {
      for (const el of state.marked) {
        try {
          el.removeAttribute('data-cooper-pip-video');
          el.removeAttribute('data-cooper-pip-ancestor');
        } catch {}
      }
    }
    if (Array.isArray(state.styles)) {
      for (const s of state.styles) {
        try { s.remove(); } catch {}
      }
    }
    const sx = state.scrollX || 0;
    const sy = state.scrollY || 0;
    delete window.__cooperPipState;
    requestAnimationFrame(() => {
      window.scrollTo(sx, sy);
      window.dispatchEvent(new Event('resize'));
    });
  } else {
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }
  return true;
})()`

function framesToSearch(wc: WebContents, preferredFrameId: number | null): WebFrameMain[] {
  const out: WebFrameMain[] = []
  try {
    const main = wc.mainFrame
    if (preferredFrameId !== null) {
      const hit = main.framesInSubtree.find((f) => f.frameTreeNodeId === preferredFrameId && !f.isDestroyed())
      if (hit) out.push(hit)
    }
    if (!main.isDestroyed() && !out.includes(main)) out.push(main)
    for (const sub of main.framesInSubtree) {
      if (!sub.isDestroyed() && !out.includes(sub) && out.length < 13) out.push(sub)
    }
  } catch {
    /* destroyed */
  }
  return out
}

/**
 * Isolates the primary `<video>` element inside `wc` so it fills the floating
 * window viewport cleanly. Works for main-frame videos, Shadow DOM videos, and
 * embedded iframe players (e.g. YouTube/Vimeo embeds).
 */
export async function enterPipInWebContents(
  wc: WebContents,
  opts: { preferredFrameId?: number | null; requirePlaying?: boolean } = {}
): Promise<EnterPipResult> {
  if (wc.isDestroyed()) {
    return { ok: false, frameTreeNodeId: null, videoWidth: 0, videoHeight: 0, aspectRatio: 16 / 9 }
  }
  const js = buildEnterPipFrameJs(!!opts.requirePlaying)
  const frames = framesToSearch(wc, opts.preferredFrameId ?? null)
  for (const frame of frames) {
    if (frame.isDestroyed()) continue
    try {
      const res = (await frame.executeJavaScript(js, false)) as {
        ok?: boolean
        videoWidth?: number
        videoHeight?: number
      } | null
      if (res && res.ok) {
        // If video lives inside an iframe, also expand its host <iframe> in the parent frame(s).
        if (frame !== wc.mainFrame) {
          let childFrame: WebFrameMain | null = frame
          while (childFrame && childFrame.parent && !childFrame.parent.isDestroyed()) {
            const parentFrame: WebFrameMain = childFrame.parent
            try {
              await parentFrame.executeJavaScript(buildEnterPipIframeHostJs(childFrame.url), false)
            } catch {
              /* ignore */
            }
            if (parentFrame === wc.mainFrame) break
            childFrame = parentFrame
          }
        }
        const vw = res.videoWidth ?? 16
        const vh = res.videoHeight ?? 9
        return {
          ok: true,
          frameTreeNodeId: frame === wc.mainFrame ? null : frame.frameTreeNodeId,
          videoWidth: vw,
          videoHeight: vh,
          aspectRatio: clampAspectRatio(vw, vh)
        }
      }
    } catch {
      /* frame navigated or destroyed */
    }
  }
  return { ok: false, frameTreeNodeId: null, videoWidth: 0, videoHeight: 0, aspectRatio: 16 / 9 }
}

/** Restores normal page layout & scroll position after exiting floating video. */
export async function exitPipInWebContents(wc: WebContents, frameTreeNodeId?: number | null): Promise<void> {
  if (wc.isDestroyed()) return
  const targets = new Set<WebFrameMain>()
  try {
    if (!wc.mainFrame.isDestroyed()) targets.add(wc.mainFrame)
    if (frameTreeNodeId !== null && frameTreeNodeId !== undefined) {
      const hit = wc.mainFrame.framesInSubtree.find((f) => f.frameTreeNodeId === frameTreeNodeId && !f.isDestroyed())
      if (hit) {
        let cur: WebFrameMain | null = hit
        while (cur && !cur.isDestroyed()) {
          targets.add(cur)
          if (cur === wc.mainFrame) break
          cur = cur.parent
        }
      }
    }
  } catch {
    /* destroyed */
  }
  await Promise.all(
    [...targets].map((f) => f.executeJavaScript(EXIT_PIP_FRAME_JS, false).catch(() => {}))
  )
}
