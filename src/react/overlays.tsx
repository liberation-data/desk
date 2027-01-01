import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, ReactElement, ReactNode, RefObject, SyntheticEvent } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { addCommandBarrier, attachSheet, deskWindow, WINDOW_ATTRIBUTE } from '../core/commands.js'
import { Button, returnPerformsDefault } from './controls.js'
import { OwnerContext, useOptionalDesk, useWindowId, WindowContext } from './context.js'
import { hasLayerAbove, startStop, useFocusFromCovered, useFocusTrap, useLayer } from './layers.js'
import { askedAlert, followAnchor, placePopover, windowBounds } from './place.js'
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

/** The popover's panel to what it renders: an Alert in it is asked from it (askedAlert). */
const PopoverContext = createContext<RefObject<HTMLElement | null> | null>(null)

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
  const owner = useContext(OwnerContext)

  useDismissOutside(id, open, panel, button, () => onOpenChange(false))

  const place = useCallback(() => {
    const anchor = button.current
    const element = panel.current
    if (anchor && element) placePopover(anchor, element, placement, align)
  }, [placement, align])

  // Measured once it exists, then kept beside its control as it moves, and placed again when what it shows changes
  // size; closed as its window is minimized or another comes in front (followAnchor).
  const hide = useRef(onOpenChange)
  hide.current = onOpenChange
  useLayoutEffect(() => {
    if (!open) return
    return followAnchor(panel, place, { anchor: button.current, owner, onHidden: () => hide.current(false), content: panel.current?.firstElementChild })
  }, [open, place, owner])

  return (
    <span className="desk-popover-anchor">
      {trigger({ ref: button, 'aria-haspopup': 'dialog', 'aria-expanded': open, onClick: () => onOpenChange(!open) })}
      {open && typeof document !== 'undefined' && createPortal(
        // Focusable, so the focus trap can land on it when it holds nothing to tab to, and the arrow and page
        // keys then scroll it.
        <div ref={panel} role="dialog" aria-label={label} className="desk-popover" data-placement={placement} data-align={align} tabIndex={-1}>
          <div className="desk-popover-content"><PopoverContext.Provider value={panel}>{children}</PopoverContext.Provider></div>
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

/**
 * Ends a key's way up React's tree at a sheet, so React handlers of what the sheet covers (a list's Delete, its Return)
 * don't hear what is typed in it (desk#528); the sheet's own, and those inside it, already have. Only React's walk stops,
 * as the second half of React's own `stopPropagation` does: its first half stops the native event too, at the window the
 * sheet is drawn in (React listens there, a portal's container), and a window's sheet must leave the key to the window's
 * and the document's listeners (the shortcuts, the menus), for what answers in it (desk#526). Capture handlers around
 * it (`onKeyDownCapture`) have heard the key already. A desk sheet's and an Alert's keydown goes no further at all, the
 * native event's either (useModalToDesk); their keyup and keypress stop here.
 */
const keepFromCovered = (event: SyntheticEvent) => {
  event.isPropagationStopped = () => true
}

export interface SheetProps {
  readonly open: boolean
  readonly onDismiss: () => void
  readonly title: string
  readonly description?: ReactNode
  /** Buttons, trailing-aligned. Cancel before the default button (`intent="default"`), which Return performs. A destructive button is never the default, and never where focus starts: where it would be the first stop (no field before it), focus starts on Cancel. */
  readonly actions?: ReactNode
  readonly children?: ReactNode
  /**
   * Where it stands. 'center' (the default): centred at the top of its window. 'bottom': rising from the window's foot
   * (the page's, for a desk sheet), as wide as the window up to a sheet's width, where a thumb reaches it: for a touch
   * confirm with one prominent action (HIG.md §3). A press on its scrim dismisses it, as Escape does (desk#612).
   */
  readonly placement?: 'center' | 'bottom'
}

/**
 * A task that belongs to one window, and blocks only that window. Rendered where no window is (a "New …" form
 * that comes before the window it makes), it is the desk's sheet instead: centred on the page, modal to the
 * whole desk, dock and menu bar included, and focus goes back to whatever opened it.
 */
export function Sheet({ open, onDismiss, title, description, actions, placement = 'center', children }: SheetProps) {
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
  // With no window to hang from, it is the desk's sheet: centred, and modal to the whole desk. (No host yet, as on
  // a server, means no document to ask.)
  const level = host !== null && host === document.body ? 'desk' : 'window'
  const scrim = useRef<HTMLDivElement>(null)
  // A window's sheet is where the window's chain starts while it is up, and what it doesn't answer goes on past the
  // window, to the app, as AppKit's window-modal sheet: so the window's own commands stop, from the keyboard and from
  // a menu, while the app's still run, and so do the sheet's: a useCommand inside it answers at its panel (desk#526).
  // useWindowMenus inside it still names the covered window, so its actions come out off with the window's.
  const windowContext = useContext(WindowContext)
  const sheetContext = useMemo(() => (windowContext ? { ...windowContext, element: panel } : null), [windowContext])
  useLayoutEffect(() => {
    const at = scrim.current
    const sheet = panel.current
    if (!open || !host || !at || !sheet) return
    // A desk-level sheet is attached to the body, which is no window: what floats beside a window's control closes
    // under it as under the window's own (desk#538), while the chain and the window's commands are as they were.
    if (level === 'desk') return attachSheet(host, id, sheet)
    // The barrier first: attaching has a host's bar ask again at once, and what the sheet doesn't answer must stop by then.
    const pass = addCommandBarrier(at, () => host.parentElement)
    const detach = attachSheet(host, id, sheet)
    return () => {
      pass()
      detach()
    }
  }, [open, host, level, id])
  useFocusFromCovered(panel, open && host !== null, startStop)
  // Read after the sheet attaches: a list or popover its window's sheet closes gives the focus to its control first, and
  // that is where it goes back to (desk#536).
  useFocusTrap(panel, open && host !== null)
  // A destructive action is never the default (HIG.md §6), and Return on a focused button presses it: so where the
  // trap's first stop would be a destructive button (a sheet with no field, its destructive action first), focus
  // starts on the first stop that isn't one, Cancel. A field, or a Cancel that comes first, keeps it.
  useEffect(() => {
    if (open && host && panel.current) startStop(panel.current).focus({ preventScroll: true })
  }, [open, host])
  const onKeyDown = useModalToDesk(scrim, open && host !== null && level === 'desk')
  // Return performs the default button in its actions (HIG.md §6).
  const onReturn = (event: ReactKeyboardEvent) =>
    pressDefault(event, panel.current, panel.current?.querySelector<HTMLButtonElement>('.desk-sheet-actions [data-intent="default"]'))
  // A bottom sheet is a touch confirm, and a press beside it is how a thumb says no (desk#612): on the scrim itself from
  // start to end, as a browser clicks the scrim too for a press that starts or ends in the sheet (selecting its text). A
  // centred sheet is a task in its window, and a stray press must not lose what was typed in it: only Cancel or Escape.
  // The press is read on the document, ahead of any layer opened from the sheet (a popover in it) that closes on the
  // same press: one that closes such a layer keeps the sheet, as Escape would, though by the click the layer is gone.
  const pressedScrim = useRef(false)
  const bottom = placement === 'bottom'
  useEffect(() => {
    if (!open || !bottom) return
    const onPointerDown = (event: PointerEvent) => void (pressedScrim.current = event.target === scrim.current && !hasLayerAbove(id))
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [open, bottom, id])
  if (!open || !host) return null

  return createPortal(
    <div
      ref={scrim}
      className="desk-sheet-scrim"
      data-level={level}
      data-placement={bottom ? 'bottom' : undefined}
      onKeyDown={onKeyDown ?? keepFromCovered}
      onKeyUp={keepFromCovered}
      onKeyPress={keepFromCovered}
      onPointerUpCapture={bottom ? event => {
        if (event.target !== event.currentTarget) pressedScrim.current = false
      } : undefined}
      onClick={bottom ? event => {
        if (pressedScrim.current && event.target === event.currentTarget) onDismiss()
        pressedScrim.current = false
      } : undefined}
    >
      <WindowContext.Provider value={level === 'window' ? sheetContext : windowContext}><OwnerContext.Provider value={panel}>
        {/* Focusable, so a press on it between its controls keeps focus, and Return, in it. */}
        <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} tabIndex={-1}
          aria-describedby={description ? `${id}-description` : undefined} className="desk-sheet"
          data-placement={bottom ? 'bottom' : undefined} onKeyDown={onReturn}>
          <h2 id={`${id}-title`} className="desk-sheet-title">{title}</h2>
          {description && <p id={`${id}-description`} className="desk-sheet-description">{description}</p>}
          {/* Only this scrolls, so a sheet taller than its window keeps its title and its buttons in sight. */}
          <div className="desk-sheet-body">{children}</div>
          {actions && <div className="desk-sheet-actions">{actions}</div>}
        </div>
      </OwnerContext.Provider></WindowContext.Provider>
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
  const opener = useFocusTrap(panel, open)
  const owner = useContext(OwnerContext)

  useEffect(() => {
    if (!open) return
    const items = panel.current ? sheetItems(panel.current) : []
    items.find(item => item.dataset.destructive === undefined)?.focus({ preventScroll: true })
  }, [open])

  useDismissOutside(id, open, panel, anchor, onDismiss)

  const dismiss = useRef(onDismiss)
  dismiss.current = onDismiss
  const place = useRef(() => {})
  useLayoutEffect(() => {
    const element = panel.current
    if (!open || !element) return
    ;(place.current = () => {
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
    })()
    // Placed again when what it shows changes: more actions are taller, and at the foot that must move it up.
  }, [open, narrow, anchor, windowId, actions, title, message])
  // Its window's frame watched, as a popover's is: found as Sheet finds it when there is no control. Only as it opens,
  // so a commit that changes the frame and what it shows (a window that reads the desk) can't slip between two watches.
  // Without a control, the focus a sheet over it finds goes back to what opened it, not to the window (desk#536).
  useLayoutEffect(() => (open ? followAnchor(panel, () => place.current(), {
    anchor: anchor?.current ?? (windowId ? deskWindow(desk, windowId) : null), owner, control: () => anchor?.current ?? opener.current,
    onHidden: () => dismiss.current(),
  }) : undefined), [open, anchor, windowId, desk, opener, owner])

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
  const inside = useContext(PopoverContext)
  // A desk-level sheet, attached to the body as Sheet's is: what floats beside a window's control closes under it, and
  // gives the focus to its control first, which is where it goes back to; what it was asked from stays (desk#540).
  useLayoutEffect(() => {
    const at = panel.current
    if (!open || !at) return
    askedAlert(at, inside?.current)
    return attachSheet(document.body, id, at)
  }, [open, id, inside])
  // Return performs the default button (HIG.md §6), so focus starts there; a destructive action is never the
  // default, and focus starts on Cancel, where the trap puts it. Focus a frame under it takes comes back by the same
  // rule (desk#527).
  const start = (root: HTMLElement) => (destructive ? null : confirm.current) ?? startStop(root)
  useFocusFromCovered(panel, open, start)
  useFocusTrap(panel, open)
  const onKeyDown = useModalToDesk(scrim, open)
  // Pressed between its buttons, it keeps the focus, and Return.
  const onReturn = (event: ReactKeyboardEvent) => (destructive ? undefined : pressDefault(event, panel.current, confirm.current))
  useEffect(() => {
    if (open && !destructive && panel.current) start(panel.current).focus({ preventScroll: true })
  }, [open, destructive])
  if (!open) return null

  return createPortal(
    <div ref={scrim} className="desk-alert-scrim" onKeyDown={onKeyDown} onKeyUp={keepFromCovered} onKeyPress={keepFromCovered}>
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
  /** Read out by its text content: an image's `alt` or an `aria-label` in it is not, so say it in words. */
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

/** A toast as held: `shown` counts each show, so one replaced, even with the same words, is read again (desk#649). */
type ShownToast = Toast & { readonly shown: number }

/** Holds the toasts shown with `useToast` and reads their words out from live regions, so they are heard without taking focus. */
export function ToastProvider({ children }: { readonly children: ReactNode }) {
  const [toasts, setToasts] = useState<readonly ShownToast[]>([])
  const counter = useRef(0)
  const shows = useRef(0)

  const dismiss = useCallback((id: string) => setToasts(list => list.filter(t => t.id !== id)), [])
  const show = useCallback((toast: ToastInput) => {
    const id = toast.id ?? `toast-${(counter.current += 1)}`
    const shown = { ...toast, id, shown: (shows.current += 1) }
    // Replaced where it stands: moved to the end, it would jump in the stack and drop the focus held in it.
    setToasts(list => (list.some(t => t.id === id) ? list.map(t => (t.id === id ? shown : t)) : [...list, shown]))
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

/** How long the live regions are in the page before they take words: long enough to be known to a screen reader. */
const TOAST_NEWS_MS = 150

/*
 * The words are read from two live regions that stay in the page from before the first toast (desk#649), not from
 * the toasts: a region reads its changes, not what it held when it arrived, so a toast that was its own region could
 * go unread as it came. Each is a `status` for good, polite for neutral and ok, assertive for bad: a toast that turns
 * bad in place moves its words to the assertive one, where a role changed in place (status to alert) is a new element
 * to a screen reader, and the words may go unread. They hold only the words, so Undo and Dismiss aren't read with
 * them; the toasts themselves aren't live, and keep their buttons to reach and press.
 *
 * A message is any node, and is rendered once, in its toast: drawn again in a region it would run its effects twice,
 * repeat its ids, and put a link or button where Tab reaches it but nobody sees it. The region takes its text.
 */
function ToastStack({ toasts, onDismiss }: { readonly toasts: readonly ShownToast[]; readonly onDismiss: (id: string) => void }) {
  // In the page only after mounting (nothing on the server, or to hydrate), and taking words a moment later.
  const [mounted, setMounted] = useState(false)
  const [heard, setHeard] = useState(false)
  const [polite, setPolite] = useState<HTMLDivElement | null>(null)
  const [assertive, setAssertive] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    setMounted(true)
    const timer = setTimeout(() => setHeard(true), TOAST_NEWS_MS)
    return () => clearTimeout(timer)
  }, [])
  if (!mounted) return null
  return createPortal(
    <>
      <div className="desk-toast-news">
        <div ref={setPolite} role="status" aria-live="polite" aria-atomic="false" />
        <div ref={setAssertive} role="status" aria-live="assertive" aria-atomic="false" />
      </div>
      {toasts.length > 0 && (
        <div className="desk-toasts">
          {toasts.map(toast => (
            <ToastView
              key={toast.id}
              toast={toast}
              region={heard ? (toast.tone === 'bad' ? assertive : polite) : null}
              onDismiss={onDismiss}
            />
          ))}
        </div>
      )}
    </>,
    document.body,
  )
}

interface ToastViewProps {
  readonly toast: ShownToast
  /** The live region its words are read from, once that takes words. */
  readonly region: HTMLElement | null
  readonly onDismiss: (id: string) => void
}

function ToastView({ toast, region, onDismiss: dismissById }: ToastViewProps) {
  // Held by the pointer and by focus apart: either leaving lets the clock run only if the other has gone too.
  const [pointer, setPointer] = useState(false)
  const [focus, setFocus] = useState(false)
  const paused = pointer || focus
  const duration = toast.duration ?? 6000
  const onDismiss = () => dismissById(toast.id)

  // The words as the message shows them, followed as it fills them in or changes them.
  const message = useRef<HTMLSpanElement>(null)
  const [said, setSaid] = useState({ shown: 0, words: '' })
  useLayoutEffect(() => {
    const seen = message.current as HTMLSpanElement
    const say = () => setSaid({ shown: toast.shown, words: seen.textContent as string })
    say()
    const watch = new MutationObserver(say)
    watch.observe(seen, { childList: true, characterData: true, subtree: true })
    return () => watch.disconnect()
  }, [toast.shown])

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
      // Reading it, or reaching for Undo, should not start the clock against you.
      onPointerEnter={() => setPointer(true)}
      onPointerLeave={() => setPointer(false)}
      onFocusCapture={() => setFocus(true)}
      onBlurCapture={() => setFocus(false)}
    >
      <span ref={message} className="desk-toast-message">{toast.message}</span>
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
      {/* Read whole, and a new entry for each show, so a second "Saved" is heard as the first was. */}
      {region && said.shown === toast.shown && createPortal(<div aria-atomic="true">{said.words}</div>, region)}
    </div>
  )
}
