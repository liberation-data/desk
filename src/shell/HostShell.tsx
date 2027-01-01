import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties, ReactNode, Ref, RefObject } from 'react'
import type { CommandTarget, DeskChrome, HostDockEntry, HostDockItem, HostMenu } from '../core/hosted.js'
import { shownMenus } from '../core/menus.js'
import type { ShownMenu } from '../core/menus.js'
import { applyTheme } from '../core/theme.js'
import type { DeskTheme } from '../core/theme.js'
import type { Frame } from '../core/types.js'
import { DeskProvider } from '../react/context.js'
import { Dock, roveFocus } from '../react/Dock.js'
import type { DockEntry, DockItem, DockSide } from '../react/Dock.js'
import { TOUCH, useMediaQuery } from '../react/mediaQuery.js'
import { DrawnMenuBar, menuAction, menuHeader, menuSeparator } from '../react/MenuBar.js'
import type { Menu, MenuBarClose, MenuBarHandle, MenuItem } from '../react/MenuBar.js'
import { openOverview, overviewCovers, overviewPhase, overviewTook, watchOverview } from './HostOverview.js'
import type { OverviewHandle } from './HostOverview.js'
import { afterPaint, framesShow } from './paint.js'
import { neighbour, pagePlatform, switchKeyAction, switchKeys, switchKeysHint, workspaceMenuAction } from './keys.js'
import type { SwitchKeys } from './keys.js'

/*
 * ONE DOCK AND ONE SWITCHER (OR MENU BAR) FOR SEVERAL APPS.
 *
 * A host that runs several Desk apps side by side, each in a view of its own, draws the chrome they
 * share once: the dock, and a switcher between them or one menu bar along the top. This is that
 * chrome, for the host's own page.
 * It draws; it moves nothing. The apps' views are the host's, and so is moving them: the shell says
 * what the person asked for (`onSwitch`, `onCommand`) and the host does it, then says where it landed
 * (`current`).
 *
 * The page sits under the apps' views, which the host bounds to the desktop area that `onInsets`
 * reports, so the chrome around them shows and the apps cover the rest.
 */

/** One app the host runs, as the switcher shows it. */
export interface ShellWorkspace {
  readonly id: string
  readonly title: string
  /** A CSS colour: the switcher entry's mark. */
  readonly accent?: string
  /** An image URL or `data:` URI. */
  readonly icon?: string
  /** The app whose theme every workspace wears. */
  readonly primary?: boolean
  /** Running and drawn; asleep, with a snapshot; or closed, with a snapshot, until it is visited again. */
  readonly state: 'live' | 'suspended' | 'discarded'
}

/** Where on the window something is, in CSS pixels: what the overview grows out of. */
export type ShellRect = Frame

/**
 * A picture of what lies under the shell's page where the apps are, and where it goes on the page, in CSS pixels: an
 * image URL (`data:` or `blob:`) and the rect it fills (`x`, `y`, `width`, `height`).
 */
export interface ShellBackdrop extends Frame {
  readonly src: string
}

/**
 * Where the Workspaces button stands: at the end of the dock, as part of it (it moves and hides with the
 * dock), or in a bottom corner of the window, clear of the dock.
 */
export type WorkspacesButtonPlace = 'dock' | 'bottom-left' | 'bottom-right'

/**
 * The Workspaces control: where it stands, and how it is drawn. `'button'` (the default) is one button of
 * dots that opens the overview. `'dots'` is a workspace indicator, as GNOME's: a dot for each workspace on
 * a dark backing, the current one a wide pill. Either is one control that opens the overview, where a
 * workspace is chosen; the dots only show where you are. Dots stand in a corner, never in the dock.
 */
export type WorkspacesButton =
  | WorkspacesButtonPlace
  | { readonly place?: WorkspacesButtonPlace; readonly style?: 'button' }
  | { readonly place?: 'bottom-left' | 'bottom-right'; readonly style: 'dots' }

/** How the host should show a switch: the desktops slide, or (from the overview) zoom. */
export type SwitchHow = 'slide' | 'zoom'

/** The room the chrome takes on each side of the window, in CSS pixels: the apps go inside it. */
export interface ShellInsets {
  readonly top: number
  readonly right: number
  readonly bottom: number
  readonly left: number
}

export interface HostShellProps {
  /** In the switcher's order: the primary first, then as the host registered them. */
  readonly workspaces: readonly ShellWorkspace[]
  /** The workspace on screen. Changes when the host has finished moving to another. */
  readonly current: string
  /** What each app last sent of its chrome, by workspace id; missing or null until it has. */
  readonly chrome: Readonly<Record<string, DeskChrome | null | undefined>>
  /** The primary's theme, applied to this page. Its `asset:` fonts come from `serveAssets`, called before it is worn. */
  readonly theme?: DeskTheme | null
  /** @deprecated Unused: the dots are one control and show no card over a dot (#193). Give the pictures to `HostOverview`. */
  readonly snapshots?: Readonly<Record<string, string>>
  /** The person asked for another workspace. */
  readonly onSwitch: (id: string, how: SwitchHow) => void
  /** The person chose one of an app's items: `target` says from where, `itemId` is the app's own id for it. */
  readonly onCommand: (appId: string, target: CommandTarget, itemId: string) => void
  /** The room the chrome takes, whenever it changes: bound the apps' views inside it. */
  readonly onInsets?: (insets: ShellInsets) => void
  /** The switching keys; the platform's defaults if left out (on Linux GNOME's, as a page can't tell the desktop: a host passes `switchKeys(platform, linuxDesktopOf(…))`), none at all with null. */
  readonly keys?: SwitchKeys | null
  /** How a click in the switcher, or on a dot, switches: through the overview by default; the keys always slide. */
  readonly clickSwitch?: SwitchHow
  /**
   * The person asked for the overview: the overview key on this page (a host catches it first when an app
   * has focus), or the Workspaces button, which passes where it is so the overview grows out of it.
   */
  readonly onOverview?: (from?: ShellRect) => void
  /**
   * The person pressed a switching key on this page (a host sees the rest, when an app has focus): a host that hints the
   * keys (HostOverview's `keysHint`) remembers that they have been used, and stops hinting them.
   */
  readonly onSwitchKey?: (action: 'previous' | 'next' | 'overview') => void
  readonly dockSide?: DockSide
  /** Where the Workspaces button stands, and how it is drawn: a button in the bottom-left corner by default. */
  readonly workspacesButton?: WorkspacesButton
  /**
   * False leaves the switcher out, and its room goes to the apps (`--desk-shell-top` is 0). The switching
   * keys, the Workspaces button and the overview stay. True by default.
   */
  readonly switcher?: boolean
  /**
   * Draw one menu bar along the top, the same in every workspace, for a host where the system has no
   * menu bar of its own to put the apps' menus in (Linux, Windows; a Mac's host leaves it off). It
   * replaces the switcher: with it, `switcher` is not drawn. Its height is the insets' `top` and
   * `--desk-shell-top`, the same in every look, changing only with the person's text size. Only the
   * primary's menus may carry pictures, so they always mean the same thing: another app's menus are drawn
   * as their labels (its status menus keep their badges, and icons but the microphone's), and one with a
   * picture in what is drawn is left out, said once in the console.
   */
  readonly menuBar?: boolean
  /**
   * The host's own menus, first on the bar. The one marked `primary` is bold (the first so marked), or the
   * first when none is. `shownMenus` gives the same lists the bar draws, for a host's menu of its own.
   */
  readonly hostMenus?: readonly HostMenu[]
  /** An item of `hostMenus` was chosen: its id. Never an id `workspaceMenuItems` gives, which the shell runs itself. */
  readonly onHostMenu?: (itemId: string) => void
  /** The host's search control, at the bar's trailing end, before the status menus. */
  readonly menuBarSearch?: ReactNode
  /**
   * The bar's menus closed: dismissed (`'escape'`), an item chosen (`'choice'`, after `onCommand` or
   * `onHostMenu`), or the person clicked or tabbed elsewhere (`'away'`). Put the focus back into the app
   * view that had it, except on `'away'`.
   */
  readonly onMenuBarClose?: (reason: MenuBarClose) => void
  /**
   * A menu of the bar opens (`true`), once the page has painted it, or the last one closes (`false`), at once and before
   * `onMenuBarClose`; not as the person moves between titles, and not at all for one closed before it was painted. A menu drops over the apps' views: lift the
   * page above them while one is open. The shell clears its ground over the apps' area meanwhile, so they still show.
   */
  readonly onMenuBarOpenChange?: (open: boolean) => void
  /**
   * A stack of the dock, the Workspaces folder, or a dock item's or stack's menu opens (`true`), once the page has painted it,
   * or the last one closes (`false`), at once; not as the person moves from one to another. Each rises over the apps' views:
   * lift the page above them while one is open, as for a menu. The shell clears its ground over the apps' area
   * meanwhile, so they still show.
   */
  readonly onDockStackOpenChange?: (open: boolean) => void
  /**
   * The pointer comes over the dock, or keyboard focus (focus-visible) onto one of its items (`true`, once the page has
   * painted the hover), or neither holds any more (`false`, at once), including when the dock goes while hovered; not as the pointer or the focus moves from one item
   * to another. A host whose page sits under its apps' views lifts the page while the dock is hovered, so tips and the
   * magnified item, which reach past the dock's room toward the apps, are drawn whole. The shell clears its ground over
   * the apps' area meanwhile, as for a stack, so they still show.
   */
  readonly onDockHoverChange?: (hovered: boolean) => void
  /**
   * What the apps beneath show, for the moments a menu or a dock stack is open. A host whose apps are views of their
   * own (another process, which this page's `backdrop-filter` cannot see) captures the front one as either opens and
   * passes the picture here; the shell draws it in its place under the chrome while one is open, so their glass frosts
   * the apps as it would in one window. Null or absent: nothing is drawn, and the apps show through as before.
   */
  readonly backdrop?: ShellBackdrop | null
  /**
   * Draw the theme's wallpaper (`--desk-wallpaper`, else the ground) across the whole page, under the dock, the
   * bar and the apps' room, sized to the page: for a host that tells its apps it draws the wallpaper (the router's
   * `drawsWallpaper`), whose views then leave their ground transparent over it, so there is one picture and no
   * seam. While a menu or stack is open the part over the apps' room is cut out, as the ground's is, so the live
   * apps show, and the backdrop picture is drawn over the wallpaper. Off by default: the wallpaper only under the
   * menu bar's strip, and the ground around the apps.
   */
  readonly drawsWallpaper?: boolean
  /**
   * One dock for every workspace, as a Mac's Dock is the same in every Space (HIG §4). One item per workspace, the
   * primary's included, drawn with its `icon`, which switches to it with a slide; under the front one's, set apart by
   * rules, its own items: for the primary the host's (`hostDock`) and then its app's, for any other its app's (left out
   * with `place: false`). Another workspace shows only its icon. A workspace's dot says it is running, the ink dot
   * that it is in front, a hollow one that it is suspended. Its menu (right-click, long press, the Menu key) lists its
   * open windows, the host's items for the primary, and its Settings (`onAppSettings`); choosing a window there
   * switches to its workspace first, then opens or raises it.
   *
   * `inDock` keeps the primary and that many other workspaces in the dock, and the front one wherever it is, and puts
   * the rest, in the switcher's order, in one Workspaces folder after them: a grid of their icons, ending with Overview. The folder takes the place of a Workspaces button
   * placed in the dock. Off by default: the dock is the front workspace's, as before.
   */
  readonly dockWorkspaces?: boolean | { readonly place?: boolean; readonly inDock?: number }
  /** The host's own dock items, under the primary's icon while it is in front in a dock that `dockWorkspaces` draws. */
  readonly hostDock?: readonly HostDockEntry[]
  /** One of `hostDock`'s items was chosen: its id. Without `hostDock`, the primary's items go to `onCommand`. */
  readonly onHostDock?: (itemId: string) => void
  /**
   * "<App> Settings…" in a workspace's dock menu: open the host's one Settings at that app's page. The item is shown
   * for an app whose chrome lists settings, and only with this given.
   */
  readonly onAppSettings?: (workspaceId: string) => void
  /**
   * `focusMenuBar()`: for F10 or a lone Alt in an app's view, which this page never sees. An Alt held through a wheel
   * (an Alt + two-finger swipe, which switches workspaces) is not a lone Alt.
   */
  readonly ref?: Ref<HostShellHandle>
}

/** What a host can ask of the shell it drew. */
export interface HostShellHandle {
  /** Puts the focus on the menu bar's first title, as Tab arriving at it does; nothing while it is inert or off. */
  focusMenuBar(): void
}

const imageIcon = (label: string, image: string | undefined) =>
  image ? <img src={image} alt="" draggable={false} /> : <span className="desk-shell-initial">{label.slice(0, 1).toUpperCase()}</span>

/** An app's dock entries, as data, turned back into entries the drawn dock draws; choosing one asks the host. */
export function dockFromHost(entries: readonly HostDockEntry[], choose: (itemId: string) => void): DockEntry[] {
  const item = (entry: HostDockItem): DockItem => ({
    id: entry.id,
    label: entry.label,
    icon: imageIcon(entry.label, entry.image),
    ...(entry.description === undefined ? {} : { description: entry.description }),
    ...(entry.name === undefined ? {} : { name: entry.name }),
    ...(entry.badge === undefined ? {} : { badge: entry.badge === '' ? <span className="desk-shell-dot" /> : entry.badge }),
    ...(entry.disabled ? { disabled: true } : {}),
    status: { running: entry.running, focused: entry.focused, minimized: entry.minimized },
    onSelect: () => choose(entry.id),
  })
  return entries.map((entry): DockEntry => {
    if (entry.type === 'separator') return { type: 'separator', id: entry.id }
    if (entry.type === 'item') return { type: 'item', ...item(entry) }
    // Its first four members' pictures in a 2×2 preview, as a stack without an icon is drawn, even when it has a picture
    // of its own; that picture (else its initial) when none of those four has one (initials say less than its own mark).
    const previewed = entry.items.slice(0, 4).some(member => Boolean(member.image))
    return {
      type: 'stack', id: entry.id, label: entry.label, items: entry.items.map(item),
      ...(previewed ? {} : { icon: imageIcon(entry.label, entry.image) }),
    }
  })
}

/** A menu as data turned back into one the drawn bar draws, under `id`; choosing an item asks for it by its id. */
export function menuFromHost(menu: HostMenu, id: string, choose: (itemId: string) => void): Menu {
  return {
    id,
    label: menu.label,
    ...(menu.primary ? { emphasis: true } : {}),
    ...(menu.icon === undefined ? {} : { icon: menu.icon }),
    ...(menu.badge === undefined ? {} : { badge: menu.badge }),
    items: menu.items.map(item =>
      item.type === 'separator' ? menuSeparator()
      : item.type === 'header' ? menuHeader(item.label ?? '')
      : menuAction(item.label ?? '', () => item.id !== undefined && choose(item.id), {
          // An item with no id can't be asked for.
          disabled: item.enabled === false || item.id === undefined,
          ...(item.checked === undefined ? {} : { checked: item.checked }),
          // Only shown: the shell's bar binds no shortcuts (shortcuts={false}), as the keys are the apps' or the host's.
          ...(item.shortcut === undefined ? {} : { shortcut: item.shortcut }),
          ...(item.detail === undefined ? {} : { detail: item.detail }),
        }),
    ),
  }
}

const defaultKeys = (): SwitchKeys => switchKeys(pagePlatform())

/*
 * Who acts on a click or a key in the shell (the dock, the switcher, the Workspaces control, the switching keys), by
 * the overview's phase, the one decision all of them make. Open, the overview does (#382, as in Mission Control): a
 * workspace is chosen through it, which zooms in there, so the one in front never shows between, and anything else
 * closes it first, then acts. Moving (opening, closing), no one: its tiles take no click on the way. Closed, or
 * pinching (a pinch, or a pose held by hand, driving one that isn't open), the shell acts as ever, so the person can
 * overrule a gesture that never ends (#214, #386).
 */
const throughOverview = (): OverviewHandle | 'wait' | null => {
  switch (overviewPhase()) {
    case 'open': return openOverview()
    case 'moving': return 'wait'
    default: return null
  }
}
/**
 * Goes to workspace `id`: through the overview while one is open, else by `onSwitch` unless it is in front already.
 * False if an overview still moving took no click.
 */
const toWorkspace = (id: string, current: string, onSwitch: (id: string, how: SwitchHow) => void, how: SwitchHow): boolean => {
  const through = throughOverview()
  if (through === 'wait') return false
  if (through) through.choose(id)
  else if (id !== current) onSwitch(id, how)
  return true
}
/** `act`, after closing the overview while one is open; nothing while one is still moving. */
const closingOverview = (act: () => void) => {
  const through = throughOverview()
  if (through === 'wait') return
  through?.close()
  act()
}

export function HostShell(props: HostShellProps) {
  // Its own desk, never hosted: this page is the host's, drawing for the apps.
  return (
    <DeskProvider host={null} look={props.theme?.look ?? 'auto'}>
      <Shell {...props} />
    </DeskProvider>
  )
}

/**
 * Marks the shell with a change of the chrome's at once, and passes it on to the host: a close at once, an open once the
 * page has painted the mark, two animation frames on (desk#490). A host lifts this page above its apps' views on an open,
 * and lifted before the mark is painted, the page's last frame, its ground not yet cleared over the apps' area, would
 * cover them for a frame or two. A close before the host has heard the open tells it nothing; a hidden page, which
 * paints nothing and is given no frames, tells at once.
 */
function useTelling(mark: (on: boolean) => void, tell: ((on: boolean) => void) | undefined): (on: boolean) => void {
  const latest = useRef(tell)
  latest.current = tell
  // The opening still waiting for its frames, and whether the host has heard the open.
  const pending = useRef<object | null>(null)
  const heard = useRef(false)
  useEffect(() => () => void (pending.current = null), [])
  return useMemo(() => (on: boolean) => {
    mark(on)
    pending.current = null
    if (!on) {
      if (heard.current) latest.current?.(false)
      heard.current = false
      return
    }
    const told = () => {
      heard.current = true
      latest.current?.(true)
    }
    if (framesShow()) afterPaint(pending, told)
    else told()
  }, [mark])
}

const rectOf = (element: Element | null | undefined): ShellRect | undefined => {
  const box = element?.getBoundingClientRect()
  return box && { x: box.x, y: box.y, width: box.width, height: box.height }
}

function Shell(props: HostShellProps) {
  const { workspaces, current, chrome, theme, onSwitch, onCommand, onInsets, onOverview, keys, clickSwitch = 'zoom', dockSide = 'left' } = props
  const chosen = props.workspacesButton ?? 'bottom-left'
  const { place = 'bottom-left', style = 'button' } = typeof chosen === 'string' ? { place: chosen } : chosen
  // Dots are drawn wider than a dock item: in the dock, the control is the button.
  const dots = style === 'dots' && place !== 'dock'
  useLayoutEffect(() => {
    if (theme) applyTheme(theme)
  }, [theme])

  /*
   * The Workspaces button: always there, as host chrome, for a mouse that can't make the gestures (a
   * mouse's own swipes belong to the system's spaces), and for a person who turned swipes off (`swipeToSwitch`). With one workspace there is nowhere to go, and on
   * a touch-first screen the overview is a gesture away.
   */
  const touch = useMediaQuery(TOUCH)
  const index = workspaces.findIndex(w => w.id === current)
  const button =
    workspaces.length > 1 && !touch && onOverview
      ? { label: `Workspaces: ${workspaces[index]?.title ?? 'none'} (${index + 1} of ${workspaces.length})`, icon: <WorkspaceDots count={workspaces.length} current={index} /> }
      : null
  const root = useRef<HTMLDivElement>(null)
  // A toggle: open, the overview goes back to where the person was, as Esc does; one still moving takes no click.
  // A pinch under way is the person's to overrule: the click opens, as with none showing (#214).
  const openFrom = (element: Element | null | undefined) => {
    const through = throughOverview()
    if (through === null) onOverview?.(rectOf(element))
    else if (through !== 'wait') through.close()
  }

  // A boolean, not the object given: one written inline is new each render, and would rebuild the dock each time.
  const together = Boolean(props.dockWorkspaces)
  const { place: placeShown = true, inDock = Infinity } = typeof props.dockWorkspaces === 'object' ? props.dockWorkspaces : {}
  const { entries, foldable } = useMemo((): { entries: DockEntry[]; foldable: string[] } => {
    // An app's entries under ids of its own, so two apps' (or the host's and an app's) never meet in one dock; stacks
    // by app (not by place, which the next app takes as the front one closes; joined so "a:b" + "c" never meets "a" +
    // "b:c"), so a stack open as the front app changes closes, whatever its id.
    // With one dock for all, its items too: the host's and an app's could share an id. The host's are under null and a
    // workspace's own item under its id alone, so no app's id, whatever it is, makes either.
    const keyed = (owner: string | null, list: DockEntry[]) => list.map(e => (together || e.type === 'stack' ? { ...e, id: JSON.stringify([owner, e.id]) } : e))
    const ownOf = (id: string) => keyed(id, dockFromHost(chrome[id]?.dock ?? [], itemId => closingOverview(() => onCommand(id, 'dock', itemId))))
    const own = ownOf(current)
    // At the foot of the dock, as a dash's Show Apps button: one of its items, so it moves and hides with it.
    const overview = (from: () => Element | null | undefined): DockItem | null =>
      button && { id: WORKSPACES_ITEM, label: button.label, icon: button.icon, onSelect: () => openFrom(from()) }
    const atFoot = place === 'dock' ? overview(() => root.current?.querySelector('.desk-shell-dots')?.closest('button')) : null
    // The rule parts it from the app's items; an app with none has nothing to part it from.
    const foot: DockEntry[] = atFoot ? [{ type: 'separator', id: `${WORKSPACES_ITEM}-rule` }, { type: 'item', ...atFoot }] : []
    // What may fold into More when the dock is full (desk#274): the front workspace's own items (with one dock for all,
    // the host's among them while the primary is in front), never a workspace or the Workspaces folder, which are how a
    // person gets anywhere else.
    const windowsOf = (list: DockEntry[]) => list.filter(e => e.type === 'item').map(e => e.id)
    if (!together) return { entries: own.length > 0 ? [...own, ...foot] : foot.slice(1), foldable: windowsOf(own) }

    // One dock for every workspace (HIG §4, worlds#5069): an icon for each, the primary's too, and under the front one's
    // icon its own items, set apart by rules. Another workspace's items are in its icon's menu, which switches to it first.
    const primary = workspaces.find(w => w.primary)
    // The primary's items are the host's where it has its own (`hostDock`), with the primary app's after them.
    const itemsOf = (w: ShellWorkspace): DockEntry[] =>
      w.primary && props.hostDock ? [...keyed(null, dockFromHost(props.hostDock, itemId => closingOverview(() => props.onHostDock?.(itemId)))), ...ownOf(w.id)] : ownOf(w.id)
    const others = workspaces.filter(w => !w.primary)
    const kept = Number.isFinite(inDock) ? Math.max(0, Math.floor(inDock)) : others.length
    const workspaceItem = (w: ShellWorkspace): DockItem => {
      const switchFirst = (then: () => void) => {
        if (toWorkspace(w.id, current, onSwitch, 'slide')) then()
      }
      const hostItems = w.primary && props.hostDock ? props.hostDock : []
      const hostWindows = new Set(hostItems.flatMap(e => (e.type === 'item' ? [e] : e.type === 'stack' ? e.items : [])))
      const menu = workspaceMenu(
        w,
        { dock: [...hostItems, ...(chrome[w.id]?.dock ?? [])], settings: chrome[w.id]?.settings ?? [] },
        props.onAppSettings && (id => closingOverview(() => props.onAppSettings?.(id))),
        // A host's item from another workspace switches to the primary and then opens or raises it there. Told from the
        // app's by where it came from, not its id, which the two may share; a stack's members included.
        chosen => switchFirst(() => (hostWindows.has(chosen) ? props.onHostDock?.(chosen.id) : onCommand(w.id, 'dock', chosen.id))),
      )
      return {
        id: JSON.stringify([w.id]),
        label: w.title,
        ...(w.state === 'live' ? {} : { name: stateName(w)! }),
        icon: imageIcon(w.title, w.icon),
        appIcon: true,
        status: { running: w.state !== 'discarded', focused: w.id === current, minimized: w.state === 'suspended' },
        onSelect: () => void toWorkspace(w.id, current, onSwitch, 'slide'),
        ...(menu ? { contextMenu: menu } : {}),
      }
    }
    // Past `inDock` the others go in the folder, but never the front one, whose items hang under its icon.
    const inFolder = others.slice(kept).filter(w => w.id !== current)
    const cell = overview(() => root.current?.querySelector('.desk-dock-item[data-folder]'))
    const folder: DockEntry[] = inFolder.length > 0
      ? [{ type: 'stack', id: WORKSPACES_FOLDER, label: 'Workspaces', folder: true, icon: <FolderMark />,
           items: [...inFolder.map(workspaceItem), ...(cell ? [{ ...cell, label: 'Overview' }] : [])] }]
      : []
    const front = workspaces.find(w => w.id === current)
    const here = front && placeShown ? itemsOf(front) : []
    const group = (w: ShellWorkspace): DockEntry[] =>
      w.id === current && here.length > 0
        ? [{ type: 'separator', id: `${WORKSPACE_ITEMS}-rule` }, { type: 'item', ...workspaceItem(w) }, ...here, { type: 'separator', id: `${WORKSPACE_ITEMS}-place-rule` }]
        : [{ type: 'item', ...workspaceItem(w) }]
    const shownInDock = workspaces.filter(w => !inFolder.includes(w))
    const entries: DockEntry[] = [
      ...shownInDock.flatMap(group),
      ...folder,
      // The folder takes the button's place: Overview is its last cell.
      ...(folder.length > 0 ? [] : foot),
    ]
    // The front workspace's items fold into More, the host's among them while the primary is in front; never an icon.
    return { entries, foldable: windowsOf(here) }
    // `button` is rebuilt each render; its label says all that changes about it.
  }, [chrome, current, onCommand, onSwitch, button?.label, place, onOverview, together, placeShown, inDock, workspaces, props.hostDock, props.onHostDock, props.onAppSettings])

  const choose = (id: string) => void toWorkspace(id, current, onSwitch, clickSwitch)

  /*
   * A switch while the focus is on one of the front workspace's own dock items (#276): the item goes with its
   * workspace, and the focus would fall to the page's body. It lands on the new front workspace's icon instead, or
   * the dock's first item where the dock has none. Noted as the switch is drawn, before the item goes.
   */
  const drawn = useRef(current)
  const refocus = useRef(false)
  if (drawn.current !== current && root.current?.querySelector('.desk-dock')?.contains(document.activeElement)) refocus.current = true
  useLayoutEffect(() => {
    drawn.current = current
    if (!refocus.current) return
    refocus.current = false
    const dock = root.current?.querySelector('.desk-dock')
    if (!dock || (document.activeElement && document.activeElement !== document.body)) return
    const items = [...dock.querySelectorAll<HTMLButtonElement>('[data-rove]:not(:disabled)')].filter(b => !b.closest('.desk-stack'))
    const to = items.find(b => b.hasAttribute('data-app') && b.hasAttribute('data-focused')) ?? items[0]
    if (!to) return
    // The dock's one Tab stop goes with it, as when roving.
    items.forEach(b => (b.tabIndex = b === to ? 0 : -1))
    to.focus()
  }, [current])

  // The arrived workspace's title, said once, politely: only on a change, never on first showing.
  const [arrived, setArrived] = useState('')
  const shown = useRef(current)
  useEffect(() => {
    if (shown.current === current) return
    shown.current = current
    setArrived(workspaces.find(w => w.id === current)?.title ?? '')
  }, [current, workspaces])

  // The switching keys, when this page has focus; a host catches them first when an app has it.
  const bound = useMemo(() => (keys === null ? null : keys ?? defaultKeys()), [keys])
  // What a key or a workspace item of the menu bar asks for: the same either way.
  const step = (action: 'previous' | 'next' | 'overview') => {
    if (action === 'overview') return onOverview?.()
    const to = neighbour(workspaces, current, action)
    if (to) onSwitch(to.id, 'slide')
  }
  const latestStep = useRef(step)
  latestStep.current = step
  // The host's latest, read at each key: an inline function from the host doesn't add the listener again each render.
  const onSwitchKey = useRef(props.onSwitchKey)
  onSwitchKey.current = props.onSwitchKey
  useEffect(() => {
    if (!bound) return
    const onKey = (event: globalThis.KeyboardEvent) => {
      const action = switchKeyAction(event, bound)
      if (!action) return
      event.preventDefault()
      onSwitchKey.current?.(action)
      // ↑ held repeats: it opens or closes the overview on a press of its own, never back and forth.
      if (action === 'overview' && event.repeat) return
      // An open overview on this page takes the key (#276), its own listener first, and one still moving takes none, as
      // it takes no click; but during a pinch toward it the key does what it always does (#214).
      if (overviewTook(event)) return
      const through = throughOverview()
      if (through === 'wait') return
      if (through) through.key(action, bound[action])
      else latestStep.current(action)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [bound])

  useInsets(root, dockSide, onInsets, props.menuBar === true)

  /*
   * The menu bar: the host's menus, then the front app's (but its status menus), which give way when room
   * runs short; the search; and the status menus, the front app's (at most three, which give way too)
   * before the primary's (which always show), each named with its app's title so a person can tell which
   * app it belongs to. Ids by place, so no app's id can meet
   * another's, and a menu open as the front app changes closes.
   */
  const bar = useRef<MenuBarHandle>(null)
  useImperativeHandle(props.ref, () => ({ focusMenuBar: () => bar.current?.focus() }))
  // Shows, open or moving or pinching: the menu bar is inert under it, and the Workspaces control expanded.
  const overview = useSyncExternalStore(watchOverview, overviewPhase, () => 'closed') !== 'closed'
  // Showing over the live views it has not yet covered: they still show through, as under an open menu (desk#491).
  const overviewCovering = useSyncExternalStore(watchOverview, overviewCovers, () => false)
  const overviewOver = overview && !overviewCovering
  // A menu shows: the ground clears over the apps' area (shell.css), so a host that lifts this page above them only lifts it.
  const [menuOpen, setMenuOpen] = useState(false)
  const [stackOpen, setStackOpen] = useState(false)
  const [dockHover, setDockHover] = useState(false)
  const tellMenu = useTelling(setMenuOpen, props.onMenuBarOpenChange)
  const tellStack = useTelling(setStackOpen, props.onDockStackOpenChange)
  const tellHover = useTelling(setDockHover, props.onDockHoverChange)
  const { menuBar, hostMenus, onHostMenu } = props
  const menus = useMemo(() => {
    if (!menuBar) return null
    // The same lists a host offers in a menu of its own, so the two never differ.
    const shown = shownMenus(chrome, { workspaces, current, ...(hostMenus ? { hostMenus } : {}) })
    const names = new Map<string, string>()
    const draw = (list: readonly ShownMenu[]) =>
      list.map(({ id, workspace, name, menu }) => {
        names.set(id, name)
        return menuFromHost(menu, id, itemId => {
          if (workspace !== null) return onCommand(workspace, 'menu', itemId)
          // Desk's own workspace items, which a host put in its View menu: the shell runs them, as it runs the keys.
          const action = workspaceMenuAction(itemId)
          return action ? latestStep.current(action) : onHostMenu?.(itemId)
        })
      })
    return {
      host: draw(shown.host),
      app: draw(shown.app),
      appStatus: draw(shown.appStatus),
      status: draw(shown.status),
      nameOf: (menu: Menu) => names.get(menu.id) ?? menu.label,
    }
  }, [menuBar, hostMenus, onHostMenu, chrome, current, workspaces, onCommand])

  // The host's picture of the apps under an open menu or stack, which their glass frosts (#196).
  // Not under the overview, which shows its own pictures, and does not close a stack.
  const frost = Boolean(props.backdrop) && !overview && ((menus && menuOpen) || stackOpen)
  const backdrop = useRef<HTMLImageElement>(null)
  useGlassClip(backdrop, frost)
  return (
    <div
      ref={root}
      className="desk-shell"
      data-dock-side={dockSide}
      data-menu-open={(menus && menuOpen) || undefined}
      data-stack-open={stackOpen || undefined}
      data-dock-hover={dockHover || undefined}
      data-overview-over={overviewOver || undefined}
      data-frost={frost || undefined}
      data-draws-wallpaper={props.drawsWallpaper || undefined}
      // How many dots there are, for their room beside a bottom dock.
      style={{ '--desk-shell-workspaces-count': workspaces.length } as CSSProperties}
    >
      {frost && props.backdrop && (
        <img
          ref={backdrop}
          className="desk-shell-backdrop"
          src={props.backdrop.src}
          alt=""
          draggable={false}
          style={{ left: props.backdrop.x, top: props.backdrop.y, width: props.backdrop.width, height: props.backdrop.height }}
        />
      )}
      {menus ? (
        <DrawnMenuBar
          menus={menus.host}
          yielding={menus.app}
          yieldingStatus={menus.appStatus}
          status={menus.status}
          nameOf={menus.nameOf}
          search={props.menuBarSearch}
          shortcuts={false}
          className="desk-shell-menubar"
          inert={overview}
          handle={bar}
          {...(props.onMenuBarClose ? { onClose: props.onMenuBarClose } : {})}
          onOpenChange={tellMenu}
        />
      ) : props.switcher !== false && (
        <div className="desk-shell-bar">
          <WorkspaceRow workspaces={workspaces} current={current} onChoose={choose} />
        </div>
      )}
      <Dock
        entries={entries}
        fold={foldable}
        // The fold is the front workspace's: another's items refit at once and get a More of their own.
        foldKey={current}
        side={dockSide}
        label={together ? 'Dock' : `${workspaces.find(w => w.id === current)?.title ?? 'App'} dock`}
        onStackOpenChange={tellStack}
        onHoverChange={tellHover}
      />
      {button && place !== 'dock' && (
        <button
          type="button"
          className="desk-shell-workspaces"
          data-corner={place}
          data-style={dots ? 'dots' : undefined}
          aria-label={button.label}
          aria-expanded={overview}
          // The keys under the name, so a person who clicks learns them.
          title={bound ? `${button.label}\n${switchKeysHint(bound, pagePlatform())}` : button.label}
          onClick={event => openFrom(event.currentTarget)}
        >
          {dots ? (
            // One control: the dots show where you are, and the overview is where you choose.
            <span className="desk-shell-pips" aria-hidden="true">
              {workspaces.map(w => (
                <span key={w.id} className="desk-shell-pip" data-current={w.id === current || undefined} />
              ))}
            </span>
          ) : (
            button.icon
          )}
        </button>
      )}
      <div className="desk-shell-announce" role="status" aria-live="polite">
        {arrived}
      </div>
    </div>
  )
}

const WORKSPACES_ITEM = 'desk-workspaces'
/**
 * A workspace not running, named so to the ear as its hollow mark or dot shows it to the eye, in the switcher and the
 * dock alike: "Mail, asleep", "Maps, closed"; still starting with its title (desk#478, desk#482). Undefined when live.
 */
const stateName = (w: ShellWorkspace) => (w.state === 'live' ? undefined : `${w.title}, ${w.state === 'suspended' ? 'asleep' : 'closed'}`)

/** The ids of a dock that `dockWorkspaces` draws: its rules', and the Workspaces folder's. */
const WORKSPACE_ITEMS = 'desk-workspace'
const WORKSPACES_FOLDER = 'desk-workspaces-folder'

/**
 * A workspace's dock menu: its title, its open windows (what its own dock reports running, stacks opened out), the key
 * one checked, and "<title> Settings…" for an app that lists settings, when the host can open them. None when there is
 * nothing to list: the item is still a click away.
 */
function workspaceMenu(
  w: ShellWorkspace,
  chrome: Pick<DeskChrome, 'dock' | 'settings'> | null | undefined,
  onAppSettings: ((id: string) => void) | undefined,
  choose: (window: HostDockItem) => void,
): (() => readonly MenuItem[]) | null {
  const windows = (chrome?.dock ?? []).flatMap(e => (e.type === 'item' ? [e] : e.type === 'stack' ? e.items : [])).filter(i => i.running)
  const settings = onAppSettings && (chrome?.settings.length ?? 0) > 0
  if (windows.length === 0 && !settings) return null
  return () => [
    menuHeader(w.title),
    ...windows.map(i => menuAction(i.label, () => choose(i), { checked: i.focused })),
    ...(settings ? [...(windows.length > 0 ? [menuSeparator()] : []), menuAction(`${w.title} Settings…`, () => onAppSettings(w.id))] : []),
  ]
}

/** The Workspaces folder's mark: nine squares, never a preview of windows. */
const FolderMark = () => (
  <span className="desk-shell-folder">
    {Array.from({ length: 9 }, (_, i) => <span key={i} className="desk-shell-folder-cell" />)}
  </span>
)

/** A dot for each workspace, the current one filled: up to seven, then the current one's place on seven. */
function WorkspaceDots({ count, current }: { readonly count: number; readonly current: number }) {
  const shown = Math.min(count, 7)
  const at = count <= 7 ? current : Math.round((current / (count - 1)) * (shown - 1))
  return (
    <span className="desk-shell-dots" aria-hidden="true">
      {Array.from({ length: shown }, (_, i) => (
        <span key={i} data-current={i === at || undefined} />
      ))}
    </span>
  )
}

/**
 * The workspaces in a row: the switcher. One Tab stop (the current workspace's, or the first while the current
 * one is not listed), moved through with the arrow keys, Home and End; a workspace goes to it.
 */
function WorkspaceRow({ workspaces, current, onChoose }: { readonly workspaces: readonly ShellWorkspace[]; readonly current: string; readonly onChoose: (id: string) => void }) {
  const stop = workspaces.some(w => w.id === current) ? current : workspaces[0]?.id
  const toolbar = useRef<HTMLDivElement>(null)
  // Arrowing moves the stop by hand; once the host has moved, it is the current workspace's again.
  useLayoutEffect(() => {
    toolbar.current?.querySelectorAll<HTMLButtonElement>('button').forEach(b => (b.tabIndex = b.dataset.workspace === stop ? 0 : -1))
  }, [stop, workspaces])
  return (
    <div
      ref={toolbar}
      role="toolbar"
      aria-label="Workspaces"
      className="desk-shell-switcher"
      // A held modifier makes the arrow a switching key, which the page's listener handles: roveFocus leaves it.
      // Left and Right follow the line, as the row runs right to left where the page reads so.
      onKeyDown={event => roveFocus(event, { next: ['end'], previous: ['start'] })}
    >
      {workspaces.map(w => (
        <button
          key={w.id}
          type="button"
          className="desk-shell-workspace"
          data-rove
          data-workspace={w.id}
          tabIndex={w.id === stop ? 0 : -1}
          aria-current={w.id === current ? 'true' : undefined}
          data-state={w.state}
          aria-label={stateName(w)}
          onClick={() => onChoose(w.id)}
        >
          {w.icon ? <img src={w.icon} alt="" draggable={false} /> : <span className="desk-shell-mark" style={w.accent ? ({ '--desk-accent': w.accent } as CSSProperties) : undefined} aria-hidden="true" />}
          <span>{w.title}</span>
        </button>
      ))}
    </div>
  )
}

/**
 * Reports the room the bar and the dock take, whenever either changes size, and sets it on the shell as
 * --desk-shell-inset-top and the rest for the menu bar's open ground; nothing is measured when neither is wanted.
 */
function useInsets(root: RefObject<HTMLDivElement | null>, side: DockSide, onInsets: ((insets: ShellInsets) => void) | undefined, menuBar: boolean) {
  const last = useRef('')
  useLayoutEffect(() => {
    const el = root.current
    if (!el || (!onInsets && !menuBar)) return
    const measure = () => {
      const bounds = el.getBoundingClientRect()
      const bar = el.querySelector('.desk-shell-bar, .desk-shell-menubar')?.getBoundingClientRect()
      const dock = el.querySelector('.desk-dock')?.getBoundingClientRect()
      const gap = dock && dock.width > 0 ? 1 : 0
      const insets = {
        top: Math.ceil(bar ? bar.bottom - bounds.top : 0),
        left: side === 'left' && gap ? Math.ceil(dock!.right - bounds.left) : 0,
        right: side === 'right' && gap ? Math.ceil(bounds.right - dock!.left) : 0,
        bottom: side === 'bottom' && gap ? Math.ceil(bounds.bottom - dock!.top) : 0,
      }
      // A corner button the dock's room doesn't hold takes a column of its own, to its far edge, as the dock's does.
      const corner = el.querySelector('.desk-shell-workspaces')?.getBoundingClientRect()
      if (corner && corner.width > 0 && corner.top < bounds.bottom - insets.bottom) {
        if (corner.left - bounds.left < bounds.right - corner.right) insets.left = Math.max(insets.left, Math.ceil(corner.right - bounds.left))
        else insets.right = Math.max(insets.right, Math.ceil(bounds.right - corner.left))
      }
      const key = JSON.stringify(insets)
      if (key === last.current) return
      last.current = key
      // The apps' area for the stylesheet too, which clears the ground over it while a menu shows.
      for (const [edge, px] of Object.entries(insets)) el.style.setProperty(`--desk-shell-inset-${edge}`, `${px}px`)
      onInsets?.(insets)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    el.querySelectorAll('.desk-shell-bar, .desk-shell-menubar, .desk-dock, .desk-shell-workspaces').forEach(node => observer.observe(node))
    return () => observer.disconnect()
  })
}

/**
 * Clips the host's picture of the apps to the glass over it: the open menus and stack panels, followed each frame while
 * they are open, as they move and submenus open. Elsewhere the apps themselves show, sharp: the picture is small, and
 * the blur over it is what hides that.
 */
function useGlassClip(picture: RefObject<HTMLImageElement | null>, on: boolean): void {
  useEffect(() => {
    if (!on) return
    let frame = 0
    let last = ''
    const follow = () => {
      const img = picture.current
      if (img) {
        const at = img.getBoundingClientRect()
        const glass = [...(img.parentElement?.querySelectorAll('.desk-menu, .desk-stack') ?? [])].map(e => e.getBoundingClientRect())
        const clip = glass.length
          ? `path('${glass.map(r => `M${r.left - at.left} ${r.top - at.top}h${r.width}v${r.height}h${-r.width}Z`).join('')}')`
          : 'inset(50%)'
        if (clip !== last) img.style.clipPath = last = clip
      }
      frame = requestAnimationFrame(follow)
    }
    follow()
    return () => cancelAnimationFrame(frame)
  }, [picture, on])
}
