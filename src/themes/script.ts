import { MAX_PLAIN_VALUE, MAX_THEME_TOKENS, PLAIN_CHARACTERS, PLAIN_EASING, PLAIN_FUNCTIONS } from '../core/theme.js'
import { THEME_KEY, THEME_RESERVED, THEME_TOKEN, WALLPAPER_URL } from './keys.js'

/**
 * For the page's `<head>`, after `colorSchemeScript()`, before anything paints: the named theme kept last
 * time (its scheme, tokens and wallpaper) on the root, so the first frame wears it rather than the app's
 * stylesheet for a moment. It reads localStorage, where Desk writes the preference store's copy.
 *
 * The tokens were checked before they were kept, and are checked again here, by the same rules: the copy
 * may have come from the app's own store, written on another device or by a server, and this script puts
 * it on before any of Desk's code could look at it. The rules travel as constants, not as code, so the
 * script and `isPlainValue` cannot drift apart.
 *
 * It does nothing in a page with the frame bridge (`window.desk`): an `AppFrame`'s page wears its frame's
 * theme. `withAppBridge` puts the bridge first in the `<head>`, and it sets `window.desk` as it runs, so
 * it is there before this script. A hosted desk app (`globalThis.deskHost`) can't be told from the primary
 * this early, so it wears its own named theme until its host's arrives, as `colorSchemeScript` does with
 * the scheme; `useNamedThemes` then takes it off.
 */
export function themeScript(): string {
  const plain =
    `p=function(v){if(typeof v!="string"||v.length>${MAX_PLAIN_VALUE}||!${PLAIN_CHARACTERS}.test(v))return!1;` +
    String.raw`var m,f,x=/([\w-]*)\s*\(/g;while(m=x.exec(v)){f=m[1].toLowerCase();` +
    `if(f=="cubic-bezier"?!${PLAIN_EASING}.test(v.slice(m.index)):F.indexOf(f)<0)return!1}return!0}`
  return (
    `if(!window.desk)try{var c=JSON.parse(localStorage.getItem(${JSON.stringify(THEME_KEY)})),r=document.documentElement,s=r.style,` +
    `F=${JSON.stringify(PLAIN_FUNCTIONS)},R=${JSON.stringify(THEME_RESERVED)},n=0,k,w,${plain};` +
    // Only a theme `cachedTheme` reads as one: the app's code takes off what it wears, and nothing else.
    `if(c&&typeof c.id=="string"&&(c.scheme=="light"||c.scheme=="dark")&&c.tokens&&typeof c.tokens=="object"){` +
    String.raw`for(k in c.tokens)if(n<${MAX_THEME_TOKENS}&&${THEME_TOKEN}.test(k)&&R.indexOf(k)<0&&p(c.tokens[k])){s.setProperty(k,c.tokens[k]);n++}` +
    `r.setAttribute("data-theme",c.scheme);s.colorScheme=c.scheme;` +
    `w=c.wallpaper;if(typeof w=="string"&&(${WALLPAPER_URL}.test(w)||p(w)))s.setProperty("--desk-wallpaper",w)}}catch(e){}`
  )
}
