import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { attachedSheet, deskWindow, subscribeSheets } from '../core/commands.js'
import { focusedId } from '../core/desk.js'
import type { Desk } from '../core/desk.js'
import type { WindowId } from '../core/types.js'
import { parseShortcut, isApplePlatform } from '../core/shortcuts.js'
import { warnOnce } from '../core/location.js'
import { DESK_SHORTCUTS, mapMenuItems } from './app.js'
import { useOptionalDesk, useWindowId } from './context.js'
import type { Menu, MenuItem } from './MenuBar.js'

/*
 * MENUS FROM THE WINDOW IN FRONT. As on a Mac, the bar follows what is in front: a window's menus join it
 * while the window has focus, after the app's own and before Window and Help, in the drawn bar or a host's.
 * A window's item never takes a shortcut the app or Desk uses: it keeps its label, loses the key, and the
 * clash is said once on the console.
 */

interface Registry {
  readonly sources: Set<{ readonly window: WindowId; readonly menus: readonly Menu[] }>
  readonly listeners: Set<() => void>
  version: number
}

const registries = new WeakMap<Desk, Registry>()
const registryOf = (desk: Desk): Registry => {
  let registry = registries.get(desk)
  if (!registry) registries.set(desk, (registry = { sources: new Set(), listeners: new Set(), version: 0 }))
  return registry
}
const changed = (registry: Registry) => {
  registry.version++
  registry.listeners.forEach(listener => listener())
}

/** Adds `menus` to the bar while `window` is in front, each id prefixed with the window's. Returns a remover. */
export function addWindowMenus(desk: Desk, window: WindowId, menus: readonly Menu[]): () => void {
  const registry = registryOf(desk)
  const source = { window, menus: menus.map(menu => ({ ...menu, id: `${window}/${menu.id}` })) }
  registry.sources.add(source)
  changed(registry)
  return () => {
    if (registry.sources.delete(source)) changed(registry)
  }
}

/**
 * Menus this window adds to the bar while it has focus. Call it inside a window's content (outside one it
 * does nothing), with a stable array (`useMemo`).
 */
export function useWindowMenus(menus: readonly Menu[]): void {
  const desk = useOptionalDesk()
  const window = useWindowId()
  useEffect(() => (desk && window !== null && menus.length ? addWindowMenus(desk, window, menus) : undefined), [desk, window, menus])
}

/** The menus the window in front has added; none when nothing has focus. */
export function useFrontMenus(desk: Desk): readonly Menu[] {
  const registry = registryOf(desk)
  const subscribe = (listener: () => void) => {
    registry.listeners.add(listener)
    const stop = desk.subscribe(listener)
    return () => {
      registry.listeners.delete(listener)
      stop()
    }
  }
  // Each with a server snapshot too, the same as the client's, so a MenuBar renders on a server.
  const front = focusedId(useSyncExternalStore(desk.subscribe, desk.getState, desk.getState))
  const read = () => registry.version
  const version = useSyncExternalStore(subscribe, read, read)
  /*
   * A window's actions run their own function, not along the chain a sheet stops: so while a sheet covers the window
   * in front, its menus come out with every action off, as its commands are, in either bar and from their keys. Decided
   * here, once, for all of them (desk#526).
   */
  const covered = () => front !== null && attachedSheet(deskWindow(desk, front)) !== null
  const under = useSyncExternalStore(subscribeSheets, covered, () => false)
  return useMemo(() => {
    const menus = [...registry.sources].filter(s => s.window === front).flatMap(s => s.menus)
    return under ? menus.map(menu => mapMenuItems(menu, items => items.map(item => (item.type === 'action' ? { ...item, disabled: true } : item)))) : menus
  }, [registry, front, version, under])
}

/**
 * The keys a shortcut stands for, as `matchesShortcut` reads it here: `MOD+E`, and `ctrl+e` off a Mac, are `mod+e`;
 * `super+e` is `mod+e` on a Mac, and a key of its own elsewhere.
 */
const keysOf = (shortcut: string) => {
  const s = parseShortcut(shortcut)
  const apple = isApplePlatform()
  return [s.key, s.shift, s.alt, Boolean(s.super) || (apple && s.mod), s.ctrl || (!apple && s.mod)].join('|')
}

const shortcutsOf = (menus: readonly Menu[]) =>
  new Set([
    ...Object.keys(DESK_SHORTCUTS),
    ...menus.flatMap(m => (typeof m.items === 'function' ? m.items() : m.items)).flatMap(i => ('shortcut' in i && i.shortcut ? [i.shortcut] : [])),
  ].map(keysOf))

/**
 * The app's menus with the front window's joined in, before the ones with ids `window` and `help` (or at
 * the end). A front item asking for a shortcut the app's menus, its `status` menus or Desk use loses it.
 * Function items stay so.
 */
export function joinFrontMenus(own: readonly Menu[], front: readonly Menu[], status: readonly Menu[] = []): readonly Menu[] {
  if (front.length === 0) return own
  const yielding = (menu: Menu, items: readonly MenuItem[]) => {
    const taken = shortcutsOf([...own, ...status])
    return items.map(item => {
      if (!('shortcut' in item) || !item.shortcut || !taken.has(keysOf(item.shortcut))) return item
      warnOnce(`desk: "${item.label}" in the ${menu.label} menu asks for ${item.shortcut}, which the app uses. The app's keeps it.`)
      const { shortcut: _taken, ...rest } = item
      return rest as MenuItem
    })
  }
  const joined = front.map(menu => mapMenuItems(menu, items => yielding(menu, items)))
  const at = own.findIndex(menu => menu.id === 'window' || menu.id === 'help')
  return at < 0 ? [...own, ...joined] : [...own.slice(0, at), ...joined, ...own.slice(at)]
}
