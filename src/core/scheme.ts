/*
 * The colour scheme and the look a person chooses in Settings' Appearance, as this browser keeps them. They
 * are here, with no React, for a page's server-rendered `<head>` and for an app moving a choice it kept under
 * a key of its own: write it to these keys once, and Appearance shows and applies it.
 */

/** Light, dark, or the system's, which the stylesheet follows through `prefers-color-scheme`. */
export type ColorScheme = 'system' | 'light' | 'dark'

/**
 * Where the chosen colour scheme is kept in localStorage: `light`, `dark` or `system`. Absent while the app's
 * own default stands (`appearance.defaultScheme`, the system's unless it says otherwise).
 */
export const COLOR_SCHEME_KEY = 'desk.scheme'

/** Where the chosen look is kept in localStorage: `auto`, `mac`, `gnome` or `windows`; absent while the app's own stands. */
export const LOOK_KEY = 'desk.look'

/** Where the chosen text size is kept: a scale from `TEXT_SCALES`, absent for 1. Here, with no imports, for the head script. */
export const TEXT_SCALE_KEY = 'desk.textScale'

/** The token every text size derives from. */
export const TEXT_SCALE_TOKEN = '--desk-text-scale'

/** The text sizes offered, as browsers' zoom steps: 90% to 150%. */
export const TEXT_SCALES = [0.9, 1, 1.1, 1.25, 1.5] as const

/**
 * For the page's `<head>`, before anything paints: the remembered scheme on the root as `data-theme`, or the
 * app's default when none is remembered, so a dark choice does not open light for a moment while the app
 * loads. Give it the same `defaultScheme` as Appearance. The remembered text size goes on too, so text
 * does not jump as the app loads.
 */
export function colorSchemeScript(defaultScheme: ColorScheme = 'system'): string {
  return (
    `try{var s=localStorage.getItem(${JSON.stringify(COLOR_SCHEME_KEY)});if(s!="light"&&s!="dark"&&s!="system")s=${JSON.stringify(defaultScheme)};` +
    `var r=document.documentElement;if(s=="light"||s=="dark")r.setAttribute("data-theme",s);else r.removeAttribute("data-theme");` +
    `var t=localStorage.getItem(${JSON.stringify(TEXT_SCALE_KEY)});if(${JSON.stringify(TEXT_SCALES.filter(x => x !== 1).map(String))}.indexOf(t)>=0)r.style.setProperty(${JSON.stringify(TEXT_SCALE_TOKEN)},t)}catch(e){}`
  )
}

/** The head script for an app whose default is the system's scheme: `colorSchemeScript()`. */
export const COLOR_SCHEME_SCRIPT = colorSchemeScript()
