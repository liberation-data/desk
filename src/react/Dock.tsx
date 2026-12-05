import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import type { WindowId } from '../core/types.js'
import { ABOUT_WINDOW, openAppSettings, openPanel, placeAppDockItems, useDeskApp } from './app.js'
import { statusOf, windowOf } from './dockStatus.js'
import type { DockStatus } from './dockStatus.js'
import { useHosted } from './hosted.js'
import { HostedDock, selectDockItem } from './hostDock.js'
import { useDesk, useDeskState } from './context.js'
import { useContextMenu } from './contextMenu.js'
import { useDragSource, useDropTarget } from './dnd.js'
import type { Accepts, Drag } from './dnd.js'
import { accepted } from './dragContext.js'
import type { MenuItem } from './MenuBar.js'

export interface DockItem {
  readonly id: string
  readonly label: string
  readonly icon: ReactNode
  /**
   * The icon as an image URL or `data:` URI, for a host that draws the dock in hosted mode: `icon`
   * is a React node and cannot cross to it. Without one a host draws the label. It must be on the
   * app's origin, or a `data:` PNG, JPEG, WebP or GIF: a host drops an SVG or another origin's image and draws the label.
   */
  readonly image?: string
  /** The window this item opens and reports as running. Defaults to the item's id. */
  readonly window?: WindowId
  /** One line under the label inside a stack. */
  readonly description?: string
  readonly badge?: ReactNode
  /** Replaces the default of opening the item's window. */
  readonly onSelect?: () => void
  readonly disabled?: boolean
  /** What a right-click (or the Menu key) offers for this item: Open, Remove from Dock. */
  readonly contextMenu?: () => readonly MenuItem[]
  /** Can be dragged along the dock to a new place, when the dock has `pins.onMove`. */
  readonly movable?: boolean
  /**
   * Whether its windows are open, said by someone else rather than read from this desk: a host's
   * dock, drawing an item for an app it runs, shows what the app reported.
   */
  readonly status?: DockStatus
}

/** The drag type of an item carried along the dock; its payload is the item's id. */
export const DOCK_ITEM = 'desk.dock-item'

/*
 * Keeping things in the dock. The dock does not store what is kept: the app does, where it keeps its
 * other preferences, and passes the kept items back as entries. The dock reports what the person did:
 * dropped something on it, or carried a kept item to a new place. `before` is the id of the item it
 * landed on, which it goes in front of, or null for the end.
 */
export interface DockPins {
  /** The drag types that can be kept by dropping them on the dock. */
  readonly accepts: Accepts
  readonly onPin: (drag: Drag, before: string | null) => void
  readonly onMove?: (id: string, before: string | null) => void
}

export interface DockStack {
  readonly id: string
  readonly label: string
  readonly items: readonly DockItem[]
  /** Defaults to the first four item icons, the way a folder previews its contents. */
  readonly icon?: ReactNode
  /** The icon as an image, for a host that draws the dock. See `DockItem.image`. */
  readonly image?: string
  /** What a right-click (or the Menu key) offers for the stack itself: Remove from Dock. */
  readonly contextMenu?: () => readonly MenuItem[]
  /** A kept stack: it takes drops and can be carried along the dock, as a `movable` item can. */
  readonly movable?: boolean
}

export type DockEntry =
  | ({ readonly type: 'item' } & DockItem)
  | ({ readonly type: 'stack' } & DockStack)
  | { readonly type: 'separator'; readonly id: string }
  /** Where the app wants its Settings or About item: see `dockSettings()` and `dockAbout()`. */
  | { readonly type: 'settings' | 'about'; readonly id: string }

export const dockItem = (item: DockItem): DockEntry => ({ type: 'item', ...item })
export const dockStack = (stack: DockStack): DockEntry => ({ type: 'stack', ...stack })
export const dockSeparator = (id: string): DockEntry => ({ type: 'separator', id })

/**
 * Which edge of the desk the dock stands against. Left by default: a bottom dock takes height from
 * every window, which is what a laptop has least of, and on a Mac it sits on top of the real one.
 */
export type DockSide = 'left' | 'right' | 'bottom'

export interface DockProps {
  readonly entries: readonly DockEntry[]
  readonly label?: string
  /** `overlay` floats the dock over the bottom of its positioned parent; `inline` leaves layout to you. */
  readonly placement?: 'overlay' | 'inline'
  /**
   * An overlay dock on the left or right stands in a column, and makes its own room: a stage beside
   * it starts where the dock ends, so no window opens underneath it.
   */
  readonly side?: DockSide
  readonly className?: string
  readonly pins?: DockPins
}


/** Moves focus among the buttons in a container with arrow keys, Home and End. */
export function roveFocus(event: KeyboardEvent<HTMLElement>, keys: { next: string[]; previous: string[] }) {
  // Only this container's own buttons: the dock must not rove into an open stack, nor a stack back out.
  const container = event.currentTarget
  const buttons = [...container.querySelectorAll<HTMLButtonElement>('[data-rove]:not(:disabled)')].filter(
    b => b.parentElement?.closest('[role="toolbar"], .desk-stack') === container,
  )
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
  if (index < 0) return
  const target =
    keys.next.includes(event.key) ? buttons[(index + 1) % buttons.length]
    : keys.previous.includes(event.key) ? buttons[(index - 1 + buttons.length) % buttons.length]
    : event.key === 'Home' ? buttons[0]
    : event.key === 'End' ? buttons.at(-1)
    : undefined
  if (!target) return
  event.preventDefault()
  buttons.forEach(b => (b.tabIndex = b === target ? 0 : -1))
  target.focus()
}

export function Dock(props: DockProps) {
  // In hosted mode the host draws one dock for every app, with its own Settings and About: this one
  // sends it the app's entries instead.
  return useHosted() ? <HostedDock entries={props.entries} /> : <DrawnDock {...props} />
}

function DrawnDock({ entries: given, label = 'Dock', placement = 'overlay', side = 'left', className, pins }: DockProps) {
  const vertical = side !== 'bottom'
  const desk = useDesk()
  const app = useDeskApp()
  // Settings and About, where every Desk app has them, when the app has declared itself.
  const entries = placeAppDockItems(given, app, {
    settings: () => openAppSettings(desk, app),
    about: () => openPanel(desk, ABOUT_WINDOW),
  })
  const [openStack, setOpenStack] = useState<string | null>(null)
  // A stack that went while open, as one Settings left empty, comes back closed.
  if (openStack && !entries.some(e => e.id === openStack)) setOpenStack(null)
  const firstFocusable = entries.find(e => e.type !== 'separator')?.id
  const { dropProps } = useDropTarget({
    accepts: pinAccepts(pins),
    onDrop: drag => deliver(pins, drag, null),
    disabled: !pins,
  })

  return (
    <div
      role="toolbar"
      aria-label={label}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      className={['desk-dock', className].filter(Boolean).join(' ')}
      data-placement={placement}
      data-side={side}
      {...dropProps}
      onKeyDown={event => {
        if ((event.target as HTMLElement).closest('.desk-stack')) return
        roveFocus(event, vertical ? { next: ['ArrowDown'], previous: ['ArrowUp'] } : { next: ['ArrowRight'], previous: ['ArrowLeft'] })
      }}
    >
      {entries.map(entry => {
        if (entry.type === 'separator') return <span key={entry.id} className="desk-dock-separator" role="separator" />
        if (entry.type === 'item')
          return <DockButton key={entry.id} item={entry} tabIndex={entry.id === firstFocusable ? 0 : -1} pins={pins} />
        return (
          <StackButton
            key={entry.id}
            stack={entry}
            tabIndex={entry.id === firstFocusable ? 0 : -1}
            open={openStack === entry.id}
            setOpenStack={setOpenStack}
            pins={pins}
          />
        )
      })}
    </div>
  )
}

function Badge({ children }: { readonly children: ReactNode }) {
  return <span className="desk-dock-badge">{children}</span>
}

// A kept item can be carried along the dock as well as whatever the app lets it keep.
const pinAccepts = (pins: DockPins | undefined): Accepts => type =>
  Boolean(pins) && ((type === DOCK_ITEM && Boolean(pins?.onMove)) || (type !== DOCK_ITEM && accepted(pins!.accepts, type)))

function deliver(pins: DockPins | undefined, drag: Drag, before: string | null) {
  if (!pins) return
  if (drag.type === DOCK_ITEM) {
    const id = drag.payload as string
    if (id !== before) pins.onMove?.(id, before)
  } else pins.onPin(drag, before)
}

interface DockButtonProps {
  readonly item: DockItem
  readonly tabIndex: number
  readonly pins: DockPins | undefined
}

function DockButton({ item, tabIndex, pins }: DockButtonProps) {
  const desk = useDesk()
  const { running, focused, minimized } = statusOf(useDeskState(), [item])
  const context = useContextMenu({ label: item.label, items: item.contextMenu ?? (() => []), disabled: !item.contextMenu })
  // Only kept items take drops, so something carried lands among them and never splits the fixed ones.
  const droppable = Boolean(pins && item.movable)
  const { dropProps } = useDropTarget({ accepts: pinAccepts(pins), onDrop: drag => deliver(pins, drag, item.id), disabled: !droppable })
  const source = useDragSource<string>({ type: DOCK_ITEM, disabled: !(droppable && pins?.onMove) })
  const drag = droppable && pins?.onMove ? source.dragProps(item.id, <span className="desk-dock-icon">{item.icon}</span>) : {}
  return (
    <>
    <button
      type="button"
      data-rove
      tabIndex={tabIndex}
      className="desk-dock-item"
      aria-label={item.label}
      data-running={running || undefined}
      data-focused={focused || undefined}
      data-minimized={minimized || undefined}
      // An item with a menu stays reachable while it cannot open, so it can still be removed.
      disabled={item.disabled && !item.contextMenu}
      aria-disabled={(item.disabled && item.contextMenu && true) || undefined}
      {...dropProps}
      {...drag}
      onClick={() => selectDockItem(desk, item)}
      onContextMenu={context.target.onContextMenu}
      onKeyDown={context.target.onKeyDown}
    >
      <span className="desk-dock-icon" aria-hidden="true">
        {item.icon}
      </span>
      {item.badge != null && <Badge>{item.badge}</Badge>}
      <span className="desk-dock-tip" aria-hidden="true">
        {item.label}
      </span>
    </button>
    {context.menu}
    </>
  )
}

interface StackButtonProps {
  readonly stack: DockStack
  readonly tabIndex: number
  readonly open: boolean
  /** The dock's own state setter: stable across renders, so effects below do not re-run. */
  readonly setOpenStack: (id: string | null) => void
  readonly pins: DockPins | undefined
}

/**
 * What a stack is waiting on, gathered onto its closed icon. Numbers ADD UP — a stack hides its
 * items, so "2 of your items have something" answers a question nobody asked. A badge is a
 * ReactNode, so a non-numeric one cannot be summed and a partial sum would read as a total: a
 * stack holding one falls back to the count of badged items. Null when nothing is waiting.
 */
function stackBadge(items: readonly DockItem[]): ReactNode | null {
  const badged = items.filter(i => i.badge != null)
  if (badged.length === 0) return null
  const numbers = badged.map(i => (typeof i.badge === 'number' ? i.badge : null))
  if (numbers.some(n => n === null)) return badged.length
  return (numbers as number[]).reduce((total, n) => total + n, 0)
}

const VIEW_MARGIN = 12

/**
 * How far a panel must move to sit VIEW_MARGIN inside the viewport, as a CSS `translate`. Measured
 * from its centre and untransformed size, so the opening animation's scale does not skew it.
 */
function fitInView(el: HTMLElement): string {
  const rect = el.getBoundingClientRect()
  if (rect.width === 0) return ''
  const shift = (centre: number, size: number, room: number) => {
    const start = centre - size / 2
    const over = start + size - (room - VIEW_MARGIN)
    // Too big to fit is left to max-height: never push its start off screen to make room for its end.
    return over > 0 ? -Math.min(over, Math.max(0, start - VIEW_MARGIN)) : Math.max(0, VIEW_MARGIN - start)
  }
  const x = shift(rect.left + rect.width / 2, el.offsetWidth, window.innerWidth)
  const y = shift(rect.top + rect.height / 2, el.offsetHeight, window.innerHeight)
  return x === 0 && y === 0 ? '' : `${x}px ${y}px`
}

function StackButton({ stack, tabIndex, open, setOpenStack, pins }: StackButtonProps) {
  const desk = useDesk()
  const state = useDeskState()
  const { running, focused, minimized } = statusOf(state, stack.items)
  const onOpenChange = (next: boolean) => setOpenStack(next ? stack.id : null)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const panelId = useId()

  useEffect(() => {
    if (!open) return
    panel.current?.querySelector<HTMLButtonElement>('[data-rove]:not(:disabled)')?.focus()
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (!panel.current?.contains(target) && !button.current?.contains(target)) setOpenStack(null)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open, setOpenStack])

  // Anchored to its slot, a stack from a low item would open past the bottom of the screen.
  useLayoutEffect(() => {
    if (open && panel.current) panel.current.style.translate = fitInView(panel.current)
  }, [open])

  const close = () => {
    onOpenChange(false)
    button.current?.focus()
  }

  const select = (item: DockItem) => {
    selectDockItem(desk, item)
    onOpenChange(false)
  }

  const badges = stackBadge(stack.items)
  const context = useContextMenu({ label: stack.label, items: stack.contextMenu ?? (() => []), disabled: !stack.contextMenu })
  // A kept stack sits among the kept items: something carried lands in front of it, and it can be carried.
  const droppable = Boolean(pins && stack.movable)
  const { dropProps } = useDropTarget({ accepts: pinAccepts(pins), onDrop: drag => deliver(pins, drag, stack.id), disabled: !droppable })
  const source = useDragSource<string>({ type: DOCK_ITEM, disabled: !(droppable && pins?.onMove) })
  const preview = stack.icon ?? (
    <span className="desk-dock-preview">
      {stack.items.slice(0, 4).map(i => (
        <span key={i.id}>{i.icon}</span>
      ))}
    </span>
  )
  const drag = droppable && pins?.onMove ? source.dragProps(stack.id, <span className="desk-dock-icon">{preview}</span>) : {}

  return (
    <span className="desk-dock-slot">
      <button
        ref={button}
        type="button"
        data-rove
        tabIndex={tabIndex}
        className="desk-dock-item"
        data-stack
        // A stack with no icon of its own previews its items in a 2×2 grid, drawn larger than one glyph.
        data-preview={stack.icon == null || undefined}
        aria-label={stack.label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        data-running={running || undefined}
        data-focused={focused || undefined}
        data-minimized={minimized || undefined}
        {...dropProps}
        {...drag}
        onClick={() => onOpenChange(!open)}
        onContextMenu={context.target.onContextMenu}
        // The menu's keys first; Escape and the rest are the stack's own, on its panel.
        onKeyDown={context.target.onKeyDown}
      >
        <span className="desk-dock-icon" aria-hidden="true">
          {preview}
        </span>
        {badges != null && <Badge>{badges}</Badge>}
        <span className="desk-dock-tip" aria-hidden="true">
          {stack.label}
        </span>
      </button>
      {open && (
        <div
          ref={panel}
          id={panelId}
          role="dialog"
          aria-label={stack.label}
          className="desk-stack"
          onKeyDown={event => {
            if (event.key === 'Escape') {
              event.preventDefault()
              close()
              return
            }
            roveFocus(event, { next: ['ArrowRight', 'ArrowDown'], previous: ['ArrowLeft', 'ArrowUp'] })
          }}
        >
          <p className="desk-stack-title">{stack.label}</p>
          <div className="desk-stack-grid">
            {stack.items.map(item => {
              const status = statusOf(state, [item])
              return (
                <button
                  key={item.id}
                  type="button"
                  data-rove
                  className="desk-stack-item"
                  data-running={status.running || undefined}
                  data-minimized={status.minimized || undefined}
                  disabled={item.disabled}
                  onClick={() => select(item)}
                >
                  <span className="desk-dock-icon" aria-hidden="true">
                    {item.icon}
                    {item.badge != null && <Badge>{item.badge}</Badge>}
                  </span>
                  <span className="desk-stack-label">{item.label}</span>
                  {item.description && <span className="desk-stack-description">{item.description}</span>}
                </button>
              )
            })}
          </div>
        </div>
      )}
      {context.menu}
    </span>
  )
}
