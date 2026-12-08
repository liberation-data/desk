/*
 * THE APP'S FIRST SCREEN, DRAWN BEFORE THE APP CAN DRAW.
 *
 * A host that starts an app's backend on first use has nothing of the app's to show for those first seconds: its
 * page isn't served yet. The app declares its splash in its launch marker (`deskHost.splash`, README "Launching a
 * hosted app"), the host draws it from that (`hostSplashPage`, desk/host), and the app shows the same thing as its
 * own first screen (`<Splash>`, desk/react) until its desk is ready. Both draw THIS markup with THIS style sheet, so
 * the handover from the host's page to the app's has no seam.
 *
 * The style uses system colours only (Canvas, CanvasText): the host's page has no Desk theme, and the app's first
 * screen comes before one is applied.
 */

/** What an app's marker says about its splash, as a host or the app passes it on. */
export interface SplashSpec {
  /** The app's name on the card. */
  readonly title: string
  /** A CSS hex colour (`#rgb` or `#rrggbb`), the ground under everything. */
  readonly background?: string
  /** The picture over the ground: a URL the page may load (the host's page takes a `data:` URL only). */
  readonly image?: string
  /** The card's mark, the app's icon: a URL as for `image`. */
  readonly icon?: string
}

/** The marker's `splash`, once checked: what a host reads from `package.json` before it reads any file. */
export interface SplashMarker {
  readonly background?: string
  /** Relative to the app's directory; the host applies the same rules as for `icon`. */
  readonly image?: string
  readonly title?: string
}

/** The longest `title` checkSplash keeps, in UTF-16 units: a name for one line of the card, not a sentence. */
export const MAX_SPLASH_TITLE = 64
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/

/** Whether `path` is relative and stays inside the app's directory, by its text: links are the host's to check. */
function insidePath(path: string): boolean {
  if (path === '' || path.startsWith('/') || path.startsWith('\\') || /^[a-z]:/i.test(path) || CONTROL.test(path)) return false
  return !path.split(/[\\/]/).includes('..')
}

/**
 * The marker's `splash`, checked: what is malformed is left out, so a host draws the rest, as it draws no icon for a
 * bad `icon`. Null when there is no splash, or nothing in it is usable.
 */
export function checkSplash(value: unknown): SplashMarker | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const { background, image, title } = value as Record<string, unknown>
  const checked: { background?: string; image?: string; title?: string } = {}
  if (typeof background === 'string' && HEX.test(background)) checked.background = background
  if (typeof image === 'string' && insidePath(image)) checked.image = image
  if (typeof title === 'string' && title.trim() !== '' && title.length <= MAX_SPLASH_TITLE && !CONTROL.test(title)) checked.title = title.trim()
  return Object.keys(checked).length > 0 ? checked : null
}

/** Shared by the host's page and `<Splash>`: change one and both change. */
export const SPLASH_CSS = `
.desk-splash{position:fixed;inset:0;display:grid;place-items:center;color-scheme:light dark;background:var(--desk-splash-ground,Canvas);background-size:cover;background-position:center;font:15px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;color:CanvasText;overflow:hidden}
.desk-splash-card{display:grid;justify-items:center;gap:14px;box-sizing:border-box;min-width:min(220px,100%);max-width:calc(100vw - 32px);padding:28px 36px 24px;border-radius:22px;background:color-mix(in srgb,Canvas 74%,transparent);border:1px solid color-mix(in srgb,CanvasText 14%,transparent);backdrop-filter:blur(24px) saturate(1.4);box-shadow:0 18px 48px rgb(0 0 0/.22)}
.desk-splash-icon{width:64px;height:64px;object-fit:contain}
.desk-splash-title{margin:0;font-size:17px;font-weight:600;text-align:center;overflow-wrap:anywhere}
.desk-splash-bar{position:relative;width:160px;height:4px;border-radius:2px;overflow:hidden;background:color-mix(in srgb,CanvasText 12%,transparent)}
.desk-splash-bar::after{content:"";position:absolute;inset:0;width:40%;border-radius:2px;background:color-mix(in srgb,CanvasText 55%,transparent);animation:desk-splash-sweep 1.4s ease-in-out infinite}
@keyframes desk-splash-sweep{from{transform:translateX(-100%)}to{transform:translateX(250%)}}
@media (prefers-reduced-motion:reduce){.desk-splash-bar::after{animation:none;width:100%;opacity:.5}}
@media (forced-colors:active){.desk-splash-bar{border:1px solid CanvasText}.desk-splash-bar::after{background:CanvasText}}
`.trim()

/** The splash's ground: its colour, with the picture over it. A URL is quoted, so it can't end the declaration. */
export function splashGround(spec: SplashSpec): string {
  const colour = spec.background !== undefined && HEX.test(spec.background) ? spec.background : 'Canvas'
  return spec.image !== undefined ? `url(${JSON.stringify(spec.image)}) center/cover no-repeat,${colour}` : colour
}

/** Text made safe for HTML, in an element or a quoted attribute. */
export const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)

/** The splash as HTML: what the host's page holds, and what `<Splash>` renders, element for element. */
export function splashMarkup(spec: SplashSpec): string {
  const icon = spec.icon !== undefined ? `<img class="desk-splash-icon" src="${escapeHtml(spec.icon)}" alt=""/>` : ''
  return `<div class="desk-splash" role="status" aria-label="${escapeHtml(`${spec.title} is starting`)}" style="${escapeHtml(`--desk-splash-ground:${splashGround(spec)}`)}">`
    + `<div class="desk-splash-card">${icon}<p class="desk-splash-title" dir="auto">${escapeHtml(spec.title)}</p>`
    + '<div class="desk-splash-bar"></div></div></div>'
}
