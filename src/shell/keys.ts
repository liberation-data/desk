import type { HostMenuItem } from '../core/hosted.js'
import { GLYPHS } from '../core/shortcuts.js'

/*
 * THE KEYS THAT SWITCH WORKSPACES, PER PLATFORM.
 *
 * Every OS has keys of its own for its own workspaces, and a host's must never fight them: a key the
 * desktop binds never reaches the app. So the defaults step around each desktop's stock bindings, and a
 * host can offer its own in Settings (`keys`), showing the ones in force with `formatSwitchKey`.
 *
 * The survey behind the defaults (#221, December 2026; stock bindings, not a person's own):
 * - GNOME 51 (gsettings defaults): Super+Alt+←/→ and Ctrl+Alt+←/→/↑/↓ switch workspaces
 *   (org.gnome.desktop.wm.keybindings switch-to-workspace-*), Super+Alt+↑/↓ move the overview
 *   (org.gnome.shell.keybindings shift-overview-up/down), Super+arrows tile and maximize
 *   (org.gnome.mutter.keybindings toggle-tiled-*, wm maximize), Super+Shift+arrows move to a monitor. Super+Ctrl
 *   binds only digits (open-new-window-application-N): Super+Ctrl+arrows are free.
 * - KDE Plasma 6 (kwin): Meta+Ctrl+arrows switch desktops (src/virtualdesktops.cpp:775-778), Meta+Alt+arrows
 *   move focus between windows (src/useractions.cpp:907-915), Meta+arrows quick-tile (src/useractions.cpp:891-897).
 *   Nothing binds Ctrl+Alt+arrows: they are free.
 * - COSMIC (cosmic-comp data/keybindings.ron:49-60, 66-81): Super+Ctrl+arrows switch workspaces and Super+Alt+arrows
 *   switch outputs; no Ctrl+Alt chord at all.
 * - Pop!_OS on GNOME (`pop:GNOME`; pop-os/shell scripts/configure.sh:72-76): Super+Ctrl+↑/↓ switch workspaces,
 *   and it clears GNOME's Ctrl+Alt arrows (:49-52), so Ctrl+Alt arrows are free there.
 * - Xfce (libxfce4ui xfce4-keyboard-shortcuts.xml:46-75): Ctrl+Alt+arrows switch workspaces; Super+Ctrl is free.
 * - macOS: Ctrl+←/→ move between Spaces, Ctrl+↑ is Mission Control, and Ctrl+Option is VoiceOver's own modifier
 *   (VoiceOver navigation commands), so a VoiceOver user's arrows would switch workspaces. Ctrl+⌘+arrows bind
 *   nothing system-wide (Ctrl+⌘+↑ is Finder's, inside Finder). Rectangle's Spectacle layout takes Ctrl+⌘+←/→.
 * - Windows 11: Ctrl+Win+←/→ switch virtual desktops, Win+Alt+↑/↓ snap; Ctrl+Alt+arrows are free, though
 *   an old Intel graphics hotkey service may take them to rotate the screen.
 *
 * So: Super+Ctrl on GNOME, Xfce and any Linux desktop not known; Ctrl+Alt on KDE, COSMIC and Pop!_OS; Ctrl+⌘ on a Mac;
 * Ctrl+Alt on Windows. A remapper that turns ⌘ into Ctrl and Ctrl into Super for Mac habits (Toshy) changes
 * what a person presses for these, not whether the desktop takes them.
 *
 * A key reaches whichever view has focus, usually an app's. So a host catches these before the app
 * does (in Electron, `before-input-event`) and asks `switchKeyAction` what the key means; the shell's
 * own page uses the same function for the keys it sees itself.
 */

/** One key with its modifiers. `meta` is ⌘ on a Mac, Super (the Windows key) elsewhere. */
export interface SwitchKey {
  readonly key: string
  readonly ctrl?: boolean
  readonly alt?: boolean
  readonly meta?: boolean
  readonly shift?: boolean
}

/** What each switching key does. */
export interface SwitchKeys {
  readonly previous: SwitchKey
  readonly next: SwitchKey
  /** Opens the overview, once there is one to open. */
  readonly overview: SwitchKey
}

export type ShellPlatform = 'mac' | 'linux' | 'windows'

/** A Linux desktop whose stock keys decide the defaults; `other` takes GNOME's. */
export type LinuxDesktop = 'gnome' | 'kde' | 'cosmic' | 'pop' | 'xfce' | 'other'

/**
 * The Linux desktop, from `XDG_CURRENT_DESKTOP` (a colon-separated list, such as `ubuntu:GNOME`), which a host's
 * own process reads: a page can't. Unknown or absent: `other`.
 */
export function linuxDesktopOf(xdgCurrentDesktop: string | undefined): LinuxDesktop {
  const names = (xdgCurrentDesktop ?? '').toLowerCase().split(':')
  if (names.includes('kde')) return 'kde'
  if (names.includes('cosmic')) return 'cosmic'
  if (names.includes('pop')) return 'pop'
  if (names.includes('xfce')) return 'xfce'
  if (names.includes('gnome')) return 'gnome'
  return 'other'
}

/**
 * The platform, from a browser's `navigator.platform` or user agent, or a Node `process.platform`
 * ('darwin', 'linux', 'win32').
 */
export function platformOf(name: string): ShellPlatform {
  if (/mac|darwin|iphone|ipad/i.test(name)) return 'mac'
  if (/win/i.test(name)) return 'windows'
  return 'linux'
}

const arrows = (mods: Omit<SwitchKey, 'key'>): SwitchKeys => ({
  previous: { key: 'ArrowLeft', ...mods },
  next: { key: 'ArrowRight', ...mods },
  overview: { key: 'ArrowUp', ...mods },
})

/**
 * The default keys on a platform, with ←, → and ↑: Ctrl+⌘ on a Mac; on Linux, Ctrl+Alt on KDE, COSMIC and Pop!_OS
 * and Super+Ctrl elsewhere (GNOME's, for a desktop not known: a page can't tell, so pass `linuxDesktopOf(…)`); Ctrl+Alt
 * on Windows. The survey above says why.
 */
export function switchKeys(platform: ShellPlatform, desktop: LinuxDesktop = 'other'): SwitchKeys {
  switch (platform) {
    case 'mac':
      return arrows({ ctrl: true, meta: true })
    case 'linux':
      return desktop === 'kde' || desktop === 'cosmic' || desktop === 'pop' ? arrows({ ctrl: true, alt: true }) : arrows({ ctrl: true, meta: true })
    case 'windows':
      return arrows({ ctrl: true, alt: true })
  }
}

/** A key's own name as a person reads it, without its modifiers: `←`, `K`, `PageUp`. */
const keyName = (key: SwitchKey) => GLYPHS[key.key.toLowerCase()] ?? (key.key.length === 1 ? key.key.toUpperCase() : key.key)

/** This page's platform, from its navigator (Linux with none, as on a server). */
export const pagePlatform = (): ShellPlatform => platformOf(typeof navigator === 'undefined' ? '' : navigator.platform || navigator.userAgent)

/**
 * A switching key as a person reads it, for a tooltip or Settings: `⌃⌘←` on a Mac, `Super+Ctrl+←` on Linux,
 * `Ctrl+Alt+←` on Windows (where Super is the Win key).
 */
export function formatSwitchKey(key: SwitchKey, platform: ShellPlatform): string {
  const name = keyName(key)
  if (platform === 'mac') return `${key.ctrl ? '⌃' : ''}${key.alt ? '⌥' : ''}${key.shift ? '⇧' : ''}${key.meta ? '⌘' : ''}${name}`
  const meta = platform === 'windows' ? 'Win' : 'Super'
  return [key.meta ? meta : '', key.ctrl ? 'Ctrl' : '', key.alt ? 'Alt' : '', key.shift ? 'Shift' : '', name].filter(Boolean).join('+')
}

/**
 * A switching key in Desk's shortcut format (`ctrl+mod+arrowleft`), for a menu item's `shortcut`: a Mac's ⌘ is `mod`
 * and its Control `ctrl`; elsewhere Control is `mod` and Super `super`.
 */
export function switchKeyShortcut(key: SwitchKey, platform: ShellPlatform): string {
  const mac = platform === 'mac'
  const mods = mac
    ? [key.ctrl ? 'ctrl' : '', key.alt ? 'alt' : '', key.shift ? 'shift' : '', key.meta ? 'mod' : '']
    : [key.meta ? 'super' : '', key.ctrl ? 'mod' : '', key.alt ? 'alt' : '', key.shift ? 'shift' : '']
  return [...mods.filter(Boolean), key.key.toLowerCase()].join('+')
}

/** The ids of the workspace items `workspaceMenuItems` gives, which `workspaceMenuAction` reads back. */
const MENU_IDS = { next: 'desk-workspaces:next', previous: 'desk-workspaces:previous', overview: 'desk-workspaces:overview' } as const

/**
 * The workspace items for a host's View menu, each with its switching key beside it, so a person can find the keys:
 * Next Workspace, Previous Workspace and Show All Workspaces. Put them in a menu of `hostMenus` and HostShell's bar
 * runs them itself, never calling `onHostMenu` with their ids; a host's own native menu runs them with
 * `workspaceMenuAction`, as it runs the keys with `switchKeyAction`. Each key is shown only (`showOnly`), as the host
 * catches it already. With no keys (null), the items come without them.
 */
export function workspaceMenuItems(keys: SwitchKeys | null, platform: ShellPlatform): HostMenuItem[] {
  const item = (action: keyof typeof MENU_IDS, label: string): HostMenuItem => ({
    type: 'item',
    id: MENU_IDS[action],
    label,
    ...(keys ? { shortcut: switchKeyShortcut(keys[action], platform), showOnly: true } : {}),
  })
  return [item('next', 'Next Workspace'), item('previous', 'Previous Workspace'), item('overview', 'Show All Workspaces')]
}

/** What a chosen item of `workspaceMenuItems` does, by its id; null for any other item. */
export function workspaceMenuAction(itemId: string): 'previous' | 'next' | 'overview' | null {
  return itemId === MENU_IDS.next ? 'next' : itemId === MENU_IDS.previous ? 'previous' : itemId === MENU_IDS.overview ? 'overview' : null
}

/**
 * The switching keys in a line, for a tooltip or a hint: `⌃⌘↑ to see all · ⌃⌘← → to switch`. The two switching keys
 * share their modifiers in the line when they have the same ones, as the defaults do.
 */
export function switchKeysHint(keys: SwitchKeys, platform: ShellPlatform): string {
  const same = (['ctrl', 'alt', 'meta', 'shift'] as const).every(m => Boolean(keys.previous[m]) === Boolean(keys.next[m]))
  const both = same ? `${formatSwitchKey(keys.previous, platform)} ${keyName(keys.next)}` : `${formatSwitchKey(keys.previous, platform)} ${formatSwitchKey(keys.next, platform)}`
  return `${formatSwitchKey(keys.overview, platform)} to see all · ${both} to switch`
}

/** A key event from a page (`ctrlKey`…) or from Electron's `before-input-event` (`control`…). */
export interface KeyInput {
  readonly key: string
  /** `keydown`/`keyup` from a page, `keyDown`/`keyUp` from Electron: only a key going down switches. */
  readonly type?: string
  readonly ctrlKey?: boolean
  readonly altKey?: boolean
  readonly metaKey?: boolean
  readonly shiftKey?: boolean
  readonly control?: boolean
  readonly alt?: boolean
  readonly meta?: boolean
  readonly shift?: boolean
}

const matches = (input: KeyInput, key: SwitchKey): boolean =>
  input.key === key.key &&
  Boolean(input.ctrlKey ?? input.control) === Boolean(key.ctrl) &&
  Boolean(input.altKey ?? input.alt) === Boolean(key.alt) &&
  Boolean(input.metaKey ?? input.meta) === Boolean(key.meta) &&
  Boolean(input.shiftKey ?? input.shift) === Boolean(key.shift)

/** What a key does, if it is one of the switching keys: modifiers must match exactly. */
export function switchKeyAction(input: KeyInput, keys: SwitchKeys): 'previous' | 'next' | 'overview' | null {
  // Electron's before-input-event sends the key's release too: one press must switch once.
  if (/up$/i.test(input.type ?? '')) return null
  if (matches(input, keys.previous)) return 'previous'
  if (matches(input, keys.next)) return 'next'
  if (matches(input, keys.overview)) return 'overview'
  return null
}

/**
 * The workspace one step from `current`, in the order given (the switcher's order), or null at
 * either end: like the OS's own workspaces, switching does not wrap round.
 */
export function neighbour<T extends { readonly id: string }>(workspaces: readonly T[], current: string, step: 'previous' | 'next'): T | null {
  const index = workspaces.findIndex(w => w.id === current)
  if (index < 0) return null
  return workspaces[index + (step === 'next' ? 1 : -1)] ?? null
}
