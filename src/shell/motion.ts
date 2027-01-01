/*
 * THE SLIDE, AS NUMBERS.
 *
 * When a host switches workspaces it moves the apps' live views itself, from its own process, a frame
 * at a time; the shell draws the chrome around them. Both must move on one curve, so the curve is
 * here as plain functions, with no DOM: a host's main process steps its views' bounds from them, and
 * the shell animates with the same ones.
 *
 * Progress runs from 0 (the workspace being left fills the desktop) to 1 (the one arriving does). The
 * spring is critically damped: it arrives without overshooting, and it can start from any progress
 * and speed, so a slide caught mid-flight, or flung, carries on from where it is.
 */

/** How a switch is drawn: the desktops slide, or (reduced motion) the arriving one fades in over the other. */
export interface SlidePlan {
  readonly kind: 'slide' | 'fade'
  readonly durationMs: number
}

/** The default slide, and the short fade that replaces it under reduced motion. */
export const SLIDE_MS = 350
export const FADE_MS = 120

/** What a switch should do, given whether the person asked for less motion. */
export const slidePlan = (reducedMotion: boolean, durationMs = SLIDE_MS): SlidePlan =>
  reducedMotion ? { kind: 'fade', durationMs: FADE_MS } : { kind: 'slide', durationMs }

/** The distance left that counts as arrived: under a tenth of a pixel on a 4K-wide desktop. */
const SETTLED = 0.00002

/**
 * A critically damped spring towards 1, from `from` with a starting speed `velocity` (progress per
 * second), stiff enough to settle within `durationMs`. Returns the progress at a time in milliseconds
 * since it started: exactly 1 from `durationMs` on.
 */
export function spring(durationMs = SLIDE_MS, from = 0, velocity = 0): (elapsedMs: number) => number {
  // (1 + ωt)·e^(−ωt) falls to SETTLED when ωt is about 13.5: pick ω so that happens at durationMs.
  const omega = settleConstant() / (durationMs / 1000)
  const d0 = from - 1
  const c2 = velocity + omega * d0
  return elapsedMs => {
    if (elapsedMs >= durationMs) return 1
    const t = Math.max(0, elapsedMs) / 1000
    // A hard fling would carry a critically damped spring past its target once: hold it at 1 instead.
    return Math.min(1, 1 + (d0 + c2 * t) * Math.exp(-omega * t))
  }
}

let settle: number | undefined
/** The ωt at which a critically damped spring from rest is within SETTLED of its target. */
function settleConstant(): number {
  if (settle !== undefined) return settle
  let x = 10
  // Newton's method on f(x) = (1 + x)e^(−x) − SETTLED; a handful of steps is exact to the float.
  for (let i = 0; i < 20; i++) x -= ((1 + x) * Math.exp(-x) - SETTLED) / (-x * Math.exp(-x))
  return (settle = x)
}

/** A plain linear ramp, for the fade: opacity follows time evenly. */
export const linear = (durationMs: number) => (elapsedMs: number): number => Math.min(1, Math.max(0, elapsedMs / durationMs))

/** Where the two desktops sit at a given progress, in whole pixels from the desktop area's left edge. */
export interface SlideOffsets {
  /** The workspace being left. */
  readonly leaving: number
  /** The workspace arriving. */
  readonly arriving: number
}

/**
 * The desktops' offsets at `progress`. Moving to a workspace further along (`direction` 1) the one
 * being left goes out to the left and the next comes in from the right; back (`-1`), the other way.
 * Where the host reads right to left (`rightToLeft`) the row runs the other way, as the switcher's does:
 * the next comes in from the left. Rounded to whole pixels, as a view's bounds are, and with no gap or
 * overlap between the two.
 *
 * Mid-slide both views reach past the desktop area, so the host must clip them to it (the area
 * `onInsets` gives): a view placed at these offsets with nothing clipping it covers the dock beside.
 */
export function slideOffsets(progress: number, direction: 1 | -1, width: number, rightToLeft = false): SlideOffsets {
  const whole = Math.round(width)
  // Which way the next workspace is, on screen: right, or left where the row runs right to left.
  const side = rightToLeft ? -direction : direction
  const leaving = -side * Math.round(progress * whole)
  return { leaving, arriving: leaving + side * whole }
}

/** What `animate` needs to schedule frames: rAF in a page, a timer in a main process. */
export interface FrameClock {
  readonly now: () => number
  /** Calls back on the next frame. */
  readonly frame: (callback: () => void) => void
  /** Calls back after a delay, whatever the frames do. */
  readonly after: (ms: number, callback: () => void) => void
}

/** A clock for a page: frames from requestAnimationFrame, which a hidden page never gives. */
export const pageClock = (): FrameClock => ({
  now: () => performance.now(),
  frame: callback => requestAnimationFrame(() => callback()),
  after: (ms, callback) => setTimeout(callback, ms),
})

/** A clock for a process with no frames of its own, as an app host's main process: about 60 a second. */
export const timerClock = (frameMs = 1000 / 60): FrameClock => ({
  now: () => performance.now(),
  frame: callback => setTimeout(callback, frameMs),
  after: (ms, callback) => setTimeout(callback, ms),
})

export interface AnimateOptions {
  readonly durationMs: number
  /** The curve: progress at a time; `spring(durationMs)` by default. */
  readonly curve?: (elapsedMs: number) => number
  /** Called with each frame's progress, and finally with 1. */
  readonly step: (progress: number) => void
  readonly clock?: FrameClock
  /**
   * How long past `durationMs` to wait for frames before jumping to the end. A window that is covered,
   * minimised or on another desktop gets no frames, and an animation must never hang on them.
   */
  readonly timeoutMs?: number
}

/** A running animation. `stop` leaves it where it is; `done` resolves at the end, or when stopped. */
export interface Animation {
  readonly done: Promise<'finished' | 'jumped' | 'stopped'>
  /** Where it is now, for a gesture that catches it mid-flight. */
  progress(): number
  stop(): void
}

/**
 * Steps `step` through a curve, frame by frame, from any clock. Ends at 1 when time is up, and jumps
 * straight there if frames stop arriving for `timeoutMs`.
 */
export function animate({ durationMs, curve = spring(durationMs), step, clock = pageClock(), timeoutMs = 250 }: AnimateOptions): Animation {
  const start = clock.now()
  let current = 0
  let ended = false
  let finish!: (how: 'finished' | 'jumped' | 'stopped') => void
  const done = new Promise<'finished' | 'jumped' | 'stopped'>(resolve => (finish = resolve))
  const end = (how: 'finished' | 'jumped' | 'stopped') => {
    if (ended) return
    ended = true
    if (how !== 'stopped') step((current = 1))
    finish(how)
  }
  let lastFrame = start
  const watchdog = () => {
    if (ended) return
    // Frames have stalled past the end: jump. Otherwise look again later.
    if (clock.now() - lastFrame >= timeoutMs && clock.now() - start >= durationMs) end('jumped')
    else clock.after(timeoutMs, watchdog)
  }
  const tick = () => {
    if (ended) return
    lastFrame = clock.now()
    const elapsed = lastFrame - start
    if (elapsed >= durationMs) return end('finished')
    step((current = curve(elapsed)))
    clock.frame(tick)
  }
  clock.frame(tick)
  clock.after(durationMs + timeoutMs, watchdog)
  return { done, progress: () => current, stop: () => end('stopped') }
}

/**
 * Settles a value from `from` to `to` on the spring, setting off as fast as `velocity` (units a second,
 * as a finger or a pinch let go), so a flick carries on into the settle. Null when it is there already.
 */
export function settleSpan(options: {
  readonly from: number
  readonly to: number
  readonly velocity: number
  readonly durationMs: number
  readonly step: (value: number) => void
  readonly clock?: FrameClock
}): Animation | null {
  const { from, to, velocity, durationMs, step, clock } = options
  const span = to - from
  if (Math.abs(span) < 1e-4) return null
  // The spring runs from 0 to 1 along the span; its speed at the start is in spans a second.
  const curve = spring(durationMs, 0, Math.max(-30, Math.min(30, velocity / span)))
  return animate({ durationMs, curve, step: u => step(from + span * u), ...(clock ? { clock } : {}) })
}
