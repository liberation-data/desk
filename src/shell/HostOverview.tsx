import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { applyTheme } from '../core/theme.js'
import type { DeskTheme } from '../core/theme.js'
import type { ShellInsets, ShellWorkspace } from './HostShell.js'
import { animate, linear, pageClock } from './motion.js'
import type { Animation } from './motion.js'
import { CAPTURE_WAIT_MS, overviewTiles, planZoom, poseAt } from './zoom.js'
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
 *
 * Input to first motion is kept short: the fog starts fading in at once, the tiles already held are
 * used, and only the current workspace is captured, waited for at most CAPTURE_WAIT_MS.
 */

export type OverviewRequest = { readonly kind: 'open' } | { readonly kind: 'switch'; readonly to: string }

export interface HostOverviewProps {
  /** In the switcher's order. */
  readonly workspaces: readonly ShellWorkspace[]
  readonly current: string
  /** A picture of each workspace, by id: URLs or `data:` URIs. A live one without one shows a note. */
  readonly snapshots?: Readonly<Record<string, string>>
  /** What to do; a new object starts a new move, null clears the overlay. */
  readonly request: OverviewRequest | null
  readonly theme?: DeskTheme | null
  /** Where the desktop area is, when the overlay shares the page with the chrome. */
  readonly insets?: ShellInsets
  /** False when the window can't be seen (covered, minimised, another desktop): moves jump. */
  readonly visible?: boolean
  /** Less motion: every move a short fade in place. Read from the system when left out. */
  readonly reducedMotion?: boolean
  /**
   * A pose to hold instead of moving: what a gesture that drives the overview by hand draws each frame,
   * or a still for a picture. `request` is ignored while it is set.
   */
  readonly pose?: OverviewPose
  /**
   * Capture this workspace now and pass the picture in `snapshots`, which the tiles draw. Return a promise
   * of its URL as well to say when it is ready: a picture identical to the last one is still fresh, and a
   * rejected one goes on with the picture held. Returning nothing, the overlay watches `snapshots` for a
   * changed picture instead, which an unchanged workspace never gives, so it waits out CAPTURE_WAIT_MS.
   */
  readonly onWantCapture?: (id: string) => void | PromiseLike<string | void>
  readonly onCover?: () => void
  readonly onArrive: (id: string) => void
}

const CLOSED: OverviewPose = { zoom: 0, centre: 0, fog: 0, opacity: 1 }
const NONE: ShellInsets = { top: 0, right: 0, bottom: 0, left: 0 }

const prefersLessMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
const pageHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden'

/** Resolves once a picture is decoded and ready to draw without a blank frame, or after `ms` regardless. */
function decoded(url: string | undefined, ms: number): Promise<void> {
  if (!url || typeof Image === 'undefined') return Promise.resolve()
  const image = new Image()
  image.src = url
  const decode = typeof image.decode === 'function' ? image.decode().catch(() => {}) : Promise.resolve()
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([decode, new Promise<void>(resolve => (timer = setTimeout(resolve, ms)))]).finally(() => clearTimeout(timer))
}

export function HostOverview(props: HostOverviewProps) {
  const { workspaces, current, snapshots = {}, request, theme, insets = NONE } = props
  useLayoutEffect(() => {
    if (theme) applyTheme(theme)
  }, [theme])

  const indexOf = (id: string) => Math.max(0, workspaces.findIndex(w => w.id === id))
  const latest = useRef(props)
  latest.current = props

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
  // Where the focus was before the overlay, to give it back when it clears.
  const returnTo = useRef<HTMLElement | null>(null)

  /** Draws a pose: writes transforms and opacities straight to the tiles, which the compositor moves. */
  const paint = (at: OverviewPose) => {
    pose.current = at
    const width = layer.current?.clientWidth || 1
    if (fog.current) fog.current.style.opacity = String(at.fog)
    overviewTiles(workspaces.length, at, width).forEach((place, i) => {
      const tile = tiles.current[i]
      if (!tile) return
      tile.style.transform = `translate3d(${place.x}px, 0, ${place.z}px) scale(${place.scale})`
      tile.style.opacity = String(place.opacity * at.opacity)
      tile.style.zIndex = String(place.layer)
      tile.style.setProperty('--desk-overview-depth', String(at.zoom))
    })
  }

  /** Runs a move to a pose, from where things stand. */
  const move = (to: OverviewPose, reduced: boolean): Promise<'finished' | 'jumped' | 'stopped'> => {
    running.current?.stop()
    const plan = planZoom(pose.current, to, reduced)
    if (!plan.phases.length || pageHidden() || latest.current.visible === false) {
      paint(to)
      return Promise.resolve('jumped')
    }
    const run = animate({ durationMs: plan.durationMs, curve: linear(plan.durationMs), step: p => paint(poseAt(plan, p * plan.durationMs)), clock: pageClock() })
    running.current = run
    return run.done
  }

  useLayoutEffect(() => {
    if (props.pose) paint(props.pose)
  })

  // A fresh capture of the current workspace has come in.
  useEffect(() => {
    captured.current?.()
  }, [snapshots[current]])

  useLayoutEffect(() => {
    if (!request || props.pose) {
      running.current?.stop()
      covered.current = false
      setOpen(false)
      setSaid('')
      pose.current = { ...CLOSED, centre: indexOf(current) }
      if (document.activeElement === document.body) returnTo.current?.focus()
      returnTo.current = null
      return
    }
    returnTo.current ??= document.activeElement as HTMLElement | null
    // A move asked for while the overview is open: the tiles take no clicks on the way.
    setOpen(false)
    let cancelled = false
    const cover = () => {
      if (covered.current) return
      covered.current = true
      latest.current.onCover?.()
    }
    const reduced = latest.current.reducedMotion ?? prefersLessMotion()
    const jump = pageHidden() || latest.current.visible === false
    const here = indexOf(current)
    const target = request.kind === 'switch' ? indexOf(request.to) : here

    // A switch with nothing to see, or a reduced-motion switch, needs no capture of where we are.
    if (request.kind === 'switch' && (jump || reduced)) {
      // A jump waits a microtask too, after any cleanup, so StrictMode's rerun arrives once.
      if (!jump) paint({ zoom: 0, centre: target, fog: 0, opacity: 0 })
      void (jump ? Promise.resolve() : move({ zoom: 0, centre: target, fog: 0, opacity: 1 }, true)).then(() => {
        if (cancelled) return
        cover()
        latest.current.onArrive(request.to)
      })
      return () => void (cancelled = true)
    }

    // Asked mid-flight, the views are already covered: carry on from where the tiles are, no capture.
    const already = covered.current
    // First motion at once: the fog starts coming in while the current workspace is captured.
    if (!already) paint({ zoom: 0, centre: here, fog: 0, opacity: 0 })
    const haze = jump || reduced || already ? null : animate({ durationMs: CAPTURE_WAIT_MS, curve: linear(CAPTURE_WAIT_MS), step: p => paint({ ...pose.current, fog: p * 0.6 }) })
    const before = latest.current.snapshots?.[current]
    let waiting: ReturnType<typeof setTimeout> | undefined
    let given: string | undefined
    const fresh = already
      ? Promise.resolve()
      : new Promise<void>(resolve => {
          captured.current = () => {
            if (latest.current.snapshots?.[current] !== before) resolve()
          }
          waiting = setTimeout(resolve, CAPTURE_WAIT_MS)
          const answer = latest.current.onWantCapture?.(current)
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

    void fresh
      .then(() => (already ? undefined : decoded(given ?? latest.current.snapshots?.[current], CAPTURE_WAIT_MS)))
      .then(async () => {
        if (cancelled) return
        haze?.stop()
        captured.current = null
        if (!reduced && !already) {
          // The picture exactly over the live view: nothing changes on screen, and the views can go.
          paint({ ...pose.current, opacity: 1 })
          cover()
        }
        if (request.kind === 'switch') {
          await move({ zoom: 0, centre: target, fog: 1, opacity: 1 }, false)
          if (!cancelled) latest.current.onArrive(request.to)
          return
        }
        await move({ zoom: 1, centre: here, fog: 1, opacity: 1 }, reduced)
        if (cancelled) return
        cover()
        setOpen(true)
        setSaid(`Overview, ${workspaces.length} workspaces`)
      })
    return () => {
      cancelled = true
      haze?.stop()
      running.current?.stop()
      clearTimeout(waiting)
      captured.current = null
    }
    // A new request object is a new move; the rest is read when it starts.
  }, [request, Boolean(props.pose)])

  // Once the tiles can take it, the focus goes to the current one.
  useEffect(() => {
    if (open) tiles.current[indexOf(latest.current.current)]?.focus()
  }, [open])

  const reduced = () => latest.current.reducedMotion ?? prefersLessMotion()
  const choose = (i: number) => {
    if (!open) return
    setOpen(false)
    const id = workspaces[i]!.id
    // Cleared or replaced on the way (the move stopped): the host has moved on, so no arrival.
    void move({ zoom: 0, centre: i, fog: 1, opacity: 1 }, reduced()).then(how => how !== 'stopped' && latest.current.onArrive(id))
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!open) return
    const index = tiles.current.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'Escape') {
      event.preventDefault()
      return choose(indexOf(current))
    }
    const next =
      event.key === 'ArrowRight' ? Math.min(index + 1, workspaces.length - 1)
      : event.key === 'ArrowLeft' ? Math.max(index - 1, 0)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? workspaces.length - 1
      : null
    if (next === null || index < 0) return
    event.preventDefault()
    // The one Tab stop goes with the focus, as in the switcher.
    tiles.current.forEach((tile, i) => tile && (tile.tabIndex = i === next ? 0 : -1))
    tiles.current[next]?.focus()
    // The row follows the focus, so the chosen tile comes to the centre.
    void move({ ...pose.current, zoom: 1, centre: next }, false)
  }

  if (!request && !props.pose) return null
  return (
    <div
      ref={layer}
      className="desk-overview"
      style={{ top: insets.top, right: insets.right, bottom: insets.bottom, left: insets.left }}
      role="dialog"
      aria-label="Overview"
      aria-modal={open || undefined}
      onKeyDown={onKeyDown}
    >
      <div ref={fog} className="desk-overview-fog" />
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
            {picture ? (
              <img src={picture} alt="" draggable={false} />
            ) : (
              <span className="desk-overview-note" aria-hidden="true">
                <strong>{w.title}</strong>
                {w.state === 'live' ? 'Live' : null}
              </span>
            )}
            <span className="desk-overview-title" aria-hidden="true">
              {w.title}
            </span>
          </button>
        )
      })}
      <div className="desk-shell-announce" role="status" aria-live="polite">
        {said}
      </div>
    </div>
  )
}
