/*
 * The colour scheme and the look a person chooses in Settings' Appearance, as this browser keeps them. They
 * are here, with no React, for a page's server-rendered `<head>` and for an app moving a choice it kept under
 * a key of its own: write it to these keys once, and Appearance shows and applies it.
 */

/** Light, dark, or the system's, which the stylesheet follows through `prefers-color-scheme`. */
export type ColorScheme = 'system' | 'light' | 'dark'

/** Where the chosen colour scheme is kept in localStorage: `light` or `dark`; absent for the system's. */
export const COLOR_SCHEME_KEY = 'desk.scheme'

/** Where the chosen look is kept in localStorage: `auto`, `mac`, `gnome` or `windows`; absent while the app's own stands. */
export const LOOK_KEY = 'desk.look'

/**
 * For the page's `<head>`, before anything paints: the remembered scheme on the root as `data-theme`, so a dark
 * choice does not open light for a moment while the app loads.
 */
export const COLOR_SCHEME_SCRIPT =
  `try{var s=localStorage.getItem(${JSON.stringify(COLOR_SCHEME_KEY)});if(s=="light"||s=="dark")document.documentElement.setAttribute("data-theme",s)}catch(e){}`
