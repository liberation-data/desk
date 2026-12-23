import { COLOR_SCHEME_SCRIPT } from '../../../src/core/scheme.js'
import { deskStorageKey } from '../../../src/core/storageKey.js'
import type { Look } from '../../../src/core/look.js'
import { storedChoice } from '../../../src/react/appearance.js'
import { catalogTheme, THEME_IDS } from './themes.js'

/*
 * What the catalog's switches keep: light or dark, the look and the theme the examples wear. Under the catalog's
 * own keys, not Appearance's `desk.scheme`, `desk.look` and `desk.theme`: those are the person's choices in every
 * Desk app on the same origin (src/core/storageKey.ts), and liberation-data.com may serve one beside the catalog.
 * Trying the Windows look here must not change it there, and a theme the catalog doesn't list must not be
 * forgotten here as an app forgets one its source no longer lists. They are kept through Desk's preference store
 * (`storedChoice`), so another tab of the catalog follows.
 */

/** Light or dark; absent to follow the system. */
export const CATALOG_SCHEME_KEY = deskStorageKey(undefined, 'catalog', 'scheme')
/** Mac, GNOME or Windows; absent for this device's own. */
export const CATALOG_LOOK_KEY = deskStorageKey(undefined, 'catalog', 'look')
/** A theme from ./themes by its id; absent for Desk's own. */
export const CATALOG_THEME_KEY = deskStorageKey(undefined, 'catalog', 'theme')

export const schemeChoice = storedChoice<'light' | 'dark'>(CATALOG_SCHEME_KEY, ['light', 'dark'])
export const lookChoice = storedChoice<Look>(CATALOG_LOOK_KEY, ['mac', 'gnome', 'windows'])
export const themeChoice = storedChoice<string>(CATALOG_THEME_KEY, THEME_IDS)

/**
 * For the pages' `<head>`, before the first paint: the person's text size as an app's head gives it
 * (`COLOR_SCHEME_SCRIPT`), then the kept theme or else the kept light or dark, and the kept look, so a page
 * opens as the last one was left. The themes travel in the script, so nothing is read but an id.
 */
export function catalogHeadScript(): string {
  const themes = Object.fromEntries(
    THEME_IDS.map(id => {
      const { scheme, tokens } = catalogTheme(id)!
      return [id, { scheme, tokens }]
    }),
  )
  return (
    COLOR_SCHEME_SCRIPT +
    `;try{var r=document.documentElement,s=r.style,T=${JSON.stringify(themes)},g=function(k){return localStorage.getItem(k)},` +
    `i=g(${JSON.stringify(CATALOG_THEME_KEY)}),c=g(${JSON.stringify(CATALOG_SCHEME_KEY)}),l=g(${JSON.stringify(CATALOG_LOOK_KEY)}),t,k;` +
    `if(Object.prototype.hasOwnProperty.call(T,i)){t=T[i];for(k in t.tokens)s.setProperty(k,t.tokens[k]);r.setAttribute("data-theme",t.scheme);s.colorScheme=t.scheme}` +
    `else if(c=="light"||c=="dark")r.setAttribute("data-theme",c);else r.removeAttribute("data-theme");` +
    `if(l=="mac"||l=="gnome"||l=="windows")r.setAttribute("data-look",l)}catch(e){}`
  )
}
