import { describe, expect, it } from 'vitest'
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
  router.register({ id: 'ear', origin: 'http://127.0.0.1:2' })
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
})
