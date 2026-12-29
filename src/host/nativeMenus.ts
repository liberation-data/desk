import type { HostMenu, HostMenuItem } from '../core/hosted.js'
import { parseShortcut } from '../core/shortcuts.js'

/*
 * AN ELECTRON APP'S NATIVE MENUS.
 *
 * A Desk app in an Electron window on a Mac publishes its menus through a `MenuHost` as plain data (`HostMenu`), and
 * the system's menu bar draws them. Off a Mac the page draws Desk's own bar and the app has none, so the keys the
 * native bar's roles answered (Quit, Full Screen, the developer tools) are answered by the main process instead.
 * Every Electron app built on Desk had its own copy of the code between the two; this is that code, once.
 *
 * It imports no Electron, so a test drives it as a pure function: it returns Electron menu templates and says which
 * key a press was, and the app's main process calls Electron with them (`Menu.buildFromTemplate`,
 * `Menu.setApplicationMenu`). The Electron objects it reads are typed by the little it uses of each, as the
 * workspaces host's views are, so an Electron `BrowserWindow` or `Input` fits as it is.
 *
 * The preload that lends the page its `MenuHost` is not here: a sandboxed preload can `require` only Electron, so it
 * can't load this entry. README "An Electron app's native menus" says what it does.
 *
 * What differs between apps is an option of `createNativeMenus`: the menus that act on the selection, the items that
 * open a file chooser, whether the app has Reload, and whether it has Electron's zoom.
 */

/** The roles the bar uses, by Electron's names. */
export type NativeRole =
  | 'about'
  | 'services'
  | 'hide'
  | 'hideOthers'
  | 'unhide'
  | 'quit'
  | 'undo'
  | 'redo'
  | 'cut'
  | 'copy'
  | 'paste'
  | 'pasteAndMatchStyle'
  | 'delete'
  | 'selectAll'
  | 'reload'
  | 'forceReload'
  | 'toggleDevTools'
  | 'resetZoom'
  | 'zoomIn'
  | 'zoomOut'
  | 'togglefullscreen'
  | 'minimize'
  | 'zoom'
  | 'front'
  | 'window'
  | 'help'

/** One entry of an Electron menu template, as this module makes them: what `Menu.buildFromTemplate` takes. */
export interface NativeMenuItem {
  label?: string
  sublabel?: string
  role?: NativeRole
  type?: 'normal' | 'separator' | 'checkbox' | 'submenu'
  enabled?: boolean
  checked?: boolean
  accelerator?: string
  /** False for a key the page answers itself: Electron shows it and, off a Mac, binds nothing. */
  registerAccelerator?: boolean
  /** Electron passes the menu item, whose `checked` it has already flipped for a checkbox. */
  click?: (menuItem?: { checked: boolean }) => void
  submenu?: NativeMenuItem[]
}

/** A key press as Electron's `before-input-event` gives it: the part of its `Input` read here. */
export interface NativeKeyInput {
  readonly type: string
  readonly key?: string
  readonly code?: string
  readonly control?: boolean
  readonly shift?: boolean
  readonly alt?: boolean
  readonly meta?: boolean
}

/** What a key press off a Mac does, which the native bar's role of that name did on a Mac. */
export type NativeKeyAction = 'quit' | 'toggleDevTools' | 'togglefullscreen' | 'reload' | 'forceReload' | 'resetZoom' | 'zoomIn' | 'zoomOut'

/** The part of an Electron `BrowserWindow` a key's action uses. */
export interface NativeKeyWindow {
  readonly webContents: {
    toggleDevTools(): void
    reload(): void
    reloadIgnoringCache(): void
    getZoomLevel(): number
    setZoomLevel(level: number): void
  }
  isFullScreen(): boolean
  setFullScreen(flag: boolean): void
}

/** An item that opens a file chooser, by its menu's id and its label: `{ menu: 'file', label: 'Attach files…' }`. */
export interface NativeChooserItem {
  readonly menu: string
  readonly label: string
}

export interface NativeMenusOptions {
  /** `process.platform`. Only `'darwin'` has a native bar; on any other the page draws Desk's. */
  readonly platform: string
  /** The app's name, which its menu (the first, bold one) has. */
  readonly name: string
  /**
   * The labels of menus whose items act on what is selected (Mail's `Message`): while a text field has focus they lose
   * their keys, which would otherwise reach the bar and act on the selection while the person types. None by default.
   */
  readonly actsOnSelection?: readonly string[]
  /**
   * The labels of items in those menus that act on the thing in front instead, and keep their keys in a field (Mail's
   * `Send`, which sends the message being written), unless the field uses the key. None by default.
   */
  readonly actsOnTheWindow?: readonly string[]
  /**
   * Items that open a file chooser. A page may open one only from what the person has just done in it, which a choice
   * in the system's bar isn't, so for these the app tells the page they did (`opensChooser`). None by default.
   */
  readonly choosers?: readonly NativeChooserItem[]
  /**
   * View's Reload and Force Reload, ⌘R and ⇧⌘R (Ctrl+R and Ctrl+Shift+R off a Mac). True by default; false for an app
   * whose page has those keys (Mail's Reply and Reply all).
   */
  readonly reload?: boolean
  /**
   * Electron's zoom in View, ⌘0, ⌘= and ⌘- (Ctrl off a Mac). False by default: those are Desk's text size keys, which
   * every Desk app binds unless its `DeskProvider` has `textSizeKeys={false}`.
   */
  readonly zoomRoles?: boolean
}

/** What the bar is built from, each time the page publishes. */
export interface NativeMenuBarInput {
  /** The page's menus, as its `MenuHost` published them; none while the page loads. Status menus are left out. */
  readonly menus: readonly HostMenu[]
  /** Makes a page menu's items a template: `nativeMenuItems` with the app's choose and sublabels. */
  readonly items: (items: readonly HostMenuItem[]) => NativeMenuItem[]
  /** The app menu's Open log file; no such item without it. */
  readonly showLog?: () => void
  /** Focus is in a text field (the preload says), whose keys the bar then leaves to it. */
  readonly inTextField?: boolean
}

/** One app's native menus: the bar's template and its keys off a Mac, by its options. */
export interface NativeMenus {
  /** The Mac's menu bar as an Electron template; null on any other platform, where the page draws Desk's. */
  template(input: NativeMenuBarInput): NativeMenuItem[] | null
  /** Whether choosing this item (by its id) opens a file chooser: one of `choosers`. */
  opensChooser(id: string): boolean
  /** Which of the native bar's roles a key press off a Mac was, for the app to do; null for any other, the page's. */
  offMacKey(input: NativeKeyInput | null | undefined): NativeKeyAction | null
  /** Does what `offMacKey` said a key was, to [win]; quit() quits the app. */
  runKey(win: NativeKeyWindow, action: NativeKeyAction, quit: () => void): void
}

/** Whether this Mac shows a menu item's sublabel: Electron draws one only from macOS 14.4. */
export function showsSublabels(platform: string, systemVersion: string): boolean {
  if (platform !== 'darwin') return false
  const [major = 0, minor = 0] = String(systemVersion).split('.').map(Number)
  return major > 14 || (major === 14 && minor >= 4)
}

/** Electron takes a single & in a label for the key that opens it, and drops it: a folder named R&D keeps its &. */
const plain = (label: unknown): string => String(label).replaceAll('&', '&&')

/**
 * Each item nativeMenuItems made, by the page's own label: what it is named, whatever its detail and its & make of the
 * label drawn. What a page item is matched by, against a role (matchRole) or an option (actsOnTheWindow).
 */
const pageNames = new WeakMap<NativeMenuItem, string>()

/** A page item's name: its page label where nativeMenuItems made it, else its label as drawn, a doubled & read as one. */
const nameOf = (item: NativeMenuItem): string => pageNames.get(item) ?? String(item.label ?? '').replaceAll('&&', '&')

/** Electron's names for keys `parseShortcut` reads otherwise; any other single character is itself, a letter upper-cased. */
const KEYS: Readonly<Record<string, string>> = {
  arrowup: 'Up', arrowdown: 'Down', arrowleft: 'Left', arrowright: 'Right', backspace: 'Backspace', delete: 'Delete',
  escape: 'Escape', enter: 'Return', tab: 'Tab', ' ': 'Space', '+': 'Plus', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown',
}

/**
 * A Desk shortcut ('mod+shift+v', 'mod+alt+arrowright') as an Electron accelerator ('CmdOrCtrl+Shift+V',
 * 'CmdOrCtrl+Alt+Right'), read by `parseShortcut` as Desk's own menus read it; undefined for a key Electron has no
 * name for (any outside ASCII: accelerator_util.cc refuses them), which then gets none rather than a wrong one.
 */
export function shortcutAccelerator(shortcut: string): string | undefined {
  const text = String(shortcut)
  // 'mod++' is mod and the + key, which parseShortcut, splitting at each +, reads as no key.
  const plus = /(^|\+)\+$/.test(text)
  const s = parseShortcut(plus ? text.slice(0, -1) : text)
  const key = plus ? '+' : s.key
  const name = KEYS[key] ?? (/^f([1-9]|1[0-9]|2[0-4])$/.test(key) || /^[!-~]$/.test(key) ? key.toUpperCase() : undefined)
  if (!name) return undefined
  const mods = [s.mod || s.super ? 'CmdOrCtrl' : '', s.ctrl ? 'Ctrl' : '', s.alt ? 'Alt' : '', s.shift ? 'Shift' : '']
  return [...mods.filter(Boolean), name].join('+')
}

/**
 * The page's items as an Electron menu template. An item's detail goes under its label where the Mac shows a sublabel
 * (`showsSublabels`), and after it where it doesn't. Its shortcut is its accelerator: Desk leaves keys with ⌘ to the
 * host (`MenuHost`), so the native bar is what answers them. An action's (`showOnly`) is the page's to answer: Desk
 * binds it, and takes the key. It is marked `registerAccelerator: false`, which Electron honours only on Linux and
 * Windows: on a Mac it is a key equivalent all the same, but the bar comes after the page, so it answers only a key the
 * page has left. A header is a label nothing chooses. choose(id) is told the id of the item chosen.
 */
export function nativeMenuItems(items: readonly HostMenuItem[], choose: (id: string) => void, { sublabels = true }: { readonly sublabels?: boolean } = {}): NativeMenuItem[] {
  return items.map((item): NativeMenuItem => {
    if (item.type === 'separator') return { type: 'separator' }
    if (item.type === 'header') return { label: plain(item.label ?? ''), enabled: false }
    const detail = item.detail ? String(item.detail) : ''
    const key = item.shortcut ? shortcutAccelerator(item.shortcut) : undefined
    const checked = item.checked
    const native: NativeMenuItem = {
      label: plain(detail && !sublabels ? `${String(item.label)} (${detail})` : item.label),
      enabled: item.enabled !== false,
      ...(typeof checked === 'boolean' ? { type: 'checkbox' as const, checked } : {}),
      ...(key ? { accelerator: key, ...(item.showOnly ? { registerAccelerator: false } : {}) } : {}),
      ...(detail && sublabels ? { sublabel: detail } : {}),
      // Electron flips a checkbox's tick before calling this; put back what the page says, which draws the menu again
      // only if choosing it changed anything.
      click: (menuItem) => {
        if (menuItem && typeof checked === 'boolean') menuItem.checked = checked
        choose(String(item.id))
      },
    }
    pageNames.set(native, String(item.label))
    return native
  })
}

/**
 * The keys and names Electron gives the roles this bar uses, on a Mac (Electron's menu-item-roles): what a page item
 * is matched against, to stand in a role's place, and what keeps the bar's keys apart.
 */
export const NATIVE_ROLES: Readonly<Partial<Record<NativeRole, { readonly label: string; readonly accelerator?: string; readonly aliases?: readonly string[] }>>> = {
  undo: { label: 'Undo', accelerator: 'CmdOrCtrl+Z' },
  redo: { label: 'Redo', accelerator: 'Shift+CmdOrCtrl+Z' },
  cut: { label: 'Cut', accelerator: 'CmdOrCtrl+X' },
  copy: { label: 'Copy', accelerator: 'CmdOrCtrl+C' },
  paste: { label: 'Paste', accelerator: 'CmdOrCtrl+V' },
  pasteAndMatchStyle: { label: 'Paste and Match Style', accelerator: 'Shift+Alt+CmdOrCtrl+V' },
  delete: { label: 'Delete' },
  selectAll: { label: 'Select All', accelerator: 'CmdOrCtrl+A' },
  reload: { label: 'Reload', accelerator: 'CmdOrCtrl+R' },
  forceReload: { label: 'Force Reload', accelerator: 'Shift+CmdOrCtrl+R' },
  toggleDevTools: { label: 'Toggle Developer Tools', accelerator: 'Alt+CmdOrCtrl+I' },
  resetZoom: { label: 'Actual Size', accelerator: 'CmdOrCtrl+0' },
  zoomIn: { label: 'Zoom In', accelerator: 'CmdOrCtrl+Plus' },
  zoomOut: { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-' },
  togglefullscreen: { label: 'Toggle Full Screen', accelerator: 'Ctrl+CmdOrCtrl+F' },
  hide: { label: 'Hide', accelerator: 'CmdOrCtrl+H' },
  hideOthers: { label: 'Hide Others', accelerator: 'Alt+CmdOrCtrl+H' },
  quit: { label: 'Quit', accelerator: 'CmdOrCtrl+Q' },
  minimize: { label: 'Minimize', accelerator: 'CmdOrCtrl+M' },
  // Desk names it Maximize in a look other than the Mac's.
  zoom: { label: 'Zoom', aliases: ['Maximize'] },
}

const MOD_NAMES: Readonly<Record<string, string>> = { cmdorctrl: 'cmd', commandorcontrol: 'cmd', command: 'cmd', super: 'cmd', meta: 'cmd', control: 'ctrl', option: 'alt' }

/** An accelerator as one key to compare by, on a Mac: 'Shift+Alt+CmdOrCtrl+V' and 'Command+Option+Shift+v' are one. */
function keyName(acc: string | undefined): string | null {
  if (!acc) return null
  const parts = String(acc).split('+')
  const key = (parts.pop() ?? '').toUpperCase()
  const mods = parts.map((m) => MOD_NAMES[m.toLowerCase()] ?? m.toLowerCase())
  return [...new Set(mods)].sort().concat(key === '=' ? 'PLUS' : key).join('+')
}

/** An item's key as keyName gives it, a role's included, or null. */
const itemKey = (item: NativeMenuItem): string | null => keyName(item.accelerator ?? (item.role ? NATIVE_ROLES[item.role]?.accelerator : undefined))

/** An item without its key, the same item still: it keeps its name. */
function withoutKey(item: NativeMenuItem): NativeMenuItem {
  const { accelerator: _, registerAccelerator: __, ...keyless } = item
  const name = pageNames.get(item)
  if (name !== undefined) pageNames.set(keyless, name)
  return keyless
}

/*
 * Focus in a text field: Electron gives the page each key first and the menu only one it leaves unhandled (Chromium's
 * RenderWidgetHostViewCocoa performKeyEquivalent: sends ⌘ keys to the page; Electron's PlatformHandleKeyboardEvent,
 * electron_api_web_contents_mac.mm, hands what comes back unhandled to the main menu's performKeyEquivalent). So a key
 * the field doesn't take (⌃⌘A, ⇧⌘L) reaches the bar and acts on what is selected while the person types, and on a Mac
 * Blink binds no ⌘A, ⌘Z, ⌘X/C/V (editing_behavior.cc): the field has those only through the Edit menu's roles. While a
 * field has focus, then, the menus that act on the selection lose their keys, every page item loses a key a field
 * uses, and no page item on such a key stands in for an editing role (merge), which has its place back; the rest stay
 * shown, enabled, to click.
 */
const EDITING_KEYS = new Set(['BACKSPACE', 'DELETE', 'LEFT', 'RIGHT', 'UP', 'DOWN', 'HOME', 'END', 'PAGEUP', 'PAGEDOWN', 'RETURN', 'ENTER', 'TAB', 'SPACE'])

/** Whether a text field uses this key: any without ⌘ (typing, ⌥ and ⌃ editing), ⌘ with an editing key, ⌘A/X/C/V, ⌘Z, ⇧⌘Z. */
function typingKey(acc: string | undefined): boolean {
  const parts = keyName(acc)?.split('+')
  if (!parts) return false
  const key = parts.pop() ?? ''
  if (!parts.includes('cmd')) return true
  const others = parts.filter((m) => m !== 'cmd' && m !== 'shift')
  const shift = parts.includes('shift')
  // ⇧ with an editing key extends the selection; ⇧⌘Z is Redo, while ⇧⌘V is no field's.
  return !others.length && (EDITING_KEYS.has(key) || key === 'Z' || (!shift && ['A', 'X', 'C', 'V'].includes(key)))
}

/**
 * ITEM AND ROLE: the one rule for a page item in a menu that has Electron's roles (merge). Null where the item is not the
 * role; else which of the two has the role's place, label, key and click, the other left out of the bar.
 *
 * The same: a page item, which a click makes (a header has none) and no role of its own, with the role's key where
 * both have one, else with the role's name or an alias, by its name (nameOf: its detail and & aside), in any case. So
 * Copy ⇧⌘C is not Copy, and Zoom ⌃⌘Z, or Zoom with its detail after it, is Zoom.
 *
 * The role wins in Window (rolesStay: the page's Minimize and Zoom act on whichever window is in front, a Desk window
 * inside included; the roles on the app's window), while the page can't do it (disabled), in a text field on a key the
 * field uses (typingKey), and over an item with no key while the role has one, which would take its key away. Else
 * the item wins: what the page is doing (an Undo Archive; an editor's Paste and match style) is the page's to answer.
 */
function matchRole(item: NativeMenuItem, role: NativeRole, { inTextField = false, rolesStay = false } = {}): 'item' | 'role' | null {
  const known = NATIVE_ROLES[role]
  if (!known || !item.click || item.role) return null
  const key = keyName(item.accelerator)
  const roleKey = keyName(known.accelerator)
  const name = nameOf(item).toLowerCase()
  const same = key && roleKey ? key === roleKey : [known.label, ...(known.aliases ?? [])].some((n) => n.toLowerCase() === name)
  if (!same) return null
  const roleWins = rolesStay || item.enabled === false || (key ? inTextField && typingKey(item.accelerator) : roleKey !== null)
  return roleWins ? 'role' : 'item'
}

/** A template's items split at its separators, empty groups left out. */
function groups(items: readonly NativeMenuItem[]): NativeMenuItem[][] {
  const out: NativeMenuItem[][] = [[]]
  for (const item of items) {
    if (item.type === 'separator') out.push([])
    else out.at(-1)?.push(item)
  }
  return out.filter((group) => group.length)
}

/** Groups as a template, a separator between each two. */
const joined = (list: readonly NativeMenuItem[][]): NativeMenuItem[] =>
  list.filter((group) => group.length).flatMap((group, i) => (i ? [{ type: 'separator' as const }, ...group] : group))

/**
 * One menu from the app's own (Edit's roles) and the page's menu of the same name, so the bar has one of each. A page
 * item that is a role (the one on its key, where it is two: Delete ⌘A) has the role's place, and it or the role stands
 * there, as matchRole says; the role goes to the focused field, as Electron's roles do. The rest of that item's group
 * follows the last of its roles' places (Paste as quotation after Paste and match style, Arrange after Minimize and
 * Zoom), and a group with no such item goes before the app's items (pageFirst) or after them.
 *
 * In two passes, so that no item changes what another is: first the role each item is, by the item alone, and who
 * stands in each role's place (the first item the page lists that stands in for it, else the role); then the menu.
 */
function merge(own: readonly NativeMenuItem[], page: readonly NativeMenuItem[], { pageFirst = false, ...rule }: { pageFirst?: boolean; inTextField?: boolean; rolesStay?: boolean } = {}): NativeMenuItem[] {
  // The role a page item is, as an index into own: the one on its key before one of its name (Delete ⌘A is Select
  // All); and whether it stands there.
  const roleOf = (item: NativeMenuItem): { readonly at: number; readonly stands: boolean } | null => {
    const key = keyName(item.accelerator)
    const matches = own.map((s) => (s.role ? matchRole(item, s.role, rule) : null))
    const onKey = matches.findIndex((m, i) => m !== null && key !== null && keyName(NATIVE_ROLES[own[i]?.role as NativeRole]?.accelerator) === key)
    const at = onKey >= 0 ? onKey : matches.findIndex((m) => m !== null)
    return at < 0 ? null : { at, stands: matches[at] === 'item' }
  }
  const pageGroups = groups(page).map((group) => group.map((item) => ({ item, role: roleOf(item) })))
  const holders = own.map((): NativeMenuItem | null => null)
  for (const { item, role } of pageGroups.flat()) if (role?.stands && !holders[role.at]) holders[role.at] = item
  // A role's place has its holder, then, while a page item holds it, the page's other items that are that role (a
  // disabled Undo after Undo Archive); while the role holds it, they give way to it. Then the rest of each group, after
  // the last of its roles' places in the menu, whatever order the page lists them in.
  const after = own.map((): NativeMenuItem[] => [])
  const rest: NativeMenuItem[][] = []
  for (const group of pageGroups) {
    let last = -1
    const left: NativeMenuItem[] = []
    for (const { item, role } of group) {
      if (!role) left.push(item)
      else {
        last = Math.max(last, role.at)
        if (holders[role.at] && holders[role.at] !== item) after[role.at]?.push(item)
      }
    }
    // In Window the roles all stay, and the page's other items follow them all (rolesStay).
    if (last >= 0) after[rule.rolesStay ? own.length - 1 : last]?.push(...left)
    else rest.push(left)
  }
  const merged = own.flatMap((s, i) => [holders[i] ?? s, ...(after[i] ?? [])])
  return pageFirst ? joined([...rest, merged]) : joined([merged, ...rest])
}

/**
 * Each key once in the bar: a page item whose key an earlier item has (a role's included) keeps its place but loses the
 * key, which stays with the first. Roles are counted first, as Electron registers them whatever the page sends.
 */
function uniqueKeys(bar: readonly NativeMenuItem[]): NativeMenuItem[] {
  const all = bar.flatMap((menu) => menu.submenu ?? [])
  const taken = new Set(all.filter((item) => item.role).map(itemKey).filter((key) => key !== null))
  return bar.map((menu) => ({
    ...menu,
    submenu: (menu.submenu ?? []).map((item) => {
      const key = item.role ? null : itemKey(item)
      if (!key) return item
      if (!taken.has(key)) {
        taken.add(key)
        return item
      }
      return withoutKey(item)
    }),
  }))
}

/**
 * Which key a press was, as the native bar's accelerators read it on any layout: its name where it has one (F11, or
 * Process and Dead, which are none of these keys); the character it types where that is a Latin letter, a digit, =, +
 * or -, so a remapped Latin layout keeps its own letters (AZERTY's Ctrl+A is not Ctrl+Q); else, where the layout types
 * no such character there (Russian's й, Greek's ;), the letter or digit printed on that key on a US keyboard. Only a
 * letter or digit key falls back: AZERTY types ) where US has -, and that is not Ctrl+-.
 */
function keyOf(input: NativeKeyInput): string {
  const typed = String(input.key ?? '').toLowerCase()
  if (/^[a-z0-9=+-]$/.test(typed) || typed.length > 1) return typed
  const at = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(String(input.code ?? ''))
  return at ? (at[1] ?? at[2] ?? '').toLowerCase() : typed
}

/** One app's native menus, by what differs between apps (`NativeMenusOptions`). */
export function createNativeMenus(options: NativeMenusOptions): NativeMenus {
  const { platform, name, reload = true, zoomRoles = false } = options
  const actsOnSelection = new Set((options.actsOnSelection ?? []).map(plain))
  const actsOnTheWindow = new Set(options.actsOnTheWindow ?? [])
  const choosers = options.choosers ?? []

  /** The bar as it stands while a text field has focus: the same items, some without their keys. */
  const leaveFieldKeys = (bar: readonly NativeMenuItem[]): NativeMenuItem[] =>
    bar.map((menu) => ({
      ...menu,
      submenu: (menu.submenu ?? []).map((item) => {
        const onSelection = actsOnSelection.has(String(menu.label)) && !actsOnTheWindow.has(nameOf(item))
        if (item.role || !item.accelerator || !(onSelection || typingKey(item.accelerator))) return item
        return withoutKey(item)
      }),
    }))

  const roles = (list: readonly (NativeRole | '|')[]): NativeMenuItem[] => list.map((role) => (role === '|' ? { type: 'separator' } : { role }))

  const viewRoles: (NativeRole | '|')[] = [
    ...(reload ? (['reload', 'forceReload'] as const) : []),
    'toggleDevTools',
    '|',
    ...(zoomRoles ? (['resetZoom', 'zoomIn', 'zoomOut', '|'] as const) : []),
    'togglefullscreen',
  ]

  return {
    /*
     * The page's menus among the app's own; with none, as while the page loads, the app's own are all there, About
     * included. The page's app menu (Desk's, its primary: About, Settings… ⌘,) joins the one named for the app, File
     * leads Edit and View, and the rest stand between them and Window. The page's Edit and View are merged into the
     * app's own (merge), so the bar has one of each. So is a Window menu of the page's, whose Minimize and Zoom give way
     * to the system's: one Minimize, ⌘M, and one Zoom, for the app's window; the page's other Window items follow, then
     * Bring All to Front and the system's window list. A Help menu of the page's comes last, after Window, with
     * Electron's help role, which gives it the system's search field. Status menus are not the bar's: an app that has them
     * draws them as a menu bar extra (a Tray), through whileMenuClosed.
     */
    template({ menus, items, showLog, inTextField = false }) {
      if (platform !== 'darwin') return null
      const pageMenus = menus.filter((menu) => !menu.status)
      const appMenu = pageMenus.find((menu) => menu.primary)
      const named = (label: string) => pageMenus.find((menu) => menu !== appMenu && menu.label === label)
      const [fileMenu, editMenu, viewMenu, pageWindow, helpMenu] = ['File', 'Edit', 'View', 'Window', 'Help'].map(named)
      const others = pageMenus.filter((menu) => ![appMenu, fileMenu, editMenu, viewMenu, pageWindow, helpMenu].includes(menu))
      const bar = uniqueKeys([
        {
          label: name,
          submenu: [
            // About and Settings… are the page's, Desk's, first among the app's own items; before the page has said, the
            // system's About.
            ...(appMenu ? [...items(appMenu.items), { type: 'separator' as const }] : [{ role: 'about' as const }, { type: 'separator' as const }]),
            ...(showLog ? [{ label: 'Open log file', click: () => showLog() }, { type: 'separator' as const }] : []),
            ...roles(['services', '|', 'hide', 'hideOthers', 'unhide', '|', 'quit']),
          ],
        },
        ...(fileMenu ? [{ label: 'File', submenu: items(fileMenu.items) }] : []),
        {
          label: 'Edit',
          submenu: merge(roles(['undo', 'redo', '|', 'cut', 'copy', 'paste', 'pasteAndMatchStyle', 'delete', 'selectAll']), editMenu ? items(editMenu.items) : [], { inTextField }),
        },
        {
          label: 'View',
          submenu: merge(roles(viewRoles), viewMenu ? items(viewMenu.items) : [], { pageFirst: true, inTextField }),
        },
        ...others.map((menu) => ({ label: plain(menu.label), submenu: items(menu.items) })),
        {
          label: 'Window',
          submenu: [...merge(roles(['minimize', 'zoom']), pageWindow ? items(pageWindow.items) : [], { rolesStay: true }), ...roles(['|', 'front', '|', 'window'])],
        },
        // Help is a Mac's last menu, after Window, and its role gives it the system's search field (desk#504).
        ...(helpMenu ? [{ label: 'Help', role: 'help' as const, submenu: items(helpMenu.items) }] : []),
      ])
      return inTextField ? leaveFieldKeys(bar) : bar
    },

    // Desk's item ids are its menu's id, its place there and its label (hostMenuModel).
    opensChooser(id) {
      const text = String(id)
      return choosers.some(({ menu, label }) => {
        if (!text.startsWith(`${menu}:`)) return false
        const at = /^(\d+):/.exec(text.slice(menu.length + 1))
        return at !== null && text.slice(menu.length + 1 + at[0].length) === label
      })
    },

    /*
     * Off a Mac the app has no menu bar of its own: the page draws Desk's, whose items bind their own shortcuts
     * (Settings… Ctrl+, among them). Copy, paste, undo and select all are the page's own, in a text field, with no menu.
     * Reload and zoom only where the options give them (by default Ctrl+=, Ctrl+- and Ctrl+0 are Desk's text size).
     */
    offMacKey(input) {
      if (!input || input.type !== 'keyDown' || input.meta) return null
      const key = keyOf(input)
      if (key === 'f11') return input.control || input.alt || input.shift ? null : 'togglefullscreen'
      if (!input.control || input.alt) return null
      if (key === 'q') return input.shift ? null : 'quit'
      if (key === 'i') return input.shift ? 'toggleDevTools' : null
      if (reload && key === 'r') return input.shift ? 'forceReload' : 'reload'
      if (zoomRoles && key === '0') return input.shift ? null : 'resetZoom'
      if (zoomRoles && (key === '=' || key === '+')) return 'zoomIn'
      if (zoomRoles && key === '-') return input.shift ? null : 'zoomOut'
      return null
    },

    runKey(win, action, quit) {
      const contents = win.webContents
      if (action === 'quit') quit()
      else if (action === 'reload') contents.reload()
      else if (action === 'forceReload') contents.reloadIgnoringCache()
      else if (action === 'toggleDevTools') contents.toggleDevTools()
      else if (action === 'togglefullscreen') win.setFullScreen(!win.isFullScreen())
      else contents.setZoomLevel(nextZoomLevel(contents.getZoomLevel(), action === 'resetZoom' ? 'actual' : action === 'zoomIn' ? 'in' : 'out'))
    },
  }
}

/** What the Mac's bar was last built from: its window, its menus as `menuBarKey` gives them, and the focus. */
export interface NativeMenuBarState {
  readonly win: unknown
  readonly bar: string | null
  readonly inTextField?: boolean
}

/**
 * The page's menus as one string to compare by, its status menus left out: they change as often as what they show
 * (a connection going up or down), are drawn apart from the bar, and building the bar again would close a menu open
 * in it.
 */
export const menuBarKey = (menus: readonly HostMenu[]): string => JSON.stringify(menus.filter((menu) => !menu.status))

/**
 * Whether menus the page sent call for the Mac's menu bar to be built again: not when they are the ones drawn, since
 * building the bar again would close a menu open in it. Focus moving between other things builds nothing.
 */
export const rebuildsMenuBar = (drawn: NativeMenuBarState, next: NativeMenuBarState): boolean =>
  next.win !== drawn.win || next.bar !== drawn.bar || Boolean(next.inTextField) !== Boolean(drawn.inTextField)

/** Holds a value for a menu drawn apart from the bar (a Tray's) while that menu is open: `whileMenuClosed`. */
export interface MenuWhileClosed<T> {
  /** The latest value: applied now while the menu is closed, else once it closes. */
  set(value: T): void
  /** The menu has opened (a Menu's `menu-will-show`). */
  opened(): void
  /** The menu has closed (`menu-will-close`). */
  closed(): void
}

/**
 * Hands apply() the latest value given, but not while the menu it draws is open. A status menu (a menu bar extra) may
 * change every few seconds, and a menu swapped from under the person reading it would change as they read it, or be
 * let go while still shown. What was given while it was open is applied once it has closed, the latest only, and after
 * the click it closed for has been handled (later, by default the next turn), so the item chosen belongs to the menu
 * still drawn.
 */
export function whileMenuClosed<T>(apply: (value: T) => void, later: (fn: () => void) => void = (fn) => void setTimeout(fn, 0)): MenuWhileClosed<T> {
  let open = false
  let pending: { readonly value: T } | null = null
  return {
    set(value) {
      if (open) pending = { value }
      else {
        // Newer than anything still held from while it was open, which mustn't be applied after it.
        pending = null
        apply(value)
      }
    },
    opened() {
      open = true
    },
    closed() {
      open = false
      later(() => {
        if (open || !pending) return
        const { value } = pending
        pending = null
        apply(value)
      })
    },
  }
}

/** The page's zoom limits, by Electron's zoom levels (a level is 20% more or less). */
export interface ZoomLimits {
  /** The furthest the page zooms out. None by default; a window whose own controls sit over the page's top row needs one. */
  readonly least?: number
  /** The furthest it zooms in. None by default; past some level the menu bar drawn in the page may be off the window's edge. */
  readonly most?: number
}

/**
 * The page's zoom level after View's Zoom in, Zoom out or Actual size ('in', 'out', 'actual'), half a level a step as
 * Electron's own zoom roles; [level] as it was for anything else.
 */
export function nextZoomLevel(level: number, what: string, { least = -Infinity, most = Infinity }: ZoomLimits = {}): number {
  if (what === 'actual') return 0
  if (what === 'in') return Math.min(most, level + 0.5)
  if (what === 'out') return Math.max(least, level - 0.5)
  return level
}

/**
 * The window's title from the page's: the thing shown, not the app (HIG). In a browser tab Desk's useDocumentTitle
 * names both, "“invoices” — Mail"; in the app's own window the app's name is already the window's, so it is left off:
 * "“invoices”". With nothing open the page's title is the app's name alone, and stays.
 */
export function nativeWindowTitle(pageTitle: string | null | undefined, app: string, separator = ' — '): string {
  const title = String(pageTitle ?? '').trim()
  const suffix = `${separator}${app}`
  return title.endsWith(suffix) && title.length > suffix.length ? title.slice(0, -suffix.length) : title || app
}
