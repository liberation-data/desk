import { useEffect } from 'react'
import type { RefObject } from 'react'
import { addCommandHandler, attachedSheet } from '../core/commands.js'
import type { CommandId } from '../core/commands.js'
import { focusedId } from '../core/desk.js'
import { warnOnce } from '../core/location.js'
import { parseShortcut } from '../core/shortcuts.js'
import type { Desk } from '../core/desk.js'
import type { HostMenuItem } from '../core/hosted.js'
import { checkChrome } from '../host/checkChrome.js'
import type { WindowId } from '../core/types.js'
import type { Menu, MenuItem } from './MenuBar.js'
import { addWindowMenus } from './windowMenus.js'

/*
 * MENUS FROM AN EMBEDDED APP.
 *
 * An app in an `AppFrame` sends its menus as hosted mode's apps do, as data in a `chrome` message, and
 * hears what was chosen as a `command`. It is somebody else's page, so its menus get the check a host
 * gives any app's chrome (`checkChrome`): a bad menu or item is dropped and the rest kept. The frame then
 * turns them into the page's own menus, for the window it is in, so they join the bar while that window is
 * in front. Each item becomes a command of its own, named for this frame, so a shortcut works through the
 * bar like any other and a choice goes back only to the frame that sent it.
 */

/** The most menus one frame adds to the bar: room for a menu or two, not a bar of its own. */
const MAX_MENUS = 4

/** One item the frame turned into a command, and the app's own id for it. */
export interface FrameItem {
  readonly command: CommandId
  readonly id: string
  readonly enabled: boolean
}

/**
 * Whether an embedded app may bind this shortcut: only with ⌘/Ctrl, Super or ⌥ held, or a function key. A bare
 * letter, Enter, Escape or an arrow belongs to whatever has focus, and a page in a frame must not take it
 * from the rest of the desk. Read as `matchesShortcut` reads it, so a modifier it ignores (`meta+k`) does not count.
 */
const framesMayBind = (shortcut: string) => {
  const s = parseShortcut(shortcut)
  return s.mod || s.ctrl || s.super || s.alt || /^f([1-9]|1\d|2[0-4])$/.test(s.key)
}

const converted = (row: HostMenuItem, command: CommandId, menu: string): MenuItem[] => {
  if (row.type === 'separator') return [{ type: 'separator' }]
  if (row.label === undefined) return []
  if (row.type === 'header') return [{ type: 'header', label: row.label }]
  let { shortcut } = row
  if (shortcut !== undefined && !framesMayBind(shortcut)) {
    warnOnce(`desk: "${row.label}" in the ${menu} menu asks for ${shortcut}, which has no modifier. An embedded app's shortcut needs one, so it keeps its label without the key.`)
    shortcut = undefined
  }
  return [{ type: 'command', label: row.label, command, ...(row.detail === undefined ? {} : { detail: row.detail }), ...(shortcut === undefined ? {} : { shortcut }), ...(row.checked === undefined ? {} : { checked: row.checked }) }]
}

/**
 * An app's menus as the page's own, after `checkChrome`, its commands named `prefix`:menu index:row index, and what
 * each stands for. Items without an id or label are left out, and menus past the first few. Null when
 * there is nothing.
 */
export function frameMenus(raw: unknown, prefix: string): { readonly menus: Menu[]; readonly items: FrameItem[] } | null {
  const checked = checkChrome({ menus: raw, dock: [], settings: [], about: null }, location.origin)
  if (!checked.ok) return null
  const items: FrameItem[] = []
  // Named by place, not by the app's ids, which may repeat or run into each other ("a:b" + "c", "a" + "b:c").
  const menus = checked.chrome.menus.slice(0, MAX_MENUS).map((menu, m) => ({
    id: `${prefix}/${m}`,
    label: menu.label,
    items: menu.items.flatMap((row, r) => {
      if (row.type === 'item' && row.id === undefined) return []
      const command = `${prefix}:${m}:${r}`
      const made = converted(row, command, menu.label)
      if (row.type === 'item' && made.length) items.push({ command, id: row.id as string, enabled: row.enabled !== false })
      return made
    }),
  }))
  return menus.length ? { menus, items } : null
}

/**
 * While the frame has menus and its window is in front, they join the bar, and choosing an item, or
 * pressing its shortcut, calls `choose` with the app's own id for it.
 */
export function useFrameMenus(
  desk: Desk,
  window: WindowId | null,
  menus: { readonly menus: Menu[]; readonly items: FrameItem[] } | null,
  choose: (id: string) => void,
  frame: RefObject<Element | null>,
): void {
  useEffect(() => {
    if (!menus || window === null) return undefined
    // In front and not under a sheet: its items are its window's commands, though answered at the document. A frame in
    // the sheet itself is the sheet's own, and stays on (desk#526).
    const front = () => focusedId(desk.getState()) === window && attachedSheet(frame.current) === null
    const stops = menus.items.map(item => addCommandHandler(document, item.command, () => choose(item.id), { enabled: () => item.enabled && front() }))
    stops.push(addWindowMenus(desk, window, menus.menus))
    return () => stops.forEach(stop => stop())
    // choose is read fresh by the caller through a ref; the menus are what change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desk, window, menus])
}
