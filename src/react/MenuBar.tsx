import { Children, useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, ReactNode, Ref } from 'react'
import { announcePerform, canPerform, perform, subscribeSheets, windowElement } from '../core/commands.js'
import type { CommandId } from '../core/commands.js'
import { focusedId, isMinimized } from '../core/desk.js'
import { bindShortcuts, formatShortcut, isApplePlatform, isEditable, matchesShortcut, parseShortcut } from '../core/shortcuts.js'
import type { Keymap } from '../core/shortcuts.js'
import type { Desk } from '../core/desk.js'
import type { DeskState, WindowId } from '../core/types.js'
import type { DeskIcon } from '../core/hosted.js'
import type { HostWindow } from '../core/hostWindow.js'
import { ABOUT_WINDOW, boundByDesk, hostOwnsShortcuts, openPanel, placeAppMenuItems, useDeskApp } from './app.js'
import { useDesk, useDeskState, useLook } from './context.js'
import { hasModKey, hostMenuModel, readFlag, sameHostModel } from './hostMenu.js'
import { useLayer } from './layers.js'
import { isWidgetInFront, setWidgetInFront, useWidgetsInFront } from './widgets.js'
import type { Widget } from './widgets.js'
import type { HostMenu, MenuHost } from './hostMenu.js'
import { useHosted, useHostMenu } from './hosted.js'
import { deskIcon } from './icons.js'
import { lineKey, readsRightToLeft } from './direction.js'
import { joinFrontMenus, useFrontMenus } from './windowMenus.js'
import { WindowControls } from './windowControls.js'
import { useHostWindowState } from './hostWindowState.js'
import { NOTHING_TYPED, typeahead } from './typeahead.js'
import type { Typed } from './typeahead.js'

/*
 * A menu bar in the AppKit manner. Menus never take keyboard focus from the
 * window you were working in — they are driven by a document key listener while
 * open — so a command chosen from a menu reaches the same responder a shortcut
 * would. Items ask the responder chain whether they are enabled as the menu opens.
 */

type Flag = boolean | (() => boolean)

interface ItemCommon {
  readonly label: string
  /** Shown after the label, muted. */
  readonly detail?: string
  readonly shortcut?: string
  readonly checked?: Flag
}

/** A row in a menu: a command the responder chain answers, an action of its own, a separator or a header. */
export type MenuItem =
  | ({ readonly type: 'command'; readonly command: CommandId; readonly args?: unknown } & ItemCommon)
  | ({
      readonly type: 'action'
      readonly onSelect: () => void
      readonly disabled?: Flag
      /** It reads the form (Send, Save): a field being typed in commits its text before `onSelect` runs. See `useCommand`. */
      readonly endsEditing?: boolean
    } & ItemCommon)
  | { readonly type: 'separator' }
  | { readonly type: 'header'; readonly label: string }

/** One menu in the bar, its title and its items. */
export interface Menu {
  readonly id: string
  /** The accessible name, and the title when `title` is not given. */
  readonly label: string
  /** A richer title: an icon, a badge. */
  readonly title?: ReactNode
  /** The app's own menu: its name, set in bold. Conventionally the first one. */
  readonly emphasis?: boolean
  /**
   * A status menu's title as one of Desk's icons, which also crosses to a host (`title` can't). `label`
   * names it; `title`, when given, is drawn instead.
   */
  readonly icon?: DeskIcon
  /** A short count beside the icon, at most 4 characters ("99+"); `''` for a dot. Say it in `label` too. */
  readonly badge?: string
  /** Items, or a function called each time the menu opens — for lists that change, like open windows. */
  readonly items: readonly MenuItem[] | (() => readonly MenuItem[])
}

type Options<T> = Omit<T, 'type' | 'label'>
/** An item that performs a command, enabled when something in the responder chain would handle it now. */
export const menuCommand = (label: string, command: CommandId, options: Omit<Options<Extract<MenuItem, { type: 'command' }>>, 'command'> = {}): MenuItem => ({
  type: 'command',
  label,
  command,
  ...options,
})
/**
 * An item that calls a function of its own; its shortcut calls it too, while it is enabled. `endsEditing: true` for one
 * that reads the form (Send, Save, Submit): chosen or by its shortcut, a field being typed in commits its text first.
 * Not for Undo, formatting or navigation.
 */
export const menuAction = (label: string, onSelect: () => void, options: Omit<Options<Extract<MenuItem, { type: 'action' }>>, 'onSelect'> = {}): MenuItem => ({
  type: 'action',
  label,
  onSelect,
  ...options,
})
/** A rule between groups of items. */
export const menuSeparator = (): MenuItem => ({ type: 'separator' })
/** A heading over a group of items: not chosen, and skipped by the keyboard. */
export const menuHeader = (label: string): MenuItem => ({ type: 'header', label })

/**
 * One item per open window, the key window checked — what a Window menu lists at its foot. A
 * minimized window says so and is still listed: the menu is where someone looks for a window
 * they cannot see, and choosing it brings it back.
 */
export function windowMenuItems(state: DeskState, focus: (id: WindowId) => void, title: (id: WindowId) => string): MenuItem[] {
  const key = focusedId(state)
  return state.windows.map(w =>
    menuAction(title(w.id), () => focus(w.id), {
      checked: w.id === key,
      ...(isMinimized(state, w.id) ? { detail: 'Minimized' } : {}),
    }),
  )
}

/**
 * "Widgets in front", and an item for each widget, ticked while it is kept in front of the windows: the
 * section a Window menu carries, after a separator. Nothing at all when the app has no widgets, so the
 * section is not there either. Choosing one brings it in front or sends it back, and that is remembered.
 */
export function widgetMenuItems(widgets: readonly Widget[], scope = ''): MenuItem[] {
  if (!widgets.length) return []
  return [
    menuHeader('Widgets in front'),
    ...widgets.map(({ id, label }) =>
      menuAction(label, () => setWidgetInFront(id, !isWidgetInFront(id, scope), scope), { checked: () => isWidgetInFront(id, scope) }),
    ),
  ]
}

/** The props of `MenuBar`. */
export interface MenuBarProps {
  /** Menus on the leading side, in order. The first is conventionally the app's own. */
  readonly menus: readonly Menu[]
  /** Status menus on the trailing side. */
  readonly status?: readonly Menu[]
  /** Leading content before the menus, e.g. the app's mark. Not drawn when there is a `host`. */
  readonly leading?: ReactNode
  /** Trailing content after the status menus, e.g. a clock. Not drawn when there is a `host`. */
  readonly trailing?: ReactNode
  /**
   * A native menu bar to put the menus in instead. The bar then draws nothing: it publishes the
   * menus and status menus to the host as data, again whenever they change or focus moves, and runs
   * the item the host says was chosen. Anything that should reach the host is a menu or a status
   * menu, since `leading` and `trailing` cannot cross. An action's shortcut crosses `showOnly`, a label
   * for a key the app binds, as the drawn bar treats it. Enablement
   * that changes through app state alone, with no render or focus move, shows stale until the next.
   */
  readonly host?: MenuHost
  readonly label?: string
  /** Bind the shortcuts of command and action items, in every menu. Default true. A `host` still gets every shortcut. */
  readonly shortcuts?: boolean
  readonly className?: string
  /**
   * Drives the bar from code. `focus()` puts the focus on the first title, as Tab arriving at the bar does.
   * `open(id)` opens the menu or status menu with that id as the keyboard does, ready for the arrow keys, and gives
   * the focus back where it was on a choice or Escape (from a title, where the keyboard came from): a status widget opening the status menu that changes it, say. No such
   * menu, or inert: nothing. Set only where the bar is drawn here: a host's menu bar leaves it null.
   */
  readonly handle?: Ref<MenuBarHandle>
  /**
   * The host window this bar is the frame of, when the host draws none of its own (an Electron window with
   * `titleBarStyle: 'hidden'`, on Linux and Windows). The bar then drags that window, and its minimize, zoom and close
   * sit at the bar's trailing end, in the look's order, drawn as an unfocused window's while it is not focused and
   * left out in full screen. Only for a bar drawn here: with a `host`, or hosted, the system's frame is used and this
   * is ignored. On a Mac, the system's menu bar (`host`) is the one to use.
   */
  readonly frame?: HostWindow
}

/** A menu item as it stands when the menu opens: whether it can be chosen, and whether it is checked. */
export interface ResolvedMenuItem {
  readonly item: MenuItem
  readonly enabled: boolean
  readonly checked: boolean | undefined
}
type Resolved = ResolvedMenuItem

interface OpenMenu {
  readonly id: string
  readonly items: readonly Resolved[]
  readonly active: number
  readonly via: 'pointer' | 'keyboard'
  /** What has been typed in it (typeahead.ts): its own, so it starts afresh as a menu opens. */
  readonly typed?: Typed
}

/** Can this item be moved to and chosen: an enabled command or action, not a separator or header. */
export const selectable = (r: Resolved) => r.enabled && (r.item.type === 'command' || r.item.type === 'action')

/**
 * Items as they stand now: commands ask the responder chain whether anything would handle them, from [from] when
 * given (where the keyboard was before a menu took it: see `chainFrom`).
 */
export const resolveMenuItems = (desk: Desk | null, items: readonly MenuItem[], from?: Element): Resolved[] =>
  items.map(item => ({
    item,
    enabled:
      item.type === 'command' ? canPerform(desk, item.command, from ? { from } : {})
      : item.type === 'action' ? !readFlag(item.disabled)
      : false,
    checked: item.type === 'command' || item.type === 'action' ? readFlag(item.checked) : undefined,
  }))

/** The next selectable item from `from`, wrapping; -1 when there is none. */
export const stepMenu = (items: readonly Resolved[], from: number, delta: 1 | -1) => {
  for (let i = 1; i <= items.length; i++) {
    const index = (from + delta * i + items.length * 2) % items.length
    if (items[index] && selectable(items[index])) return index
  }
  return -1
}

/**
 * Where a command chosen from a menu will start, for a menu that took the keyboard from [element]: the element, when
 * it is in the key window, as the chain starts from the focus there once the menu gives it back; else where the
 * chain starts anyway (undefined). So a menu enables its items as choosing them would act (desk#344).
 */
export const chainFrom = (desk: Desk | null, element: Element | null | undefined): Element | undefined => {
  const key = desk ? focusedId(desk.getState()) : null
  const window = key && element?.isConnected ? windowElement(element.ownerDocument, key) : null
  return window && element && window.contains(element) ? element : undefined
}

/**
 * Runs a chosen item: a command through the responder chain, an action its own function, after what is typed is
 * finished when it is marked `endsEditing` (a command's handler says so itself).
 */
export const runMenuItem = (desk: Desk | null, item: MenuItem, menus?: () => readonly Menu[]): void => {
  if (item.type === 'command') return void perform(desk, item.command, item.args)
  if (item.type !== 'action') return
  if (!item.endsEditing) return item.onSelect()
  // The field's commit redraws the app, so the item now in the same place holds an onSelect that sees the new value:
  // run that one, not the one drawn before it.
  // Found again by what it is, not by identity: a menu's items may be made anew on every call or every render.
  const same = (it: MenuItem) => it.type === 'action' && it.label === item.label && it.shortcut === item.shortcut
  const matches = () => (menus?.() ?? []).map(m => (typeof m.items === 'function' ? m.items() : m.items).filter(same))
  const before = matches()
  const m = before.findIndex(list => list.length > 0)
  announcePerform()
  // Among items alike, the first: the one the menu shows first, as its shortcut would run.
  const now = m >= 0 ? matches()[m]?.[0] : item
  // Asked again: what was typed is now in the form, and may be what closes the item (a bad recipient blocks Send). An
  // item the commit took away runs nothing.
  if (now?.type === 'action' && !readFlag(now.disabled)) now.onSelect()
}

interface MenuRowProps {
  readonly resolved: Resolved
  /** The row's element id, which the menu's `aria-activedescendant` names. */
  readonly id: string
  readonly active: boolean
  readonly apple: boolean
  readonly onMouseDown?: (event: ReactMouseEvent) => void
  readonly onPointerMove: () => void
  readonly onPointerLeave?: () => void
  readonly onClick: () => void
}

/** One row of an open menu, as the menu bar and a context menu both draw it. */
export function MenuRow({ resolved, id, active, apple, ...handlers }: MenuRowProps) {
  const { item } = resolved
  if (item.type === 'separator') return <div role="separator" className="desk-menu-separator" />
  if (item.type === 'header') return <div role="presentation" className="desk-menu-header">{item.label}</div>
  const checkable = resolved.checked !== undefined
  return (
    <div
      id={id}
      role={checkable ? 'menuitemcheckbox' : 'menuitem'}
      aria-checked={checkable ? resolved.checked : undefined}
      aria-disabled={!resolved.enabled || undefined}
      className="desk-menu-item"
      data-active={active || undefined}
      {...handlers}
    >
      <span className="desk-menu-check" aria-hidden="true">{resolved.checked ? '✓' : ''}</span>
      <span className="desk-menu-label">{item.label}</span>
      {item.detail && <span className="desk-menu-detail" title={item.detail}>{item.detail}</span>}
      {item.shortcut && <kbd className="desk-menu-shortcut">{formatShortcut(item.shortcut, apple)}</kbd>}
    </div>
  )
}

/**
 * Bring the row the keyboard moved to into view, in a menu taller than the space it has and so
 * scrolled. Nearest, so a row already in view does not move; keyboard moves only, so a row the
 * pointer is resting on half-hidden at the edge does not jump out from under it.
 */
export const revealMenuItem = (id: string): void => {
  document.getElementById(id)?.scrollIntoView?.({ block: 'nearest' })
}

/**
 * Where a key moves the active row of an open menu, the bar's or a context menu's: arrows, Home and End
 * step over what cannot be chosen; typing finds a row as a pop-up button's does (typeahead.ts), a word typed
 * quickly the first row from here it starts, the same letter again the next. [typed] is what the open menu has had typed,
 * handed back with the row (none when typing starts no row). Undefined for any other key, so it goes on to whatever else listens.
 */
export const menuMove = (items: readonly Resolved[], active: number, event: KeyboardEvent | ReactKeyboardEvent, typed: Typed = NOTHING_TYPED): { index: number | undefined; typed: Typed } | undefined => {
  const step = (index: number) => ({ index, typed })
  switch (event.key) {
    case 'ArrowDown': return step(stepMenu(items, active, 1))
    case 'ArrowUp': return step(stepMenu(items, active < 0 ? items.length : active, -1))
    case 'Home': return step(stepMenu(items, -1, 1))
    case 'End': return step(stepMenu(items, items.length, -1))
  }
  if (event.key.length !== 1 || event.metaKey || event.ctrlKey || event.altKey) return undefined
  const found = typeahead(items.map(r => (selectable(r) && 'label' in r.item ? r.item.label : null)), active, typed, event.key, Date.now())
  return { index: found.index < 0 ? undefined : found.index, typed: found.typed }
}

/**
 * The shortcut of every command item in these menus, as `bindShortcuts` takes them; `keep` leaves some out.
 * So do those Desk binds on the command itself (⌘, for Settings): the item shows it, and binding it here too would be twice.
 */
/**
 * How far along the line from the bar's start `title` starts: where a menu scrolled in from the row that gives way hangs,
 * from the bar rather than its hidden row. From the right where the bar reads right to left, so the menu is mirrored (desk#605).
 */
const fromBarStart = (title: Element, bar: Element): number => {
  const [t, b] = [title.getBoundingClientRect(), bar.getBoundingClientRect()]
  return readsRightToLeft(bar) ? b.right - t.right : t.left - b.left
}

const menuKeymap = (menus: readonly Menu[], keep: (shortcut: string) => boolean = () => true): Keymap =>
  Object.fromEntries(
    menus
      .flatMap(m => (typeof m.items === 'function' ? m.items() : m.items))
      .flatMap(i =>
        i.type === 'command' && i.shortcut && !boundByDesk(i.shortcut, i.command) && keep(i.shortcut)
          ? // With its args, so the shortcut runs the command as choosing the item does.
            [[i.shortcut, i.args === undefined ? i.command : { command: i.command, args: i.args }] as const]
          : [],
      ),
  )

/**
 * The shortcuts of every item in [menus], read at each key press: a command's through `bindShortcuts`, an action's
 * here, so a key an item shows is a key that works (desk#355). An action's runs while it is enabled, never a bare key
 * typed into a field, and never one a command took first; `keep` leaves some out, `keepAction` some actions.
 */
const bindMenuShortcuts = (
  desk: Desk | null,
  menus: () => readonly Menu[],
  apple: boolean,
  keep: (shortcut: string) => boolean = () => true,
  keepAction = keep,
): (() => void) => {
  const stop = bindShortcuts(desk, () => menuKeymap(menus(), keep), { apple })
  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || !event.key) return
    for (const [menu, item] of menus().flatMap(m => (typeof m.items === 'function' ? m.items() : m.items).map(item => [m.id, item] as const))) {
      if (item.type !== 'action' || !item.shortcut || !keepAction(item.shortcut)) continue
      const shortcut = parseShortcut(item.shortcut)
      if (!matchesShortcut(event, shortcut, apple)) continue
      const plain = !shortcut.mod && !shortcut.ctrl && !shortcut.alt && !shortcut.super
      if ((plain && isEditable(event.target)) || readFlag(item.disabled)) return
      event.preventDefault()
      runMenuItem(desk, item, () => menus().filter(m => m.id === menu))
      return
    }
  }
  addEventListener('keydown', onKey)
  return () => {
    stop()
    removeEventListener('keydown', onKey)
  }
}

/** Whether a host gives this shortcut a key of its own: those it says, or else every one with `mod` or `super` in it. */
const ownedBy = (host: MenuHost) => (shortcut: string) => (host.ownsShortcut ? host.ownsShortcut(shortcut) : hasModKey(shortcut))

/**
 * The menu bar: menus along the top, driven by pointer or keyboard without taking focus from the window being
 * worked in, so a command reaches what a shortcut would. Given a `host`, or in hosted mode, it draws nothing
 * and publishes its menus to the host instead.
 */
export function MenuBar(given: MenuBarProps) {
  const desk = useDesk()
  const app = useDeskApp()
  const hosted = useHosted()
  const hostMenu = useHostMenu()
  // About and Settings in the app menu, or About at the end of Help on Windows, before either bar sees the
  // menus: drawn or in a host's menu bar, they are placed once. The item shows ⌘,; Desk binds it on the
  // command, or the host owns it. In hosted mode they are the host's, which has one About and one Settings
  // for every app it runs.
  // The window in front adds its menus, after the app's own and before Window and Help, in either bar.
  const front = useFrontMenus(desk)
  const menus = useMemo(
    () => joinFrontMenus(hosted ? given.menus : placeAppMenuItems(given.menus, app, () => openPanel(desk, ABOUT_WINDOW)), front, given.status),
    [given.menus, given.status, app, desk, hosted, front],
  )
  const props = menus === given.menus ? given : { ...given, menus }
  // In hosted mode the host's menu bar is the default `host`: one given here still wins.
  const host = props.host ?? hostMenu
  if (host) return <HostedMenuBar {...props} host={host} />
  return hosted ? null : <DrawnMenuBar {...props} />
}

/**
 * The menus in a host's menu bar. Draws nothing. It publishes after every render, since menus are
 * rebuilt on every render and a publish that changes nothing is skipped; again once the commit's
 * effects have run, since commands registered after the bar exist only then; again when focus moves,
 * because whether a command can run depends on what has focus; again when a sheet covers a window or
 * stops, as the window's items then answer as off or on again; and an empty list on the way out,
 * so the host never shows a menu the page has taken down.
 */
function HostedMenuBar({ menus, status = [], host, shortcuts = true }: MenuBarProps & { readonly host: MenuHost }) {
  const desk = useDesk()
  useDeskState() // a menu that lists the open windows changes when they do
  useWidgetsInFront() // and one that ticks the widgets in front, when one is ticked
  const apple = useMemo(isApplePlatform, [])
  const model = hostMenuModel(menus, status, command => canPerform(desk, command))

  /* What a chosen id runs, kept fresh on every render, including those that publish nothing new:
     the model can match the last one while its functions do not, and an old one would act on state
     that has since moved on. */
  const latest = useRef({ menus, status, run: model.run, menuOf: model.menuOf })
  latest.current = { menus, status, run: model.run, menuOf: model.menuOf }
  const last = useRef<readonly HostMenu[] | null>(null)

  const publish = useCallback(
    (next: readonly HostMenu[]) => {
      if (last.current !== null && sameHostModel(last.current, next)) return
      last.current = next
      host.publish(next)
    },
    [host],
  )

  // Asks every command again, as things stand now, and publishes what changed.
  const refresh = useCallback(() => {
    const fresh = hostMenuModel(latest.current.menus, latest.current.status, command => canPerform(desk, command))
    latest.current = { ...latest.current, run: fresh.run, menuOf: fresh.menuOf }
    publish(fresh.model)
  }, [desk, publish])

  useEffect(() => {
    publish(model.model)
    /* A component after the bar registers its commands in an effect that runs after this one, so
       the model drawn at render calls them disabled: ask again once this commit's effects are done. */
    let live = true
    queueMicrotask(() => {
      if (live) refresh()
    })
    return () => {
      live = false
    }
  })

  useEffect(() => {
    const choose = (id: string) => {
      const item = latest.current.run.get(id)
      /* Asked again as it is chosen, as an opening menu asks: what was published can be stale, and
         a host's key equivalent fires whatever its menu last showed. An id this bar never published,
         or one from an older model, does nothing. */
      const [now] = item ? resolveMenuItems(desk, [item]) : []
      if (!now || !selectable(now)) return
      const menu = latest.current.menuOf?.get(id)
      runMenuItem(desk, now.item, () => [...latest.current.menus, ...latest.current.status].filter(m => m.id === menu))
    }
    document.addEventListener('focusin', refresh)
    const unsubscribe = host.onSelect(choose)
    return () => {
      document.removeEventListener('focusin', refresh)
      unsubscribe()
      last.current = null
      host.publish([])
    }
  }, [desk, host, publish, refresh])
  // A sheet that covers a window, or stops, changes what its menus can do without a render here (desk#526).
  useEffect(() => subscribeSheets(refresh), [refresh])

  // The host gives its own shortcuts a key; the page binds the rest, read at each key press. Desk's own
  // shortcuts (⌘,) step aside for the host's too, while it is up.
  useEffect(() => hostOwnsShortcuts(desk, ownedBy(host)), [desk, host])
  useEffect(() => {
    if (!shortcuts) return undefined
    const owns = ownedBy(host)
    // An action's shortcut crosses showOnly, so the host gives it no key: the page binds it, unless the host says it owns it.
    return bindMenuShortcuts(desk, () => [...latest.current.menus, ...latest.current.status], apple, shortcut => !owns(shortcut), shortcut => !host.ownsShortcut?.(shortcut))
  }, [desk, host, shortcuts, apple])

  return null
}

/** Why the bar's menus closed: dismissed, an item chosen, or the person went elsewhere. */
export type MenuBarClose = 'escape' | 'choice' | 'away'

/** What a host's shell adds to the drawn bar, which draws the one bar for its apps. */
export interface DrawnMenuBarProps extends MenuBarProps {
  /** Before the status menus, at the trailing end: a search field. */
  readonly search?: ReactNode
  /**
   * The bar is done with: a menu dismissed (Escape, its open title clicked) or Escape on a title, with the focus
   * no longer in the bar; an item chosen, after it ran; or a click, Tab or the window's focus elsewhere.
   * Once each time a menu opened or a title took the focus.
   */
  readonly onClose?: (reason: MenuBarClose) => void
  /** Shown, and nothing in it opens or takes the focus. */
  readonly inert?: boolean
  /**
   * Menus after `menus` that give way when the bar is short of room: each title is capped and cut to an
   * ellipsis, its whole name its tooltip, narrower still, and those past the room hidden whole, so `menus`,
   * `search` and `status` always show. After a rule.
   */
  readonly yielding?: readonly Menu[]
  /**
   * Status menus before `status` that give way too: each title capped and cut to an ellipsis as in
   * `yielding`, and narrower still when the bar is short of room, before `yielding` does, so `status` always shows.
   */
  readonly yieldingStatus?: readonly Menu[]
  /** A title's accessible name and tooltip in place of its label: who the menu belongs to, say. */
  readonly nameOf?: (menu: Menu) => string
  /** True as a menu opens, before it is drawn; false as the last closes, before `onClose`. Not between titles. */
  readonly onOpenChange?: (open: boolean) => void
}

/** What `handle` gives: the bar driven from code. */
export interface MenuBarHandle {
  focus(): void
  open(menuId: string): void
}

/** The bar drawn on the page. A host's shell draws its one bar with it too. */
export function DrawnMenuBar({ menus, status = [], leading, trailing, label = 'Menu bar', shortcuts = true, className, search, onClose, inert, handle, yielding, yieldingStatus = [], nameOf, onOpenChange, frame }: DrawnMenuBarProps) {
  const desk = useDesk()
  const all = useMemo(() => [...menus, ...(yielding ?? []), ...yieldingStatus, ...status], [menus, yielding, yieldingStatus, status])
  // Where the status menus start, and where those that give way end.
  const lead = all.length - status.length - yieldingStatus.length
  const kept = all.length - status.length
  const [open, setOpen] = useState<OpenMenu | null>(null)
  // Whether a menu shows, told as it changes: before it is drawn, so a host can make room for it in time.
  const showing = useRef(false)
  const openChange = useRef(onOpenChange)
  openChange.current = onOpenChange
  const show = (next: OpenMenu | null) => {
    if (showing.current !== !!next) openChange.current?.((showing.current = !!next))
    setOpen(next)
  }
  // Gone while a menu shows: none does now.
  useEffect(() => () => show(null), [])
  const [roving, setRoving] = useState(0)
  const bar = useRef<HTMLDivElement>(null)
  const titles = useRef(new Map<string, HTMLButtonElement>())
  // Where focus was before the keyboard reached the menu bar, so a chosen command starts from there.
  const returnTo = useRef<HTMLElement | null>(null)
  const baseId = useId()
  const apple = useMemo(isApplePlatform, [])
  // The title in the tab order, kept in the bar when menus leave it (the window that added them went).
  const stop = Math.min(roving, all.length - 1)

  // A menu open, or a title with the focus: the bar is in use until it is done with, said once (onClose).
  const engaged = useRef(false)
  /*
   * A menu `open()` showed: what had the focus then, or null for nothing. One rule: a choice, Escape, or a command
   * that opens another menu goes back to it; anything else ends the bar's use as ever. Undefined: not opened so.
   */
  const opener = useRef<HTMLElement | null | undefined>(undefined)
  const done = (reason: MenuBarClose) => {
    opener.current = undefined
    if (!engaged.current) return
    engaged.current = false
    onClose?.(reason)
  }
  const isTitle = (el: unknown) => [...titles.current.values()].includes(el as HTMLButtonElement)
  // The bar moving the focus out itself, which says why on its own.
  const moving = useRef(false)
  const leave = (to = returnTo.current) => {
    moving.current = true
    if (to?.isConnected) to.focus()
    else (document.activeElement as HTMLElement | null)?.blur()
    moving.current = false
  }

  // Opened from the keyboard in the bar, items are enabled as from where it was before: a choice gives it back there
  // first. A pointer's choice leaves the focus where it is, so its menu asks from there.
  const resolve = (menu: Menu, via: OpenMenu['via']): Resolved[] =>
    resolveMenuItems(
      desk,
      typeof menu.items === 'function' ? menu.items() : menu.items,
      via === 'keyboard' && bar.current?.contains(document.activeElement) ? chainFrom(desk, opener.current !== undefined ? opener.current : returnTo.current) : undefined,
    )
  const step = stepMenu

  const openMenu = (index: number, via: OpenMenu['via'], active: 'first' | 'last' | 'none' = 'first') => {
    const menu = all[(index + all.length) % all.length]
    if (!menu) return
    const items = resolve(menu, via)
    engaged.current = true
    setRoving(all.indexOf(menu))
    show({
      id: menu.id,
      items,
      via,
      active: active === 'none' ? -1 : active === 'first' ? step(items, -1, 1) : step(items, items.length, -1),
    })
    if (via === 'keyboard') titles.current.get(menu.id)?.focus()
  }

  const close = (returnFocus: boolean) => {
    const was = open
    show(null)
    if (returnFocus && was) titles.current.get(was.id)?.focus()
  }

  // Closed without a choice: done with, unless the keyboard is still on a title.
  const dismiss = (returnFocus: boolean) => {
    const from = opener.current
    close(returnFocus && from === undefined)
    if (from !== undefined) leave(from)
    if (from !== undefined || !bar.current?.contains(document.activeElement)) done('escape')
  }

  const activate = (resolved: Resolved | undefined) => {
    if (!resolved || !selectable(resolved)) return
    const wasKeyboard = open?.via === 'keyboard'
    const chosenFrom = open?.id
    show(null)
    // Keyboard use put focus on the menu bar; send it back so the command starts where the person was working.
    const from = opener.current
    opener.current = undefined
    if (from !== undefined) leave(from)
    else if (wasKeyboard && bar.current?.contains(document.activeElement)) leave()
    runMenuItem(desk, resolved.item, () => menusNow.current.filter(m => m.id === chosenFrom))
    // A command that opened a menu (`open()`) keeps the bar in use, going back where this one would have.
    if (opener.current === undefined) done('choice')
  }

  // A layer, as the overlays are: Escape closes an open menu ahead of a sheet open in some window behind it.
  useLayer(`${baseId}-menu`, open !== null, () => dismiss(open?.via === 'keyboard'))

  // Inert, as over a host's overview: what was open closes, and the person is elsewhere.
  useEffect(() => {
    if (!inert) return
    show(null)
    done('away')
  }, [inert])

  useImperativeHandle(handle, () => ({
    focus: () => {
      const first = all[0]
      if (inert || !first) return
      // Asked for from another page or view: there is no element here to go back to, so the bar gives the focus up.
      returnTo.current = null
      // The person is in the bar now: Escape from a menu `open()` showed stays there.
      opener.current = undefined
      setRoving(0)
      titles.current.get(first.id)?.focus()
    },
    open: menuId => {
      const index = all.findIndex(m => m.id === menuId)
      if (inert || index < 0) return
      const from = document.activeElement
      // What has the focus now, or nothing; on a title, the opener of a menu `open()` showed, else where the keyboard came from to the bar.
      const to = isTitle(from) ? (opener.current !== undefined ? opener.current : returnTo.current) : from instanceof HTMLElement && from !== document.body ? from : null
      openMenu(index, 'keyboard')
      opener.current = to
    },
  }))

  // While a menu is open, the keyboard drives it without it ever holding focus.
  useEffect(() => {
    if (!open) return
    const menuIndex = all.findIndex(m => m.id === open.id)
    // Its menu left the bar while open (its window left the front): close it, or it takes keys unseen.
    if (menuIndex < 0) {
      show(null)
      done('away')
      return
    }
    const move = (active: number, typed: Typed) => {
      setOpen({ ...open, active, typed })
      revealMenuItem(`${baseId}-menu-${open.id}-${active}`)
    }
    const onKey = (event: KeyboardEvent) => {
      const handled = (() => {
        // The keys reach the document, not the bar: Left and Right are read at the bar, whose titles lie along the line.
        switch ((bar.current && lineKey({ key: event.key, currentTarget: bar.current })) ?? event.key) {
          case 'end': openMenu(menuIndex + 1, open.via); return true
          case 'start': openMenu(menuIndex - 1, open.via); return true
          case 'Enter':
          case ' ': activate(open.items[open.active]); return true
          case 'Tab': close(false); done('away'); return false
          default: {
            const moved = menuMove(open.items, open.active, event, open.typed)
            if (!moved) return false
            // Typing that starts no row is kept, so the word goes on; the key goes on too, as it always has.
            if (moved.index === undefined) setOpen({ ...open, typed: moved.typed })
            else move(moved.index, moved.typed)
            return moved.index !== undefined
          }
        }
      })()
      if (handled) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    const onPointerDown = (event: PointerEvent) => {
      if (bar.current?.contains(event.target as Node)) return
      show(null)
      done('away')
    }
    // Switching away closes it, as a context menu: left open, it would take keys meant for where focus comes back.
    const onAway = () => {
      show(null)
      done('away')
    }
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('pointerdown', onPointerDown, true)
    addEventListener('blur', onAway)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('pointerdown', onPointerDown, true)
      removeEventListener('blur', onAway)
    }
  })

  // Menus own their key equivalents, as in AppKit. Menus that build their items when opened are
  // read when a key is pressed, so their shortcuts work before the menu has ever been opened.
  const menusNow = useRef(all)
  menusNow.current = all
  useEffect(
    () =>
      shortcuts
        ? bindMenuShortcuts(desk, () => menusNow.current, apple)
        : undefined,
    [desk, shortcuts, apple],
  )

  const onBarKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (open) return
    const index = all.findIndex(m => titles.current.get(m.id) === document.activeElement)
    if (index < 0) return
    const move = (to: number) => {
      const next = all[(to + all.length) % all.length]
      if (next) {
        setRoving(all.indexOf(next))
        titles.current.get(next.id)?.focus()
      }
    }
    // Left and Right by the line (lineKey), as the titles run right to left where the bar reads so; Home and End are its ends.
    switch (lineKey(event) ?? event.key) {
      case 'end': move(index + 1); break
      case 'start': move(index - 1); break
      case 'Home': move(0); break
      case 'End': move(all.length - 1); break
      case 'ArrowDown':
      case 'Enter':
      case ' ': openMenu(index, 'keyboard', 'first'); break
      case 'ArrowUp': openMenu(index, 'keyboard', 'last'); break
      // Out of the bar, back where the keyboard came from.
      case 'Escape': leave(); done('escape'); break
      default: return
    }
    event.preventDefault()
  }

  const renderMenu = (menu: Menu, index: number) => {
    const isOpen = open?.id === menu.id
    const titleId = `${baseId}-title-${menu.id}`
    const menuId = `${baseId}-menu-${menu.id}`
    // An icon and a badge, named by the label; a title of the app's own wins.
    const name = nameOf?.(menu) ?? menu.label
    const giving = index >= menus.length && index < kept
    // A title in the row that gives way, perhaps scrolled to by the keyboard: its menu hangs from the bar, under it.
    const under = giving && index < lead && isOpen ? titles.current.get(menu.id) : undefined
    // Only the text gives way, cut to an ellipsis; an icon and a badge keep their size.
    const text = giving ? <span className="desk-menubar-text">{menu.label}</span> : menu.label
    const plain = !menu.title && !menu.icon && menu.badge === undefined
    const face =
      menu.title ??
      (plain ? text : (
        <>
          {(menu.icon && deskIcon(menu.icon)) || text}
          {menu.badge !== undefined && <span className="desk-menubar-badge" aria-hidden="true">{menu.badge}</span>}
        </>
      ))
    return (
      <div className="desk-menubar-slot" key={menu.id} data-align={index >= lead ? 'end' : undefined} data-yield={(giving && index >= lead) || undefined}>
        <button
          ref={el => {
            if (el) titles.current.set(menu.id, el)
            else titles.current.delete(menu.id)
          }}
          id={titleId}
          type="button"
          role="menuitem"
          className="desk-menubar-title"
          aria-haspopup="menu"
          aria-expanded={isOpen}
          aria-controls={isOpen ? menuId : undefined}
          aria-label={plain && menu.label === name ? undefined : name}
          title={giving || !plain || menu.label !== name ? name : undefined}
          data-emphasis={menu.emphasis || undefined}
          tabIndex={index === stop ? 0 : -1}
          // Opening a menu with the pointer must not move focus out of the window being worked in.
          onMouseDown={event => event.preventDefault()}
          onClick={() => (isOpen ? dismiss(false) : openMenu(index, 'pointer', 'none'))}
          // A finger enters a title only as it taps it: the tap's click switches, and switching here first would make it close.
          onPointerEnter={event => {
            if (open && !isOpen && event.pointerType !== 'touch') openMenu(index, open.via, open.via === 'keyboard' ? 'first' : 'none')
          }}
        >
          {giving && menu.title ? <span className="desk-menubar-text">{face}</span> : face}
        </button>
        {isOpen && open && (
          <div
            id={menuId}
            role="menu"
            aria-labelledby={titleId}
            className="desk-menu"
            // Its own opaque surface: inside GNOME's bar it takes its states' and link's colours back from the bar's ink (desk#409).
            data-desk-surface=""
            style={under && { insetInlineStart: fromBarStart(under, bar.current!) }}
            aria-activedescendant={open.active >= 0 ? `${menuId}-${open.active}` : undefined}
          >
            {open.items.map((resolved, i) => (
              <MenuRow
                key={i}
                resolved={resolved}
                id={`${menuId}-${i}`}
                active={i === open.active}
                apple={apple}
                onMouseDown={event => event.preventDefault()}
                onPointerMove={() => {
                  if (open.active !== i && selectable(resolved)) setOpen({ ...open, active: i })
                }}
                onPointerLeave={() => {
                  if (open.via === 'pointer' && open.active === i) setOpen({ ...open, active: -1 })
                }}
                onClick={() => activate(resolved)}
              />
            ))}
          </div>
        )}
      </div>
    )
  }

  const classes = ['desk-menubar', className].filter(Boolean).join(' ')
  const menubar = (
    <div
      ref={bar}
      role="menubar"
      aria-label={label}
      // A frame's bar is the menus and the window's controls beside them, which are not menus: they go outside the
      // menubar, in the bar this is drawn in, so a screen reader hears a menubar of menus and a group of controls.
      className={frame ? 'desk-menubar-menus' : classes}
      inert={inert}
      onKeyDown={onBarKeyDown}
      onFocus={event => {
        const from = event.relatedTarget
        // From nowhere on the page (the window got the focus back), where it came from before still holds.
        if (from instanceof HTMLElement && !bar.current?.contains(from)) returnTo.current = from
        if (isTitle(event.target)) engaged.current = true
      }}
      onBlur={event => {
        if (!moving.current && !open && !isTitle(event.relatedTarget)) done('away')
      }}
    >
      {leading && <div className="desk-menubar-leading">{leading}</div>}
      {menus.map((menu, i) => renderMenu(menu, i))}
      {yielding && (
        <>
          {menus.length > 0 && <span role="separator" aria-orientation="vertical" className="desk-menubar-rule" />}
          <div className="desk-menubar-yield">{yielding.map((menu, i) => renderMenu(menu, menus.length + i))}</div>
        </>
      )}
      <span className="desk-menubar-spacer" />
      {search && <div className="desk-menubar-search">{search}</div>}
      {yieldingStatus.map((menu, i) => renderMenu(menu, lead + i))}
      {status.map((menu, i) => renderMenu(menu, kept + i))}
      {(trailing || trailing === 0) && (
        <div className="desk-menubar-trailing">
          {/* Bare text goes in a span, as only an element can give way to an ellipsis. */}
          {Children.map(trailing, child => (typeof child === 'string' || typeof child === 'number' ? <span>{child}</span> : child))}
        </div>
      )}
    </div>
  )
  if (!frame) return menubar
  return (
    <div className={classes} data-frame="" inert={inert}>
      {menubar}
      <FrameControls frame={frame} />
    </div>
  )
}

/**
 * The host window's own controls, at the trailing end of the bar that is its frame: what the system's title bar would
 * have had, in the look's order and drawn as a Desk window's are, acting on the host window. None in full screen,
 * where the system shows none either.
 */
function FrameControls({ frame }: { readonly frame: HostWindow }) {
  const look = useLook()
  const state = useHostWindowState(frame)
  if (!state || state.fullScreen) return null
  return (
    <div className="desk-menubar-window" role="group" aria-label="Window" data-focused={state.focused || undefined}>
      <WindowControls
        look={look}
        layout="desktop"
        filled={state.zoomed}
        onClose={() => frame.close()}
        onMinimize={() => frame.minimize()}
        onZoom={() => frame.zoom()}
      />
    </div>
  )
}
