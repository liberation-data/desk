import { createContext, useContext } from 'react'
import type { ReactNode } from 'react'
import { isOpen } from '../core/desk.js'
import type { Desk } from '../core/desk.js'
import { bindShortcuts, isWindowsPlatform } from '../core/shortcuts.js'
import type { Keymap } from '../core/shortcuts.js'
import type { Size, WindowId, WindowLimits } from '../core/types.js'
import type { AppearanceRows } from './appearance.js'
import type { DockEntry, DockItem } from './Dock.js'
import type { Menu, MenuItem } from './MenuBar.js'

/*
 * WHAT AN APP SAYS ABOUT ITSELF, ONCE. Its name, icon, version and links give it an About; its settings,
 * if it has any, give it Settings. Desk then puts both where every Desk app has them: the dock's system
 * group ends with Settings and About, the app menu starts with "About <App>" and "Settings…", ⌘, opens
 * Settings, and each opens as a panel of one size.
 *
 * An app with no settings shows none of it: no gear and no menu item, as a Mac app without preferences
 * leaves the item out. About is always there, because every app has a name and a version.
 *
 * The declaration is read on every render, so what it holds can change: a group of settings that grows as
 * plugins are installed, a badge on the gear. This file imports only types from the dock and the menu bar,
 * which both read it.
 */

/** A link on the About panel: the website, the source, where to report an issue. */
export interface AppLink {
  readonly label: string
  readonly url: string
  /** A heading the link is listed under on About, such as "Social". Links with none come first, unheaded. */
  readonly group?: string
}

/** One line of the About panel's facts: what something is, and its value. */
export interface AboutFact {
  readonly name: string
  readonly value: string
  /** What Copy copies in place of `value`, which is what is shown: a short commit shown, the full one copied. */
  readonly copyValue?: string
  /** What the person might want to know of it. Shown under the value, never copied. */
  readonly note?: ReactNode
  /** Where to read more, shown after the note as a link: the guide to a setup that could be faster. Never copied. */
  readonly link?: AppLink
  /**
   * `false` keeps this fact out of what Copy copies: a path with a person's name in it, an account. It is
   * still shown. Facts are for a bug report, so never put a key or a password in one, copied or not.
   */
  readonly copy?: boolean
}

/** A titled group of facts; the first is often untitled. */
export interface AboutSection {
  readonly title?: string
  readonly facts: readonly AboutFact[]
  /**
   * Still being worked out: the section shows "Checking" under its title, while the others are shown,
   * and Copy leaves it out until it is ready.
   */
  readonly pending?: boolean
}

/** One section of Settings: a heading and the controls under it. */
export interface SettingsSection {
  /** Names it in a link: `desk.open('settings', { route: id })` opens Settings on it. */
  readonly id: string
  readonly title: string
  /** In the sidebar layout, the heading it is listed under. Sections of one group are listed together. */
  readonly group?: string
  /** In the sidebar layout, beside its name. */
  readonly icon?: ReactNode
  readonly badge?: ReactNode
  /**
   * A line about the section as a whole: what it changes, or that a change waits for a restart. In the
   * sidebar layout it is the Settings window's note while the section is open; on one page, under its heading.
   */
  readonly note?: ReactNode
  readonly content: ReactNode
}

/** What an app with settings declares: Desk's Appearance, its own sections, and how Settings is laid out and opened. */
export interface AppSettings {
  /**
   * Desk's own Appearance section, first: `true` for light, dark or the system's, or the rows the app wants
   * (`scheme`, `look`, `sounds`, and `theme` for a picker of its own). It hides what comes from a host when
   * the app receives its theme from one; with nothing left it goes, and with no other section so does Settings.
   */
  readonly appearance?: boolean | AppearanceRows
  /** The app's own sections, in order. They may change at runtime: a group that grows with plugins. */
  readonly sections?: readonly SettingsSection[]
  /**
   * `panel` (the default): every section on one page, in a panel of one size, for a handful of settings.
   * `sidebar`: a list of sections beside the one chosen, in a bigger window, for many.
   */
  readonly layout?: 'panel' | 'sidebar'
  /**
   * How big the sidebar layout may be. Left out, it is any size from 600 × 400, opens at 720 × 640, and can be
   * resized and filled like any window. The one-page panel always fits its content.
   */
  readonly limits?: WindowLimits
  /** A count on the gear in the dock, as any dock item's badge: updates waiting, a plugin to finish setting up. */
  readonly badge?: ReactNode
  /**
   * The app's own way of opening Settings, for an app whose Settings window is its own code. Desk then
   * draws no window: the gear, the menu item and ⌘, call this, with the section a link asked for.
   * `<SettingsContent>` draws Desk's sections inside a window of the app's, if it wants them.
   */
  readonly open?: (route?: string) => void
}

/** What an app declares about itself, given once to `DeskShell` or `DeskProvider` as `app`. */
export interface DeskApp {
  /** As people read it: "About Garage", and the heading of the About panel. */
  readonly name: string
  /** The app's mark, drawn large on the About panel. */
  readonly icon?: ReactNode
  /**
   * The app's name as a wide mark, for a brand that is a wordmark: drawn under the icon at its own width
   * rather than squeezed into a square, in place of the name as text, which stays for screen readers.
   */
  readonly wordmark?: ReactNode
  readonly version?: string
  /** A line under the name: what the app is for. */
  readonly description?: ReactNode
  readonly links?: readonly AppLink[]
  /** The small print at the foot of About: the licence, the copyright. */
  readonly legal?: ReactNode
  /**
   * A short line under the links, never copied: what this build can and cannot say, such as that the desktop
   * app reports what is running and this is a browser. For something that is not a fact about what runs.
   */
  readonly note?: ReactNode
  /**
   * What is running, for a bug report: a hook, called inside the About panel, so it may read state and
   * change. Return `null` while it is still being read, and the panel says so; `[]` when there is nothing to
   * report, and there is no Copy. With facts, About has a Copy button that copies the name, the version and
   * every fact not marked `copy: false`, as text.
   */
  readonly facts?: () => readonly AboutSection[] | null
  /**
   * Where the menu bar puts "About <App>": at the top of the app menu (`app`), as a Mac and Linux have it, at
   * the end of Help (`help`), as Windows has it, or in both. Left out, it follows the platform, as the
   * shortcut modifier does. A hosted app's About is the host's either way.
   */
  readonly aboutIn?: 'app' | 'help' | 'both'
  /** Leave out for an app with no settings: then there is no gear, no menu item and no ⌘,. */
  readonly settings?: AppSettings
  /**
   * This app receives its theme from a host, which chose it: Appearance offers no scheme, look or theme of
   * its own. Left out, Desk finds it from the bridge an `AppFrame` puts in the page, once a theme arrives.
   * The app that is the theme's source keeps them.
   */
  readonly themeFromHost?: boolean
}

/** The window Desk opens for Settings. An app that declares settings without an `open` of its own gives this id to Desk. */
export const SETTINGS_WINDOW = 'settings'
/** The window Desk opens for About. An app that declares itself gives this id to Desk. */
export const ABOUT_WINDOW = 'about'

/** The command "Settings…" and ⌘, perform. It answers at the top of the chain while the app has settings. */
export const SettingsCommand = 'desk.settings'

/*
 * ⌘, is bound on the command itself, so it opens Settings in an app with no MenuBar. A menu item for one of
 * these shows the shortcut and leaves the binding to this, so one press is one command. A host's native menu
 * bar that gives the shortcut a key of its own takes it over while it is up, so the page does not do it too.
 */
export const DESK_SHORTCUTS: Keymap = { 'mod+comma': SettingsCommand }
const hostOwns = new WeakMap<Desk, (shortcut: string) => boolean>()

/** Whether a menu item's shortcut is one Desk binds on the command already, so the menu only shows it. */
export const boundByDesk = (shortcut: string, command: string): boolean => DESK_SHORTCUTS[shortcut] === command

/** Binds Desk's own shortcuts on this desk, less those a host's menu bar owns. Returns a function that unbinds them. */
export const bindDeskShortcuts = (desk: Desk): (() => void) =>
  bindShortcuts(desk, () => Object.fromEntries(Object.entries(DESK_SHORTCUTS).filter(([shortcut]) => !hostOwns.get(desk)?.(shortcut))))

/** While a host's menu bar is up, it gives these shortcuts their keys, so Desk leaves them alone. Returns a function that hands them back. */
export function hostOwnsShortcuts(desk: Desk, owns: (shortcut: string) => boolean): () => void {
  hostOwns.set(desk, owns)
  return () => {
    if (hostOwns.get(desk) === owns) hostOwns.delete(desk)
  }
}

/** Panels have one size: the desk centres them, filled or not. About is one, and Settings on one page. */
export const PANEL_LIMITS: WindowLimits = { minWidth: 360, minHeight: 200, maxWidth: 560, maxHeight: 560, fitContent: true }
/** The sidebar layout of Settings is a window like any other, for many sections and the list of them: no bigger than the desk, no smaller than this. */
export const SIDEBAR_LIMITS: WindowLimits = { minWidth: 600, minHeight: 400 }
/** The size the sidebar layout opens at, before the person makes it another. */
export const SIDEBAR_SIZE: Size = { width: 720, height: 640 }

const AppContext = createContext<DeskApp | null>(null)
/** Gives the declaration, with Appearance in place, to everything inside `DeskProvider`. */
export const AppProvider = AppContext.Provider

/** What the app declared about itself, or null when it declared nothing. */
export const useDeskApp = (): DeskApp | null => useContext(AppContext)

/** Whether the app has any Settings to show: its own window, or at least one section. */
export const hasSettings = (app: DeskApp | null): boolean =>
  Boolean(app?.settings && (app.settings.open || (app.settings.sections?.length ?? 0) > 0))

/**
 * Which of Desk's own windows this is, for an app that declared itself: About always, and Settings when the
 * app declared settings and does not open a window of its own for them. Null for every other window, which
 * stays the app's, as `settings` does for an app that declared only its About.
 */
export function desksWindow(app: DeskApp | null, id: WindowId): 'about' | 'settings' | null {
  if (!app) return null
  if (id === ABOUT_WINDOW) return 'about'
  if (id === SETTINGS_WINDOW && app.settings && !app.settings.open) return 'settings'
  return null
}

/**
 * The title Desk gives its own windows, or null for every other window. `Desktop` and `useDocumentTitle` use
 * it already; a Window menu's title function can too: `id => appWindowTitle(APP, id) ?? TITLES[id]`.
 */
export function appWindowTitle(app: DeskApp | null, id: WindowId): string | null {
  const which = desksWindow(app, id)
  return which === 'about' ? 'About' : which === 'settings' ? 'Settings' : null
}

/** How big Desk's own window may be: a panel, or the bigger sidebar layout of Settings. */
export const appWindowLimits = (app: DeskApp | null, which: 'about' | 'settings'): WindowLimits =>
  which === 'settings' && app?.settings?.layout === 'sidebar' ? (app.settings.limits ?? SIDEBAR_LIMITS) : PANEL_LIMITS

const clamp = (n: number, min = 0, max = Infinity) => Math.min(Math.max(n, min), max)

/** Where the sidebar layout opens: its usual size, within the app's limits. */
function sidebarSize(limits: WindowLimits): Size {
  return {
    width: clamp(SIDEBAR_SIZE.width, limits.minWidth, limits.maxWidth),
    height: clamp(SIDEBAR_SIZE.height, limits.minHeight, limits.maxHeight),
  }
}

/**
 * Opens one of Desk's panels: filled, so it sits centred at its one size. A panel already open is brought
 * forward where it is, and moved to `route` if one is given.
 */
export function openPanel(desk: Desk, id: WindowId, route?: string, size?: Size): void {
  const at = route === undefined ? {} : { route }
  if (isOpen(desk.getState(), id)) desk.open(id, at)
  // Given a size, a window rather than a panel: free at that size, or as the person left it, able to fill the desk.
  else desk.open(id, size ? { size, ...at } : { mode: 'filled', ...at })
}

/**
 * Opens About as the dock and the menu do: a centred panel, or brought forward where it is. For a link or a
 * query string that names it, so the app need not know how a panel is opened.
 */
export const openAbout = (desk: Desk): void => openPanel(desk, ABOUT_WINDOW)

/** Opens Settings for this declaration, in the app's own window if it has one, on `route` if given. */
export function openAppSettings(desk: Desk, app: DeskApp | null, route?: string): void {
  if (!hasSettings(app)) return
  const settings = app?.settings
  if (settings?.open) settings.open(route)
  else openPanel(desk, SETTINGS_WINDOW, route, settings?.layout === 'sidebar' ? sidebarSize(appWindowLimits(app, 'settings')) : undefined)
}

/* The declaration each desk's provider holds, as shown (Appearance in place, less what a host themes). */
const declarations = new WeakMap<Desk, () => DeskApp | null>()

/** The provider says what the app on this desk declared. Returns a function that forgets it. */
export function declareOn(desk: Desk, app: () => DeskApp | null): () => void {
  declarations.set(desk, app)
  return () => {
    if (declarations.get(desk) === app) declarations.delete(desk)
  }
}

/**
 * Opens Settings as the gear, the menu item and ⌘, do, on the section `route` names: Desk's panel, or the
 * app's own window. For a caller outside React, such as a search result or a link handler; inside, use
 * `useOpenSettings()`. Nothing when the app has no Settings to show, or no provider has declared it.
 */
export const openSettings = (desk: Desk, route?: string): void => openAppSettings(desk, declarations.get(desk)?.() ?? null, route)

const glyph = (path: string) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={path} />
  </svg>
)

const GEAR = glyph(
  'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
)
const INFO = glyph('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8h.01')

/**
 * Where the gear goes, when the app wants it somewhere other than just before About: put this among its own
 * system items, or among the items of a stack, a System stack. It is dropped when the app has no settings.
 */
export const dockSettings = (): AppDockMarker => ({ type: 'settings', id: SETTINGS_WINDOW, label: 'Settings', icon: GEAR })

/**
 * Where About goes, when the app wants it somewhere other than last in the system group: among its own items,
 * or in a stack. Placed either way, the app's own place is the only one: Desk adds no loose About.
 */
export const dockAbout = (): AppDockMarker => ({ type: 'about', id: ABOUT_WINDOW, label: 'About', icon: INFO })

/**
 * The marker `dockSettings()` and `dockAbout()` give: a dock entry, and a stack item too, so either can stand
 * in a stack's items. Desk puts the real item in its place.
 */
export type AppDockMarker = { readonly type: 'settings' | 'about'; readonly id: string } & DockItem

/** The separator the system group starts after. An app that has none gets one before Settings and About. */
export const SYSTEM_GROUP = 'system'

type Placed = Exclude<DockEntry, { readonly type: 'settings' | 'about' }>
type Marker = AppDockMarker['type']

/** Which marker an entry or stack item is, `dockSettings()` or `dockAbout()`, or null for any other. */
export const markerOf = (entry: object): Marker | null => {
  const type = (entry as { readonly type?: unknown }).type
  return type === 'settings' || type === 'about' ? type : null
}

/**
 * The app's dock entries with Settings and About in place. Where the app put `dockSettings()` or `dockAbout()`,
 * among its entries or in a stack, each goes there. What it did not place goes at the end of the system group
 * (the entries after the separator with id `system`, up to the next separator): Settings, then About. The
 * app's own items keep their order. Without a declaration, only the markers go, and a stack they leave empty.
 */
export function placeAppDockItems(entries: readonly DockEntry[], app: DeskApp | null, open: { settings: () => void; about: () => void }): Placed[] {
  const settings: DockItem | null = hasSettings(app)
    ? { id: SETTINGS_WINDOW, label: 'Settings', icon: GEAR, onSelect: open.settings, ...(app?.settings?.badge != null ? { badge: app.settings.badge } : {}) }
    : null
  const about: DockItem | null = app ? { id: ABOUT_WINDOW, label: 'About', icon: INFO, onSelect: open.about } : null
  const marked = new Set<Marker>()
  // A marker placed twice gives one item, where it first stands.
  const replace = (marker: Marker): DockItem[] => {
    const item = marked.has(marker) ? null : marker === 'settings' ? settings : about
    marked.add(marker)
    return item ? [item] : []
  }
  const placed: Placed[] = entries.flatMap((entry): Placed[] => {
    const marker = markerOf(entry)
    if (marker) return replace(marker).map(item => ({ type: 'item' as const, ...item }))
    if (entry.type !== 'stack') return [entry as Placed]
    if (!entry.items.some(markerOf)) return [entry]
    const items = entry.items.flatMap(item => {
      const inStack = markerOf(item)
      return inStack ? replace(inStack) : [item]
    })
    return items.length ? [{ ...entry, items }] : []
  })
  const ending = [...(settings && !marked.has('settings') ? [settings] : []), ...(about && !marked.has('about') ? [about] : [])].map(
    item => ({ type: 'item' as const, ...item }),
  )
  if (!ending.length) return placed
  const start = placed.findIndex(e => e.type === 'separator' && e.id === SYSTEM_GROUP)
  if (start < 0) return [...placed, ...(placed.length ? [{ type: 'separator' as const, id: SYSTEM_GROUP }] : []), ...ending]
  const next = placed.findIndex((e, i) => i > start && e.type === 'separator')
  const end = next < 0 ? placed.length : next
  return [...placed.slice(0, end), ...ending, ...placed.slice(end)]
}

const SEPARATOR: MenuItem = { type: 'separator' }

/**
 * The app's menus with About and Settings placed as the platform has them. "Settings…" (⌘,) heads the app
 * menu, the first with `emphasis`; an app with none gets one, named for the app, in front. "About <App>" goes
 * where `app.aboutIn` says: by default at the top of the app menu on a Mac and on Linux, and at the end of the
 * Help menu (id `help`, after a separator; one is added, last, if there is none) on Windows. Items given as a
 * function stay one, so a menu that is re-read on opening still is.
 */
export function placeAppMenuItems(menus: readonly Menu[], app: DeskApp | null, openAbout: () => void): Menu[] {
  if (!app) return [...menus]
  const aboutIn = app.aboutIn ?? (isWindowsPlatform() ? 'help' : 'app')
  const about: MenuItem = { type: 'action', label: `About ${app.name}`, onSelect: openAbout }
  const settings: MenuItem[] = hasSettings(app) ? [{ type: 'command', label: 'Settings…', command: SettingsCommand, shortcut: 'mod+comma' }] : []
  // The two lists, a separator between them unless one is empty or already has one there.
  const join = (a: readonly MenuItem[], b: readonly MenuItem[]): MenuItem[] =>
    [...a, ...(a.length && b.length && a[a.length - 1]?.type !== 'separator' && b[0]?.type !== 'separator' ? [SEPARATOR] : []), ...b]
  const head = aboutIn === 'help' ? settings : join([about], settings)
  const at = menus.findIndex(m => m.emphasis)
  const placed =
    at >= 0 ? menus.map((menu, i) => (i === at ? mapMenuItems(menu, items => join(head, items)) : menu))
    : head.length ? [{ id: 'app', label: app.name, emphasis: true, items: head }, ...menus]
    : [...menus]
  if (aboutIn === 'app') return placed
  const help = placed.findIndex(m => m.id === 'help')
  return help < 0 ? [...placed, { id: 'help', label: 'Help', items: [about] }] : placed.map((menu, i) => (i === help ? mapMenuItems(menu, items => join(items, [about])) : menu))
}

/** The menu with its items changed by `change`; items given as a function stay one, read when the menu opens. */
export function mapMenuItems(menu: Menu, change: (items: readonly MenuItem[]) => readonly MenuItem[]): Menu {
  const { items } = menu
  return { ...menu, items: typeof items === 'function' ? () => change(items()) : change(items) }
}
