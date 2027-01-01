import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent } from 'react'
import type { AppPinch } from '../core/hosted.js'
import { watchSwipes } from '../core/swipe.js'
import { applyTheme } from '../core/theme.js'
import type { DeskTheme } from '../core/theme.js'
import type { ShellInsets, ShellRect, ShellWorkspace } from './HostShell.js'
import { animate, linear, pageClock, settleSpan } from './motion.js'
import type { Animation } from './motion.js'
import { pinchOpens, pinchSpeed, pinchZoom } from './pinch.js'
import type { PinchFeed } from './pinch.js'
import { pagePlatform, switchKeyAction, switchKeys, switchKeysHint } from './keys.js'
import type { SwitchKey, SwitchKeys } from './keys.js'
import { afterPaint, framesShow } from './paint.js'
import { lineKey, readsRightToLeft } from '../react/direction.js'
import { CAPTURE_WAIT_MS, overviewTiles, planZoom, poseAt, ZOOM_FADE_MS, ZOOM_OUT_MS } from './zoom.js'
import type { OverviewPose } from './zoom.js'

/*
 * THE OVERVIEW, AND SWITCHING THROUGH IT.
 *
 * Drawn on an overlay over the apps' live views: in an app host, its own transparent view on top
 * (the window's page under the views gets no frames while they cover it); in a page, a layer over the
 * desktop area. The host asks for a move with `request` and does what the overlay says:
 *
 *   onWantCapture(id)  capture this workspace's view now and pass the picture back in `snapshots`;
 *                      return a promise of it too, and it counts even when it is the same picture
 *                      as last time (a still workspace captures byte for byte the same)
 *   onCover()          the overlay now covers the desktop: the live views under it may be hidden
 *   onArrive(id)       a full-size picture of this workspace is showing: swap its live view in, then
 *                      clear `request`
 *   onDismiss()        a pinch was cancelled, or let go short with nothing covered: show the live views
 *                      again if covered, clear `request`
 *
 * Input to first motion is kept short: the fog starts fading in at once, the tiles already held are
 * used, and only the current workspace is captured, waited for at most CAPTURE_WAIT_MS, then its tile showing the
 * picture for at most CAPTURE_WAIT_MS more.
 */

/**
 * The overview on this page, as HostShell reads it: a page has one. Its phase says who acts on the shell's clicks and keys:
 *
 *   closed    none shows: the shell, as ever
 *   pinching  a pinch drives one, or a pose is held by hand (#386), until it settles open or ends: the shell still, as
 *             ever, so a gesture that never ends traps no one (#214)
 *   moving    one opens, closes or switches through: no one, as its tiles take no click on the way
 *   open      one is open: the shell's clicks and keys go through its handle (#382, #276)
 *
 * Showing (any phase but closed), HostShell's menu bar is inert.
 */
export type OverviewPhase = 'closed' | 'pinching' | 'moving' | 'open'
/** What the open overview does for HostShell: chooses a workspace as a click on its tile does, goes back as Esc does, and takes a switching key. */
export interface OverviewHandle {
  /** Chooses workspace `id`, which it zooms in to, so the one in front never shows between (#382); one it doesn't show goes back. */
  choose(id: string): void
  /** Goes back to where the person was, as Esc does. */
  close(): void
  /** A switching key HostShell heard (#276): ← and → move the highlight, ↑ goes to the highlighted one, as its own keys do. */
  key(action: 'previous' | 'next' | 'overview', key: SwitchKey): void
}
let phase: OverviewPhase = 'closed'
let covering = false
let handle: OverviewHandle | null = null
let owner: OverviewHandle | null = null
const watchers = new Set<() => void>()
export const overviewPhase = (): OverviewPhase => phase
/**
 * Whether the showing overview has said `onCover`: its pictures stand over the live views, which the host may hide.
 * Showing and not yet covering, the live views are still what the person sees under it, so HostShell clears its
 * ground over the apps' area meanwhile, as for an open menu (desk#491). False while closed.
 */
export const overviewCovers = (): boolean => covering
/** The open overview's handle: null in any phase but open. */
export const openOverview = (): OverviewHandle | null => handle
export const watchOverview = (watcher: () => void): (() => void) => {
  watchers.add(watcher)
  return () => void watchers.delete(watcher)
}
/** An overview's phase now, `by` its handle; closed by one that is no longer the page's (gone as another came) changes nothing. */
const publish = (by: OverviewHandle, now: OverviewPhase, covers: boolean) => {
  if (now === 'closed' && owner !== by) return
  owner = now === 'closed' ? null : by
  handle = now === 'open' ? by : null
  const coversNow = now !== 'closed' && covers
  if (phase === now && covering === coversNow) return
  phase = now
  covering = coversNow
  watchers.forEach(watcher => watcher())
}

/** Keys an overview's own listener took, which HostShell's, hearing them after it, then passes on no more. */
const taken = new WeakSet<Event>()
/** Whether an overview on this page took this key itself. */
export const overviewTook = (event: Event): boolean => taken.has(event)

/** Whether a chord's modifiers are all still held, at a key event. */
const holding = (event: globalThis.KeyboardEvent, key: SwitchKey) =>
  (!key.ctrl || event.ctrlKey) && (!key.alt || event.altKey) && (!key.meta || event.metaKey) && (!key.shift || event.shiftKey)

/**
 * What the host asks for: the overview opened, a switch through it, or a pinch the host's gestures
 * drive through `feed` (`createGestureGate` makes one per pinch). Opened from a button, `from` is where the
 * button is on the window (what HostShell's `onOverview` passes), and the overview grows out of it.
 */
export type OverviewRequest =
  | { readonly kind: 'open'; readonly from?: ShellRect }
  | { readonly kind: 'switch'; readonly to: string }
  | { readonly kind: 'pinch'; readonly feed: PinchFeed }

export interface HostOverviewProps {
  /** In the switcher's order. */
  readonly workspaces: readonly ShellWorkspace[]
  readonly current: string
  /** A picture of each workspace, by id: URLs or `data:` URIs. One with none yet shows its icon and name on the wallpaper (#200). */
  readonly snapshots?: Readonly<Record<string, string>>
  /** What to do; a new object starts a new move, null clears the overlay. */
  readonly request: OverviewRequest | null
  /** The primary's theme, applied to this page. Its `asset:` fonts come from `serveAssets`, called before it is worn. */
  readonly theme?: DeskTheme | null
  /** Where the desktop area is, when the overlay shares the page with the chrome. */
  readonly insets?: ShellInsets
  /**
   * The host draws the wallpaper (HostShell's `drawsWallpaper`), so an app's picture is transparent where its
   * ground was: each tile draws the wallpaper under its picture, sized to the page and placed as it sits around
   * the desktop area (`insets`), so the picture shows as it does in the window.
   */
  readonly drawsWallpaper?: boolean
  /** False when the window can't be seen (covered, minimised, another desktop): moves jump. */
  readonly visible?: boolean
  /** Less motion: every move a short fade in place. Read from the system when left out. */
  readonly reducedMotion?: boolean
  /**
   * A pose to hold instead of moving: what a gesture that drives the overview by hand draws each frame,
   * or a still for a picture. `request` is ignored while it is set. Held, it is a pinch to HostShell (#386): its dock,
   * switching keys and Workspaces control act as during one, so a gesture that never ends traps no one.
   */
  readonly pose?: OverviewPose
  /**
   * Capture this workspace now and pass the picture in `snapshots`, which the tiles draw. Return a promise
   * of its URL as well to say when it is ready: a picture identical to the last one is still fresh, and a
   * rejected one goes on with the picture held. Returning nothing, the overlay watches `snapshots` for a
   * changed picture instead, which an unchanged workspace never gives, so it waits out CAPTURE_WAIT_MS.
   */
  readonly onWantCapture?: (id: string) => void | PromiseLike<string | void>
  /**
   * The overlay covers the desktop: its pictures are painted over the live views, which may be hidden now. Told once
   * the page has painted them (two animation frames on), so a hidden view never shows what is under it (desk#491).
   * Never after `onArrive` or `onDismiss`.
   */
  readonly onCover?: () => void
  /**
   * The overlay's first frame over the live views is painted, two animation frames after a move begins, with HostShell's
   * ground cleared over the apps' area meanwhile: a host whose page sits under its apps' views lifts it now, not as it
   * asks for the overview, so the page's last frame never covers the apps (desk#491). Not told for a jump (a hidden page),
   * which paints nothing, nor after `onArrive` or `onDismiss`.
   * A new move asked for before `onCover` can tell it again.
   */
  readonly onOver?: () => void
  readonly onArrive: (id: string) => void
  /**
   * A pinch was cancelled (the window lost focus, or its app the front), or let go short with nothing
   * covered (before its picture came; under reduced motion; or with the overlay not visible): it
   * springs back to the desktop first unless nothing followed, then goes without arriving anywhere. Show the live views again if `onCover` hid them, and clear `request`.
   * Without it, such a pinch arrives back at `current` through `onArrive`: after `onCover` if the picture
   * had covered the views, with none before it if not.
   */
  readonly onDismiss?: () => void
  /**
   * The switching keys, to hint at the foot of an overview opened from a button (a request with `from`), so a person who
   * clicks their way in learns the keys: `⌃⌘↑ to see all · ⌃⌘← → to switch`. Pass them until the person has used the
   * keys (HostShell's `onSwitchKey`, or the host's own `switchKeyAction`), then null: the host remembers that, not Desk.
   * No hint when left out.
   */
  readonly keysHint?: SwitchKeys | null
  /**
   * The switching keys (HostShell's `keys`), which keep working while it is open (#276): ← moves the highlight to the
   * previous workspace and → to the next (in right to left too, unlike plain arrows, desk#658), and letting go of the
   * modifiers goes to the highlighted one; ↑ again closes it, there (back where it was opened, if the person didn't move). The platform's defaults when left
   * out, as HostShell's; none with null. HostShell passes on the keys it hears on the same page, whatever these are.
   */
  readonly keys?: SwitchKeys | null
}

const CLOSED: OverviewPose = { zoom: 0, centre: 0, fog: 0, opacity: 1 }
const NONE: ShellInsets = { top: 0, right: 0, bottom: 0, left: 0 }

const prefersLessMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
const pageHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden'

/**
 * Resolves once `image()` shows `url`, decoded and ready to draw without a blank frame, or after `ms` regardless: the
 * tile's own picture comes from the host's `snapshots`, a render after its capture, and covering before it shows would
 * leave a blank tile over hidden views (desk#491).
 */
function showing(image: () => HTMLImageElement | null | undefined, url: string | undefined, ms: number): Promise<void> {
  if (!url) return Promise.resolve()
  return new Promise<void>(resolve => {
    // Timed by a timer, not the wall clock, which can be set back mid-wait.
    let poll: ReturnType<typeof setTimeout> | undefined
    const deadline = setTimeout(() => finish(), ms)
    const finish = () => (clearTimeout(deadline), clearTimeout(poll), resolve())
    const look = () => {
      const now = image()
      if (now?.getAttribute('src') !== url) poll = setTimeout(look, 16)
      else if (typeof now.decode === 'function') now.decode().then(finish, finish)
      else finish()
    }
    look()
  })
}

/** A button's centre in a layer's own pixels, and the distance from it to the layer's farthest corner. */
function originIn(layer: HTMLElement | null, from: ShellRect) {
  const box = layer?.getBoundingClientRect()
  if (!box) return null
  const x = from.x + from.width / 2 - box.left
  const y = from.y + from.height / 2 - box.top
  return { x, y, reach: Math.hypot(Math.max(x, box.width - x), Math.max(y, box.height - y)) }
}

export function HostOverview(props: HostOverviewProps) {
  const { workspaces, current, snapshots = {}, request, theme, insets = NONE } = props
  useLayoutEffect(() => {
    if (theme) applyTheme(theme)
  }, [theme])

  const latest = useRef(props)
  latest.current = props
  // In the workspaces as they are now: a key or the end of a move started earlier reads them as they are by then.
  const indexOf = (id: string) => Math.max(0, latest.current.workspaces.findIndex(w => w.id === id))

  const layer = useRef<HTMLDivElement>(null)
  const fog = useRef<HTMLDivElement>(null)
  const tiles = useRef<(HTMLButtonElement | null)[]>([])
  const pose = useRef<OverviewPose>({ ...CLOSED, centre: indexOf(current) })
  const running = useRef<Animation | null>(null)
  const [open, setOpen] = useState(false)
  const [said, setSaid] = useState('')
  const captured = useRef<(() => void) | null>(null)
  // Whether onCover has been said since the overlay last cleared: a move asked for mid-flight carries on.
  const covered = useRef(false)
  // The same, for HostShell's ground (overviewCovers): a render, so it is published with the commit that paints it.
  const [covers, setCovers] = useState(false)
  // A cover decided and not yet told (its token), and the opening whose onOver is still to be told.
  const pendingCover = useRef<object | null>(null)
  const pendingOver = useRef<object | null>(null)
  const markCovered = (now: boolean) => {
    covered.current = now
    pendingCover.current = null
    pendingOver.current = null
    setCovers(now)
  }
  const tellCover = () => {
    pendingCover.current = null
    setCovers(true)
    latest.current.onCover?.()
  }
  /**
   * The views are covered: told the host (onCover, and HostShell's ground through overviewCovers) once the page has
   * painted what covers them, two frames on, so a host never hides a live view before its picture stands over it
   * (desk#491). `now` tells at once, flushing one still waiting: a path that arrives in the same tick, as onArrive must
   * never come before onCover.
   */
  const coverViews = (now: boolean) => {
    if (covered.current) {
      if (now && pendingCover.current) tellCover()
      return
    }
    covered.current = true
    if (now || !framesShow()) tellCover()
    else afterPaint(pendingCover, tellCover)
  }
  /** The overlay's first frame over the live views is painted, two frames on: the host may lift the page now (onOver, desk#491). */
  const overViews = () => framesShow() && afterPaint(pendingOver, () => latest.current.onOver?.())
  /**
   * The one way the overlay tells the host it is done (onArrive, onDismiss): an onCover still waiting for its frames is
   * told first and an onOver still waiting is dropped, so neither ever comes after it, whichever path ends the move (desk#491).
   */
  const done = (tell: (host: HostOverviewProps) => void) => {
    if (pendingCover.current) tellCover()
    pendingOver.current = null
    tell(latest.current)
  }
  // Where the focus was before the overlay, to give it back when it clears.
  const returnTo = useRef<HTMLElement | null>(null)
  // How Escape goes back while an open is still moving in (#379): set while it moves, null once open or gone.
  const backMidOpen = useRef<(() => void) | null>(null)
  // True while a pinch drives it, until it settles open or its request goes: the phase is 'pinching' meanwhile.
  const driven = useRef(false)
  // The button it was opened from, in the layer's own pixels, and how far the fog must reach from it.
  const origin = useRef<{ readonly x: number; readonly y: number; readonly reach: number } | null>(null)

  /** Draws a pose: writes transforms and opacities straight to the tiles, which the compositor moves. */
  const paint = (at: OverviewPose) => {
    pose.current = at
    const width = layer.current?.clientWidth || 1
    if (fog.current) {
      fog.current.style.opacity = String(at.fog)
      // Opened from a button, the fog grows out of it, and has covered everything by the time it is two-thirds in;
      // grown, it clips nothing, so a window made bigger while it is open is still all fog.
      const from = origin.current
      const grown = at.fog / 0.6
      fog.current.style.clipPath = from && grown < 1 ? `circle(${grown * from.reach}px at ${from.x}px ${from.y}px)` : ''
    }
    // The workspaces as they are now, not when a move under way started: one may come or go mid-move. The row mirrors
    // where the overview's own layer reads right to left (desk#606), as the switcher's does: the first at the right.
    overviewTiles(latest.current.workspaces.length, at, width, readsRightToLeft(layer.current)).forEach((place, i) => {
      const tile = tiles.current[i]
      if (!tile) return
      tile.style.transform = `translate3d(${place.x}px, 0, ${place.z}px) scale(${place.scale})`
      tile.style.opacity = String(place.opacity * at.opacity)
      tile.style.zIndex = String(place.layer)
      tile.style.setProperty('--desk-overview-depth', String(at.zoom))
      // The title keeps to the part of the tile inside the layer, which clips the rest.
      const title = tile.querySelector<HTMLElement>('.desk-overview-title')
      const t = place.title
      if (title) title.style.cssText = t ? `left:${t.left}px;right:${t.right}px;transform:scale(${t.scale})` : 'visibility:hidden'
    })
  }

  /** Runs a move to a pose, from where things stand. */
  const move = (to: OverviewPose, reduced: boolean): Promise<'finished' | 'jumped' | 'stopped'> => {
    running.current?.stop()
    const plan = planZoom(pose.current, to, reduced, latest.current.workspaces.length)
    if (!plan.phases.length || pageHidden() || latest.current.visible === false) {
      paint(to)
      return Promise.resolve('jumped')
    }
    const run = animate({ durationMs: plan.durationMs, curve: linear(plan.durationMs), step: p => paint(poseAt(plan, p * plan.durationMs)), clock: pageClock() })
    running.current = run
    return run.done
  }

  /**
   * Asks the host for a workspace's picture. Ready once it is in (the promise the host returned, or a changed
   * `snapshots` entry; or at CAPTURE_WAIT_MS whatever has come) and its tile shows it decoded, waited for at most
   * CAPTURE_WAIT_MS more.
   */
  const askCapture = (id: string): { readonly ready: Promise<void>; stop(): void } => {
    const before = latest.current.snapshots?.[id]
    let waiting: ReturnType<typeof setTimeout> | undefined
    let given: string | undefined
    let hook: (() => void) | null = null
    const arrived = new Promise<void>(resolve => {
      hook = () => {
        if (latest.current.snapshots?.[id] !== before) resolve()
      }
      captured.current = hook
      waiting = setTimeout(resolve, CAPTURE_WAIT_MS)
      const answer = latest.current.onWantCapture?.(id)
      if (answer && typeof answer.then === 'function') {
        answer.then(
          url => {
            if (typeof url === 'string') given = url
            resolve()
          },
          () => resolve(),
        )
      }
    })
    const stop = () => {
      clearTimeout(waiting)
      // Only this ask's: a later one may have put its own in since.
      if (captured.current === hook) captured.current = null
    }
    const url = () => given ?? latest.current.snapshots?.[id]
    const tile = () => tiles.current[indexOf(id)]?.querySelector('img')
    return { ready: arrived.then(() => (stop(), showing(tile, url(), CAPTURE_WAIT_MS))), stop }
  }

  /**
   * A pinch: the desktop follows the fingers toward the overview, one to one, once its picture is in;
   * let go, it settles open or closed on the spring. Under reduced motion nothing follows, and it
   * fades open, or closes at once. Returns the effect's cleanup.
   */
  const pinch = (feed: PinchFeed, at: { here: number; reduced: boolean; jump: boolean; cover: () => void; opened: () => void; isCancelled: () => boolean; cancel: () => void }) => {
    const { here, reduced, jump, cover, opened } = at
    const still = reduced || jump
    let zoom = 0
    let pictured = false
    let ended: AppPinch | null = null
    let settling = false
    const posed = (z: number): OverviewPose => ({ zoom: z, centre: here, fog: z, opacity: pictured ? 1 : 0 })
    // The fog follows at once; the tiles show when the picture is in.
    const follow = () => !still && !settling && paint(posed(zoom))
    paint({ ...posed(0), opacity: 0 })
    const asked = askCapture(latest.current.current)
    const arrive = () => done(host => host.onArrive(host.current))
    /** Gone with nothing covered or moved: dismissed, or, for a host with no `onDismiss`, arrived back. */
    const leave = () => done(host => (host.onDismiss ? host.onDismiss() : host.onArrive(host.current)))
    /** Springs the pinch's zoom to `to`, then `then`; at once if it is there already. */
    const spinTo = (to: number, velocity: number, durationMs: number, then: () => void) => {
      running.current?.stop()
      const spin = settleSpan({ from: zoom, to, velocity, durationMs, step: z => paint(posed((zoom = z))), clock: pageClock() })
      if (!spin) return then()
      running.current = spin
      void spin.done.then(how => how !== 'stopped' && then())
    }
    /**
     * Back to the desktop, then gone, arriving nowhere: the picture springs back to full size, or, before
     * it came, the fog that alone followed eases out. Nothing followed under `still`, so nothing moves.
     */
    const back = () => (still ? leave() : spinTo(0, 0, pictured ? ZOOM_OUT_MS : ZOOM_FADE_MS, leave))
    const settle = () => {
      if (!ended || settling || at.isCancelled()) return
      if (ended.phase === 'cancel') {
        // Put back, arriving nowhere: the picture still on its way is not waited for, or covered with.
        settling = true
        asked.stop()
        return back()
      }
      const speed = ended.phase === 'end' ? pinchSpeed(ended.velocity ?? 0) : 0
      const opens = ended.phase === 'end' && pinchOpens(pinchZoom(ended.scale), speed)
      // Open needs the picture; closing doesn't wait for it.
      if (opens && !pictured) return
      settling = true
      // Short with nothing covered (nothing followed, or no picture yet): nothing to arrive at.
      if (!opens && still) return leave()
      if (!opens && !pictured) return back()
      if (jump) return paint(posed(1)), opened()
      if (reduced) return void move({ zoom: 1, centre: here, fog: 1, opacity: 1 }, true).then(how => how !== 'stopped' && opened())
      spinTo(opens ? 1 : 0, speed, ZOOM_OUT_MS, opens ? opened : arrive)
    }
    let scale = 1
    /** Whether the fingers' wheel events now come here, the overlay being on top, rather than to the app. */
    let overlaid = false
    const take = (g: AppPinch, own = false) => {
      // Once the pinch's events reach the overlay, it is the overlay's: the app's end or cancel says only
      // that they stopped reaching the app (hidden as the picture covered it, its window blurred), and the
      // overlay's own watch ends it, on a pause, a blur or a hidden page.
      if (overlaid && !own) return
      if (g.phase === 'begin' || g.phase === 'move') {
        scale = g.scale
        zoom = pinchZoom(g.scale)
        return follow()
      }
      ended = g
      // The pinch is over: the overlay's own watch goes, so an open overview's wheels are its own.
      unwatch()
      settle()
    }
    // In a page the overlay is on top of the app as soon as it shows, so the rest of the pinch may come
    // here rather than to the app: watched as the app watches its background, and taken up from the
    // scale the app's got to. (An app host's views may keep a pinch going to the view it started in.)
    let base = 1
    const surface = layer.current
    let watching: (() => void) | null = surface
      ? watchSwipes(
          surface,
          g => {
            if (g.type !== 'pinch' || ended) return
            if (g.phase === 'begin') return void ((overlaid = true), (base = scale))
            const speed = g.velocity === undefined ? {} : { velocity: base * g.velocity }
            take({ type: 'pinch', phase: g.phase, scale: base * g.scale, ...speed }, true)
          },
          // Already showing: a spread back toward the desktop is followed too.
          { isBackground: () => true, pinchBegins: 'any' },
        )
      : null
    function unwatch() {
      watching?.()
      watching = null
    }
    void asked.ready.then(() => {
      // Gone already (cancelled, or let go short before it came): nothing to cover with it.
      if (at.isCancelled() || settling) return
      pictured = true
      if (!still) {
        // The picture exactly where the fingers have taken it: then the live views can go.
        follow()
        cover()
      }
      settle()
    })
    const stop = feed.listen(take)
    const caught = feed.last()
    // A pinch already over settles a microtask on, after any cleanup, so StrictMode's rerun settles it once.
    if (caught && (caught.phase === 'begin' || caught.phase === 'move')) take(caught)
    else if (caught) queueMicrotask(() => at.isCancelled() || take(caught))
    return () => {
      at.cancel()
      stop()
      asked.stop()
      running.current?.stop()
      unwatch()
    }
  }

  useLayoutEffect(() => {
    if (!props.pose) return
    // A held pose grows out of nothing, whatever the last open grew out of.
    origin.current = null
    paint(props.pose)
  })

  // A workspace come or gone while the overlay shows: the row is laid out again where it stands, at once,
  // a row that fits and one that doesn't being laid out differently, the centred workspace kept in the middle
  // as one before it comes or goes. A held pose draws itself on each render.
  const laidOut = useRef(workspaces)
  useLayoutEffect(() => {
    const before = laidOut.current
    if (before === workspaces) return
    laidOut.current = workspaces
    if (!request || props.pose) return
    const at = Math.round(pose.current.centre)
    const now = workspaces.findIndex(w => w.id === before[at]?.id)
    const centre = now < 0 ? Math.min(pose.current.centre, Math.max(0, workspaces.length - 1)) : pose.current.centre + now - at
    paint({ ...pose.current, centre })
  }, [workspaces])

  // While the overlay shows, a ctrl+wheel on it is never the host page's zoom.
  const shown = Boolean(request || props.pose)
  useEffect(() => {
    const surface = layer.current
    if (!shown || !surface) return
    const keep = (event: WheelEvent) => event.ctrlKey && event.preventDefault()
    surface.addEventListener('wheel', keep, { passive: false })
    return () => surface.removeEventListener('wheel', keep)
  }, [shown])

  // A fresh capture of the current workspace has come in.
  useEffect(() => {
    captured.current?.()
  }, [snapshots[current]])

  useLayoutEffect(() => {
    if (!request || props.pose) {
      running.current?.stop()
      markCovered(false)
      setOpen(false)
      setSaid('')
      pose.current = { ...CLOSED, centre: indexOf(current) }
      if (document.activeElement === document.body) returnTo.current?.focus()
      returnTo.current = null
      return
    }
    returnTo.current ??= document.activeElement as HTMLElement | null
    // An open's layer takes the focus as it shows, so its keys reach it from the first frame (#379): Escape among them.
    // A switch or a pinch takes none: no key of theirs, and the person may be typing.
    if (request.kind === 'open' && !layer.current?.contains(document.activeElement)) layer.current?.focus({ preventScroll: true })
    // A move asked for while the overview is open: the tiles take no clicks on the way.
    setOpen(false)
    let cancelled = false
    /** Open: covering (told at once: the overview is whole on screen), the tiles taking clicks, and said. */
    const opened = () => {
      coverViews(true)
      setOpen(true)
      setSaid(`Overview, ${workspaces.length} workspaces`)
    }
    const reduced = latest.current.reducedMotion ?? prefersLessMotion()
    const jump = pageHidden() || latest.current.visible === false
    // A jump paints nothing to wait for.
    const cover = () => coverViews(jump)
    const here = indexOf(current)
    // Only a moving open grows out of its button: under less motion it fades in place, as every move does.
    origin.current = request.kind === 'open' && request.from && !reduced && !jump && !covered.current ? originIn(layer.current, request.from) : null
    const target = request.kind === 'switch' ? indexOf(request.to) : here

    // A pinch starts with the views shown: the one before it arrived or was dismissed, which uncovers
    // them, even when the host asks for this one in the same batch and the overlay never saw it clear.
    if (request.kind === 'pinch') {
      markCovered(false)
      if (!jump) overViews()
      driven.current = true
      const stop = pinch(request.feed, { here, reduced, jump, cover, opened: () => ((driven.current = false), opened()), isCancelled: () => cancelled, cancel: () => void (cancelled = true) })
      return () => {
        driven.current = false
        stop()
      }
    }

    // Every move but a jump paints over the live views from its first frame; asked mid-flight, it is over them already.
    if (!jump && !covered.current) overViews()
    // A switch with nothing to see, or a reduced-motion switch, needs no capture of where we are.
    if (request.kind === 'switch' && (jump || reduced)) {
      // A jump waits a microtask too, after any cleanup, so StrictMode's rerun arrives once.
      if (!jump) paint({ zoom: 0, centre: target, fog: 0, opacity: 0 })
      void (jump ? Promise.resolve() : move({ zoom: 0, centre: target, fog: 0, opacity: 1 }, true)).then(() => {
        if (cancelled) return
        coverViews(true)
        done(host => host.onArrive(request.to))
      })
      return () => void (cancelled = true)
    }

    // Asked mid-flight, the views are already covered: carry on from where the tiles are, no capture.
    const already = covered.current
    // First motion at once: the fog starts coming in while the current workspace is captured.
    if (!already) paint({ zoom: 0, centre: here, fog: 0, opacity: 0 })
    const haze = jump || reduced || already ? null : animate({ durationMs: CAPTURE_WAIT_MS, curve: linear(CAPTURE_WAIT_MS), step: p => paint({ ...pose.current, fog: p * 0.6 }) })
    const asked = already ? null : askCapture(current)
    const fresh = asked?.ready ?? Promise.resolve()

    void fresh
      .then(async () => {
        if (cancelled) return
        haze?.stop()
        if (!reduced && !already) {
          // The picture exactly over the live view: nothing changes on screen, and the views can go.
          paint({ ...pose.current, opacity: 1 })
          cover()
        }
        if (request.kind === 'switch') {
          await move({ zoom: 0, centre: target, fog: 1, opacity: 1 }, false)
          // Frames stalled, the move ends on its watchdog before onCover's frames: done tells it first.
          if (!cancelled) done(host => host.onArrive(request.to))
          return
        }
        await move({ zoom: 1, centre: here, fog: 1, opacity: 1 }, reduced)
        if (cancelled) return
        opened()
      })
    /*
     * Escape while it opens goes back, as it does once open (#379): the move in stops where it is and turns back to
     * the workspace it opened over. Covered, the picture zooms (or fades) back in; not yet (the capture still awaited, or under
     * reduced motion), the live views are still there, so it goes at once.
     */
    if (request.kind === 'open') {
      backMidOpen.current = () => {
        backMidOpen.current = null
        cancelled = true
        // Opened in the same breath, not yet drawn so: not open after all.
        setOpen(false)
        setSaid('')
        haze?.stop()
        asked?.stop()
        const { current: id } = latest.current
        if (!covered.current) return void (running.current?.stop(), paint({ ...CLOSED, centre: indexOf(id), opacity: 0 }), done(host => host.onArrive(id)))
        // Covered, it goes back the way a close goes, from where it stands.
        land(indexOf(id))
      }
    }
    return () => {
      backMidOpen.current = null
      cancelled = true
      haze?.stop()
      running.current?.stop()
      asked?.stop()
    }
    // A new request object is a new move; the rest is read when it starts.
  }, [request, Boolean(props.pose)])

  // Once the tiles can take it, the focus goes to the current one: in the same commit, before any key can come.
  // Open now, drawn so: Escape goes back as open's does from here on.
  useLayoutEffect(() => {
    if (!open) return
    backMidOpen.current = null
    tiles.current[indexOf(latest.current.current)]?.focus()
  }, [open])

  const reduced = () => latest.current.reducedMotion ?? prefersLessMotion()
  /** To full size at tile `i` from where things stand, then there: a choice, a close, and an open turned back (#379). */
  const land = (i: number) => {
    setOpen(false)
    const id = latest.current.workspaces[i]!.id
    // Cleared or replaced on the way (the move stopped): the host has moved on, so no arrival.
    // Covered whenever it lands: an onCover still waiting for its frames is told first (done).
    void move({ zoom: 0, centre: i, fog: 1, opacity: 1 }, reduced()).then(how => how !== 'stopped' && done(host => host.onArrive(id)))
  }
  const choose = (i: number) => void (open && land(i))

  // Back to where the person was, as Esc and a click beside the tiles go: also from HostShell's control (its handle's close).
  const back = useRef(() => {})
  back.current = () => choose(indexOf(current))
  // A workspace chosen from outside, in HostShell's dock or switcher (its handle's choose); one it doesn't show goes back.
  const chooseId = useRef((_id: string) => {})
  chooseId.current = id => {
    const i = latest.current.workspaces.findIndex(w => w.id === id)
    if (i < 0) back.current()
    else choose(i)
  }

  /** Moves the highlight, the focus, to a tile. */
  const highlight = (next: number) => {
    // The one Tab stop goes with the focus, as in the switcher.
    tiles.current.forEach((tile, i) => tile && (tile.tabIndex = i === next ? 0 : -1))
    tiles.current[next]?.focus()
    // A row too long to show whole follows the focus to the centre, the chosen tile coming forward; one that fits stays.
    void move({ ...pose.current, zoom: 1, centre: next }, false)
  }
  /** The highlighted tile: the focused one, or the current workspace's while the focus is elsewhere. */
  const highlighted = () => {
    const i = tiles.current.indexOf(document.activeElement as HTMLButtonElement)
    return i >= 0 ? i : indexOf(latest.current.current)
  }

  /*
   * The switching keys, while it is open (#276): ← and → move the highlight, and letting go of the chord they were
   * pressed with goes there; ↑ goes to the highlighted one, a toggle. Its own, and HostShell's passed on.
   */
  const chord = useRef<SwitchKey | null>(null)
  const takeKey = useRef((_action: 'previous' | 'next' | 'overview', _key: SwitchKey) => {})
  takeKey.current = (action, key) => {
    if (action === 'overview') {
      chord.current = null
      return choose(highlighted())
    }
    const at = highlighted()
    chord.current = key
    highlight(action === 'next' ? Math.min(at + 1, workspaces.length - 1) : Math.max(at - 1, 0))
  }
  // By value: keys written inline are new each render, and would add the listeners again each time.
  const keys = useMemo(() => (props.keys === undefined ? switchKeys(pagePlatform()) : props.keys), [JSON.stringify(props.keys)])
  // A chord held from before it opened, or into the next time, is not this one's. Cleared in the commit that opens or
  // closes it, before the keys below are live: a key pressed then is this one's (desk#499).
  useLayoutEffect(() => void (chord.current = null), [open])
  /*
   * Its keys from outside as from in, from the start of an open (#379), not only once open. Tab, capturing: modal
   * (#380, #382), it brings the focus to the tile highlighted, from the tiles or the dock alike; while it still opens,
   * the focus stays on the layer for an Escape. Escape, bubbling: it goes back, from where the move has got to while it
   * opens; heard as it bubbles, and only if no one took it on the way, so a menu or stack open in the dock (a layer,
   * which takes it on the way down) or a drag carried (on the document) folds first, and the overview stays the bottom
   * layer. The switching keys, capturing so it hears them before HostShell does, are taken once it is open. Laid in a
   * layout effect, so they are live from the commit that says it is open, not a moment after (desk#499).
   */
  const live = !props.pose && (open || request?.kind === 'open')
  useLayoutEffect(() => {
    if (!live) return
    /*
     * A Tab from a dock menu waits for the menu to close: the menu closes on it, giving the focus back to its opener, and
     * the tile takes it after that. None once the overview closes or goes, or it would take the focus from where it went.
     */
    let afterMenu: ReturnType<typeof setTimeout> | undefined
    const down = (event: globalThis.KeyboardEvent) => {
      const action = open && keys ? switchKeyAction(event, keys) : null
      // A switching key, a Tab among them, switches.
      if (action) {
        event.preventDefault()
        taken.add(event)
        // ↑ held from opening it repeats: a toggle only on a press of its own.
        if (!(action === 'overview' && event.repeat)) takeKey.current(action, keys![action])
        return
      }
      if (event.key !== 'Tab' || !(open || backMidOpen.current)) return
      event.preventDefault()
      if (!open) return
      const into = () => tiles.current[highlighted()]?.focus()
      if (event.target instanceof Element && event.target.closest('[role="menu"]')) afterMenu = setTimeout(into)
      else into()
    }
    const escape = (event: globalThis.KeyboardEvent) => {
      const go = open ? back.current : backMidOpen.current
      if (event.key !== 'Escape' || event.defaultPrevented || !go) return
      event.preventDefault()
      go()
    }
    const up = (event: globalThis.KeyboardEvent) => {
      if (chord.current && !holding(event, chord.current)) takeKey.current('overview', chord.current)
    }
    // The window left mid-chord (alt-tab): the release goes elsewhere, so no later key counts as it.
    const blur = () => void (chord.current = null)
    window.addEventListener('keydown', down, true)
    window.addEventListener('keydown', escape)
    window.addEventListener('keyup', up, true)
    window.addEventListener('blur', blur)
    return () => {
      clearTimeout(afterMenu)
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keydown', escape)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', blur)
    }
  }, [live, open, keys])

  // Its phase for HostShell, after every commit, once the effects above have said whether a pinch drives it.
  const [self] = useState<OverviewHandle>(() => ({ choose: id => chooseId.current(id), close: () => back.current(), key: (action, key) => takeKey.current(action, key) }))
  useLayoutEffect(() => publish(self, !shown ? 'closed' : props.pose || driven.current ? 'pinching' : open ? 'open' : 'moving', covers))
  // Gone, it tells nothing more: an onCover or onOver still waiting for its frames is dropped.
  useLayoutEffect(() => () => ((pendingCover.current = null), (pendingOver.current = null), publish(self, 'closed', false)), [])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Escape and Tab are the window's listeners' (above); the other keys wait for it to be open.
    if (!open) return
    const index = tiles.current.indexOf(document.activeElement as HTMLButtonElement)
    // An arrow with a modifier is a switching key's, taken above or passed on by HostShell: not a step too.
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
    // Left and Right by the line (lineKey), read at the layer, as the row mirrors where it reads right to left.
    const along = lineKey(event)
    const next =
      along === 'end' ? Math.min(index + 1, workspaces.length - 1)
      : along === 'start' ? Math.max(index - 1, 0)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? workspaces.length - 1
      : null
    if (next === null || index < 0) return
    event.preventDefault()
    highlight(next)
  }

  if (!request && !props.pose) return null
  return (
    <div
      ref={layer}
      tabIndex={-1}
      className="desk-overview"
      style={{
        top: insets.top,
        right: insets.right,
        bottom: insets.bottom,
        left: insets.left,
        // Where the page's edges are from the desktop area's, for the wallpaper under each tile's picture.
        ...(props.drawsWallpaper ? ({ '--desk-overview-page-top': `${insets.top}px`, '--desk-overview-page-right': `${insets.right}px`, '--desk-overview-page-bottom': `${insets.bottom}px`, '--desk-overview-page-left': `${insets.left}px` } as CSSProperties) : {}),
      }}
      data-draws-wallpaper={props.drawsWallpaper || undefined}
      role="dialog"
      aria-label="Overview"
      aria-modal={open || undefined}
      onKeyDown={onKeyDown}
    >
      {/* A click beside the tiles goes back to where the person was, as Esc does. */}
      <div ref={fog} className="desk-overview-fog" onClick={() => choose(indexOf(current))} />
      {workspaces.map((w, i) => {
        const picture = snapshots[w.id]
        return (
          <button
            key={w.id}
            ref={el => void (tiles.current[i] = el)}
            type="button"
            className="desk-overview-tile"
            tabIndex={open && i === indexOf(current) ? 0 : -1}
            aria-current={w.id === current ? 'true' : undefined}
            aria-label={w.title}
            disabled={!open}
            data-state={w.state}
            onClick={() => choose(i)}
          >
            <span className="desk-overview-shadow" aria-hidden="true" />
            {props.drawsWallpaper && <span className="desk-overview-wall" aria-hidden="true" />}
            {picture ? (
              <img src={picture} alt="" draggable={false} />
            ) : (
              // No picture yet (a host that starts an app on its first visit has none): its icon and name on the wallpaper.
              <span className="desk-overview-note" aria-hidden="true">
                {w.icon ? <img className="desk-overview-note-icon" src={w.icon} alt="" draggable={false} /> : null}
                <strong>{w.title}</strong>
              </span>
            )}
            <span className="desk-overview-title" aria-hidden="true">
              {w.title}
            </span>
          </button>
        )
      })}
      {open && props.keysHint && request?.kind === 'open' && request.from && (
        <p className="desk-overview-hint">{switchKeysHint(props.keysHint, pagePlatform())}</p>
      )}
      <div className="desk-shell-announce" role="status" aria-live="polite">
        {said}
      </div>
    </div>
  )
}
