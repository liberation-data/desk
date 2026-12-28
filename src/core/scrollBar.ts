/*
 * HOW MUCH ROOM A SCROLL BAR TAKES (desk#497).
 *
 * A Mac's scroll bars, and GNOME's with overlay scrolling on, are drawn over the content and take no room. Windows'
 * and GNOME's with overlay scrolling off always show, and take their own ~15 px from the box that scrolls. Desk keeps
 * a scrolling list's words `--desk-scroll-room` from its edge on every platform (HIG §2), so under a bar that takes
 * room a narrow panel has that much less for them: a side panel whose narrowest width was chosen to hold its rows
 * cuts its labels once it scrolls. The bar's width in CSS px changes with the page's zoom (15 px at 100%, 26 at
 * 58%, 7 at 200%, measured in Electron), so it is measured again when the zoom changes.
 */

/** The custom property on the root that holds a classic scroll bar's width, in px: `0px` where bars take no room. */
export const SCROLL_BAR_TOKEN = '--desk-scroll-bar'

/** Each class's width, at the zoom it was measured at. */
const measured = new Map<string, number>()

/**
 * The width, in px, of the scroll bar a box with `className` draws here (the class's own scroll-bar styles count):
 * 0 where bars are drawn over the content, and 0 with no page to measure in or while it is hidden (asked again
 * then). Measured once per class and zoom, in a box out of sight that is removed again.
 */
export function scrollBarWidth(className = ''): number {
  if (typeof document === 'undefined' || !document.body) return 0
  const key = `${globalThis.devicePixelRatio ?? 1} ${className}`
  const known = measured.get(key)
  if (known !== undefined) return known
  const box = document.createElement('div')
  box.className = className
  box.setAttribute('aria-hidden', 'true')
  box.style.cssText = 'position:absolute;inset-block-start:-1000px;inline-size:100px;block-size:100px;overflow:scroll;visibility:hidden;border:0;padding:0'
  document.body.append(box)
  const width = Math.max(0, box.offsetWidth - box.clientWidth)
  // A box with no width was not laid out (the page hidden, `display: none`): its 0 is not kept, so it is asked again.
  if (box.offsetWidth) measured.set(key, width)
  box.remove()
  return width
}

/**
 * Calls `listener` each time the page's zoom (its `devicePixelRatio`) changes, until the returned function is
 * called. Nothing where the page can't say.
 */
export function watchZoom(listener: () => void): () => void {
  if (typeof matchMedia !== 'function') return () => {}
  const now = () => globalThis.devicePixelRatio ?? 1
  let query: MediaQueryList | null = null
  let ratio = now()
  const watch = () => {
    query?.removeEventListener('change', changed)
    // A query true at this ratio only: it changes once the ratio does, and is asked again at the new one.
    query = matchMedia(`(resolution: ${ratio}dppx)`)
    query.addEventListener('change', changed)
  }
  const changed = () => {
    // Only a new ratio: a change said at the same one asks nothing again (nor re-arms within its own dispatch).
    if (now() === ratio) return
    ratio = now()
    watch()
    listener()
  }
  watch()
  return () => query?.removeEventListener('change', changed)
}

/** How many are keeping the token on each root: it comes off as the last of them stops. */
const holders = new WeakMap<HTMLElement, number>()

/**
 * Keeps `--desk-scroll-bar` on the root at a plain box's scroll-bar width (`scrollBarWidth()`), measured again as
 * the zoom changes, until the returned function is called; then, once no one else keeps it there (a second
 * `DeskProvider` on the page), it is taken off, back to tokens.css's `0px`.
 * `DeskProvider` does it for every Desk app; a page without one calls it itself.
 */
export function showScrollBar(root: HTMLElement = document.documentElement): () => void {
  holders.set(root, (holders.get(root) ?? 0) + 1)
  const show = () => root.style.setProperty(SCROLL_BAR_TOKEN, `${scrollBarWidth()}px`)
  const doc = root.ownerDocument
  // Before the body there is nothing to measure in: once it is there.
  const early = !doc.body
  if (early) doc.addEventListener('DOMContentLoaded', show, { once: true })
  else show()
  const stop = watchZoom(show)
  let stopped = false
  return () => {
    // Stopped twice counts once, so it never comes off while another still keeps it.
    if (stopped) return
    stopped = true
    stop()
    if (early) doc.removeEventListener('DOMContentLoaded', show)
    const left = holders.get(root)! - 1
    holders.set(root, left)
    if (!left) root.style.removeProperty(SCROLL_BAR_TOKEN)
  }
}
