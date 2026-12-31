/*
 * A RUN OF WHEEL STEPS, as `swipe.ts` and `pull.ts` read them.
 *
 * Chromium hands a page a trackpad's two-finger movement as wheel events, with no begin or end: a movement is a
 * run of them, ended by a pause. A Mac's momentum after the fingers lift is part of the run.
 */

/** The pause that ends a run, in ms. */
export const RUN_PAUSE_MS = 120
/** How far a run must go before it is one thing or another, in px, and how much further one way than the other. */
export const DECIDE_PX = 6
export const MOSTLY = 1.5
/** A line of a wheel in px, as Chromium scrolls one. */
const LINE_PX = 40

/** A wheel step in px: they come in lines or pages from some mice and browsers. [page] is a page's px. */
export const pixels = (delta: number, mode: number, page: number) => (mode === 1 ? delta * LINE_PX : mode === 2 ? delta * page : delta)

/** The time, and a delay that returns its cancel; a test gives its own. */
export interface RunClock {
  readonly now: () => number
  readonly later: (run: () => void, ms: number) => () => void
}
export const realClock: RunClock = { now: () => performance.now(), later: (run, ms) => clearTimeout.bind(null, setTimeout(run, ms)) }

/** Calls [ended] once nothing has been heard for [ms]: `heard` at each step, `stop` when the run ends some other way. */
export function runPause(clock: RunClock, ms: number, ended: () => void) {
  let cancel: (() => void) | null = null
  const stop = () => {
    cancel?.()
    cancel = null
  }
  return { heard: () => (stop(), void (cancel = clock.later(ended, ms))), stop }
}

/** Calls [left] as the window is left mid-run, by the keyboard or hidden. Returns a stop. */
export function whenLeft(left: () => void): () => void {
  const hidden = () => document.visibilityState === 'hidden' && left()
  addEventListener('blur', left)
  document.addEventListener('visibilitychange', hidden)
  return () => {
    removeEventListener('blur', left)
    document.removeEventListener('visibilitychange', hidden)
  }
}

/**
 * How near its end a scroller counts as there, in px: at a fractional zoom `scrollLeft` stops short of a whole px, and
 * `scrollWidth` can round a px past `clientWidth` with nothing to scroll.
 */
export const EDGE_PX = 1

/**
 * Whether an element from [target] up to [root], itself left out, can still scroll along [axis] the way [by] goes: one
 * with overflow it scrolls, not yet at that end. Right-to-left scrollers count from their right edge, as Chromium has them.
 */
export function scrollsOn(root: Element, target: EventTarget | null, axis: 'x' | 'y', by: number): boolean {
  if (by === 0 || typeof Element === 'undefined' || !(target instanceof Element)) return false
  for (let node: Element | null = target; node && node !== root; node = node.parentElement) {
    const room = axis === 'x' ? node.scrollWidth - node.clientWidth : node.scrollHeight - node.clientHeight
    if (room <= EDGE_PX) continue
    const style = getComputedStyle(node)
    const overflow = axis === 'x' ? style.overflowX : style.overflowY
    if (overflow !== 'auto' && overflow !== 'scroll') continue
    const at = axis === 'y' ? node.scrollTop : style.direction === 'rtl' ? node.scrollLeft + room : node.scrollLeft
    if (by < 0 ? at >= EDGE_PX : at <= room - EDGE_PX) return true
  }
  return false
}

/*
 * PULLING A LIST DOWN PAST ITS TOP, to refresh it.
 *
 * Only a movement that begins with the list at its top is a pull: a scroll that arrives there, its momentum
 * included, is a scroll until it pauses. It must be mostly down, with no modifier key.
 *
 * On a trackpad a page is never told of the fingers lifting, so a pull counts as soon as it has gone far enough,
 * once a run, and the momentum after it is ignored. On a touch screen it counts on lift.
 *
 * A mouse's wheel is no pull, and a wheel event has no device. A notch is a large first step (120 px in Chromium on
 * Linux, 100 on Windows; fewer as the page is zoomed in, `isNotch`) where a trackpad's run starts with a few px, or it
 * comes in lines or pages. A wheel with finer steps than that can't be told from a trackpad, and pulls.
 *
 * Something inside that uses the wheel or the touch itself says so with `preventDefault`, as for a swipe, or for a
 * touch with a `touch-action` that leaves out panning up and down: a row that is dragged.
 */

/** How far a pull goes before it counts, in px. */
export const PULL_PX = 120
/** How far the content is drawn down: as the pull counts, and while it is held; and at most. */
export const PULL_HELD = 48
export const PULL_MOST = 64
/** A mouse wheel's notch in Chromium, in px of an unzoomed page: on Windows and on Linux. */
const NOTCHES = [100, 120]

/**
 * Whether a run's first step is a mouse wheel's: a notch or more at once. Zoomed in, a page is given a notch divided by
 * the zoom, so a smaller step is one if it is a whole number of notches in the screen's px, and straight up. Size alone
 * would not do there: on a dense screen a trackpad's quick run starts as large, but seldom on that very px. Zoomed in on
 * a screen scaled by a fraction, a notch can be missed, and pulls: any looser and more of a trackpad's would be lost.
 */
const isNotch = (event: WheelEvent) => {
  const step = Math.abs(event.deltaY)
  const onScreen = step * devicePixelRatio
  return (
    event.deltaMode !== 0 ||
    step >= NOTCHES[0]! ||
    (event.deltaX === 0 && onScreen > 99.9 && NOTCHES.some(notch => Math.abs(onScreen - Math.round(onScreen / notch) * notch) < 0.01))
  )
}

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
  /** Whether it is on its way back up, past a tremble. */
  const goingBack = () => furthest - y >= DECIDE_PX
  /** Moved to [x], [y] from where it began. Whether it is a pull: not once its list has left its top, by rows put in above it or by the app. */
  const moved = () => {
    if (state === 'deciding') {
      if (Math.abs(x) + Math.abs(y) < DECIDE_PX) return false
      state = y > MOSTLY * Math.abs(x) ? 'pulling' : 'done'
    }
    if (state !== 'pulling') return false
    furthest = Math.max(furthest, y)
    if (element.scrollTop >= DECIDE_PX) {
      finish(false)
      return false
    }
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
      if (isNotch(event)) state = 'done'
    }
    if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || (state === 'deciding' && event.defaultPrevented)) return finish(false)
    x -= pixels(event.deltaX, event.deltaMode, element.clientWidth)
    y -= pixels(event.deltaY, event.deltaMode, element.clientHeight)
    if (!moved()) return
    // Going back, the list scrolls down with it.
    if (goingBack()) finish(false)
    else if (y >= PULL_PX) finish(true)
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
  // Dragged back up, the list goes back with the finger, and a lift on the way lets go.
  const onTouchEnd = () => lifted(y >= PULL_PX && !goingBack())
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
