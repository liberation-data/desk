import { describe, expect, it } from 'vitest'
import { animate, FADE_MS, linear, SLIDE_MS, slideOffsets, slidePlan, spring } from '../../src/shell/index.js'
import type { FrameClock } from '../../src/shell/index.js'

/** A clock the test moves by hand: frames come only when it says, timers fire as time passes. */
function manualClock() {
  let now = 0
  let frames: (() => void)[] = []
  let timers: { at: number; run: () => void }[] = []
  const clock: FrameClock = {
    now: () => now,
    frame: cb => void frames.push(cb),
    after: (ms, cb) => void timers.push({ at: now + ms, run: cb }),
  }
  const fire = () => {
    const due = timers.filter(t => t.at <= now)
    timers = timers.filter(t => t.at > now)
    due.forEach(t => t.run())
  }
  return {
    clock,
    /** One frame, `ms` after the last. */
    frame(ms = 16) {
      now += ms
      fire()
      const run = frames
      frames = []
      run.forEach(cb => cb())
    },
    /** Time passes with no frames at all, as for a covered window. */
    idle(ms: number) {
      now += ms
      fire()
    },
  }
}

describe('the spring', () => {
  it('starts at 0, rises without overshooting, and is exactly 1 at its duration', () => {
    const at = spring(SLIDE_MS)
    expect(at(0)).toBe(0)
    let last = 0
    for (let t = 10; t < SLIDE_MS; t += 10) {
      const p = at(t)
      expect(p).toBeGreaterThanOrEqual(last)
      expect(p).toBeLessThan(1)
      last = p
    }
    expect(at(SLIDE_MS)).toBe(1)
    expect(at(SLIDE_MS + 100)).toBe(1)
  })

  it('is within a tenth of a pixel of 4K wide just before it ends', () => {
    expect(1 - spring(SLIDE_MS)(SLIDE_MS - 1)).toBeLessThan(0.1 / 3840 + 1e-4)
  })

  it('carries on from where a slide was caught, and from its speed', () => {
    const fromHalf = spring(SLIDE_MS, 0.5)
    expect(fromHalf(0)).toBeCloseTo(0.5)
    const flung = spring(SLIDE_MS, 0.5, 8)
    expect(flung(20)).toBeGreaterThan(fromHalf(20))
  })

  it('never passes 1, however hard it is flung', () => {
    const flung = spring(SLIDE_MS, 0.5, 40)
    for (let t = 0; t <= SLIDE_MS; t += 5) expect(flung(t)).toBeLessThanOrEqual(1)
  })
})

describe('the offsets', () => {
  // Right to left the row runs the other way (desk#606): the next workspace is on the left, so it comes in from there.
  it('mirrors in right to left: going on, the leaving desktop goes out to the right and the next comes in from the left', () => {
    expect(slideOffsets(0, 1, 1000, true)).toEqual({ leaving: 0, arriving: -1000 })
    expect(slideOffsets(0.25, 1, 1000, true)).toEqual({ leaving: 250, arriving: -750 })
    expect(slideOffsets(1, 1, 1000, true)).toEqual({ leaving: 1000, arriving: 0 })
    expect(slideOffsets(0.25, -1, 1000, true)).toEqual({ leaving: -250, arriving: 750 })
    for (const p of [0.1, 0.33, 0.5, 0.77]) for (const direction of [1, -1] as const) {
      const ltr = slideOffsets(p, direction, 1001)
      const rtl = slideOffsets(p, direction, 1001, true)
      expect([rtl.leaving, rtl.arriving]).toEqual([-ltr.leaving || 0, -ltr.arriving || 0])
    }
  })

  it('leaves left to right as it was, with the direction given or not', () => {
    for (const p of [0, 0.3, 1]) for (const direction of [1, -1] as const) expect(slideOffsets(p, direction, 1000, false)).toEqual(slideOffsets(p, direction, 1000))
  })

  it('moves the leaving desktop out and the arriving one in, with no gap between them', () => {
    expect(slideOffsets(0, 1, 1000)).toEqual({ leaving: -0, arriving: 1000 })
    expect(slideOffsets(1, 1, 1000)).toEqual({ leaving: -1000, arriving: 0 })
    for (const p of [0.1, 0.33, 0.5, 0.77]) {
      const { leaving, arriving } = slideOffsets(p, 1, 1001)
      expect(arriving - leaving).toBe(1001)
      expect(Number.isInteger(leaving)).toBe(true)
    }
  })

  it('leaves no gap and no overlap at any width and progress, in whole pixels', () => {
    for (let width = 1; width <= 4000; width += 37.25) {
      for (let p = 0; p <= 1; p += 0.0137) {
        for (const direction of [1, -1] as const) {
          const { leaving, arriving } = slideOffsets(p, direction, width)
          expect(Number.isInteger(leaving) && Number.isInteger(arriving)).toBe(true)
          expect(Math.abs(arriving - leaving)).toBe(Math.round(width))
        }
      }
    }
  })

  it('goes the other way going back', () => {
    expect(slideOffsets(0.5, -1, 1000)).toEqual({ leaving: 500, arriving: -500 })
  })
})

describe('the plan', () => {
  it('slides for 350 ms, or fades for 120 under reduced motion', () => {
    expect(slidePlan(false)).toEqual({ kind: 'slide', durationMs: SLIDE_MS })
    expect(slidePlan(true)).toEqual({ kind: 'fade', durationMs: FADE_MS })
    expect(linear(120)(60)).toBe(0.5)
  })
})

describe('animate', () => {
  it('steps each frame and ends at exactly 1', async () => {
    const m = manualClock()
    const seen: number[] = []
    const run = animate({ durationMs: 100, step: p => seen.push(p), clock: m.clock })
    for (let i = 0; i < 8; i++) m.frame(16)
    expect(await run.done).toBe('finished')
    expect(seen.at(-1)).toBe(1)
    expect(seen.slice(0, -1).every(p => p > 0 && p < 1)).toBe(true)
  })

  it('jumps to the end when frames stop coming, as in a covered window', async () => {
    const m = manualClock()
    const seen: number[] = []
    const run = animate({ durationMs: 100, step: p => seen.push(p), clock: m.clock, timeoutMs: 50 })
    m.frame(16)
    m.idle(200)
    expect(await run.done).toBe('jumped')
    expect(seen.at(-1)).toBe(1)
  })

  it('steps to 1 once when it jumps, and a frame arriving late steps nothing', async () => {
    const m = manualClock()
    const seen: number[] = []
    const run = animate({ durationMs: 100, step: p => seen.push(p), clock: m.clock, timeoutMs: 50 })
    m.frame(16)
    m.idle(200)
    m.frame(16)
    m.idle(500)
    expect(await run.done).toBe('jumped')
    expect(seen.filter(p => p === 1)).toHaveLength(1)
    expect(seen.at(-1)).toBe(1)
    expect(run.progress()).toBe(1)
  })

  it('jumps even with no frame at all', async () => {
    const m = manualClock()
    const run = animate({ durationMs: 100, step: () => {}, clock: m.clock, timeoutMs: 50 })
    m.idle(160)
    expect(await run.done).toBe('jumped')
  })

  it('stops where it is, for a gesture that catches it', async () => {
    const m = manualClock()
    const seen: number[] = []
    const run = animate({ durationMs: 350, step: p => seen.push(p), clock: m.clock })
    m.frame(50)
    const at = run.progress()
    run.stop()
    m.frame(16)
    expect(await run.done).toBe('stopped')
    expect(seen.at(-1)).toBe(at)
    expect(at).toBeGreaterThan(0)
    expect(at).toBeLessThan(1)
    // Its time running out later moves nothing: the next animation owns the views now.
    m.idle(1000)
    expect(seen.at(-1)).toBe(at)
  })

  it('runs a second animation, caught from the first, on its own', async () => {
    const m = manualClock()
    const first: number[] = []
    const second: number[] = []
    const a = animate({ durationMs: 350, step: p => first.push(p), clock: m.clock })
    m.frame(50)
    a.stop()
    const b = animate({ durationMs: 350, curve: spring(350, a.progress()), step: p => second.push(p), clock: m.clock })
    const count = first.length
    for (let i = 0; i < 30; i++) m.frame(16)
    expect(await b.done).toBe('finished')
    expect(first).toHaveLength(count)
    expect(second[0]).toBeGreaterThanOrEqual(a.progress())
    expect(second.at(-1)).toBe(1)
  })
})
