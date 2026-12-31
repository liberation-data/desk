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
