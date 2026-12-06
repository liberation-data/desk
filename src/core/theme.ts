import type { Look } from './look.js'
import { TEXT_SCALE_TOKEN, textScaleOf } from './textSize.js'
import { drawnTheme, themeChanged, watchThemeChanges } from './themeChange.js'

/*
 * A LOOK ONE APP LENDS TO OTHERS.
 *
 * Some apps run inside something else: a framed page on the desk, or a whole Desk app hosted beside
 * others under one menu bar. Either way the person chose one look for the whole thing, so the app
 * inside should wear it, not whatever its author hard-coded.
 *
 * The theme travels as data. Its tokens are custom properties set on the receiving page's root, so
 * CSS that reads them follows with nothing written. Because the theme restyles somebody else's page,
 * it is checked before it is passed on (`checkTheme`): a value that could load something, or hide
 * part of the page behind an image from elsewhere, never crosses.
 */

/** A page's palette, as a framed app gets it: which way round it is, and custom properties to set. */
export interface AppTheme {
  readonly mode: 'light' | 'dark'
  /** Custom properties, named as they will be set: `{ '--desk-accent': '#3478f6' }`. */
  readonly tokens: Readonly<Record<string, string>>
}

/** A font the theme uses, for a page on another origin to load. */
export interface ThemeFont {
  readonly family: string
  /** A URL on the publisher's own origin, or a `data:` URI. */
  readonly src: string
  readonly weight?: string
  readonly style?: 'normal' | 'italic'
}

/** A whole desk's look: an `AppTheme`, plus the platform chrome, its fonts and its wallpaper. */
export interface DeskTheme extends AppTheme {
  readonly look: Look
  readonly fonts?: readonly ThemeFont[]
  /** A colour or gradient; or an image: a URL or path on the publisher's origin, or a `data:` image. */
  readonly wallpaper?: string
}

/**
 * A wallpaper that names an image, rather than being a colour or gradient: a `data:` URI, a URL on any
 * scheme with a host (an Electron app's `app://` too), or a path.
 */
export const isImageRef = (wallpaper: string): boolean => /^(data:|[a-z][\w+.-]*:\/\/|\/)/i.test(wallpaper)

/** A wallpaper as `--desk-wallpaper` holds it: an image as `url(…)`, a colour or gradient as it is. */
export const wallpaperValue = (wallpaper: string): string => (isImageRef(wallpaper) ? `url(${JSON.stringify(wallpaper)})` : wallpaper)

/**
 * The CSS functions a token may use: colours, maths, gradients and other custom properties. Nothing that loads.
 * Exported with the other parts of the check for a head script, which can't import `isPlainValue`.
 */
export const PLAIN_FUNCTIONS = [
  'rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'color', 'color-mix', 'light-dark',
  'var', 'calc', 'min', 'max', 'clamp',
  'linear-gradient', 'radial-gradient', 'conic-gradient', 'repeating-linear-gradient', 'repeating-radial-gradient',
]
const FUNCTIONS = new Set(PLAIN_FUNCTIONS)

/** The longest plain value: a palette's colour or gradient, with room to spare, and no more to check. */
export const MAX_PLAIN_VALUE = 300
/** The characters a plain value may hold: no backslash to escape with, and nothing that ends a declaration (`;`, `}`). */
export const PLAIN_CHARACTERS = /^[\w\s#.,%/'"+*()-]*$/

/**
 * Whether a custom property's value is plain: a colour, a length, a number, a font list or a gradient.
 * Only letters, digits, spaces and `#.,%/'"+-()*` may appear, every function is one of `FUNCTIONS`, and
 * nothing may escape, end the declaration or open a block. So `url(…)`, `image-set(…)`, `\75rl(` and
 * `red; background: …` are all refused.
 */
export function isPlainValue(value: string): boolean {
  if (value.length > MAX_PLAIN_VALUE || !PLAIN_CHARACTERS.test(value)) return false
  for (const match of value.matchAll(/([\w-]*)\s*\(/g)) {
    if (!FUNCTIONS.has((match[1] ?? '').toLowerCase())) return false
  }
  return true
}

/**
 * The part of a theme every hosted app wears whatever else it does: light or dark, the
 * platform chrome, and the text size. One desktop light and the next dark would look broken as they slide past each
 * other, so these are not the app's to decline. A new text size fires `desk-themechange`, as new colours do.
 */
export function applyThemeBasics(theme: Pick<DeskTheme, 'mode' | 'look'> & { readonly tokens?: DeskTheme['tokens'] }, root: HTMLElement = document.documentElement): void {
  const was = root.style.getPropertyValue(TEXT_SCALE_TOKEN)
  wearBasics(theme, root)
  // The root's attributes don't show a new text size, so it is said here, as `applyTheme` says new colours.
  if (root.style.getPropertyValue(TEXT_SCALE_TOKEN) !== was) themeChanged(root.ownerDocument)
}

function wearBasics(theme: Pick<DeskTheme, 'mode' | 'look'> & { readonly tokens?: DeskTheme['tokens'] }, root: HTMLElement): void {
  watchThemeChanges(root.ownerDocument)
  root.dataset.theme = theme.mode
  root.dataset.look = theme.look
  root.style.colorScheme = theme.mode
  // The text size too: one workspace's text larger than the next would read as a fault, and the person chose
  // it once, in the primary. A theme without one (from a Desk before text sizes) leaves the app's own.
  const scale = textScaleOf(theme.tokens?.[TEXT_SCALE_TOKEN])
  if (scale !== null) root.style.setProperty(TEXT_SCALE_TOKEN, String(scale))
}

const applied = new WeakMap<HTMLElement, { tokens: readonly string[]; fonts: FontFace[] }>()

/**
 * The token names `applyTheme` last set on the root, or null when it has set none there: for a named theme,
 * which must leave a host's tokens as they are when it takes its own off.
 */
export const appliedTokens = (root: HTMLElement = document.documentElement): readonly string[] | null => applied.get(root)?.tokens ?? null

/**
 * Wears a whole theme: the basics, every token on the root, its fonts, and its wallpaper as
 * `--desk-wallpaper`. Tokens a previous theme set and this one does not are removed, so switching
 * back and forth leaves nothing behind. The default way a hosted app takes the theme it is sent.
 * New colours under the same scheme and look still fire `desk-themechange`, for a canvas to repaint.
 */
export function applyTheme(theme: DeskTheme, root: HTMLElement = document.documentElement): void {
  const was = root.style.cssText
  // Without its own event: this one says any change once, at the end.
  wearBasics(theme, root)
  const before = applied.get(root)
  for (const name of before?.tokens ?? []) if (!(name in theme.tokens)) root.style.removeProperty(name)
  for (const [name, value] of Object.entries(theme.tokens)) root.style.setProperty(name, value)
  if (theme.wallpaper === undefined) root.style.removeProperty('--desk-wallpaper')
  else root.style.setProperty('--desk-wallpaper', wallpaperValue(theme.wallpaper))

  const fonts = root.ownerDocument.fonts as FontFaceSet | undefined
  for (const face of before?.fonts ?? []) fonts?.delete(face)
  const faces: FontFace[] = []
  if (fonts && typeof FontFace !== 'undefined') {
    for (const font of theme.fonts ?? []) {
      const face = new FontFace(font.family, `url(${JSON.stringify(font.src)})`, {
        ...(font.weight === undefined ? {} : { weight: font.weight }),
        ...(font.style === undefined ? {} : { style: font.style }),
      })
      fonts.add(face)
      faces.push(face)
    }
  }
  applied.set(root, { tokens: Object.keys(theme.tokens), fonts: faces })
  if (root.style.cssText !== was) themeChanged(root.ownerDocument)
}

/** The most tokens a theme may carry: `checkTheme` refuses more, and `appliedTheme` takes no more. */
export const MAX_THEME_TOKENS = 400

/** Desk's custom properties the page sets on its root: in rules on the root, and in the root's own style. */
function rootTokens(root: HTMLElement): Set<string> {
  const names = new Set<string>()
  const take = (style: CSSStyleDeclaration) => {
    for (let i = 0; i < style.length; i++) if (style[i]!.startsWith('--desk-')) names.add(style[i]!)
  }
  const walk = (sheet: { readonly cssRules: CSSRuleList } | null) => {
    let rules: CSSRule[]
    try {
      rules = Array.from(sheet?.cssRules ?? [])
    } catch {
      // Another origin's stylesheet can't be read, and sets none of Desk's tokens.
      return
    }
    for (const rule of rules) {
      if ('selectorText' in rule && /:root|html|\[data-(theme|look)/.test((rule as CSSStyleRule).selectorText)) take((rule as CSSStyleRule).style)
      // A block (@media, @layer, @supports) or an @import's sheet, such as desk.css imported by the app's own.
      else if ('cssRules' in rule || 'styleSheet' in rule) walk('styleSheet' in rule ? (rule as CSSImportRule).styleSheet : (rule as CSSGroupingRule))
    }
  }
  for (const sheet of Array.from(root.ownerDocument.styleSheets)) walk(sheet)
  take(root.style)
  return names
}

/**
 * The theme this page wears now, as data another page can wear: light or dark and the look as drawn,
 * and Desk's tokens as they apply on the root. Only what `checkTheme` would pass is taken: a token that
 * loads something (`url(…)`) is left out, and so are fonts, which the page loads its own way.
 */
export function appliedTheme(root: HTMLElement = document.documentElement): DeskTheme {
  const drawn = drawnTheme(root.ownerDocument)
  const computed = getComputedStyle(root)
  const tokens: Record<string, string> = {}
  for (const name of [...rootTokens(root)].sort()) {
    const value = computed.getPropertyValue(name).trim()
    if (value && isPlainValue(value) && Object.keys(tokens).length < MAX_THEME_TOKENS) tokens[name] = value
  }
  return { mode: drawn.scheme, look: drawn.look, tokens }
}
