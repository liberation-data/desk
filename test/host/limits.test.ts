import { describe, expect, it, vi } from 'vitest'
import { DESK_PROTOCOL } from '../../src/core/index.js'
import type { HostToApp } from '../../src/core/index.js'
import { createBroadcastRouter } from '../../src/host/index.js'
import type { BroadcastRouterOptions, RateLimits } from '../../src/host/index.js'

/** A clock a test moves by hand: `later` runs when `advance` passes its time, in order. */
function fakeClock() {
  let now = 0
  let timers: { at: number; run: () => void; live: boolean }[] = []
  return {
    now: () => now,
    later(run: () => void, ms: number) {
      const timer = { at: now + ms, run, live: true }
      timers.push(timer)
      return () => {
        timer.live = false
      }
    },
    advance(ms: number) {
      const until = now + ms
      for (;;) {
        const next = timers.filter(t => t.live && t.at <= until).sort((a, b) => a.at - b.at)[0]
        if (!next) break
        now = next.at
        next.live = false
        next.run()
      }
      timers = timers.filter(t => t.live)
      now = until
    },
    back(ms: number) {
      now -= ms
    },
    waiting: () => timers.filter(t => t.live).length,
  }
}

const THEME = (n: number) => ({ mode: n % 2 ? 'dark' : 'light', look: 'mac', tokens: { '--desk-n': String(n) } })

function setUp(limits: RateLimits = {}, extra: Partial<BroadcastRouterOptions> = {}) {
  const clock = fakeClock()
  const heard: { to: string; topic: string; payload: unknown }[] = []
  const router = createBroadcastRouter({
    deliver: (to, message: HostToApp) => {
      if (message.kind === 'broadcast') heard.push({ to, topic: message.topic, payload: message.payload })
    },
    limits,
    clock,
    ...extra,
  })
  router.register({ id: 'main', origin: 'http://127.0.0.1:1', primary: true, publishes: ['theme', 'note.*', 'ride.*'] })
  router.register({ id: 'ear', origin: 'http://127.0.0.1:2', subscribes: [{ from: 'main', topic: '*' }] })
  const say = (topic: string, payload: unknown) => router.receive('main', { desk: DESK_PROTOCOL, kind: 'publish', topic, payload })
  const listen = (topic: string) => router.receive('ear', { desk: DESK_PROTOCOL, kind: 'subscribe', publisher: 'main', topic })
  const payloads = (topic?: string) => heard.filter(h => topic === undefined || h.topic === topic).map(h => h.payload)
  return { router, clock, say, listen, payloads, heard }
}

describe('rate limits on broadcasts', () => {
  it('lets a burst through, then coalesces the rest to the latest, which arrives when the bucket refills', () => {
    const { router, clock, say, listen, payloads } = setUp({ burst: 3, perSecond: 2 })
    listen('note.*')
    for (let n = 1; n <= 10; n++) expect(say('note.added', n)).toBeNull()
    // Three at once, then nothing queued: only the latest is held.
    expect(payloads()).toEqual([1, 2, 3])
    expect(router.kept('main', 'note.added')).toBe(3)
    clock.advance(500)
    expect(payloads()).toEqual([1, 2, 3, 10])
    expect(router.kept('main', 'note.added')).toBe(10)
    // Six held and replaced by a newer one: the host can see an app that floods.
    expect(router.limited('main')).toBe(6)
  })

  it('always ends a flood on the last value, with a bounded number of messages', () => {
    const { clock, say, listen, payloads } = setUp()
    listen('note.*')
    // A thousand broadcasts over ten seconds, one every ten milliseconds.
    for (let n = 1; n <= 1000; n++) {
      say('note.added', n)
      clock.advance(10)
    }
    clock.advance(1000)
    const got = payloads() as number[]
    expect(got.at(-1)).toBe(1000)
    // The burst of 20, then about 10 a second for ten seconds, never the thousand.
    expect(got.length).toBeLessThanOrEqual(20 + 10 * 11)
    // Never older after newer.
    expect([...got].sort((a, b) => a - b)).toEqual(got)
  })

  it("changes the theme no faster than its own rate", () => {
    const { clock, say, listen, payloads } = setUp()
    listen('theme')
    for (let n = 1; n <= 20; n++) {
      say('theme', THEME(n))
      clock.advance(50)
    }
    clock.advance(1000)
    const themes = payloads('theme') as { tokens: Record<string, string> }[]
    // Two at once, then one a second over the second it took, and the last one last.
    expect(themes.length).toBeLessThanOrEqual(4)
    expect(themes.at(-1)?.tokens['--desk-n']).toBe('20')
  })

  it('keeps each topic its own bucket', () => {
    const { clock, say, listen, payloads } = setUp({ burst: 1, perSecond: 1 })
    listen('*')
    say('note.added', 'a1')
    say('note.added', 'a2')
    say('ride.chosen', 'b1')
    // One topic over its limit does not hold up another.
    expect(payloads()).toEqual(['a1', 'b1'])
    clock.advance(1000)
    expect(payloads()).toEqual(['a1', 'b1', 'a2'])
  })

  it('keeps order within a topic, and says when across topics it may not hold', () => {
    const { clock, say, listen, heard } = setUp({ burst: 1, perSecond: 1 })
    listen('*')
    say('note.added', 1)
    say('note.added', 2)
    say('ride.chosen', 3)
    clock.advance(1000)
    // note.added's held 2 goes out after ride.chosen's 3: order is per topic once a topic is over its limit.
    expect(heard.map(h => `${h.topic}=${String(h.payload)}`)).toEqual(['note.added=1', 'ride.chosen=3', 'note.added=2'])
  })

  it('caps how many topics a publisher floods at once, letting an idle one go', () => {
    const { router, clock, say, listen, payloads } = setUp({ burst: 1, perSecond: 1, maxTopics: 3 })
    listen('*')
    expect(say('note.a', 1)).toBeNull()
    expect(say('note.b', 1)).toBeNull()
    expect(say('note.c', 1)).toBeNull()
    expect(say('note.d', 1)).toBe('rate limited')
    expect(router.limited('main')).toBe(1)
    expect(payloads()).toHaveLength(3)
    // Once one is full again it may make room.
    clock.advance(1000)
    expect(say('note.d', 1)).toBeNull()
  })

  it('takes topic rates and defaults from the host', () => {
    const { say, listen, payloads } = setUp({ burst: 1, perSecond: 1, topics: { 'ride.chosen': { burst: 5 } } })
    listen('*')
    for (let n = 0; n < 5; n++) say('ride.chosen', n)
    for (let n = 0; n < 5; n++) say('note.added', n)
    expect(payloads()).toEqual([0, 1, 2, 3, 4, 0])
  })

  it('sends nothing held for an app once it is unregistered', () => {
    const { router, clock, say, listen, payloads } = setUp({ burst: 1, perSecond: 1 })
    listen('note.*')
    say('note.added', 1)
    say('note.added', 2)
    expect(clock.waiting()).toBe(1)
    router.unregister('main')
    clock.advance(5000)
    expect(payloads()).toEqual([1])
    expect(clock.waiting()).toBe(0)
  })

  it('sends nothing held for an app once it is unregistered, even when the host fails to clear its chrome', () => {
    const chrome = () => {
      throw new Error('window gone')
    }
    const { router, clock, say, listen, payloads } = setUp({ burst: 1, perSecond: 1 }, { chrome })
    listen('note.*')
    say('note.added', 1)
    say('note.added', 2)
    expect(() => router.unregister('main')).toThrow('window gone')
    clock.advance(5000)
    expect(payloads()).toEqual([1])
    expect(router.kept('main', 'note.added')).toBeUndefined()
  })
})

describe('rate limits on broadcasts, at their edges', () => {
  it("refills each topic at its own rate, even while making room for another", () => {
    const { clock, say, listen, payloads } = setUp({ maxTopics: 2 })
    listen('*')
    say('theme', THEME(1))
    say('theme', THEME(2))
    say('note.a', 1)
    clock.advance(200)
    // Making room for note.b looks at the theme's bucket too: at 10 a second it would have refilled.
    expect(say('note.b', 1)).toBeNull()
    say('theme', THEME(3))
    expect(payloads('theme')).toHaveLength(2)
  })

  it("keeps the theme's own rate when the host sets the others", () => {
    const { say, listen, payloads } = setUp({ burst: 50, perSecond: 50 })
    listen('*')
    for (let n = 1; n <= 5; n++) say('theme', THEME(n))
    for (let n = 1; n <= 5; n++) say('note.added', n)
    expect(payloads('theme')).toHaveLength(2)
    expect(payloads('note.added')).toHaveLength(5)
  })

  it('loosens the theme only when the host names it in topics', () => {
    const { say, listen, payloads } = setUp({ topics: { theme: { burst: 5 } } })
    listen('theme')
    for (let n = 1; n <= 5; n++) say('theme', THEME(n))
    expect(payloads('theme')).toHaveLength(5)
  })

  it('never makes room by dropping a topic that still holds a value', () => {
    const { clock, say, listen, payloads } = setUp({ burst: 1, perSecond: 1, maxTopics: 1 })
    listen('*')
    say('note.a', 1)
    say('note.a', 2)
    expect(say('note.b', 1)).toBe('rate limited')
    clock.advance(2000)
    expect(payloads()).toEqual([1, 2])
    expect(say('note.b', 1)).toBeNull()
  })

  it('drops what an app held when it is registered again, since it was vetted under the old grants', () => {
    const { router, clock, say, listen, payloads } = setUp({ burst: 1, perSecond: 1 })
    listen('note.*')
    say('note.added', 1)
    say('note.added', 2)
    router.register({ id: 'main', origin: 'http://127.0.0.1:1', primary: true, publishes: ['theme'] })
    clock.advance(5000)
    expect(payloads()).toEqual([1])
    expect(clock.waiting()).toBe(0)
  })

  it('takes a clock that goes back as no time passing', () => {
    const { clock, say, listen, payloads } = setUp({ burst: 2, perSecond: 1 })
    listen('note.*')
    clock.advance(10_000)
    say('note.added', 1)
    clock.back(10_000)
    expect(say('note.added', 2)).toBeNull()
    expect(payloads()).toEqual([1, 2])
  })

  it('takes perSecond Infinity as no refill limit, and refuses limits that cannot work', () => {
    const { say, listen, payloads } = setUp({ perSecond: Infinity })
    listen('note.*')
    say('note.added', 1)
    expect(payloads()).toEqual([1])
    const make = (limits: RateLimits) => () => createBroadcastRouter({ deliver: () => {}, limits })
    for (const limits of [{ perSecond: 0 }, { perSecond: -1 }, { burst: -1 }, { burst: NaN }, { maxTopics: NaN }, { topics: { theme: { perSecond: NaN } } }]) {
      expect(make(limits)).toThrow(RangeError)
    }
  })

  it('holds over a very slow rate, though setTimeout cannot wait that long', () => {
    vi.useFakeTimers()
    try {
      // 1e-7 a second waits past 2^31 - 1 ms, which setTimeout would take as no wait at all.
      const heard: unknown[] = []
      const router = createBroadcastRouter({
        deliver: (_, message) => {
          if (message.kind === 'broadcast') heard.push(message.payload)
        },
        limits: { burst: 1, perSecond: 1e-7 },
      })
      router.register({ id: 'main', origin: 'http://127.0.0.1:1', publishes: ['note.*'] })
      router.register({ id: 'ear', origin: 'http://127.0.0.1:2', subscribes: [{ from: 'main', topic: '*' }] })
      router.receive('ear', { desk: DESK_PROTOCOL, kind: 'subscribe', publisher: 'main', topic: 'note.*' })
      for (let n = 1; n <= 5; n++) {
        router.receive('main', { desk: DESK_PROTOCOL, kind: 'publish', topic: 'note.added', payload: n })
        vi.advanceTimersByTime(10)
      }
      expect(heard).toEqual([1])
    } finally {
      vi.useRealTimers()
    }
  })

  it('lets every subscriber hear a held value when one throws, and reports the error as uncaught', () => {
    const uncaught: unknown[] = []
    const spy = vi.spyOn(globalThis, 'queueMicrotask').mockImplementation(run => {
      try {
        run()
      } catch (error) {
        uncaught.push(error)
      }
    })
    try {
      const heard: string[] = []
      const { router, clock, say, listen } = setUp(
        { burst: 1, perSecond: 1 },
        {
          deliver: (to, message) => {
            if (message.kind !== 'broadcast') return
            heard.push(`${to}=${String(message.payload)}`)
            if (to === 'ear') throw new Error('window gone')
          },
        },
      )
      router.register({ id: 'other', origin: 'http://127.0.0.1:3', subscribes: [{ from: 'main', topic: '*' }] })
      listen('note.*')
      router.receive('other', { desk: DESK_PROTOCOL, kind: 'subscribe', publisher: 'main', topic: 'note.*' })
      expect(() => say('note.added', 1)).toThrow('window gone')
      say('note.added', 2)
      clock.advance(1000)
      expect(heard).toEqual(['ear=1', 'other=1', 'ear=2', 'other=2'])
      expect(uncaught).toEqual([new Error('window gone')])
      expect(router.kept('main', 'note.added')).toBe(2)
    } finally {
      spy.mockRestore()
    }
  })
})
