import { describe, expect, it, vi } from 'vitest'
import { DESK_PROTOCOL } from '../../src/core/index.js'
import type { HostToApp } from '../../src/core/index.js'
import { createBroadcastRouter, THEME_REPLAYS } from '../../src/host/index.js'
import type { BroadcastRouterOptions, RateLimits } from '../../src/host/index.js'
import { sized } from '../sized.js'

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

/**
 * What a fresh subscriber to `publisher`'s `pattern` is replayed: how many broadcasts, and their bytes as JSON.
 * Measured through replay, as an app would see it, by an app registered for the purpose and gone after.
 */
function replayed(router: ReturnType<typeof createBroadcastRouter>, heard: { to: string; topic: string; payload: unknown }[], publisher: string, pattern: string) {
  const start = heard.length
  router.register({ id: 'probe', origin: 'http://127.0.0.1:9', subscribes: [{ from: publisher, topic: pattern }] })
  router.receive('probe', { desk: DESK_PROTOCOL, kind: 'subscribe', publisher, topic: pattern })
  router.unregister('probe')
  const got = heard.slice(start).filter(h => h.to === 'probe')
  return { count: got.length, bytes: got.reduce((sum, h) => sum + JSON.stringify(h.payload).length, 0), topics: got.map(h => h.topic) }
}

describe('rate limits on chrome (#167)', () => {
  const ORIGIN = 'http://127.0.0.1:1'
  /** Chrome whose dock says `n`, and, with `bad`, an About link the check drops. */
  const chrome = (n: number, bad = false) => ({
    menus: [],
    dock: [],
    settings: [],
    about: { name: `Garage ${n}`, links: bad ? [{ label: 'Go', url: 'file:///etc/passwd' }] : [], facts: [] },
  })
  function setUpChrome(limits: RateLimits = {}) {
    const clock = fakeClock()
    const drawn: { name: string | undefined; dropped: readonly string[] }[] = []
    const router = createBroadcastRouter({
      deliver: () => {},
      chrome: (_, c, dropped) => void drawn.push({ name: c?.about?.name, dropped }),
      limits,
      clock,
    })
    router.register({ id: 'main', origin: ORIGIN, primary: true })
    const send = (n: number, bad = false) => router.receive('main', { desk: DESK_PROTOCOL, kind: 'chrome', chrome: chrome(n, bad) })
    const names = () => drawn.map(d => d.name)
    return { router, clock, send, drawn, names }
  }

  it('draws 30 at once, then holds the latest and draws it when the rate allows, never refusing', () => {
    const { router, clock, send, names } = setUpChrome()
    for (let n = 1; n <= 30; n++) expect(send(n)).toBeNull()
    expect(names()).toHaveLength(30)
    expect([31, 32, 33].map(n => send(n))).toEqual([null, null, null])
    expect(names()).toHaveLength(30)
    expect(router.limited('main')).toBe(2)
    expect(clock.waiting()).toBe(1)
    clock.advance(50)
    expect(names().slice(30)).toEqual(['Garage 33'])
    expect(clock.waiting()).toBe(0)
  })

  it('holds no more than 20 a second, sustained, and always ends on the last chrome sent', () => {
    const { clock, send, names } = setUpChrome()
    for (let n = 1; n <= 30; n++) send(n)
    for (let n = 31; n <= 130; n++) {
      clock.advance(10)
      send(n)
    }
    // A second of sending every 10 ms: the burst, then about 20 drawn.
    expect(names().length - 30).toBeLessThanOrEqual(21)
    clock.advance(1000)
    expect(names().at(-1)).toBe('Garage 130')
  })

  it("takes limits.chrome, the rest from its default, never from the topics' rate", () => {
    const { clock, send, names } = setUpChrome({ chrome: { burst: 1 }, burst: 0, perSecond: 1000 })
    send(1)
    send(2)
    expect(names()).toEqual(['Garage 1'])
    // The default 20 a second, not the topics' 1000.
    clock.advance(49)
    expect(names()).toEqual(['Garage 1'])
    clock.advance(1)
    expect(names()).toEqual(['Garage 1', 'Garage 2'])
  })

  it("names only the check's refusals in dropped, never a hold, and those of the chrome it draws", () => {
    const { clock, send, drawn } = setUpChrome({ chrome: { burst: 1, perSecond: 1 } })
    send(1, true)
    send(2, true)
    send(3)
    clock.advance(1000)
    send(4, true)
    clock.advance(1000)
    expect(drawn).toEqual([
      { name: 'Garage 1', dropped: ['a link is not an http(s) or mailto: link'] },
      { name: 'Garage 3', dropped: [] },
      { name: 'Garage 4', dropped: ['a link is not an http(s) or mailto: link'] },
    ])
  })

  it('draws a held chrome only through the clock, even once the bucket has refilled, so none goes out of order', () => {
    const { clock, send, names } = setUpChrome({ chrome: { burst: 1, perSecond: 1 } })
    send(1)
    send(2)
    clock.back(-5000)
    send(3)
    expect(names()).toEqual(['Garage 1'])
    clock.advance(0)
    expect(names()).toEqual(['Garage 1', 'Garage 3'])
  })

  it('checks a chrome when it comes, so one the check refuses is never held', () => {
    const { clock, router, names } = setUpChrome({ chrome: { burst: 1, perSecond: 1 } })
    router.receive('main', { desk: DESK_PROTOCOL, kind: 'chrome', chrome: chrome(1) })
    expect(router.receive('main', { desk: DESK_PROTOCOL, kind: 'chrome', chrome: { ...chrome(2), menus: [{ id: 'm', label: 'x'.repeat(3 * 1024 * 1024), items: [] }] } })).toBe('refused by check')
    expect(clock.waiting()).toBe(0)
    clock.advance(1000)
    expect(names()).toEqual(['Garage 1'])
  })

  it('drops a held chrome when its app goes, and draws nothing after the null', () => {
    const { clock, router, send, drawn } = setUpChrome({ chrome: { burst: 1, perSecond: 1 } })
    send(1)
    send(2)
    router.unregister('main')
    expect(clock.waiting()).toBe(0)
    clock.advance(5000)
    expect(drawn.map(d => d.name)).toEqual(['Garage 1', undefined])
  })

  it("drops a chrome held from the last page when its app says hello again, and draws the new page's", () => {
    const { clock, router, send, names } = setUpChrome({ chrome: { burst: 1, perSecond: 1 } })
    send(1)
    send(2)
    expect(router.receive('main', { desk: DESK_PROTOCOL, kind: 'hello' })).toBeNull()
    expect(clock.waiting()).toBe(0)
    clock.advance(5000)
    expect(names()).toEqual(['Garage 1'])
    send(3)
    expect(names()).toEqual(['Garage 1', 'Garage 3'])
  })

  it("gives no fresh rate on hello, so saying it again can't skip the hold", () => {
    const { clock, router, send, names } = setUpChrome({ chrome: { burst: 1, perSecond: 1 } })
    send(1)
    router.receive('main', { desk: DESK_PROTOCOL, kind: 'hello' })
    send(2)
    expect(names()).toEqual(['Garage 1'])
    clock.advance(1000)
    expect(names()).toEqual(['Garage 1', 'Garage 2'])
  })

  it("keeps another app's held chrome when one app says hello", () => {
    const { clock, router, send, names } = setUpChrome({ chrome: { burst: 1, perSecond: 1 } })
    router.register({ id: 'other', origin: 'http://127.0.0.1:2' })
    send(1)
    send(2)
    router.receive('other', { desk: DESK_PROTOCOL, kind: 'hello' })
    clock.advance(1000)
    expect(names()).toEqual(['Garage 1', 'Garage 2'])
  })

  it('drops the held chrome on hello even when telling the app its role throws', () => {
    const clock = fakeClock()
    const drawn: string[] = []
    const router = createBroadcastRouter({ deliver: () => { throw new Error('gone') }, chrome: (_, c) => void drawn.push(c?.about?.name ?? ''), limits: { chrome: { burst: 1, perSecond: 1 } }, clock })
    router.register({ id: 'main', origin: ORIGIN, primary: true })
    for (const n of [1, 2]) router.receive('main', { desk: DESK_PROTOCOL, kind: 'chrome', chrome: chrome(n) })
    expect(() => router.receive('main', { desk: DESK_PROTOCOL, kind: 'hello' })).toThrow('gone')
    expect(clock.waiting()).toBe(0)
    clock.advance(5000)
    expect(drawn).toEqual(['Garage 1'])
  })

  it('keeps one app flooding from holding up another', () => {
    const clock = fakeClock()
    const drawn: string[] = []
    const router = createBroadcastRouter({ deliver: () => {}, chrome: (id, c) => void (c && drawn.push(`${id} ${c.about?.name}`)), limits: { chrome: { burst: 1, perSecond: 1 } }, clock })
    router.register({ id: 'main', origin: ORIGIN, primary: true })
    router.register({ id: 'other', origin: 'http://127.0.0.1:2' })
    for (const n of [1, 2, 3]) router.receive('main', { desk: DESK_PROTOCOL, kind: 'chrome', chrome: chrome(n) })
    router.receive('other', { desk: DESK_PROTOCOL, kind: 'chrome', chrome: chrome(9) })
    expect(drawn).toEqual(['main Garage 1', 'other Garage 9'])
    expect(router.limited('other')).toBe(0)
  })

  it('starts an app registered again after it went on a full burst, as a new app', () => {
    const { router, send, names } = setUpChrome({ chrome: { burst: 1, perSecond: 1 } })
    send(1)
    router.unregister('main')
    router.register({ id: 'main', origin: ORIGIN, primary: true })
    send(2)
    expect(names()).toEqual(['Garage 1', undefined, 'Garage 2'])
  })

  it('keeps a held chrome when its app is registered again on the same origin, so the host still ends on its last', () => {
    const { clock, router, send, names } = setUpChrome({ chrome: { burst: 1, perSecond: 1 } })
    send(1)
    send(2)
    router.register({ id: 'main', origin: ORIGIN, primary: true, publishes: ['x'] })
    clock.advance(1000)
    expect(names()).toEqual(['Garage 1', 'Garage 2'])
  })

  it('drops a held chrome when its app is registered again on another origin: it was checked against the old one', () => {
    const { clock, router, send, names } = setUpChrome({ chrome: { burst: 1, perSecond: 1 } })
    send(1)
    send(2)
    router.register({ id: 'main', origin: 'http://127.0.0.1:2', primary: true })
    clock.advance(5000)
    expect(names()).toEqual(['Garage 1'])
    expect(clock.waiting()).toBe(0)
  })

  it('draws chrome whatever maxTopics allows the topics, and goes on after a clock that goes back', () => {
    const { clock, send, names } = setUpChrome({ chrome: { burst: 1, perSecond: 1 }, maxTopics: 0 })
    send(1)
    clock.back(5000)
    send(2)
    clock.advance(1000)
    expect(names()).toEqual(['Garage 1', 'Garage 2'])
  })

  it('reports a host callback that throws for a held chrome as uncaught, and draws later ones', () => {
    const uncaught: unknown[] = []
    const spy = vi.spyOn(globalThis, 'queueMicrotask').mockImplementation(run => {
      try {
        run()
      } catch (error) {
        uncaught.push(error)
      }
    })
    try {
      const clock = fakeClock()
      const seen: string[] = []
      const router = createBroadcastRouter({
        deliver: () => {},
        chrome: (_, c) => {
          if (c?.about?.name === 'Garage 2') throw new Error('redraw failed')
          if (c?.about) seen.push(c.about.name)
        },
        limits: { chrome: { burst: 1, perSecond: 1 } },
        clock,
      })
      router.register({ id: 'main', origin: ORIGIN })
      const send = (n: number) => router.receive('main', { desk: DESK_PROTOCOL, kind: 'chrome', chrome: chrome(n) })
      send(1)
      send(2)
      clock.advance(1000)
      clock.advance(1000)
      send(3)
      expect(seen).toEqual(['Garage 1', 'Garage 3'])
      expect(uncaught).toEqual([new Error('redraw failed')])
    } finally {
      spy.mockRestore()
    }
  })

  it('refuses a chrome rate it cannot keep', () => {
    for (const chrome of [{ perSecond: 0 }, { perSecond: -1 }, { burst: -1 }, { perSecond: Number.NaN }]) {
      expect(() => createBroadcastRouter({ deliver: () => {}, limits: { chrome } })).toThrow(RangeError)
    }
  })
})

describe('what a host keeps for replay', () => {
  it('keeps at most keptTopics topics per publisher, forgetting the least recently published', () => {
    const { router, say } = setUp({ keptTopics: 3 })
    for (const topic of ['note.a', 'note.b', 'note.c', 'note.d']) expect(say(topic, topic)).toBeNull()
    expect(router.kept('main', 'note.a')).toBeUndefined()
    expect(['note.b', 'note.c', 'note.d'].map(t => router.kept('main', t))).toEqual(['note.b', 'note.c', 'note.d'])
  })

  it('counts a topic published again as the most recent', () => {
    const { router, say } = setUp({ keptTopics: 3 })
    for (const topic of ['note.a', 'note.b', 'note.c']) say(topic, 1)
    say('note.a', 2)
    say('note.d', 1)
    expect(router.kept('main', 'note.a')).toBe(2)
    expect(router.kept('main', 'note.b')).toBeUndefined()
    say('note.e', 1)
    expect(router.kept('main', 'note.c')).toBeUndefined()
    expect(router.kept('main', 'note.a')).toBe(2)
  })

  it('keeps at most keptBytes per publisher, forgetting the least recently published to make room', () => {
    const { router, heard, say } = setUp({ keptBytes: 100 })
    say('note.a', sized(40))
    say('note.b', sized(40))
    say('note.c', sized(40))
    expect(router.kept('main', 'note.a')).toBeUndefined()
    expect(replayed(router, heard, 'main', 'note.*')).toEqual({ count: 2, bytes: 80, topics: ['note.b', 'note.c'] })
    // One that fits beside the rest takes no room from them; one that doesn't, only what it needs.
    say('note.d', sized(20))
    expect(replayed(router, heard, 'main', 'note.*').count).toBe(3)
    say('note.e', sized(30))
    expect(replayed(router, heard, 'main', 'note.*').topics).toEqual(['note.c', 'note.d', 'note.e'])
  })

  it('passes on a payload larger than keptBytes but keeps none, nor the older value on its topic', () => {
    const { router, say, listen, payloads } = setUp({ keptBytes: 100 })
    listen('note.*')
    say('note.a', 'small')
    say('note.b', 'other')
    say('note.a', sized(101))
    expect(payloads('note.a')).toEqual(['small', sized(101)])
    expect(router.kept('main', 'note.a')).toBeUndefined()
    expect(router.kept('main', 'note.b')).toBe('other')
  })

  it('counts a replaced value at its new size', () => {
    const { router, heard, say } = setUp({ keptBytes: 100 })
    say('note.a', sized(60))
    say('note.a', sized(10))
    say('note.b', sized(40))
    say('note.c', sized(40))
    // 10 + 40 + 40: all fit, as they would not had the first 60 still been counted.
    expect(replayed(router, heard, 'main', 'note.*')).toEqual({ count: 3, bytes: 90, topics: ['note.a', 'note.b', 'note.c'] })
    // One growing makes room by forgetting the least recently published.
    say('note.b', sized(60))
    expect(replayed(router, heard, 'main', 'note.*')).toEqual({ count: 2, bytes: 100, topics: ['note.c', 'note.b'] })
  })

  it('counts what a check passes on that is not JSON data as the largest payload', () => {
    const check = (topic: string, payload: unknown) => (topic.startsWith('ride.') ? new Map([[topic, payload]]) : payload)
    const { router, say } = setUp({ keptBytes: 100 }, { check, maxPayload: 40 })
    say('ride.a', 1)
    say('ride.b', 1)
    expect(router.kept('main', 'ride.a')).toBeInstanceOf(Map)
    say('ride.c', 1)
    expect(router.kept('main', 'ride.a')).toBeUndefined()
    expect(router.kept('main', 'ride.c')).toBeInstanceOf(Map)
  })

  it('always keeps the theme, without counting it', () => {
    const { router, say } = setUp({ keptTopics: 1, keptBytes: 30 })
    expect(say('theme', THEME(1))).toBeNull()
    say('note.a', sized(20))
    say('note.b', sized(20))
    expect(router.kept('main', 'theme')).toEqual(THEME(1))
    expect(router.kept('main', 'note.a')).toBeUndefined()
    expect(router.kept('main', 'note.b')).toBe(sized(20))
    const none = setUp({ keptTopics: 0, keptBytes: 0 })
    none.say('theme', THEME(2))
    none.say('note.a', 1)
    expect(none.router.kept('main', 'theme')).toEqual(THEME(2))
    expect(none.router.kept('main', 'note.a')).toBeUndefined()
  })

  it('gives back the room of what a registration with fewer grants drops', () => {
    const { router, heard, say } = setUp({ keptTopics: 2, keptBytes: 100 })
    say('note.a', sized(40))
    say('ride.b', sized(40))
    router.register({ id: 'main', origin: 'http://127.0.0.1:1', primary: true, publishes: ['theme', 'ride.*'] })
    expect(router.kept('main', 'note.a')).toBeUndefined()
    say('ride.c', sized(40))
    expect(replayed(router, heard, 'main', 'ride.*')).toEqual({ count: 2, bytes: 80, topics: ['ride.b', 'ride.c'] })
  })

  it('gives back the room of what an unregistered app kept, keeping its theme', () => {
    const { router, heard, say } = setUp({ keptTopics: 2, keptBytes: 100 })
    say('theme', THEME(1))
    say('note.a', sized(50))
    say('note.b', sized(50))
    router.unregister('main')
    router.register({ id: 'main', origin: 'http://127.0.0.1:1', primary: true, publishes: ['theme', 'note.*', 'ride.*'] })
    expect(router.kept('main', 'theme')).toEqual(THEME(1))
    say('ride.c', sized(50))
    say('ride.d', sized(50))
    expect(replayed(router, heard, 'main', 'ride.*')).toEqual({ count: 2, bytes: 100, topics: ['ride.c', 'ride.d'] })
  })

  it('counts what a recheck passes at its new size', () => {
    // The host's check shrinks note.a once main is registered again.
    let shrink = false
    const check = (topic: string, payload: unknown) => (shrink && topic === 'note.a' ? sized(10) : payload)
    const { router, heard, say } = setUp({ keptBytes: 100 }, { check, recheckOnRegister: true })
    say('note.a', sized(60))
    say('note.b', sized(40))
    shrink = true
    router.register({ id: 'main', origin: 'http://127.0.0.1:1', primary: true, publishes: ['theme', 'note.*', 'ride.*'] })
    say('note.c', sized(40))
    // 10 + 40 + 40 fits, as it would not had note.a's 60 still been counted.
    expect(replayed(router, heard, 'main', 'note.*')).toEqual({ count: 3, bytes: 90, topics: ['note.a', 'note.b', 'note.c'] })
  })

  it('keeps 256 topics and 4 MiB per publisher by default, and refuses caps that cannot work', () => {
    const { router, say } = setUp({ maxTopics: 1000 })
    for (let n = 0; n <= 256; n++) say(`note.${n}`, n)
    expect(router.kept('main', 'note.0')).toBeUndefined()
    expect(router.kept('main', 'note.1')).toBe(1)
    const big = setUp({}, { maxPayload: 2 * 1024 * 1024 })
    for (let n = 0; n <= 4; n++) expect(big.say(`note.${n}`, sized(1024 * 1024))).toBeNull()
    expect(big.router.kept('main', 'note.0') === undefined).toBe(true)
    expect(big.router.kept('main', 'note.1') === sized(1024 * 1024)).toBe(true)
    const make = (limits: RateLimits) => () => createBroadcastRouter({ deliver: () => {}, limits })
    for (const limits of [{ keptTopics: -1 }, { keptTopics: NaN }, { keptBytes: -1 }, { keptBytes: NaN }, { replayWindow: -1 }, { replayWindow: NaN }]) {
      expect(make(limits)).toThrow(RangeError)
    }
  })

  it.each([
    ['near the largest payload', 64 * 1024 - 64],
    ['small', 16],
  ])('stays within its caps while an app publishes on ever-new topics as fast as the limits allow, payloads %s', (_, bytes) => {
    const clock = fakeClock()
    const heard: { to: string; topic: string; payload: unknown }[] = []
    const router = createBroadcastRouter({
      deliver: (to, message) => void (message.kind === 'broadcast' && heard.push({ to, topic: message.topic, payload: message.payload })),
      clock,
    })
    router.register({ id: 'flood', origin: 'http://127.0.0.1:1', publishes: ['x.*'] })
    const payload = sized(bytes)
    let next = 0
    let sent = 0
    let most = { count: 0, bytes: 0 }
    // 30 seconds in steps of 10 ms, trying more new topics each step than the limits let through.
    for (let ms = 0; ms < 30_000; ms += 10) {
      for (let i = 0; i < 8; i++) if (router.receive('flood', { desk: DESK_PROTOCOL, kind: 'publish', topic: `x.${next++}`, payload }) === null) sent++
      clock.advance(10)
      if (ms % 500 === 0) {
        const now = replayed(router, heard, 'flood', 'x.*')
        heard.length = 0
        expect(now.count).toBeLessThanOrEqual(256)
        expect(now.bytes).toBeLessThanOrEqual(4 * 1024 * 1024)
        most = { count: Math.max(most.count, now.count), bytes: Math.max(most.bytes, now.bytes) }
      }
    }
    // The limits let through about 640 new topics a second (64 topics refilled every 100 ms).
    expect(sent).toBeGreaterThan(600 * 30)
    const last = replayed(router, heard, 'flood', 'x.*')
    expect(last.count).toBe(Math.min(256, Math.floor((4 * 1024 * 1024) / bytes)))
    expect(last.bytes).toBeLessThanOrEqual(4 * 1024 * 1024)
    expect(most.count).toBeLessThanOrEqual(256)
    // The latest is what is kept.
    expect(router.kept('flood', last.topics.at(-1)!)).toBe(payload)
  })
})

describe('subscribing, and its replay', () => {
  /** `main` keeping `n` topics, and a way for `ear` to subscribe to or let go of `topic`; nothing it asks is refused. */
  function keeping(n: number, limits: RateLimits = {}, extra: Partial<BroadcastRouterOptions> = {}) {
    const all = setUp({ maxTopics: 1000, ...limits }, extra)
    for (let i = 0; i < n; i++) all.say(`note.${i}`, i)
    const ask = (kind: 'subscribe' | 'unsubscribe', topic = '*') => expect(all.router.receive('ear', { desk: DESK_PROTOCOL, kind, publisher: 'main', topic })).toBeNull()
    const toEar = () => all.heard.filter(h => h.to === 'ear')
    return { ...all, ask, toEar }
  }
  /** A budget of two values a window, so a second replay of two values is owed. */
  const TWO = { replayBudget: { values: 2 } }

  it('replays the theme at once to two subscribes of one app, and to two apps, however many come', () => {
    const { router, clock, say, ask, toEar, heard } = keeping(1, { replayBudget: { values: 1 } })
    say('theme', THEME(1))
    router.register({ id: 'other', origin: 'http://127.0.0.1:3' })
    const theme = (appId: string, kind: 'subscribe' | 'unsubscribe' = 'subscribe') =>
      expect(router.receive(appId, { desk: DESK_PROTOCOL, kind, publisher: 'primary', topic: 'theme' })).toBeNull()
    // The budget is spent first: the theme is not counted against it.
    ask('subscribe', 'note.0')
    theme('ear'), theme('ear', 'unsubscribe'), theme('ear'), theme('other')
    expect(heard.filter(h => h.topic === 'theme').map(h => h.to)).toEqual(['ear', 'ear', 'other'])
    // A '*' from the primary covers the theme too: still at once, while what the budget can't take is owed.
    ask('subscribe', '*')
    expect(toEar().filter(h => h.topic === 'theme')).toHaveLength(3)
    expect(toEar().filter(h => h.topic === 'note.0')).toHaveLength(1)
    expect(clock.waiting()).toBe(1)
  })

  it('replays the theme at once up to its own allowance a window, then owes it once, at the window end', () => {
    const { router, clock, say, toEar } = keeping(1)
    say('theme', THEME(1))
    const theme = (kind: 'subscribe' | 'unsubscribe') => expect(router.receive('ear', { desk: DESK_PROTOCOL, kind, publisher: 'primary', topic: 'theme' })).toBeNull()
    const themes = () => toEar().filter(h => h.topic === 'theme').length
    for (let n = 0; n < 1000; n++) theme('subscribe'), theme('unsubscribe')
    theme('subscribe')
    expect(themes()).toBe(THEME_REPLAYS)
    expect(clock.waiting()).toBe(1)
    clock.advance(1000)
    expect(themes()).toBe(THEME_REPLAYS + 1)
    clock.advance(5000)
    expect(themes()).toBe(THEME_REPLAYS + 1)
    expect(clock.waiting()).toBe(0)
    // Not owed past a window to an app no longer subscribed; and the main budget is untouched throughout.
    for (let n = 0; n < 1000; n++) theme('subscribe'), theme('unsubscribe')
    clock.advance(1000)
    expect(themes()).toBe(2 * THEME_REPLAYS + 1)
    expect(clock.waiting()).toBe(0)
    router.receive('ear', { desk: DESK_PROTOCOL, kind: 'subscribe', publisher: 'main', topic: 'note.*' })
    expect(toEar().filter(h => h.topic === 'note.0')).toHaveLength(1)
  })

  it('leaves the theme uncounted, so the budget is whole for what follows a theme loop', () => {
    const { router, ask, toEar } = keeping(2, TWO)
    router.receive('main', { desk: DESK_PROTOCOL, kind: 'publish', topic: 'theme', payload: THEME(1) })
    for (let n = 0; n < 1000; n++) {
      router.receive('ear', { desk: DESK_PROTOCOL, kind: 'subscribe', publisher: 'primary', topic: 'theme' })
      router.receive('ear', { desk: DESK_PROTOCOL, kind: 'unsubscribe', publisher: 'primary', topic: 'theme' })
    }
    ask('subscribe', 'note.*')
    expect(toEar().filter(h => h.topic !== 'theme').map(h => h.payload)).toEqual([0, 1])
  })

  it('replays a topic at once to two subscribes of one app within the window, and to two apps', () => {
    const { router, clock, ask, toEar, heard } = keeping(1)
    router.register({ id: 'other', origin: 'http://127.0.0.1:3', subscribes: [{ from: 'main', topic: 'note.*' }] })
    ask('subscribe', 'note.0')
    ask('subscribe', 'note.*')
    router.receive('other', { desk: DESK_PROTOCOL, kind: 'subscribe', publisher: 'main', topic: 'note.0' })
    expect(toEar().map(h => h.payload)).toEqual([0, 0])
    expect(heard.filter(h => h.to === 'other').map(h => h.payload)).toEqual([0])
    expect(clock.waiting()).toBe(0)
  })

  it('replays at once to a subscription taken back, as under StrictMode, and owes nothing', () => {
    const { clock, ask, toEar } = keeping(2)
    ask('subscribe', 'note.*')
    ask('unsubscribe', 'note.*')
    ask('subscribe', 'note.*')
    expect(toEar().map(h => h.payload)).toEqual([0, 1, 0, 1])
    expect(clock.waiting()).toBe(0)
    clock.advance(5000)
    expect(toEar()).toHaveLength(4)
  })

  it('replays an app subscribing and unsubscribing in a loop at most its budget a window, owing the rest, refusing nothing', () => {
    const { router, clock, ask, toEar } = keeping(100)
    for (let n = 0; n < 1000; n++) ask('subscribe'), ask('unsubscribe')
    // 256 values a window by default: two whole replays and 56 of a third.
    expect(toEar()).toHaveLength(256)
    expect(router.limited('ear')).toBe(0)
    // Let go when the window ends: nothing is owed to a subscription no longer there.
    clock.advance(1000)
    expect(toEar()).toHaveLength(256)
    expect(clock.waiting()).toBe(0)
    // Still subscribed as the window ends: what it was owed goes then, from the next window's budget.
    for (let n = 0; n < 1000; n++) ask('subscribe'), ask('unsubscribe')
    ask('subscribe')
    expect(toEar()).toHaveLength(512)
    clock.advance(1000)
    expect(toEar()).toHaveLength(612)
    ask('unsubscribe')
    // Looping across many windows: at most a budget in each.
    const before = toEar().length
    for (let ms = 0; ms < 10_000; ms += 10) ask('subscribe'), ask('unsubscribe'), clock.advance(10)
    expect(toEar().length - before).toBeLessThanOrEqual(256 * 11)
    expect(toEar().length - before).toBeGreaterThan(256 * 9)
  })

  it('counts the budget in bytes too, sending the first of a window whatever its size', () => {
    const { clock, ask, toEar, say } = keeping(0, { replayBudget: { bytes: 100 } })
    for (let n = 0; n < 4; n++) say(`note.${n}`, sized(40))
    ask('subscribe', 'note.*')
    expect(toEar()).toHaveLength(2)
    clock.advance(1000)
    expect(toEar()).toHaveLength(4)
    const big = keeping(0, { replayBudget: { bytes: 10 } })
    big.say('note.0', sized(40))
    big.say('note.1', sized(40))
    big.ask('subscribe', 'note.*')
    expect(big.toEar()).toHaveLength(1)
    big.clock.advance(1000)
    expect(big.toEar().map(h => h.topic)).toEqual(['note.0', 'note.1'])
  })

  it('takes the budget from the kept caps by default, and spends one budget across every publisher', () => {
    const few = keeping(3, { keptTopics: 3 })
    few.ask('subscribe'), few.ask('unsubscribe'), few.ask('subscribe')
    expect(few.toEar().map(h => h.payload)).toEqual([0, 1, 2])
    const full = setUp({ maxTopics: 1000 }, { maxPayload: 64 * 1024 })
    for (let n = 0; n < 70; n++) full.say(`note.${n}`, sized(64 * 1024 - 64))
    const all = () => full.router.receive('ear', { desk: DESK_PROTOCOL, kind: 'subscribe', publisher: 'main', topic: '*' })
    all()
    const once = full.heard.length
    expect(once).toBe(64)
    all()
    expect(full.heard).toHaveLength(once)
    full.clock.advance(1000)
    expect(full.heard).toHaveLength(2 * once)
    const two = setUp({ replayBudget: { values: 3 } })
    two.router.register({ id: 'side', origin: 'http://127.0.0.1:3', publishes: ['note.*'] })
    two.router.register({ id: 'ear', origin: 'http://127.0.0.1:2', subscribes: [{ from: 'main', topic: '*' }, { from: 'side', topic: '*' }] })
    for (const id of ['main', 'side']) for (let n = 0; n < 2; n++) two.router.receive(id, { desk: DESK_PROTOCOL, kind: 'publish', topic: `note.${n}`, payload: `${id}${n}` })
    for (const publisher of ['main', 'side']) two.router.receive('ear', { desk: DESK_PROTOCOL, kind: 'subscribe', publisher, topic: '*' })
    expect(two.payloads()).toEqual(['main0', 'main1', 'side0'])
    two.clock.advance(1000)
    expect(two.payloads()).toEqual(['main0', 'main1', 'side0', 'side1'])
  })

  it('always sends the first value of a window, even with a budget of none', () => {
    const { clock, ask, toEar } = keeping(3, { replayBudget: { values: 0 } })
    ask('subscribe')
    expect(toEar()).toHaveLength(1)
    clock.advance(1000)
    expect(toEar()).toHaveLength(2)
    clock.advance(2000)
    expect(toEar()).toHaveLength(3)
    expect(clock.waiting()).toBe(0)
  })

  it('replays every value to an app taking many subscriptions as it starts', () => {
    const { ask, toEar } = keeping(200)
    for (let n = 0; n < 200; n++) ask('subscribe', `note.${n}`)
    expect(toEar().map(h => h.payload)).toEqual([...Array(200).keys()])
  })

  it('replays past the budget when the window ends, if a subscription still covers it', () => {
    const { clock, ask, toEar } = keeping(2, TWO)
    ask('subscribe', 'note.*')
    ask('unsubscribe', 'note.*')
    ask('subscribe', 'note.*')
    expect(toEar().map(h => h.payload)).toEqual([0, 1])
    clock.advance(999)
    expect(toEar()).toHaveLength(2)
    clock.advance(1)
    expect(toEar().map(h => h.payload)).toEqual([0, 1, 0, 1])
    clock.advance(5000)
    expect(toEar()).toHaveLength(4)
  })

  it('hears new broadcasts at once past the budget, and is never owed a value since replaced', () => {
    const { clock, say, ask, toEar } = keeping(2, TWO)
    ask('subscribe')
    ask('unsubscribe')
    ask('subscribe')
    say('note.0', 'new')
    expect(toEar().map(h => h.payload)).toEqual([0, 1, 'new'])
    clock.advance(1000)
    // note.1 is still the value kept, so it is owed; note.0's old value is not.
    expect(toEar().map(h => h.payload)).toEqual([0, 1, 'new', 1])
  })

  it('still owes a value its publisher keeps when registered again, with or without a recheck', () => {
    for (const extra of [{}, { check: (_topic: string, payload: unknown) => payload, recheckOnRegister: true }]) {
      const { router, clock, ask, toEar } = keeping(2, { replayBudget: { values: 1 } }, extra)
      ask('subscribe', 'note.*')
      router.register({ id: 'main', origin: 'http://127.0.0.1:1', primary: true, publishes: ['theme', 'note.*', 'ride.*'] })
      expect(toEar().map(h => h.payload)).toEqual([0])
      clock.advance(1000)
      expect(toEar().map(h => h.payload)).toEqual([0, 1])
    }
  })

  it('still owes what a recheck passed before it threw', () => {
    let fails = false
    const check = (topic: string, payload: unknown) => {
      if (fails && topic === 'note.2') throw new Error('check failed')
      return payload
    }
    const { router, clock, ask, toEar } = keeping(3, { replayBudget: { values: 1 } }, { check, recheckOnRegister: true })
    ask('subscribe', 'note.*')
    fails = true
    expect(() => router.register({ id: 'main', origin: 'http://127.0.0.1:1', primary: true, publishes: ['theme', 'note.*', 'ride.*'] })).toThrow('check failed')
    clock.advance(1000)
    // note.1 passed before the check threw, so is still owed; note.2 is no longer kept.
    expect(toEar().map(h => h.payload)).toEqual([0, 1])
  })

  it('cancels what an app is owed when it is unregistered, and gives a registration afresh a whole budget', () => {
    const { router, clock, ask, toEar } = keeping(2, TWO)
    ask('subscribe'), ask('unsubscribe'), ask('subscribe')
    expect(clock.waiting()).toBe(1)
    router.unregister('ear')
    expect(clock.waiting()).toBe(0)
    router.register({ id: 'ear', origin: 'http://127.0.0.1:2', subscribes: [{ from: 'main', topic: '*' }] })
    ask('subscribe')
    expect(toEar()).toHaveLength(4)
    clock.advance(5000)
    expect(toEar()).toHaveLength(4)
  })

  it('owes nothing no longer granted or no longer kept when the window ends', () => {
    const { router, clock, say, ask, toEar } = keeping(2, { keptTopics: 2, ...TWO })
    ask('subscribe'), ask('unsubscribe'), ask('subscribe')
    // note.0 is forgotten to make room; then the grant is narrowed to note.1 alone, and that taken away too.
    say('note.2', 2)
    router.register({ id: 'ear', origin: 'http://127.0.0.1:2', subscribes: [{ from: 'main', topic: 'note.1' }] })
    router.register({ id: 'ear', origin: 'http://127.0.0.1:2', subscribes: [] })
    clock.advance(1000)
    expect(toEar().map(h => h.payload)).toEqual([0, 1, 2])
    expect(clock.waiting()).toBe(0)
  })

  it('reports a delivery that throws as the window ends, and still sends the rest', () => {
    const uncaught: unknown[] = []
    const spy = vi.spyOn(globalThis, 'queueMicrotask').mockImplementation(run => {
      try {
        run()
      } catch (error) {
        uncaught.push(error)
      }
    })
    try {
      let failing = false
      const heard: unknown[] = []
      const deliver: BroadcastRouterOptions['deliver'] = (to, message) => {
        if (message.kind !== 'broadcast' || to !== 'ear') return
        heard.push(message.payload)
        if (failing && message.payload === 0) throw new Error('window gone')
      }
      const { router, clock, say } = setUp(TWO, { deliver })
      say('note.0', 0)
      say('note.1', 1)
      const ask = (kind: 'subscribe' | 'unsubscribe') => router.receive('ear', { desk: DESK_PROTOCOL, kind, publisher: 'main', topic: 'note.*' })
      ask('subscribe'), ask('unsubscribe'), ask('subscribe')
      failing = true
      clock.advance(1000)
      expect(heard).toEqual([0, 1, 0, 1])
      expect(uncaught).toEqual([new Error('window gone')])
    } finally {
      spy.mockRestore()
    }
  })

  it('still sends what is owed when a delivery throws as a subscribe replays, and the rest of that replay', () => {
    let failing = true
    const heard: unknown[] = []
    const deliver: BroadcastRouterOptions['deliver'] = (to, message) => {
      if (message.kind !== 'broadcast' || to !== 'ear') return
      heard.push(message.payload)
      if (failing && message.payload === 0) throw new Error('window gone')
    }
    const { router, clock, say } = setUp({ replayBudget: { values: 3 } }, { deliver })
    for (let n = 0; n < 4; n++) say(`note.${n}`, n)
    const ask = (topic: string) => router.receive('ear', { desk: DESK_PROTOCOL, kind: 'subscribe', publisher: 'main', topic })
    ask('note.3')
    // note.0 throws; note.1 still goes, and note.2 and note.3, past the budget, are owed; the first failure is thrown once all have.
    expect(() => ask('note.*')).toThrow('window gone')
    expect(heard).toEqual([3, 0, 1])
    expect(clock.waiting()).toBe(1)
    clock.advance(1000)
    expect(heard).toEqual([3, 0, 1, 2, 3])
  })

  it('keeps one timer for an app that subscribes again as what it is owed reaches it', () => {
    let again = false
    const heard: unknown[] = []
    const ask = (kind: 'subscribe' | 'unsubscribe', topic = '*') => router.receive('ear', { desk: DESK_PROTOCOL, kind, publisher: 'main', topic })
    const { router, clock, say } = setUp(TWO, {
      deliver: (to, message) => {
        if (message.kind !== 'broadcast' || to !== 'ear') return
        heard.push(message.payload)
        if (again && message.payload === 0) (again = false), ask('subscribe', 'note.0')
      },
    })
    say('note.0', 0)
    say('note.1', 1)
    ask('subscribe'), ask('unsubscribe'), ask('subscribe')
    again = true
    clock.advance(1000)
    // The owed note.0 goes, and the subscribe it leads to takes the rest of the budget: note.1 is owed still.
    expect(heard).toEqual([0, 1, 0, 0])
    expect(clock.waiting()).toBe(1)
    clock.advance(1000)
    expect(heard).toEqual([0, 1, 0, 0, 1])
    expect(clock.waiting()).toBe(0)
  })

  it('counts a clock gone back as no time passing: what is owed still goes a window later', () => {
    const { clock, ask, toEar } = keeping(1, { replayBudget: { values: 1 } })
    ask('subscribe'), ask('unsubscribe')
    clock.back(60_000)
    ask('subscribe')
    expect(toEar()).toHaveLength(1)
    clock.advance(999)
    expect(toEar()).toHaveLength(1)
    clock.advance(1)
    expect(toEar()).toHaveLength(2)
  })

  it('takes the window and budget from the host: a window of 0 replays everything on every subscribe', () => {
    const none = keeping(3, { replayWindow: 0, replayBudget: { values: 1 } })
    for (let n = 0; n < 10; n++) none.ask('subscribe'), none.ask('unsubscribe')
    expect(none.toEar()).toHaveLength(30)
    const long = keeping(3, { replayWindow: 5000, replayBudget: { values: 3 } })
    long.ask('subscribe'), long.ask('unsubscribe')
    long.clock.advance(4999)
    long.ask('subscribe')
    expect(long.toEar()).toHaveLength(3)
    long.clock.advance(1)
    expect(long.toEar()).toHaveLength(6)
    const make = (limits: RateLimits) => () => createBroadcastRouter({ deliver: () => {}, limits })
    for (const replayBudget of [{ values: -1 }, { values: NaN }, { bytes: -1 }, { bytes: NaN }]) expect(make({ replayBudget })).toThrow(RangeError)
  })
})
