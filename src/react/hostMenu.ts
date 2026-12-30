import type { CommandId } from '../core/commands.js'
import type { HostMenu, HostMenuItem } from '../core/hosted.js'
import { parseShortcut } from '../core/shortcuts.js'
import type { Menu, MenuItem } from './MenuBar.js'

export type { HostMenu, HostMenuItem }

/*
 * A MENU BAR SOMEBODY ELSE DRAWS.
 *
 * Hosted in a native shell (Electron, Tauri, a webview), an app's menus belong in the system's
 * menu bar rather than in a strip along the top of the page. The host cannot run the page's
 * functions, so the menus cross as plain data: what each row says and whether it can be chosen,
 * under an id. When someone picks a row the host sends the id back, and the page runs the item.
 */

/** What a native shell provides so a `MenuBar` can live in its menu bar. */
export interface MenuHost {
  /** Replaces every menu the page published before. An empty list takes them all away. */
  publish(menus: readonly HostMenu[]): void
  /** Calls the listener with an item's id when someone picks it; returns an unsubscribe. */
  onSelect(listener: (id: string) => void): () => void
  /**
   * Whether the host gives this shortcut a key of its own, so the page must not bind it too, or it
   * would fire twice. Without it, the host owns every shortcut with `mod` (or `super`) in it, the ones a native
   * menu bar's key equivalents carry; the page keeps binding the rest, like `alt+]`. An action's shortcut crosses
   * `showOnly`, so the page binds it, `mod` or not, unless this is given and says the host owns it.
   */
  ownsShortcut?(shortcut: string): boolean
}

/** The menus as plain data, and the item each id runs when it is chosen. */
export interface HostMenuModel {
  readonly model: readonly HostMenu[]
  readonly run: ReadonlyMap<string, MenuItem>
  /** Each item's menu id, by item id: where a chosen item is found again once what was typed is in the form. */
  readonly menuOf?: ReadonlyMap<string, string>
}

/**
 * True when a native menu bar would give this shortcut a key: it has `mod` in it, or `super`, which a native bar
 * maps to its Super key (⌘ on a Mac, as `mod`), so the page must not bind it too.
 */
export const hasModKey = (shortcut: string): boolean => {
  const s = parseShortcut(shortcut)
  return s.mod || Boolean(s.super)
}

/** A menu item's flag as it stands now: read when it is a function. */
export const readFlag = (flag: boolean | (() => boolean) | undefined) => (typeof flag === 'function' ? flag() : flag)

function itemModel(item: MenuItem, id: string, canPerform: (command: CommandId) => boolean): HostMenuItem {
  switch (item.type) {
    case 'separator':
      return { type: 'separator' }
    case 'header':
      return { type: 'header', label: item.label }
    case 'command':
    case 'action': {
      const checked = readFlag(item.checked)
      return {
        type: 'item',
        id,
        label: item.label,
        ...(item.detail === undefined ? {} : { detail: item.detail }),
        ...(item.shortcut === undefined ? {} : { shortcut: item.shortcut }),
        ...(item.shortcut !== undefined && item.type === 'action' ? { showOnly: true } : {}),
        enabled: item.type === 'command' ? canPerform(item.command) : !readFlag(item.disabled),
        ...(checked === undefined ? {} : { checked }),
      }
    }
  }
}

// An item's id: its menu's id, its place in the menu and its label (see `hostMenuModel`).
const itemId = (menu: Menu, index: number, item: MenuItem): string =>
  `${menu.id}:${index}:${item.type === 'command' || item.type === 'action' ? item.label : ''}`

/**
 * Turns menus into what a host can draw, as they stand now: items given as a function are read,
 * and each command asks `canPerform` whether anything would handle it. An item's id is its menu's
 * id, its place in the menu and its label, so the same menus always give the same ids, and an id
 * from before a menu changed (a window list that moved, a label that toggled) matches nothing.
 * @param menus the bar's menus, in order.
 * @param status the bar's status menus, marked `status` in the model.
 */
export function hostMenuModel(
  menus: readonly Menu[],
  status: readonly Menu[],
  canPerform: (command: CommandId) => boolean,
): HostMenuModel {
  const resolved = [...menus.map(menu => ({ menu, status: false })), ...status.map(menu => ({ menu, status: true }))].map(
    ({ menu, status: isStatus }) => ({ menu, isStatus, items: typeof menu.items === 'function' ? menu.items() : menu.items }),
  )
  const model = resolved.map(({ menu, isStatus, items }) => ({
    id: menu.id,
    label: menu.label,
    ...(menu.emphasis === true ? { primary: true } : {}),
    ...(isStatus ? { status: true } : {}),
    ...(menu.icon === undefined ? {} : { icon: menu.icon }),
    ...(menu.badge === undefined ? {} : { badge: menu.badge }),
    items: items.map((item, index) => itemModel(item, itemId(menu, index, item), canPerform)),
  }))
  const run = new Map(
    resolved.flatMap(({ menu, items }) =>
      items.flatMap((item, index): [string, MenuItem][] =>
        item.type === 'command' || item.type === 'action' ? [[itemId(menu, index, item), item]] : [],
      ),
    ),
  )
  const menuOf = new Map(resolved.flatMap(({ menu, items }) => items.map((item, index): [string, string] => [itemId(menu, index, item), menu.id])))
  return { model, run, menuOf }
}

/** True when two models would draw the same menus, so a publish can be skipped. */
export const sameHostModel = (a: readonly HostMenu[], b: readonly HostMenu[]): boolean => JSON.stringify(a) === JSON.stringify(b)
