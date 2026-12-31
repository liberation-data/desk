import { useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { isApplePlatform } from '../core/shortcuts.js'
import { OwnerContext, useOptionalDesk } from './context.js'
import { dragged } from './dragContext.js'
import { useLayer } from './layers.js'
import { closeUnderSheet } from './place.js'
import type { Typed } from './typeahead.js'
import { menuMove, MenuRow, resolveMenuItems, revealMenuItem, runMenuItem, selectable, stepMenu } from './MenuBar.js'
import type { MenuItem, ResolvedMenuItem } from './MenuBar.js'

/*
 * The menu a right-click opens: the things you can do to this one item, where the pointer is.
 *
 * The keyboard reaches it too — the Menu key, or Shift+F10 — and it opens at the item instead. A finger held on
 * the item opens it too: a browser that gives no right-click for a long press (Safari on iPhone and iPad) is
 * timed here, and one that does is not opened twice.
 * It uses the menu bar's items, so a command in a context menu asks the responder chain whether it
 * is enabled exactly as a menu-bar command does, and runs from the item that was right-clicked.
 */

// Keys that leave an open menu as it is: a modifier alone is the start of a shortcut, a dead key or an IME's the start of a letter.
const KEEPS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'OS', 'Super', 'Hyper', 'Fn', 'CapsLock', 'Dead', 'Process'])

// Keys the menu keeps when pressed alone, as it keeps a typed character: see onMenuKeyDown.
const TYPING = new Set(['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight'])

/** What `useContextMenu` is given. */
export interface ContextMenuOptions {
  /** The items, built as the menu opens: what is possible can depend on the item right now. */
  readonly items: () => readonly MenuItem[]
  /** Names the menu for assistive technology: "Actions for Ride Log". */
  readonly label: string
  readonly disabled?: boolean
  /**
   * Called as the menu opens and as it closes, in the same event, not after it renders: an owner of several menus and
   * panels, as the dock, hands over from one to the next in one change (desk#511). Once for each change, and `false` as
   * the menu goes with its owner.
   */
  readonly onOpenChange?: (open: boolean) => void
}

/** The handlers that open the menu: a right-click, a long press, the Menu key or Shift+F10. */
export interface ContextMenuTargetProps {
  readonly onContextMenu: (event: ReactMouseEvent<HTMLElement>) => void
  readonly onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void
  /** Times a finger held on the item. Chain your own `onPointerDown` through it, as `onKeyDown`. */
  readonly onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void
  /** Keeps the system's own callout for a long press off the item, so the menu is the one that opens. */
  readonly 'data-desk-context-menu': true
}

/** How long a finger is held before the menu opens: the platforms' own. */
const LONG_PRESS_MS = 500

/** What `useContextMenu` gives back. */
export interface ContextMenuResult {
  /** Spread on the thing that has the menu. Chain your own `onKeyDown` and `onPointerDown` through `target`'s. */
  readonly target: ContextMenuTargetProps
  /** Render it anywhere: it draws into the document body. */
  readonly menu: ReactNode
  readonly open: boolean
}

interface OpenState {
  readonly x: number
  readonly y: number
  readonly items: readonly ResolvedMenuItem[]
  readonly active: number
  readonly opener: HTMLElement
  /** What has been typed in it (typeahead.ts): its own, so it starts afresh as it opens. */
  readonly typed?: Typed
}

/** A right-click menu for one thing, opened by pointer or keyboard, giving focus back to it when it closes. */
export function useContextMenu({ items, label, disabled, onOpenChange }: ContextMenuOptions): ContextMenuResult {
  const desk = useOptionalDesk()
  const [state, setOpenState] = useState<OpenState | null>(null)
  const told = useRef(onOpenChange)
  told.current = onOpenChange
  // Whether the owner last heard it open: it hears each change once, and closed as the menu goes with it.
  const heard = useRef(false)
  const tell = useCallback((open: boolean) => {
    if (heard.current === open) return
    heard.current = open
    told.current?.(open)
  }, [])
  useEffect(() => () => tell(false), [tell])
  // Every open and close goes through here, so the owner hears each one as it happens.
  const setState = useCallback((next: OpenState | null | ((current: OpenState | null) => OpenState | null)) => {
    setOpenState(next)
    if (typeof next !== 'function') tell(next !== null)
  }, [tell])
  const panel = useRef<HTMLDivElement>(null)
  // Where it was opened, its window or the sheet it is in: a sheet that covers that closes it, as a popover (desk#536).
  const owner = useContext(OwnerContext)
  const menuId = useId()
  const apple = isApplePlatform()
  // The items as now drawn: a marked action is run as it stands once what was typed is in the form.
  const itemsNow = useRef(items)
  itemsNow.current = items

  // Whether it opened: with nothing to offer it does not, and the browser keeps its own menu.
  const show = useCallback(
    (x: number, y: number, opener: HTMLElement, activeFirst: boolean): boolean => {
      const resolved = resolveMenuItems(desk, items())
      if (!resolved.length) return false
      setState({ x, y, items: resolved, active: activeFirst ? stepMenu(resolved, -1, 1) : -1, opener })
      return true
    },
    [desk, items, setState],
  )

  const close = useCallback((returnFocus: boolean) => {
    setState(current => {
      if (current && returnFocus && current.opener.isConnected) current.opener.focus({ preventScroll: true })
      return null
    })
    tell(false)
  }, [setState, tell])

  // A long press under way: its cancel, or once it opened the menu, the end of swallowing its click. And when the
  // finger of one that opened it lifted (Infinity while it holds), so the browser's own right-click for the same press, where it gives one, does not open it again.
  const press = useRef<(() => void) | null>(null)
  const pressed = useRef(0)
  useEffect(() => () => press.current?.(), [])

  // A layer, as the overlays are: opened inside a popover or sheet, Escape closes the menu and leaves the overlay.
  useLayer(menuId, state !== null, () => close(true))

  const choose = (resolved: ResolvedMenuItem | undefined) => {
    if (!state || !resolved || !selectable(resolved)) return
    const { opener } = state
    setState(null)
    // Back to the item first, so a command starts its search for a responder from there.
    if (opener.isConnected) opener.focus({ preventScroll: true })
    runMenuItem(desk, resolved.item, () => [{ id: menuId, label: '', items: itemsNow.current() }])
  }

  const target: ContextMenuTargetProps = {
    onContextMenu: event => {
      if (disabled) return
      // The same press a long press opened the menu for: the browser's menu stays shut, ours stays as it is.
      if (Date.now() - pressed.current < 1000) return event.preventDefault()
      // The browser's own, before the hold was timed: it opens the menu, and the timer stands down.
      press.current?.()
      const opener = event.currentTarget
      if (!show(event.clientX, event.clientY, opener, false)) return
      event.preventDefault()
      opener.focus({ preventScroll: true })
    },
    onKeyDown: event => {
      if (disabled) return
      if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
        const box = event.currentTarget.getBoundingClientRect()
        if (show(box.left + 8, box.bottom - 4, event.currentTarget, true)) event.preventDefault()
      }
    },
    onPointerDown: event => {
      press.current?.()
      // A fresh press, by finger or mouse, is not the one a browser's right-click may still be following.
      pressed.current = 0
      if (disabled || event.pointerType !== 'touch' || !event.isPrimary) return
      const opener = event.currentTarget
      const { clientX: x, clientY: y } = event
      const timer = setTimeout(() => {
        cancel()
        // As the right-click a long press is elsewhere, so whatever the item does on one (selecting itself) happens too.
        const opened = !opener.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }))
        if (!opened) return
        // Held still: the browser's own right-click for it is ignored until a second after the finger lifts.
        pressed.current = Infinity
        // The click that lifting the finger makes is the press's, not a tap on the item.
        const swallow = (click: Event) => {
          click.preventDefault()
          click.stopPropagation()
        }
        // Both counted from the lift, not the open, so however long the hold, its own click and right-click are its.
        let holding = true
        const up = (end: PointerEvent) => {
          if (end.pointerId !== event.pointerId) return
          lift()
          pressed.current = Date.now()
          setTimeout(release, 1000)
        }
        const ends = (how: typeof addEventListener) => ['pointerup', 'pointercancel'].map(type => how(type, up as EventListener, true))
        const lift = () => holding && ends(removeEventListener) && (holding = false)
        const release = () => {
          opener.removeEventListener('click', swallow, true)
          lift()
        }
        opener.addEventListener('click', swallow, { capture: true, once: true })
        ends(addEventListener)
        // Lifting may make no click (iPhone): the next press takes this off, so its own click is a tap.
        press.current = release
      }, LONG_PRESS_MS)
      const moved = (move: PointerEvent) => {
        // As far as starts a drag, so a finger carrying the item never also opens its menu.
        if (move.pointerId === event.pointerId && dragged(move.clientX - x, move.clientY - y)) cancel()
      }
      const lifted = (up: PointerEvent) => up.pointerId === event.pointerId && cancel()
      const cancel = () => {
        clearTimeout(timer)
        removeEventListener('pointermove', moved, true)
        removeEventListener('pointerup', lifted, true)
        removeEventListener('pointercancel', lifted, true)
        press.current = null
      }
      addEventListener('pointermove', moved, true)
      addEventListener('pointerup', lifted, true)
      addEventListener('pointercancel', lifted, true)
      press.current = cancel
    },
    'data-desk-context-menu': true,
  }

  // Keep it on screen: measured once it exists, then moved in from the edges it would cross.
  useLayoutEffect(() => {
    const element = panel.current
    if (!state || !element) return
    const { width, height } = element.getBoundingClientRect()
    const x = Math.max(8, Math.min(state.x, innerWidth - width - 8))
    const y = Math.max(8, state.y + height > innerHeight - 8 ? state.y - height : state.y)
    element.style.left = `${x}px`
    element.style.top = `${y}px`
    element.focus({ preventScroll: true })
  }, [state])

  useEffect(() => {
    if (!state) return
    const onPointerDown = (event: PointerEvent) => {
      if (!panel.current?.contains(event.target as Node)) close(false)
    }
    const onAway = () => close(false)
    // Something else scrolling moves what the menu was opened on; the menu's own long list scrolling does not.
    const onScroll = (event: Event) => {
      if (!panel.current?.contains(event.target as Node)) close(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    addEventListener('blur', onAway)
    addEventListener('resize', onAway)
    document.addEventListener('scroll', onScroll, true)
    const sheets = closeUnderSheet(panel, owner, () => state.opener, () => state.opener, () => close(false))
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      removeEventListener('blur', onAway)
      removeEventListener('resize', onAway)
      document.removeEventListener('scroll', onScroll, true)
      sheets()
    }
  }, [state, close, owner])

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!state) return
    const move = (active: number, typed: Typed) => {
      setOpenState({ ...state, active, typed })
      revealMenuItem(`${menuId}-${active}`)
    }
    switch (event.key) {
      case 'Enter':
      case ' ': choose(state.items[state.active]); break
      case 'Tab': close(true); break
      default: {
        const moved = menuMove(state.items, state.active, event, state.typed)
        if (moved?.index === undefined) {
          // Typing that starts no item is kept, so the word goes on.
          if (moved) setOpenState({ ...state, typed: moved.typed })
          // A key the menu doesn't use, a shortcut say: the menu closes and the key goes on from the item it was
          // opened on, as on a Mac, so the responder there answers it, not the window's (desk#344). Escape is the
          // menu's layer's; a character typed alone that matches no item is the menu's still, as a Mac's typing is, and
          // goes no further, and so do Backspace and Delete, which correct that typing and must never act on the item
          // (a mail deleted for a typo), and Left and Right, which move between menus in the bar and here have none to
          // move to; with Ctrl, Alt or ⌘, any of them is a shortcut. Focus moves now, not as the state next settles: the shortcut's
          // own handler hears this same key next.
          if (KEEPS.has(event.key) || event.key === 'Escape') return
          const bare = !event.metaKey && !event.ctrlKey && !event.altKey
          if (bare && (event.key.length === 1 || TYPING.has(event.key))) break
          setState(null)
          if (state.opener.isConnected) state.opener.focus({ preventScroll: true })
          return
        }
        move(moved.index, moved.typed)
      }
    }
    event.preventDefault()
    event.stopPropagation()
  }

  const menu =
    state && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={panel}
            role="menu"
            aria-label={label}
            tabIndex={-1}
            className="desk-menu desk-context-menu"
            style={{ left: state.x, top: state.y }}
            aria-activedescendant={state.active >= 0 ? `${menuId}-${state.active}` : undefined}
            onKeyDown={onMenuKeyDown}
            onContextMenu={event => event.preventDefault()}
          >
            {state.items.map((resolved, i) => (
              <MenuRow
                key={i}
                resolved={resolved}
                id={`${menuId}-${i}`}
                active={i === state.active}
                apple={apple}
                onPointerMove={() => {
                  if (state.active !== i && selectable(resolved)) setOpenState({ ...state, active: i })
                }}
                onClick={() => choose(resolved)}
              />
            ))}
          </div>,
          document.body,
        )
      : null

  return { target, menu, open: state !== null }
}
