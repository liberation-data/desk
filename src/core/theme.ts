import type { Look } from './look.js'
import { sayingNewScale, TEXT_SCALE_TOKEN, textScaleOf } from './textSize.js'
import { drawnTheme, themeChanged, watchThemeChanges } from './themeChange.js'
import { assetName, hostAsset } from './hosted.js'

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
 * The CSS functions a token may use with any plain arguments: colours, maths, gradients and other custom
 * properties. Nothing that loads. An easing, `cubic-bezier()`, is not among them: it is checked on its own
 * (`PLAIN_EASING`), so that it takes numbers alone. Exported with the other parts of the check for a head
 * script, which can't import `isPlainValue`.
 */
export const PLAIN_FUNCTIONS = [
  'rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'color', 'color-mix', 'light-dark',
  'var', 'calc', 'min', 'max', 'clamp',
  'linear-gradient', 'radial-gradient', 'conic-gradient', 'repeating-linear-gradient', 'repeating-radial-gradient',
]
const FUNCTIONS = new Set(PLAIN_FUNCTIONS)

/*
 * A host's easing (`--desk-ease`) crosses to the apps it hosts as the durations do (#637). It is read from
 * where `cubic-bezier` begins, as the function `isPlainValue` found there: exactly four plain decimal numbers
 * (no unit, exponent, `var()`, `calc()` or any other function), x1 and x2 from 0 to 1 as CSS requires, y1 and
 * y2 any. `steps()` and `linear()` are not taken.
 */
const UNIT_NUMBER = String.raw`\+?(?:0*1(?:\.0+)?|0+(?:\.\d+)?|0*\.\d+)`
const ANY_NUMBER = String.raw`[+-]?(?:\d+(?:\.\d+)?|\.\d+)`
/** A `cubic-bezier()` of four numbers, from its name to its `)`. Exported for the head script, as `PLAIN_FUNCTIONS` is. */
export const PLAIN_EASING = new RegExp(
  String.raw`^cubic-bezier\s*\(\s*${UNIT_NUMBER}\s*,\s*${ANY_NUMBER}\s*,\s*${UNIT_NUMBER}\s*,\s*${ANY_NUMBER}\s*\)`,
  'i',
)

/** The longest plain value: a palette's colour or gradient, with room to spare, and no more to check. */
export const MAX_PLAIN_VALUE = 300
/** The characters a plain value may hold: no backslash to escape with, and nothing that ends a declaration (`;`, `}`). */
export const PLAIN_CHARACTERS = /^[\w\s#.,%/'"+*()-]*$/

/**
 * Whether a custom property's value is plain: a colour, a length, a number, a font list, a gradient or an easing.
 * Only letters, digits, spaces and `#.,%/'"+-()*` may appear, every function is one of `FUNCTIONS` or a
 * `cubic-bezier()` of four numbers (`PLAIN_EASING`), and nothing may escape, end the declaration or open a
 * block. So `url(…)`, `image-set(…)`, `\75rl(`, `cubic-bezier(var(--x), …)` and `red; background: …` are all refused.
 */
export function isPlainValue(value: string): boolean {
  if (value.length > MAX_PLAIN_VALUE || !PLAIN_CHARACTERS.test(value)) return false
  // Every `(` with the name before it (none for a bare one): each is a function, and each must be plain.
  for (const match of value.matchAll(/([\w-]*)\s*\(/g)) {
    const name = (match[1] ?? '').toLowerCase()
    if (name === 'cubic-bezier' ? !PLAIN_EASING.test(value.slice(match.index)) : !FUNCTIONS.has(name)) return false
  }
  return true
}

/**
 * The part of a theme every hosted app wears whatever else it does: light or dark, the
 * platform chrome, and the text size. One desktop light and the next dark would look broken as they slide past each
 * other, so these are not the app's to decline. A new text size fires `desk-themechange`, as new colours do.
 */
export function applyThemeBasics(theme: Pick<DeskTheme, 'mode' | 'look'> & { readonly tokens?: DeskTheme['tokens'] }, root: HTMLElement = document.documentElement): void {
  // The root's attributes don't show a new text size, so it is said here, as `applyTheme` says new colours.
  sayingNewScale(root, () => wearBasics(theme, root))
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

/**
 * What `applyTheme` last put on a root: its token names, the fonts it added (those from host assets also by
 * the font they wear), a wallpaper it made from a host asset (to revoke when it goes), and the host assets the
 * theme named, which `appliedTheme` passes on.
 */
interface Applied {
  readonly tokens: readonly string[]
  readonly fonts: FontFace[]
  readonly hosted: Map<string, FontFace>
  picture?: string
  readonly assets: Pick<DeskTheme, 'fonts' | 'wallpaper'>
}

const applied = new WeakMap<HTMLElement, Applied>()

/**
 * The token names `applyTheme` last set on the root, or null when it has set none there: for a named theme,
 * which must leave a host's tokens as they are when it takes its own off.
 */
export const appliedTokens = (root: HTMLElement = document.documentElement): readonly string[] | null => applied.get(root)?.tokens ?? null

/**
 * Wears a whole theme: the basics, every token on the root but the type ramp's steps and the control heights (the page works those out), its fonts, and its wallpaper as
 * `--desk-wallpaper` (with none, a `--desk-wallpaper` token stands, as `appliedTheme` sends a colour or
 * gradient). Tokens a previous theme set and this one does not are removed, so switching back and forth
 * leaves nothing behind. The default way a hosted app takes the theme it is sent.
 * New colours under the same scheme and look still fire `desk-themechange`, for a canvas to repaint.
 * A font or wallpaper named as one of the host's own assets (`asset:<name>`) is asked of the connected
 * host and worn when it comes, unless another theme was worn meanwhile; with no host, it is left off. One
 * already worn stays as it is while the next theme names it too.
 */
export function applyTheme(theme: DeskTheme, root: HTMLElement = document.documentElement): void {
  const was = root.style.cssText
  // Without its own event: this one says any change once, at the end.
  wearBasics(theme, root)
  const before = applied.get(root)
  // The wallpaper is left to its own step below, which knows a picture already worn.
  for (const name of before?.tokens ?? []) if (!(name in theme.tokens) && name !== '--desk-wallpaper') root.style.removeProperty(name)
  // The text size is the basics', held to their limits; the ramp's steps and control heights this page works out itself, from that size and
  // the ramp it asks for, whatever a host on an older Desk still sends (desk#609, desk#629); a wallpaper field wins over a token,
  // a picture already worn too.
  for (const [name, value] of Object.entries(theme.tokens))
    if (name !== TEXT_SCALE_TOKEN && !RAMP_TOKEN.test(name) && (name !== '--desk-wallpaper' || theme.wallpaper === undefined)) root.style.setProperty(name, value)
  const picture = theme.wallpaper === undefined ? null : assetName(theme.wallpaper)
  // The host's assets this page wears already stay as they are when the next theme (new colours, say) names
  // them too: asked for again, they would blink off until they came.
  const kept = picture !== null && before?.assets.wallpaper === theme.wallpaper ? before?.picture : undefined
  if (before?.picture && kept === undefined) URL.revokeObjectURL(before.picture)
  if (kept === undefined && (theme.wallpaper !== undefined || !Object.hasOwn(theme.tokens, '--desk-wallpaper'))) {
    if (theme.wallpaper === undefined || picture !== null) root.style.removeProperty('--desk-wallpaper')
    else root.style.setProperty('--desk-wallpaper', wallpaperValue(theme.wallpaper))
  }

  const fonts = root.ownerDocument.fonts as FontFaceSet | undefined
  const now: Applied = {
    // What it set: a step it didn't wear isn't its to take off, nor the host's to a named theme coming off.
    tokens: Object.keys(theme.tokens).filter(name => !RAMP_TOKEN.test(name)),
    fonts: [],
    hosted: new Map(),
    ...(kept === undefined ? {} : { picture: kept }),
    assets: {
      ...(picture === null ? {} : { wallpaper: theme.wallpaper! }),
      fonts: (theme.fonts ?? []).filter(font => assetName(font.src) !== null),
    },
  }
  applied.set(root, now)
  // A late answer is for this theme only: once another is worn, it is dropped.
  const current = () => applied.get(root) === now
  if (fonts && typeof FontFace !== 'undefined') {
    for (const font of theme.fonts ?? []) {
      const descriptors = { ...(font.weight === undefined ? {} : { weight: font.weight }), ...(font.style === undefined ? {} : { style: font.style }) }
      const key = JSON.stringify([font.family, font.src, font.weight, font.style])
      const name = assetName(font.src)
      const keep = (face: FontFace) => {
        now.fonts.push(face)
        if (name !== null) now.hosted.set(key, face)
      }
      const add = (face: FontFace) => {
        fonts.add(face)
        keep(face)
      }
      const worn = name === null ? undefined : before?.hosted.get(key)
      if (name === null) add(new FontFace(font.family, `url(${JSON.stringify(font.src)})`, descriptors))
      else if (worn) keep(worn)
      else
        void hostAsset(name).then(asset => {
          if (asset && asset.type.startsWith('font/') && current()) add(new FontFace(font.family, asset.bytes, descriptors))
        })
    }
  }
  for (const face of before?.fonts ?? []) if (!now.fonts.includes(face)) fonts?.delete(face)
  if (picture !== null && kept === undefined)
    void hostAsset(picture).then(asset => {
      if (!asset || !asset.type.startsWith('image/') || !current() || typeof URL.createObjectURL !== 'function') return
      now.picture = URL.createObjectURL(new Blob([asset.bytes], { type: asset.type }))
      root.style.setProperty('--desk-wallpaper', `url(${JSON.stringify(now.picture)})`)
      themeChanged(root.ownerDocument)
    })
  if (root.style.cssText !== was) themeChanged(root.ownerDocument)
}

/** The most tokens a theme may carry: `checkTheme` refuses more, and `appliedTheme` takes no more. */
export const MAX_THEME_TOKENS = 400

/**
 * Desk's optional inputs: tokens an app or a theme may set, which Desk only reads, as `var(--desk-accent-fill, …)`,
 * and never declares (declared on the root, they would break those fallbacks). No rule on the root names them, so
 * `appliedTheme` asks for each by name.
 */
export const THEME_INPUTS: readonly string[] = ['--desk-accent-fill', '--desk-link-ink', '--desk-control-edge', '--desk-menubar-glass', '--desk-stage-ink', '--desk-segment-thumb']

/**
 * The tokens Desk works out on each part that paints them, from the accent and the inputs there (tokens.css's shared
 * derivation rule, whose list starts with `:root`). Read on the page, they are the root's, stale for an accent set
 * below it, and every receiver works them out again: `appliedTheme` leaves them out.
 */
export const DERIVED_TOKENS: readonly string[] = ['--desk-accent-filled', '--desk-focus-ring', '--desk-link', '--desk-accent-mark']

/**
 * The steps of the type ramp (`--desk-text-body`, …) and the control heights that follow it (desk#629), which every page
 * works out from the text size the theme carries (`--desk-text-scale`) and from the ramp it asks for itself (desk#609):
 * `appliedTheme` leaves them out, as it does the derived tokens, so a host's sizes, worn on a hosted app's root, don't
 * stand over the touch ramp that app asked for; `applyTheme` doesn't wear them either, when a host on an older Desk
 * still sends them.
 */
const RAMP_TOKEN = /^--desk-(text-(?!scale$)|control-height(-small)?$)/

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
 * and Desk's tokens as they apply on the root, with the inputs set there (`THEME_INPUTS`) but not the tokens
 * Desk works out on each part (`DERIVED_TOKENS`) nor the type ramp's steps and the control heights, which the page wearing it works out again. Only what
 * `checkTheme` would pass is taken: a token that loads something (`url(…)`) is left out, and so are fonts,
 * which the page loads its own way, except the host's own assets a worn theme named (`asset:<name>`), which go
 * by name.
 */
export function appliedTheme(root: HTMLElement = document.documentElement): DeskTheme {
  const drawn = drawnTheme(root.ownerDocument)
  const computed = getComputedStyle(root)
  const tokens: Record<string, string> = {}
  const names = rootTokens(root)
  for (const name of DERIVED_TOKENS) names.delete(name)
  for (const name of names) if (RAMP_TOKEN.test(name)) names.delete(name)
  for (const name of THEME_INPUTS) names.add(name)
  for (const name of [...names].sort()) {
    const value = computed.getPropertyValue(name).trim()
    if (value && isPlainValue(value) && Object.keys(tokens).length < MAX_THEME_TOKENS) tokens[name] = value
  }
  // The host's assets it wears go on by name: the other apps ask the host for them, as this page did.
  const { fonts, wallpaper } = applied.get(root)?.assets ?? {}
  return { mode: drawn.scheme, look: drawn.look, tokens, ...(fonts?.length ? { fonts } : {}), ...(wallpaper === undefined ? {} : { wallpaper }) }
}
