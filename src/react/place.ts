import { useContext, useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { attachedSheet, deskSheetOver, subscribeSheets, WINDOW_ATTRIBUTE } from '../core/commands.js'
import { WindowContext } from './context.js'

/*
 * Placing what floats beside a control: a popover, an action sheet, and a control's own list (a pop-up button's, a
 * token field's suggestions). Each is drawn in the body, fixed, so nothing that scrolls around its control (a sheet's
 * body, a popover's panel) cuts it off (desk#529).
 */

/** What else a panel follows, beyond the viewport and scrolling: see followAnchor. */
export interface Follow {
  /** Its control, or its window: the windows around it are watched. */
  readonly anchor?: Element | null | undefined
  /**
   * Where it was opened: its window's element, or the panel of the sheet it is in (WindowContext's `element`). A sheet
   * that covers this closes it; by default, `anchor`, and without one `panel`, in the body. Read as sheets change, not
   * as it opens: a sheet's panel opening with it is not there yet as its layout effects run.
   */
  readonly owner?: () => Element | null | undefined
  /** Where the focus it holds goes as a sheet covers it, so that sheet gives it back there: by default, `anchor`. */
  readonly control?: () => Element | null | undefined
  /**
   * Called as a window around it is hidden (minimized) or stops being its desk's key window, as a sheet covers `owner`
   * (closeUnderSheet), and as it is `held`.
   */
  readonly onHidden?: () => void
  /** Placed again as this changes size: content that grows after opening (a live note) still fits, or scrolls. */
  readonly content?: Element | null | undefined
  /** Hidden too as it is made inert: an alert opening over it (a desk-level sheet closes it as closeUnderSheet does). */
  readonly held?: boolean
}

/**
 * Places `panel` now, and again as the viewport resizes, as anything under it scrolls, and as a window around `anchor`
 * moves or zooms: from the keyboard or a host's menu that fires neither, so each window's frame is watched, every one
 * out to the page's, as desks nest. Drawn above every window, it would sit over one brought in front of its own, or
 * over a desk that no longer shows its window, or over a sheet that opens in its window (desk#536) or over the whole desk
 * (desk#538): `onHidden` is told.
 * Returns how to stop.
 */
export function followAnchor(panel: RefObject<HTMLElement | null>, place: () => void, { anchor, owner, control, onHidden, content, held }: Follow = {}) {
  place()
  // Scrolling under it moves its control, so it follows. Its own scrolling doesn't: placing it again then would
  // lose where it was scrolled to (see placePopover), so a panel that scrolls could never be scrolled.
  const onScroll = (event: Event) => {
    if (!panel.current?.contains(event.target as Node)) place()
  }
  addEventListener('resize', place)
  document.addEventListener('scroll', onScroll, true)
  const gone = (record: MutationRecord) => {
    const at = record.target as Element
    return at === panel.current ? at.hasAttribute('inert')
      : at.hasAttribute('data-hidden') || (record.attributeName === 'data-focused' && !at.hasAttribute('data-focused'))
  }
  const watch = typeof MutationObserver === 'undefined' ? null : new MutationObserver(records => (records.some(gone) ? onHidden?.() : place()))
  for (let at = anchor?.closest(`[${WINDOW_ATTRIBUTE}]`); at; at = at.parentElement?.closest(`[${WINDOW_ATTRIBUTE}]`)) {
    watch?.observe(at, { attributes: true, attributeFilter: ['style', 'data-hidden', 'data-focused'] })
  }
  if (held && panel.current) watch?.observe(panel.current, { attributes: true, attributeFilter: ['inert'] })
  const sheets = closeUnderSheet(panel, () => owner?.() ?? anchor ?? panel.current, () => control?.() ?? anchor, () => onHidden?.())
  const sizes = typeof ResizeObserver === 'undefined' || !content ? null : new ResizeObserver(() => place())
  if (content) sizes?.observe(content)
  return () => {
    removeEventListener('resize', place)
    document.removeEventListener('scroll', onScroll, true)
    watch?.disconnect()
    sizes?.disconnect()
    sheets()
  }
}

/**
 * Calls `close` as a sheet comes to cover `owner`, where what floats in `panel` was opened, as a shortcut of the window's
 * opens one: drawn above every window, it would sit over that sheet. A sheet `owner` is in isn't covering it
 * (attachedSheet), so what opened in a sheet stays open as that sheet, or another window's, attaches, and closes as a
 * second attaches over it. Nor is one up already as it opens (an action sheet drawn beside the sheet whose button opened
 * it), until another takes its place. A desk-level sheet covers every window, and what was opened outside any (desk#538).
 * The focus it held goes to `control` first, so the sheet gives it back there as it closes (desk#536). Returns how to
 * stop.
 */
export function closeUnderSheet(panel: RefObject<HTMLElement | null>, owner: () => Element | null | undefined, control: () => Element | null | undefined, close: () => void): () => void {
  // A desk-level sheet first: it covers a window's sheet too.
  const covering = () => deskSheetOver(owner() ?? null) ?? attachedSheet(owner() ?? null)
  const under = covering()
  return subscribeSheets(() => {
    const over = covering()
    if (!over || over === under) return
    if (panel.current?.contains(document.activeElement)) (control() as HTMLElement | null | undefined)?.focus?.({ preventScroll: true })
    close()
  })
}

const POPOVER_GAP = 6
const POPOVER_MARGIN = 8

/** The room inside the window `anchor` is in (or the viewport, without one) and inside the viewport, less a margin. */
export function windowBounds(anchor: Element | null) {
  const frame = anchor?.closest(`[${WINDOW_ATTRIBUTE}]`)?.getBoundingClientRect()
  return {
    left: Math.max(frame?.left ?? 0, 0) + POPOVER_MARGIN,
    top: Math.max(frame?.top ?? 0, 0) + POPOVER_MARGIN,
    right: Math.min(frame?.right ?? innerWidth, innerWidth) - POPOVER_MARGIN,
    bottom: Math.min(frame?.bottom ?? innerHeight, innerHeight) - POPOVER_MARGIN,
  }
}

/*
 * A popover floats OVER its window rather than inside it. Drawn in the window's content it made that
 * content taller or wider, so opening an (i) grew a scrollbar or pushed the layout — the window
 * changed size to make room for a note about it. Here it is fixed to the viewport, kept inside the
 * window it belongs to and inside the viewport (a window can reach past the screen's foot), flipped to
 * the other side when its side has no room, and held to the room its side has: what doesn't fit scrolls
 * within it, never off the screen.
 */
export function placePopover(anchor: HTMLElement, element: HTMLElement, placement: 'below' | 'above', align: 'start' | 'end', gap = POPOVER_GAP, cap = Infinity): boolean {
  const box = anchor.getBoundingClientRect()
  const bounds = windowBounds(anchor)
  // Measured at its full height, which means letting go of its limit for a moment: that would reset where it is
  // scrolled to, so that is kept and given back.
  const scrolled = element.scrollTop
  element.style.maxHeight = ''
  const { width, height } = element.getBoundingClientRect()
  const roomBelow = bounds.bottom - box.bottom - gap
  const roomAbove = box.top - bounds.top - gap
  const fits = (side: 'below' | 'above') => height <= (side === 'below' ? roomBelow : roomAbove)
  const other = placement === 'below' ? 'above' : 'below'
  const side = fits(placement) ? placement : fits(other) ? other : roomBelow >= roomAbove ? 'below' : 'above'
  const below = side === 'below'
  const room = Math.max(Math.min(below ? roomBelow : roomAbove, cap), 0)
  const shown = Math.min(height, room)
  const preferred = align === 'start' ? box.left : box.right - width
  const left = Math.max(bounds.left, Math.min(preferred, bounds.right - width))
  element.style.left = `${left}px`
  element.style.top = `${below ? box.bottom + gap : box.top - gap - shown}px`
  // Always held to its room, not only when it overflows now: content that grows later scrolls inside it.
  element.style.maxHeight = `${room}px`
  element.scrollTop = scrolled
  element.dataset.side = side
  // Whether it is shown whole, beside its control: an action sheet that isn't goes to the window's foot instead.
  return shown === height && width <= bounds.right - bounds.left
}

/** The dark scopes of GNOME's shell (looks.css): a list opened from one is marked, so it is drawn dark as its menus are. */
const SHELL = '.desk-menubar, .desk-dock, .desk-widget[data-front]'

/**
 * A control's list drawn as a popover is: placed beside `control` (below it, or above when it fits there and not below), at
 * least as wide, its start at the control's start in either direction, kept inside the window and held to its room
 * there, and no taller than 40% of the viewport, as before. Placed again as `shown` changes (new suggestions), and as
 * its window moves; closed (`close`) as its window is hidden or stops being the key window, or a sheet opens over it, the
 * desk's or its window's (followAnchor).
 */
export function useControlList(open: boolean, control: RefObject<HTMLElement | null>, list: RefObject<HTMLElement | null>, close: () => void, shown?: unknown) {
  const hide = useRef(close)
  hide.current = close
  const owner = useContext(WindowContext)?.element
  useLayoutEffect(() => {
    const at = control.current
    const element = list.current
    if (!open || !at || !element) return
    // Drawn in the body, so what it took from where it was is given it here: the direction it reads in, and a shell's dark set.
    const dir = getComputedStyle(at).direction
    element.dir = dir
    element.toggleAttribute('data-desk-shell', !!at.closest(SHELL))
    const place = () => {
      element.style.minWidth = `${at.getBoundingClientRect().width}px`
      placePopover(at, element, 'below', dir === 'rtl' ? 'end' : 'start', 4, innerHeight * 0.4)
    }
    return followAnchor(list, place, { anchor: at, owner: () => owner?.current, onHidden: () => hide.current(), held: true })
  }, [open, control, list, shown, owner])
}
