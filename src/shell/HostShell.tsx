import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties, ReactNode, Ref, RefObject } from 'react'
import type { CommandTarget, DeskChrome, HostDockEntry, HostDockItem, HostMenu } from '../core/hosted.js'
import { warnOnce } from '../core/location.js'
import { applyTheme } from '../core/theme.js'
import type { DeskTheme } from '../core/theme.js'
import type { Frame } from '../core/types.js'
import { DeskProvider } from '../react/context.js'
import { Dock, roveFocus } from '../react/Dock.js'
import type { DockEntry, DockItem, DockSide } from '../react/Dock.js'
import { TOUCH, useMediaQuery } from '../react/mediaQuery.js'
import { DrawnMenuBar, menuAction, menuHeader, menuSeparator } from '../react/MenuBar.js'
import type { Menu, MenuBarClose } from '../react/MenuBar.js'
import { overviewShowing, watchOverview } from './HostOverview.js'
import { neighbour, platformOf, switchKeyAction, switchKeys } from './keys.js'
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
 * Where the Workspaces button stands: at the end of the dock, as part of it (it moves and hides with the
 * dock), or in a bottom corner of the window, clear of the dock.
 */
export type WorkspacesButtonPlace = 'dock' | 'bottom-left' | 'bottom-right'

/**
 * The Workspaces control: where it stands, and how it is drawn. `'button'` (the default) is one button of
 * dots that opens the overview. `'dots'` is a workspace indicator, as GNOME's: a dot for each workspace on
 * a dark backing, the current one a wide pill; a dot goes to its workspace, and the backing, or the current
 * pill, opens the overview. The dots are buttons of their own, so they stand in a corner, never in the dock.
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
  /** A picture of each workspace that isn't live, for the overview, and for the dots' card over a dot. */
  readonly snapshots?: Readonly<Record<string, string>>
  /** The person asked for another workspace. */
  readonly onSwitch: (id: string, how: SwitchHow) => void
  /** The person chose one of an app's items: `target` says from where, `itemId` is the app's own id for it. */
  readonly onCommand: (appId: string, target: CommandTarget, itemId: string) => void
  /** The room the chrome takes, whenever it changes: bound the apps' views inside it. */
  readonly onInsets?: (insets: ShellInsets) => void
  /** The switching keys; the platform's defaults if left out, none at all with null. */
  readonly keys?: SwitchKeys | null
  /** How a click in the switcher, or on a dot, switches: through the overview by default; the keys always slide. */
  readonly clickSwitch?: SwitchHow
  /**
   * The person asked for the overview: the overview key on this page (a host catches it first when an app
   * has focus), or the Workspaces button, which passes where it is so the overview grows out of it.
   */
  readonly onOverview?: (from?: ShellRect) => void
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
  /** An item of `hostMenus` was chosen: its id. */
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
   * A menu of the bar opens (`true`), before it is drawn, or the last one closes (`false`), before
   * `onMenuBarClose`; not as the person moves between titles. A menu drops over the apps' views: lift the
   * page above them while one is open. The shell clears its ground over the apps' area meanwhile, so they still show.
   */
  readonly onMenuBarOpenChange?: (open: boolean) => void
  /** `focusMenuBar()`: for F10 or a lone Alt in an app's view, which this page never sees. */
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
    ...(entry.badge === undefined ? {} : { badge: entry.badge === '' ? <span className="desk-shell-dot" /> : entry.badge }),
    ...(entry.disabled ? { disabled: true } : {}),
    status: { running: entry.running, focused: entry.focused, minimized: entry.minimized },
    onSelect: () => choose(entry.id),
  })
  return entries.map((entry): DockEntry => {
    if (entry.type === 'separator') return { type: 'separator', id: entry.id }
    if (entry.type === 'item') return { type: 'item', ...item(entry) }
    return { type: 'stack', id: entry.id, label: entry.label, icon: imageIcon(entry.label, entry.image), items: entry.items.map(item) }
  })
}

/*
 * WHICH MENUS A HOST'S MENU BAR SHOWS, AS DATA.
 *
 * HostShell's bar draws these lists, and a host that offers the apps' menus another way (a native menu
 * bar, or a hidden menu that only holds their keys) offers these same lists, so a menu the bar leaves out
 * is left out there too and its keys don't fire. Pure but for the console: each menu left out is said
 * once, from here, whoever asks.
 */

/** A workspace as the menus need it: a `ShellWorkspace` will do. */
export type ShownMenusWorkspace = Pick<ShellWorkspace, 'id' | 'title' | 'primary'>

export interface ShownMenusOptions {
  /** In the switcher's order; the one marked `primary` is the primary. */
  readonly workspaces: readonly ShownMenusWorkspace[]
  /** The workspace in front, whose menus the bar shows. */
  readonly current: string
  /** The host's own menus, first on the bar. */
  readonly hostMenus?: readonly HostMenu[]
}

/** One menu the bar shows. */
export interface ShownMenu {
  /** The id the bar draws it under, by place ('h0', 'w1m0', 'w0s2'), so no app's id meets another's. */
  readonly id: string
  /** The workspace whose menu it is, to send its items to (`onCommand`); null for the host's own (`onHostMenu`). */
  readonly workspace: string | null
  /** Its title as drawn and named: the label, or for a status menu "<workspace title>: <label>". */
  readonly name: string
  /**
   * The menu as drawn: `icon` and `badge` only where the bar draws them, and `primary` only on the one
   * bold menu, the host's.
   */
  readonly menu: HostMenu
}

/** The bar's menus, in its order. */
export interface ShownMenus {
  /** The host's, first, one of them bold. */
  readonly host: readonly ShownMenu[]
  /** The front app's ordinary menus. */
  readonly app: readonly ShownMenu[]
  /** The front app's status menus, at most three; none when the front app is the primary. */
  readonly appStatus: readonly ShownMenu[]
  /** The primary's status menus, every one. */
  readonly status: readonly ShownMenu[]
}

/** A menu title as a person reads it: case, width, spacing and invisible marks set aside. */
const titleKey = (title: string) =>
  title
    .replace(/[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

/**
 * A word mixing Latin letters with Cyrillic or Greek ones, as a browser's rule for domain names finds it: a
 * look-alike of a title in one alphabet. A title wholly in one, or words in different ones, are not.
 */
const mixesAlphabets = (title: string) =>
  titleKey(title)
    .split(' ')
    .some(word => /\p{Script=Latin}/u.test(word) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(word))

/** Why a menu whose title mixes alphabets within a word is not shown. */
const MIXED = 'mixes letters from different alphabets within a word'

/** Why an app's menu is not shown, or null when it is. */
const leftOut = (title: string, taken: ReadonlySet<string>) =>
  taken.has(titleKey(title)) ? 'is named like one of the host\'s' : mixesAlphabets(title) ? MIXED : null

/**
 * A picture in a menu's label or badge: an emoji, a symbol drawn as one, a flag (a pair of Regional
 * Indicators) or a keycap (U+20E3, "1️⃣"). ©, ®, ™, ‼ and ⁉ are ordinarily text ("Acme™ Sync"), so they
 * count only when U+FE0F asks for them as a picture.
 */
const hasPicture = (text: string) => /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(text.replace(/[\u00a9\u00ae\u2122\u203c\u2049](?!\ufe0f)/gu, ''))

/** How many status menus an app other than the primary shows: the status area stays readable. */
const MAX_APP_STATUS = 3

/** A menu without its bold, which the bar gives only to the host's. */
const plain = ({ primary: _bold, ...rest }: HostMenu): HostMenu => rest

/**
 * The menus a host's bar shows, from what each app last sent (`chrome`, by workspace id): the host's, the
 * front app's, its status menus and the primary's, after every rule the bar keeps, with the marks it draws.
 * The host menu marked `primary` is the bold one (the first so marked), or the first when none is.
 */
export function shownMenus(chrome: Readonly<Record<string, DeskChrome | null | undefined>>, options: ShownMenusOptions): ShownMenus {
  const { workspaces, current, hostMenus = [] } = options
  const primary = workspaces.find(w => w.primary)?.id
  const marked = hostMenus.findIndex(m => m.primary)
  const bold = marked === -1 ? 0 : marked
  const host = hostMenus.map((m, i): ShownMenu => ({ id: `h${i}`, workspace: null, name: m.label, menu: i === bold ? { ...m, primary: true } : plain(m) }))
  // A person always knows which menus are the host's: an app's menu named like one, or with a look-alike name, is not shown.
  const taken = new Set(hostMenus.map(m => titleKey(m.label)))
  const from = (id: string, status: boolean): ShownMenu[] => {
    const at = workspaces.findIndex(w => w.id === id)
    const title = workspaces[at]?.title ?? ''
    /*
     * Icons, badges and pictures are the primary's, so they always mean the same thing. Another app's
     * ordinary menu, beside the host's, is its label alone; its status menu keeps its badge and any icon
     * but a microphone. Either is left out with a picture in what is drawn: its label, and a status menu's badge.
     * Another app's status label that mixes alphabets within a word is left out too, as its ordinary titles are.
     */
    const own = id === primary
    const shown = (chrome[id]?.menus ?? []).filter(m => {
      if (Boolean(m.status) !== status) return false
      const drawn = own ? [] : status ? [m.label, m.badge ?? ''] : [m.label]
      const why = (status ? !own && mixesAlphabets(m.label) && MIXED : leftOut(m.label, taken)) || (drawn.some(hasPicture) ? `has a picture in its ${status ? 'label or badge' : 'title'}, which only the primary's menus may` : null)
      if (why) warnOnce(`Desk: ${title}'s menu "${m.label}" ${why}, so it is not shown.`)
      return !why
    })
    // The primary's status menus always show; another app's give way, at most MAX_APP_STATUS of them.
    const yields = status && !own
    if (yields && shown.length > MAX_APP_STATUS) warnOnce(`Desk: ${title}'s status menus after its first ${MAX_APP_STATUS} are not shown.`)
    return (yields ? shown.slice(0, MAX_APP_STATUS) : shown).map((m, i) => {
      // Only the host's menu is bold, so an app's is never taken for it.
      const { icon, badge, ...drawn } = plain(m)
      const marks = own || status ? { ...(icon && (own || !icon.startsWith('mic')) ? { icon } : {}), ...(badge === undefined ? {} : { badge }) } : {}
      return { id: `w${at}${status ? 's' : 'm'}${i}`, workspace: id, name: status ? `${title}: ${m.label}` : m.label, menu: { ...drawn, ...marks } }
    })
  }
  return {
    host,
    app: from(current, false),
    // The front app's give way; the primary's never do.
    appStatus: current === primary ? [] : from(current, true),
    status: primary === undefined ? [] : from(primary, true),
  }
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
          // Only shown: an action's shortcut is never bound, and the keys are the apps' or the host's.
          ...(item.shortcut === undefined ? {} : { shortcut: item.shortcut }),
          ...(item.detail === undefined ? {} : { detail: item.detail }),
        }),
    ),
  }
}

const defaultKeys = (): SwitchKeys => switchKeys(platformOf(typeof navigator === 'undefined' ? '' : navigator.platform || navigator.userAgent))

export function HostShell(props: HostShellProps) {
  // Its own desk, never hosted: this page is the host's, drawing for the apps.
  return (
    <DeskProvider host={null} look={props.theme?.look ?? 'auto'}>
      <Shell {...props} />
    </DeskProvider>
  )
}

const rectOf = (element: Element | null | undefined): ShellRect | undefined => {
  const box = element?.getBoundingClientRect()
  return box && { x: box.x, y: box.y, width: box.width, height: box.height }
}

function Shell(props: HostShellProps) {
  const { workspaces, current, chrome, theme, onSwitch, onCommand, onInsets, onOverview, keys, clickSwitch = 'zoom', dockSide = 'left' } = props
  const chosen = props.workspacesButton ?? 'bottom-left'
  const { place = 'bottom-left', style = 'button' } = typeof chosen === 'string' ? { place: chosen } : chosen
  // Dots are buttons, which a dock item can't hold: in the dock, the control is the button.
  const dots = style === 'dots' && place !== 'dock'
  useLayoutEffect(() => {
    if (theme) applyTheme(theme)
  }, [theme])

  /*
   * The Workspaces button: always there, as host chrome, for a mouse that can't make the gestures (a
   * mouse's own swipes belong to the system's spaces). With one workspace there is nowhere to go, and on
   * a touch-first screen the overview is a gesture away.
   */
  const touch = useMediaQuery(TOUCH)
  const index = workspaces.findIndex(w => w.id === current)
  const button =
    workspaces.length > 1 && !touch && onOverview
      ? { label: `Workspaces: ${workspaces[index]?.title ?? 'none'} (${index + 1} of ${workspaces.length})`, icon: <WorkspaceDots count={workspaces.length} current={index} /> }
      : null
  const root = useRef<HTMLDivElement>(null)
  const openFrom = (element: Element | null | undefined) => onOverview?.(rectOf(element))

  const entries = useMemo(() => {
    const own = dockFromHost(chrome[current]?.dock ?? [], itemId => onCommand(current, 'dock', itemId))
    if (!button || place !== 'dock') return own
    // At the foot of the dock, as a dash's Show Apps button: one of its items, so it moves and hides with it.
    const item: DockItem = { id: WORKSPACES_ITEM, label: button.label, icon: button.icon, onSelect: () => openFrom(root.current?.querySelector('.desk-shell-dots')?.closest('button')) }
    // The rule parts it from the app's items; an app with none has nothing to part it from.
    const rule: DockEntry[] = own.length > 0 ? [{ type: 'separator', id: `${WORKSPACES_ITEM}-rule` }] : []
    return [...own, ...rule, { type: 'item', ...item }] satisfies DockEntry[]
    // `button` is rebuilt each render; its label says all that changes about it.
  }, [chrome, current, onCommand, button?.label, place, onOverview])

  const choose = (id: string) => id !== current && onSwitch(id, clickSwitch)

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
  useEffect(() => {
    if (!bound) return
    const onKey = (event: globalThis.KeyboardEvent) => {
      const action = switchKeyAction(event, bound)
      if (!action) return
      event.preventDefault()
      if (action === 'overview') return onOverview?.()
      const to = neighbour(workspaces, current, action)
      if (to) onSwitch(to.id, 'slide')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [bound, workspaces, current, onSwitch, onOverview])

  useInsets(root, dockSide, onInsets, props.menuBar === true)

  /*
   * The menu bar: the host's menus, then the front app's (but its status menus), which give way when room
   * runs short; the search; and the status menus, the front app's (at most three, which give way too)
   * before the primary's (which always show), each named with its app's title so a person can tell which
   * app it belongs to. Ids by place, so no app's id can meet
   * another's, and a menu open as the front app changes closes.
   */
  const bar = useRef<{ focus(): void }>(null)
  useImperativeHandle(props.ref, () => ({ focusMenuBar: () => bar.current?.focus() }))
  const overview = useSyncExternalStore(watchOverview, overviewShowing, () => false)
  // A menu shows: the ground clears over the apps' area (shell.css), so a host that lifts this page above them only lifts it.
  const [menuOpen, setMenuOpen] = useState(false)
  const { onMenuBarOpenChange } = props
  const { menuBar, hostMenus, onHostMenu } = props
  const menus = useMemo(() => {
    if (!menuBar) return null
    // The same lists a host offers in a menu of its own, so the two never differ.
    const shown = shownMenus(chrome, { workspaces, current, ...(hostMenus ? { hostMenus } : {}) })
    const names = new Map<string, string>()
    const draw = (list: readonly ShownMenu[]) =>
      list.map(({ id, workspace, name, menu }) => {
        names.set(id, name)
        return menuFromHost(menu, id, itemId => (workspace === null ? onHostMenu?.(itemId) : onCommand(workspace, 'menu', itemId)))
      })
    return {
      host: draw(shown.host),
      app: draw(shown.app),
      appStatus: draw(shown.appStatus),
      status: draw(shown.status),
      nameOf: (menu: Menu) => names.get(menu.id) ?? menu.label,
    }
  }, [menuBar, hostMenus, onHostMenu, chrome, current, workspaces, onCommand])

  return (
    <div
      ref={root}
      className="desk-shell"
      data-dock-side={dockSide}
      data-menu-open={(menus && menuOpen) || undefined}
      // How many dots there are, for their room beside a bottom dock.
      style={{ '--desk-shell-workspaces-count': workspaces.length } as CSSProperties}
    >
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
          onOpenChange={open => {
            setMenuOpen(open)
            onMenuBarOpenChange?.(open)
          }}
        />
      ) : props.switcher !== false && (
        <div className="desk-shell-bar">
          <WorkspaceRow workspaces={workspaces} current={current} onChoose={choose} />
        </div>
      )}
      <Dock entries={entries} side={dockSide} label={`${workspaces.find(w => w.id === current)?.title ?? 'App'} dock`} />
      {button && dots && <WorkspaceRow workspaces={workspaces} current={current} onChoose={choose} dots={{ label: button.label, corner: place, onOpen: openFrom, snapshots: dockSide === 'bottom' ? undefined : props.snapshots }} />}
      {button && !dots && place !== 'dock' && (
        <button type="button" className="desk-shell-workspaces" data-corner={place} aria-label={button.label} title={button.label} onClick={event => openFrom(event.currentTarget)}>
          {button.icon}
        </button>
      )}
      <div className="desk-shell-announce" role="status" aria-live="polite">
        {arrived}
      </div>
    </div>
  )
}

const WORKSPACES_ITEM = 'desk-workspaces'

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

/** The Workspaces control drawn as dots: its name, its corner, and what opens the overview from it. */
interface Dots {
  readonly label: string
  readonly corner: string
  readonly onOpen: (from: Element) => void
  /**
   * Each workspace's picture, shown above a dot pointed at or focused. None beside a bottom dock: the
   * corner is in the dock's row then, and anything above it is under the apps' views.
   */
  readonly snapshots: Readonly<Record<string, string>> | undefined
}

/**
 * The workspaces in a row: the switcher, or, given `dots`, the Workspaces control drawn as dots in a
 * corner, a dot for each workspace and the current one a pill. Either is one Tab stop (the current
 * workspace's, or the first while the current one is not listed), moved through with the arrow keys,
 * Home and End. A dot goes to its workspace; the dots' backing, or the current pill, opens the overview.
 * A dot pointed at or focused shows its workspace's picture, if the host has one, and its name above the
 * row: only a picture, hidden from assistive tech, as the dot's name says it. A click on the card switches
 * to the workspace it shows, as its dot does; it closes as the pointer leaves the dot.
 * A dot with no picture has its name as a tooltip instead.
 */
function WorkspaceRow({ workspaces, current, onChoose, dots }: { readonly workspaces: readonly ShellWorkspace[]; readonly current: string; readonly onChoose: (id: string) => void; readonly dots?: Dots }) {
  const stop = workspaces.some(w => w.id === current) ? current : workspaces[0]?.id
  const toolbar = useRef<HTMLDivElement>(null)
  // By id, read from the workspaces passed now: a dot that leaves takes its card with it, unpointed.
  const [pointed, setPointed] = useState<string | null>(null)
  const peek = workspaces.find(w => w.id === pointed)
  const picture = peek && dots?.snapshots?.[peek.id]
  const show = (id: string | null) => () => dots && setPointed(id)
  // A dot, or its card, goes to its workspace; the current one's opens the overview from the dots.
  const press = (id: string) => (dots && id === current ? dots.onOpen(toolbar.current!) : onChoose(id))
  // A side dock, centred in a short window, can reach down into the column above the dots: the card
  // would cover its items, so it shows none there, as beside a bottom dock.
  const card = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const at = card.current?.getBoundingClientRect()
    const dock = toolbar.current?.parentElement?.querySelector('.desk-dock')?.getBoundingClientRect()
    // Hidden in place, not taken out, so it is measured again as it moves to another dot.
    if (card.current && at && dock) card.current.style.visibility = dock.width > 0 && at.left < dock.right && at.right > dock.left && at.top < dock.bottom && at.bottom > dock.top ? 'hidden' : ''
  }, [peek?.id, picture])
  // Arrowing moves the stop by hand; once the host has moved, it is the current workspace's again.
  useLayoutEffect(() => {
    toolbar.current?.querySelectorAll<HTMLButtonElement>('button').forEach(b => (b.tabIndex = b.dataset.workspace === stop ? 0 : -1))
  }, [stop, workspaces])
  return (
    <div
      ref={toolbar}
      role="toolbar"
      aria-label={dots?.label ?? 'Workspaces'}
      className={dots ? 'desk-shell-workspaces' : 'desk-shell-switcher'}
      data-corner={dots?.corner}
      data-style={dots && 'dots'}
      onClick={event => dots && event.target === event.currentTarget && dots.onOpen(event.currentTarget)}
      onKeyDown={event => {
        // A held modifier makes the arrow a switching key, which the page's listener handles: don't rove too.
        if (!event.ctrlKey && !event.altKey && !event.metaKey) roveFocus(event, { next: ['ArrowRight'], previous: ['ArrowLeft'] })
      }}
    >
      {workspaces.map(w => (
        <button
          key={w.id}
          type="button"
          className={dots ? 'desk-shell-pip' : 'desk-shell-workspace'}
          data-rove
          data-workspace={w.id}
          tabIndex={w.id === stop ? 0 : -1}
          aria-label={dots && w.title}
          // With no picture to show, the name is a tooltip, as an icon in a toolbar has.
          title={dots && !dots.snapshots?.[w.id] ? w.title : undefined}
          aria-current={w.id === current ? 'true' : undefined}
          data-state={w.state}
          onClick={() => press(w.id)}
          onPointerEnter={show(w.id)}
          onPointerLeave={show(null)}
          onFocus={show(w.id)}
          onBlur={show(null)}
        >
          {!dots && (w.icon ? <img src={w.icon} alt="" draggable={false} /> : <span className="desk-shell-mark" style={w.accent ? { background: w.accent } : undefined} aria-hidden="true" />)}
          {!dots && <span>{w.title}</span>}
        </button>
      ))}
      {picture && (
        // A click on the card goes where its dot does; pressing it leaves the focus on the dot, so it stays.
        <span ref={card} className="desk-shell-peek" aria-hidden="true" onMouseDown={event => event.preventDefault()} onClick={() => press(peek.id)}>
          <img src={picture} alt="" draggable={false} />
          {peek.title}
        </span>
      )}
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
