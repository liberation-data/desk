import { describe, expect, it } from 'vitest'
import { DESK_PROTOCOL, isAppToHost } from '../../src/core/index.js'
import type { AppGesture } from '../../src/core/index.js'
import { createBroadcastRouter } from '../../src/host/index.js'

/** A clock a test moves by hand: `later` runs when `advance` passes its time. */
function fakeClock() {
  let now = 0
  let timers: { at: number; run: () => void; live: boolean }[] = []
  return {
    now: () => now,
    later(run: () => void, ms: number) {
      const timer = { at: now + ms, run, live: true }
      timers.push(timer)
      return () => void (timer.live = false)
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
      now = until
      timers = timers.filter(t => t.live)
    },
  }
}

const swipe = (phase: AppGesture['phase'], delta: number, velocity?: number) => ({
  desk: DESK_PROTOCOL,
  kind: 'gesture',
  gesture: { type: 'swipe', phase, delta, ...(velocity === undefined ? {} : { velocity }) },
})

function setup(front: string | null = 'notes', rate?: { burst: number; perSecond: number }) {
  const clock = fakeClock()
  const heard: { appId: string; gesture: AppGesture }[] = []
  const router = createBroadcastRouter({
    deliver: () => {},
    gesture: (appId, gesture) => heard.push({ appId, gesture }),
    front: () => front,
    clock,
    ...(rate ? { limits: { topics: { gesture: rate } } } : {}),
  })
  router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
  router.register({ id: 'garage', origin: 'http://127.0.0.1:2' })
  return { router, clock, heard, phases: () => heard.map(h => `${h.gesture.phase}:${h.gesture.delta}`) }
}

describe('a gesture message', () => {
  it('has a known phase and finite numbers', () => {
    expect(isAppToHost(swipe('move', 12))).toBe(true)
    expect(isAppToHost(swipe('end', 12, -300))).toBe(true)
    expect(isAppToHost(swipe('move', Number.NaN))).toBe(false)
    expect(isAppToHost(swipe('end', 1, Number.POSITIVE_INFINITY))).toBe(false)
    expect(isAppToHost({ ...swipe('move', 1), gesture: { type: 'swipe', phase: 'wave', delta: 1 } })).toBe(false)
    expect(isAppToHost({ ...swipe('move', 1), gesture: { type: 'pinch', phase: 'move', delta: 1 } })).toBe(false)
  })
})

describe('routing gestures', () => {
  it('passes on the app in front’s, and refuses any other’s', () => {
    const { router, heard } = setup('notes')
    expect(router.receive('notes', swipe('begin', 0))).toBeNull()
    expect(router.receive('garage', swipe('begin', 0))).toBe('not in front')
    expect(heard).toEqual([{ appId: 'notes', gesture: { type: 'swipe', phase: 'begin', delta: 0 } }])
  })

  it('cancels a swipe whose app leaves the front or goes mid-way, from where it had got to', () => {
    let front: string | null = 'notes'
    const heard: { appId: string; gesture: AppGesture }[] = []
    const router = createBroadcastRouter({ deliver: () => {}, gesture: (appId, gesture) => heard.push({ appId, gesture }), front: () => front })
    router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
    router.register({ id: 'garage', origin: 'http://127.0.0.1:2' })
    router.receive('notes', swipe('begin', 0))
    router.receive('notes', swipe('move', 40))
    front = 'garage'
    expect(router.receive('notes', swipe('move', 80))).toBe('not in front')
    expect(router.receive('notes', swipe('end', 90, 300))).toBe('not in front')
    expect(heard.map(h => `${h.appId} ${h.gesture.phase}:${h.gesture.delta}`)).toEqual(['notes begin:0', 'notes move:40', 'notes cancel:40'])
    heard.length = 0
    router.receive('garage', swipe('begin', 0))
    router.receive('garage', swipe('move', -30))
    router.unregister('garage')
    expect(heard.map(h => `${h.appId} ${h.gesture.phase}:${h.gesture.delta}`)).toEqual(['garage begin:0', 'garage move:-30', 'garage cancel:-30'])
  })

  it('cancels one app’s swipe before another’s begins, and never sends the first’s held move after', () => {
    let front: string | null = 'notes'
    const clock = fakeClock()
    const heard: string[] = []
    const router = createBroadcastRouter({
      deliver: () => {},
      gesture: (appId, gesture) => heard.push(`${appId} ${gesture.phase}:${gesture.delta}`),
      front: () => front,
      clock,
      limits: { topics: { gesture: { burst: 2, perSecond: 10 } } },
    })
    router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
    router.register({ id: 'garage', origin: 'http://127.0.0.1:2' })
    router.receive('notes', swipe('begin', 0))
    router.receive('notes', swipe('move', 10))
    router.receive('notes', swipe('move', 20))
    front = 'garage'
    router.receive('garage', swipe('begin', 0))
    clock.advance(1000)
    expect(heard).toEqual(['notes begin:0', 'notes move:10', 'notes cancel:10', 'garage begin:0'])
  })

  it('cancels a held move’s swipe, unsent, once its app has left the front', () => {
    let front: string | null = 'notes'
    const clock = fakeClock()
    const heard: string[] = []
    const router = createBroadcastRouter({
      deliver: () => {},
      gesture: (appId, gesture) => heard.push(`${appId} ${gesture.phase}:${gesture.delta}`),
      front: () => front,
      clock,
      limits: { topics: { gesture: { burst: 2, perSecond: 10 } } },
    })
    router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
    router.receive('notes', swipe('begin', 0))
    router.receive('notes', swipe('move', 10))
    router.receive('notes', swipe('move', 20))
    front = 'garage'
    clock.advance(1000)
    expect(heard).toEqual(['notes begin:0', 'notes move:10', 'notes cancel:10'])
  })

  it('cancels a swipe whose app connects again mid-way, as a page reloaded would', () => {
    const { router, phases } = setup()
    router.receive('notes', swipe('begin', 0))
    router.receive('notes', swipe('move', 30))
    router.receive('notes', { desk: DESK_PROTOCOL, kind: 'hello' })
    expect(phases()).toEqual(['begin:0', 'move:30', 'cancel:30'])
    // The page's own end or cancel for the swipe already put back does not reach the host a second time.
    router.receive('notes', swipe('cancel', 30))
    router.receive('notes', swipe('end', 30, 200))
    expect(phases()).toEqual(['begin:0', 'move:30', 'cancel:30'])
  })

  it('passes on no end or cancel for a swipe the host never heard begin', () => {
    // No `front`: any app's gestures count.
    const heard: string[] = []
    const router = createBroadcastRouter({ deliver: () => {}, gesture: (appId, gesture) => heard.push(`${appId} ${gesture.phase}:${gesture.delta}`) })
    router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
    router.register({ id: 'garage', origin: 'http://127.0.0.1:2' })
    router.receive('garage', swipe('begin', 0))
    router.receive('notes', swipe('end', 40, 300))
    router.receive('notes', swipe('cancel', 40))
    // Nor does a stray one put back another app's swipe under way.
    expect(heard).toEqual(['garage begin:0'])
  })

  it('refuses one of the wrong shape', () => {
    const { router, heard } = setup()
    expect(router.receive('notes', swipe('move', Number.NaN))).toBe('malformed')
    expect(heard).toEqual([])
  })

  it('holds moves over the rate, keeping the latest, and never holds or drops a begin or an end', () => {
    const { router, clock, phases } = setup('notes', { burst: 2, perSecond: 10 })
    router.receive('notes', swipe('begin', 0))
    for (let d = 1; d <= 6; d++) router.receive('notes', swipe('move', d * 10))
    // The begin took a token, a move the other; the rest wait, only the latest kept.
    expect(phases()).toEqual(['begin:0', 'move:10'])
    expect(router.limited('notes')).toBeGreaterThan(0)
    router.receive('notes', swipe('end', 70, 400))
    // The end goes at once, after the move it would otherwise have overtaken.
    expect(phases()).toEqual(['begin:0', 'move:10', 'move:60', 'end:70'])
    clock.advance(1000)
    expect(phases()).toHaveLength(4)
  })

  it('lets a held move go out when the rate allows', () => {
    const { router, clock, phases } = setup('notes', { burst: 1, perSecond: 10 })
    router.receive('notes', swipe('begin', 0))
    router.receive('notes', swipe('move', 5))
    router.receive('notes', swipe('move', 9))
    expect(phases()).toEqual(['begin:0'])
    clock.advance(100)
    expect(phases()).toEqual(['begin:0', 'move:9'])
  })

  it('follows fingers frame by frame at the default rate', () => {
    const { router, clock, phases } = setup()
    router.receive('notes', swipe('begin', 0))
    for (let i = 1; i <= 60; i++) {
      clock.advance(16)
      router.receive('notes', swipe('move', i))
    }
    expect(phases()).toHaveLength(61)
  })
})
