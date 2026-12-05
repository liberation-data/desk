import type { Look } from './look.js'

/*
 * ONE EVENT FOR EVERY CHANGE TO WHAT IS DRAWN, FOR CODE OUTSIDE REACT.
 *
 * Code that draws its own pixels (a canvas) must repaint when the colours change. Every source of a
 * change ends on the root: a host's theme and the person's choice stamp `data-theme`, a look stamps
 * `data-look`, and with neither the system's scheme shows through the stylesheet's media query. So one
 * watcher of those, not a dispatch from each path, sees them all, and fires only when the scheme or
 * look actually drawn has changed. The one change the root's attributes don't show is a host's theme
 * with new colours under the same scheme and look, so `applyTheme` says so itself (`themeChanged`).
 */

/** The event's name, on `document`. */
export const THEME_CHANGE = 'desk-themechange'

/** What a `desk-themechange` carries: the scheme and look now drawn. */
export interface ThemeChange {
  readonly scheme: 'light' | 'dark'
  readonly look: Look
}

const checks = new WeakMap<Document, (always?: boolean) => void>()

/**
 * The scheme and look drawn now, read as the stylesheet reads them: `data-theme` when it is light or dark,
 * else the system's; `data-look`, else `mac`, which is what desk.css draws without one.
 */
export function drawnTheme(doc: Document = document): ThemeChange {
  const root = doc.documentElement
  const set = root.dataset.theme
  const scheme = set === 'light' || set === 'dark' ? set : globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  return { scheme, look: (root.dataset.look as Look | undefined) ?? 'mac' }
}

/**
 * Starts firing `desk-themechange` on `doc` whenever the drawn scheme or look changes, once per change.
 * Desk starts it when a desk mounts or a theme is applied; calling it again does nothing.
 */
export function watchThemeChanges(doc: Document = document): void {
  if (checks.has(doc) || typeof MutationObserver === 'undefined') return
  let last = drawnTheme(doc)
  const check = (always?: boolean) => {
    const now = drawnTheme(doc)
    if (!always && now.scheme === last.scheme && now.look === last.look) return
    last = now
    doc.dispatchEvent(new CustomEvent<ThemeChange>(THEME_CHANGE, { detail: now }))
  }
  checks.set(doc, check)
  new MutationObserver(() => check()).observe(doc.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-look'] })
  globalThis.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => check())
}

/**
 * Fires `desk-themechange` now, if `doc` is watched, though the scheme and look are unchanged: for new
 * colours the root's attributes don't show. Synchronous, so the observer's later look finds nothing new
 * and a theme that also changed the scheme is still one event.
 */
export const themeChanged = (doc: Document = document): void => checks.get(doc)?.(true)
