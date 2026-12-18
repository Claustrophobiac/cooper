import { describe, expect, it } from 'vitest'
import {
  PIP_DEFAULT_WIDTH,
  PIP_MARGIN,
  PIP_MAX_HEIGHT,
  PIP_MIN_HEIGHT,
  PIP_MIN_WIDTH,
  PipDismissalTracker,
  clampAspectRatio,
  computeAspectAdjustedBounds,
  computePipBounds,
  decideOnTabChange,
  samePipTarget,
  settlePipPosition,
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

describe('settlePipPosition', () => {
  const workArea = { x: 0, y: 25, width: 1440, height: 875 }
  const size = { width: 400, height: 225 }
  const minX = PIP_MARGIN
  const maxX = 1440 - 400 - PIP_MARGIN
  const minY = 25 + PIP_MARGIN
  const maxY = 25 + 875 - 225 - PIP_MARGIN

  it('docks one axis at a time on a display left of the primary display', () => {
    const display = { ...workArea, x: -1440 }
    const bounds = { x: -800, y: minY + 10, ...size }
    const right = settlePipPosition({ bounds, workArea: display, dock: 'ArrowRight' })
    expect(right).toEqual({ ...bounds, x: maxX - 1440 })
    const bottom = settlePipPosition({ bounds: right, workArea: display, dock: 'ArrowDown' })
    expect(bottom).toEqual({ ...right, y: maxY })
  })

  it('keeps similar flicks close across the former speed cutoff', () => {
    const drop = (velocityX: number) =>
      settlePipPosition({ bounds: { x: 300, y: 320, ...size }, workArea, velocityX }).x
    expect(drop(0.65) - drop(0.649)).toBeLessThanOrEqual(2)
    expect(drop(0.1)).toBe(300)
    expect(drop(1)).toBe(799)
  })

  it('keeps deliberate free placement in the interior without forcing a corner', () => {
    const r = settlePipPosition({ bounds: { x: 520, y: 310, ...size }, workArea })
    expect(r).toEqual({ x: 520, y: 310, ...size })
  })

  it('magnetically docks to a single edge while preserving the free axis', () => {
    // Near the right edge vertically centered → snaps flush right, keeps Y.
    const rightMid = settlePipPosition({ bounds: { x: maxX - 24, y: 320, ...size }, workArea })
    expect(rightMid).toEqual({ x: maxX, y: 320, ...size })

    // Near the top edge horizontally centered → snaps flush top, keeps X.
    const topMid = settlePipPosition({ bounds: { x: 500, y: minY + 30, ...size }, workArea })
    expect(topMid).toEqual({ x: 500, y: minY, ...size })
  })

  it('magnetically docks to a corner when released near both edges', () => {
    const r = settlePipPosition({ bounds: { x: minX + 20, y: maxY - 18, ...size }, workArea })
    expect(r).toEqual({ x: minX, y: maxY, ...size })
  })

  it('carries a fast flick smoothly across to dock at the target edge', () => {
    const r = settlePipPosition({ bounds: { x: 300, y: 320, ...size }, workArea, velocityX: 3.5, velocityY: 0 })
    expect(r.x).toBe(maxX)
    expect(r.y).toBe(320)
  })

  it('clamps off-screen drops back inside the work area and ignores non-finite velocity', () => {
    const r = settlePipPosition({
      bounds: { x: -200, y: 2000, ...size },
      workArea,
      velocityX: NaN,
      velocityY: Infinity
    })
    expect(r).toEqual({ x: minX, y: maxY, ...size })
  })
})

describe('computeAspectAdjustedBounds', () => {
  const workArea = { x: 0, y: 25, width: 1440, height: 875 }

  it('stays anchored to the bottom-right when aspect ratio changes', () => {
    const cur = { x: 1016, y: 651, width: 400, height: 225 }
    const next = computeAspectAdjustedBounds({ current: cur, aspectRatio: 4 / 3, workArea })
    expect(next.x + next.width).toBe(cur.x + cur.width)
    expect(next.y + next.height).toBe(cur.y + cur.height)
  })

  it('stays anchored to the top-left when positioned in the top-left', () => {
    const cur = { x: 24, y: 49, width: 400, height: 225 }
    const next = computeAspectAdjustedBounds({ current: cur, aspectRatio: 4 / 3, workArea })
    expect(next.x).toBe(cur.x)
    expect(next.y).toBe(cur.y)
  })
})
