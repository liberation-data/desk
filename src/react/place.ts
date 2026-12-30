import { useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { WINDOW_ATTRIBUTE } from '../core/commands.js'

/*
 * Placing what floats beside a control: a popover, an action sheet, and a control's own list (a pop-up button's, a
 * token field's suggestions). Each is drawn in the body, fixed, so nothing that scrolls around its control (a sheet's
 * body, a popover's panel) cuts it off (desk#529).
 */

/** Places `panel` now, and again when the viewport resizes or anything under it scrolls; returns how to stop. */
export function followAnchor(panel: RefObject<HTMLElement | null>, place: () => void) {
  place()
  // Scrolling under it moves its control, so it follows. Its own scrolling doesn't: placing it again then would
  // lose where it was scrolled to (see placePopover), so a panel that scrolls could never be scrolled.
  const onScroll = (event: Event) => {
    if (!panel.current?.contains(event.target as Node)) place()
  }
  addEventListener('resize', place)
  document.addEventListener('scroll', onScroll, true)
  return () => {
    removeEventListener('resize', place)
    document.removeEventListener('scroll', onScroll, true)
  }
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
 * its window moves; closed (`close`) as its window is hidden, as when minimized.
 */
export function useControlList(open: boolean, control: RefObject<HTMLElement | null>, list: RefObject<HTMLElement | null>, close: () => void, shown?: unknown) {
  const hide = useRef(close)
  hide.current = close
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
    const unfollow = followAnchor(list, place)
    // A window moved, zoomed or minimized from the keyboard or a host's menu fires no scroll or resize: its frame is watched.
    const frame = at.closest(`[${WINDOW_ATTRIBUTE}]`)
    const watch = frame && typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => (frame.hasAttribute('data-hidden') ? hide.current() : place()))
      : null
    if (frame) watch?.observe(frame, { attributes: true, attributeFilter: ['style', 'data-hidden'] })
    return () => {
      unfollow()
      watch?.disconnect()
    }
  }, [open, control, list, shown])
}
