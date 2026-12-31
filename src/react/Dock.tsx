import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react'
import type { KeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import type { WindowId } from '../core/types.js'
import { ABOUT_WINDOW, openAppSettings, openPanel, placeAppDockItems, useDeskApp } from './app.js'
import { statusOf } from './dockStatus.js'
import type { DockStatus } from './dockStatus.js'
import { useHosted } from './hosted.js'
import { badgeText, HostedDock, selectDockItem, tidyRules } from './hostDock.js'
import { dockFit } from './dockFit.js'
import { useDesk, useDeskState } from './context.js'
import { useContextMenu } from './contextMenu.js'
import { useDragSource, useDropTarget } from './dnd.js'
import type { Accepts, Drag } from './dnd.js'
import { accepted, dragged } from './dragContext.js'
import { useLayer } from './layers.js'
import type { MenuItem } from './MenuBar.js'

/** One thing the dock opens: a window, or whatever its `onSelect` does. */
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
  /**
   * Its name to assistive technology and in its tooltip, where that says more than its label: a workspace asleep. A
   * hosted app's dock does not send it to its host.
   */
  readonly name?: string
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
  /**
   * Draw the icon as an app's own picture, full size, with no plate under it: a workspace in a host's dock (HIG §4),
   * which takes you to another place, never a window here.
   */
  readonly appIcon?: boolean
}

/** The drag type of an item carried along the dock; its payload is the item's id. */
export const DOCK_ITEM = 'desk.dock-item'

/**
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

/** Several items behind one icon, fanned out when it is pressed: the windows used less often. */
export interface DockStack {
  readonly id: string
  readonly label: string
  readonly items: readonly DockItem[]
  /** Defaults to the first four item icons, the way a folder previews its contents. */
  readonly icon?: ReactNode
  /**
   * The icon as an image, for a host that draws the dock. See `DockItem.image`. A host draws it only when none of
   * the first four items has an `image`; otherwise it previews theirs, 2×2, as a stack without an `icon` is drawn.
   */
  readonly image?: string
  /** What a right-click (or the Menu key) offers for the stack itself: Remove from Dock. */
  readonly contextMenu?: () => readonly MenuItem[]
  /** A kept stack: it takes drops and can be carried along the dock, as a `movable` item can. */
  readonly movable?: boolean
  /**
   * A folder of workspaces in a host's dock, not a stack of windows (HIG §4): it is drawn with its own `icon`, and its
   * panel is a grid of the workspaces' app icons, drawn as `appIcon` items are.
   */
  readonly folder?: boolean
}

/** What a dock is given, in order: items, stacks, separators, and where Settings and About go. */
export type DockEntry =
  | ({ readonly type: 'item' } & DockItem)
  | ({ readonly type: 'stack' } & DockStack)
  | { readonly type: 'separator'; readonly id: string }
  /** Where the app wants its Settings or About item: see `dockSettings()` and `dockAbout()`. */
  | { readonly type: 'settings' | 'about'; readonly id: string }

/** A dock entry for one item. */
export const dockItem = (item: DockItem): DockEntry => ({ type: 'item', ...item })
/** A dock entry for a stack. */
export const dockStack = (stack: DockStack): DockEntry => ({ type: 'stack', ...stack })
/** A rule between groups of the dock: core windows, stacks, pins. Its id names it, as `system` does Settings and About's group. */
export const dockSeparator = (id: string): DockEntry => ({ type: 'separator', id })

/**
 * Which edge of the desk the dock stands against. Left by default: a bottom dock takes height from
 * every window, which is what a laptop has least of, and on a Mac it sits on top of the real one.
 */
export type DockSide = 'left' | 'right' | 'bottom'

/** The props of `Dock`. */
export interface DockProps {
  readonly entries: readonly DockEntry[]
  readonly label?: string
  /** `overlay` floats the dock over its positioned parent, against the edge `side` names; `inline` leaves layout to you. */
  readonly placement?: 'overlay' | 'inline'
  /**
   * An overlay dock on the left or right stands in a column, and makes its own room: a stage beside
   * it starts where the dock ends, so no window opens underneath it.
   */
  readonly side?: DockSide
  readonly className?: string
  readonly pins?: DockPins
  /**
   * A stack, a stack's own menu or an item's menu opens (`true`), as its panel is put on the page and before it is painted, or the last
   * one closes (`false`), including when the dock goes with one open; not as the person moves from one to another.
   * A host whose page sits under its apps' views lifts it while one is open, as the panel or menu rises over them.
   */
  readonly onStackOpenChange?: (open: boolean) => void
  /**
   * The pointer comes over the dock, or keyboard focus (focus-visible) onto one of its items (`true`), or neither
   * holds any more (`false`), including when the dock goes while hovered; not as the pointer or the focus moves
   * from one item to another. A touch is not a hover. A host whose page sits under its apps' views lifts it
   * meanwhile, so a tip and the magnified item, which reach past the dock toward the desk, are drawn whole.
   */
  readonly onHoverChange?: (hovered: boolean) => void
  /**
   * The ids of the entries that may fold, in order, when the dock cannot hold its buttons even at its least size
   * (`--desk-dock-size-min`): they go into one More stack from the last, at the first folded one's place (HIG §4,
   * desk#274). Only items fold. Without it nothing folds, and the buttons only grow smaller.
   */
  readonly fold?: readonly string[]
  /**
   * Whose items `fold` names: a host whose dock shows one workspace's items at a time passes that workspace's id. When
   * it changes, the dock refits at once, even with the pointer or the keyboard on it, and More is a new stack; while it
   * holds, More stays the same stack as its windows come and go. Without it, the owner is taken to change when none of
   * the items that may fold were among those before.
   */
  readonly foldKey?: string
}

/** Says `true` to `tell` as `on` becomes true and `false` as it stops or the component goes; nothing on a repeat. */
function useTellWhile(on: boolean, tell: ((on: boolean) => void) | undefined) {
  const told = useRef(tell)
  told.current = tell
  useLayoutEffect(() => {
    if (!on) return
    told.current?.(true)
    return () => told.current?.(false)
  }, [on])
}

/** What of a dock is up, one at a time: a stack's panel, or a menu (an item's or a stack's own). */
type DockLayer = { readonly kind: 'panel' | 'menu'; readonly id: string }

/** Opens and closes the dock's layer. Closing clears it only while it is still that one, so a late close of a panel a menu replaced changes nothing. */
interface DockLayers {
  readonly open: (kind: DockLayer['kind'], id: string) => void
  readonly close: (kind: DockLayer['kind'], id: string) => void
}

/** Clicks the browser made of a press a dock item already answered at its release: none of them is a second click. */
const answered = new WeakSet<Event>()

/** How long after a release its click may still come: a finger's comes after its lift, not with it. */
const CLICK_AFTER_RELEASE_MS = 1000

/**
 * A press on a dock item finished by its release, wherever the item is by then (desk#297). The browser clicks only what
 * is under the pointer at both ends, and the dock can change under a held press: a switch landing, or the front
 * workspace's items coming or going, moves every icon after them, so the release falls on another item or a gap and no
 * click comes. A finger's release goes to the item it touched however far that moved, and its click to whatever is under
 * it by then. WebKitGTK and Electron may make no click even of a release on the item. So the release does what the click
 * would, wherever it falls, and the click the browser then makes of that press, if any, is passed by. A press that
 * moved as far as starts a drag, was cancelled (the browser took the pointer), or opened the item's menu (a right-click,
 * a long press, Ctrl-click on a Mac) is no click, and its click is passed by too. A click no press of this item came
 * before, from the keyboard (Enter, Space), a script or an assistive tool, is a click. Spread `onPointerDown` and
 * `onClick` on the item; chain `onPointerDown` after the item's own.
 */
function usePressToRelease(act: () => void) {
  const latest = useRef(act)
  latest.current = act
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])
  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    stop.current?.()
    if (event.button !== 0 || !event.isPrimary) return
    const item = event.currentTarget
    const { pointerId, clientX: x, clientY: y } = event
    // The press's own click, wherever it goes: to this item, one drawn anew in its place, or what came under the pointer.
    // Only a pointer's click (`detail` from 1); taken off by the next press (not another finger of this one), or a while
    // after the release.
    const claim = (click: MouseEvent) => {
      if (click.detail < 1) return
      answered.add(click)
      unclaim()
    }
    let late: ReturnType<typeof setTimeout> | undefined
    const unclaim = () => {
      clearTimeout(late)
      removeEventListener('click', claim, true)
      removeEventListener('pointerdown', next, true)
    }
    const next = (down: PointerEvent) => down.isPrimary && unclaim()
    // Whether the release is still a click: not once the press is carried into a drag or opens the menu.
    let clicks = true
    const refuse = () => {
      clicks = false
      removeEventListener('pointermove', moved, true)
      item.removeEventListener('contextmenu', refuse)
    }
    const moved = (move: PointerEvent) => move.pointerId === pointerId && dragged(move.clientX - x, move.clientY - y) && refuse()
    const ended = (end: PointerEvent) => {
      if (end.pointerId !== pointerId) return
      const click = end.type === 'pointerup' && clicks
      done()
      if (click) latest.current()
    }
    const done = () => {
      refuse()
      removeEventListener('pointerup', ended, true)
      removeEventListener('pointercancel', ended, true)
      late = setTimeout(unclaim, CLICK_AFTER_RELEASE_MS)
      stop.current = null
    }
    addEventListener('pointermove', moved, true)
    addEventListener('pointerup', ended, true)
    addEventListener('pointercancel', ended, true)
    addEventListener('click', claim, true)
    addEventListener('pointerdown', next, true)
    item.addEventListener('contextmenu', refuse)
    stop.current = done
  }
  const onClick = (event: ReactMouseEvent<HTMLElement>) => {
    if (!answered.has(event.nativeEvent)) latest.current()
  }
  return { onPointerDown, onClick }
}

// Only this container's own buttons: the dock must not rove into an open stack, nor a stack back out.
const roveButtons = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLButtonElement>('[data-rove]:not(:disabled)')].filter(
    b => b.parentElement?.closest('[role="toolbar"], .desk-stack') === container,
  )

/**
 * Leaves exactly one of a container's own buttons in the tab order, after its items changed: the one that
 * had it may have gone ("Remove from Dock"), or be disabled, and then the container could not be reached.
 */
function keepOneTabStop(container: HTMLElement | null) {
  if (!container) return
  const buttons = roveButtons(container)
  const stops = buttons.filter(b => b.tabIndex === 0)
  if (stops.length === 1) return
  const keep = stops.find(b => b === document.activeElement) ?? stops[0] ?? buttons[0]
  buttons.forEach(b => (b.tabIndex = b === keep ? 0 : -1))
}

/**
 * Moves focus among the buttons in a container with arrow keys, Home and End. A key with Ctrl, Alt, Meta or Shift
 * held is left alone: it may be a shell's switching key (Super+Ctrl+↑ in a vertical dock), not a step along.
 */
export function roveFocus(event: KeyboardEvent<HTMLElement>, keys: { next: string[]; previous: string[] }) {
  if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
  const buttons = roveButtons(event.currentTarget)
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

/**
 * The dock: a toolbar of the windows people return to, one tab stop with arrow keys along it, showing which
 * are open, focused or minimized. In hosted mode it draws nothing and sends its entries to the host.
 */
export function Dock(props: DockProps) {
  // In hosted mode the host draws one dock for every app, with its own Settings and About: this one
  // sends it the app's entries instead.
  return useHosted() ? <HostedDock entries={props.entries} /> : <DrawnDock {...props} />
}

function DrawnDock({ entries: given, label = 'Dock', placement = 'overlay', side = 'left', className, pins, onStackOpenChange, onHoverChange, fold, foldKey }: DockProps) {
  const vertical = side !== 'bottom'
  const desk = useDesk()
  const app = useDeskApp()
  // Settings and About, where every Desk app has them, when the app has declared itself. Kept while the entries are,
  // so a render that changes nothing here does not measure the dock again.
  const placed = useMemo(
    () =>
      tidyRules(
        placeAppDockItems(given, app, {
          settings: () => openAppSettings(desk, app),
          about: () => openPanel(desk, ABOUT_WINDOW),
        }),
      ),
    [given, app, desk],
  )
  const toolbar = useRef<HTMLDivElement>(null)
  const [pointerIn, setPointerIn] = useState(false)
  const [keyIn, setKeyIn] = useState(false)
  const { fit, foldable, owner, refitting } = useDockFit(toolbar, placed, fold, foldKey, vertical, pointerIn, keyIn)
  // Folding a group's windows away leaves its rule with nothing to part.
  const entries = tidyRules(foldInto(placed, foldable, fit.folded, owner))
  const focusedAt = useKeepFocusAsItemsFold(toolbar, refitting, fit.folded)
  // One layer is up at a time, a stack's panel or a menu, and a menu rises over the apps as a panel does. A menu opening
  // over a panel replaces it in the same change, so the host hears one open across the handover (desk#511).
  const [layer, setLayer] = useState<DockLayer | null>(null)
  // A stack or item that went while its layer was up, as one Settings left empty, comes back closed.
  if (layer && !entries.some(e => e.id === layer.id)) setLayer(null)
  // A press in the dock while a menu is up, until its release, and the menu it closed: that menu's layer waits for what
  // the press opens (another item's menu, a stack's panel) to replace it, so the host hears one open (desk#521).
  const pressing = useRef(false)
  const held = useRef<string | null>(null)
  const layers = useMemo<DockLayers>(
    () => ({
      // Any layer opening replaces the held menu's, its own menu opening again included.
      open: (kind, id) => {
        held.current = null
        setLayer(current => (current?.kind === kind && current.id === id ? current : { kind, id }))
      },
      close: (kind, id) =>
        kind === 'menu' && pressing.current
          ? (held.current = id)
          : setLayer(current => (current?.kind === kind && current.id === id ? null : current)),
    }),
    [],
  )
  const menuUp = layer?.kind === 'menu'
  useEffect(() => {
    if (!menuUp) return
    // On the window, so it hears the press before the menu's own close on the document.
    const onPress = (event: PointerEvent) => {
      pressing.current = toolbar.current?.contains(event.target as Node) === true
    }
    const fold = () => {
      const id = held.current
      held.current = null
      if (id !== null) layers.close('menu', id)
    }
    // After the release's own events, as a stack's panel folds: a right-click may come after it (Windows). A right-click
    // ends the press too, as the system's own menu, for an item with none, can keep the release.
    const onRelease = () => {
      if (pressing.current) setTimeout(fold)
      pressing.current = false
    }
    const onAway = () => {
      pressing.current = false
      fold()
    }
    const listen = (how: typeof addEventListener) => {
      how('pointerdown', onPress, true)
      for (const type of ['pointerup', 'pointercancel', 'contextmenu']) how(type, onRelease, true)
      how('blur', onAway)
    }
    listen(addEventListener)
    return () => {
      // A fold still to come finds nothing held.
      pressing.current = false
      held.current = null
      listen(removeEventListener)
    }
  }, [menuUp, layers])
  const openStack = layer?.kind === 'panel' ? layer.id : null
  useTellWhile(layer !== null, onStackOpenChange)
  // Hover is the dock's, not an item's, so moving along it says nothing.
  useTellWhile(pointerIn || keyIn, onHoverChange)
  const firstFocusable = entries.find(e => e.type !== 'separator')?.id
  // Roving moves the tab stop by hand, out of React's sight: after each render, make sure there still is one.
  useLayoutEffect(() => keepOneTabStop(toolbar.current))
  // A focused item that went fired no blur: once focus is no longer in the dock, it is not hovered by the keyboard.
  // While focus is still to be put back (a refit passed by), it has not left, so the host hears no false hover.
  useLayoutEffect(() => {
    if (keyIn && focusedAt.current === null && !toolbar.current?.contains(document.activeElement)) setKeyIn(false)
  })
  const { dropProps } = useDropTarget({
    accepts: pinAccepts(pins),
    onDrop: drag => deliver(pins, drag, null),
    disabled: !pins,
  })

  return (
    <div
      ref={toolbar}
      role="toolbar"
      aria-label={label}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      className={['desk-dock', className].filter(Boolean).join(' ')}
      data-placement={placement}
      data-side={side}
      style={fit.size === null ? undefined : ({ '--desk-dock-size': `${fit.size}px` } as CSSProperties)}
      {...dropProps}
      onPointerEnter={event => event.pointerType !== 'touch' && setPointerIn(true)}
      onPointerLeave={event => event.pointerType !== 'touch' && setPointerIn(false)}
      onFocus={event => {
        const more = event.target.closest('.desk-dock-slot')?.querySelector<HTMLButtonElement>(':scope > [data-more]')
        focusedAt.current = more ? roveButtons(event.currentTarget).indexOf(more) : ON_AN_ITEM
        setKeyIn(event.target.matches(':focus-visible'))
      }}
      onBlur={event => {
        if (event.currentTarget.contains(event.relatedTarget)) return
        // Focus left the dock: More going later takes nothing with it. (React drops the blur of a button it removes.)
        focusedAt.current = null
        setKeyIn(false)
      }}
      onKeyDown={event => {
        if ((event.target as HTMLElement).closest('.desk-stack')) return
        roveFocus(event, vertical ? { next: ['ArrowDown'], previous: ['ArrowUp'] } : { next: ['ArrowRight'], previous: ['ArrowLeft'] })
      }}
    >
      {entries.map(entry => {
        if (entry.type === 'separator') return <span key={entry.id} className="desk-dock-separator" role="separator" />
        if (entry.type === 'item')
          return <DockButton key={entry.id} item={entry} tabIndex={entry.id === firstFocusable ? 0 : -1} pins={pins} layers={layers} />
        return (
          <StackButton
            key={entry.id}
            stack={entry}
            tabIndex={entry.id === firstFocusable ? 0 : -1}
            open={openStack === entry.id}
            layers={layers}
            pins={pins}
          />
        )
      })}
    </div>
  )
}

/**
 * A stack as the dock draws it. `attention` is More's alone: how many of its windows have a badge. More shows only its
 * own count, and an attention dot for these, never a second number beside it (HIG §4).
 */
type DrawnStack = DockStack & { readonly attention?: number }

/** A stack, as a dock entry. */
type StackEntry = { readonly type: 'stack' } & DrawnStack

/**
 * The More stack the folded entries go into: its id is this and its fold's owner's, so it stays one stack as its windows
 * come and go, and a host's switch to another workspace closes it, as that workspace's own stacks close.
 */
export const MORE_STACK = 'desk-dock-more'

/** A px length from a computed style; null when it is not one. */
function pxOf(value: string): number | null {
  const match = /^\s*(-?[\d.]+)px\s*$/.exec(value)
  return match ? Number(match[1]) : null
}

/**
 * A probe for the dock's sizes, `--desk-dock-size` and `--desk-dock-size-min`, put in the dock's parent: drawn at them,
 * so a token in rem, calc() or var() is read in px, and resized as they change, so the dock refits. In the parent
 * because the dock sets its own size as it fits.
 */
function sizeProbe(parent: HTMLElement): HTMLElement {
  const probe = document.createElement('span')
  probe.className = 'desk-dock-probe'
  probe.setAttribute('aria-hidden', 'true')
  probe.style.cssText =
    'position: absolute; top: 0; left: 0; visibility: hidden; pointer-events: none; width: var(--desk-dock-size); height: var(--desk-dock-size-min)'
  parent.append(probe)
  return probe
}

/** The sizes [probe] is drawn at, in px; null where a token is not a length. */
function dockSizes(probe: HTMLElement): { readonly largest: number | null; readonly least: number | null } {
  const style = getComputedStyle(probe)
  return { largest: pxOf(style.width), least: pxOf(style.height) }
}

/** [entries] with the last [count] of [foldable] in one More stack, at the first folded one's place; [owner] keys it. */
export function foldInto<E extends DockEntry>(entries: readonly E[], foldable: readonly string[], count: number, owner = ''): readonly (E | StackEntry)[] {
  if (count < 2) return entries
  const folding = new Set(foldable.slice(-count))
  const items = entries.filter((e): e is E & { readonly type: 'item' } & DockItem => e.type === 'item' && folding.has(e.id))
  const head = items[0]
  if (!head || items.length < 2) return entries
  const first = entries.indexOf(head)
  const attention = items.filter(i => hasBadge(i.badge)).length
  const more: StackEntry = {
    type: 'stack',
    id: JSON.stringify([MORE_STACK, owner]),
    // The count is in the name in words, as it is drawn: HIG §2, a count said, not read out as "More (5)". So is the
    // attention its dot shows. Items, not windows: a host's launchers fold too.
    label: `More, ${items.length} items${attention === 0 ? '' : `, ${attention} ${attention === 1 ? 'needs' : 'need'} attention`}`,
    icon: <span className="desk-dock-more" aria-hidden="true">{items.length}</span>,
    items,
    attention,
  }
  return entries.flatMap((e, at): (E | StackEntry)[] => (at === first ? [more] : e.type === 'item' && folding.has(e.id) ? [] : [e]))
}

/** A length along the dock's axis of [el], its margins included. */
function lengthAlong(el: Element, vertical: boolean): number {
  const rect = el.getBoundingClientRect()
  const style = getComputedStyle(el)
  const margins = vertical
    ? (Number.parseFloat(style.marginTop) || 0) + (Number.parseFloat(style.marginBottom) || 0)
    : (Number.parseFloat(style.marginLeft) || 0) + (Number.parseFloat(style.marginRight) || 0)
  return (vertical ? rect.height : rect.width) + margins
}

/** A rule's length along [dock], measured from one it draws, or from one put in for the measure if it draws none. */
function ruleLength(dock: HTMLElement, vertical: boolean): number {
  const drawn = dock.querySelector(':scope > .desk-dock-separator')
  if (drawn) return lengthAlong(drawn, vertical)
  const probe = document.createElement('span')
  probe.className = 'desk-dock-separator'
  dock.append(probe)
  const length = lengthAlong(probe, vertical)
  probe.remove()
  return length
}

/**
 * Whose items may fold: [foldKey] when given, else a count that moves on when none of [foldable] were foldable before
 * (another workspace's windows, not this one's coming and going). Kept in a ref, as a render run twice gives one answer.
 */
function useFoldOwner(foldKey: string | undefined, foldable: readonly string[]): string {
  const seen = useRef<{ ids: readonly string[]; generation: number }>({ ids: [], generation: 0 })
  const { ids, generation } = seen.current
  const moved = ids.length > 0 && foldable.length > 0 && !foldable.some(id => ids.includes(id))
  if (foldable.length > 0) seen.current = { ids: foldable, generation: moved ? generation + 1 : generation }
  return foldKey ?? String(seen.current.generation)
}

/** Where focus is in the dock when it is not on More or in its panel. */
const ON_AN_ITEM = -1

/**
 * Keeps focus in the dock as items fold, in a commit the fit asked no other after ([refitting], which it clears): a
 * switch's first commit, before the new owner's fit, and a refit not yet drawn are passed by. Focus that went with an item
 * as it folded ([folded] grew) moves to More. Focus that went with More, as it folded no more or remounted for another
 * owner, moves to the More there is now, else to the item that takes More's place. The ref it returns is More's place
 * while focus is on it or in its panel, kept as More moves; ON_AN_ITEM while focus is elsewhere in the dock; else null.
 */
function useKeepFocusAsItemsFold(toolbar: RefObject<HTMLDivElement | null>, refitting: RefObject<boolean>, folded: number) {
  const focusedAt = useRef<number | null>(null)
  const foldedBefore = useRef(folded)
  useLayoutEffect(() => {
    const bar = toolbar.current
    const was = focusedAt.current
    const grew = folded > foldedBefore.current
    foldedBefore.current = folded
    const settled = !refitting.current
    refitting.current = false
    // An item that went in a commit passed by did not fold (folds are drawn in a settled one): it went with its workspace.
    if (!settled && was === ON_AN_ITEM && document.activeElement === document.body) focusedAt.current = null
    if (!bar || was === null || !settled) return
    const buttons = roveButtons(bar)
    const more = bar.querySelector<HTMLButtonElement>(':scope > .desk-dock-slot > [data-more]')
    const active = document.activeElement
    // Still on More or in its panel: More moves as the windows before it close, so keep its place now.
    if (more && active && more.parentElement?.contains(active)) focusedAt.current = buttons.indexOf(more)
    // Focus went with what it was on: nothing has it now.
    if (active !== null && active !== document.body) return
    const into = was === ON_AN_ITEM ? (grew ? more : null) : (more ?? buttons[Math.min(was, buttons.length - 1)])
    // Moved or not, focus is no longer in the dock: a later fold takes nothing from it.
    focusedAt.current = null
    if (!into) return
    buttons.forEach(b => (b.tabIndex = b === into ? 0 : -1))
    into.focus()
  })
  return focusedAt
}

/**
 * Fits the dock in [toolbar] to its room (dockFit.ts): the size its buttons are drawn at (null at their largest, so the
 * host's own value holds) and how many of [fold]'s entries go into More. Worked out from the room and the stylesheet's
 * costs, never from how the dock was drawn last, after each render and as the room changes. Not while the pointer is on
 * the dock, so nothing moves out from under it; while the keyboard is on it only the size changes, since folding
 * would take the focused item out from under it. Neither holds once the fold's owner changes: the dock refits at once
 * for another workspace's items, which were never under the pointer.
 */
function useDockFit(
  toolbar: RefObject<HTMLDivElement | null>,
  entries: readonly DockEntry[],
  fold: readonly string[] | undefined,
  foldKey: string | undefined,
  vertical: boolean,
  pointerIn: boolean,
  keyIn: boolean,
) {
  const [fit, setFit] = useState<{ size: number | null; folded: number; owner: string }>({ size: null, folded: 0, owner: '' })
  const [room, setRoom] = useState(0)
  // Only items fold, and only those still in the dock.
  const foldable = useMemo(() => {
    const items = new Set(entries.filter(e => e.type === 'item').map(e => e.id))
    return (fold ?? []).filter(id => items.has(id))
  }, [entries, fold])
  const owner = useFoldOwner(foldKey, foldable)
  const sameOwner = fit.owner === owner
  // As many as are folded now: fewer once folded windows close, and none once fewer than two are left to fold, or until
  // another owner's items are fitted.
  const folded = foldable.length < 2 || !sameOwner ? 0 : Math.min(fit.folded, foldable.length)
  const probe = useRef<HTMLElement | null>(null)
  // Whether this commit's fit asked for another, read and cleared by useKeepFocusAsItemsFold, whose effect runs after.
  const refitting = useRef(false)
  // Before the fit below, which reads the probe: the room and the sizes, refitting as either changes.
  useLayoutEffect(() => {
    const parent = toolbar.current?.parentElement
    if (!parent) return
    const put = sizeProbe(parent)
    probe.current = put
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => setRoom(r => r + 1))
    observer?.observe(parent)
    observer?.observe(put)
    return () => {
      observer?.disconnect()
      put.remove()
      probe.current = null
    }
  }, [toolbar])
  useLayoutEffect(() => {
    const el = toolbar.current
    const parent = el?.parentElement
    if (!el || !parent || !probe.current || (pointerIn && sameOwner)) return
    const sizes = dockSizes(probe.current)
    const largest = sizes.largest
    const least = sizes.least ?? largest
    // A token that draws nothing, unset or not a length (a page without tokens.css), leaves the fit off, not at 0.
    if (largest === null || largest <= 0 || least === null || least <= 0) return
    const axis = vertical ? 'height' : 'width'
    // The longest the dock may be: drawn as long as can be, its max-height or max-width holds it at its room.
    const before = el.style[axis]
    el.style[axis] = '100000px'
    const roomNow = vertical ? el.clientHeight : el.clientWidth
    el.style[axis] = before
    // Not drawn (display: none, a hidden workspace): nothing to fit, and room comes back as a resize.
    if (roomNow <= 0) return
    const style = getComputedStyle(el)
    const costs = {
      room: roomNow,
      padding: vertical
        ? (Number.parseFloat(style.paddingTop) || 0) + (Number.parseFloat(style.paddingBottom) || 0)
        : (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0),
      gap: Number.parseFloat(vertical ? style.rowGap : style.columnGap) || 0,
      rule: ruleLength(el, vertical),
    }
    const shapeOf = (count: number) => {
      const drawn = tidyRules(foldInto(entries, foldable, count, owner))
      const rules = drawn.filter(e => e.type === 'separator').length
      return { buttons: drawn.length - rules, rules }
    }
    const next = dockFit(costs, { largest, least, foldable: foldable.length }, shapeOf, keyIn && sameOwner ? folded : undefined)
    const size = next.size === largest ? null : next.size
    if (size !== fit.size || next.folded !== folded || !sameOwner) {
      refitting.current = true
      setFit({ size, folded: next.folded, owner })
    }
  }, [toolbar, entries, foldable, owner, sameOwner, vertical, pointerIn, keyIn, room, fit.size, folded])
  return { fit: { size: fit.size, folded }, foldable, owner, refitting }
}

/** Whether a badge is drawn: not for null, undefined or a boolean (`failed && '!'`), as a host's dock reads it. */
const hasBadge = (badge: ReactNode) => badgeText(badge) !== undefined

/** A badge, its id named by the button's `aria-describedby`: the button's label is all its name says. */
function Badge({ id, children }: { readonly id: string; readonly children: ReactNode }) {
  return (
    <span id={id} className="desk-dock-badge">
      {children}
    </span>
  )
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
  /** The dock's layer: the item's menu is one, so it replaces a stack's panel as it opens. */
  readonly layers: DockLayers
}

function DockButton({ item, tabIndex, pins, layers }: DockButtonProps) {
  const desk = useDesk()
  const { running, focused, minimized } = statusOf(useDeskState(), [item])
  const badgeId = useId()
  const badged = hasBadge(item.badge)
  const context = useContextMenu({
    label: item.label,
    items: item.contextMenu ?? (() => []),
    disabled: !item.contextMenu,
    onOpenChange: open => (open ? layers.open : layers.close)('menu', item.id),
  })
  // Only kept items take drops, so something carried lands among them and never splits the fixed ones.
  const droppable = Boolean(pins && item.movable)
  const { dropProps } = useDropTarget({ accepts: pinAccepts(pins), onDrop: drag => deliver(pins, drag, item.id), disabled: !droppable })
  const source = useDragSource<string>({ type: DOCK_ITEM, disabled: !(droppable && pins?.onMove) })
  const drag = droppable && pins?.onMove ? source.dragProps(item.id, <span className="desk-dock-icon">{item.icon}</span>) : null
  const select = () => selectDockItem(desk, item)
  const pressed = usePressToRelease(select)
  return (
    <>
    <button
      type="button"
      data-rove
      tabIndex={tabIndex}
      className="desk-dock-item"
      aria-label={item.name ?? item.label}
      aria-describedby={badged ? badgeId : undefined}
      data-running={running || undefined}
      data-focused={focused || undefined}
      data-minimized={minimized || undefined}
      data-app={item.appIcon || undefined}
      data-menu-open={context.open || undefined}
      // An item with a menu stays reachable while it cannot open, so it can still be removed.
      disabled={item.disabled && !item.contextMenu}
      aria-disabled={(item.disabled && item.contextMenu && true) || undefined}
      {...dropProps}
      {...(drag ?? {})}
      onPointerDown={event => {
        drag?.onPointerDown(event)
        context.target.onPointerDown(event)
        pressed.onPointerDown(event)
      }}
      data-desk-context-menu
      onClick={pressed.onClick}
      onContextMenu={context.target.onContextMenu}
      onKeyDown={context.target.onKeyDown}
    >
      <span className="desk-dock-icon" aria-hidden="true">
        {item.icon}
      </span>
      {badged && <Badge id={badgeId}>{item.badge}</Badge>}
      <span className="desk-dock-tip" aria-hidden="true">
        {item.name ?? item.label}
      </span>
    </button>
    {context.menu}
    </>
  )
}

interface StackButtonProps {
  readonly stack: DrawnStack
  readonly tabIndex: number
  readonly open: boolean
  readonly pins: DockPins | undefined
  /** The dock's layer, stable across renders: the panel is one, and so is the stack's own menu. */
  readonly layers: DockLayers
}

/**
 * What a stack is waiting on, gathered onto its closed icon. Numbers ADD UP — a stack hides its
 * items, so "2 of your items have something" answers a question nobody asked. A badge is a
 * ReactNode, so a non-numeric one cannot be summed and a partial sum would read as a total: a
 * stack holding one falls back to the count of badged items. Null when nothing is waiting. A count
 * written out ("3") is a number too: it is how a host's dock gets one, as `badgeText` sends it.
 */
function stackBadge(items: readonly DockItem[]): ReactNode | null {
  const badged = items.filter(i => hasBadge(i.badge))
  if (badged.length === 0) return null
  const numbers = badged.map(({ badge: b }) => (typeof b === 'number' ? b : typeof b === 'string' && /^\d+$/.test(b) ? Number(b) : null))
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

function StackButton({ stack, tabIndex, open, layers, pins }: StackButtonProps) {
  const desk = useDesk()
  const state = useDeskState()
  const { running, focused, minimized } = statusOf(state, stack.items)
  const onOpenChange = (next: boolean) => (next ? layers.open : layers.close)('panel', stack.id)
  const slot = useRef<HTMLSpanElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const panelId = useId()
  // A press in the dock away from the panel, until its release: the focus it moves to an item doesn't fold the panel.
  const pressing = useRef(false)

  useEffect(() => {
    if (!open) return
    panel.current?.querySelector<HTMLButtonElement>('[data-rove]:not(:disabled)')?.focus()
    const fold = () => layers.close('panel', stack.id)
    let later = 0
    const onPointerDown = (event: PointerEvent) => {
      // A release can be kept from the page, as by the system's own menu: each press starts over.
      pressing.current = false
      const target = event.target as Node
      if (panel.current?.contains(target) || button.current?.contains(target)) return
      // A press elsewhere in the dock folds the panel at its release, not as it lands: a right-click or a long press
      // there opens that item's menu first, which takes the dock's layer in the same change, so the host hears one open
      // across the handover and the fold then has nothing to do (desk#511, #520). A press outside the dock folds it now.
      if (!slot.current?.closest('.desk-dock')?.contains(target)) return fold()
      pressing.current = true
    }
    // After the release's own events: Windows gives a right-click after the release, not before.
    const onRelease = () => {
      if (!pressing.current) return
      pressing.current = false
      later = window.setTimeout(fold)
    }
    // Switching away closes it, as a menu: left open, a host's lifted page would stay over the app it comes back to.
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('pointerup', onRelease)
    document.addEventListener('pointercancel', onRelease)
    addEventListener('blur', fold)
    return () => {
      pressing.current = false
      clearTimeout(later)
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('pointerup', onRelease)
      document.removeEventListener('pointercancel', onRelease)
      removeEventListener('blur', fold)
    }
  }, [open, layers, stack.id])

  // Anchored to its slot, a stack from a low item would open past the bottom of the screen.
  useLayoutEffect(() => {
    if (open && panel.current) panel.current.style.translate = fitInView(panel.current)
  }, [open])

  const close = () => {
    onOpenChange(false)
    button.current?.focus()
  }
  // A layer, as the overlays are: Escape folds it away from the panel or its button (where Shift+Tab out of the
  // panel lands), ahead of a sheet open in some window behind it.
  useLayer(panelId, open, close)

  // Back to the stack first, as the panel goes: what the item opens may take focus from there, or may not.
  const select = (item: DockItem) => {
    close()
    selectDockItem(desk, item)
  }

  // More draws a dot for what its windows are waiting on, and says it in its name: a sum beside its count would read
  // as one number.
  const badges = stack.attention === undefined ? stackBadge(stack.items) : null
  const context = useContextMenu({
    label: stack.label,
    items: stack.contextMenu ?? (() => []),
    disabled: !stack.contextMenu,
    onOpenChange: next => (next ? layers.open : layers.close)('menu', stack.id),
  })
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
  const drag = droppable && pins?.onMove ? source.dragProps(stack.id, <span className="desk-dock-icon">{preview}</span>) : null
  const toggle = () => onOpenChange(!open)
  const pressed = usePressToRelease(toggle)

  return (
    <span
      ref={slot}
      className="desk-dock-slot"
      // Focus leaving the panel and its button folds it away, as a pointer outside does, so it is not left open over what has
      // focus: but not the focus a press in the dock moves to an item, which folds it at its release (desk#511).
      onBlur={event => {
        const to = event.relatedTarget
        if (open && to instanceof Node && !slot.current?.contains(to) && !pressing.current) onOpenChange(false)
      }}
    >
      <button
        ref={button}
        type="button"
        data-rove
        tabIndex={tabIndex}
        className="desk-dock-item"
        data-stack
        data-folder={stack.folder || undefined}
        data-more={stack.attention === undefined ? undefined : true}
        // A stack with no icon of its own previews its items in a 2×2 grid, drawn larger than one glyph.
        data-preview={stack.icon == null || undefined}
        aria-label={stack.label}
        aria-describedby={badges != null ? `${panelId}-badge` : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        data-running={running || undefined}
        data-focused={focused || undefined}
        data-minimized={minimized || undefined}
        data-menu-open={context.open || undefined}
        {...dropProps}
        {...(drag ?? {})}
        onPointerDown={event => {
          drag?.onPointerDown(event)
          context.target.onPointerDown(event)
          pressed.onPointerDown(event)
        }}
        data-desk-context-menu
        onClick={pressed.onClick}
        onContextMenu={context.target.onContextMenu}
        // The menu's keys first; Escape and the rest are the stack's own, on its slot and panel.
        onKeyDown={context.target.onKeyDown}
      >
        <span className="desk-dock-icon" aria-hidden="true">
          {preview}
        </span>
        {badges != null && <Badge id={`${panelId}-badge`}>{badges}</Badge>}
        {stack.attention ? <span className="desk-dock-badge" data-dot aria-hidden="true" /> : null}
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
          data-folder={stack.folder || undefined}
          onKeyDown={event => roveFocus(event, { next: ['ArrowRight', 'ArrowDown'], previous: ['ArrowLeft', 'ArrowUp'] })}
        >
          <p className="desk-stack-title">{stack.label}</p>
          <div className="desk-stack-grid">
            {stack.items.map((item, i) => {
              const status = statusOf(state, [item])
              const badgeId = `${panelId}-${i}-badge`
              return (
                <button
                  key={item.id}
                  type="button"
                  data-rove
                  className="desk-stack-item"
                  data-running={status.running || undefined}
                  data-minimized={status.minimized || undefined}
                  data-app={item.appIcon || undefined}
                  disabled={item.disabled}
                  aria-label={item.name}
                  aria-describedby={hasBadge(item.badge) ? badgeId : undefined}
                  onClick={() => select(item)}
                >
                  <span className="desk-dock-icon" aria-hidden="true">
                    {item.icon}
                    {hasBadge(item.badge) && <Badge id={badgeId}>{item.badge}</Badge>}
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
