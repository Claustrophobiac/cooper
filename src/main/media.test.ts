import { describe, expect, it, vi } from 'vitest'
import type { WebContents } from 'electron'
import {
  MediaTracker,
  cleanFallbackTitle,
  shouldTrackMedia,
  youtubeThumbnail,
  type RawProbeResult
} from './media'

function baseProbe(overrides: Partial<RawProbeResult> = {}): RawProbeResult {
  return {
    hasMedia: false,
    playing: false,
    unmutedPlaying: false,
    hasVideo: false,
    title: null,
    artist: null,
    album: null,
    artwork: null,
    currentTime: 0,
    duration: 0,
    playbackRate: 1,
    canPrevious: false,
    canNext: false,
    hasMediaSession: false,
    isShortClip: false,
    ...overrides
  }
}

function mockWebContents(probeResult: RawProbeResult | null, audible = false, url = 'https://example.com/'): WebContents {
  const mainFrame = {
    frameTreeNodeId: 1,
    isDestroyed: () => false,
    executeJavaScript: vi.fn(async () => probeResult),
    framesInSubtree: [] as unknown[]
  }
  mainFrame.framesInSubtree = [mainFrame]
  return {
    isDestroyed: () => false,
    getURL: () => url,
    isCurrentlyAudible: () => audible,
    isAudioMuted: () => false,
    mainFrame
  } as unknown as WebContents
}

describe('youtubeThumbnail', () => {
  it('extracts thumbnails for watch, shorts, live, embed, music, and youtu.be URLs', () => {
    expect(youtubeThumbnail('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
    )
    expect(youtubeThumbnail('https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123')).toBe(
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
    )
    expect(youtubeThumbnail('https://youtu.be/dQw4w9WgXcQ?t=12')).toBe(
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
    )
    expect(youtubeThumbnail('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe(
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
    )
    expect(youtubeThumbnail('https://www.youtube.com/live/dQw4w9WgXcQ')).toBe(
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
    )
    expect(youtubeThumbnail('https://www.youtube.com/embed/dQw4w9WgXcQ')).toBe(
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
    )
  })

  it('returns null for non-YouTube or invalid video IDs', () => {
    expect(youtubeThumbnail('https://open.spotify.com/track/12345678901')).toBeNull()
    expect(youtubeThumbnail('https://www.youtube.com/watch?v=short')).toBeNull()
    expect(youtubeThumbnail('not a url')).toBeNull()
  })
})

describe('cleanFallbackTitle', () => {
  it('strips unread counters, play glyphs, and trailing site names', () => {
    expect(cleanFallbackTitle('(2) Lofi Hip Hop Radio - YouTube', 'https://www.youtube.com/watch?v=12345678901')).toBe(
      'Lofi Hip Hop Radio'
    )
    expect(cleanFallbackTitle('▶ Midnight City · Spotify', 'https://open.spotify.com')).toBe('Midnight City')
    expect(cleanFallbackTitle('', 'https://vimeo.com/123')).toBe('vimeo.com')
  })
})

describe('shouldTrackMedia', () => {
  it('ignores muted autoplay background videos and short notification clips', () => {
    expect(
      shouldTrackMedia(baseProbe({ hasMedia: true, playing: true, unmutedPlaying: false, hasVideo: true }), {
        audible: false,
        alreadyTracked: false
      })
    ).toBe(false)

    expect(
      shouldTrackMedia(baseProbe({ hasMedia: true, playing: true, unmutedPlaying: true, isShortClip: true }), {
        audible: false,
        alreadyTracked: false
      })
    ).toBe(false)
  })

  it('tracks audible tabs, unmuted playing media, and paused tabs once already tracked', () => {
    expect(shouldTrackMedia(baseProbe({ hasMedia: true, playing: true, unmutedPlaying: true }), { audible: false, alreadyTracked: false })).toBe(true)
    expect(shouldTrackMedia(baseProbe(), { audible: true, alreadyTracked: false })).toBe(true)
    expect(shouldTrackMedia(baseProbe({ hasMedia: true, playing: false }), { audible: false, alreadyTracked: true })).toBe(true)
    expect(shouldTrackMedia(baseProbe({ hasMedia: false, playing: false }), { audible: false, alreadyTracked: true })).toBe(false)
  })
})

describe('MediaTracker', () => {
  it.each([
    ['short clip', baseProbe({ hasMedia: true, playing: true, unmutedPlaying: true, duration: 0.6, isShortClip: true })],
    ['audio without a player', baseProbe()],
    ['paused player', baseProbe({ hasMedia: true, duration: 60 })]
  ] as const)('never publishes a WhatsApp ping (%s)', async (_, result) => {
    vi.useFakeTimers()
    const changed = vi.fn()
    const tracker = new MediaTracker(changed)
    const wc = mockWebContents(result, true, 'https://web.whatsapp.com/')
    try {
      tracker.onAudioState('pin', 'chat', wc, true)
      expect.soft(changed).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(2000)
      expect.soft(tracker.getSession('pin', 'chat')).toBeUndefined()
      vi.spyOn(wc, 'isCurrentlyAudible').mockReturnValue(false)
      tracker.onAudioState('pin', 'chat', wc, false)
      await vi.advanceTimersByTimeAsync(4000)
      expect(changed).not.toHaveBeenCalled()
    } finally {
      tracker.dispose()
      vi.useRealTimers()
    }
  })

  it('admits sustained audio and picks up voice note metadata on the early recheck', async () => {
    vi.useFakeTimers()
    const tracker = new MediaTracker(() => {})
    const wc = mockWebContents(baseProbe(), true, 'https://web.whatsapp.com/')
    const stream = mockWebContents(baseProbe(), true)
    try {
      tracker.onAudioState('pin', 'chat', wc, true)
      tracker.onAudioState('node', 'radio', stream, true)
      await vi.advanceTimersByTimeAsync(0)
      vi.mocked(wc.mainFrame.executeJavaScript).mockResolvedValue(baseProbe({
        hasMedia: true, playing: true, unmutedPlaying: true, duration: 42
      }))
      await vi.advanceTimersByTimeAsync(450)
      expect(tracker.getSession('pin', 'chat')).toMatchObject({ playing: true, duration: 42 })
      await vi.advanceTimersByTimeAsync(2549)
      expect(tracker.getSession('node', 'radio')).toBeUndefined()
      await vi.advanceTimersByTimeAsync(1)
      expect(tracker.getSession('node', 'radio')?.playing).toBe(true)
      await tracker.probe('pin', 'chat', wc)
      expect(tracker.getSession('pin', 'chat')!.lastPlayedAt)
        .toBeLessThan(tracker.getSession('node', 'radio')!.lastPlayedAt)
    } finally {
      tracker.dispose()
      vi.useRealTimers()
    }
  })

  it('discards a late playback result after navigation', async () => {
    const tracker = new MediaTracker(() => {})
    const wc = mockWebContents(baseProbe({ hasMedia: true, playing: true, duration: 80 }), true)
    try {
      const pending = tracker.probe('node', 'tab', wc)
      tracker.onNavigated('node', 'tab')
      await pending
      expect(tracker.getSession('node', 'tab')).toBeUndefined()
    } finally {
      tracker.dispose()
    }
  })

  it('tracks, rekeys, dismisses, and keeps a hidden session hidden until its tab is visited', async () => {
    const onChanged = vi.fn()
    const tracker = new MediaTracker(onChanged)
    let currentProbe = baseProbe({
      hasMedia: true,
      playing: true,
      unmutedPlaying: true,
      hasVideo: true,
      title: 'Track One',
      artist: 'Artist A',
      artwork: 'https://img.example.com/1.jpg',
      duration: 200,
      currentTime: 12,
      canNext: true,
      hasMediaSession: true
    })
    const wc = mockWebContents(currentProbe, true)
    ;(wc.mainFrame.executeJavaScript as ReturnType<typeof vi.fn>).mockImplementation(async () => currentProbe)

    await tracker.probe('node', 'n1', wc, 'playing')
    let visiting = false
    const resolve = () => ({
      spaceId: 's1',
      title: 'Fallback',
      favicon: 'https://example.com/fav.ico',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      muted: false,
      isActiveTab: visiting
    })

    let list = tracker.list(resolve)
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({
      id: 'node:n1',
      title: 'Track One',
      subtitle: 'Artist A',
      playing: true,
      hasVideo: true,
      canNext: true
    })

    // Rekey preserves session under new nodeId.
    tracker.rekeyNode('n1', 'n2')
    list = tracker.list(resolve)
    expect(list[0].id).toBe('node:n2')
    expect(list[0].targetId).toBe('n2')

    // Dismiss hides the playing session for the same track.
    const control = vi.spyOn(tracker, 'control')
    tracker.dismiss('node', 'n2')
    expect(control).not.toHaveBeenCalled()
    expect(tracker.isPlaying('node', 'n2')).toBe(true)
    expect(tracker.list(resolve)).toHaveLength(0)

    // Still hidden if probed on the same track.
    await tracker.probe('node', 'n2', wc)
    expect(tracker.list(resolve)).toHaveLength(0)

    // The next track doesn't bring it back, but visiting the tab does.
    currentProbe = { ...currentProbe, title: 'Track Two', artwork: 'https://img.example.com/2.jpg' }
    await tracker.probe('node', 'n2', wc)
    expect(tracker.list(resolve)).toHaveLength(0)
    visiting = true
    tracker.list(resolve)
    visiting = false
    list = tracker.list(resolve)
    expect(list).toHaveLength(1)
    expect(list[0].title).toBe('Track Two')

    // Removing the tab clears the session cleanly.
    tracker.remove('node', 'n2')
    expect(tracker.list(resolve)).toHaveLength(0)

    tracker.dispose()
  })

  describe('sidebar rows', () => {
    const song = baseProbe({ hasMedia: true, playing: true, unmutedPlaying: true, title: 'Song', duration: 60, hasMediaSession: true })
    const paused = { ...song, playing: false, unmutedPlaying: false }
    const tab = (active = '') => (_kind: 'node' | 'pin', id: string) => ({
      spaceId: 's1', title: id, favicon: null, url: 'https://example.com/', muted: false, isActiveTab: id === active
    })
    const ids = (tracker: MediaTracker, active?: string) =>
      tracker.list(tab(active)).filter((s) => !s.isActiveTab).map((s) => s.targetId)
    const answer = (wc: WebContents, result: RawProbeResult) =>
      vi.mocked(wc.mainFrame.executeJavaScript).mockResolvedValue(result)

    it('keeps a paused row hidden through a background resume until the next visit', async () => {
      const tracker = new MediaTracker(() => {})
      const wc = mockWebContents(song, true)
      await tracker.probe('node', 'a', wc)
      answer(wc, paused)
      await tracker.probe('node', 'a', wc)
      expect(ids(tracker)).toEqual(['a'])
      tracker.dismiss('node', 'a')
      expect(ids(tracker)).toEqual([])
      answer(wc, song)
      await tracker.probe('node', 'a', wc)
      expect(ids(tracker)).toEqual([])
      tracker.list(tab('a'))
      expect(ids(tracker)).toEqual(['a'])
      tracker.dispose()
    })

    it('excludes an unmuted video that has never produced audio', async () => {
      const tracker = new MediaTracker(() => {})
      const wc = mockWebContents({ ...song, hasVideo: true }, false)
      await tracker.probe('node', 'a', wc)
      expect(tracker.hasSound('node', 'a')).toBe(false)
      expect(ids(tracker)).toEqual([])
      tracker.dispose()
    })

    it('drops media paused in its own tab, but keeps a row paused from elsewhere', async () => {
      const tracker = new MediaTracker(() => {})
      const wc = mockWebContents(song, true)
      await tracker.probe('node', 'a', wc)
      answer(wc, paused)
      await tracker.probe('node', 'a', wc)
      expect(ids(tracker)).toEqual(['a'])
      expect(tracker.list(tab('a'))).toHaveLength(1)
      expect(ids(tracker)).toEqual([])
      answer(wc, song)
      await tracker.probe('node', 'a', wc)
      expect(ids(tracker)).toEqual(['a'])
      tracker.dispose()
    })

    it('leaves out silent autoplay until it makes sound', async () => {
      const tracker = new MediaTracker(() => {})
      const wc = mockWebContents({ ...song, unmutedPlaying: false })
      await tracker.probe('node', 'a', wc)
      expect(tracker.isPlaying('node', 'a')).toBe(true)
      expect(ids(tracker)).toEqual([])
      vi.spyOn(wc, 'isCurrentlyAudible').mockReturnValue(true)
      answer(wc, song)
      await tracker.probe('node', 'a', wc)
      expect(ids(tracker)).toEqual(['a'])
      tracker.dispose()
    })

    it('counts as having sound through quiet passages, until paused or muted on the page', async () => {
      const tracker = new MediaTracker(() => {})
      const wc = mockWebContents(song)
      await tracker.probe('node', 'a', wc)
      expect(tracker.hasSound('node', 'a')).toBe(false)
      const level = vi.spyOn(wc, 'isCurrentlyAudible').mockReturnValue(true)
      await tracker.probe('node', 'a', wc)
      level.mockReturnValue(false)
      await tracker.probe('node', 'a', wc)
      expect(tracker.hasSound('node', 'a')).toBe(true)
      for (const silent of [paused, { ...song, unmutedPlaying: false }]) {
        answer(wc, silent)
        await tracker.probe('node', 'a', wc)
        expect(tracker.hasSound('node', 'a')).toBe(false)
      }
      tracker.dispose()
    })

    it('keeps rows in place when one is paused', async () => {
      const tracker = new MediaTracker(() => {})
      const b = mockWebContents(song, true)
      await tracker.probe('node', 'a', mockWebContents(song, true))
      await tracker.probe('node', 'b', b)
      expect(ids(tracker)).toEqual(['b', 'a'])
      answer(b, paused)
      await tracker.probe('node', 'b', b)
      expect(ids(tracker)).toEqual(['b', 'a'])
      tracker.dispose()
    })

    it('removes a finished row after a wait, unless something else starts', async () => {
      vi.useFakeTimers()
      const changed = vi.fn()
      const tracker = new MediaTracker(changed)
      const wc = mockWebContents(song, true)
      try {
        await tracker.probe('node', 'a', wc)
        answer(wc, { ...paused, ended: true })
        await tracker.probe('node', 'a', wc)
        await vi.advanceTimersByTimeAsync(5000)
        expect(ids(tracker)).toEqual(['a'])
        answer(wc, song)
        await tracker.probe('node', 'a', wc)
        await vi.advanceTimersByTimeAsync(9000)
        expect(ids(tracker)).toEqual(['a'])
        answer(wc, { ...paused, ended: true })
        await tracker.probe('node', 'a', wc)
        changed.mockClear()
        await vi.advanceTimersByTimeAsync(10_100)
        expect(changed).toHaveBeenCalled()
        expect(ids(tracker)).toEqual([])
      } finally {
        tracker.dispose()
        vi.useRealTimers()
      }
    })

    it('does not believe a site that claims to play a stopped element in silence', async () => {
      const tracker = new MediaTracker(() => {})
      await tracker.probe('node', 'a', mockWebContents({ ...song, sessionOnly: true }))
      expect(tracker.getSession('node', 'a')).toBeUndefined()
      await tracker.probe('node', 'b', mockWebContents({ ...song, sessionOnly: true }, true))
      expect(tracker.isPlaying('node', 'b')).toBe(true)
      tracker.dispose()
    })

    it('rechecks a pause that arrives while the page is being read', async () => {
      const tracker = new MediaTracker(() => {})
      const wc = mockWebContents(song)
      await tracker.probe('node', 'a', wc)
      const reading = tracker.probe('node', 'a', wc)
      tracker.onMediaPaused('node', 'a', wc)
      await Promise.resolve()
      answer(wc, paused)
      await reading
      await vi.waitFor(() => expect(tracker.isPlaying('node', 'a')).toBe(false))
      tracker.dispose()
    })
  })

  it('coalesces overlapping audio, media-started, and DOM play events into a single probe burst', async () => {
    vi.useFakeTimers()
    try {
      const tracker = new MediaTracker(() => {})
      const probe = baseProbe({
        hasMedia: true,
        playing: true,
        unmutedPlaying: true,
        hasVideo: true,
        title: 'Video',
        duration: 120
      })
      const wc = mockWebContents(probe, true)
      const exec = wc.mainFrame.executeJavaScript as ReturnType<typeof vi.fn>

      // Simulate all three Chromium/preload hooks firing together on one play click.
      tracker.onAudioState('node', 'yt1', wc, true)
      tracker.onMediaStarted('node', 'yt1', wc)
      tracker.onMediaEvent('node', 'yt1', wc, 'play')
      await vi.advanceTimersByTimeAsync(0)
      expect(exec).toHaveBeenCalledTimes(1)

      // Only one deduplicated 450ms follow-up probe should fire, not three.
      await vi.advanceTimersByTimeAsync(500)
      expect(exec).toHaveBeenCalledTimes(2)

      tracker.dispose()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('YouTube preview detection', () => {
  const video = (container: string, muted = true) => ({
    tagName: 'VIDEO', paused: false, ended: false, readyState: 4,
    volume: 1, muted, duration: 120, currentTime: 5, videoWidth: 640, videoHeight: 360,
    closest: (selectors: string) => selectors.split(', ').includes(container)
  })

  function youtubePage(pathname: string, videos: ReturnType<typeof video>[], audible = false) {
    const wc = mockWebContents(null, audible, 'https://www.youtube.com' + pathname)
    vi.mocked(wc.mainFrame.executeJavaScript).mockImplementation(async (script) =>
      new Function('document', 'navigator', 'location', 'window', 'return ' + script)(
        { querySelectorAll: () => videos, querySelector: () => null },
        { mediaSession: { playbackState: 'playing', metadata: { title: 'Video' } } },
        { hostname: 'www.youtube.com', href: wc.getURL() },
        {}
      )
    )
    return wc
  }

  async function probe(pathname: string, videos: ReturnType<typeof video>[], audible = false) {
    const wc = youtubePage(pathname, videos, audible)
    const tracker = new MediaTracker(() => {})
    await tracker.probe('node', 'yt', wc, 'playing')
    const session = tracker.getSession('node', 'yt')
    tracker.remove('node', 'yt')
    return session
  }

  it('ignores preview metadata on Home, including after the thumbnail disappears', async () => {
    expect(await probe('/', [video('ytd-video-preview')])).toBeFalsy()
    expect(await probe('/', [video('unknown')])).toBeFalsy()
    expect(await probe('/', [])).toBeFalsy()
  })

  it.each(['/results?search_query=music', '/feed/subscriptions', '/playlist?list=abc', '/hashtag/music'])(
    'ignores generic previews and leftover playback metadata on %s',
    async (path) => {
      expect(await probe(path, [video('#movie_player', false)], true)).toBeFalsy()
      expect(await probe(path, [])).toBeFalsy()
      expect(await probe(path, [video('ytd-miniplayer')])).toMatchObject({ playing: true })
    }
  )

  it('does not start a session for a paused miniplayer when a preview publishes playing metadata', async () => {
    const paused = { ...video('ytd-miniplayer'), paused: true }
    expect(await probe('/', [paused, video('#inline-preview-player')], true)).toBeFalsy()
  })

  it('ignores a generic player left on Home', async () => {
    expect(await probe('/', [video('#movie_player')])).toBeFalsy()
  })

  it('ignores Home previews even when Chromium reports audio', async () => {
    expect(await probe('/', [video('ytd-video-preview', false)], true)).toBeFalsy()
  })

  it('waits for a confirmed miniplayer before showing an audio event on Home', () => {
    const tracker = new MediaTracker(() => {})
    const wc = mockWebContents(baseProbe(), true, 'https://www.youtube.com/?app=desktop')
    try {
      tracker.onAudioState('node', 'yt', wc, true)
      expect(tracker.getSession('node', 'yt')).toBeFalsy()
    } finally {
      tracker.dispose()
    }
  })

  it.each(['/', '/results?search_query=test'])('clears the watch session on %s despite lingering audio and iframe playback', async (path) => {
    const tracker = new MediaTracker(() => {})
    const wc = youtubePage('/watch?v=12345678901', [video('#movie_player')], true)
    const iframe = mockWebContents(baseProbe({ hasMedia: true, playing: true })).mainFrame
    try {
      await tracker.probe('node', 'yt', wc)
      expect(tracker.getSession('node', 'yt')).toBeTruthy()
      vi.spyOn(wc, 'getURL').mockReturnValue('https://www.youtube.com' + path)
      wc.mainFrame.framesInSubtree.push(iframe)
      await tracker.probe('node', 'yt', wc)
      expect(tracker.getSession('node', 'yt')).toBeFalsy()
      expect(iframe.executeJavaScript).not.toHaveBeenCalled()
    } finally {
      tracker.dispose()
    }
  })

  it('keeps real players and ignores inline previews alongside them', async () => {
    expect(await probe('/watch', [video('#movie_player')])).toMatchObject({ playing: true })
    expect(await probe('/', [video('#inline-preview-player', false), video('ytd-miniplayer')]))
      .toMatchObject({ playing: true, unmutedVideoPlaying: false })
    expect(await probe('/results', [video('#inline-preview-player')])).toBeFalsy()
  })
})

describe('floating video controls', () => {
  const playing = baseProbe({ hasMedia: true, playing: true, unmutedPlaying: true, hasVideo: true, duration: 90 })

  it('controls the marked video without scanning the page, and uses its exact pause time', async () => {
    const wc = mockWebContents(playing)
    const tracker = new MediaTracker(() => {})
    class Video {
      isConnected = true
      paused = false
      currentTime = 14.25
      duration = 90
      hasAttribute(name: string) { return name === 'data-cooper-pip-video' }
      pause() { this.paused = true }
      async play() { this.paused = false }
    }
    const video = new Video()
    try {
      await tracker.probe('node', 'pip', wc)
      vi.mocked(wc.mainFrame.executeJavaScript).mockImplementation(async (script) =>
        new Function('window', 'HTMLVideoElement', 'return ' + script)(
          { __cooperPipState: { marked: [video] } }, Video
        )
      )
      await tracker.control('node', 'pip', wc, 'toggle', undefined, null)
      expect(video.paused).toBe(true)
      expect(tracker.getSession('node', 'pip')).toMatchObject({ playing: false, currentTime: 14.25 })
      await tracker.control('node', 'pip', wc, 'seek', 120, null)
      expect(video.currentTime).toBe(90)
      await tracker.control('node', 'pip', wc, 'toggle', undefined, null)
      expect(video.paused).toBe(false)
      expect(tracker.getSession('node', 'pip')).toMatchObject({ playing: true, currentTime: 90 })
    } finally {
      tracker.dispose()
    }
  })

  it('ignores older control and probe replies after a more recent seek in an iframe', async () => {
    const wc = mockWebContents(playing)
    const tracker = new MediaTracker(() => {})
    let finishPause!: (result: unknown) => void
    let finishProbe!: (result: unknown) => void
    const old = new Promise<unknown>((resolve) => { finishPause = resolve })
    const probe = new Promise<unknown>((resolve) => { finishProbe = resolve })
    const frame = mockWebContents(null).mainFrame
    Object.defineProperty(frame, 'frameTreeNodeId', { value: 9 })
    vi.mocked(frame.executeJavaScript).mockReturnValueOnce(old).mockResolvedValue({ playing: false, currentTime: 42 })
    wc.mainFrame.framesInSubtree.push(frame)
    try {
      await tracker.probe('node', 'pip', wc)
      vi.mocked(wc.mainFrame.executeJavaScript).mockReturnValueOnce(probe)
      const pending = tracker.probe('node', 'pip', wc)
      const pause = tracker.control('node', 'pip', wc, 'toggle', undefined, 9)
      await tracker.control('node', 'pip', wc, 'seek', 42, 9)
      finishPause({ playing: false, currentTime: 5 })
      finishProbe(playing)
      await Promise.all([pause, pending])
      expect(frame.executeJavaScript).toHaveBeenCalledTimes(2)
      expect(tracker.getSession('node', 'pip')).toMatchObject({ playing: false, currentTime: 42 })
    } finally {
      tracker.dispose()
    }
  })
})
