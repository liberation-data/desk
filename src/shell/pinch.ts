import type { AppGesture, AppPinch, AppSwipe } from '../core/hosted.js'

/*
 * THE PINCH: FINGERS OPEN THE OVERVIEW.
 *
 * A pinch on an app's desktop background reaches the host as a gesture with a scale. Pinching in
 * zooms the current desktop back toward the overview, one to one; let go, it settles open past half
 * way or on a quick pinch, and closed otherwise, on the shared spring. No DOM here: the numbers, and
 * the gate a host puts the router's gestures through, swipes and pinches both. The overlay
 * (`HostOverview`) draws it.
 */

/** Pinched in to this scale, the overview is all the way open. */
export const OPEN_SCALE = 0.6
/** Faster than this, in overview a second, a pinch settles the way it was going, whatever the distance. */
export const OPEN_SPEED = 1.5

/** How far open the overview is at a pinch's scale: 0 at the start, 1 at `OPEN_SCALE` and beyond. */
export const pinchZoom = (scale: number): number => Math.max(0, Math.min(1, (1 - scale) / (1 - OPEN_SCALE)))

/** A pinch's speed, as the scale changes a second, in overview a second: positive is opening. */
export const pinchSpeed = (scaleVelocity: number): number => -scaleVelocity / (1 - OPEN_SCALE)

/** Whether a released pinch settles open: past half way, or quickly enough that way. */
export function pinchOpens(zoom: number, speed: number): boolean {
  if (Math.abs(speed) >= OPEN_SPEED) return speed > 0
  return zoom >= 0.5
}

/** One pinch's gestures, from the host to the overlay: the overlay may start after the first. */
export interface PinchFeed {
  push(gesture: AppPinch): void
  /** Calls the listener with each gesture pushed from now on. */
  listen(listener: (gesture: AppPinch) => void): () => void
  /** The latest gesture, for an overlay that starts late. */
  last(): AppPinch | null
}

export function createPinchFeed(): PinchFeed {
  let last: AppPinch | null = null
  const listeners = new Set<(gesture: AppPinch) => void>()
  return {
    push(gesture) {
      last = gesture
      for (const listener of [...listeners]) listener(gesture)
    },
    listen(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    last: () => last,
  }
}

export interface GestureGateOptions {
  /** Where swipes go: the host's swipe controller. */
  readonly swipes: { gesture(gesture: AppSwipe): void; busy(): boolean }
  /**
   * Whether the overview is up now: shown, opening, settling or switching through it. Asked at each
   * begin, so it must read the current state (a ref, say), not a value captured when the gate was made.
   */
  readonly overview: () => boolean
  /** A pinch has begun: show the overlay with `{ kind: 'pinch', feed }`. */
  readonly start: (feed: PinchFeed) => void
}

/**
 * Takes the router's gestures and keeps to one driver at a time: a swipe goes to the swipe controller
 * unless the overview is up, and a pinch to a new feed unless the overview is up or a swipe or slide is
 * moving. A gesture that begins while the other is driving is ignored, all of it.
 */
export function createGestureGate(options: GestureGateOptions): { gesture(gesture: AppGesture): void } {
  let feed: PinchFeed | null = null
  let ignoring: AppGesture['type'] | null = null
  return {
    gesture(g) {
      if (g.phase === 'begin') {
        // A begin ends whatever was ignored before; the router never has two gestures open at once.
        ignoring = null
        const blocked = g.type === 'swipe' ? feed !== null || options.overview() : feed !== null || options.overview() || options.swipes.busy()
        if (blocked) return void (ignoring = g.type)
      }
      if (ignoring === g.type) return
      if (g.type === 'swipe') return options.swipes.gesture(g)
      if (g.phase === 'begin') options.start((feed = createPinchFeed()))
      if (!feed) return
      feed.push(g)
      if (g.phase === 'end' || g.phase === 'cancel') feed = null
    },
  }
}
