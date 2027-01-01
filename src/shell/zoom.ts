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
/** A row that fits sliding its chosen workspace to the centre before zooming in on it, or back after zooming out. */
export const ZOOM_SLIDE_MS = 120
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
  /**
   * A row that fits, out in the overview: 0 shows it centred on its middle, 1 slid along until the
   * centred workspace is in the middle, so it zooms in and out about its own centre. 0 when left out.
   * A slide turned part way, toward a workspace on the middle's other side, passes outside 0–1 on the way.
   */
  readonly slide?: number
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
 * How to get from one pose to another, one thing at a time, so nothing moves on a diagonal: out of a
 * full-size desktop first, about its own centre, if the row must move or the overview is the goal (200 ms,
 * ease-out); across if another workspace is to be centred (250 ms, ease-in-out); then in, about the
 * centred workspace's centre, if the goal is a desktop (200 ms, ease-in). A click on another workspace is
 * all three, about 650 ms. Given the row's `count`, a row that fits slides instead of moving across: along
 * until the chosen workspace is in the middle before zooming in on it, and back to the row's middle after
 * zooming out (120 ms, ease-in-out), none where it is already there. Under reduced motion it is one 120 ms
 * fade in at the goal.
 */
export function planZoom(from: OverviewPose, to: OverviewPose, reducedMotion = false, count?: number): ZoomPlan {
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
  const fits = count !== undefined && rowFits(count)
  // On the middle workspace a slide shows nothing: there it rests at 0, as the overview does, so a pose
  // kept from it, with another centred, moves nothing.
  const rest = (pose: OverviewPose) => (fits && pose.centre === (count - 1) / 2 ? { ...pose, slide: 0 } : pose)
  // Out about its own centre: a row that fits, from a full-size desktop, is slid along so the current
  // workspace is in the middle (at zoom 0 that shows nothing); part way out, as a pinch leaves it, as it stands.
  if (fits && at.zoom === 0) at = rest({ ...at, slide: 1 })
  if (at.zoom < 1 && (moves || to.zoom === 1)) go('out', ZOOM_OUT_MS, easeOut, rest({ zoom: 1, centre: at.centre, fog: Math.max(at.fog, to.fog), opacity: 1, ...(fits ? { slide: at.slide ?? 0 } : {}) }))
  if (fits) {
    // Before zooming in, the chosen workspace in the middle; in the overview, the row on its own middle.
    // Part way out, as a pinch leaves it, it goes in from where it stands. Out, the row's centre shows only
    // through where it has slid to: it is put as the chosen one's, or the slid-to one if that is the middle,
    // so the slide alone moves the row, one way, not back first, from a slide cut short too.
    if (at.zoom === 1) {
      const mid = (count - 1) / 2
      const now = middleOut(count, at)
      at = to.centre === mid ? { ...at, centre: now, slide: 1 } : { ...at, centre: to.centre, slide: (now - mid) / (to.centre - mid) }
    }
    const goal = { ...at, centre: to.centre, slide: to.zoom < 1 ? 1 : 0 }
    if (at.zoom === 1 && middleOut(count, at) !== middleOut(count, goal)) go('across', ZOOM_SLIDE_MS, easeInOut, goal)
    else if (at.zoom === 1) at = goal
  } else if (moves) go('across', ZOOM_ACROSS_MS, easeInOut, { ...at, centre: to.centre })
  if (to.zoom < at.zoom) go('in', ZOOM_IN_MS, easeIn, fits ? { ...to, slide: at.slide ?? 0 } : to)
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
        ...(phase.from.slide === undefined && phase.to.slide === undefined ? {} : { slide: lerp(phase.from.slide ?? 0, phase.to.slide ?? 0, t) }),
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
  /** Where its title goes, kept to the part of the tile inside the area; null when too little of it is. */
  readonly title: TileTitle | null
}

/**
 * A tile's title, in the tile's own (unscaled) px: its box runs `left` and `right` in from the tile's
 * edges, and is scaled by `scale` about the middle of its top edge, so a small tile's title still reads.
 */
export interface TileTitle {
  readonly left: number
  readonly right: number
  readonly scale: number
}

/** The overview layer's CSS `perspective`, in px (shell.css): how far back a tile at `z` looks. */
export const OVERVIEW_PERSPECTIVE = 1600

/** The centred tile's scale in an overview row too long to show whole (one that fits is smaller), and how much space is between tiles. */
export const OVERVIEW_SCALE = 0.62
const GAP = 1.08
/** Each step away from the centre: this far back, this much smaller, this much fainter. */
const STEP_BACK = 80
const STEP_SCALE = 0.92
const STEP_OPACITY = 0.85
/** A row that fits inside this much of the area, at no less than this scale, is shown whole, centred. */
const FIT_SPAN = 0.94
const FIT_LEAST = 0.28
/** A title is never drawn smaller than this much of its full size, nor over less than this many px of a tile. */
const TITLE_LEAST = 0.5
const TITLE_ROOM = 48

/** The scale at which a row of `count` spans FIT_SPAN of the area, and whether it is shown whole at it. */
const fitScale = (count: number) => FIT_SPAN / (count + (count - 1) * (GAP - 1))
const rowFits = (count: number) => fitScale(count) >= FIT_LEAST
/** Which workspace a row that fits has in the middle, out in the overview: its own middle, slid along toward the centred one. */
const middleOut = (count: number, pose: OverviewPose) => lerp((count - 1) / 2, pose.centre, pose.slide ?? 0)

/**
 * Where a tile's title goes: centred under the part of the tile inside the area, scaled up if the tile
 * is so small it would not read, or null with too little of the tile showing.
 */
function titleOf(x: number, z: number, scale: number, width: number): TileTitle | null {
  // How much nearer the screen's middle the perspective draws a point at this depth.
  const near = OVERVIEW_PERSPECTIVE / (OVERVIEW_PERSPECTIVE - z)
  const unit = scale * near
  const left = (width / 2) * (1 - unit) + x * near
  const from = Math.max(0, left)
  const to = Math.min(width, left + width * unit)
  if (to - from < TITLE_ROOM) return null
  const grow = Math.max(1, TITLE_LEAST / unit)
  // In the tile's own px: the centre of what shows, and a box that, scaled, spans just that.
  const centre = ((from + to) / 2 - left) / unit
  const half = (to - from) / unit / 2 / grow
  return { left: centre - half, right: width - centre - half, scale: grow }
}

/**
 * Every tile's place at a pose, for a desktop area `width` px wide. At zoom 0 the centred tile fills
 * the area and its neighbours sit just beside it, as in the slide; at 1 the row floats in the fog and
 * nothing rotates: a row that fits all alike, a longer one with neighbours further back, smaller and fainter.
 * `rightToLeft` mirrors the row, as the switcher's row mirrors in such a page: the first workspace at the right.
 */
export function overviewTiles(count: number, pose: OverviewPose, width: number, rightToLeft = false): TilePlace[] {
  // A row that fits is shown whole, centred on its middle, as GNOME's is: every tile the same size, at
  // the same depth, on one line, the current one told by its focus and aria-current alone. A longer one is
  // centred on the current workspace, its neighbours further back and running off the edges.
  const fits = rowFits(count)
  const end = fits ? Math.min(OVERVIEW_SCALE, fitScale(count)) : OVERVIEW_SCALE
  const middle = fits ? lerp(pose.centre, middleOut(count, pose), pose.zoom) : pose.centre
  const scale = lerp(1, end, pose.zoom)
  const pitch = width * lerp(1, end * GAP, pose.zoom)
  return Array.from({ length: count }, (_, i) => {
    const away = fits ? 0 : Math.min(Math.abs(i - pose.centre), 2)
    const along = Math.round((i - middle) * pitch)
    // Mirrored whole, the same pixels either way; no -0 for the middle tile.
    const x = rightToLeft ? -along || 0 : along
    const z = -STEP_BACK * away * pose.zoom
    const size = scale * lerp(1, STEP_SCALE ** away, pose.zoom)
    return {
      x,
      z,
      scale: size,
      opacity: lerp(1, STEP_OPACITY ** away, pose.zoom),
      layer: count - Math.round(Math.abs(i - pose.centre)),
      title: titleOf(x, z, size, width),
    }
  })
}
