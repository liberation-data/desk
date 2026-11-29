import type { Frame, Size, WindowLimits } from './types.js'

/*
 * Where a window that says how big it likes to be opens. Nothing here knows what a desk is: a room,
 * the frames in it and a size go in, and a frame comes out, the same one every time.
 */

/** The narrowest and shortest a window is dragged to or remembered at. */
export const MIN: Size = { width: 240, height: 160 }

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
