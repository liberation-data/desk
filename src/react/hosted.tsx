import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { THEME_TOPIC } from '../core/hosted.js'
import type { Broadcast, HostClient, HostWelcome, Publisher } from '../core/hosted.js'
import { appliedTheme } from '../core/theme.js'
import type { DeskTheme } from '../core/theme.js'
import { THEME_CHANGE } from '../core/themeChange.js'
import type { MenuHost } from './hostMenu.js'

/*
 * An app in hosted mode has its host in context: `MenuBar` and `Dock` find it there and send their
 * contents to the host instead of drawing them, and the app's own code reaches it through `useHost`
 * to publish and listen. Outside a host the context is empty and nothing changes.
 *
 * The client connects in an effect, so for the first render an app knows it is hosted before it has
 * a client: `client` is null then, and the chrome draws nothing rather than flash its own.
 */

/**
 * Whether this app is hosted, and its client once connected: null outside a host. `DeskProvider` provides
 * it; an app reads it through `useHosted` and `useHost`, never directly.
 */
export const HostContext = createContext<{ readonly client: HostClient | null } | null>(null)

/** Whether this app runs in a host, connected yet or not. */
export const useHosted = (): boolean => useContext(HostContext) !== null

/** The host this app runs in, or null when it runs on its own (or has not connected yet). */
export const useHost = (): HostClient | null => useContext(HostContext)?.client ?? null

/**
 * The host's menu bar as a `MenuHost`, for a `MenuBar` in hosted mode; null until connected. Shortcuts
 * are shared as with any host's menu bar: the host gives those with `mod` or `super` a key and sends the item
 * back, as a native menu's key equivalents do whichever app has focus, and the app binds the rest, an action's
 * (`showOnly`) included.
 */
export function useHostMenu(): MenuHost | null {
  const host = useHost()
  return useMemo(
    () =>
      host && {
        publish: menus => host.setChrome({ menus }),
        onSelect: listener => host.onCommand('menu', listener),
      },
    [host],
  )
}

/**
 * The host's welcome for this app, to show in place of its own default welcome, and `run` for its action when that
 * is a command (a link's action opens as any link). Null when not hosted, or while the host says none.
 */
export function useHostWelcome(): { readonly welcome: HostWelcome; readonly run: () => void } | null {
  const host = useHost()
  const [welcome, setWelcome] = useState<HostWelcome | null>(() => host?.welcome() ?? null)
  useEffect(() => {
    setWelcome(host?.welcome() ?? null)
    return host?.onWelcome(setWelcome)
  }, [host])
  return useMemo(() => (host && welcome ? { welcome, run: () => host.runWelcomeAction() } : null), [host, welcome])
}

/**
 * Hears `publisher`'s broadcasts on `topic` while mounted, if the host granted it, starting with the
 * last one. `publisher` is an app's id, or `'primary'`. Does nothing when not hosted.
 */
export function useHostBroadcast<T = unknown>(publisher: Publisher, topic: string, handler: (broadcast: Broadcast<T>) => void): void {
  const host = useHost()
  const latest = useRef(handler)
  latest.current = handler
  useEffect(() => host?.subscribe<T>(publisher, topic, broadcast => latest.current(broadcast)), [host, publisher, topic])
}

/** Per connection, how many `usePublishTheme`s are mounted, and who to tell when that changes. */
const themeOwners = new WeakMap<HostClient, { count: number; readonly changed: Set<() => void> }>()
const ownersOf = (host: HostClient) => {
  let owners = themeOwners.get(host)
  if (!owners) themeOwners.set(host, (owners = { count: 0, changed: new Set() }))
  return owners
}

/** Sends `theme` when it is set and differs from what this hook last sent. The one path a theme takes. */
function useThemeSender(host: HostClient | null, theme: DeskTheme | null): void {
  const key = theme ? JSON.stringify(theme) : ''
  const latest = useRef(theme)
  latest.current = theme
  useEffect(() => {
    if (host && latest.current) host.publish(THEME_TOPIC, latest.current)
  }, [host, key])
}

/**
 * Publishes this app's theme to the host, again whenever it changes: for a primary whose theme for the
 * others is not the one it wears. While mounted, it is published instead of `appliedTheme`. The host
 * passes it on only from the primary. Does nothing when not hosted; while `theme` is null it publishes
 * nothing, and holds back `appliedTheme` too.
 */
export function usePublishTheme(theme: DeskTheme | null): void {
  const host = useHost()
  useEffect(() => {
    if (!host) return
    const owners = ownersOf(host)
    owners.count++
    owners.changed.forEach(tell => tell())
    return () => {
      owners.count--
      owners.changed.forEach(tell => tell())
    }
  }, [host])
  useThemeSender(host, theme)
}

/**
 * The primary's default: the theme it wears, at once and on every change of scheme, look or tokens,
 * unless `enabled` is false or a `usePublishTheme` publishes another. An app that isn't the primary
 * (the host says, through `role`) publishes nothing, so the host has nothing to refuse.
 */
export function usePublishAppliedTheme(enabled: boolean): void {
  const host = useHost()
  const [theme, setTheme] = useState<DeskTheme | null>(null)
  useEffect(() => {
    if (!host || !enabled || typeof document === 'undefined') return
    const owners = ownersOf(host)
    let primary = false
    const read = () => setTheme(primary && owners.count === 0 ? appliedTheme() : null)
    const stopRole = host.onRole(is => {
      primary = is
      read()
    })
    owners.changed.add(read)
    // Every way the worn theme changes ends on the root: the scheme and look as attributes, tokens in
    // its style or a class, and a host's or the app's applyTheme says so with desk-themechange.
    const observer = new MutationObserver(read)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-look', 'style', 'class'] })
    document.addEventListener(THEME_CHANGE, read)
    return () => {
      stopRole()
      owners.changed.delete(read)
      observer.disconnect()
      document.removeEventListener(THEME_CHANGE, read)
      setTheme(null)
    }
  }, [host, enabled])
  useThemeSender(host, theme)
}
