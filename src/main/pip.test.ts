import { describe, expect, it } from 'vitest'
import {
  PIP_DEFAULT_WIDTH,
  PIP_MARGIN,
  PIP_MAX_HEIGHT,
  PIP_MIN_HEIGHT,
  PIP_MIN_WIDTH,
  PipDismissalTracker,
  clampAspectRatio,
  computePipBounds,
  decideOnTabChange,
  samePipTarget,
  shouldAutoFloatVideo,
  shouldAutoReturnOnWindowFocus,
  snapPipToCorner,
  type PipVideoCandidate
} from './pip'

function videoCandidate(overrides: Partial<PipVideoCandidate> = {}): PipVideoCandidate {
  return {
    hasVideo: true,
    playing: true,
    unmutedVideoPlaying: true,
    isShortVideo: false,
    videoWidth: 1920,
    videoHeight: 1080,
    tabMuted: false,
    audible: true,
    ...overrides
  }
}

describe('shouldAutoFloatVideo', () => {
  it('floats an actively playing unmuted video when enabled', () => {
    expect(shouldAutoFloatVideo(videoCandidate(), { enabled: true, dismissed: false })).toBe(true)
  })

  it('does not auto-float when setting is disabled or video was dismissed', () => {
    expect(shouldAutoFloatVideo(videoCandidate(), { enabled: false, dismissed: false })).toBe(false)
    expect(shouldAutoFloatVideo(videoCandidate(), { enabled: true, dismissed: true })).toBe(false)
  })

  it('ignores muted autoplay hero videos, short looping clips, audio-only tabs, paused videos, and muted tabs', () => {
    expect(
      shouldAutoFloatVideo(videoCandidate({ unmutedVideoPlaying: false, audible: false }), {
        enabled: true,
        dismissed: false
      })
    ).toBe(false)
    expect(shouldAutoFloatVideo(videoCandidate({ isShortVideo: true }), { enabled: true, dismissed: false })).toBe(false)
    expect(shouldAutoFloatVideo(videoCandidate({ hasVideo: false }), { enabled: true, dismissed: false })).toBe(false)
    expect(shouldAutoFloatVideo(videoCandidate({ playing: false }), { enabled: true, dismissed: false })).toBe(false)
    expect(shouldAutoFloatVideo(videoCandidate({ tabMuted: true }), { enabled: true, dismissed: false })).toBe(false)
  })

  it('allows audible playing video of reasonable dimensions even if unmutedVideoPlaying flag lagged', () => {
    expect(
      shouldAutoFloatVideo(
        videoCandidate({ unmutedVideoPlaying: false, audible: true, videoWidth: 640, videoHeight: 360 }),
        { enabled: true, dismissed: false }
      )
    ).toBe(true)
    expect(
      shouldAutoFloatVideo(
        videoCandidate({ unmutedVideoPlaying: false, audible: true, videoWidth: 80, videoHeight: 60 }),
        { enabled: true, dismissed: false }
      )
    ).toBe(false)
  })
})

describe('clampAspectRatio & computePipBounds', () => {
  const workArea = { x: 0, y: 25, width: 1440, height: 875 }

  it('clamps extreme or invalid aspect ratios safely', () => {
    expect(clampAspectRatio(0, 0)).toBeCloseTo(16 / 9)
    expect(clampAspectRatio(1920, 1080)).toBeCloseTo(16 / 9)
    expect(clampAspectRatio(100, 1000)).toBe(0.5)
    expect(clampAspectRatio(4000, 400)).toBe(2.4)
  })

  it('places a default 16:9 floating window in the bottom-right corner', () => {
    const b = computePipBounds({ aspectRatio: 16 / 9, workArea })
    expect(b.width).toBe(PIP_DEFAULT_WIDTH)
    expect(b.height).toBe(Math.round(PIP_DEFAULT_WIDTH / (16 / 9)))
    expect(b.x).toBe(workArea.width - b.width - PIP_MARGIN)
    expect(b.y).toBe(workArea.y + workArea.height - b.height - PIP_MARGIN)
  })

  it('sizes portrait videos compactly without exceeding max height', () => {
    const b = computePipBounds({ aspectRatio: 9 / 16, workArea })
    expect(b.width).toBeGreaterThanOrEqual(PIP_MIN_WIDTH)
    expect(b.height).toBeLessThanOrEqual(PIP_MAX_HEIGHT)
    expect(b.height).toBeGreaterThan(b.width)
  })

  it('clamps remembered position back onto the active display work area', () => {
    const b = computePipBounds({
      aspectRatio: 16 / 9,
      workArea,
      remembered: { x: 3000, y: -500, width: 480 }
    })
    expect(b.width).toBe(480)
    expect(b.x + b.width).toBeLessThanOrEqual(workArea.x + workArea.width)
    expect(b.y).toBeGreaterThanOrEqual(workArea.y)
    expect(b.height).toBeGreaterThanOrEqual(PIP_MIN_HEIGHT)
  })
})

describe('tab-switch and focus-return state transitions', () => {
  const tabA = { kind: 'node' as const, targetId: 'a' }
  const tabB = { kind: 'node' as const, targetId: 'b' }
  const pin1 = { kind: 'pin' as const, targetId: 'p1' }

  it('compares targets by kind and id', () => {
    expect(samePipTarget(tabA, { kind: 'node', targetId: 'a' })).toBe(true)
    expect(samePipTarget(tabA, { kind: 'pin', targetId: 'a' })).toBe(false)
    expect(samePipTarget(tabA, null)).toBe(false)
  })

  it('returns inline when switching back to the floating video tab', () => {
    expect(decideOnTabChange({ currentTarget: tabA, currentTrigger: 'tab-switch', nextActive: tabA })).toBe('return-inline')
    expect(decideOnTabChange({ currentTarget: tabA, currentTrigger: 'blur', nextActive: tabA })).toBe('return-inline')
    expect(decideOnTabChange({ currentTarget: pin1, currentTrigger: 'manual', nextActive: pin1 })).toBe('return-inline')
  })

  it('upgrades blur-triggered floating video to tab-switch when switching to a different tab', () => {
    expect(decideOnTabChange({ currentTarget: tabA, currentTrigger: 'blur', nextActive: tabB })).toBe(
      'upgrade-to-tab-switch'
    )
    expect(decideOnTabChange({ currentTarget: tabA, currentTrigger: 'tab-switch', nextActive: tabB })).toBe('keep')
    expect(decideOnTabChange({ currentTarget: tabA, currentTrigger: 'manual', nextActive: tabB })).toBe('keep')
  })

  it('auto-returns on window focus only for blur-triggered video still on the active tab', () => {
    expect(shouldAutoReturnOnWindowFocus({ currentTarget: tabA, currentTrigger: 'blur', activeTarget: tabA })).toBe(true)
    expect(shouldAutoReturnOnWindowFocus({ currentTarget: tabA, currentTrigger: 'blur', activeTarget: tabB })).toBe(false)
    expect(shouldAutoReturnOnWindowFocus({ currentTarget: tabA, currentTrigger: 'manual', activeTarget: tabA })).toBe(
      false
    )
    expect(shouldAutoReturnOnWindowFocus({ currentTarget: tabA, currentTrigger: 'tab-switch', activeTarget: tabA })).toBe(
      false
    )
  })
})

describe('PipDismissalTracker', () => {
  it('suppresses re-popping for the same track, clears on new track, and follows rekeyed nodes', () => {
    const tracker = new PipDismissalTracker()
    const a = { kind: 'node' as const, targetId: 'n1' }
    tracker.mark(a, 'url1|Video 1')
    expect(tracker.isDismissed(a, 'url1|Video 1')).toBe(true)

    // Rekey preserves dismissal under the new node ID.
    tracker.rekeyNode('n1', 'n2')
    const b = { kind: 'node' as const, targetId: 'n2' }
    expect(tracker.isDismissed(b, 'url1|Video 1')).toBe(true)

    // Switching to a different video clears dismissal automatically.
    expect(tracker.isDismissed(b, 'url2|Video 2')).toBe(false)
    expect(tracker.isDismissed(b, 'url1|Video 1')).toBe(false)
  })
})

describe('snapPipToCorner', () => {
  const workArea = { x: 0, y: 25, width: 1440, height: 875 }
  const size = { width: 400, height: 225 }

  it('settles in the nearest corner when let go in place', () => {
    expect(snapPipToCorner({ bounds: { x: 100, y: 80, ...size }, workArea })).toEqual({
      x: PIP_MARGIN,
      y: 25 + PIP_MARGIN,
      ...size
    })
    expect(snapPipToCorner({ bounds: { x: 1000, y: 600, ...size }, workArea })).toEqual({
      x: 1440 - 400 - PIP_MARGIN,
      y: 25 + 875 - 225 - PIP_MARGIN,
      ...size
    })
  })

  it('carries a flick across to the corner it was headed for', () => {
    const r = snapPipToCorner({ bounds: { x: 300, y: 600, ...size }, workArea, velocityX: 4, velocityY: 0 })
    expect(r.x).toBe(1440 - 400 - PIP_MARGIN)
    expect(r.y).toBe(25 + 875 - 225 - PIP_MARGIN)
  })

  it('ignores non-finite velocity', () => {
    const r = snapPipToCorner({ bounds: { x: 100, y: 80, ...size }, workArea, velocityX: NaN, velocityY: Infinity })
    expect(r).toEqual({ x: PIP_MARGIN, y: 25 + PIP_MARGIN, ...size })
  })
})
