import { describe, expect, it } from 'vitest'
import type { AppGesture } from '../../src/core/index.js'
import { COMMIT_DISTANCE, createSwipeController, FADE_MS, SLIDE_MS, swipeDecision, swipeProgress } from '../../src/shell/index.js'
import type { FrameClock, SlideFrame } from '../../src/shell/index.js'
import { seeded } from '../seeded.js'

function manualClock() {
  let now = 0
  let frames: (() => void)[] = []
  let timers: { at: number; run: () => void }[] = []
  const clock: FrameClock = { now: () => now, frame: cb => void frames.push(cb), after: (ms, cb) => void timers.push({ at: now + ms, run: cb }) }
  const tick = (ms = 16) => {
    now += ms
    const due = timers.filter(t => t.at <= now)
    timers = timers.filter(t => t.at > now)
    due.forEach(t => t.run())
    const run = frames
    frames = []
    run.forEach(cb => cb())
  }
  return { clock, tick, run: async (ms: number) => { for (let t = 0; t < ms; t += 16) tick(16); await Promise.resolve(); await Promise.resolve() } }
}

const g = (phase: AppGesture['phase'], delta: number, velocity?: number): AppGesture => ({ type: 'swipe', phase, delta, ...(velocity === undefined ? {} : { velocity }) })

function setup({ current = 1, count = 3, reduced = false, rtl = false } = {}) {
  const m = manualClock()
  const frames: SlideFrame[] = []
  const arrived: number[] = []
  let at = current
  const c = createSwipeController({
    count: () => count,
    current: () => at,
    width: () => 1000,
    reducedMotion: () => reduced,
    ...(rtl ? { rightToLeft: () => true } : {}),
    clock: m.clock,
    frame: f => frames.push(f),
    arrive: i => arrived.push((at = i)),
  })
  return { c, m, frames, arrived, last: () => frames.at(-1)!, switchTo: (i: number) => (at = i) }
}

describe('swipeProgress', () => {
  it('follows the fingers one to one, up to a whole workspace', () => {
    expect(swipeProgress(0, 250, 1000, true, true)).toBe(0.25)
    expect(swipeProgress(0, -400, 1000, true, true)).toBe(-0.4)
    expect(swipeProgress(0.3, 200, 1000, true, true)).toBe(0.5)
    expect(swipeProgress(0, 5000, 1000, true, true)).toBe(1)
  })

  it('gives only a little where there is nowhere to go', () => {
    const p = swipeProgress(0, 500, 1000, true, false)
    expect(p).toBeGreaterThan(0)
    expect(p).toBeLessThan(0.15)
    expect(swipeProgress(0, 900, 1000, true, false)).toBeGreaterThan(p)
  })
})

describe('swipeDecision', () => {
  it('goes on past half way, and back short of it, when released slowly', () => {
    expect(swipeDecision(COMMIT_DISTANCE + 0.01, 0, true, true)).toBe(1)
    expect(swipeDecision(-0.6, 0, true, true)).toBe(-1)
    expect(swipeDecision(0.4, 0.1, true, true)).toBe(0)
  })

  it('goes with a flick whatever the distance, and back with one toward the start', () => {
    expect(swipeDecision(0.1, 1.2, true, true)).toBe(1)
    expect(swipeDecision(0.8, -1.2, true, true)).toBe(0)
    expect(swipeDecision(0, -1, true, true)).toBe(-1)
  })

  it('never goes where there is no workspace', () => {
    expect(swipeDecision(0.9, 2, true, false)).toBe(0)
  })
})

describe('the controller', () => {
  it('draws each move one to one, from the current workspace toward its neighbour', () => {
    const { c, last } = setup()
    c.gesture(g('begin', 0))
    c.gesture(g('move', 300))
    expect(last()).toEqual({ from: 1, to: 2, progress: 0.3, offsets: { leaving: -300, arriving: 700 } })
    c.gesture(g('move', -200))
    expect(last()).toMatchObject({ from: 1, to: 0, progress: 0.2, offsets: { leaving: 200, arriving: -800 } })
  })

  it('goes on when released past half way, on the spring, and lands', async () => {
    const { c, m, arrived, frames, last } = setup()
    c.gesture(g('begin', 0))
    c.gesture(g('move', 600))
    c.gesture(g('end', 600, 0))
    expect(c.busy()).toBe(true)
    await m.run(SLIDE_MS + 50)
    expect(arrived).toEqual([2])
    expect(last()).toMatchObject({ from: 1, to: 2, progress: 1, offsets: { leaving: -1000, arriving: 0 } })
    // Never back past where the fingers left it.
    expect(frames.filter(f => f.progress < 0.6)).toHaveLength(0)
    expect(c.busy()).toBe(false)
  })

  it('springs back when released short, and on a cancel', async () => {
    const { c, m, arrived, last } = setup()
    c.gesture(g('begin', 0))
    c.gesture(g('move', 300))
    c.gesture(g('end', 300, 0))
    await m.run(SLIDE_MS + 50)
    expect(arrived).toEqual([])
    expect(last().progress).toBe(0)
    c.gesture(g('begin', 0))
    c.gesture(g('move', -800))
    c.gesture(g('cancel', -800))
    await m.run(SLIDE_MS + 50)
    expect(arrived).toEqual([])
    expect(last().progress).toBe(0)
  })

  it('goes on with a flick from a short way', async () => {
    const { c, m, arrived } = setup()
    c.gesture(g('begin', 0))
    c.gesture(g('move', -150))
    c.gesture(g('end', -150, -900))
    await m.run(SLIDE_MS + 50)
    expect(arrived).toEqual([0])
  })

  it('catches a slide mid-flight: the fingers take it from where it is', async () => {
    const { c, m, arrived, last } = setup()
    c.gesture(g('begin', 0))
    c.gesture(g('move', 600))
    c.gesture(g('end', 600, 0))
    await m.run(100)
    const caught = last().progress
    expect(caught).toBeGreaterThan(0.6)
    expect(caught).toBeLessThan(1)
    c.gesture(g('begin', 0))
    await m.run(200)
    // Held where it was caught, not settling on.
    expect(last().progress).toBe(caught)
    c.gesture(g('move', -100))
    expect(last().progress).toBeCloseTo(caught - 0.1)
    // Taken all the way back, and let go: home again.
    c.gesture(g('move', -caught * 1000 + 50))
    c.gesture(g('end', -caught * 1000 + 50, -800))
    await m.run(SLIDE_MS + 50)
    expect(arrived).toEqual([])
    expect(last().progress).toBe(0)
  })

  it('lets a key slide be caught as well, and slides to a workspace further than the next', async () => {
    const { c, m, arrived, last } = setup({ current: 0 })
    c.slideTo(2)
    await m.run(100)
    expect(last()).toMatchObject({ from: 0, to: 2 })
    c.gesture(g('begin', 0))
    c.gesture(g('move', 100))
    c.gesture(g('end', 100, 0))
    await m.run(SLIDE_MS + 50)
    expect(arrived).toEqual([2])
  })

  it('springs a caught slide to a further workspace back with that workspace still beside it, on a cancel', async () => {
    const { c, m, arrived, frames } = setup({ current: 0 })
    c.slideTo(2)
    await m.run(100)
    c.gesture(g('begin', 0))
    c.gesture(g('move', 50))
    const settling = frames.length
    c.gesture(g('cancel', 50))
    await m.run(SLIDE_MS + 50)
    expect(arrived).toEqual([])
    expect(frames.slice(settling).every(f => f.to === 2 || f.progress === 0)).toBe(true)
  })

  it('springs back from where it is when a key asks for the workspace it started from', async () => {
    const { c, m, arrived, frames, last } = setup()
    c.slideTo(2)
    await m.run(100)
    const caught = last().progress
    expect(caught).toBeGreaterThan(0)
    c.slideTo(1)
    expect(c.busy()).toBe(true)
    await m.run(16)
    // No jump home: the next frame is still on the way back.
    expect(last().progress).toBeGreaterThan(0)
    expect(last().progress).toBeLessThan(caught)
    await m.run(SLIDE_MS + 50)
    expect(arrived).toEqual([])
    expect(last().progress).toBe(0)
    expect(frames.at(-1)).toMatchObject({ from: 1 })
  })

  it('asked for the workspace on screen with nothing moving, does nothing, and the next swipe starts from the current one', () => {
    const { c, frames, last, switchTo } = setup()
    c.slideTo(1)
    expect(frames).toEqual([])
    expect(c.busy()).toBe(false)
    // The host switched some other way meanwhile, by a click.
    switchTo(0)
    c.gesture(g('begin', 0))
    c.gesture(g('move', 300))
    expect(last()).toMatchObject({ from: 0, to: 1 })
  })

  it('fades in place on a commit under reduced motion, still following the fingers before it', async () => {
    const { c, m, arrived, frames, last } = setup({ reduced: true })
    c.gesture(g('begin', 0))
    c.gesture(g('move', 700))
    expect(last().progress).toBe(0.7)
    const following = frames.length
    c.gesture(g('end', 700, 0))
    await m.run(FADE_MS + 40)
    const fading = frames.slice(following)
    expect(fading.length).toBeGreaterThan(1)
    // Nothing slides on: the arriving desktop fades in at its place over the other, which stays.
    expect(fading.every(f => f.progress === 0.7 && f.offsets.arriving === 0 && f.offsets.leaving === -700)).toBe(true)
    expect(fading.map(f => f.fade)).toEqual([...fading.map(f => f.fade)].sort((a, b) => a! - b!))
    expect(fading.at(-1)!.fade).toBe(1)
    expect(arrived).toEqual([2])
  })

  it('gives only a rubber band at the last workspace, and springs back however hard the flick', async () => {
    const { c, m, arrived, last } = setup({ current: 2 })
    c.gesture(g('begin', 0))
    c.gesture(g('move', 1e9))
    expect(last().progress).toBeLessThan(0.15)
    c.gesture(g('end', 1e9, 1e9))
    await m.run(SLIDE_MS + 50)
    expect(arrived).toEqual([])
    expect(last().progress).toBe(0)
    expect(c.busy()).toBe(false)
  })

  it('draws a rubber band past the first workspace with nothing beside it, moving the way the fingers do', () => {
    const { c, last } = setup({ current: 0 })
    c.gesture(g('begin', 0))
    c.gesture(g('move', -500))
    expect(last()).toMatchObject({ from: 0, to: 0 })
    expect(last().offsets.leaving).toBeGreaterThan(0)
  })

  it('fades in the next workspace, not the current one, on a flick from no distance under reduced motion', async () => {
    const { c, m, arrived, frames } = setup({ reduced: true })
    c.gesture(g('begin', 0))
    c.gesture(g('end', 0, 900))
    await m.run(FADE_MS + 40)
    expect(frames.length).toBeGreaterThan(0)
    expect(frames.every(f => f.from === 1 && f.to === 2)).toBe(true)
    expect(arrived).toEqual([2])
  })

  it('draws home exactly when let go a hair from it', () => {
    const { c, last } = setup()
    c.gesture(g('begin', 0))
    c.gesture(g('move', 0.05))
    c.gesture(g('end', 0.05, 0))
    expect(c.busy()).toBe(false)
    expect(last().progress).toBe(0)
  })

  it('ignores moves with no begin', () => {
    const { c, frames } = setup()
    c.gesture(g('move', 300))
    c.gesture(g('end', 300, 0))
    expect(frames).toEqual([])
  })

  it('is at rest as it tells the host of a landing, so a key from that tells starts afresh', async () => {
    const m = manualClock()
    const frames: SlideFrame[] = []
    const arrived: number[] = []
    let at = 0
    const c = createSwipeController({
      count: () => 3,
      current: () => at,
      width: () => 1000,
      clock: m.clock,
      frame: f => frames.push(f),
      // A host that goes on at once to a workspace asked for while the slide was settling.
      arrive: i => (arrived.push((at = i)), i === 1 && c.slideTo(2)),
    })
    c.slideTo(1)
    await m.run(SLIDE_MS + 50)
    expect(c.busy()).toBe(true)
    await m.run(32)
    expect(frames.at(-1)).toMatchObject({ from: 1, to: 2 })
    await m.run(SLIDE_MS)
    expect(arrived).toEqual([1, 2])
    expect(c.busy()).toBe(false)
  })

  it('stops for good on stop, mid-swipe, mid-settle or mid-fade: no more frames, no landing, and the next swipe starts afresh', async () => {
    for (const reduced of [false, true]) {
      const { c, m, frames, arrived, last } = setup({ reduced })
      c.gesture(g('begin', 0))
      c.gesture(g('move', 600))
      c.stop()
      expect(c.busy()).toBe(false)
      c.gesture(g('move', 700))
      c.gesture(g('end', 700, 0))
      c.gesture(g('begin', 0))
      c.gesture(g('move', 600))
      c.gesture(g('end', 600, 0))
      await m.run(16)
      c.stop()
      c.slideTo(0)
      c.stop()
      const drawn = frames.length
      await m.run(SLIDE_MS + 400)
      expect(frames).toHaveLength(drawn)
      expect(arrived).toEqual([])
      expect(c.busy()).toBe(false)
      c.gesture(g('begin', 0))
      c.gesture(g('move', 250))
      expect(last()).toMatchObject({ from: 1, to: 2, progress: 0.25 })
    }
  })

  it('does not land when stopped from the last frame of a settle', async () => {
    for (const reduced of [false, true]) {
      const m = manualClock()
      const arrived: number[] = []
      const c = createSwipeController({
        count: () => 3,
        current: () => 0,
        width: () => 1000,
        reducedMotion: () => reduced,
        clock: m.clock,
        // A host whose views went away as the slide came in.
        frame: f => (f.progress === 1 || f.fade === 1) && c.stop(),
        arrive: i => arrived.push(i),
      })
      c.slideTo(1)
      await m.run(SLIDE_MS + 50)
      expect(arrived).toEqual([])
      expect(c.busy()).toBe(false)
    }
  })
})

describe('the controller and pinches', () => {
  it('ignores a pinch sent to it straight, as a host that skips the gate might', () => {
    const { c, m, frames, arrived } = setup()
    for (const g of [
      { type: 'pinch', phase: 'begin', scale: 1 },
      { type: 'pinch', phase: 'move', scale: 0.7 },
      { type: 'pinch', phase: 'end', scale: 0.7, velocity: -2 },
    ] as const)
      c.gesture(g)
    expect(c.busy()).toBe(false)
    m.tick(400)
    expect(frames).toEqual([])
    expect(arrived).toEqual([])
  })
})

describe('the controller, driven at random', () => {
  async function drive(seed: number, steps: number) {
    const random = seeded(seed)
    const pick = (n: number) => Math.floor(random() * n)
    const count = 1 + pick(5)
    const width = 1000
    let at = pick(count)
    let clockNow = 0
    let frameQueue: (() => void)[] = []
    let timers: { at: number; run: () => void }[] = []
    const clock: FrameClock = { now: () => clockNow, frame: cb => void frameQueue.push(cb), after: (ms, cb) => void timers.push({ at: clockNow + ms, run: cb }) }
    const log: string[] = [`count ${count}, at ${at}`]
    const fail = (what: string) => expect.fail(`seed ${seed}: ${what}\n${log.join('\n')}`)
    let reduced = false
    /** The workspace the move now under way started from, and what it arrived at. */
    let startedFrom: number | null = null
    let arrivals = 0
    /** What was current when the move under way was asked for. */
    let startAt = at
    let frame: SlideFrame | null = null
    /** Stopped, and not begun or slid since: nothing more is drawn or lands. */
    let stopped = false
    const c = createSwipeController({
      count: () => count,
      current: () => at,
      width: () => width,
      reducedMotion: () => reduced,
      clock,
      frame: f => {
        if (stopped) fail('drew after a stop')
        frame = f
        if (startedFrom === null) {
          // A move starts afresh from whatever is current then: nothing kept from the last one.
          if (f.from !== startAt) fail(`started from ${f.from}, not the current ${startAt}`)
          startedFrom = f.from
        }
        else if (f.from !== startedFrom) fail(`drew from ${f.from} mid-move from ${startedFrom}`)
        if (f.fade !== undefined && f.to === f.from) fail(`faded ${f.from} in over itself`)
        // Alone only at rest, or in a rubber band past either end.
        if (f.to === f.from && f.progress >= 0.15) fail(`nothing beside ${f.from} at ${f.progress}`)
        if (f.from < 0 || f.from >= count || f.to < 0 || f.to >= count) fail(`drew ${f.from} → ${f.to}`)
        const way = f.to >= f.from ? 1 : -1
        if (f.to !== f.from && (f.fade === undefined ? f.offsets.arriving - f.offsets.leaving !== way * width : f.offsets.arriving !== 0)) fail(`a gap: ${JSON.stringify(f)}`)
      },
      arrive: i => {
        log.push(`  arrive ${i}`)
        if (stopped) fail('arrived after a stop')
        if (i < 0 || i >= count) fail(`arrived at ${i}`)
        if (i === startedFrom) fail(`arrived where it started, ${i}`)
        if (++arrivals > 1) fail('arrived twice in one move')
        at = i
        if (random() < 0.3) {
          // A host that goes on at once to another workspace: a new move, from the one just arrived at.
          const next = pick(count)
          log.push(`  slideTo ${next}`)
          startAt = at
          startedFrom = null
          arrivals = 0
          frame = null
          c.slideTo(next)
        }
      },
    })
    const tick = (ms: number) => {
      clockNow += ms
      const due = timers.filter(t => t.at <= clockNow)
      timers = timers.filter(t => t.at > clockNow)
      due.forEach(t => t.run())
      const run = frameQueue
      frameQueue = []
      run.forEach(cb => cb())
    }
    const settled = () => {
      if (c.busy()) return
      // At rest: drawn home, or arrived; and the next move starts afresh from whatever is current.
      if (frame !== null && arrivals === 0 && frame.progress !== 0) fail(`at rest at ${frame.progress}`)
      startedFrom = null
      arrivals = 0
      frame = null
    }
    let fingers = 0
    for (let s = 0; s < steps; s++) {
      const r = pick(11)
      if (!c.busy()) startAt = at
      if (r === 0) {
        fingers = 0
        stopped = false
        log.push('begin')
        c.gesture(g('begin', 0))
      } else if (r <= 3) {
        fingers += (random() - 0.5) * 1400
        log.push(`move ${Math.round(fingers)}`)
        c.gesture(g('move', fingers))
      } else if (r === 4) {
        const v = random() < 0.5 ? 0 : (random() - 0.5) * 3000
        log.push(`end ${Math.round(fingers)} ${Math.round(v)}`)
        c.gesture(g('end', fingers, v))
      } else if (r === 5) {
        log.push(`cancel`)
        c.gesture(g('cancel', fingers))
      } else if (r === 6) {
        const i = pick(count)
        log.push(`slideTo ${i}`)
        stopped = false
        c.slideTo(i)
      } else if (r === 7) {
        // Switched some other way, as by a click, even mid-move; and the setting changed.
        if (random() < 0.5) at = pick(count)
        else reduced = random() < 0.5
        log.push(`at ${at}, reduced ${reduced}`)
      } else if (r === 8) {
        log.push('stop')
        c.stop()
        if (c.busy()) fail('busy after a stop')
        // The host puts its views back itself: the next move starts afresh.
        stopped = true
        startedFrom = null
        arrivals = 0
        frame = null
      } else {
        const ms = pick(4) === 0 ? 400 : 16
        log.push(`tick ${ms}`)
        tick(ms)
      }
      await Promise.resolve()
      await Promise.resolve()
      // A move under way never starts from a stale workspace: the first frame is from the current one.
      settled()
    }
    // Let go, and let it all settle: nothing left running, nothing left to call back.
    c.gesture(g('end', fingers, 0))
    for (let t = 0; t < 2000 && (frameQueue.length || timers.length); t += 16) {
      tick(16)
      await Promise.resolve()
      await Promise.resolve()
    }
    if (c.busy()) fail('still busy')
    if (frameQueue.length || timers.length) fail('timers left')
    settled()
  }

  it('keeps its invariants over thousands of sequences', async () => {
    for (let seed = 1; seed <= 3000; seed++) await drive(seed, 60)
  })
})

// Right to left the workspaces run the other way (desk#606): the next one is on the left. The desktops still follow the
// fingers: a swipe's delta moves them the same way on screen in either direction, so moving them right brings in the one
// on the left, which is the next workspace there and the previous one here.
describe('the controller in right to left', () => {
  it('still moves the desktops with the fingers, toward the workspace on that side: the next is on the left', () => {
    const { c, last } = setup({ rtl: true })
    c.gesture(g('begin', 0))
    // The same delta as left to right's first case: the desktops move 300 px left, as the fingers did, bringing in the one on the right, the previous.
    c.gesture(g('move', 300))
    expect(last()).toEqual({ from: 1, to: 0, progress: 0.3, offsets: { leaving: -300, arriving: 700 } })
    // The other way: right, bringing in the next one from the left.
    c.gesture(g('move', -200))
    expect(last()).toMatchObject({ from: 1, to: 2, progress: 0.2, offsets: { leaving: 200, arriving: -800 } })
  })

  it('goes on to the next workspace past half way to the right, and lands there with it in place', async () => {
    const { c, m, arrived, last } = setup({ rtl: true })
    c.gesture(g('begin', 0))
    c.gesture(g('move', -600))
    c.gesture(g('end', -600, 0))
    await m.run(SLIDE_MS + 50)
    expect(arrived).toEqual([2])
    expect(last()).toMatchObject({ from: 1, to: 2, progress: 1, offsets: { leaving: 1000, arriving: 0 } })
  })

  it('goes with a flick the way the fingers went: a flick to the left is the previous workspace', async () => {
    const { c, m, arrived } = setup({ rtl: true })
    c.gesture(g('begin', 0))
    c.gesture(g('move', 150))
    c.gesture(g('end', 150, 900))
    await m.run(SLIDE_MS + 50)
    expect(arrived).toEqual([0])
  })

  it('gives only a little past the last workspace, which is at the left end', () => {
    const { c, last } = setup({ rtl: true, current: 2 })
    c.gesture(g('begin', 0))
    c.gesture(g('move', -500))
    expect(last().to).toBe(2)
    expect(last().offsets.leaving).toBeGreaterThan(0)
    expect(last().offsets.leaving).toBeLessThan(150)
  })

  it('slides to the next workspace for a key from the left, the leaving one going out to the right', async () => {
    const { c, m, arrived, frames } = setup({ rtl: true })
    c.slideTo(2)
    await m.run(SLIDE_MS + 50)
    expect(arrived).toEqual([2])
    const mid = frames.find(f => f.progress > 0.2 && f.progress < 0.8)!
    expect(mid.offsets.leaving).toBeGreaterThan(0)
    expect(mid.offsets.arriving).toBeLessThan(0)
  })

  it('gives only a little before the first workspace, which is at the right end', () => {
    const { c, last } = setup({ rtl: true, current: 0 })
    c.gesture(g('begin', 0))
    // The desktops moved left bring in the one on the right: before the first, nothing.
    c.gesture(g('move', 500))
    expect(last().to).toBe(0)
    expect(last().offsets.leaving).toBeLessThan(0)
    expect(last().offsets.leaving).toBeGreaterThan(-150)
  })

  it('goes on to the next workspace with a flick to the right, the way the fingers went', async () => {
    const { c, m, arrived } = setup({ rtl: true })
    c.gesture(g('begin', 0))
    c.gesture(g('move', -150))
    c.gesture(g('end', -150, -900))
    await m.run(SLIDE_MS + 50)
    expect(arrived).toEqual([2])
  })

  it('keeps the direction a slide started with when it is caught mid-way, and reads it afresh from rest', async () => {
    const m = manualClock()
    const frames: SlideFrame[] = []
    let rtl = true
    let at = 1
    const c = createSwipeController({ count: () => 4, current: () => at, width: () => 1000, rightToLeft: () => rtl, clock: m.clock, frame: f => frames.push(f), arrive: i => void (at = i) })
    c.slideTo(2)
    await m.run(120)
    const caught = frames.at(-1)!
    expect(caught.offsets.leaving).toBeGreaterThan(0)
    // The page flips mid-way: the caught slide carries on as it started, the fingers turning it back on screen.
    rtl = false
    c.gesture(g('begin', 0))
    c.gesture(g('move', 100))
    expect(frames.at(-1)).toMatchObject({ from: 1, to: 2 })
    expect(frames.at(-1)!.offsets.leaving).toBeCloseTo(caught.offsets.leaving - 100, -1)
    c.gesture(g('end', 100, 0))
    await m.run(SLIDE_MS + 50)
    // From rest, left to right now: the desktops moved left bring in the next from the right.
    c.gesture(g('begin', 0))
    c.gesture(g('move', 300))
    expect(frames.at(-1)).toMatchObject({ from: at, offsets: { leaving: -300 } })
    expect(frames.at(-1)!.to).toBe(at + 1)
  })

  it('leaves left to right as it was when the host says so', () => {
    const m = manualClock()
    const frames: SlideFrame[] = []
    const c = createSwipeController({ count: () => 3, current: () => 1, width: () => 1000, rightToLeft: () => false, clock: m.clock, frame: f => frames.push(f), arrive: () => {} })
    c.gesture(g('begin', 0))
    c.gesture(g('move', 300))
    expect(frames.at(-1)).toEqual({ from: 1, to: 2, progress: 0.3, offsets: { leaving: -300, arriving: 700 } })
  })
})
