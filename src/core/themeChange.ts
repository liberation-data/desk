import { deviceLook } from './look.js'
import type { Look } from './look.js'

/*
 * ONE EVENT FOR EVERY CHANGE TO WHAT IS DRAWN, FOR CODE OUTSIDE REACT.
 *
 * Code that draws its own pixels (a canvas) must repaint when the colours change. Every source of a
 * change ends on the root: a host's theme and the person's choice stamp `data-theme`, a look stamps
 * `data-look`, and with neither the system's scheme shows through the stylesheet's media query. So one
 * watcher of those, not a dispatch from each path, sees them all, and fires only when the scheme or
 * look actually drawn has changed.
 */

/** The event's name, on `document`. */
export const THEME_CHANGE = 'desk-themechange'

/** What a `desk-themechange` carries: the scheme and look now drawn. */
export interface ThemeChange {
  readonly scheme: 'light' | 'dark'
  readonly look: Look
}

const watched = new WeakSet<Document>()

/** The scheme and look drawn now: `data-theme`, else the system's; `data-look`, else the device's. */
export function drawnTheme(doc: Document = document): ThemeChange {
  const root = doc.documentElement
  const set = root.dataset.theme
  const scheme = set === 'light' || set === 'dark' ? set : globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  return { scheme, look: (root.dataset.look as Look | undefined) ?? deviceLook() }
}

/**
 * Starts firing `desk-themechange` on `doc` whenever the drawn scheme or look changes, once per change.
 * Desk starts it when a desk mounts or a theme is applied; calling it again does nothing.
 */
export function watchThemeChanges(doc: Document = document): void {
  if (watched.has(doc) || typeof MutationObserver === 'undefined') return
  watched.add(doc)
  let last = drawnTheme(doc)
  const check = () => {
    const now = drawnTheme(doc)
    if (now.scheme === last.scheme && now.look === last.look) return
    last = now
    doc.dispatchEvent(new CustomEvent<ThemeChange>(THEME_CHANGE, { detail: now }))
  }
  new MutationObserver(check).observe(doc.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-look'] })
  globalThis.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', check)
}
