import { isImageRef, isPlainValue, MAX_THEME_TOKENS } from '../core/theme.js'
import type { DeskTheme, ThemeFont } from '../core/theme.js'
import type { Look } from '../core/look.js'
import { ASSET_PREFIX, assetName } from '../core/hosted.js'

/*
 * CHECKING A THEME BEFORE IT RESTYLES SOMEBODY ELSE'S PAGE.
 *
 * A host passes the primary's theme to every other app, and each sets its tokens on its own root. A
 * value that could load something — `url(…)`, `image-set(…)`, a font from elsewhere — would let one
 * app make the others fetch from wherever it liked, or lay an image over part of them. So the host
 * checks the theme first, and passes on only a copy built from what passed.
 */

/** A theme fit to pass on, as a fresh copy, or why it is not. */
export type ThemeCheck = { readonly ok: true; readonly theme: DeskTheme } | { readonly ok: false; readonly reason: string }

const LOOKS: readonly string[] = ['mac', 'gnome', 'windows']

export { isPlainValue }

/** The most fonts a theme may have: with its wallpaper, also how many assets an app may ask for at once. */
export const MAX_FONTS = 16

/**
 * Whether `url` is on `origin`: the same scheme and host. Compared by hand rather than by `URL.origin`,
 * which is `'null'` for every scheme a browser does not know (an Electron app's `app://` among them,
 * and `javascript:` too), so it would take any of them for any other. A URL with no host is on none.
 */
export function onOrigin(url: URL, origin: string): boolean {
  const own = new URL(origin)
  return url.host !== '' && url.protocol === own.protocol && url.host === own.host
}

/**
 * `src` as a URL safe to put in CSS, when it is a `data:` URI of one of `kinds` or a URL on `origin`;
 * null otherwise. A URL comes back resolved and percent-encoded, so it holds no quote.
 */
export function fromOriginOrData(src: string, origin: string, kinds: RegExp): string | null {
  if (src.startsWith('data:')) return kinds.test(src.slice(5)) && !/["\\\s]/.test(src) ? src : null
  try {
    const url = new URL(src, origin)
    return onOrigin(url, origin) ? url.href : null
  } catch {
    return null
  }
}

const FONT_DATA = /^(font\/|application\/(font|x-font|octet-stream))/i
export const IMAGE_DATA = /^image\/(png|jpeg|webp|avif|gif)[;,]/i
/** A font family as CSS names one: words, spaces and hyphens, nothing to quote or escape. */
const FAMILY = /^[\w -]{1,80}$/

/** `src` as it is passed on when it names one of the host's `assets` (`asset:<name>`), else null. */
const listedAsset = (src: string, assets: readonly string[]): string | null => {
  const name = assetName(src)
  return name !== null && assets.includes(name) ? src : null
}

/**
 * Checks a theme published by `origin` before it is passed to other pages, and returns a copy with
 * only the fields a `DeskTheme` has. Tokens must be custom properties with plain values
 * (`isPlainValue`); fonts and an image wallpaper must come from `origin`, be `data:` URIs, or name one
 * of the host's own `assets` (`asset:<name>`), which is how they reach the other apps.
 */
export function checkTheme(value: unknown, origin: string, assets: readonly string[] = []): ThemeCheck {
  const fail = (reason: string): ThemeCheck => ({ ok: false, reason })
  if (typeof value !== 'object' || value === null) return fail('not an object')
  const theme = value as Record<string, unknown>
  if (theme.mode !== 'light' && theme.mode !== 'dark') return fail('mode must be light or dark')
  if (typeof theme.look !== 'string' || !LOOKS.includes(theme.look)) return fail('look must be mac, gnome or windows')
  if (typeof theme.tokens !== 'object' || theme.tokens === null) return fail('tokens must be an object')
  const entries = Object.entries(theme.tokens as Record<string, unknown>)
  if (entries.length > MAX_THEME_TOKENS) return fail('too many tokens')
  const tokens: Record<string, string> = {}
  for (const [name, token] of entries) {
    if (!/^--[\w-]+$/.test(name)) return fail(`${name} is not a custom property`)
    if (typeof token !== 'string' || !isPlainValue(token)) return fail(`${name} is not a plain value`)
    tokens[name] = token
  }

  let fonts: ThemeFont[] | undefined
  if (theme.fonts !== undefined) {
    if (!Array.isArray(theme.fonts) || theme.fonts.length > MAX_FONTS) return fail('fonts must be a short list')
    fonts = []
    for (const font of theme.fonts as unknown[]) {
      const f = font as Record<string, unknown> | null
      if (typeof f?.family !== 'string' || !FAMILY.test(f.family)) return fail('a font family is not plain')
      const src = typeof f.src === 'string' ? listedAsset(f.src, assets) ?? fromOriginOrData(f.src, origin, FONT_DATA) : null
      if (src === null) return fail(`font ${f.family} is not from the publisher`)
      if (f.weight !== undefined && (typeof f.weight !== 'string' || !/^\d{3}( \d{3})?$|^(normal|bold)$/.test(f.weight))) return fail(`font ${f.family} has a bad weight`)
      if (f.style !== undefined && f.style !== 'normal' && f.style !== 'italic') return fail(`font ${f.family} has a bad style`)
      fonts.push({
        family: f.family,
        src,
        ...(f.weight === undefined ? {} : { weight: f.weight as string }),
        ...(f.style === undefined ? {} : { style: f.style as 'normal' | 'italic' }),
      })
    }
  }

  let wallpaper: string | undefined
  if (theme.wallpaper !== undefined) {
    if (typeof theme.wallpaper !== 'string') return fail('wallpaper must be a string')
    const image =
      theme.wallpaper.startsWith(ASSET_PREFIX) ? listedAsset(theme.wallpaper, assets)
      : isImageRef(theme.wallpaper) ? fromOriginOrData(theme.wallpaper, origin, IMAGE_DATA)
      : isPlainValue(theme.wallpaper) ? theme.wallpaper
      : null
    if (image === null) return fail('wallpaper is not from the publisher')
    wallpaper = image
  }

  return {
    ok: true,
    theme: {
      mode: theme.mode,
      look: theme.look as Look,
      tokens,
      ...(fonts === undefined ? {} : { fonts }),
      ...(wallpaper === undefined ? {} : { wallpaper }),
    },
  }
}

