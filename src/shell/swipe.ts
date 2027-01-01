import type { AppGesture } from '../core/hosted.js'
import { animate, FADE_MS, linear, settleSpan, SLIDE_MS, slideOffsets, timerClock } from './motion.js'
import type { Animation, FrameClock, SlideOffsets } from './motion.js'

/*
 * THE SWIPE: FINGERS MOVE THE DESKTOPS, ONE TO ONE.
 *
 * The app in front passes on an Alt + two-finger swipe that started on its background; the host's router
 * passes it here while the person's setting allows it (`swipeToSwitch`). While the fingers move, the desktops follow them exactly. When they lift, the
 * swipe goes on to the next workspace if it went far enough or fast enough that way, or springs back
 * if not, on part 1's spring, from where it is and as fast as it was going. A new swipe, or a key,
 * catches a slide still settling and carries on from there.
 *
 * No DOM: a host's main process runs this and moves its views' bounds from each frame.
 */

/** Past half the width, a released swipe goes on; short of it, it goes back. */
export const COMMIT_DISTANCE = 0.5
/** Faster than this, in widths a second, a flick goes on (or back) whatever the distance. */
export const COMMIT_SPEED = 0.5

/** Progress past the last workspace, or before the first, as a rubber band gives it: a little, and less the further. */
const rubber = (over: number) => (over * 0.15) / (over + 0.15)

/**
 * Where the desktops are, as a signed progress (positive toward the next workspace), after `delta` px
 * of a swipe that started at `start`. One to one, up to a whole workspace either way; where there is
 * no workspace to go to, it gives only a little.
 */
export function swipeProgress(start: number, delta: number, width: number, canPrevious: boolean, canNext: boolean): number {
  const p = Math.max(-1, Math.min(1, start + delta / Math.max(1, width)))
  if (p > 0 && !canNext) return rubber(p)
  if (p < 0 && !canPrevious) return -rubber(-p)
  return p
}

/**
 * Where a released swipe settles: 1 for the next workspace, -1 the previous, 0 back where it started.
 * A flick decides by its direction (one back toward the start goes back); a slow release by distance.
 */
export function swipeDecision(progress: number, velocity: number, canPrevious: boolean, canNext: boolean): -1 | 0 | 1 {
  const way = Math.abs(velocity) >= COMMIT_SPEED ? (progress === 0 || Math.sign(velocity) === Math.sign(progress) ? Math.sign(velocity) : 0) : Math.abs(progress) >= COMMIT_DISTANCE ? Math.sign(progress) : 0
  if ((way > 0 && !canNext) || (way < 0 && !canPrevious)) return 0
  return way as -1 | 0 | 1
}

/** One frame of a slide, as the host draws it. */
export interface SlideFrame {
  /** The workspace the slide started from. */
  readonly from: number
  /** The one coming in beside it; `from` while nothing is: at rest, or a rubber band past the first or last. */
  readonly to: number
  /** From 0 (`from` fills the desktop) toward 1 (`to` does). */
  readonly progress: number
  /** Where each desktop sits, in px from the desktop area's left edge. */
  readonly offsets: SlideOffsets
  /** Reduced motion: `to` fades in at its place over `from`, which stays put; this is its opacity. */
  readonly fade?: number
}

export interface SwipeControllerOptions {
  /** How many workspaces, and which is on screen, in the switcher's order. */
  readonly count: () => number
  readonly current: () => number
  /** The desktop area's width, in px. */
  readonly width: () => number
  /**
   * True where the host's page reads right to left (the shell page's computed `direction`): the next workspace is on the
   * left, as the switcher's row runs (desk#606). Read as a swipe or slide starts from rest.
   */
  readonly rightToLeft?: () => boolean
  readonly reducedMotion?: () => boolean
  /** Frames: a page's (`pageClock`), or a timer's in a main process (the default). */
  readonly clock?: FrameClock
  /** Draw this frame: move the views to its offsets. */
  readonly frame: (frame: SlideFrame) => void
  /** The slide has landed on this workspace: it is the current one now. */
  readonly arrive: (index: number) => void
}

export interface SwipeController {
  /** A gesture from the app in front, as the router passed it. */
  gesture(gesture: AppGesture): void
  /** Slides to a workspace, as the keys do: on the same spring, and as catchable. */
  slideTo(index: number): void
  /** Whether a swipe is under the fingers or a slide is settling. */
  busy(): boolean
  /**
   * Stops a swipe or slide where it is, with no more frames and no `arrive`: for a host closing, or
   * putting its views back itself. The rest of the swipe is ignored; the next starts from `current`.
   */
  stop(): void
}

/** Follows swipes and settles them; see the file's note. */
export function createSwipeController(options: SwipeControllerOptions): SwipeController {
  const clock = options.clock ?? timerClock()
  let anchor = -1
  /** Signed progress from `anchor`, and the workspace on the other side while one is chosen. */
  let p = 0
  let other: number | null = null
  let start = 0
  let tracking = false
  let running: Animation | null = null
  /*
   * Right to left, the row runs the other way and the fingers still move the desktops. A swipe's delta is the same on
   * screen in either direction: positive moves the desktops left, as the fingers went (left to right's first case). Left
   * to right, moving them left brings in the one on the right, the next; right to left, the one on the right is the
   * previous, and moving them right brings in the next from the left. So the progress toward the next workspace is the
   * delta turned round (`side` -1), velocity too; and slideOffsets, told the same, puts the next on the left. Both
   * turns together leave the desktops where the fingers put them: `leaving` is `-delta` either way.
   */
  let side: 1 | -1 = 1

  const draw = (fade?: number) => {
    // A rubber band past the first or last workspace has nothing beside it: `from` moves alone.
    const next = anchor + Math.sign(p)
    const to = other ?? (next >= 0 && next < options.count() ? next : anchor)
    const way = to > anchor || (to === anchor && p >= 0) ? 1 : -1
    const progress = Math.abs(p)
    const offsets = slideOffsets(progress, way, options.width(), side === -1)
    // Fading in, the arriving desktop is at its own place already.
    options.frame({ from: anchor, to, progress, offsets: fade === undefined ? offsets : { ...offsets, arriving: 0 }, ...(fade === undefined ? {} : { fade }) })
  }

  /** Stops a settle where it is, so whatever comes next starts from there. */
  const catchIt = () => {
    if (running) running.stop(), (running = null)
    // From rest, the direction is read afresh; a slide caught mid-way keeps the one it started with.
    if (anchor < 0) (anchor = options.current()), (side = options.rightToLeft?.() ? -1 : 1)
  }

  const settle = (target: number, velocity: number, to: number | null) => {
    const from = p
    const goal = target === 0 ? 0 : Math.sign(target)
    // Going on, the arriving desktop is chosen now: a flick from no distance has no side to draw it on yet.
    other = to ?? (goal === 0 ? null : anchor + goal)
    if (goal !== 0 && options.reducedMotion?.()) {
      // Less motion: the arriving desktop fades in at its place; nothing slides on.
      const run = animate({ durationMs: FADE_MS, curve: linear(FADE_MS), step: o => draw(o), clock })
      running = run
      return void run.done.then(how => how !== 'stopped' && running === run && land(goal))
    }
    // Starting as fast as the fingers were going.
    const run = settleSpan({ from, to: goal, velocity, durationMs: SLIDE_MS, step: value => ((p = value), draw()), clock })
    if (!run) return land(goal)
    running = run
    // Stopped or caught as its last frame was drawn, it has ended, but it lands no more.
    void run.done.then(how => how !== 'stopped' && running === run && land(goal))
  }

  const land = (goal: number) => {
    running = null
    const index = other ?? anchor + goal
    // Home exactly, from however near it was let go.
    if (goal === 0) (p = 0), draw()
    // At rest before the host hears, so a slide it starts from `arrive` starts afresh.
    rest()
    if (goal !== 0) options.arrive(index)
  }

  const rest = () => {
    anchor = -1
    p = 0
    other = null
  }

  return {
    gesture(g) {
      // A pinch is the overview's.
      if (g.type !== 'swipe') return
      const count = options.count()
      if (g.phase === 'begin') {
        // A slide still settling stops where it is, and the fingers take it up from there, toward
        // the workspace it was going to if they keep going that way.
        catchIt()
        start = p
        tracking = true
        return
      }
      if (!tracking) return
      const width = options.width()
      const towardOther = other !== null && Math.sign(other - anchor)
      p = swipeProgress(start, side * g.delta, width, anchor > 0, anchor < count - 1)
      // Back past where it started: whatever was beside it before is not the one beside it now.
      if (towardOther !== false && Math.sign(p) !== towardOther) other = null
      if (g.phase === 'move') return draw()
      tracking = false
      if (g.phase === 'cancel') return settle(0, 0, other)
      const v = (side * (g.velocity ?? 0)) / Math.max(1, width)
      const goal = swipeDecision(p, v, anchor > 0, anchor < count - 1)
      settle(goal, v, goal === 0 ? other : other !== null && Math.sign(other - anchor) === goal ? other : null)
    },

    slideTo(index) {
      if (tracking) return
      const moving = running !== null
      catchIt()
      // Back to where it started, from wherever a caught slide had got to; with nothing moving, nothing
      // to do, and the next swipe or key starts from whatever is current then.
      if (index === anchor) return void (moving || p !== 0 ? settle(0, 0, other) : (anchor = -1))
      // Toward the workspace asked for: from wherever a caught slide had got to, if it was going that way.
      const way = Math.sign(index - anchor)
      if (Math.sign(p) !== way) p = 0
      settle(way, 0, index)
    },

    busy: () => tracking || running !== null,

    stop() {
      running?.stop()
      running = null
      tracking = false
      rest()
    },
  }
}
