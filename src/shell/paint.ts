/**
 * Waiting for the page to paint what it shows now, for a host that changes its own views on what this page tells it
 * (desk#490, desk#491): told sooner, the host could show the page's last frame instead.
 */

/** Whether this page is given animation frames: shown, and with requestAnimationFrame. A hidden page paints nothing. */
export const framesShow = (): boolean => typeof requestAnimationFrame === 'function' && !(typeof document !== 'undefined' && document.hidden)

/**
 * Runs `then` two animation frames on, once what the page shows now is painted, while `slot` still holds this wait:
 * a later wait in the same slot, or a slot set to null, drops it, and it then asks for no second frame.
 */
export const afterPaint = (slot: { current: object | null }, then: () => void): void => {
  const mine = {}
  slot.current = mine
  const still = () => slot.current === mine
  requestAnimationFrame(() => void (still() && requestAnimationFrame(() => still() && ((slot.current = null), then()))))
}
