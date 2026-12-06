import { describe, expect, it } from 'vitest'
import { openFrame, preferredSize } from '../../src/core/index.js'
import type { Frame, Placement } from '../../src/core/index.js'

const ROOM: Frame = { x: 16, y: 16, width: 1888, height: 1000 }
const SIZE = { width: 480, height: 400 }
const at = (x: number, y: number, width = 480, height = 400): Frame => ({ x, y, width, height })
const open = (windows: readonly Frame[], more: Partial<Placement> = {}) =>
  openFrame({ room: ROOM, size: SIZE, windows, focused: windows.at(-1) ?? null, gap: 16, step: { x: 32, y: 28 }, ...more })

const overlap = (a: Frame, b: Frame) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
const inside = (f: Frame, room: Frame) =>
  f.x >= room.x && f.y >= room.y && f.x + f.width <= room.x + room.width && f.y + f.height <= room.y + room.height

/** Repeatable: the same cases every run, so a failure can be looked at again. */
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

describe('the size a window opens at', () => {
  const room = { width: 1000, height: 600 }

  it('is the size it prefers', () => {
    expect(preferredSize({ preferredWidth: 480, preferredHeight: 400 }, room)).toEqual({ width: 480, height: 400 })
  })

  it('is not said by limits that declare no preferred size', () => {
    expect(preferredSize({ minWidth: 300, maxWidth: 480, maxHeight: 400 }, room)).toBeNull()
    expect(preferredSize(null, room)).toBeNull()
    for (const none of [0, -1, NaN]) expect(preferredSize({ preferredWidth: none }, room)).toBeNull()
    expect(preferredSize({ preferredWidth: 0, preferredHeight: 400 }, room)).toEqual({ width: 1000, height: 400 })
  })

  it('takes all the room there is in a dimension not declared, up to its maximum', () => {
    expect(preferredSize({ preferredWidth: 480 }, room)).toEqual({ width: 480, height: 600 })
    expect(preferredSize({ preferredHeight: 400 }, room)).toEqual({ width: 1000, height: 400 })
    expect(preferredSize({ preferredWidth: 480, maxHeight: 500 }, room)).toEqual({ width: 480, height: 500 })
  })

  it('is held between the minimum and the maximum, the minimum winning as in CSS', () => {
    expect(preferredSize({ preferredWidth: 300, preferredHeight: 200, minWidth: 360, minHeight: 260 }, room)).toEqual({ width: 360, height: 260 })
    expect(preferredSize({ preferredWidth: 900, preferredHeight: 500, maxWidth: 800, maxHeight: 450 }, room)).toEqual({ width: 800, height: 450 })
    expect(preferredSize({ preferredWidth: 900, minWidth: 500, maxWidth: 400 }, room)?.width).toBe(500)
  })

  it('is never smaller than a window can be made by hand, or it would come back filling the desk', () => {
    expect(preferredSize({ preferredWidth: 100, preferredHeight: 100 }, room)).toEqual({ width: 240, height: 160 })
  })

  it('is nothing when the room is too small, by a pixel, in either dimension', () => {
    expect(preferredSize({ preferredWidth: 1000, preferredHeight: 600 }, room)).toEqual(room)
    expect(preferredSize({ preferredWidth: 1001, preferredHeight: 600 }, room)).toBeNull()
    expect(preferredSize({ preferredWidth: 1000, preferredHeight: 601 }, room)).toBeNull()
    expect(preferredSize({ preferredWidth: 480, minHeight: 601 }, room)).toBeNull()
  })
})

describe('opening in unused space', () => {
  it('takes the middle of an empty room', () => {
    expect(open([])).toEqual(at(720, 316))
  })

  it('goes beside a window in the middle, a gap away, to the right first', () => {
    expect(open([at(720, 316)], { room: { ...ROOM, height: 500 } })).toEqual(at(1216, 66))
  })

  it('goes to the other side when the right is taken', () => {
    const room = { ...ROOM, height: 500 }
    const first = open([], { room })
    const second = open([first], { room })
    expect(open([first, second], { room })).toEqual(at(first.x - 496, 66))
  })

  it('goes below a window in the middle before above it', () => {
    const room = { ...ROOM, width: 500, height: 1400 }
    expect(open([at(26, 516)], { room })).toEqual(at(26, 932))
  })

  it('clears a window that ends at a fraction of a pixel', () => {
    const room = { x: 0, y: 0, width: 581, height: 400 }
    expect(open([at(0, 0, 100.5)], { room })).toEqual(at(101, 0))
  })

  it('takes the place nearest the middle, not the first free one', () => {
    // Beside it is 496 away, below it 416.
    expect(open([at(720, 316)], { room: { ...ROOM, height: 1400 } })).toEqual(at(720, 732))
  })

  it('does not keep the gap where keeping it would mean covering a window', () => {
    const room = { x: 0, y: 0, width: 960, height: 400 }
    expect(open([at(0, 0)], { room })).toEqual(at(480, 0))
  })

  it('counts only what a window partly off the desk covers of it', () => {
    const room = { x: 0, y: 0, width: 600, height: 400 }
    expect(open([at(-400, -300)], { room })).toEqual(at(96, 0))
  })

  it('fits between windows that overlap each other', () => {
    const windows = [at(16, 16, 700, 1000), at(400, 100, 500, 800)]
    const frame = open(windows)
    expect(frame).toEqual(at(916, 316))
    expect(windows.some(w => overlap(w, frame))).toBe(false)
  })

  it('does not depend on the order of the windows', () => {
    const windows = [at(100, 100), at(900, 500), at(1300, 40, 300, 300)]
    const focused = windows[0]!
    expect(open([...windows].reverse(), { focused })).toEqual(open(windows, { focused }))
  })
})

describe('opening where there is no unused space', () => {
  it('steps down and right of the window in front', () => {
    expect(open([ROOM])).toEqual(at(48, 44))
    expect(open([ROOM, at(300, 200)])).toEqual(at(332, 228))
  })

  it('skips a step with a window on it', () => {
    const front = at(300, 200)
    expect(open([ROOM, at(332, 228), front])).toEqual(at(364, 256))
  })

  it('goes back to the top-left past the edge', () => {
    expect(open([ROOM, at(1424, 316)])).toEqual(at(48, 44)) // the top-left itself is the filled window's
    expect(open([at(0, 0, 1920, 1032), at(1424, 316)])).toEqual(at(16, 16))
  })

  it('is whole on the desk over a window that is not', () => {
    expect(open([ROOM, at(-300, 200)])).toEqual(at(16, 228))
    expect(open([ROOM, at(1800, 900)])).toEqual(at(48, 44))
  })

  it('hides no window exactly, however little room there is to step in', () => {
    const room = { x: 0, y: 0, width: 500, height: 420 }
    const windows: Frame[] = [room]
    for (let i = 0; i < 12; i++) windows.push(open(windows, { room }))
    expect(new Set(windows.map(w => `${w.x},${w.y},${w.width}`)).size).toBe(13)
    expect(windows.every(w => inside(w, room))).toBe(true)
  })

  it('still answers when the room is exactly the window', () => {
    const room = { x: 0, y: 0, ...SIZE }
    expect(open([room, room], { room })).toEqual(room)
  })
})

describe('whatever is open', () => {
  /** Every whole-pixel place, checked one by one: slow, and plainly right. */
  const nearest = (room: Frame, size: { width: number; height: number }, windows: readonly Frame[], gap: number) => {
    const middle = { x: Math.round(room.x + (room.width - size.width) / 2), y: Math.round(room.y + (room.height - size.height) / 2) }
    let best = Infinity
    for (let y = room.y; y <= room.y + room.height - size.height; y++) {
      for (let x = room.x; x <= room.x + room.width - size.width; x++) {
        const grown = { x: x - gap, y: y - gap, width: size.width + gap * 2, height: size.height + gap * 2 }
        if (!windows.some(w => overlap(w, grown))) best = Math.min(best, (x - middle.x) ** 2 + (y - middle.y) ** 2)
      }
    }
    return { best, middle }
  }

  it('is nearest the middle of every free place, checked against trying them all', () => {
    const random = seeded(61)
    const int = (n: number) => Math.floor(random() * n)
    let free = 0
    let tight = 0
    for (let run = 0; run < 600; run++) {
      const room = { x: int(5), y: int(5), width: 30 + int(50), height: 24 + int(40) }
      const size = { width: 6 + int(16), height: 5 + int(14) }
      const windows = Array.from({ length: int(8) }, () => at(int(90) - 20, int(70) - 20, 4 + int(30), 4 + int(24)))
      const gap = int(9)
      const frame = open(windows, { room, size, gap })
      expect(inside(frame, room)).toBe(true)
      expect(frame).toMatchObject(size)
      const kept = nearest(room, size, windows, gap)
      const touching = kept.best < Infinity ? kept : nearest(room, size, windows, 0)
      if (touching.best === Infinity) continue
      free++
      if (touching !== kept) tight++
      expect(windows.some(w => overlap(w, frame))).toBe(false)
      expect((frame.x - touching.middle.x) ** 2 + (frame.y - touching.middle.y) ** 2).toBe(touching.best)
    }
    // The cases are worth something: plenty with space, and some with none to spare.
    expect(free).toBeGreaterThan(200)
    expect(tight).toBeGreaterThan(20)
  })

  it('stays on whole pixels, uncovering and inside, among windows at fractions of one', () => {
    const random = seeded(7)
    for (let run = 0; run < 400; run++) {
      const room = { x: random() * 20, y: random() * 20, width: 900 + random() * 900, height: 600 + random() * 500 }
      const size = { width: 240 + Math.floor(random() * 200), height: 160 + Math.floor(random() * 200) }
      const windows = Array.from({ length: Math.floor(random() * 5) }, () => at(random() * 1500, random() * 900, 200 + random() * 300, 150 + random() * 200))
      const frame = open(windows, { room, size })
      expect(inside(frame, room)).toBe(true)
      expect(open(windows, { room, size })).toEqual(frame)
      // A place that covers nothing is on whole pixels; a step from a window at a fraction rounds too.
      expect([frame.x, frame.y].every(Number.isInteger)).toBe(true)
    }
  })

  it('is quick with fifty windows open', () => {
    const random = seeded(3)
    const windows = Array.from({ length: 50 }, () => at(random() * 3700, random() * 2000, 240, 160))
    const room = { x: 16, y: 16, width: 3808, height: 2128 }
    const started = performance.now()
    for (let i = 0; i < 20; i++) open(windows, { room })
    // A frame each is 16 ms; this is a few, with slack for a busy machine.
    expect((performance.now() - started) / 20).toBeLessThan(16)
  })
})
