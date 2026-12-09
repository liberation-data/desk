import { escapeHtml, SPLASH_CSS, splashMarkup } from '../core/splash.js'
import type { SplashSpec } from '../core/splash.js'

/** The only pictures the host's page shows: the bytes the host read from the app's directory, inline. */
const DATA_IMAGE = /^data:image\/(?:png|webp);base64,[A-Za-z0-9+/]+={0,2}$/

/**
 * The page a host shows while an app's backend starts: the app's splash (`deskHost.splash`, its `icon` as the
 * card's mark), drawn as the app's own `<Splash>` draws it, so the app's first screen takes over with no seam.
 * Self-contained: no script, nothing fetched (a picture must be a PNG or WebP `data:` URL, and is left out
 * otherwise), a CSP that allows only its own style and those pictures, and a still bar under reduced motion.
 */
export function hostSplashPage(spec: SplashSpec): string {
  const image = spec.image !== undefined && DATA_IMAGE.test(spec.image) ? spec.image : undefined
  const icon = spec.icon !== undefined && DATA_IMAGE.test(spec.icon) ? spec.icon : undefined
  const markup = splashMarkup({ title: spec.title, ...(spec.background !== undefined ? { background: spec.background } : {}), ...(image ? { image } : {}), ...(icon ? { icon } : {}) })
  return '<!doctype html><html><head><meta charset="utf-8">'
    + `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">`
    + `<meta name="color-scheme" content="light dark"><title>${escapeHtml(spec.title)}</title>`
    + `<style>html,body{margin:0}${SPLASH_CSS}</style></head><body>${markup}</body></html>`
}
