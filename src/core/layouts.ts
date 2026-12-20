import type { Frame, Size, Stage, WindowLimits } from './types.js'
import { deskStorageKey } from './storageKey.js'

/*
 * Windows that come back the way they were left. Close a window you had made small and put in a
 * corner, open it tomorrow, and it is small and in the corner again; one you zoomed to fill the desk
 * fills it again.
 *
 * What is remembered is per kind of window, not per id: `query#2` opens where `query` was last left.
 * A remembered frame is a promise about a screen that may have changed, so it is fitted to the
 * current one: moved in until it is on the desk, made smaller if the desk is now smaller, and given
 * up for filling if it would be too small to use. A second window of a kind already open steps down
 * and to the right of it, as a cascade does, rather than opening exactly on top and hiding it.
 */

/** How a kind of window was last left: filled, or free at a frame. What a `LayoutStore` keeps, per kind. */
export type SavedLayout = { readonly mode: 'filled' } | { readonly mode: 'floating'; readonly frame: Frame }

/** Where layouts are kept. Synchronous: a window opens now, not after a round trip. */
export interface LayoutStore {
  load(type: string): SavedLayout | undefined
  save(type: string, layout: SavedLayout): void
}

/** The narrowest and shortest a window is dragged to or remembered at. */
export const MIN: Size = { width: 240, height: 160 }

/** Keeps layouts in this browser, under `desk.layouts.<key>` (`desk.<scope>.layouts.<key>` with a `scope`). */
export function localLayoutStore(key: string, scope?: string): LayoutStore {
  const name = deskStorageKey(scope, 'layouts', key)
  const read = (): Record<string, SavedLayout> => {
    try {
      const raw = globalThis.localStorage?.getItem(name)
      const parsed: unknown = raw ? JSON.parse(raw) : {}
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, SavedLayout>) : {}
    } catch {
      return {}
    }
  }
  return {
    load: type => validLayout(read()[type]),
    save(type, layout) {
      try {
        globalThis.localStorage?.setItem(name, JSON.stringify({ ...read(), [type]: layout }))
      } catch {
        // Private windows and full storage: windows still open, just not where they were.
      }
    },
  }
}

const finite = (...values: unknown[]) => values.every(v => typeof v === 'number' && Number.isFinite(v))

/** Storage is outside the program: anything that is not a layout is treated as none. Any store's, not only this one's. */
export function validLayout(layout: unknown): SavedLayout | undefined {
  const l = layout as SavedLayout | undefined
  if (l?.mode === 'filled') return l
  if (l?.mode === 'floating' && l.frame && finite(l.frame.x, l.frame.y, l.frame.width, l.frame.height)) return l
  return undefined
}

/**
 * A remembered frame on today's desk: on screen, no bigger than the desk, or null if shrinking it would make it
 * too small to use. A window opened smaller than `min` (a clock at its own size) stays that size while it fits.
 */
export function fitFrame(frame: Frame, stage: Stage, min: Size = MIN): Frame | null {
  const { top = 0 } = stage
  const width = Math.min(frame.width, stage.width)
  const height = Math.min(frame.height, stage.height - top)
  if (width < Math.min(min.width, Math.max(1, frame.width)) || height < Math.min(min.height, Math.max(1, frame.height))) return null
  return {
    x: Math.max(0, Math.min(frame.x, stage.width - width)),
    y: Math.max(top, Math.min(frame.y, stage.height - height)),
    width,
    height,
  }
}

/**
 * Where another window of a kind goes when some are already free on the desk: a step down and right
 * of the one in front, back to the top-left when that would run off the desk, and never exactly on
 * top of one already there.
 */
export function stepFrom(frame: Frame, open: readonly Frame[], stage: Stage, step: { x: number; y: number }, margin: number): Frame {
  const front = open.at(-1)
  const { width, height } = frame
  const { top = 0 } = stage
  // The step a window with a preferred size takes when there is no unused space: whole on the desk, however full.
  const room = { x: margin, y: top + margin, width: stage.width - margin, height: stage.height - top - margin }
  return front ? stepped({ room, size: { width, height }, windows: open, focused: front, gap: 0, step }) : frame
}

/*
 * Where a window that says how big it likes to be opens. Nothing below knows what a desk is: a room,
 * the frames in it and a size go in, and a frame comes out, the same one every time.
 */

/** A width or height held to a window's limits the way CSS holds it: the minimum wins over the maximum. */
export const held = (value: number, min = 0, max = Infinity): number => Math.max(min, Math.min(max || Infinity, value))

/** The whole pixels in a frame: a window at a fraction of one has a blurred edge and blurred text. */
export function whole(frame: Frame): Frame {
  const x = Math.ceil(frame.x)
  const y = Math.ceil(frame.y)
  return { x, y, width: Math.floor(frame.x + frame.width) - x, height: Math.floor(frame.y + frame.height) - y }
}

const said = (value: number | undefined): value is number => value !== undefined && value > 0

/** Does this window say how big it likes to be? */
export const prefers = (limits: WindowLimits | null | undefined): limits is WindowLimits =>
  said(limits?.preferredWidth) || said(limits?.preferredHeight)

/**
 * The sizes a window opens at, so apps choose from the same few rather than each inventing its own. Each is a
 * preferred size and limits nothing: `limits: id => WINDOW_SIZES.document`, or `<Desktop defaultLimits>`.
 * On a desk too small for one and its margin, as a laptop's often is, the window opens filling.
 */
export const WINDOW_SIZES = Object.freeze({
  /** A form or settings window. */
  form: Object.freeze({ preferredWidth: 720, preferredHeight: 640 }),
  /** A document or a conversation. */
  document: Object.freeze({ preferredWidth: 960, preferredHeight: 820 }),
  /** An app that is a workspace: a graph, an editor, a table. */
  workspace: Object.freeze({ preferredWidth: 1280, preferredHeight: 900 }),
}) satisfies Readonly<Record<string, WindowLimits>>

/**
 * The size a window opens at in a room, between its minimum and maximum, or null when it does not say
 * or the room is too small for it. Said in one dimension only, it takes all the room there is in the other.
 */
export function preferredSize(limits: WindowLimits | null | undefined, room: Size): Size | null {
  if (!prefers(limits)) return null
  const { preferredWidth: w, preferredHeight: h } = limits
  const width = Math.round(held(said(w) ? Math.max(MIN.width, w) : room.width, limits.minWidth, limits.maxWidth))
  const height = Math.round(held(said(h) ? Math.max(MIN.height, h) : room.height, limits.minHeight, limits.maxHeight))
  return width <= room.width && height <= room.height ? { width, height } : null
}

export interface Placement {
  /** Where the window may be: the desk inside its margin. */
  readonly room: Frame
  /** No bigger than the room. */
  readonly size: Size
  /** Every window that can be seen. One that fills the desk is the whole room. */
  readonly windows: readonly Frame[]
  /** The window in front, which a window that finds no space opens over. */
  readonly focused?: Frame | null
  /** Kept between windows where there is room for it. */
  readonly gap: number
  readonly step: { readonly x: number; readonly y: number }
}

/** The place nearest the middle of the room that covers no window, staying `gap` clear of each, or null. */
function unused({ room, size, windows }: Placement, gap: number): Frame | null {
  const { x: left, y: top } = room
  const right = left + room.width - size.width
  const bottom = top + room.height - size.height
  const middle = { x: Math.round((left + right) / 2), y: Math.round((top + bottom) / 2) }
  const taken = windows.map(w => ({
    left: Math.floor(w.x - gap - size.width),
    top: Math.floor(w.y - gap - size.height),
    right: Math.ceil(w.x + w.width + gap),
    bottom: Math.ceil(w.y + w.height + gap),
  }))
  // The nearest place is the middle, or has each side against a window or on the middle line.
  const xs = [...new Set([middle.x, ...taken.flatMap(t => [t.left, t.right])])].filter(x => x >= left && x <= right)
  const ys = [...new Set([middle.y, ...taken.flatMap(t => [t.top, t.bottom])])].filter(y => y >= top && y <= bottom)
  let best: { x: number; y: number; far: number } | null = null
  for (const y of ys) {
    for (const x of xs) {
      const far = (x - middle.x) ** 2 + (y - middle.y) ** 2
      // As near as each other: the one lower down, then further right, as a cascade goes.
      if (best && (far > best.far || (far === best.far && (y < best.y || (y === best.y && x <= best.x))))) continue
      if (taken.some(t => x > t.left && x < t.right && y > t.top && y < t.bottom)) continue
      best = { x, y, far }
    }
  }
  return best && { x: best.x, y: best.y, ...size }
}

/** A step down and right of the window in front, back to the top-left past the edge, always whole in the room. */
function stepped({ room, size, windows, focused, step }: Placement): Frame {
  const slack = { x: room.width - size.width, y: room.height - size.height }
  const clear = (f: Frame) => !windows.some(w => w.x === f.x && w.y === f.y)
  const at = (x: number, y: number): Frame => ({ x: Math.round(x), y: Math.round(y), ...size })
  const front = focused ?? room
  let next = at(Math.max(room.x, front.x + step.x), Math.max(room.y, front.y + step.y))
  for (let tries = 0; tries <= windows.length; tries++) {
    if (next.x > room.x + slack.x || next.y > room.y + slack.y) next = at(room.x, room.y)
    if (clear(next)) return next
    next = at(next.x + step.x, next.y + step.y)
  }
  // Too little room to step in: as many places along the diagonal as there are windows, and one more.
  for (let k = 0; k <= windows.length; k++) {
    const part = k / Math.max(1, windows.length)
    const corner = at(room.x + slack.x * part, room.y + slack.y * part)
    if (clear(corner)) return corner
  }
  return at(room.x, room.y)
}

/**
 * The frame a window of this size opens at: where it covers no window, nearest the middle of the room;
 * and where it would cover one wherever it went, in front of the focused window, a step down and right of it.
 */
export function openFrame(placement: Placement): Frame {
  const p = { ...placement, room: whole(placement.room) }
  return unused(p, p.gap) ?? unused(p, 0) ?? stepped(p)
}
