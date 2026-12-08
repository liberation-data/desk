/*
 * The app's first screen, until its desk is ready: the splash its launch marker declares (`deskHost.splash`), drawn
 * as a host draws it while the app's backend starts (`hostSplashPage`, desk/host). Same markup, same style sheet,
 * so when the host's page gives way to the app's nothing moves.
 */
import { SPLASH_CSS, splashGround } from '../core/splash.js'
import type { SplashSpec } from '../core/splash.js'

/** The same values a host passes to `hostSplashPage`, so both draw the same splash. */
export type SplashProps = SplashSpec

/** The app's splash: its icon and name on a card, over its ground, with a bar that says it is starting. */
export function Splash({ title, background, image, icon }: SplashProps) {
  const spec = { title, ...(background !== undefined ? { background } : {}), ...(image !== undefined ? { image } : {}) }
  return (
    <>
      {/* One sheet in the head however many render, server and client alike (React 19 hoists and dedupes it by href). */}
      <style href="desk-splash" precedence="default">{SPLASH_CSS}</style>
      <div className="desk-splash" role="status" aria-label={`${title} is starting`} style={{ ['--desk-splash-ground' as string]: splashGround(spec) }}>
        <div className="desk-splash-card">
          {icon !== undefined && <img className="desk-splash-icon" src={icon} alt="" />}
          <p className="desk-splash-title" dir="auto">{title}</p>
          <div className="desk-splash-bar" />
        </div>
      </div>
    </>
  )
}
