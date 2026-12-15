import { WINDOW_ATTRIBUTE } from './commands.js'
import type { AppGesture } from './hosted.js'

/*
 * A TWO-FINGER SWIPE ON THE DESKTOP BACKGROUND, WITH ALT HELD.
 *
 * Only a swipe begun with Alt (Option on a Mac) held is a gesture: a plain two-finger swipe is the
 * page's, sideways scrolling and the browser's back and forward, and is never taken. Ctrl would be a
 * pinch (below), and Shift and Super are the system's.
 *
 * Chromium hands a page a trackpad's two-finger movement as wheel events, with no begin or end: a
 * swipe is a run of them, mostly sideways, ended by a pause. So a run that starts on the background
 * and goes sideways first is a swipe, and is passed on as begin, moves and end; one that starts in a
 * window, or goes up and down first, is scrolling, and is left alone until it pauses. Three and four
 * fingers never reach a page: the OS keeps them.
 *
 * Wheel steps come in pixels from a trackpad on every platform Chromium runs on, but in lines or
 * pages from some mice and other browsers: all are turned into pixels. Shift with a wheel is a
 * mouse's sideways scroll, not a swipe. Nothing else tells a mouse from a trackpad here (a wheel event has
 * no device), so a tilt or high-resolution wheel's sideways scroll with Alt held is passed on too: a host decides, from
 * its native input, which swipes were a trackpad's. On a Mac the trackpad's momentum arrives as more wheel
 * events after the fingers lift; they are taken as part of the swipe, which ends when they stop.
 *
 * A pinch comes as wheel events too, with `ctrlKey` set and the pinch in `deltaY`: Chromium zooms a
 * page by e^(−deltaY/100) a step. One that starts on the background is passed on as a pinch, its scale
 * the product of the steps, from when it has pinched in past where it started (a spread on the background
 * is only kept from zooming the page); one in a window is the window's (its zoom), and is left alone. A mouse's ctrl+wheel
 * comes the same way, a notch (100 px) at a time: one notch down is far enough to open the overview.
 *
 * A wheel something on the background has used is its, not a gesture (#281): a graph canvas that pans and zooms on
 * the wheel says so with `preventDefault`, and a list or canvas that can still scroll sideways takes a sideways run.
 * Either, heard before the run is decided, leaves the whole run to the page until it pauses, so one that reaches its
 * edge mid-way starts no swipe then.
 */

export interface SwipeOptions {
  /** Whether a run that starts on this element is the background's; by default, anything outside a window or the widget list. */
  readonly isBackground?: (target: EventTarget | null) => boolean
  /**
   * When a pinch is passed on: once it has pinched in past where it started, so a spread on an app's
   * background opens nothing (`'inward'`, the default); or at its first step either way (`'any'`), for
   * a surface already showing what the pinch drives.
   */
  readonly pinchBegins?: 'inward' | 'any'
  /** The pause that ends a swipe or a pinch, in ms. */
  readonly endAfterMs?: number
  /** For tests: the time, and a delay that returns its cancel. */
  readonly clock?: { readonly now: () => number; readonly later: (run: () => void, ms: number) => () => void }
}

/** How far a run must go before it is a swipe or a scroll, in px, and how much more sideways than up and down. */
const DECIDE_PX = 6
const SIDEWAYS = 1.5
/** A line of a wheel in px, as Chromium scrolls one. */
const LINE_PX = 40
/** How far a pinch's scale may go either way: a thousandfold. */
const MAX_SCALE = 1000
/** How far back the lift-off speed is measured, in ms. */
const VELOCITY_MS = 80

const pixels = (delta: number, mode: number, page: number) => (mode === 1 ? delta * LINE_PX : mode === 2 ? delta * page : delta)

/**
 * How near its end a scroller counts as there, in px: at a fractional zoom `scrollLeft` stops short of a whole px, and
 * `scrollWidth` can round a px past `clientWidth` with nothing to scroll.
 */
const EDGE_PX = 1

/**
 * Whether an element from [target] up to [root] can still scroll sideways the way [dx] goes: one with sideways
 * overflow it scrolls, not yet at that end. Right-to-left scrollers count from their right edge, as Chromium has them.
 */
const scrollsSideways = (root: Element, target: EventTarget | null, dx: number) => {
  if (dx === 0 || typeof Element === 'undefined' || !(target instanceof Element)) return false
  for (let node: Element | null = target; node && node !== root; node = node.parentElement) {
    const room = node.scrollWidth - node.clientWidth
    if (room <= EDGE_PX) continue
    const style = getComputedStyle(node)
    if (style.overflowX !== 'auto' && style.overflowX !== 'scroll') continue
    const at = style.direction === 'rtl' ? node.scrollLeft + room : node.scrollLeft
    if (dx < 0 ? at >= EDGE_PX : at <= room - EDGE_PX) return true
  }
  return false
}

const outsideWindows = (target: EventTarget | null) =>
  typeof Element !== 'undefined' && target instanceof Element && !target.closest(`[${WINDOW_ATTRIBUTE}], .desk-widget-list`)

/** Watches `element` for swipes and pinches that start on its background and passes each on. Returns a stop. */
export function watchSwipes(element: HTMLElement, send: (gesture: AppGesture) => void, options: SwipeOptions = {}): () => void {
  const isBackground = options.isBackground ?? outsideWindows
  const endAfter = options.endAfterMs ?? 120
  const inwardOnly = options.pinchBegins !== 'any'
  const clock = options.clock ?? { now: () => performance.now(), later: (run, ms) => clearTimeout.bind(null, setTimeout(run, ms)) }
  let state: 'idle' | 'deciding' | 'swiping' | 'scrolling' = 'idle'
  let x = 0
  let y = 0
  /** Where the run under way started, for the scrollers under it. */
  let from: EventTarget | null = null
  let samples: { at: number; x: number }[] = []
  let cancelEnd: (() => void) | null = null
  let pinch: 'idle' | 'pinching' | 'elsewhere' = 'idle'
  /** Whether the pinch has been passed on: by default not until it has pinched in past its start. */
  let begun = false
  let scale = 1

  const velocity = () => {
    const last = samples.at(-1)
    const first = last && samples.find(s => last.at - s.at <= VELOCITY_MS)
    return last && first && last.at > first.at ? ((last.x - first.x) * 1000) / (last.at - first.at) : 0
  }
  const sample = (value: number) => {
    samples.push({ at: clock.now(), x: value })
    if (samples.length > 32) samples.shift()
  }
  const finish = (phase: 'end' | 'cancel') => {
    cancelEnd?.()
    cancelEnd = null
    const speed = phase === 'end' ? { velocity: velocity() } : {}
    const last: AppGesture | null =
      state === 'swiping' ? { type: 'swipe', phase, delta: x, ...speed } : pinch === 'pinching' && begun ? { type: 'pinch', phase, scale, ...speed } : null
    // At rest before it is heard, so a stop from inside the send finds nothing left to put back.
    state = 'idle'
    pinch = 'idle'
    begun = false
    x = y = 0
    from = null
    scale = 1
    samples = []
    if (last) send(last)
  }
  const later = () => {
    cancelEnd?.()
    cancelEnd = clock.later(() => finish('end'), endAfter)
  }

  const onPinch = (event: WheelEvent) => {
    // Mid-swipe or mid-scroll, a pinch waits for the pause; on the background, it is still not the page's zoom.
    if (state !== 'idle') return void (isBackground(event.target) && event.preventDefault())
    later()
    if (pinch === 'idle') pinch = isBackground(event.target) ? 'pinching' : 'elsewhere'
    // Used before it was passed on (a canvas's zoom, #281): the page's, until the pause.
    if (pinch === 'pinching' && !begun && event.defaultPrevented) pinch = 'elsewhere'
    if (pinch === 'elsewhere') return
    // The background's: not the page's zoom, a spread included.
    event.preventDefault()
    // Held to a finite, positive range: a free-spinning wheel never reaches 0 or Infinity, which a host refuses.
    scale = Math.min(MAX_SCALE, Math.max(1 / MAX_SCALE, scale * Math.exp(-pixels(event.deltaY, event.deltaMode, element.clientHeight || innerHeight) / 100)))
    if (!begun) {
      if (scale >= 1 && inwardOnly) return
      begun = true
      send({ type: 'pinch', phase: 'begin', scale: 1 })
      // Stopped from inside the begin's send: it was cancelled, so no move comes after.
      if (pinch !== 'pinching') return
    }
    sample(scale)
    send({ type: 'pinch', phase: 'move', scale })
  }

  const onWheel = (event: WheelEvent) => {
    if (event.shiftKey) return
    if (event.ctrlKey) return onPinch(event)
    // Mid-pinch, a swipe waits for the pause; on the background, it is still not the browser's back and forward.
    if (pinch !== 'idle') return void (isBackground(event.target) && event.preventDefault())
    later()
    // Decided as it starts: once begun with Alt, letting go mid-swipe (or a Mac's momentum after it) still moves.
    if (state === 'idle') {
      state = isBackground(event.target) && event.altKey ? 'deciding' : 'scrolling'
      from = event.target
    }
    // Used before it was decided (a canvas's pan, #281): the page's, until the pause.
    if (state === 'deciding' && event.defaultPrevented) state = 'scrolling'
    if (state === 'scrolling') return
    x += pixels(event.deltaX, event.deltaMode, element.clientWidth || innerWidth)
    y += pixels(event.deltaY, event.deltaMode, element.clientHeight || innerHeight)
    if (state === 'deciding') {
      if (Math.abs(x) + Math.abs(y) < DECIDE_PX) return
      if (Math.abs(x) <= SIDEWAYS * Math.abs(y)) return void (state = 'scrolling')
      // Something under it can still scroll that way: its scroll, not a swipe (#281).
      if (scrollsSideways(element, from, x)) return void (state = 'scrolling')
      state = 'swiping'
      send({ type: 'swipe', phase: 'begin', delta: 0, alt: true })
      // Stopped as the begin was heard: it was cancelled, so no move comes after.
      if (state !== 'swiping') return
    }
    // The background's to move now: not the browser's back and forward.
    event.preventDefault()
    sample(x)
    send({ type: 'swipe', phase: 'move', delta: x })
  }
  // Leaving the window mid-swipe leaves it unfinished: the host puts things back.
  const onLeave = () => finish('cancel')
  const onVisibility = () => document.visibilityState === 'hidden' && finish('cancel')

  element.addEventListener('wheel', onWheel, { passive: false })
  addEventListener('blur', onLeave)
  document.addEventListener('visibilitychange', onVisibility)
  return () => {
    finish('cancel')
    element.removeEventListener('wheel', onWheel)
    removeEventListener('blur', onLeave)
    document.removeEventListener('visibilitychange', onVisibility)
  }
}
