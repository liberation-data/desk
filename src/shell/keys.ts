/*
 * THE KEYS THAT SWITCH WORKSPACES, PER PLATFORM.
 *
 * Every OS has keys of its own for its own workspaces, and a host's must never fight them: macOS takes
 * Ctrl+←/→ for Spaces and Ctrl+↑ for Mission Control; GNOME takes Ctrl+Alt+←/→ (and Super+PageUp/Down),
 * KDE Meta+Ctrl+←/→; Windows takes Ctrl+Win+←/→ for its virtual desktops. So the defaults step around
 * each, and a host can offer its own in Settings.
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

/** The default keys on a platform: Ctrl+Option on a Mac, Super+Alt on Linux, Ctrl+Alt on Windows. */
export function switchKeys(platform: ShellPlatform): SwitchKeys {
  switch (platform) {
    case 'mac':
      return arrows({ ctrl: true, alt: true })
    case 'linux':
      return arrows({ meta: true, alt: true })
    case 'windows':
      return arrows({ ctrl: true, alt: true })
  }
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
