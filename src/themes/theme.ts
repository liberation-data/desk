import { getPreference, setPreference } from '../core/preferences.js'
import { appliedTokens, isImageRef, isPlainValue, MAX_THEME_TOKENS, wallpaperValue } from '../core/theme.js'
import { drawnTheme, themeChanged, watchThemeChanges } from '../core/themeChange.js'
import { THEME_KEY, THEME_RESERVED, THEME_TOKEN, WALLPAPER_URL } from './keys.js'

/*
 * NAMED THEMES: a few palettes an app offers by name, beyond light and dark. Desk owns the `--desk-*`
 * tokens, so it owns putting a palette on: checking it, working out whether it is light or dark, taking
 * the last one off, and keeping it for the next first paint. The app owns where its themes come from.
 */

/** A theme as the picker lists it, before its tokens are loaded. */
export interface NamedTheme {
  readonly id: string
  readonly name: string
  readonly description?: string
  /** Light or dark. Left out, it is worked out from the theme's `--desk-ground`. */
  readonly scheme?: 'light' | 'dark'
  /** The theme's own picture: a URL, a path from the root (`/…`) or a `data:` image; or a colour or gradient. */
  readonly wallpaper?: string
  /** A few of its colours, for the picker to show. */
  readonly swatch?: readonly string[]
}

/** Where an app's themes come from: a list, and each theme's tokens when it is chosen. */
export interface ThemeSource {
  list(): Promise<readonly NamedTheme[]>
  load(id: string): Promise<{ readonly tokens: Readonly<Record<`--desk-${string}`, string>> }>
  /** Told after a theme is on, for an app that keeps or reports it somewhere of its own. */
  applied?(id: string): void
  /** The theme worn until the person chooses one, or once theirs is no longer listed. Without it, the app's stylesheet stands. */
  readonly default?: string
}

/** What is kept for the next first paint: everything needed to wear the theme without loading it. */
export interface CachedTheme {
  readonly id: string
  readonly scheme: 'light' | 'dark'
  /** Checked already, as `checkThemeTokens` passes them. */
  readonly tokens: Readonly<Record<string, string>>
  /** As `--desk-wallpaper` holds it (`wallpaperValue`), or none. */
  readonly wallpaper?: string
}

/** How putting a theme on went: on, with the tokens that were refused; or not, and why. */
export type ThemeResult =
  | { readonly ok: true; readonly id: string; readonly scheme: 'light' | 'dark'; readonly dropped: readonly string[] }
  | { readonly ok: false; readonly id: string; readonly reason: string }

/** Whether a name may be set by a theme: Desk's own, and not one the person's choices own. */
export const isThemeToken = (name: string): boolean => THEME_TOKEN.test(name) && !THEME_RESERVED.includes(name)

/**
 * The tokens a theme may set, and the names of those it may not, checked as a host checks a broadcast
 * theme (`isPlainValue`), except that one bad token is dropped rather than the whole theme refused: the
 * app wrote both, and the rest of its palette is still its palette.
 */
export function checkThemeTokens(tokens: unknown): { tokens: Record<string, string>; dropped: string[] } {
  const kept: Record<string, string> = {}
  const dropped: string[] = []
  const entries = typeof tokens === 'object' && tokens !== null ? Object.entries(tokens) : []
  for (const [name, value] of entries) {
    if (isThemeToken(name) && typeof value === 'string' && isPlainValue(value) && Object.keys(kept).length < MAX_THEME_TOKENS) kept[name] = value
    else dropped.push(name)
  }
  return { tokens: kept, dropped }
}

const channel = (hex: string) => parseInt(hex.length === 1 ? hex + hex : hex, 16) / 255

/** sRGB from a hex, `rgb()` or `hsl()` colour, each 0–1; null for anything else. */
export function parseColour(value: string): [number, number, number] | null {
  const colour = value.trim().toLowerCase()
  const hex = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.exec(colour)?.[1]
  if (hex) {
    const step = hex.length < 6 ? 1 : 2
    return [0, 1, 2].map(i => channel(hex.slice(i * step, i * step + step))) as [number, number, number]
  }
  const fn = /^(rgba?|hsla?)\(\s*([^)]*)\)$/.exec(colour)
  if (!fn) return null
  // Commas or spaces, an optional `/ alpha` (ignored: the ground is what shows through).
  const parts = fn[2]!.split(/[\s,/]+/).filter(Boolean).slice(0, 3)
  if (parts.length < 3 || parts.some(p => !/^-?(\d+(\.\d*)?|\.\d+)(%|deg)?$/.test(p))) return null
  const n = parts.map(parseFloat) as [number, number, number]
  const pct = (p: string, v: number, whole: number) => (p.endsWith('%') ? v / 100 : v / whole)
  if (fn[1]!.startsWith('rgb')) return parts.map((p, i) => Math.min(1, Math.max(0, pct(p, n[i]!, 255)))) as [number, number, number]
  const [h, s, l] = [((n[0] % 360) + 360) % 360, pct(parts[1]!, n[1], 100), pct(parts[2]!, n[2], 100)]
  const a = s * Math.min(l, 1 - l)
  const f = (k: number) => {
    const at = (k + h / 30) % 12
    return l - a * Math.max(-1, Math.min(at - 3, 9 - at, 1))
  }
  return [f(0), f(8), f(4)]
}

/** Relative luminance, as WCAG reckons it, 0 for black to 1 for white. */
export function luminance([r, g, b]: readonly [number, number, number]): number {
  const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

/**
 * Light or dark, from the luminance of the theme's `--desk-ground`, following a `var()` to another of its
 * tokens. Null when there is no ground or it can't be read (a named colour, `oklch()`, `color-mix()`).
 * The split is where black and white text contrast equally with the ground.
 */
export function groundScheme(tokens: Readonly<Record<string, string>>): 'light' | 'dark' | null {
  let value = tokens['--desk-ground']
  for (let hops = 0; value !== undefined && hops < 4; hops++) {
    const ref = /^var\(\s*(--[\w-]+)\s*(,[^)]*)?\)$/.exec(value.trim())
    if (!ref) break
    value = tokens[ref[1]!] ?? ref[2]?.slice(1)
  }
  const rgb = value === undefined ? null : parseColour(value)
  return rgb === null ? null : luminance(rgb) < 0.179 ? 'dark' : 'light'
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const isScheme = (scheme: unknown): scheme is 'light' | 'dark' => scheme === 'light' || scheme === 'dark'

/**
 * A source's list as far as it reads: the themes with a text id and name, each without any other field of
 * the wrong type. The list is the app's, but may come from a server or a file, and the picker draws it.
 */
export function listedThemes(list: unknown): NamedTheme[] {
  if (!Array.isArray(list)) return []
  const text = (value: unknown) => (typeof value === 'string' ? value : undefined)
  return list.flatMap((theme: Partial<Record<keyof NamedTheme, unknown>> | null) => {
    if (typeof theme?.id !== 'string' || typeof theme.name !== 'string') return []
    const { id, name, description, scheme, wallpaper, swatch } = theme
    const colours = Array.isArray(swatch) ? swatch.filter((c): c is string => typeof c === 'string') : []
    return [{
      id,
      name,
      ...(text(description) ? { description: description as string } : {}),
      ...(isScheme(scheme) ? { scheme } : {}),
      ...(text(wallpaper) ? { wallpaper: wallpaper as string } : {}),
      ...(colours.length ? { swatch: colours } : {}),
    }]
  })
}

/** The theme kept for the next first paint, if any and if it reads as one. */
export function cachedTheme(): CachedTheme | null {
  try {
    const kept = JSON.parse(getPreference(THEME_KEY) ?? 'null') as CachedTheme | null
    // The scheme goes on the root as it is, so only light or dark: a copy from elsewhere may hold anything.
    if (!kept || !isScheme(kept.scheme) || typeof kept.id !== 'string' || typeof kept.tokens !== 'object' || kept.tokens === null) return null
    // A wallpaper that isn't text is none, as the head script reads it: the theme is still the theme.
    if (typeof kept.wallpaper === 'string') return kept
    const { wallpaper: _, ...rest } = kept
    return rest
  } catch {
    return null
  }
}

/* The names each root wears from a theme, so the next takes them all off. */
const worn = new WeakMap<HTMLElement, readonly string[]>()

/**
 * Puts a checked theme on the root, in its inline style so it comes last in the cascade, taking off what
 * the previous one set and this one does not. The previous one may have been put on by the head script,
 * before this page's code ran, so what it set is read from the cache when nothing here has worn one.
 */
export function wearTheme(theme: CachedTheme, root: HTMLElement = document.documentElement): void {
  watchThemeChanges(root.ownerDocument)
  const style = root.style
  // Checked again, and no more than a theme may carry: the theme may be a cache from another tab or the app's own store.
  const { tokens } = checkThemeTokens(theme.tokens)
  const before = worn.get(root) ?? Object.keys(cachedTheme()?.tokens ?? {})
  for (const name of before) if (!(name in tokens) && isThemeToken(name)) style.removeProperty(name)
  for (const [name, value] of Object.entries(tokens)) style.setProperty(name, value)
  worn.set(root, Object.keys(tokens))
  root.dataset.theme = theme.scheme
  style.colorScheme = theme.scheme
  // Checked again, like the tokens: a cache can arrive from another tab or the app's own store.
  if (theme.wallpaper && (WALLPAPER_URL.test(theme.wallpaper) || isPlainValue(theme.wallpaper))) style.setProperty('--desk-wallpaper', theme.wallpaper)
  else style.removeProperty('--desk-wallpaper')
  themeChanged(root.ownerDocument)
}

/**
 * A picture as `--desk-wallpaper` would hold it, or undefined for none or for one that isn't plain: an
 * image by reference, or a colour or gradient that passes `isPlainValue`.
 */
export function wallpaperOf(picture: string | null | undefined): string | undefined {
  // Text only: the picture may be a source's list item's, unchecked.
  if (!picture || typeof picture !== 'string') return undefined
  // Already as `--desk-wallpaper` holds it: the kept picture, carried over to the next theme.
  if (WALLPAPER_URL.test(picture)) return picture
  if (isPlainValue(picture) && !isImageRef(picture)) return picture
  if (!isImageRef(picture)) return undefined
  // A quote (common in an SVG `data:` image) as its URL escape, which means the same, so the picture shown is
  // one that `WALLPAPER_URL` keeps for the next first paint; anything else it refuses is refused here too.
  const value = wallpaperValue(picture.replaceAll('"', '%22'))
  return WALLPAPER_URL.test(value) ? value : undefined
}

/* The cache as last worn or written here, so a change from elsewhere is told from this page's own. */
let lastKept: string | null | undefined

/* Keeps a theme for the next first paint, and remembers that this page wears it. */
function keep(theme: CachedTheme): void {
  lastKept = JSON.stringify(theme)
  setPreference(THEME_KEY, lastKept)
}

/**
 * Wears the kept theme if it is not what this page last wore or kept: on a page with no head script, and
 * when another tab, or the app's own store, puts on another. Whether it did.
 */
export function wearCachedTheme(root: HTMLElement = document.documentElement): boolean {
  const raw = getPreference(THEME_KEY)
  const theme = raw === lastKept ? null : cachedTheme()
  lastKept = raw
  if (theme) wearTheme(theme, root)
  return theme !== null
}

/* The one theme being put on: a later choice wins over a slower earlier one. */
let latest: { readonly id: string; readonly ticket: object; readonly done: Promise<ThemeResult> } | undefined

/* The names an `AppFrame`'s bridge (`window.desk`) set from its frame's theme: it sets them itself, not through `applyTheme`. */
const bridgeTokens = (): string[] => {
  const tokens = (globalThis as { desk?: { theme?: { tokens?: unknown } | null } }).desk?.theme?.tokens
  return typeof tokens === 'object' && tokens !== null ? Object.keys(tokens) : []
}

/**
 * Takes the named theme off for a desk that wears its host's theme: the tokens this page or its head
 * script put on, except those the host's theme sets, which keep the host's values. Right whichever comes
 * first: a host's theme put on later sets its own names anyway. Before a host's theme has come through
 * `applyTheme`, the wallpaper goes too; after, it is the host's (`applyTheme` sets or removes it). A theme
 * loading now is dropped, and the kept one is worn again by `wearCachedTheme` if the desk stops being hosted.
 */
export function takeOffNamedTheme(root: HTMLElement = document.documentElement): void {
  const was = root.style.cssText
  const host = appliedTokens(root)
  const hosts = new Set([...(host ?? []), ...bridgeTokens()])
  const named = worn.get(root) ?? Object.keys(cachedTheme()?.tokens ?? {})
  for (const name of named) if (isThemeToken(name) && !hosts.has(name)) root.style.removeProperty(name)
  if (host === null) root.style.removeProperty('--desk-wallpaper')
  worn.delete(root)
  latest = undefined
  lastKept = undefined
  if (root.style.cssText !== was) themeChanged(root.ownerDocument)
}

/**
 * Takes the named theme off and forgets it, so the app's stylesheet stands: for a kept theme the source no
 * longer lists, with no default to wear in its place. Its `color-scheme` goes too; `data-theme` is left for
 * the caller to give back the person's scheme, which Appearance keeps.
 */
export function forgetNamedTheme(root: HTMLElement = document.documentElement): void {
  takeOffNamedTheme(root)
  root.style.removeProperty('color-scheme')
  setPreference(THEME_KEY, null)
}

/**
 * Loads a theme from the source, checks it, puts it on and keeps it for the next first paint, then tells
 * the source (`applied`). A load that fails, or tokens that all fail the check, leave the theme already on
 * in place. `wallpaper` is the picture to show with it (the theme's own, the person's, or null for none).
 */
export function applyNamedTheme(
  source: ThemeSource,
  theme: NamedTheme,
  wallpaper: string | null = theme.wallpaper ?? null,
  root: HTMLElement = document.documentElement,
): Promise<ThemeResult> {
  if (latest?.id === theme.id) return latest.done
  const ticket = {}
  const done = (async (): Promise<ThemeResult> => {
    let loaded: unknown
    try {
      loaded = await source.load(theme.id)
    } catch (error) {
      return { ok: false, id: theme.id, reason: error instanceof Error && error.message ? error.message : 'it could not be loaded' }
    }
    // Tokens as an object, or the load failed: anything else would otherwise wear as a theme of none.
    loaded = isRecord(loaded) ? loaded.tokens : undefined
    if (!isRecord(loaded)) return { ok: false, id: theme.id, reason: 'it could not be loaded' }
    const { tokens, dropped } = checkThemeTokens(loaded)
    if (dropped.length && !Object.keys(tokens).length) return { ok: false, id: theme.id, reason: 'none of its colours could be used' }
    if (latest?.ticket !== ticket) return { ok: false, id: theme.id, reason: 'another theme was chosen' }
    // An unreadable ground keeps the scheme now drawn: its tokens were written for one, and the page shows one.
    // Light or dark only, as the root wears it: the theme may be a source's list item, unchecked.
    const scheme = (isScheme(theme.scheme) ? theme.scheme : null) ?? groundScheme(tokens) ?? drawnTheme(root.ownerDocument).scheme
    const picture = wallpaperOf(wallpaper)
    const cached: CachedTheme = { id: theme.id, scheme, tokens, ...(picture ? { wallpaper: picture } : {}) }
    wearTheme(cached, root)
    keep(cached)
    if (dropped.length) console.warn(`Desk: theme ${theme.id} sets ${dropped.join(', ')}, which a theme may not; left out.`)
    source.applied?.(theme.id)
    return { ok: true, id: theme.id, scheme, dropped }
  })()
  latest = { id: theme.id, ticket, done }
  void done.finally(() => {
    if (latest?.ticket === ticket) latest = undefined
  })
  return done
}

/** Shows another picture with the theme already on, and keeps it with the theme: null for none. */
export function showWallpaper(picture: string | null, root: HTMLElement = document.documentElement): void {
  const kept = cachedTheme()
  const value = wallpaperOf(picture)
  if (value) root.style.setProperty('--desk-wallpaper', value)
  else root.style.removeProperty('--desk-wallpaper')
  if (!kept) return
  const { wallpaper: _, ...rest } = kept
  keep(value ? { ...rest, wallpaper: value } : rest)
}
