/*
 * THE OVERVIEW AND THE ZOOM, AS NUMBERS.
 *
 * A live view can't be scaled (smaller bounds relay it out), so the zoom is drawn with pictures on an
 * overlay: the current workspace's capture sits exactly over its live view, shrinks back into a fog
 * where the workspaces float, the row moves across, and the target grows back to full size, where the
 * host swaps its live view in. This file is where everything stands at each moment, with no DOM: the
 * overlay draws from it, and a host can read the same plan to know how long a move takes.
 *
 * A pose is one moment: how far zoomed out (0 is a full-size desktop, 1 the overview), which workspace
 * is centred (fractional while the row moves), how much fog shows, and how opaque the tiles are.
 */

/** Zooming out, moving across, zooming in, and the capture wait, in ms. */
export const ZOOM_OUT_MS = 200
export const ZOOM_ACROSS_MS = 250
export const ZOOM_IN_MS = 200
/** How long to wait for a fresh capture of the current workspace before zooming from the picture already held. */
export const CAPTURE_WAIT_MS = 100
/** Reduced motion: every move is this cross-fade, in place. */
export const ZOOM_FADE_MS = 120

/** A CSS `cubic-bezier`, as a function of time from 0 to 1. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const at = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3
  return t => {
    if (t <= 0) return 0
    if (t >= 1) return 1
    // Find s with x(s) = t by bisection: x is increasing, and 20 halvings are well under a pixel.
    let lo = 0
    let hi = 1
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2
      if (at(x1, x2, mid) < t) lo = mid
      else hi = mid
    }
    return at(y1, y2, (lo + hi) / 2)
  }
}

export const easeOut = cubicBezier(0, 0, 0.58, 1)
export const easeIn = cubicBezier(0.42, 0, 1, 1)
export const easeInOut = cubicBezier(0.42, 0, 0.58, 1)
const straight = (t: number) => Math.min(1, Math.max(0, t))

export interface OverviewPose {
  /** 0 is a full-size desktop, 1 the overview. */
  readonly zoom: number
  /** The index of the centred workspace; fractional while the row moves. */
  readonly centre: number
  readonly fog: number
  readonly opacity: number
}

export interface ZoomPhase {
  readonly name: 'out' | 'across' | 'in' | 'fade'
  readonly durationMs: number
  readonly from: OverviewPose
  readonly to: OverviewPose
  readonly ease: (t: number) => number
}

export interface ZoomPlan {
  readonly phases: readonly ZoomPhase[]
  readonly durationMs: number
  /** The pose asked for: what poseAt gives for a plan with nothing to do (no phases). */
  readonly to: OverviewPose
}

/**
 * How to get from one pose to another. Out of a full-size desktop first if the row must move or the
 * overview is the goal (200 ms, ease-out); across if another workspace is to be centred (250 ms,
 * ease-in-out); then in, if the goal is a desktop (200 ms, ease-in). A click on another workspace is
 * all three, about 650 ms. Under reduced motion it is one 120 ms fade in at the goal.
 */
export function planZoom(from: OverviewPose, to: OverviewPose, reducedMotion = false): ZoomPlan {
  if (reducedMotion) {
    const phases = [{ name: 'fade' as const, durationMs: ZOOM_FADE_MS, from: { ...to, opacity: 0 }, to: { ...to, opacity: 1 }, ease: straight }]
    return { phases, durationMs: ZOOM_FADE_MS, to }
  }
  const phases: ZoomPhase[] = []
  let at = from
  const go = (name: ZoomPhase['name'], durationMs: number, ease: (t: number) => number, next: OverviewPose) => {
    phases.push({ name, durationMs, from: at, to: next, ease })
    at = next
  }
  const moves = from.centre !== to.centre
  if (at.zoom < 1 && (moves || to.zoom === 1)) go('out', ZOOM_OUT_MS, easeOut, { zoom: 1, centre: at.centre, fog: Math.max(at.fog, to.fog), opacity: 1 })
  if (moves) go('across', ZOOM_ACROSS_MS, easeInOut, { ...at, centre: to.centre })
  if (to.zoom < at.zoom) go('in', ZOOM_IN_MS, easeIn, { ...to, centre: to.centre })
  return { phases, durationMs: phases.reduce((total, p) => total + p.durationMs, 0), to }
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** Where a plan stands `elapsedMs` after it started: its goal from its duration on. */
export function poseAt(plan: ZoomPlan, elapsedMs: number): OverviewPose {
  let left = elapsedMs
  for (const phase of plan.phases) {
    if (left < phase.durationMs) {
      const t = phase.ease(left / phase.durationMs)
      return {
        zoom: lerp(phase.from.zoom, phase.to.zoom, t),
        centre: lerp(phase.from.centre, phase.to.centre, t),
        fog: lerp(phase.from.fog, phase.to.fog, t),
        opacity: lerp(phase.from.opacity, phase.to.opacity, t),
      }
    }
    left -= phase.durationMs
  }
  return plan.phases.at(-1)?.to ?? plan.to
}

/** One tile as drawn: offsets in px from the desktop area's centre, a scale, and an opacity. */
export interface TilePlace {
  readonly x: number
  /** Into the screen, under the layer's perspective: negative is further back. */
  readonly z: number
  readonly scale: number
  readonly opacity: number
  /** Paint order: the centred tile on top. */
  readonly layer: number
}

/** The centred tile's scale in the overview, and how much space is between tiles. */
export const OVERVIEW_SCALE = 0.62
const GAP = 1.08
/** Each step away from the centre: this far back, this much smaller, this much fainter. */
const STEP_BACK = 80
const STEP_SCALE = 0.92
const STEP_OPACITY = 0.85

/**
 * Every tile's place at a pose, for a desktop area `width` px wide. At zoom 0 the centred tile fills
 * the area and its neighbours sit just beside it, as in the slide; at 1 the row floats in the fog,
 * neighbours further back, smaller and fainter, and nothing rotates.
 */
export function overviewTiles(count: number, pose: OverviewPose, width: number): TilePlace[] {
  const scale = lerp(1, OVERVIEW_SCALE, pose.zoom)
  const pitch = width * lerp(1, OVERVIEW_SCALE * GAP, pose.zoom)
  return Array.from({ length: count }, (_, i) => {
    const away = Math.min(Math.abs(i - pose.centre), 2)
    return {
      x: Math.round((i - pose.centre) * pitch),
      z: -STEP_BACK * away * pose.zoom,
      scale: scale * lerp(1, STEP_SCALE ** away, pose.zoom),
      opacity: lerp(1, STEP_OPACITY ** away, pose.zoom),
      layer: count - Math.round(Math.abs(i - pose.centre)),
    }
  })
}
