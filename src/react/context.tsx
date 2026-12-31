import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode, RefObject } from 'react'
import { addCommandHandler } from '../core/commands.js'
import { createBus } from '../core/events.js'
import type { Bus } from '../core/events.js'
import { createDesk, routeOf } from '../core/desk.js'
import { connectHost, findDeskHost, THEME_TOPIC } from '../core/hosted.js'
import type { DeskHostBridge, HostClient } from '../core/hosted.js'
import { applyTheme, applyThemeBasics } from '../core/theme.js'
import type { DeskTheme } from '../core/theme.js'
import { deviceLook, resolveLook } from '../core/look.js'
import { watchThemeChanges } from '../core/themeChange.js'
import { showTextScale, watchTextSizeKeys } from '../core/textSize.js'
import { deskDrawsWindows } from '../core/location.js'
import { deskStorageKey } from '../core/storageKey.js'
import { holdAll } from '../core/services.js'
import type { Holdable } from '../core/services.js'
import type { Look, LookChoice } from '../core/look.js'
import { AppProvider, bindDeskShortcuts, declareOn, desksWindow, hasSettings, openAppSettings, SettingsCommand } from './app.js'
import { AppearanceSettings, hasRows, hostThemed, rowsOf, showColorScheme, shownRows, useChosenColorScheme, useDefaultColorScheme, useLookChoice, useTextScale, useThemeFromHost } from './appearance.js'
import type { DeskApp, SettingsSection } from './app.js'
import type { AppearanceRows } from './appearance.js'
import { DragProvider } from './dragContext.js'
import { HostedApp } from './hostApp.js'
import { HostContext } from './hosted.js'
import { missingProvider } from './missingProvider.js'
import type { Desk } from '../core/desk.js'
import type { DeskOptions, DeskState, WindowId } from '../core/types.js'
import type { WindowProgress } from './windowProgress.js'

const DeskContext = createContext<Desk | null>(null)

const LookContext = createContext<Look | null>(null)

/* Whether the desk wears its host's theme, as `DeskProvider` decides it, for named themes to stand aside. */
const FromHostContext = createContext(false)

/** Every desk comes with a bus; <BusProvider> only matters when one has to be shared or supplied. */
export const BusContext = createContext<Bus | null>(null)

/** What a desk is given: the desk itself or its options, the app's declaration, its look, and a host to join. */
export interface DeskProviderProps {
  /** An existing desk, e.g. one a tour runner or router also drives. */
  readonly desk?: Desk
  /** Used to create a desk when none is given. Read once. */
  readonly options?: DeskOptions
  /**
   * The platform chrome: `auto` (the default) matches the device, or the app passes the one its user
   * chose. The app keeps that choice where it keeps its other preferences; the desk does not store it.
   * With Appearance's `look` row, the person's choice there, remembered by Desk, stands in for this one.
   */
  readonly look?: LookChoice
  /**
   * What the desk keeps going while it is on screen: each is held from mount to unmount. Read once,
   * so the array need not be stable.
   */
  readonly services?: readonly Holdable[]
  /**
   * What the app says about itself: its name, icon, version and links, which give it an About, and its
   * settings, if it has any, which give it Settings. The dock, the menu bar and the desktop put both in their
   * standard places. Read on every render, so it may change.
   */
  readonly app?: DeskApp
  /**
   * Hosted mode: a host that draws one menu bar and dock for several apps. The app's `MenuBar` and
   * `Dock` then draw nothing and send their contents to the host, and the app wears the theme the
   * host passes on. Left out, the app is hosted when the page has a `globalThis.deskHost` that speaks
   * this protocol; `null` keeps it unhosted whatever the page has. Read once.
   */
  readonly host?: DeskHostBridge | null
  /**
   * How a hosted app wears the theme it is sent, for one that keeps some looks of its own. Light or
   * dark and the platform chrome apply whatever this does; the default, `applyTheme`, takes all of it.
   */
  readonly onTheme?: (theme: DeskTheme) => void
  /**
   * Hosted, the primary publishes the theme it wears (`appliedTheme`) for the other apps, at once and
   * on every change. False publishes nothing; `usePublishTheme` publishes another theme instead.
   */
  readonly publishTheme?: boolean
  /**
   * Whether ⌘= ⌘- ⌘0 (Ctrl elsewhere) step the person's text size, in place of the browser's zoom, while the desk
   * is mounted (`watchTextSizeKeys`). That size is the person's, kept under `desk.textScale` for every Desk app on
   * the origin, so a step here changes them all. False leaves the keys to the browser's zoom, so they write nothing:
   * for a desk embedded in a page that isn't an app, such as a docs page's live examples or a preview, where the
   * visitor zooms the page as on any other, and their apps keep their size. The size they chose is still shown,
   * since reading it changes nothing, so what the page shows is drawn at their size, and Appearance's Text size row,
   * if the app offers it, still sets it. A hosted app never takes the keys: its size is its host's. Default true;
   * read on every render.
   */
  readonly textSizeKeys?: boolean
  readonly children: ReactNode
}

/**
 * Connects to the host while mounted, and wears the theme it passes on unless `wears` is false: the
 * primary, whose theme it is, keeps its own. Null client until connected.
 */
function useHostConnection(bridge: DeskHostBridge | null, wears: boolean, onTheme: ((theme: DeskTheme) => void) | undefined) {
  const [client, setClient] = useState<HostClient | null>(null)
  const [theme, setTheme] = useState<DeskTheme | null>(null)
  const wear = useRef(onTheme)
  wear.current = onTheme
  useEffect(() => {
    if (!bridge) return
    const connected = connectHost(bridge)
    const stop = !wears ? () => {} : connected.subscribe<DeskTheme>('primary', THEME_TOPIC, ({ payload }) => {
      // The primary hears its own theme back: it is already wearing it.
      if (connected.primary()) return
      ;(wear.current ?? applyTheme)(payload)
      // After the app's own handler, so light or dark and the look hold whatever it did.
      applyThemeBasics(payload)
      setTheme(payload)
    })
    // The host draws the wallpaper under this view: the desk's ground and the page's background go transparent
    // (desk.css, keyed on the root), so its one picture shows through. Off again once the connection closes.
    const root = document.documentElement
    const stopWallpaper = connected.onDrawsWallpaper(draws => root.toggleAttribute('data-host-draws-wallpaper', draws))
    setClient(connected)
    return () => {
      stop()
      stopWallpaper()
      root.removeAttribute('data-host-draws-wallpaper')
      connected.close()
      setClient(null)
      setTheme(null)
    }
  }, [bridge, wears])
  return { client, theme }
}

/**
 * The desk, its bus, look, app declaration and drag state for everything below: one at the root of an app,
 * around its `Desktop`, menu bar and dock.
 */
export function DeskProvider({ desk, options, look: appLook = 'auto', services, app: declared, host, onTheme, publishTheme = true, textSizeKeys = true, children }: DeskProviderProps) {
  const [value] = useState(() => desk ?? createDesk(options))
  const [bus] = useState(createBus)
  const [held] = useState(() => services ?? [])
  useEffect(() => holdAll(held), [held])
  const [bridge] = useState(() => (host === undefined ? findDeskHost() : host))
  // The primary declares `themeFromHost: false`: the theme is its own, so it keeps its Appearance.
  const hosted = useHostConnection(bridge, declared?.themeFromHost !== false, onTheme)
  const hosting = useMemo(() => (bridge ? { client: hosted.client } : null), [bridge, hosted.client])
  // Appearance: the rows the app asked for, less the theme's when a host chooses it. A hosted app's
  // host always does, so it offers no scheme, look or theme of its own.
  const fromHost = useThemeFromHost(declared?.themeFromHost ?? (bridge ? true : undefined))
  const rows = shownRows(rowsOf(declared?.settings?.appearance), fromHost)
  const app = useMemo(() => withAppearance(declared, rows, appLook), [declared, rows.scheme, rows.defaultScheme, rows.look, rows.sounds, rows.theme, rows.soundsDescription, rows.textSize, appLook])
  const chosenLook = useLookChoice()
  const defaultScheme = useDefaultColorScheme(Boolean(rows.scheme), rows.defaultScheme)
  const scheme = useChosenColorScheme() ?? defaultScheme
  const look = (rows.look && chosenLook) || appLook
  // A hosted app wears the look of the theme it was sent, once there is one.
  const resolved = hosted.theme?.look ?? resolveLook(look)
  useLayoutEffect(() => {
    if (!rows.scheme) return
    showColorScheme(scheme)
    // Hiding because a host's theme arrived: the attribute is the host's now, so it stays.
    return () => {
      if (!hostThemed()) showColorScheme('system')
    }
  }, [rows.scheme, scheme])
  // The text size the person chose, unless a host's theme sets it (applyThemeBasics).
  // ⌘= ⌘- ⌘0 (Ctrl elsewhere) step it and reset it, as a browser's zoom does, in place of that zoom; on the
  // window, after the app's own shortcuts there, so a menu's ⌘= stays the app's. Not with `textSizeKeys={false}`.
  const chosenScale = useTextScale()
  useLayoutEffect(() => {
    if (!fromHost) showTextScale(chosenScale)
  }, [fromHost, chosenScale])
  // Taken off only as the desk goes or a host takes over, so a step is one change, not two.
  useLayoutEffect(() => {
    if (fromHost) return
    return () => {
      if (!hostThemed()) showTextScale(1)
    }
  }, [fromHost])
  useEffect(() => (fromHost || !textSizeKeys ? undefined : watchTextSizeKeys()), [fromHost, textSizeKeys])
  // On the root, not the desk: menus and popovers are portalled out of it, and are chrome too.
  useLayoutEffect(() => {
    watchThemeChanges()
    document.documentElement.dataset.look = resolved
    return () => {
      delete document.documentElement.dataset.look
    }
  }, [resolved])
  // "Settings…" and ⌘, perform this; it answers at the top of the chain, so a window can still take it.
  const latestApp = useRef(app ?? null)
  latestApp.current = app ?? null
  // Outside React, openSettings(desk) and syncWithLocation read the declaration from the desk. Said as the
  // provider renders, so a link read in the app's first effect already knows Settings and About, and again
  // in an effect, which a remount in development runs after the cleanup that forgot it.
  const [declaration] = useState(() => ({ app: () => latestApp.current, draws: (id: WindowId) => desksWindow(latestApp.current, id) !== null }))
  declareOn(value, declaration.app)
  deskDrawsWindows(value, declaration.draws)
  useLayoutEffect(() => {
    const forgetApp = declareOn(value, declaration.app)
    const forgetWindows = deskDrawsWindows(value, declaration.draws)
    return () => {
      forgetApp()
      forgetWindows()
    }
  }, [value, declaration])
  const hasApp = app !== undefined
  useEffect(() => {
    if (!hasApp) return
    const remove = addCommandHandler(document, SettingsCommand, (route?: unknown) => openAppSettings(value, latestApp.current, typeof route === 'string' ? route : undefined), {
      enabled: () => hasSettings(latestApp.current),
    })
    // ⌘, here, not only in the menu bar's keymap, so it works in an app that has none. Not when hosted:
    // the host's frame owns it, menu bar or not, connected yet or not.
    const unbind = bridge ? () => {} : bindDeskShortcuts(value)
    return () => {
      remove()
      unbind()
    }
  }, [value, hasApp, bridge])
  return (
    <DeskContext.Provider value={value}>
      <BusContext.Provider value={bus}>
        <LookContext.Provider value={resolved}>
          <FromHostContext.Provider value={fromHost}>
            <AppProvider value={app ?? null}>
              <HostContext.Provider value={hosting}>
                {bridge && <HostedApp publishTheme={publishTheme} />}
                <DragProvider>{children}</DragProvider>
              </HostContext.Provider>
            </AppProvider>
          </FromHostContext.Provider>
        </LookContext.Provider>
      </BusContext.Provider>
    </DeskContext.Provider>
  )
}

/** The app's declaration with Desk's Appearance as its first section, when it has rows to show. */
function withAppearance(app: DeskApp | undefined, rows: AppearanceRows, look: LookChoice): DeskApp | undefined {
  if (!app?.settings || !hasRows(rows)) return app
  const appearance: SettingsSection = { id: 'appearance', title: 'Appearance', content: <AppearanceSettings rows={rows} look={look} /> }
  return { ...app, settings: { ...app.settings, sections: [appearance, ...(app.settings.sections ?? [])] } }
}

/** The look the desk is wearing, for an app that draws chrome of its own. Outside a desk, the device's. */
export const useLook = (): Look => useContext(LookContext) ?? deviceLook()

/** Whether the desk above wears its host's theme rather than its own; false outside a desk. */
export const useWearsHostTheme = (): boolean => useContext(FromHostContext)

/** The desk above, or null outside one: for parts that work on a desk and off one, like a context menu. */
export const useOptionalDesk = (): Desk | null => useContext(DeskContext)

/** The desk's `storageScope`, or none outside a desk: what a part remembers in the browser goes under it. */
export const useStorageScope = (): string => useOptionalDesk()?.storageScope ?? ''

/**
 * What a part keeps in this browser under `deskStorageKey(scope, kind, name)`, or null: none kept, no name, or storage
 * that can't be read. Storage is outside the program, so the caller checks what it holds.
 */
export function recalled(scope: string, kind: string, name: string | undefined): string | null {
  try {
    return (name && globalThis.localStorage?.getItem(deskStorageKey(scope, kind, name))) ?? null
  } catch {
    return null
  }
}

/**
 * Keeps `value` there, or forgets it given null. Private windows and full storage keep nothing: the part still
 * works, and opens as its app says next time.
 */
export function remember(scope: string, kind: string, name: string | undefined, value: string | null): void {
  if (!name) return
  const key = deskStorageKey(scope, kind, name)
  try {
    if (value === null) globalThis.localStorage?.removeItem(key)
    else globalThis.localStorage?.setItem(key, value)
  } catch {
    // Kept nowhere, as above.
  }
}

/** The desk above, to open, close and focus windows. Throws outside a `DeskProvider`; see `useOptionalDesk`. */
export function useDesk(): Desk {
  const desk = useContext(DeskContext)
  if (!desk) throw missingProvider('useDesk', 'a <DeskProvider>')
  return desk
}

/** The desk's state, re-rendering when it changes. */
export function useDeskState(): DeskState {
  const desk = useDesk()
  return useSyncExternalStore(desk.subscribe, desk.getState, desk.getState)
}

export interface WindowContextValue {
  readonly id: WindowId
  readonly element: RefObject<HTMLElement | null>
  /** Where `useWindowProgress` reports to: the title bar draws whatever was last set, or nothing. */
  readonly setProgress: (progress: WindowProgress | undefined) => void
  /** Where `useWindowNote` reports to: `null` or `undefined` leaves the note `Desktop` gave the window. */
  readonly setNote: (note: ReactNode) => void
  /** Where `useWindowInfo` reports to, the same way. */
  readonly setInfo: (info: ReactNode) => void
  /** Where `useWindowBack` reports to: `undefined` puts the window's own title back. */
  readonly setBack: (back: WindowBack | undefined) => void
}

/** A view one step into the window: the way back, named for where it leads, and the title while it shows. */
export interface WindowBack {
  /** The parent, as the button names it: "‹ Settings", read as "Back to Settings". */
  readonly label: string
  /** What the title says while this view shows, such as the section open in Settings. */
  readonly title: ReactNode
  /** Leaves this view for its parent; the button calls it. */
  readonly onBack: () => void
}

/** Present inside a window's content: which window this is, and its element. */
export const WindowContext = createContext<WindowContextValue | null>(null)

/**
 * Where what floats in the body (a popover, an action sheet, a list, a context menu) was opened: its window's element,
 * or the panel of the sheet it is in, the window's or the desk's. A sheet that covers this closes it (closeUnderSheet).
 * Apart from WindowContext, which a desk sheet doesn't provide: the chain and the window's commands don't change (desk#531).
 */
export const OwnerContext = createContext<RefObject<HTMLElement | null> | null>(null)

/** The id of the window this component is rendered in, or null outside any window. */
export const useWindowId = (): WindowId | null => useContext(WindowContext)?.id ?? null

/**
 * Where this window is inside itself, and a way to say it has moved: Settings on a section, a list on
 * one item. A link that opens the window somewhere (`desk.open(id, { route })`) changes the route
 * whether the window is new or already open, so a window that reads it here follows every link to it.
 * The route is `''` when nobody has said; what it means is the window's.
 *
 * Outside a window — the same view drawn on its own, in a test or on a page of its own — the route
 * is the component's own state, starting at `''`, as the other window hooks do something sensible
 * there rather than throw.
 */
export function useWindowRoute(): readonly [string, (route: string) => void] {
  const id = useWindowId()
  const desk = useOptionalDesk()
  const [own, setOwn] = useState('')
  const inWindow = id !== null && desk !== null
  const subscribe = useCallback((listener: () => void) => (inWindow ? desk.subscribe(listener) : () => {}), [desk, inWindow])
  const read = useCallback(() => (inWindow ? routeOf(desk.getState(), id) : own), [desk, id, inWindow, own])
  const route = useSyncExternalStore(subscribe, read, read)
  const setRoute = useCallback((next: string) => (inWindow ? desk.setRoute(id, next) : setOwn(next)), [desk, id, inWindow])
  return [route, setRoute] as const
}
