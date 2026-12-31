import { DECIDE_PX, EDGE_PX, MOSTLY, RUN_PAUSE_MS, pixels, realClock, runPause, scrollsOn, whenLeft } from './wheelRun.js'
import type { RunClock } from './wheelRun.js'

/*
 * PULLING A LIST DOWN PAST ITS TOP, to refresh it.
 *
 * Only a movement that begins with the list at its top is a pull: a scroll that arrives there, its momentum
 * included, is a scroll until it pauses. It must be mostly down, with no modifier key.
 *
 * On a trackpad a page is never told of the fingers lifting, so a pull counts as soon as it has gone far enough,
 * once a run (wheelRun.ts), and the momentum after it is ignored. On a touch screen it counts on lift.
 *
 * A mouse's wheel is no pull, and a wheel event has no device. A notch is a large first step (120 px in Chromium on
 * Linux, 100 on Windows; fewer as the page is zoomed in, so times the page's scale) where a trackpad's run starts with
 * a few px, or it comes in lines or pages. A wheel with finer steps than that can't be told from a trackpad, and pulls.
 *
 * Something inside that uses the wheel or the touch itself says so with `preventDefault`, as for a swipe, or for a
 * touch with a `touch-action` that leaves out panning up and down: a row that is dragged.
 */

/** How far a pull goes before it counts, in px. */
export const PULL_PX = 120
/** How far the content is drawn down: as the pull counts, and while it is held; and at most. */
export const PULL_HELD = 48
export const PULL_MOST = 64
/** A first step this large, in the screen's px, is a mouse wheel's notch: under 100, which a zoomed page's rounding can miss. */
const NOTCH_PX = 99

/** How far down the content is drawn for a pull of [travel] px: less for each px the further it goes. */
export const pullDrawn = (travel: number) => PULL_MOST * (1 - (1 - PULL_HELD / PULL_MOST) ** (travel / PULL_PX))

/** Whether something from [target] up to [root], itself left out, keeps a finger's moves up and down for itself. */
const keepsTouch = (root: Element, target: EventTarget | null) => {
  for (let node = target instanceof Element ? target : null; node && node !== root; node = node.parentElement) {
    // The list goes up as the finger goes down: `pan-up`, not `pan-down`.
    if (!/auto|manipulation|pan-(y|up)/.test(getComputedStyle(node).touchAction || 'auto')) return true
  }
  return false
}

export interface PullHandlers {
  /** The pull has moved: how far down to draw the content, in px (`pullDrawn`). */
  readonly onMove: (drawn: number) => void
  /** It counted: refresh. */
  readonly onPull: () => void
  /** It was let go short of counting: put the content back. */
  readonly onCancel: () => void
}

export interface PullOptions {
  /** Whether a pull may count now; asked as one begins and as it counts. */
  readonly ready?: () => boolean
  /** For tests. */
  readonly clock?: RunClock
}

/** Watches `element`, which scrolls, for pulls down past its top. Returns a stop. */
export function watchPulls(element: HTMLElement, handlers: PullHandlers, options: PullOptions = {}): () => void {
  const ready = options.ready ?? (() => true)
  let state: 'idle' | 'deciding' | 'pulling' | 'done' = 'idle'
  let x = 0
  let y = 0
  /** The furthest down this run has been. */
  let furthest = 0
  let finger: { x: number; y: number } | null = null

  /** Ends the pull, if one is under way, and leaves what is left of the movement to the list: `next` is `idle` once it is over. */
  const finish = (counted: boolean, next: 'idle' | 'done' = 'done') => {
    const was = state
    // Before it is heard, so a stop from inside a handler, or one that throws, leaves nothing to put back.
    state = next
    if (was !== 'pulling') return
    if (counted && ready()) handlers.onPull()
    else handlers.onCancel()
  }
  const pause = runPause(options.clock ?? realClock, RUN_PAUSE_MS, () => finish(false, 'idle'))
  const begin = (target: EventTarget | null) => {
    x = y = furthest = 0
    state = element.scrollTop < EDGE_PX && ready() && !scrollsOn(element, target, 'y', -1) ? 'deciding' : 'done'
  }
  /** Moved to [x], [y] from where it began. Whether it is a pull. */
  const moved = () => {
    if (state === 'deciding') {
      if (Math.abs(x) + Math.abs(y) < DECIDE_PX) return false
      state = y > MOSTLY * Math.abs(x) ? 'pulling' : 'done'
    }
    if (state !== 'pulling') return false
    furthest = Math.max(furthest, y)
    handlers.onMove(pullDrawn(Math.max(0, y)))
    return true
  }

  const onWheel = (event: WheelEvent) => {
    pause.heard()
    // A finger's pull under way is let go: a wheel's steps are no part of it.
    if (finger) finish(false)
    finger = null
    if (state === 'idle') {
      begin(event.target)
      if (event.deltaMode !== 0 || Math.abs(event.deltaY) * devicePixelRatio >= NOTCH_PX) state = 'done'
    }
    if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || (state === 'deciding' && event.defaultPrevented)) return finish(false)
    x -= pixels(event.deltaX, event.deltaMode, element.clientWidth)
    y -= pixels(event.deltaY, event.deltaMode, element.clientHeight)
    if (!moved()) return
    if (y >= PULL_PX) finish(true)
    // Going back, past a tremble: the list scrolls down with it.
    else if (furthest - y >= DECIDE_PX) finish(false)
  }

  const onTouchStart = (event: TouchEvent) => {
    pause.stop()
    // Whatever was under way: a wheel's run, or one finger's pull as a second lands.
    finish(false, 'idle')
    finger = null
    const [first] = event.touches
    if (event.touches.length !== 1 || !first) return
    finger = { x: first.clientX, y: first.clientY }
    begin(event.target)
    if (keepsTouch(element, event.target)) state = 'done'
    event.target?.addEventListener('touchend', onGone)
    event.target?.addEventListener('touchcancel', onGone)
  }
  const onTouchMove = (event: TouchEvent) => {
    const [first] = event.touches
    if (!finger || !first) return
    if (state === 'deciding' && event.defaultPrevented) return finish(false)
    x = first.clientX - finger.x
    y = first.clientY - finger.y
    // The list's own scroll would go with it as it is dragged back up.
    if (moved()) event.preventDefault()
  }
  const lifted = (counted: boolean) => {
    if (!finger) return
    finger = null
    finish(counted, 'idle')
  }
  const onTouchEnd = () => lifted(y >= PULL_PX)
  const onTouchCancel = () => lifted(false)
  /** A row taken away under the finger hears the rest of the touch alone: its lift reaches nothing above it. */
  const onGone = (event: Event) => {
    event.currentTarget?.removeEventListener('touchend', onGone)
    event.currentTarget?.removeEventListener('touchcancel', onGone)
    if (!element.contains(event.target as Node)) lifted(false)
  }

  element.addEventListener('wheel', onWheel, { passive: true })
  element.addEventListener('touchstart', onTouchStart, { passive: true })
  element.addEventListener('touchmove', onTouchMove, { passive: false })
  element.addEventListener('touchend', onTouchEnd)
  element.addEventListener('touchcancel', onTouchCancel)
  const stopLeft = whenLeft(() => finish(false, state === 'idle' ? 'idle' : 'done'))
  return () => {
    pause.stop()
    finish(false)
    stopLeft()
    element.removeEventListener('wheel', onWheel)
    element.removeEventListener('touchstart', onTouchStart)
    element.removeEventListener('touchmove', onTouchMove)
    element.removeEventListener('touchend', onTouchEnd)
    element.removeEventListener('touchcancel', onTouchCancel)
  }
}
