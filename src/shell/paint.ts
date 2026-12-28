/**
 * Waiting for the page to paint what it shows now, for a host that changes its own views on what this page tells it
 * (desk#490, desk#491): told sooner, the host could show the page's last frame instead.
 */

/** Whether this page is given animation frames: shown, and with requestAnimationFrame. A hidden page paints nothing. */
export const framesShow = (): boolean => typeof requestAnimationFrame === 'function' && !(typeof document !== 'undefined' && document.hidden)

/** Runs `then` two animation frames on, once what the page shows now is painted; nothing, and asks no second frame, once `still()` is false. */
export const afterPaint = (then: () => void, still: () => boolean): void =>
  void requestAnimationFrame(() => void (still() && requestAnimationFrame(() => still() && then())))
