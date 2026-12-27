import type { WebContents, WebFrameMain } from 'electron'
import type { MediaControlAction, MediaSessionInfo, MediaSourceKind } from '../shared/types'
import { siteLabel } from '../shared/url'
import { sanitizeUiImageUrl } from './url-policy'

export interface MediaTabContext {
  spaceId: string
  title: string
  favicon: string | null
  url: string
  muted: boolean
  isActiveTab: boolean
}

export interface RawProbeResult {
  hasMedia: boolean
  playing: boolean
  /** True when playing media is unmuted (or MediaSession reports playing). */
  unmutedPlaying: boolean
  hasVideo: boolean
  title: string | null
  artist: string | null
  album: string | null
  artwork: string | null
  currentTime: number
  duration: number
  playbackRate: number
  canPrevious: boolean
  canNext: boolean
  /** True when the page has a real MediaSession title or playing state. */
  hasMediaSession: boolean
  /** The page claims to be playing, but the media element it loaded is stopped. */
  sessionOnly?: boolean
  /** The primary media element played to its end. */
  ended?: boolean
  /** True when the detected media element is just a tiny short SFX (< 3s). */
  isShortClip: boolean
  /** Intrinsic pixel width of the primary video element (0 if audio-only). */
  videoWidth?: number
  /** Intrinsic pixel height of the primary video element (0 if audio-only). */
  videoHeight?: number
  /** True when a real non-tiny <video> is actively playing unmuted. */
  unmutedVideoPlaying?: boolean
  /** True when the primary video is a tiny looping clip (< 5s, e.g. hero/GIF). */
  isShortVideo?: boolean
}

export interface TrackedMedia {
  key: string
  kind: MediaSourceKind
  targetId: string
  wc: WebContents
  /** Optional subframe ID when media lives in an embedded iframe (e.g. YouTube embed). */
  frameTreeNodeId: number | null
  title: string | null
  artist: string | null
  album: string | null
  artwork: string | null
  playing: boolean
  hasVideo: boolean
  videoWidth: number
  videoHeight: number
  unmutedVideoPlaying: boolean
  isShortVideo: boolean
  currentTime: number
  duration: number
  playbackRate: number
  updatedAt: number
  canPrevious: boolean
  canNext: boolean
  lastPlayedAt: number
  /** Playing something the user could hear (a muted Cooper tab still counts). */
  sound: boolean
  /** This page's media has really made sound, so it isn't a video without a sound track. */
  heard: boolean
  /** Left out of the sidebar: silent, or stopped while the user was on the tab. */
  quiet: boolean
  endedAt: number | null
  /** Hidden by the user, until they next visit the tab. */
  dismissed: boolean
}

/** A finished row waits this long, so a playlist's next track can take it over. */
const ENDED_GRACE_MS = 10_000

export function mediaKey(kind: MediaSourceKind, targetId: string): string {
  return `${kind}:${targetId}`
}

/** Extract a YouTube video thumbnail URL from a watch/shorts/live/embed/youtu.be URL. */
export function youtubeThumbnail(url: string): string | null {
  try {
    const u = new URL(url)
    const host = u.hostname.replace(/^www\./, '').toLowerCase()
    let id: string | null = null
    if (host === 'youtu.be') {
      id = u.pathname.split('/').filter(Boolean)[0] ?? null
    } else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      if (u.pathname === '/watch') id = u.searchParams.get('v')
      else {
        const m = /^\/(?:shorts|live|embed)\/([^/?#]+)/.exec(u.pathname)
        if (m) id = m[1]
      }
    }
    if (id && /^[a-zA-Z0-9_-]{11}$/.test(id)) {
      return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
    }
  } catch {
    /* invalid URL */
  }
  return null
}

/** Clean noisy suffixes/badges when falling back to a page's tab title. */
export function cleanFallbackTitle(title: string, url: string): string {
  let t = title.trim()
  if (!t) return siteLabel(url) || url
  // Strip leading unread count or play glyph, e.g. "(2) Song - YouTube" or "▶ Song".
  t = t.replace(/^\(\d+\)\s+/, '').replace(/^[▶►▷⏸●•]\s*/, '')
  // Strip common site suffixes when there is a real title before them.
  t = t.replace(/\s+[-–—|·•]\s+(?:YouTube Music|YouTube|Spotify|SoundCloud|Twitch|Vimeo|Apple Music|Bandcamp)$/i, '')
  return t.trim() || title.trim()
}

const YOUTUBE_BROWSE = /^https?:\/\/(?:(?:www|m)\.)?youtube\.com\/(?:(?:results|feed|playlist|hashtag)(?:\/|[?#]|$)|[?#]|$)/i

// Use the same candidates for detection and controls so a hover preview
// cannot take over playback commands from the YouTube miniplayer.
const FILTER_PREVIEWS_JS = `
  const youtube = ['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(location.hostname);
  const youtubeBrowse = ${YOUTUBE_BROWSE}.test(location.href);
  const mediaEls = youtube ? candidates.filter((el) => {
    if (el.tagName !== 'VIDEO') return !youtubeBrowse;
    if (el.closest('ytd-video-preview, ytd-moving-thumbnail-renderer, #inline-preview-player, #video-preview')) return false;
    return !youtubeBrowse || !!el.closest('ytd-miniplayer, .ytp-player-minimized');
  }) : candidates;
  // A stalled element that has already played is buffering, not paused.
  const isPlayingEl = (el) => !el.paused && !el.ended && !el.error && (el.readyState >= 2 || el.currentTime > 0);
`

// The first marked node is the isolated video, even inside an open shadow root.
const PIP_VIDEO_JS = `const video = window.__cooperPipState?.marked?.[0];
  const isolated = video && video instanceof HTMLVideoElement && video.isConnected &&
    video.hasAttribute('data-cooper-pip-video') ? video : null;`

/**
 * Main-world probe: inspects MediaSession metadata, captured action handlers,
 * HTML <video>/<audio> elements (including open Shadow DOMs), and fallback
 * video frames / posters / og:image.
 */
const PROBE_MEDIA_JS = `(() => {
  const PREV_SELS = [
    '.ytp-prev-button',
    'ytmusic-player-bar .previous-button',
    'button[data-testid="control-button-skip-back"]',
    '.skipControl__previous',
    '.prevbutton'
  ];
  const NEXT_SELS = [
    '.ytp-next-button',
    'ytmusic-player-bar .next-button',
    'button[data-testid="control-button-skip-forward"]',
    '.skipControl__next',
    '.nextbutton'
  ];
  const isActionable = (el) => {
    if (!el) return false;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
    if (el.style && (el.style.display === 'none' || el.style.visibility === 'hidden')) return false;
    if (typeof el.checkVisibility === 'function') {
      return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    }
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const hasVisibleControl = (sels) => sels.some((s) => isActionable(document.querySelector(s)));

  const collectMedia = (root, depth, out) => {
    if (!root || depth > 4) return;
    try {
      const els = root.querySelectorAll('video, audio');
      for (const el of els) out.push(el);
      if (out.length > 0 && depth === 0) return;
      const all = root.querySelectorAll('*');
      for (const node of all) {
        if (node.shadowRoot) collectMedia(node.shadowRoot, depth + 1, out);
      }
    } catch {}
  };

  ${PIP_VIDEO_JS}
  const candidates = isolated ? [isolated] : [];
  if (!isolated) collectMedia(document, 0, candidates);
  ${FILTER_PREVIEWS_JS}

  const scoreEl = (el) => {
    const playing = isPlayingEl(el);
    const unmuted = !el.muted && el.volume > 0;
    const isVideo = el.tagName === 'VIDEO' && el.videoWidth > 0 && el.videoHeight > 0;
    const dur = Number.isFinite(el.duration) ? el.duration : 0;
    const live = el.duration === Infinity;
    const loaded = el.readyState >= 1 && (el.currentTime > 0 || dur > 0 || live);
    let score = 0;
    if (playing) score += 1000;
    if (playing && unmuted) score += 500;
    if (loaded) score += 100;
    if (isVideo) score += 80;
    if (live || dur >= 3) score += 50;
    if (el.currentTime > 0) score += 20;
    return score;
  };

  let primary = null;
  let primaryScore = -1;
  let anyPlaying = false;
  let anyUnmutedPlaying = false;
  for (const el of mediaEls) {
    const playing = isPlayingEl(el);
    if (playing) {
      anyPlaying = true;
      if (!el.muted && el.volume > 0) anyUnmutedPlaying = true;
    }
    const sc = scoreEl(el);
    if (sc > primaryScore) {
      primaryScore = sc;
      primary = el;
    }
  }

  // A preview can publish playing metadata even while muted. YouTube
  // also keeps the previous video's session around after leaving a watch page.
  const previewOnly = !mediaEls.length && (youtubeBrowse || candidates.length > 0);
  const ms = previewOnly ? null : navigator.mediaSession;
  const md = ms && ms.metadata ? ms.metadata : null;
  const handlers = window.__cooperMediaHandlers || Object.create(null);

  const pickArt = (list) => {
    if (!Array.isArray(list) || !list.length) return null;
    let best = null;
    let bestScore = -1;
    for (const item of list) {
      if (!item || typeof item.src !== 'string' || !item.src.trim()) continue;
      let w = 0;
      if (typeof item.sizes === 'string') {
        const m = /(\\d+)x(\\d+)/i.exec(item.sizes);
        if (m) w = Math.max(+m[1], +m[2]);
      }
      const s = w === 0 ? 100 : w >= 160 && w <= 512 ? 1000 + w : w > 512 ? 900 - Math.min(400, (w - 512) / 10) : w;
      if (s > bestScore) {
        bestScore = s;
        best = item.src.trim();
      }
    }
    if (!best) return null;
    try { return new URL(best, location.href).href; } catch { return best; }
  };

  let artwork = md ? pickArt(md.artwork) : null;
  let bestVideo = null;
  let bestVideoScore = -1;
  for (const el of mediaEls) {
    if (el.tagName !== 'VIDEO' || el.videoWidth <= 0 || el.videoHeight <= 0) continue;
    const sc = scoreEl(el);
    if (sc > bestVideoScore) {
      bestVideoScore = sc;
      bestVideo = el;
    }
  }
  const hasVideo = !!bestVideo;
  const videoWidth = bestVideo ? bestVideo.videoWidth : 0;
  const videoHeight = bestVideo ? bestVideo.videoHeight : 0;
  const vDur = bestVideo ? bestVideo.duration : 0;
  const vPlaying = !!(bestVideo && !bestVideo.paused && !bestVideo.ended && bestVideo.readyState >= 2);
  const vUnmuted = !!(bestVideo && !bestVideo.muted && bestVideo.volume > 0);
  const isShortVideo = !!(bestVideo && Number.isFinite(vDur) && vDur > 0 && vDur < 5 && bestVideo.loop);
  const unmutedVideoPlaying = !!(vPlaying && vUnmuted && videoWidth >= 160 && videoHeight >= 90 && !isShortVideo);

  const isYouTubeHost = /(?:^|\\.)youtube\\.com$|^youtu\\.be$/i.test(location.hostname || '');
  if (!artwork && !isYouTubeHost && primary && primary.tagName === 'VIDEO' && primary.videoWidth > 0 && primary.videoHeight > 0 && primary.readyState >= 2) {
    try {
      const thumbKey = (primary.currentSrc || primary.src || '') + '|' + primary.videoWidth + 'x' + primary.videoHeight;
      if (primary.__cooperThumbKey === thumbKey && primary.__cooperThumbUrl) {
        artwork = primary.__cooperThumbUrl;
      } else {
        const w = 160;
        const h = Math.max(60, Math.min(160, Math.round((primary.videoHeight / primary.videoWidth) * w)));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(primary, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
          if (dataUrl && dataUrl.length > 200) {
            primary.__cooperThumbKey = thumbKey;
            primary.__cooperThumbUrl = dataUrl;
            artwork = dataUrl;
          }
        }
      }
    } catch {}
  }

  if (!artwork && primary && primary.tagName === 'VIDEO' && primary.poster) {
    try { artwork = new URL(primary.poster, location.href).href; } catch { artwork = primary.poster; }
  }

  if (!artwork && (anyPlaying || (md && md.title))) {
    const metaImg = document.querySelector('meta[property="og:image"], meta[name="twitter:image"]');
    const content = metaImg && metaImg.getAttribute('content');
    if (content) {
      try { artwork = new URL(content, location.href).href; } catch { artwork = content; }
    }
  }

  const msPlaying = !youtubeBrowse && !isolated && ms && ms.playbackState === 'playing';
  const playing = anyPlaying || msPlaying;
  const sessionOnly = !!(msPlaying && !anyPlaying && primary && primary.readyState >= 1);
  const ended = !!(primary && primary.ended && !anyPlaying);
  const unmutedPlaying = anyUnmutedPlaying || (msPlaying && !anyPlaying);
  const rawDur = primary ? primary.duration : 0;
  const duration = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 0;
  const currentTime = primary && Number.isFinite(primary.currentTime) ? primary.currentTime : 0;
  const playbackRate = primary && Number.isFinite(primary.playbackRate) && primary.playbackRate > 0 ? primary.playbackRate : 1;
  const isShortClip = !!(primary && Number.isFinite(rawDur) && rawDur > 0 && rawDur < 3 && !(md && md.title));
  const hasMedia = !!primary && (playing || primary.readyState >= 1) || !!(md && md.title);

  return {
    hasMedia,
    playing,
    unmutedPlaying,
    sessionOnly,
    ended,
    hasVideo,
    title: md && typeof md.title === 'string' && md.title.trim() ? md.title.trim() : null,
    artist: md && typeof md.artist === 'string' && md.artist.trim() ? md.artist.trim() : null,
    album: md && typeof md.album === 'string' && md.album.trim() ? md.album.trim() : null,
    artwork,
    currentTime,
    duration,
    playbackRate,
    canPrevious: typeof handlers.previoustrack === 'function' || hasVisibleControl(PREV_SELS),
    canNext: typeof handlers.nexttrack === 'function' || hasVisibleControl(NEXT_SELS),
    hasMediaSession: !!(md && md.title),
    isShortClip,
    videoWidth,
    videoHeight,
    unmutedVideoPlaying,
    isShortVideo
  };
})()`

function buildControlJs(action: 'toggle' | 'pause' | 'prev' | 'next' | 'seek', value?: number, pip = false): string {
  const arg = JSON.stringify({ action, value: typeof value === 'number' && Number.isFinite(value) ? value : null })
  const direct = pip && (action === 'toggle' || action === 'seek') ? `
    ${PIP_VIDEO_JS}
    if (isolated) {
      if (cmd.action === 'toggle') {
        if (isolated.paused || isolated.ended) isolated.play().catch(() => {});
        else isolated.pause();
      } else if (cmd.value !== null && Number.isFinite(isolated.duration)) {
        isolated.currentTime = Math.max(0, Math.min(isolated.duration, cmd.value));
      }
      return { playing: !isolated.paused && !isolated.ended, currentTime: isolated.currentTime };
    }
  ` : ''
  return `((cmd) => {
    ${direct}
    const PREV_SELS = [
      '.ytp-prev-button',
      'ytmusic-player-bar .previous-button',
      'button[data-testid="control-button-skip-back"]',
      '.skipControl__previous',
      '.prevbutton'
    ];
    const NEXT_SELS = [
      '.ytp-next-button',
      'ytmusic-player-bar .next-button',
      'button[data-testid="control-button-skip-forward"]',
      '.skipControl__next',
      '.nextbutton'
    ];
    const PLAY_SELS = [
      '.ytp-play-button',
      'ytmusic-player-bar #play-pause-button',
      'button[data-testid="control-button-playpause"]',
      '.playControl'
    ];
    const findVisible = (sels) => {
      for (const s of sels) {
        const el = document.querySelector(s);
        if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return el;
      }
      return null;
    };
    const collectMedia = (root, depth, out) => {
      if (!root || depth > 4) return;
      try {
        for (const el of root.querySelectorAll('video, audio')) out.push(el);
        for (const node of root.querySelectorAll('*')) {
          if (node.shadowRoot) collectMedia(node.shadowRoot, depth + 1, out);
        }
      } catch {}
    };
    const candidates = [];
    collectMedia(document, 0, candidates);
    ${FILTER_PREVIEWS_JS}
    const playingEls = mediaEls.filter(isPlayingEl);
    const primary = playingEls[0] || mediaEls.find((el) => el.readyState >= 1 && (el.currentTime > 0 || el.duration > 0)) || mediaEls[0] || null;
    const handlers = window.__cooperMediaHandlers || Object.create(null);
    if (youtubeBrowse && !primary) return false;
    const ms = youtubeBrowse ? null : navigator.mediaSession;

    if (cmd.action === 'pause') {
      const isPlaying = playingEls.length > 0 || (ms && ms.playbackState === 'playing');
      if (!isPlaying) return true;
      if (typeof handlers.pause === 'function') {
        try { handlers.pause({ action: 'pause' }); } catch {}
      }
      for (const el of playingEls) {
        if (!el.paused) {
          try { el.pause(); } catch {}
        }
      }
      if (playingEls.length === 0 && typeof handlers.pause !== 'function') {
        const btn = findVisible(PLAY_SELS);
        if (btn) btn.click();
      }
      return true;
    }

    if (cmd.action === 'toggle') {
      // 0 means the row shows Play, so a site still claiming to play is wrong.
      const isPlaying = playingEls.length > 0 || (cmd.value !== 0 && ms && ms.playbackState === 'playing');
      if (isPlaying) {
        if (typeof handlers.pause === 'function') {
          try { handlers.pause({ action: 'pause' }); } catch {}
        }
        // Ensure every playing HTML media element actually pauses (in case handler was a no-op or absent).
        for (const el of playingEls) {
          if (!el.paused) {
            try { el.pause(); } catch {}
          }
        }
        if (playingEls.length === 0 && typeof handlers.pause !== 'function') {
          const btn = findVisible(PLAY_SELS);
          if (btn) btn.click();
        }
        return true;
      } else {
        if (typeof handlers.play === 'function') {
          try { handlers.play({ action: 'play' }); } catch {}
        }
        if (primary && primary.paused) {
          try { void primary.play(); } catch {}
        } else if (!primary && typeof handlers.play !== 'function') {
          const btn = findVisible(PLAY_SELS);
          if (btn) btn.click();
        }
        return true;
      }
    }

    if (cmd.action === 'prev') {
      if (typeof handlers.previoustrack === 'function') {
        try { handlers.previoustrack({ action: 'previoustrack' }); return true; } catch {}
      }
      const btn = findVisible(PREV_SELS);
      if (btn) { btn.click(); return true; }
      if (primary && Number.isFinite(primary.duration) && primary.duration > 0) {
        primary.currentTime = Math.max(0, primary.currentTime - 10);
        return true;
      }
      return false;
    }

    if (cmd.action === 'next') {
      if (typeof handlers.nexttrack === 'function') {
        try { handlers.nexttrack({ action: 'nexttrack' }); return true; } catch {}
      }
      const btn = findVisible(NEXT_SELS);
      if (btn) { btn.click(); return true; }
      if (primary && Number.isFinite(primary.duration) && primary.duration > 0) {
        primary.currentTime = Math.min(primary.duration, primary.currentTime + 10);
        return true;
      }
      return false;
    }

    if (cmd.action === 'seek' && typeof cmd.value === 'number') {
      const target = Math.max(0, cmd.value);
      if (typeof handlers.seekto === 'function') {
        try { handlers.seekto({ action: 'seekto', seekTime: target, fastSeek: false }); } catch {}
      }
      if (primary && Number.isFinite(primary.duration) && primary.duration > 0) {
        primary.currentTime = Math.max(0, Math.min(primary.duration, target));
        return true;
      }
      return typeof handlers.seekto === 'function';
    }

    return false;
  })(${arg})`
}

/** Decide whether a freshly probed tab should appear in the sidebar media player. */
export function shouldTrackMedia(
  probe: RawProbeResult,
  opts: { audible: boolean; alreadyTracked: boolean }
): boolean {
  if (probe.isShortClip) return false
  if (opts.alreadyTracked) return probe.hasMedia || opts.audible
  if (!probe.hasMedia) return opts.audible
  // Lingering tab audio must never surface a paused player.
  return probe.playing && (probe.hasMediaSession || probe.unmutedPlaying || opts.audible)
}

export class MediaTracker {
  private sessions = new Map<string, TrackedMedia>()
  private pipCommands = new WeakMap<WebContents, number>()
  private probing = new Map<string, symbol>()
  /** Pauses reported while a probe was already reading the page. */
  private missedPause = new Set<string>()
  private audioSince = new Map<string, number>()
  private lastProbe = new Map<string, { at: number; hint?: 'playing' | 'paused' }>()
  private followupTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private pollTimer: ReturnType<typeof setInterval> | null = null
  private onChanged: () => void

  constructor(onChanged: () => void) {
    this.onChanged = onChanged
  }

  /** True if this tab currently has an active (non-dismissed) or playing media session. */
  isActive(kind: MediaSourceKind, targetId: string): boolean {
    const s = this.sessions.get(mediaKey(kind, targetId))
    return !!s && (!s.dismissed || s.playing)
  }

  /** True only while this tab is actively playing media (not paused). */
  isPlaying(kind: MediaSourceKind, targetId: string): boolean {
    const s = this.sessions.get(mediaKey(kind, targetId))
    return !!s && s.playing
  }

  /** Playing with its sound on, including through quiet passages. */
  hasSound(kind: MediaSourceKind, targetId: string): boolean {
    const s = this.getSession(kind, targetId)
    return !!s && s.playing && s.sound && s.heard
  }

  getSession(kind: MediaSourceKind, targetId: string): TrackedMedia | undefined {
    const s = this.sessions.get(mediaKey(kind, targetId))
    if (!s || s.wc.isDestroyed()) return undefined
    return s
  }

  /** Returns the most recently played video session (preferring actively playing ones). */
  findBestVideoSession(): TrackedMedia | null {
    let best: TrackedMedia | null = null
    for (const s of this.sessions.values()) {
      if (s.wc.isDestroyed() || !s.hasVideo) continue
      if (!best) {
        best = s
        continue
      }
      if (s.playing !== best.playing) {
        if (s.playing) best = s
      } else if (s.lastPlayedAt > best.lastPlayedAt) {
        best = s
      }
    }
    return best
  }

  onAudioState(kind: MediaSourceKind, targetId: string, wc: WebContents, audible: boolean): void {
    // Sound is a reason to inspect the page, not proof of playback.
    if (audible) this.onMediaStarted(kind, targetId, wc)
    else {
      this.audioSince.delete(mediaKey(kind, targetId))
      this.onMediaPaused(kind, targetId, wc)
    }
  }

  onMediaStarted(kind: MediaSourceKind, targetId: string, wc: WebContents): void {
    this.triggerProbe(kind, targetId, wc, 'playing')
    this.scheduleFollowup(kind, targetId, wc, 450)
  }

  onMediaPaused(kind: MediaSourceKind, targetId: string, wc: WebContents): void {
    const key = mediaKey(kind, targetId)
    if (!this.sessions.has(key)) return
    this.triggerProbe(kind, targetId, wc, 'paused')
  }

  onMediaEvent(kind: MediaSourceKind, targetId: string, wc: WebContents, eventType?: string): void {
    const key = mediaKey(kind, targetId)
    if (eventType === 'play') {
      this.triggerProbe(kind, targetId, wc, 'playing')
      this.scheduleFollowup(kind, targetId, wc, 450)
      return
    }
    if (eventType === 'pause' || eventType === 'ended') {
      if (this.sessions.has(key)) this.triggerProbe(kind, targetId, wc, 'paused')
      return
    }
    if (this.sessions.has(key) || eventType === 'loadedmetadata') {
      this.triggerProbe(kind, targetId, wc)
    }
  }

  private triggerProbe(
    kind: MediaSourceKind,
    targetId: string,
    wc: WebContents,
    hint?: 'playing' | 'paused'
  ): void {
    const key = mediaKey(kind, targetId)
    if (this.probing.has(key)) {
      if (hint === 'paused') this.missedPause.add(key)
      return
    }
    const prev = this.lastProbe.get(key)
    const now = Date.now()
    if (prev && now - prev.at < 150 && (hint === undefined || prev.hint === hint)) return
    this.lastProbe.set(key, { at: now, hint })
    void this.probe(kind, targetId, wc, hint)
  }

  private scheduleFollowup(kind: MediaSourceKind, targetId: string, wc: WebContents, delayMs: number): void {
    const key = mediaKey(kind, targetId)
    const existing = this.followupTimers.get(key)
    if (existing) clearTimeout(existing)
    const timer = setTimeout(() => {
      if (this.followupTimers.get(key) === timer) this.followupTimers.delete(key)
      if (!wc.isDestroyed()) void this.probe(kind, targetId, wc)
    }, delayMs)
    this.followupTimers.set(key, timer)
  }

  private clearKeyTimers(key: string): void {
    const timer = this.followupTimers.get(key)
    if (timer) {
      clearTimeout(timer)
      this.followupTimers.delete(key)
    }
    this.lastProbe.delete(key)
    this.audioSince.delete(key)
    this.probing.delete(key)
    this.missedPause.delete(key)
  }

  /** Clear media state when a tab navigates to a new document. */
  onNavigated(kind: MediaSourceKind, targetId: string): void {
    this.remove(kind, targetId)
  }

  /** Transfer media state when a path node's WebContents is rekeyed to another node. */
  rekeyNode(fromId: string, toId: string): void {
    const fromKey = mediaKey('node', fromId)
    this.clearKeyTimers(fromKey)
    const entry = this.sessions.get(fromKey)
    if (!entry) return
    const toKey = mediaKey('node', toId)
    this.sessions.delete(fromKey)
    entry.key = toKey
    entry.targetId = toId
    this.sessions.set(toKey, entry)
    this.onChanged()
  }

  remove(kind: MediaSourceKind, targetId: string): void {
    const key = mediaKey(kind, targetId)
    this.clearKeyTimers(key)
    if (!this.sessions.delete(key)) return
    this.syncPollTimer()
    this.onChanged()
  }

  dismiss(kind: MediaSourceKind, targetId: string): void {
    const key = mediaKey(kind, targetId)
    const entry = this.sessions.get(key)
    if (!entry) return
    // A paused player can resume in the background before its tab is visited.
    entry.dismissed = true
    this.syncPollTimer()
    this.onChanged()
  }

  async control(
    kind: MediaSourceKind,
    targetId: string,
    wc: WebContents,
    action: Exclude<MediaControlAction, 'mute' | 'focus' | 'dismiss' | 'float'> | 'pause',
    value?: number,
    // undefined uses ordinary media routing, null selects the main PiP frame.
    pipFrameId?: number | null
  ): Promise<void> {
    if (wc.isDestroyed()) return
    const key = mediaKey(kind, targetId)
    const entry = this.sessions.get(key)
    const direct = pipFrameId !== undefined && (action === 'toggle' || action === 'seek')
    const frame = this.resolveTargetFrame(wc, direct ? pipFrameId : entry?.frameTreeNodeId ?? null)
    const resume = entry ? !entry.playing : undefined
    const js = buildControlJs(action, action === 'toggle' && resume !== undefined ? Number(!resume) : value, direct)
    const command = (this.pipCommands.get(wc) ?? 0) + 1
    if (direct) this.pipCommands.set(wc, command)
    try {
      const ok = (await frame.executeJavaScript(js, true)) as boolean | { playing: boolean; currentTime: number }
      if (direct && (this.pipCommands.get(wc) !== command || wc.isDestroyed())) return
      if (direct && ok && typeof ok === 'object' && typeof ok.playing === 'boolean' && Number.isFinite(ok.currentTime)) {
        const current = this.sessions.get(key)
        if (current) {
          current.playing = ok.playing
          current.currentTime = ok.currentTime
          current.updatedAt = Date.now()
          if (current.playing) current.lastPlayedAt = current.updatedAt
          this.syncPollTimer()
          this.onChanged()
        }
        // Reconcile rejected playback and site corrections once per burst.
        this.scheduleFollowup(kind, targetId, wc, 120)
        return
      }
      if (!ok && frame === wc.mainFrame) {
        // Fallback: try subframes (e.g. embedded YouTube/Vimeo player).
        for (const sub of this.subframes(wc)) {
          try {
            if (await sub.executeJavaScript(js, true)) {
              if (entry) entry.frameTreeNodeId = sub.frameTreeNodeId
              break
            }
          } catch {
            /* frame gone */
          }
        }
      }
    } catch {
      /* page navigating or destroyed */
    }
    if (direct && (this.pipCommands.get(wc) !== command || wc.isDestroyed())) return
    // Optimistically update seek / toggle / pause so controls feel instantaneous, then re-probe.
    // A probe may have replaced the entry while the page was responding.
    const current = this.sessions.get(key)
    if (current) {
      const now = Date.now()
      if (action === 'pause' || (action === 'toggle' && resume !== undefined)) {
        const playing = action === 'toggle' && !!resume
        if (current.playing !== playing) {
          if (current.playing) {
            const elapsed = Math.max(0, (now - current.updatedAt) / 1000) * (current.playbackRate || 1)
            current.currentTime = Math.min(current.duration || Infinity, current.currentTime + elapsed)
          } else current.lastPlayedAt = now
          current.playing = playing
          current.updatedAt = now
          this.syncPollTimer()
          this.onChanged()
        }
      } else if (action === 'seek' && typeof value === 'number' && Number.isFinite(value)) {
        current.currentTime = Math.max(0, current.duration ? Math.min(current.duration, value) : value)
        current.updatedAt = now
        this.onChanged()
      }
    }
    setTimeout(() => !wc.isDestroyed() && void this.probe(kind, targetId, wc), 120)
    setTimeout(() => !wc.isDestroyed() && void this.probe(kind, targetId, wc), 500)
  }

  list(
    resolve: (kind: MediaSourceKind, targetId: string) => MediaTabContext | null,
    isFloating?: (kind: MediaSourceKind, targetId: string) => boolean
  ): MediaSessionInfo[] {
    const out: MediaSessionInfo[] = []
    for (const entry of this.sessions.values()) {
      if (entry.wc.isDestroyed()) {
        this.sessions.delete(entry.key)
        continue
      }
      const tab = resolve(entry.kind, entry.targetId)
      if (!tab) {
        this.sessions.delete(entry.key)
        continue
      }
      if (tab.isActiveTab) {
        // The user is here: forget Hide, and note whether anything will still be playing when they leave.
        entry.dismissed = false
        entry.quiet = !(entry.playing && entry.sound)
      }
      if (entry.dismissed) continue
      const floating = isFloating ? isFloating(entry.kind, entry.targetId) : false
      const finished = entry.endedAt !== null && Date.now() - entry.endedAt >= ENDED_GRACE_MS
      if ((!entry.heard || entry.quiet || finished) && !tab.isActiveTab && !floating) continue
      const title = entry.title || cleanFallbackTitle(tab.title, tab.url)
      const subtitle = entry.artist || entry.album || siteLabel(tab.url) || ''
      const artwork = sanitizeUiImageUrl(entry.artwork) || youtubeThumbnail(tab.url)
      out.push({
        id: entry.key,
        kind: entry.kind,
        targetId: entry.targetId,
        spaceId: tab.spaceId,
        isActiveTab: tab.isActiveTab,
        floating,
        title,
        subtitle,
        artwork,
        favicon: tab.favicon,
        url: tab.url,
        playing: entry.playing,
        muted: tab.muted,
        hasVideo: entry.hasVideo,
        currentTime: entry.currentTime,
        duration: entry.duration,
        playbackRate: entry.playbackRate,
        updatedAt: entry.updatedAt,
        canPrevious: entry.canPrevious,
        canNext: entry.canNext,
        lastPlayedAt: entry.lastPlayedAt
      })
    }
    // Newest first, and never reordered by play or pause, so a row can't move from under the pointer.
    return out.reverse()
  }

  dispose(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
    for (const timer of this.followupTimers.values()) clearTimeout(timer)
    this.followupTimers.clear()
    this.lastProbe.clear()
    this.audioSince.clear()
    this.probing.clear()
    this.missedPause.clear()
    this.sessions.clear()
  }

  /** Refresh the sidebar once a finished row's wait is over. */
  private expireEnded(wc: WebContents, endedAt: number): void {
    setTimeout(() => {
      if ([...this.sessions.values()].some((s) => s.wc === wc && s.endedAt === endedAt)) this.onChanged()
    }, ENDED_GRACE_MS + 50) // Timers can fire a touch early, and nothing would check again.
  }

  private subframes(wc: WebContents): WebFrameMain[] {
    try {
      const main = wc.mainFrame
      return main.framesInSubtree.filter((f) => f !== main && !f.isDestroyed()).slice(0, 12)
    } catch {
      return []
    }
  }

  private resolveTargetFrame(wc: WebContents, frameTreeNodeId: number | null): WebFrameMain {
    if (frameTreeNodeId !== null) {
      try {
        const hit = wc.mainFrame.framesInSubtree.find((f) => f.frameTreeNodeId === frameTreeNodeId && !f.isDestroyed())
        if (hit) return hit
      } catch {
        /* ignore */
      }
    }
    return wc.mainFrame
  }

  private async probeFrame(frame: WebFrameMain): Promise<RawProbeResult | null> {
    if (frame.isDestroyed()) return null
    try {
      const res = (await frame.executeJavaScript(PROBE_MEDIA_JS, false)) as RawProbeResult | null
      return res && typeof res === 'object' ? res : null
    } catch {
      return null
    }
  }

  async probe(
    kind: MediaSourceKind,
    targetId: string,
    wc: WebContents,
    hint?: 'playing' | 'paused'
  ): Promise<void> {
    if (wc.isDestroyed()) return
    const key = mediaKey(kind, targetId)
    if (this.probing.has(key)) return
    const token = Symbol()
    this.probing.set(key, token)
    const command = this.pipCommands.get(wc)
    try {
      const existing = this.sessions.get(key)
      // Browsing previews can emit audio events and play inside child frames.
      // Only the main document can confirm a real YouTube miniplayer.
      const youtubeBrowse = YOUTUBE_BROWSE.test(wc.getURL())
      const audible = !youtubeBrowse && wc.isCurrentlyAudible()
      let chosenFrameId: number | null = youtubeBrowse ? null : existing?.frameTreeNodeId ?? null
      let result: RawProbeResult | null = null

      // If we previously found media in a subframe, check it first.
      if (chosenFrameId !== null) {
        const sub = this.resolveTargetFrame(wc, chosenFrameId)
        if (sub !== wc.mainFrame) {
          result = await this.probeFrame(sub)
          if (!result || (!result.hasMedia && !result.playing)) {
            chosenFrameId = null
            result = null
          }
        } else {
          chosenFrameId = null
        }
      }

      if (!result) {
        result = await this.probeFrame(wc.mainFrame)
      }

      // If main frame has no playing media, check subframes when audio/playback is active.
      if (!youtubeBrowse && (!result || (!result.hasMedia && !result.playing)) && (audible || hint === 'playing' || existing)) {
        for (const sub of this.subframes(wc)) {
          const subRes = await this.probeFrame(sub)
          if (subRes && (subRes.playing || subRes.hasMedia)) {
            result = subRes
            chosenFrameId = sub.frameTreeNodeId
            break
          }
        }
      }

      if (wc.isDestroyed() || this.probing.get(key) !== token || command !== this.pipCommands.get(wc)) return
      if (!result) {
        if (existing && !audible) {
          this.sessions.delete(key)
          this.syncPollTimer()
          this.onChanged()
        }
        return
      }

      // Web Audio and detached audio elements can be notification sounds.
      // Give metadata a chance to arrive, and outwait Chromium's audible tail.
      const stillAudible = audible && wc.isCurrentlyAudible()
      const now = Date.now()
      // Some sites leave their session "playing" after the element stops. Believe it only
      // while the tab makes sound, or when Cooper has muted the tab and can't tell.
      if (result.sessionOnly && !audible && !wc.isAudioMuted()) {
        result = { ...result, playing: false, unmutedPlaying: false }
      }
      if (!existing && stillAudible && !result.hasMedia && !result.isShortClip) {
        const since = this.audioSince.get(key) ?? now
        const remaining = 3000 - (now - since)
        if (remaining > 0) {
          this.audioSince.set(key, since)
          // Preserve the earlier metadata check scheduled on play.
          if (!this.followupTimers.has(key)) this.scheduleFollowup(kind, targetId, wc, remaining)
          return
        }
      }
      this.audioSince.delete(key)
      const keep = shouldTrackMedia(result, { audible: stillAudible, alreadyTracked: !!existing })
      if (!keep) {
        if (existing) {
          this.sessions.delete(key)
          this.syncPollTimer()
          this.onChanged()
        }
        return
      }

      // When HTML media or MediaSession is present, trust its real playback state:
      // Chromium keeps `isCurrentlyAudible()` true for ~1.5s after pausing to prevent flicker.
      const playing = result.hasMedia ? result.playing : stillAudible
      const prevPlaying = existing?.playing ?? false
      const sound = playing && (result.unmutedPlaying || stillAudible)
      const endedAt = result.ended && !playing ? (existing?.endedAt ?? now) : null
      const next: TrackedMedia = {
        key,
        kind,
        targetId,
        wc,
        frameTreeNodeId: chosenFrameId,
        title: result.title,
        artist: result.artist,
        album: result.album,
        artwork: sanitizeUiImageUrl(result.artwork),
        playing,
        hasVideo: result.hasVideo,
        videoWidth: result.videoWidth ?? 0,
        videoHeight: result.videoHeight ?? 0,
        unmutedVideoPlaying: result.unmutedVideoPlaying ?? (result.hasVideo && result.unmutedPlaying),
        isShortVideo: result.isShortVideo ?? false,
        currentTime: result.currentTime,
        duration: result.duration,
        playbackRate: result.playbackRate,
        updatedAt: now,
        canPrevious: result.canPrevious,
        canNext: result.canNext,
        lastPlayedAt: playing && !prevPlaying ? now : (existing?.lastPlayedAt ?? now),
        sound,
        heard: existing?.heard || (playing && stillAudible),
        quiet: sound ? false : (existing?.quiet ?? true),
        endedAt,
        dismissed: existing?.dismissed ?? false
      }

      const expectedTime =
        existing && existing.playing && next.playing
          ? existing.currentTime + Math.max(0, (now - existing.updatedAt) / 1000) * (existing.playbackRate || 1)
          : existing?.currentTime ?? 0

      const meaningfulChange =
        !existing ||
        existing.playing !== next.playing ||
        existing.sound !== next.sound ||
        existing.heard !== next.heard ||
        existing.endedAt !== next.endedAt ||
        existing.title !== next.title ||
        existing.artist !== next.artist ||
        existing.album !== next.album ||
        existing.artwork !== next.artwork ||
        existing.hasVideo !== next.hasVideo ||
        existing.canPrevious !== next.canPrevious ||
        existing.canNext !== next.canNext ||
        existing.dismissed !== next.dismissed ||
        existing.playbackRate !== next.playbackRate ||
        Math.abs(existing.duration - next.duration) >= 1 ||
        Math.abs(expectedTime - next.currentTime) >= 1.5

      this.sessions.set(key, next)
      if (endedAt !== null && existing?.endedAt !== endedAt) this.expireEnded(wc, endedAt)
      this.syncPollTimer()
      if (meaningfulChange) this.onChanged()
    } finally {
      if (this.probing.get(key) === token) {
        this.probing.delete(key)
        if (this.missedPause.delete(key)) void this.probe(kind, targetId, wc, 'paused')
      }
    }
  }

  private syncPollTimer(): void {
    const anyPlaying = [...this.sessions.values()].some((s) => s.playing && !s.dismissed)
    if (anyPlaying && !this.pollTimer) {
      this.pollTimer = setInterval(() => {
        for (const s of [...this.sessions.values()]) {
          if (s.wc.isDestroyed()) {
            this.sessions.delete(s.key)
            continue
          }
          if (s.playing) void this.probe(s.kind, s.targetId, s.wc)
        }
        this.syncPollTimer()
      }, 3000)
    } else if (!anyPlaying && this.pollTimer) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
  }
}
