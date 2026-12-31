import type { DeskWindow, Frame, WindowId } from '../core/types.js'

/*
 * Moving or resizing the key window from the keyboard (#158), decided in one place. The mode owns only the
 * arrow keys, Return and Escape, and only while the keyboard is in the moving window, as a pointer capture owns
 * the pointer: anything else ends it. Ending keeps what is shown, unless the desk changed the window meanwhile,
 * when the desk's change stands. Pure, so every way out is in the table below and tested without a page.
 */

/** A window being moved or resized from the keyboard. */
export interface Keyed {
  readonly id: WindowId
  readonly gesture: 'move' | 'resize'
  /** Where the steps are counted from: where the gesture started. */
  readonly origin: Frame
  /** Where it is shown now. */
  readonly frame: Frame
  /** Where it was shown when the mode began: shown there again, never stepped or stepped back, it is left as it was. */
  readonly from: Frame
  /** The window as the mode found it: the desk replacing it (a snap, Arrange, zoom, close) ends the mode. */
  readonly was: DeskWindow
}

/** What can happen while a window is keyed. */
export type KeyedEvent =
  /** The desk, the key window or the layout, as they are now. */
  | { readonly type: 'desk'; readonly window: DeskWindow | undefined; readonly key: WindowId | null; readonly desktop: boolean }
  /** A key pressed. `plain`: no Ctrl, Alt or ⌘, and no text being composed. `inside`: in the moving window, or with nothing focused. */
  | { readonly type: 'key'; readonly key: string; readonly shift: boolean; readonly plain: boolean; readonly inside: boolean }
  /** A pointer pressed anywhere, or a sheet attached to the moving window: either ends it as Return would (#530), as a sheet ends a live move in AppKit. */
  | { readonly type: 'pointer' | 'sheet' }
  /** The focus moved; `inside` says whether into the moving window. */
  | { readonly type: 'focus'; readonly inside: boolean }
  /** The page lost the focus: another app or workspace, the arrows no longer the person's here. */
  | { readonly type: 'blur' }

/**
 * What to do: nothing (the event is not the mode's), a step to take, or the end of the mode. Ending `keep`s what is
 * shown, puts it `back`, or ends `quiet`ly when the desk's change stands. `apply` is how what is kept reaches the
 * desk: `float`, for the key window, brings it forward; `place` leaves the stack and the dock alone.
 */
export type KeyedNext =
  | { readonly kind: 'pass' }
  | { readonly kind: 'step'; readonly dx: number; readonly dy: number }
  | { readonly kind: 'end'; readonly how: 'keep' | 'back' | 'quiet'; readonly apply: 'float' | 'place' | null }

const STEPS: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

const same = (a: Frame, b: Frame) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height

/** Ends keeping what is shown: nothing to apply if it is where it was. */
const keep = (keyed: Keyed, stillKey: boolean): KeyedNext => ({
  kind: 'end',
  how: 'keep',
  apply: same(keyed.frame, keyed.from) ? null : stillKey ? 'float' : 'place',
})

const BACK: KeyedNext = { kind: 'end', how: 'back', apply: null }
const QUIET: KeyedNext = { kind: 'end', how: 'quiet', apply: null }
const PASS: KeyedNext = { kind: 'pass' }

/** The mode's one decision, in order: the desk first, then where the keyboard and pointer are, then the keys. */
export function nextKeyed(keyed: Keyed, event: KeyedEvent): KeyedNext {
  switch (event.type) {
    case 'desk':
      // Snapped, arranged, zoomed, restored or closed: that is what it shows, even if another became key at once.
      if (event.window !== keyed.was) return QUIET
      // Another key window, or this one minimized: what was shown is kept, without bringing it forward.
      if (event.key !== keyed.id) return keep(keyed, false)
      // One window at a time shows no frame to keep.
      if (!event.desktop) return BACK
      return PASS
    case 'pointer':
    case 'sheet':
      return keep(keyed, true)
    case 'focus':
      return event.inside ? PASS : keep(keyed, true)
    case 'blur':
      // Left mid-move, as a drag that loses its pointer: nothing kept that the person didn't say to keep.
      return BACK
    case 'key': {
      if (!event.plain || !event.inside) return PASS
      const step = STEPS[event.key]
      if (step) {
        const by = event.shift ? 50 : 10
        return { kind: 'step', dx: step[0] * by, dy: step[1] * by }
      }
      if (event.key === 'Enter') return keep(keyed, true)
      if (event.key === 'Escape') return BACK
      return PASS
    }
  }
}
