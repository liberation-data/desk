import { createContext, useContext, useEffect, useMemo, useRef } from 'react'
import { THEME_TOPIC } from '../core/hosted.js'
import type { Broadcast, HostClient, Publisher } from '../core/hosted.js'
import type { DeskTheme } from '../core/theme.js'
import type { MenuHost } from './hostMenu.js'

/*
 * An app in hosted mode has its host in context: `MenuBar` and `Dock` find it there and send their
 * contents to the host instead of drawing them, and the app's own code reaches it through `useHost`
 * to publish and listen. Outside a host the context is empty and nothing changes.
 *
 * The client connects in an effect, so for the first render an app knows it is hosted before it has
 * a client: `client` is null then, and the chrome draws nothing rather than flash its own.
 */

export const HostContext = createContext<{ readonly client: HostClient | null } | null>(null)

/** Whether this app runs in a host, connected yet or not. */
export const useHosted = (): boolean => useContext(HostContext) !== null

/** The host this app runs in, or null when it runs on its own (or has not connected yet). */
export const useHost = (): HostClient | null => useContext(HostContext)?.client ?? null

/**
 * The host's menu bar as a `MenuHost`, for a `MenuBar` in hosted mode; null until connected. Shortcuts
 * are shared as with any host's menu bar: the host gives those with `mod` a key and sends the item
 * back, as a native menu's key equivalents do whichever app has focus, and the app binds the rest.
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
 * Hears `publisher`'s broadcasts on `topic` while mounted, starting with the last one. `publisher` is
 * an app's id, or `'primary'`. Does nothing when not hosted.
 */
export function useHostBroadcast<T = unknown>(publisher: Publisher, topic: string, handler: (broadcast: Broadcast<T>) => void): void {
  const host = useHost()
  const latest = useRef(handler)
  latest.current = handler
  useEffect(() => host?.subscribe<T>(publisher, topic, broadcast => latest.current(broadcast)), [host, publisher, topic])
}

/**
 * Publishes this app's theme to the host, again whenever it changes: what the primary does so that
 * every other app wears its look. The host passes it on only from the primary. Does nothing when not
 * hosted, or while `theme` is null.
 */
export function usePublishTheme(theme: DeskTheme | null): void {
  const host = useHost()
  const key = theme ? JSON.stringify(theme) : ''
  const latest = useRef(theme)
  latest.current = theme
  useEffect(() => {
    if (host && latest.current) host.publish(THEME_TOPIC, latest.current)
  }, [host, key])
}
