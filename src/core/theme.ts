import type { Look } from './look.js'
import { themeChanged, watchThemeChanges } from './themeChange.js'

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

/**
 * The part of a theme every hosted app wears whatever else it does: light or dark, and the
 * platform chrome. One desktop light and the next dark would look broken as they slide past each
 * other, so these are not the app's to decline.
 */
export function applyThemeBasics(theme: Pick<DeskTheme, 'mode' | 'look'>, root: HTMLElement = document.documentElement): void {
  watchThemeChanges(root.ownerDocument)
  root.dataset.theme = theme.mode
  root.dataset.look = theme.look
  root.style.colorScheme = theme.mode
}

const applied = new WeakMap<HTMLElement, { tokens: readonly string[]; fonts: FontFace[] }>()

/**
 * Wears a whole theme: the basics, every token on the root, its fonts, and its wallpaper as
 * `--desk-wallpaper`. Tokens a previous theme set and this one does not are removed, so switching
 * back and forth leaves nothing behind. The default way a hosted app takes the theme it is sent.
 * New colours under the same scheme and look still fire `desk-themechange`, for a canvas to repaint.
 */
export function applyTheme(theme: DeskTheme, root: HTMLElement = document.documentElement): void {
  const was = root.style.cssText
  applyThemeBasics(theme, root)
  const before = applied.get(root)
  for (const name of before?.tokens ?? []) if (!(name in theme.tokens)) root.style.removeProperty(name)
  for (const [name, value] of Object.entries(theme.tokens)) root.style.setProperty(name, value)
  if (theme.wallpaper === undefined) root.style.removeProperty('--desk-wallpaper')
  else root.style.setProperty('--desk-wallpaper', isImageRef(theme.wallpaper) ? `url(${JSON.stringify(theme.wallpaper)})` : theme.wallpaper)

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
