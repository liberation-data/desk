/*
 * Where named themes keep what they remember, in Desk's preference store, and the rules a kept theme is
 * checked by again: here, with no imports, so the head script can share them.
 */

/** The theme now on, kept for the next first paint: `{ id, scheme, tokens, wallpaper? }` as JSON. */
export const THEME_KEY = 'desk.theme'

/** How often the theme changes by itself: `hourly`, `daily` or `weekly`; absent for never. */
export const THEME_ROTATION_KEY = 'desk.theme.rotation'

/** Which picture the desk shows: `own` (the person's) or `none`; absent for the theme's own. */
export const THEME_WALLPAPER_KEY = 'desk.theme.wallpaper'

/** A name a theme may set: one of Desk's own custom properties. */
export const THEME_TOKEN = /^--desk-[\w-]+$/

/** Tokens a theme may not set: the wallpaper and the text size are the person's choices, not the palette's. */
export const THEME_RESERVED: readonly string[] = ['--desk-wallpaper', '--desk-text-scale']

/** A picture as `wallpaperValue` writes it: a quoted URL with nothing in it to escape. */
export const WALLPAPER_URL = /^url\("[^"\\]*"\)$/
