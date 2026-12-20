import { perform } from './commands.js'
import type { CommandId } from './commands.js'
import type { Desk } from './desk.js'

/*
 * Shortcuts are written once, platform-neutrally — `mod+shift+z` — and mean ⌘ on
 * Apple devices and Ctrl elsewhere. `super` is the Super (Windows) key off a Mac and ⌘ on one, for the few
 * keys that need it, such as Linux's Super+Ctrl workspace keys. A shortcut performs a command through the
 * responder chain; if nothing handles it, the browser's default is left alone,
 * so ⌘C still copies when no window has claimed Copy.
 */

/** A command a shortcut performs, with the arguments to perform it with, as a menu item that has `args` runs it. */
export interface KeyBinding {
  readonly command: CommandId
  readonly args?: unknown
}

/**
 * Shortcuts as written, `mod+shift+z`, to the command each performs, or the command and its arguments: the keys
 * are text, so one keymap serves every platform.
 */
export type Keymap = Readonly<Record<string, CommandId | KeyBinding>>

export interface Shortcut {
  readonly key: string
  readonly mod: boolean
  readonly shift: boolean
  readonly alt: boolean
  readonly ctrl: boolean
  /** The Super (Windows) key off a Mac, ⌘ on one; present only when written. */
  readonly super?: boolean
}

const NAMES: Readonly<Record<string, string>> = { esc: 'escape', return: 'enter', comma: ',', space: ' ', backquote: '`' }

/**
 * A shortcut as written, `mod+shift+z`, read into its key and modifiers. Names such as `esc` and `comma` become the key they name;
 * `super` is the Super key (⌘ on a Mac).
 */
export function parseShortcut(text: string): Shortcut {
  const parts = text.toLowerCase().split('+')
  const key = parts.pop() ?? ''
  return {
    key: NAMES[key] ?? key,
    mod: parts.includes('mod'),
    shift: parts.includes('shift'),
    alt: parts.includes('alt') || parts.includes('option'),
    ctrl: parts.includes('ctrl'),
    ...(parts.includes('super') ? { super: true } : {}),
  }
}

let declared = false

/**
 * The app says it runs installed: a window of its own in Electron or Tauri, which report `display-mode: browser` as a
 * tab does. Call it once, at start, from the desktop build; `false` takes it back (a test).
 */
export const declareInstalledApp = (installed = true): void => {
  declared = installed
}

/**
 * Whether the app is running installed, rather than in a browser tab: it said so (`declareInstalledApp`), or the
 * browser says it was installed from the page (a PWA). Only then may it take shortcuts the browser normally owns,
 * such as ⌘W (HIG.md §5).
 */
export const isInstalledApp = (): boolean =>
  declared ||
  (typeof matchMedia === 'function' && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: window-controls-overlay)').matches))

/** Whether `mod` means ⌘: the keyboard, read from the device, never from the look (a Mac in the GNOME look still presses ⌘). */
export const isApplePlatform = (): boolean =>
  typeof navigator !== 'undefined' && /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent)

/** Windows, read from the same hint as `isApplePlatform`, so About's place and the modifier agree. */
export const isWindowsPlatform = (): boolean => typeof navigator !== 'undefined' && /\bwin/i.test(navigator.platform || navigator.userAgent)

interface KeyLike {
  readonly key: string
  readonly code?: string
  readonly metaKey: boolean
  readonly ctrlKey: boolean
  readonly shiftKey: boolean
  readonly altKey: boolean
}

const CODES: Readonly<Record<string, string>> = {
  BracketLeft: '[', BracketRight: ']', Backquote: '`', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", Minus: '-', Equal: '=', Backslash: '\\', Space: ' ',
}

/**
 * The unmodified key a physical key stands for: ⌥ on a Mac turns `]` into `‘`, but the code is still BracketRight.
 * A typed letter stands as typed, as does anything plain typed on a letter key: on AZERTY, ⌘ and the key in W's
 * place is ⌘Z, not ⌘W.
 */
const keyFromCode = ({ key, code }: KeyLike) =>
  !code || /^[a-z]$/i.test(key) ? undefined
  : code.startsWith('Key') ? (/^[ -~]$/.test(key) ? undefined : code.slice(3).toLowerCase())
  : code.startsWith('Digit') ? code.slice(5)
  : CODES[code]

/**
 * Whether a key press is the shortcut, with exactly its modifiers. The physical key counts too, so ⌥] matches
 * on a Mac, where ⌥ changes the character typed.
 */
export function matchesShortcut(event: KeyLike, shortcut: Shortcut, apple = isApplePlatform()): boolean {
  const wantMeta = Boolean(shortcut.super) || (apple && shortcut.mod)
  const wantCtrl = shortcut.ctrl || (!apple && shortcut.mod)
  return (
    (event.key.toLowerCase() === shortcut.key || keyFromCode(event) === shortcut.key) &&
    event.metaKey === wantMeta &&
    event.ctrlKey === wantCtrl &&
    event.shiftKey === shortcut.shift &&
    event.altKey === shortcut.alt
  )
}

/** A key's name as a menu shows it, by its lower-case `key`; the shell's `formatSwitchKey` shares it. */
export const GLYPHS: Readonly<Record<string, string>> = {
  escape: 'Esc', enter: '↩', ',': ',', ' ': 'Space', arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', backspace: '⌫', '`': '`',
}

/** How a menu shows a shortcut: `⇧⌘Z` on Apple devices, `Ctrl+Shift+Z` elsewhere, with `Super+` (`Win+` on Windows) first for `super`. */
export function formatShortcut(text: string, apple = isApplePlatform(), windows = isWindowsPlatform()): string {
  const s = parseShortcut(text)
  const key = GLYPHS[s.key] ?? s.key.toUpperCase()
  if (apple) return `${s.ctrl ? '⌃' : ''}${s.alt ? '⌥' : ''}${s.shift ? '⇧' : ''}${s.mod || s.super ? '⌘' : ''}${key}`
  return [s.super ? (windows ? 'Win' : 'Super') : '', s.ctrl || s.mod ? 'Ctrl' : '', s.alt ? 'Alt' : '', s.shift ? 'Shift' : '', key].filter(Boolean).join('+')
}

/* Any editable text: `contenteditable` is `true`, empty, `plaintext-only`, in any case; only `false` is not. */
export const isEditable = (target: EventTarget | null) =>
  target instanceof Element && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false" i])') !== null

/** Where `bindShortcuts` listens, and which keyboard it reads. */
export interface ShortcutOptions {
  /** Where the key presses are heard: the window by default; an element to take keys only inside it. */
  readonly target?: EventTarget
  /** Whether `mod` is ⌘, for a test or a host that knows better; by default the device says (`isApplePlatform`). */
  readonly apple?: boolean
}

/** Performs commands from keyboard shortcuts. Returns a function that stops listening. */
export function bindShortcuts(desk: Desk | null, keymap: Keymap | (() => Keymap), options: ShortcutOptions = {}): () => void {
  const target = options.target ?? globalThis
  const bind = (map: Keymap) =>
    Object.entries(map).map(([text, to]) => ({ ...(typeof to === 'string' ? { command: to } : to), shortcut: parseShortcut(text) }))
  // A keymap given as a function is read at each key press, for menus whose items change.
  const fixed = typeof keymap === 'function' ? null : bind(keymap)

  const onKeyDown = (event: Event) => {
    const key = event as KeyboardEvent
    // No key at all: an autofill choice comes as a bare `keydown` Event.
    if (key.defaultPrevented || key.isComposing || !key.key) return
    const bindings = fixed ?? bind((keymap as () => Keymap)())
    const binding = bindings.find(b => matchesShortcut(key, b.shortcut, options.apple))
    if (!binding) return
    // A bare key belongs to whatever is being typed into; a modified one can still be a command.
    const plain = !binding.shortcut.mod && !binding.shortcut.ctrl && !binding.shortcut.alt && !binding.shortcut.super
    if (plain && isEditable(key.target)) return
    if (perform(desk, binding.command, binding.args)) key.preventDefault()
  }

  target.addEventListener('keydown', onKeyDown)
  return () => target.removeEventListener('keydown', onKeyDown)
}
