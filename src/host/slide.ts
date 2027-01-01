/*
 * THE SLIDE BETWEEN TWO WORKSPACES: THE LIVE VIEWS MOVE.
 *
 * Desk's shell (`@liberation-data/desk/shell`) owns the motion: its spring, the offsets of the two
 * desktops at each moment, and the animation clock, so the keys here and the shell's own moves share
 * one curve. This file adds what only the host can do. Before anything moves, the incoming view is
 * shown just beside the desktop and captured: the capture makes it draw, since a view wholly outside
 * the window gets no frames of its own, and it is the overview's picture of that workspace. When the
 * window can't be seen it gets no frames either, so the slide does not animate: it jumps. Both views
 * live in a container bounded to the desktop area, which clips them as they pass the dock.
 */

/** The part of a view the slide moves, in the container's coordinates. */
export interface SlideView<Picture = unknown> {
  setBounds(bounds: { x: number; y: number; width: number; height: number }): void
  setVisible(visible: boolean): void
  /** A picture of what the view shows now. Making one makes the view draw. */
  capture(): Promise<Picture>
}

/** The parts of Desk's shell motion the slide uses: passed in, so a test can drive its own. */
export interface SlideMotion {
  readonly animate: (options: {
    durationMs: number
    curve?: (elapsedMs: number) => number
    step: (progress: number) => void
    timeoutMs?: number
  }) => { readonly done: Promise<string> }
  readonly spring: (durationMs?: number) => (elapsedMs: number) => number
  readonly slideOffsets: (progress: number, direction: 1 | -1, width: number, rightToLeft?: boolean) => { leaving: number; arriving: number }
  readonly slidePlan: (reducedMotion: boolean) => { kind: 'slide' | 'fade'; durationMs: number }
}

export interface SlideOptions<Picture> {
  readonly from: SlideView<Picture>
  readonly to: SlideView<Picture>
  /** 1: the incoming workspace is the next one, and comes from the right; -1: the previous, from the left. */
  readonly direction: 1 | -1
  /** The host reads right to left: the row runs the other way, so the next comes from the left (desk#606). */
  readonly rightToLeft?: boolean
  /** The desktop area's size: the container's. */
  readonly width: number
  readonly height: number
  /** False when the window is minimised or hidden: then the slide jumps. */
  readonly visible: boolean
  readonly reducedMotion?: boolean
  readonly motion: SlideMotion
  /** Waits [ms], or less: how long the prewarm capture may hold the slide. */
  readonly wait?: (ms: number) => Promise<void>
}

export interface SlideResult<Picture> {
  /** How it ended: jumped (window unseen, or reduced motion), or slid. */
  readonly how: 'jumped' | 'slid'
  /** The incoming view's picture, for its overview tile; undefined if it did not come in time. */
  readonly picture?: Awaited<Picture> | undefined
}

export const PREWARM_TIMEOUT_MS = 100
/** How long past the slide's own length to wait for frames before jumping to its end. */
export const SLIDE_TIMEOUT_MS = 500

const defaultWait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Makes a view draw before it shows: waits for its [capture], at most PREWARM_TIMEOUT_MS. Undefined if late or failed. */
export function prewarm<Picture>(capture: () => Promise<Picture>, wait: (ms: number) => Promise<void> = defaultWait): Promise<Picture | undefined> {
  return Promise.race([capture().catch(() => undefined), wait(PREWARM_TIMEOUT_MS).then(() => undefined)])
}

/** Moves [from] out and [to] in. Leaves [to] filling the container and [from] hidden. */
export async function slide<Picture>(options: SlideOptions<Picture>): Promise<SlideResult<Picture>> {
  const { from, to, direction, width, height, motion } = options
  const place = (view: SlideView<Picture>, x: number) => view.setBounds({ x, y: 0, width, height })
  const finish = (): void => {
    place(to, 0)
    to.setVisible(true)
    from.setVisible(false)
    place(from, 0)
  }
  const plan = motion.slidePlan(options.reducedMotion ?? false)
  // Reduced motion asks for a fade, and two views cannot fade into each other: the switch is instant.
  if (!options.visible || plan.kind === 'fade') {
    finish()
    return { how: 'jumped' }
  }
  const rightToLeft = options.rightToLeft ?? false
  place(to, (rightToLeft ? -direction : direction) * width)
  to.setVisible(true)
  const picture = await prewarm(() => to.capture(), options.wait)
  await motion.animate({
    durationMs: plan.durationMs,
    curve: motion.spring(plan.durationMs),
    timeoutMs: SLIDE_TIMEOUT_MS,
    step: (progress) => {
      const at = motion.slideOffsets(progress, direction, width, rightToLeft)
      // Both in one task, so they land in the same frame.
      place(from, at.leaving)
      place(to, at.arriving)
    },
  }).done
  finish()
  return { how: 'slid', picture }
}
