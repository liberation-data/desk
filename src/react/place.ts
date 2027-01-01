import { useContext, useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { deskSheetOver, sheetCovering, subscribeSheets, WINDOW_ATTRIBUTE } from '../core/commands.js'
import { OwnerContext } from './context.js'

/*
 * Placing what floats beside a control: a popover, an action sheet, and a control's own list (a pop-up button's, a
 * token field's suggestions). Each is drawn in the body, fixed, so nothing that scrolls around its control (a sheet's
 * body, a popover's panel) cuts it off (desk#529).
 */

/**
 * Calls `onResize` as `element` changes size, and returns how to stop, for an effect to return. Nothing where there
 * is no element or no ResizeObserver. Shared by what is placed or fitted again as its box changes size.
 */
export function observeSize(element: Element | null | undefined, onResize: () => void): (() => void) | undefined {
  if (!element || typeof ResizeObserver === 'undefined') return undefined
  const observer = new ResizeObserver(() => onResize())
  observer.observe(element)
  return () => observer.disconnect()
}

/** What else a panel follows, beyond the viewport and scrolling: see followAnchor. */
export interface Follow {
  /** Its control, or its window: the windows around it are watched. */
  readonly anchor?: Element | null | undefined
  /** Where it was opened (OwnerContext): a sheet that covers it closes it, see closeUnderSheet. */
  readonly owner?: RefObject<HTMLElement | null> | null
  /**
   * Where the focus it holds goes as a sheet covers it, so that sheet gives it back there; a sheet that holds it covers
   * nothing (closeUnderSheet). By default, `anchor`.
   */
  readonly control?: () => Element | null | undefined
  /**
   * Called as a window around it is hidden (minimized) or stops being its desk's key window, and as a sheet covers
   * `owner` (closeUnderSheet).
   */
  readonly onHidden?: () => void
  /** Placed again as this changes size: content that grows after opening (a live note) still fits, or scrolls. */
  readonly content?: Element | null | undefined
}

/**
 * Places `panel` now, and again as the viewport resizes, as anything under it scrolls, and as a window around `anchor`
 * moves or zooms: from the keyboard or a host's menu that fires neither, so each window's frame is watched, every one
 * out to the page's, as desks nest. Drawn above every window, it would sit over one brought in front of its own, or
 * over a desk that no longer shows its window, or over a sheet that opens in its window (desk#536) or over the whole desk
 * (desk#538): `onHidden` is told.
 * Returns how to stop.
 */
export function followAnchor(panel: RefObject<HTMLElement | null>, place: () => void, { anchor, owner, control, onHidden, content }: Follow = {}) {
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
    return at.hasAttribute('data-hidden') || (record.attributeName === 'data-focused' && !at.hasAttribute('data-focused'))
  }
  const watch = typeof MutationObserver === 'undefined' ? null : new MutationObserver(records => (records.some(gone) ? onHidden?.() : place()))
  for (let at = anchor?.closest(`[${WINDOW_ATTRIBUTE}]`); at; at = at.parentElement?.closest(`[${WINDOW_ATTRIBUTE}]`)) {
    watch?.observe(at, { attributes: true, attributeFilter: ['style', 'data-hidden', 'data-focused'] })
  }
  const sheets = closeUnderSheet(panel, owner, () => anchor, () => control?.() ?? anchor, () => onHidden?.())
  const sizes = observeSize(content, place)
  return () => {
    removeEventListener('resize', place)
    document.removeEventListener('scroll', onScroll, true)
    watch?.disconnect()
    sizes?.()
    sheets()
  }
}

// What floats open now, with its control: a press in one is a press in the one that control is in too.
const floats = new Set<{ readonly panel: RefObject<HTMLElement | null>; readonly control: () => Element | null | undefined }>()
// What was pressed (clicked, or a key) in this task, and the control of each float out from it: where an Alert it asks
// was asked from. Read as it happens, before what it chose (a context menu's item) closes.
let pressed: readonly Element[] = []
let listening = false
const outFrom = (from: Element | null | undefined) => {
  const path: Element[] = []
  for (let at = from; at && !path.includes(at); at = [...floats].find(float => float.panel.current?.contains(at!))?.control()) path.push(at)
  return path
}
const press = (event: Event) => {
  pressed = outFrom(event.target as Element)
  setTimeout(() => (pressed = []))
}
// Where each open Alert was asked from: the press that asked it, and where the alert under it was (desk#540).
const alertFrom = new WeakMap<Element, readonly Element[]>()

/**
 * As an Alert attaches to the body: it is asked from what was pressed in this task, if anything was, and from the
 * popover it is rendered in (`inside`), which closing would take it away with it: asked after an `await`, say.
 */
export const askedAlert = (alert: Element, inside?: Element | null) =>
  alertFrom.set(alert, [...pressed, ...outFrom(inside), ...(alertFrom.get(deskSheetOver(alert.ownerDocument.body) as Element) ?? [])])

/**
 * Calls `close` while a sheet covers where what floats in `panel` was opened: drawn above every window, it would sit over
 * that sheet. Where it was opened is one rule for every kind: `owner` (OwnerContext: its window, or the sheet it is in),
 * else `anchor` (its control, or a context menu's opener), else `panel` itself, in the body. A desk-level sheet covers
 * every window, and what was opened outside any (desk#538); a window's sheet covers that window, but not what is in it.
 * Nor does a sheet that holds `control`, the control or the element that opened it: an action sheet a sheet's button
 * opens, drawn beside that sheet, stays open until another sheet covers it. Asked as it opens, once what opens with it
 * is attached, so one asked open under a sheet already up (from a timer, or a host) closes; and as sheets change, so
 * one a sheet opens over closes (desk#536). An Alert is a desk-level sheet too (desk#540), but covers nothing that
 * holds the press that asked it (a popover it is asked from) or the alert itself (askedAlert), nor what the alert under it doesn't cover. The focus it
 * held goes to `control` first, so the sheet gives it back there as it closes. Returns how to stop.
 */
export function closeUnderSheet(panel: RefObject<HTMLElement | null>, owner: RefObject<HTMLElement | null> | null | undefined,
  anchor: () => Element | null | undefined, control: () => Element | null | undefined, close: () => void): () => void {
  const check = () => {
    const at = owner?.current ?? anchor() ?? panel.current
    const over = sheetCovering(at)
    const by = control() ?? null
    if (!over || over.contains(by) || alertFrom.get(over)?.some(from => panel.current?.contains(from))) return
    if (panel.current?.contains(document.activeElement)) (by as HTMLElement | null)?.focus?.({ preventScroll: true })
    close()
  }
  if (!listening) {
    listening = true
    for (const type of ['click', 'keydown']) addEventListener(type, press, true)
  }
  const float = { panel, control }
  floats.add(float)
  // After this commit: a sheet it opens with (an action sheet in it, asked open as it opens) has its panel by then.
  let live = true
  queueMicrotask(() => live && check())
  const stop = subscribeSheets(check)
  return () => {
    live = false
    floats.delete(float)
    stop()
  }
}

const POPOVER_GAP = 6
const POPOVER_MARGIN = 8

/**
 * The room inside the window `anchor` is in (or the viewport, without one) and inside the viewport, less a margin. Inside
 * the window's padding too: a bare one on a phone runs to the screen's edges and pads itself clear of its safe area (#608).
 */
export function windowBounds(anchor: Element | null) {
  const at = anchor?.closest(`[${WINDOW_ATTRIBUTE}]`)
  const frame = at?.getBoundingClientRect()
  const style = at ? getComputedStyle(at) : null
  const pad = (side: 'Top' | 'Right' | 'Bottom' | 'Left') => parseFloat(style?.[`padding${side}`] ?? '') || 0
  return {
    left: Math.max((frame?.left ?? 0) + pad('Left'), 0) + POPOVER_MARGIN,
    top: Math.max((frame?.top ?? 0) + pad('Top'), 0) + POPOVER_MARGIN,
    right: Math.min((frame?.right ?? innerWidth) - pad('Right'), innerWidth) - POPOVER_MARGIN,
    bottom: Math.min((frame?.bottom ?? innerHeight) - pad('Bottom'), innerHeight) - POPOVER_MARGIN,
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
 * its window moves; closed (`close`) as its window is hidden or stops being the key window, or a sheet, the desk's or its
 * window's, opens over it or is up as it opens (followAnchor).
 */
export function useControlList(open: boolean, control: RefObject<HTMLElement | null>, list: RefObject<HTMLElement | null>, close: () => void, shown?: unknown) {
  const hide = useRef(close)
  hide.current = close
  const owner = useContext(OwnerContext)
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
    return followAnchor(list, place, { anchor: at, owner, onHidden: () => hide.current() })
  }, [open, control, list, shown, owner])
}
