import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, ReactElement, ReactNode, RefObject } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { addCommandBarrier, attachSheet, deskWindow, WINDOW_ATTRIBUTE } from '../core/commands.js'
import { Button, returnPerformsDefault } from './controls.js'
import { useOptionalDesk, useWindowId, WindowContext } from './context.js'
import { hasLayerAbove, tabbable, useFocusTrap, useLayer } from './layers.js'
import { useMediaQuery } from './mediaQuery.js'
import { missingProvider } from './missingProvider.js'

/*
 * Interruption, least to most (HIG.md §7): a popover belongs to one control, a
 * sheet to one window, an alert to the whole app, and a toast interrupts nothing.
 *
 * Escape always dismisses the topmost layer, so overlays share one stack rather
 * than each listening for their own key.
 */

/* ── Popover: a small task tied to one control ── */

export interface PopoverTriggerProps {
  readonly ref: RefObject<HTMLButtonElement | null>
  readonly 'aria-haspopup': 'dialog'
  readonly 'aria-expanded': boolean
  readonly onClick: () => void
}

export interface PopoverProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  /** The accessible name of the popover. */
  readonly label: string
  /** Renders the control the popover hangs from; spread the props it is given. */
  readonly trigger: (props: PopoverTriggerProps) => ReactElement
  readonly placement?: 'below' | 'above'
  readonly align?: 'start' | 'end'
  readonly children: ReactNode
}

/**
 * A small task tied to one control (HIG.md §7): non-modal, so a press outside or Escape closes it, while focus
 * is held inside it and goes back to the control on the way out.
 */
export function Popover({ open, onOpenChange, label, trigger, placement = 'below', align = 'start', children }: PopoverProps) {
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  useLayer(id, open, () => onOpenChange(false))
  useFocusTrap(panel, open)

  useDismissOutside(id, open, panel, button, () => onOpenChange(false))

  const place = useCallback(() => {
    const anchor = button.current
    const element = panel.current
    if (anchor && element) placePopover(anchor, element, placement, align)
  }, [placement, align])

  // Measured once it exists, then kept beside its control while anything under it scrolls, and placed again
  // when what it shows changes size: content that grows after opening (a live note) still fits, or scrolls.
  useLayoutEffect(() => {
    if (!open) return
    const unfollow = followAnchor(panel, place)
    const content = panel.current?.firstElementChild
    const observer = typeof ResizeObserver === 'undefined' || !content ? null : new ResizeObserver(() => place())
    if (observer && content) observer.observe(content)
    return () => {
      unfollow()
      observer?.disconnect()
    }
  }, [open, place])

  return (
    <span className="desk-popover-anchor">
      {trigger({ ref: button, 'aria-haspopup': 'dialog', 'aria-expanded': open, onClick: () => onOpenChange(!open) })}
      {open && typeof document !== 'undefined' && createPortal(
        // Focusable, so the focus trap can land on it when it holds nothing to tab to, and the arrow and page
        // keys then scroll it.
        <div ref={panel} role="dialog" aria-label={label} className="desk-popover" data-placement={placement} data-align={align} tabIndex={-1}>
          <div className="desk-popover-content">{children}</div>
        </div>,
        document.body,
      )}
    </span>
  )
}

/**
 * Dismisses on a press outside `panel` and the control it hangs from. A press in a layer opened above it (a
 * context menu, a popover of its own) is not outside: that layer is drawn in the body, apart from this one, and
 * the press is its to handle, so this stays open beneath it.
 */
function useDismissOutside(id: string, open: boolean, panel: RefObject<HTMLElement | null>, control: RefObject<HTMLElement | null> | undefined, onDismiss: () => void) {
  const dismiss = useRef(onDismiss)
  dismiss.current = onDismiss
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (panel.current?.contains(target) || control?.current?.contains(target) || hasLayerAbove(id)) return
      dismiss.current()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [id, open, panel, control])
}

/** Places `panel` now, and again when the viewport resizes or anything under it scrolls; returns how to stop. */
function followAnchor(panel: RefObject<HTMLElement | null>, place: () => void) {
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
function windowBounds(anchor: Element | null) {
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
function placePopover(anchor: HTMLElement, element: HTMLElement, placement: 'below' | 'above', align: 'start' | 'end'): boolean {
  const box = anchor.getBoundingClientRect()
  const bounds = windowBounds(anchor)
  // Measured at its full height, which means letting go of its limit for a moment: that would reset where it is
  // scrolled to, so that is kept and given back.
  const scrolled = element.scrollTop
  element.style.maxHeight = ''
  const { width, height } = element.getBoundingClientRect()
  const roomBelow = bounds.bottom - box.bottom - POPOVER_GAP
  const roomAbove = box.top - bounds.top - POPOVER_GAP
  const fits = (side: 'below' | 'above') => height <= (side === 'below' ? roomBelow : roomAbove)
  const other = placement === 'below' ? 'above' : 'below'
  const side = fits(placement) ? placement : fits(other) ? other : roomBelow >= roomAbove ? 'below' : 'above'
  const below = side === 'below'
  const room = Math.max(below ? roomBelow : roomAbove, 0)
  const shown = Math.min(height, room)
  const preferred = align === 'start' ? box.left : box.right - width
  const left = Math.max(bounds.left, Math.min(preferred, bounds.right - width))
  element.style.left = `${left}px`
  element.style.top = `${below ? box.bottom + POPOVER_GAP : box.top - POPOVER_GAP - shown}px`
  // Always held to its room, not only when it overflows now: content that grows later scrolls inside it.
  element.style.maxHeight = `${room}px`
  element.scrollTop = scrolled
  element.dataset.side = side
  // Whether it is shown whole, beside its control: an action sheet that isn't goes to the window's foot instead.
  return shown === height && width <= bounds.right - bounds.left
}

/* ── Sheet: a task that belongs to one window, and blocks only that window; with no window, the desk's ── */

/** How many desk sheets hold each element they made inert, so one closing doesn't free what another still holds. */
const deskHolds = new Map<Element, number>()

/**
 * Makes everything else on the page inert while a desk-level sheet is up, as a modal dialog does: the dock,
 * the menu bar and the windows can be neither pressed nor reached with Tab. Returns a function that gives back
 * only what it took, so an overlay opened above it, and anything inert already, are left as they are. Holds are
 * counted: with two desk sheets up, what both hold stays inert until both have closed, in either order.
 */
function holdDesk(scrim: HTMLElement | null): (() => void) | undefined {
  if (!scrim) return undefined
  const held = [...document.body.children].filter(
    element => !element.contains(scrim) && (deskHolds.has(element) || !element.hasAttribute('inert')),
  )
  for (const element of held) {
    deskHolds.set(element, (deskHolds.get(element) ?? 0) + 1)
    element.setAttribute('inert', '')
  }
  return () => {
    for (const element of held) {
      const holds = (deskHolds.get(element) ?? 1) - 1
      if (holds > 0) {
        deskHolds.set(element, holds)
        continue
      }
      deskHolds.delete(element)
      element.removeAttribute('inert')
    }
  }
}

/**
 * Modal to the whole desk while `active`: the rest of the page is held inert (see holdDesk), and given back as it
 * closes, in the same commit, so focus can return to the opener (an inert one can't take it). Returns the scrim's
 * key handler, which keeps its keys its own: a shortcut must not reach the menu bar or the desk behind it.
 */
function useModalToDesk(scrim: RefObject<HTMLElement | null>, active: boolean) {
  useLayoutEffect(() => (active ? holdDesk(scrim.current) : undefined), [active, scrim])
  return active ? (event: ReactKeyboardEvent) => event.stopPropagation() : undefined
}

export interface SheetProps {
  readonly open: boolean
  readonly onDismiss: () => void
  readonly title: string
  readonly description?: ReactNode
  /** Buttons, trailing-aligned. Cancel before the default button (`intent="default"`), which Return performs. A destructive button is never the default, and never where focus starts: where it would be the first stop (no field before it), focus starts on Cancel. */
  readonly actions?: ReactNode
  readonly children?: ReactNode
}

/**
 * A task that belongs to one window, and blocks only that window. Rendered where no window is (a "New …" form
 * that comes before the window it makes), it is the desk's sheet instead: centred on the page, modal to the
 * whole desk, dock and menu bar included, and focus goes back to whatever opened it.
 */
export function Sheet({ open, onDismiss, title, description, actions, children }: SheetProps) {
  const id = useId()
  const panel = useRef<HTMLDivElement>(null)
  const windowId = useWindowId()
  const desk = useOptionalDesk()
  // A sheet blocks its own window and nothing else, so it lives inside that window. It is
  // found in the document rather than through a ref: a window's ref is attached after the
  // effects of the content it holds have already run.
  const [host, setHost] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (!open) {
      setHost(null)
      return
    }
    const element = windowId ? deskWindow(desk, windowId) : null
    setHost(element instanceof HTMLElement ? element : document.body)
  }, [open, windowId, desk])
  useLayer(id, open, onDismiss, host)
  useFocusTrap(panel, open && host !== null)
  // A destructive action is never the default (HIG.md §6), and Return on a focused button presses it: so where the
  // trap's first stop would be a destructive button (a sheet with no field, its destructive action first), focus
  // starts on the first stop that isn't one, Cancel. A field, or a Cancel that comes first, keeps it.
  useEffect(() => {
    const stops = open && host && panel.current ? tabbable(panel.current) : []
    if (stops[0]?.dataset.intent !== 'destructive') return
    ;(stops.find(stop => stop.dataset.intent !== 'destructive') ?? panel.current)?.focus({ preventScroll: true })
  }, [open, host])
  // With no window to hang from, it is the desk's sheet: centred, and modal to the whole desk. (No host yet, as on
  // a server, means no document to ask.)
  const level = host !== null && host === document.body ? 'desk' : 'window'
  const scrim = useRef<HTMLDivElement>(null)
  const onKeyDown = useModalToDesk(scrim, open && host !== null && level === 'desk')
  // A window's sheet is where the window's chain starts while it is up, and what it doesn't answer goes on past the
  // window, to the app, as AppKit's window-modal sheet: so the window's own commands stop, from the keyboard and from
  // a menu, while the app's still run, and so do the sheet's: a useCommand inside it answers at its panel (desk#526).
  // useWindowMenus inside it still names the covered window, so its actions come out off with the window's.
  const windowContext = useContext(WindowContext)
  const sheetContext = useMemo(() => (windowContext ? { ...windowContext, element: panel } : null), [windowContext])
  useLayoutEffect(() => {
    const at = scrim.current
    const sheet = panel.current
    if (!open || !host || level !== 'window' || !at || !sheet) return
    // The barrier first: attaching has a host's bar ask again at once, and what the sheet doesn't answer must stop by then.
    const pass = addCommandBarrier(at, () => host.parentElement)
    const detach = attachSheet(host, id, sheet)
    return () => {
      pass()
      detach()
    }
  }, [open, host, level, id])
  // Return performs the default button in its actions (HIG.md §6).
  const onReturn = (event: ReactKeyboardEvent) =>
    pressDefault(event, panel.current, panel.current?.querySelector<HTMLButtonElement>('.desk-sheet-actions [data-intent="default"]'))
  if (!open || !host) return null

  return createPortal(
    <div
      ref={scrim}
      className="desk-sheet-scrim"
      data-level={level}
      onKeyDown={onKeyDown}
    >
      <WindowContext.Provider value={level === 'window' ? sheetContext : windowContext}>
        {/* Focusable, so a press on it between its controls keeps focus, and Return, in it. */}
        <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} tabIndex={-1}
          aria-describedby={description ? `${id}-description` : undefined} className="desk-sheet" onKeyDown={onReturn}>
          <h2 id={`${id}-title`} className="desk-sheet-title">{title}</h2>
          {description && <p id={`${id}-description`} className="desk-sheet-description">{description}</p>}
          {/* Only this scrolls, so a sheet taller than its window keeps its title and its buttons in sight. */}
          <div className="desk-sheet-body">{children}</div>
          {actions && <div className="desk-sheet-actions">{actions}</div>}
        </div>
      </WindowContext.Provider>
    </div>,
    host,
  )
}

/**
 * Return performs `button`, a sheet's or an alert's default (HIG.md §6), from a field as from anywhere in `root`
 * that doesn't keep Return for itself, and only while that button can be pressed.
 */
function pressDefault(event: ReactKeyboardEvent, root: HTMLElement | null, button: HTMLButtonElement | null | undefined) {
  if (!button || button.disabled || !returnPerformsDefault(event, root)) return
  event.preventDefault()
  button.click()
}

/* ── ActionSheet: one thing that can be done several ways, beside the control that asked ── */

/** One choice in an ActionSheet. Cancel isn't one: the sheet adds it. */
export interface SheetAction {
  readonly label: string
  /** Runs once the sheet has closed and given focus back. */
  readonly onSelect: () => void
  /** Can't be undone: drawn in the danger colour, and never focused first. */
  readonly destructive?: boolean
  /** Shown but can't be chosen; the arrow keys pass it by. */
  readonly disabled?: boolean
}

/** A short list of actions beside the control that asked, or across the window's foot; see ActionSheet. */
export interface ActionSheetProps {
  readonly open: boolean
  /** Cancel, Escape or a click outside; also called when an action is chosen, just before its onSelect. */
  readonly onDismiss: () => void
  readonly actions: readonly SheetAction[]
  readonly title?: string
  readonly message?: ReactNode
  /** The control it opened from, which it hangs beside when there is room. Without one, or without room, it rises from the window's foot. */
  readonly anchor?: RefObject<HTMLElement | null>
  /** Default 'Cancel'. */
  readonly cancelLabel?: string
}

/** Narrow windows and phones: an action sheet there always rises from the foot, where a thumb reaches it. */
const NARROW_SHEET = '(max-width: 600px)'

/**
 * A short list of actions, with Cancel always last (HIG.md §7: between a popover and a sheet). Focus starts on the
 * first action that isn't destructive, the arrow keys move between them, Enter chooses, and focus goes back to the
 * control on the way out. A menu to assistive tech, with its title as its name.
 */
export function ActionSheet({ open, onDismiss, actions, title, message, anchor, cancelLabel = 'Cancel' }: ActionSheetProps) {
  const id = useId()
  const panel = useRef<HTMLDivElement>(null)
  const narrow = useMediaQuery(NARROW_SHEET)
  const windowId = useWindowId()
  const desk = useOptionalDesk()
  useLayer(id, open, onDismiss)
  useFocusTrap(panel, open)

  useEffect(() => {
    if (!open) return
    const items = panel.current ? sheetItems(panel.current) : []
    items.find(item => item.dataset.destructive === undefined)?.focus({ preventScroll: true })
  }, [open])

  useDismissOutside(id, open, panel, anchor, onDismiss)

  useLayoutEffect(() => {
    const element = panel.current
    if (!open || !element) return
    const place = () => {
      // Measured as it would hang beside its control, under that mode's width cap, not the foot's full width.
      // Placing it resets where it is scrolled to; a long sheet someone has scrolled keeps its place.
      const scrolled = element.scrollTop
      element.style.width = ''
      element.dataset.mode = 'anchored'
      const beside = !narrow && anchor?.current ? placePopover(anchor.current, element, 'below', 'start') : false
      element.dataset.mode = beside ? 'anchored' : 'bottom'
      // Without a control, the foot of the window it is drawn for, found as Sheet finds it.
      if (!beside) footOfWindow(anchor?.current ?? (windowId ? deskWindow(desk, windowId) : null), element)
      element.scrollTop = scrolled
    }
    return followAnchor(panel, place)
    // Placed again when what it shows changes: more actions are taller, and at the foot that must move it up.
  }, [open, narrow, anchor, windowId, actions, title, message])

  if (!open || typeof document === 'undefined') return null
  // Closed, and focus given back, before the action runs, as a menu does: focus the action moves (a field to
  // rename in) stays there.
  const choose = (action: SheetAction) => () => {
    flushSync(onDismiss)
    action.onSelect()
  }
  const onKeyDown = (event: ReactKeyboardEvent) => {
    const items = panel.current ? sheetItems(panel.current) : []
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[event.key]
    if (to === undefined || !items.length) return
    event.preventDefault()
    items[(to + items.length) % items.length]?.focus()
  }
  const item = (key: number, label: string, onClick: () => void, extra: { destructive?: boolean; disabled?: boolean } = {}) => (
    <button key={key} type="button" role="menuitem" className="desk-action-sheet-item" disabled={extra.disabled}
      data-destructive={extra.destructive ? '' : undefined} onClick={onClick}>{label}</button>
  )
  return createPortal(
    <div ref={panel} role="menu" aria-label={title ? undefined : 'Actions'}
      aria-labelledby={title ? `${id}-title` : undefined} aria-describedby={message ? `${id}-message` : undefined}
      className="desk-action-sheet" data-mode="anchored" onKeyDown={onKeyDown}>
      {(title || message) && (
        <div className="desk-action-sheet-head">
          {title && <h2 id={`${id}-title`} className="desk-action-sheet-title">{title}</h2>}
          {message && <p id={`${id}-message`} className="desk-action-sheet-message">{message}</p>}
        </div>
      )}
      <div className="desk-action-sheet-actions">
        {actions.map((action, at) => item(at, action.label, choose(action), action))}
      </div>
      <div className="desk-action-sheet-cancel">{item(0, cancelLabel, onDismiss)}</div>
    </div>,
    document.body,
  )
}

/** Its actions and Cancel, in order, leaving out the disabled ones the arrow keys skip. */
const sheetItems = (root: HTMLElement) => [...root.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')]

/** Across the foot of the window it belongs to (or of the viewport), inside both. */
function footOfWindow(anchor: Element | null, element: HTMLElement) {
  const { left, top, right, bottom } = windowBounds(anchor)
  element.style.left = `${left}px`
  element.style.width = `${Math.max(right - left, 0)}px`
  element.style.maxHeight = `${Math.max(bottom - top, 0)}px`
  element.style.top = `${bottom - Math.min(element.getBoundingClientRect().height, bottom - top)}px`
}

/* ── Alert: the app cannot continue until this is decided. Rare. ── */

export interface AlertProps {
  readonly open: boolean
  readonly title: string
  readonly message?: ReactNode
  /** The action the alert is asking about. */
  readonly confirmLabel: string
  readonly onConfirm: () => void
  readonly onCancel: () => void
  readonly cancelLabel?: string
  /** Use for anything that cannot be undone. */
  readonly destructive?: boolean
}

/**
 * The app cannot continue until this is decided: an alert dialog, modal to everything (the rest of the page is
 * inert, and its keys reach no shortcut behind it), with Cancel before the action and Escape performing Cancel. Rare: most questions belong in a sheet or an undo.
 */
export function Alert({ open, title, message, confirmLabel, onConfirm, onCancel, cancelLabel = 'Cancel', destructive }: AlertProps) {
  const id = useId()
  const panel = useRef<HTMLDivElement>(null)
  const confirm = useRef<HTMLButtonElement>(null)
  const scrim = useRef<HTMLDivElement>(null)
  useLayer(id, open, onCancel)
  useFocusTrap(panel, open)
  const onKeyDown = useModalToDesk(scrim, open)
  // Return performs the default button (HIG.md §6), so focus starts there; a destructive action is never the
  // default, and focus stays on Cancel, where the trap put it. Pressed between its buttons, it keeps both.
  const onReturn = (event: ReactKeyboardEvent) => (destructive ? undefined : pressDefault(event, panel.current, confirm.current))
  useEffect(() => {
    if (open && !destructive) confirm.current?.focus({ preventScroll: true })
  }, [open, destructive])
  if (!open) return null

  return createPortal(
    <div ref={scrim} className="desk-alert-scrim" onKeyDown={onKeyDown}>
      <div
        ref={panel}
        role="alertdialog"
        aria-modal="true"
        tabIndex={-1}
        onKeyDown={onReturn}
        aria-labelledby={`${id}-title`}
        aria-describedby={message ? `${id}-message` : undefined}
        className="desk-alert"
      >
        <h2 id={`${id}-title`} className="desk-alert-title">{title}</h2>
        {message && <p id={`${id}-message`} className="desk-alert-message">{message}</p>}
        <div className="desk-alert-actions">
          <Button onClick={onCancel}>{cancelLabel}</Button>
          <Button ref={confirm} intent={destructive ? 'destructive' : 'default'} onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/* ── Toast: a background action finished; it interrupts nothing ── */

/** A note that a background action finished, with at most one action to take about it (usually Undo). */
export interface Toast {
  readonly id: string
  readonly message: ReactNode
  readonly tone?: 'neutral' | 'ok' | 'bad'
  /** Usually Undo. Dismisses the toast when chosen. */
  readonly action?: { readonly label: string; readonly onSelect: () => void }
  /** Milliseconds. 0 keeps it until dismissed. Default 6000. */
  readonly duration?: number
}

/** What `show` takes: an id is optional, and a toast shown with one already up replaces it in place. */
export type ToastInput = Omit<Toast, 'id'> & { readonly id?: string }

interface ToastApi {
  show: (toast: ToastInput) => string
  dismiss: (id: string) => void
}

const ToastContext = createContext<ToastApi | null>(null)

/** Holds the toasts shown with `useToast` and draws them as live regions, so they are heard without taking focus. */
export function ToastProvider({ children }: { readonly children: ReactNode }) {
  const [toasts, setToasts] = useState<readonly Toast[]>([])
  const counter = useRef(0)

  const dismiss = useCallback((id: string) => setToasts(list => list.filter(t => t.id !== id)), [])
  const show = useCallback((toast: ToastInput) => {
    const id = toast.id ?? `toast-${(counter.current += 1)}`
    // Replaced where it stands: moved to the end, it would jump in the stack and drop the focus held in it.
    setToasts(list => (list.some(t => t.id === id) ? list.map(t => (t.id === id ? { ...toast, id } : t)) : [...list, { ...toast, id }]))
    return id
  }, [])
  const api = useMemo(() => ({ show, dismiss }), [show, dismiss])

  return (
    <ToastContext.Provider value={api}>
      {children}
      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </ToastContext.Provider>
  )
}

/** Shows a toast for something finished in the background (it interrupts nothing), or dismisses one by id. */
export function useToast(): ToastApi {
  const api = useContext(ToastContext)
  if (!api) throw missingProvider('useToast', 'a <ToastProvider>')
  return api
}

function ToastStack({ toasts, onDismiss }: { readonly toasts: readonly Toast[]; readonly onDismiss: (id: string) => void }) {
  if (!toasts.length) return null
  return createPortal(
    <div className="desk-toasts">
      {toasts.map(toast => (
        <ToastView key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>,
    document.body,
  )
}

function ToastView({ toast, onDismiss: dismissById }: { readonly toast: Toast; readonly onDismiss: (id: string) => void }) {
  // Held by the pointer and by focus apart: either leaving lets the clock run only if the other has gone too.
  const [pointer, setPointer] = useState(false)
  const [focus, setFocus] = useState(false)
  const paused = pointer || focus
  const duration = toast.duration ?? 6000
  const onDismiss = () => dismissById(toast.id)

  // Its clock starts again only when it is paused or replaced, not when another toast comes or goes.
  useEffect(() => {
    if (!duration || paused) return
    const timer = setTimeout(() => dismissById(toast.id), duration)
    return () => clearTimeout(timer)
  }, [toast, duration, paused, dismissById])

  return (
    <div
      className="desk-toast"
      data-tone={toast.tone ?? 'neutral'}
      role={toast.tone === 'bad' ? 'alert' : 'status'}
      // Reading it, or reaching for Undo, should not start the clock against you.
      onPointerEnter={() => setPointer(true)}
      onPointerLeave={() => setPointer(false)}
      onFocusCapture={() => setFocus(true)}
      onBlurCapture={() => setFocus(false)}
    >
      <span className="desk-toast-message">{toast.message}</span>
      {toast.action && (
        <Button
          size="small"
          intent="quiet"
          onClick={() => {
            toast.action?.onSelect()
            onDismiss()
          }}
        >
          {toast.action.label}
        </Button>
      )}
      <Button size="small" intent="quiet" aria-label="Dismiss" onClick={onDismiss}>
        ✕
      </Button>
    </div>
  )
}
