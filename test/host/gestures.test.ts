import { describe, expect, it, vi } from 'vitest'
import { DESK_PROTOCOL, isAppToHost } from '../../src/core/index.js'
import type { AppGesture } from '../../src/core/index.js'
import { createBroadcastRouter } from '../../src/host/index.js'
import { seeded } from '../seeded.js'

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

/** A gesture's distance, or a pinch's scale. */
const amount = (g: AppGesture) => (g.type === 'swipe' ? g.delta : g.scale)

const swipe = (phase: AppGesture['phase'], delta: number, velocity?: number) => ({
  desk: DESK_PROTOCOL,
  kind: 'gesture',
  // A begin carries the Alt it was begun with, as watchSwipes sends every one (#192).
  gesture: { type: 'swipe', phase, delta, ...(phase === 'begin' ? { alt: true } : {}), ...(velocity === undefined ? {} : { velocity }) },
})

const pinchMessage = (phase: AppGesture['phase'], scale: number, velocity?: number) => ({
  desk: DESK_PROTOCOL,
  kind: 'gesture',
  gesture: { type: 'pinch', phase, scale, ...(velocity === undefined ? {} : { velocity }) },
})

function setup(front: string | null = 'notes', rate?: { burst: number; perSecond: number }) {
  const clock = fakeClock()
  const heard: { appId: string; gesture: AppGesture }[] = []
  const router = createBroadcastRouter({ swipe: () => true,
    deliver: () => {},
    gesture: (appId, gesture) => heard.push({ appId, gesture }),
    front: () => front,
    clock,
    ...(rate ? { limits: { gestures: rate } } : {}),
  })
  router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
  router.register({ id: 'garage', origin: 'http://127.0.0.1:2' })
  return { router, clock, heard, phases: () => heard.map(h => `${h.gesture.phase}:${amount(h.gesture)}`) }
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

describe('swipe to switch, the person’s setting (#192)', () => {
  const make = (swipeOn?: () => boolean) => {
    const heard: string[] = []
    const router = createBroadcastRouter({
      deliver: () => {},
      gesture: (appId, g) => heard.push(`${appId} ${g.type} ${g.phase}`),
      ...(swipeOn ? { swipe: swipeOn } : {}),
    })
    router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
    return { router, heard }
  }

  it('takes no swipe without the setting, and a pinch always, which opens the overview', () => {
    const { router, heard } = make()
    expect(router.receive('notes', swipe('begin', 0))).toBe('not granted')
    // A move or end of a swipe the host never heard begin goes nowhere, as ever.
    expect(router.receive('notes', swipe('move', 40))).toBeNull()
    expect(router.receive('notes', swipe('end', 80))).toBeNull()
    expect(router.receive('notes', pinchMessage('begin', 1))).toBeNull()
    expect(router.receive('notes', pinchMessage('end', 0.5))).toBeNull()
    expect(heard).toEqual(['notes pinch begin', 'notes pinch end'])
  })

  it('refuses a swipe begun without Alt, the setting on: a plain two-finger swipe never switches (#192)', () => {
    const { router, heard } = make(() => true)
    const plain = { desk: DESK_PROTOCOL, kind: 'gesture', gesture: { type: 'swipe', phase: 'begin', delta: 0 } }
    expect(router.receive('notes', plain)).toBe('not granted')
    expect(router.receive('notes', { ...plain, gesture: { ...plain.gesture, alt: 'yes' } })).toBe('malformed')
    // Nor do the moves and end after it go anywhere.
    router.receive('notes', swipe('move', 300))
    router.receive('notes', swipe('end', 300))
    expect(heard).toEqual([])
    // Refused, it puts back the swipe under way, as a begin refused while the setting is off does.
    expect(router.receive('notes', swipe('begin', 0))).toBeNull()
    router.receive('notes', swipe('move', 40))
    expect(router.receive('notes', plain)).toBe('not granted')
    router.receive('notes', swipe('move', 300))
    expect(heard).toEqual(['notes swipe begin', 'notes swipe move', 'notes swipe cancel'])
  })

  it('takes swipes while the setting is on, and asks it as each begins: one under way finishes when it is turned off', () => {
    let on = true
    const ask = vi.fn(() => on)
    const { router, heard } = make(ask)
    router.receive('notes', swipe('begin', 0))
    on = false
    router.receive('notes', swipe('move', 40))
    router.receive('notes', swipe('end', 80))
    expect(router.receive('notes', swipe('begin', 0))).toBe('not granted')
    on = true
    expect(router.receive('notes', swipe('begin', 0))).toBeNull()
    expect(heard).toEqual(['notes swipe begin', 'notes swipe move', 'notes swipe end', 'notes swipe begin'])
    // Asked at a begin only: never for a move, an end or a pinch.
    router.receive('notes', pinchMessage('begin', 1))
    expect(ask).toHaveBeenCalledTimes(3)
  })

  it('puts back its app’s gesture under way on a swipe it refuses, as any begin does, so no move after it goes to the one before', () => {
    let on = true
    const { router, heard } = make(() => on)
    router.receive('notes', swipe('begin', 0))
    router.receive('notes', swipe('move', 40))
    on = false
    expect(router.receive('notes', swipe('begin', 0))).toBe('not granted')
    router.receive('notes', swipe('move', 300))
    router.receive('notes', swipe('end', 300))
    // A pinch's end is the same whatever the setting: a swipe's begin overtakes it either way.
    router.receive('notes', pinchMessage('begin', 1))
    expect(router.receive('notes', swipe('begin', 0))).toBe('not granted')
    router.receive('notes', pinchMessage('end', 0.5))
    expect(heard).toEqual(['notes swipe begin', 'notes swipe move', 'notes swipe cancel', 'notes pinch begin', 'notes pinch cancel'])
  })

  it('puts back only the refused app’s own gesture: another app’s refused swipes never cancel the one under way', () => {
    for (const front of [undefined, () => 'notes']) {
      const heard: string[] = []
      const router = createBroadcastRouter({ deliver: () => {}, gesture: (appId, g) => heard.push(`${appId} ${g.type} ${g.phase}`), swipe: () => false, ...(front ? { front } : {}) })
      router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
      router.register({ id: 'garage', origin: 'http://127.0.0.1:2' })
      router.receive('notes', pinchMessage('begin', 1))
      for (let i = 0; i < 100; i++) expect(router.receive('garage', swipe('begin', 0))).toBe('not granted')
      router.receive('notes', pinchMessage('move', 0.8))
      router.receive('notes', pinchMessage('end', 0.5))
      expect(heard).toEqual(['notes pinch begin', 'notes pinch move', 'notes pinch end'])
      expect(router.limited('garage')).toBe(0)
    }
  })

  it('refuses cheaply: asks no front, counts nothing in limited(), and spends none of the rate', () => {
    const front = vi.fn(() => 'notes')
    const heard: string[] = []
    const router = createBroadcastRouter({
      deliver: () => {},
      gesture: (_, g) => heard.push(`${g.type} ${g.phase}`),
      swipe: () => false,
      front,
      clock: fakeClock(),
      limits: { gestures: { burst: 1, perSecond: 1 } },
    })
    router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
    for (let i = 0; i < 1000; i++) router.receive('notes', swipe('begin', 0))
    expect(front).not.toHaveBeenCalled()
    expect(router.limited('notes')).toBe(0)
    expect(router.receive('notes', pinchMessage('begin', 1))).toBeNull()
    expect(heard).toEqual(['pinch begin'])
  })

  it('passes the same app’s pinch after a swipe it refused, its moves and end with it: the overview still opens', () => {
    const { router, heard } = make(() => false)
    expect(router.receive('notes', swipe('begin', 0))).toBe('not granted')
    router.receive('notes', swipe('move', 20))
    router.receive('notes', swipe('end', 30))
    expect(router.receive('notes', pinchMessage('begin', 1))).toBeNull()
    expect(router.receive('notes', pinchMessage('move', 0.6))).toBeNull()
    expect(router.receive('notes', pinchMessage('end', 0.5))).toBeNull()
    expect(heard).toEqual(['notes pinch begin', 'notes pinch move', 'notes pinch end'])
  })

  it('refuses a setting that is not a function, as the router is made', () => {
    for (const odd of [true, 'on', {}, 1]) expect(() => createBroadcastRouter({ deliver: () => {}, swipe: odd as unknown as () => boolean })).toThrow(TypeError)
  })

  it('takes a swipe only for true: a setting from JS answering a stored string, as \'off\', is no yes', () => {
    for (const odd of ['off', 'on', 1, {}, 'true']) {
      const { router, heard } = make(() => odd as unknown as boolean)
      expect(router.receive('notes', swipe('begin', 0))).toBe('not granted')
      expect(heard).toEqual([])
    }
  })

  it('hears no swipe it refused by any path: a held pinch move sent later, and the cancels it makes itself', () => {
    let front: string | null = 'notes'
    const clock = fakeClock()
    const heard: string[] = []
    const router = createBroadcastRouter({
      deliver: () => {},
      gesture: (appId, g) => heard.push(`${appId} ${g.type} ${g.phase}`),
      swipe: () => false,
      front: () => front,
      clock,
      limits: { gestures: { burst: 1, perSecond: 1 } },
    })
    router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
    router.register({ id: 'garage', origin: 'http://127.0.0.1:2' })
    router.receive('notes', pinchMessage('begin', 1))
    router.receive('notes', pinchMessage('move', 0.8))
    for (const phase of ['move', 'end', 'cancel'] as const) router.receive('notes', swipe(phase, 40))
    clock.advance(1000)
    router.receive('notes', swipe('begin', 0))
    front = 'garage'
    router.receive('garage', pinchMessage('begin', 1))
    router.unregister('garage')
    clock.advance(2000)
    front = 'notes'
    router.receive('notes', pinchMessage('begin', 1))
    router.receive('notes', { desk: DESK_PROTOCOL, kind: 'hello' })
    expect(heard.every(h => h.includes(' pinch '))).toBe(true)
    expect(heard).toEqual(['notes pinch begin', 'notes pinch move', 'notes pinch cancel', 'garage pinch begin', 'garage pinch cancel', 'notes pinch begin', 'notes pinch cancel'])
  })
})

describe('routing gestures', () => {
  it('passes on the app in front’s, and refuses any other’s', () => {
    const { router, heard } = setup('notes')
    expect(router.receive('notes', swipe('begin', 0))).toBeNull()
    expect(router.receive('garage', swipe('begin', 0))).toBe('not in front')
    expect(heard).toEqual([{ appId: 'notes', gesture: { type: 'swipe', phase: 'begin', delta: 0, alt: true } }])
  })

  it('cancels a swipe whose app leaves the front or goes mid-way, from where it had got to', () => {
    let front: string | null = 'notes'
    const heard: { appId: string; gesture: AppGesture }[] = []
    const router = createBroadcastRouter({ swipe: () => true, deliver: () => {}, gesture: (appId, gesture) => heard.push({ appId, gesture }), front: () => front })
    router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
    router.register({ id: 'garage', origin: 'http://127.0.0.1:2' })
    router.receive('notes', swipe('begin', 0))
    router.receive('notes', swipe('move', 40))
    front = 'garage'
    expect(router.receive('notes', swipe('move', 80))).toBe('not in front')
    expect(router.receive('notes', swipe('end', 90, 300))).toBe('not in front')
    expect(heard.map(h => `${h.appId} ${h.gesture.phase}:${amount(h.gesture)}`)).toEqual(['notes begin:0', 'notes move:40', 'notes cancel:40'])
    heard.length = 0
    router.receive('garage', swipe('begin', 0))
    router.receive('garage', swipe('move', -30))
    router.unregister('garage')
    expect(heard.map(h => `${h.appId} ${h.gesture.phase}:${amount(h.gesture)}`)).toEqual(['garage begin:0', 'garage move:-30', 'garage cancel:-30'])
  })

  it('takes an unregistered app’s chrome away even when the host fails to hear its swipe put back', () => {
    const chrome = vi.fn()
    const router = createBroadcastRouter({ swipe: () => true,
      deliver: () => {},
      chrome,
      gesture: (_, gesture) => {
        if (gesture.phase === 'cancel') throw new Error('shell gone')
      },
    })
    router.register({ id: 'notes', origin: 'http://127.0.0.1:1' })
    router.receive('notes', swipe('begin', 0))
    expect(() => router.unregister('notes')).toThrow('shell gone')
    expect(chrome).toHaveBeenCalledWith('notes', null, [])
  })

  it('cancels one app’s swipe before another’s begins, and never sends the first’s held move after', () => {
    let front: string | null = 'notes'
    const clock = fakeClock()
    const heard: string[] = []
    const router = createBroadcastRouter({ swipe: () => true,
      deliver: () => {},
      gesture: (appId, gesture) => heard.push(`${appId} ${gesture.phase}:${amount(gesture)}`),
      front: () => front,
      clock,
      limits: { gestures: { burst: 2, perSecond: 10 } },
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
    const router = createBroadcastRouter({ swipe: () => true,
      deliver: () => {},
      gesture: (appId, gesture) => heard.push(`${appId} ${gesture.phase}:${amount(gesture)}`),
      front: () => front,
      clock,
      limits: { gestures: { burst: 2, perSecond: 10 } },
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

  it('sends no held move after its app goes or reloads, even once it is back', () => {
    for (const go of ['unregister', 'hello'] as const) {
      const { router, clock, phases } = setup('notes', { burst: 2, perSecond: 10 })
      router.receive('notes', swipe('begin', 0))
      router.receive('notes', swipe('move', 10))
      router.receive('notes', swipe('move', 20))
      if (go === 'unregister') router.unregister('notes'), router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
      else router.receive('notes', { desk: DESK_PROTOCOL, kind: 'hello' })
      clock.advance(1000)
      expect(phases()).toEqual(['begin:0', 'move:10', 'cancel:10'])
      router.receive('notes', swipe('begin', 0))
      router.receive('notes', swipe('move', 5))
      expect(phases().slice(3)).toEqual(['begin:0', 'move:5'])
    }
  })

  it('passes on no end or cancel for a swipe the host never heard begin', () => {
    // No `front`: any app's gestures count.
    const heard: string[] = []
    const router = createBroadcastRouter({ swipe: () => true, deliver: () => {}, gesture: (appId, gesture) => heard.push(`${appId} ${gesture.phase}:${amount(gesture)}`) })
    router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
    router.register({ id: 'garage', origin: 'http://127.0.0.1:2' })
    router.receive('garage', swipe('begin', 0))
    router.receive('notes', swipe('end', 40, 300))
    router.receive('notes', swipe('cancel', 40))
    // Nor does a stray one put back another app's swipe under way.
    expect(heard).toEqual(['garage begin:0'])
  })

  it('passes on no move of a swipe the host already put back, nor one it never heard begin', () => {
    let front: string | null = 'notes'
    const heard: string[] = []
    const router = createBroadcastRouter({ swipe: () => true, deliver: () => {}, gesture: (appId, gesture) => heard.push(`${appId} ${gesture.phase}:${amount(gesture)}`), front: () => front })
    router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
    router.register({ id: 'garage', origin: 'http://127.0.0.1:2' })
    router.receive('notes', swipe('move', 5))
    router.receive('notes', swipe('begin', 0))
    front = 'garage'
    router.receive('notes', swipe('move', 20))
    // Back in front, its page still mid-swipe: the rest of the swipe the host put back does not go on.
    front = 'notes'
    router.receive('notes', swipe('move', 30))
    router.receive('notes', swipe('end', 40, 300))
    expect(heard).toEqual(['notes begin:0', 'notes cancel:0'])
  })

  it('puts back an app’s swipe left open before its next begin, with its held move, even a begin it refuses', () => {
    const { router, clock, phases } = setup('notes', { burst: 2, perSecond: 10 })
    router.receive('notes', swipe('begin', 0))
    router.receive('notes', swipe('move', 10))
    router.receive('notes', swipe('move', 20))
    // A move held means no token: the begin is refused, but the swipe it would overtake is put back all the same.
    expect(router.receive('notes', swipe('begin', 0))).toBe('rate limited')
    clock.advance(1000)
    expect(phases()).toEqual(['begin:0', 'move:10', 'cancel:10'])
    router.receive('notes', swipe('begin', 0))
    expect(phases()).toEqual(['begin:0', 'move:10', 'cancel:10', 'begin:0'])
  })

  it('refuses one of the wrong shape', () => {
    const { router, heard } = setup()
    expect(router.receive('notes', swipe('move', Number.NaN))).toBe('malformed')
    expect(heard).toEqual([])
    // `alt` is true or absent, as its type says: a host's gesture callback never sees anything else (#192).
    for (const alt of ['yes', 1, false]) {
      expect(router.receive('notes', { ...swipe('begin', 0), gesture: { type: 'swipe', phase: 'begin', delta: 0, alt } })).toBe('malformed')
    }
    router.receive('notes', swipe('begin', 0))
    expect(router.receive('notes', { ...swipe('move', 10), gesture: { type: 'swipe', phase: 'move', delta: 10, alt: 'yes' } })).toBe('malformed')
    expect(heard.map(h => h.gesture.phase)).toEqual(['begin'])
  })

  it('holds moves over the rate, keeping the latest, and never holds a begin or an end', () => {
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

  it('refuses a begin over the rate, so begin and cancel cannot loop, and puts back its own swipe under way', () => {
    const { router, clock, heard, phases } = setup('notes', { burst: 4, perSecond: 10 })
    for (let i = 0; i < 50; i++) {
      router.receive('notes', swipe('begin', 0))
      router.receive('notes', swipe('cancel', 1))
    }
    // Four tokens: two begin and cancel pairs. Every begin after that is refused, so its cancel has no
    // swipe to close and is not passed on either.
    expect(heard.map(h => h.gesture.phase)).toEqual(['begin', 'cancel', 'begin', 'cancel'])
    expect(router.receive('notes', swipe('begin', 0))).toBe('rate limited')
    expect(router.limited('notes')).toBe(49)
    clock.advance(200)
    const before = heard.length
    expect(router.receive('notes', swipe('begin', 0))).toBeNull()
    router.receive('notes', swipe('move', 20))
    // Out of tokens again, the next begin is refused, and puts back the swipe under way: the moves and end
    // that follow belong to a swipe the host never heard begin, so they are dropped, not added to the last.
    expect(router.receive('notes', swipe('begin', 0))).toBe('rate limited')
    clock.advance(5)
    router.receive('notes', swipe('move', 300))
    router.receive('notes', swipe('end', 320, 200))
    clock.advance(1000)
    expect(phases().slice(before)).toEqual(['begin:0', 'move:20', 'cancel:20'])
  })

  it('leaves another app’s swipe under way alone on a refused begin, and passes a cancel with no token left', () => {
    let front = 'notes'
    const heard: string[] = []
    const router = createBroadcastRouter({ swipe: () => true,
      deliver: () => {},
      front: () => front,
      gesture: (id, g) => heard.push(`${id} ${g.phase}:${amount(g)}`),
      clock: fakeClock(),
      limits: { gestures: { burst: 1, perSecond: 10 } },
    })
    router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
    router.register({ id: 'garage', origin: 'http://127.0.0.1:2' })
    // notes’ one token goes on its begin; its cancel still goes with none left.
    router.receive('notes', swipe('begin', 0))
    expect(router.receive('notes', swipe('cancel', 5))).toBeNull()
    front = 'garage'
    router.receive('garage', swipe('begin', 0))
    front = 'notes'
    // Out of tokens: refused before it overtakes garage’s swipe, which stays open for the host.
    expect(router.receive('notes', swipe('begin', 0))).toBe('rate limited')
    front = 'garage'
    router.receive('garage', swipe('end', 30, 0))
    expect(heard).toEqual(['notes begin:0', 'notes cancel:5', 'garage begin:0', 'garage end:30'])
  })

  for (const hz of [120, 240]) {
    it(`takes a person’s quick second swipe at the default rate, after a first of ${hz} Hz moves`, () => {
      const { router, clock, heard } = setup()
      const frame = 1000 / hz
      const run = (from: number) => {
        expect(router.receive('notes', swipe('begin', 0))).toBeNull()
        // Half a second of moves: at 240 Hz, twice the rate, so the bucket empties and moves are held.
        for (let i = 1; i <= hz / 2; i++) clock.advance(frame), router.receive('notes', swipe('move', from + i * 4))
        clock.advance(frame)
        expect(router.receive('notes', swipe('end', from + 400, 900))).toBeNull()
      }
      run(0)
      // The second begin comes 30 ms after the first end, as a quick flick after a flick does.
      clock.advance(30)
      run(0)
      clock.advance(1000)
      expect(heard.filter(h => h.gesture.phase === 'begin')).toHaveLength(2)
      expect(heard.filter(h => h.gesture.phase === 'end')).toHaveLength(2)
      expect(heard.some(h => h.gesture.phase === 'cancel')).toBe(false)
      // At 120 Hz nothing waits; at 240 Hz the bucket ran dry and moves were held, and the begin still went.
      if (hz === 120) expect(router.limited('notes')).toBe(0)
      else expect(router.limited('notes')).toBeGreaterThan(0)
    })
  }

  it('lets a held move go out when the rate allows', () => {
    const { router, clock, phases } = setup('notes', { burst: 1, perSecond: 10 })
    router.receive('notes', swipe('begin', 0))
    router.receive('notes', swipe('move', 5))
    router.receive('notes', swipe('move', 9))
    expect(phases()).toEqual(['begin:0'])
    clock.advance(100)
    expect(phases()).toEqual(['begin:0', 'move:9'])
  })

  it('keeps its gesture bucket out of the topics an app may have at once', () => {
    const heard: string[] = []
    const router = createBroadcastRouter({ swipe: () => true,
      deliver: (_, message) => void (message.kind === 'broadcast' && heard.push(message.topic)),
      gesture: () => {},
      limits: { maxTopics: 1 },
    })
    router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true, publishes: ['note.*'] })
    router.receive('notes', { desk: DESK_PROTOCOL, kind: 'subscribe', publisher: 'notes', topic: '*' })
    router.receive('notes', swipe('begin', 0))
    router.receive('notes', swipe('end', 0, 0))
    expect(router.receive('notes', { desk: DESK_PROTOCOL, kind: 'publish', topic: 'note.added', payload: 1 })).toBeNull()
    expect(heard).toEqual(['note.added'])
  })

  it('takes its rate from limits.gestures, so a topic named gesture keeps a rate of its own (#168)', () => {
    const heard: unknown[] = []
    const router = createBroadcastRouter({ swipe: () => true,
      deliver: (_, message) => void (message.kind === 'broadcast' && heard.push(message.payload)),
      gesture: () => {},
      clock: fakeClock(),
      limits: { gestures: { burst: 1, perSecond: 1 }, topics: { gesture: { burst: 5, perSecond: 1 } } },
    })
    router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true, publishes: ['gesture'] })
    router.receive('notes', { desk: DESK_PROTOCOL, kind: 'subscribe', publisher: 'notes', topic: 'gesture' })
    expect(router.receive('notes', swipe('begin', 0))).toBeNull()
    expect(router.receive('notes', swipe('begin', 0))).toBe('rate limited')
    // The topic's burst of 5 is its own: the gesture rate of 1 neither shares it nor took from it.
    for (const n of [1, 2, 3, 4, 5, 6]) router.receive('notes', { desk: DESK_PROTOCOL, kind: 'publish', topic: 'gesture', payload: n })
    expect(heard).toEqual([1, 2, 3, 4, 5])
  })

  it('still reads a rate given as limits.topics.gesture while limits.gestures is unset (deprecated)', () => {
    const router = createBroadcastRouter({ swipe: () => true, deliver: () => {}, gesture: () => {}, clock: fakeClock(), limits: { topics: { gesture: { burst: 1, perSecond: 1 } } } })
    router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
    expect(router.receive('notes', swipe('begin', 0))).toBeNull()
    expect(router.receive('notes', swipe('begin', 0))).toBe('rate limited')
  })

  it('fills a partial limits.gestures from the defaults, never from limits.topics.gesture', () => {
    // Once gestures is set, the deprecated key is not read at all: mixing the two would tie the topic to gestures again.
    const begins = (gestures: { burst?: number }) => {
      const clock = fakeClock()
      const topics = { gesture: { burst: 1, perSecond: 1 } }
      const router = createBroadcastRouter({ swipe: () => true, deliver: () => {}, gesture: () => {}, clock, limits: { gestures, topics } })
      router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
      const out = [router.receive('notes', swipe('begin', 0)), router.receive('notes', swipe('begin', 0))]
      clock.advance(10)
      return [...out, router.receive('notes', swipe('begin', 0))]
    }
    // A burst of 1 at the default 120 a second: the second begin is over it, and 10 ms later one is back.
    expect(begins({ burst: 1 })).toEqual([null, 'rate limited', null])
    // An empty one is all defaults: 30 at once, not the topic's 1.
    expect(begins({})).toEqual([null, null, null])
  })

  it('refuses a gestures rate it cannot keep', () => {
    for (const gestures of [{ perSecond: 0 }, { perSecond: -1 }, { perSecond: NaN }, { burst: -1 }, { burst: NaN }]) {
      expect(() => createBroadcastRouter({ swipe: () => true, deliver: () => {}, limits: { gestures } })).toThrow(RangeError)
    }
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

describe('routing gestures, driven at random', () => {
  const ids = ['notes', 'garage', 'mail']

  function drive(seed: number, steps: number) {
    const random = seeded(seed)
    const pick = (n: number) => Math.floor(random() * n)
    const clock = fakeClock()
    let live = 0
    const counted = {
      now: clock.now,
      later(run: () => void, ms: number) {
        live++
        let done = false
        const cancel = clock.later(() => ((done = true), live--, run()), ms)
        return () => void (done || ((done = true), live--, cancel()))
      },
    }
    let front: string | null = ids[0]!
    const log: string[] = []
    const fail = (what: string) => expect.fail(`seed ${seed}: ${what}\n${log.join('\n')}`)
    /** The app whose swipe or pinch the host has open, as the host has heard it, and which. */
    let open: string | null = null
    let openType: AppGesture['type'] | null = null
    /** The person's swipe setting, flipped at random; and the apps whose last begin the host did not hear. */
    let swipeOn = true
    const unheard = new Set<string>()
    const router = createBroadcastRouter({ swipe: () => swipeOn,
      deliver: () => {},
      gesture: (appId, g) => {
        log.push(`  host ← ${appId} ${g.phase}:${Math.round(amount(g))}`)
        // A cancel may be the router's own, for an app that has just left the front; the rest are the app's.
        if (g.phase !== 'cancel' && front !== appId) fail(`${g.phase} from ${appId}, not in front (${front})`)
        // After a begin it refused, an app's moves and end are of a gesture the host never heard begin.
        if (g.phase !== 'cancel' && g.phase !== 'begin' && unheard.has(appId)) fail(`${g.phase} from ${appId} after a begin refused`)
        if (g.phase === 'begin') {
          unheard.delete(appId)
          if (g.type === 'swipe' && !swipeOn) fail(`a swipe begin from ${appId} with the setting off`)
          if (open !== null) fail(`begin from ${appId} with ${open}'s swipe open`)
          open = appId
          openType = g.type
        } else {
          if (open !== appId) fail(`${g.phase} from ${appId} with ${open ?? 'no'} swipe open`)
          if (g.type !== openType) fail(`a ${g.type} ${g.phase} with a ${openType} open`)
          if (g.phase !== 'move') open = null
        }
      },
      front: () => front,
      clock: counted,
      limits: { gestures: { burst: 1 + pick(3), perSecond: 20 + pick(100) } },
    })
    const registered = new Set<string>()
    const register = (id: string) => (router.register({ id, origin: `http://127.0.0.1:${ids.indexOf(id) + 1}`, primary: id === 'notes' }), registered.add(id))
    ids.forEach(register)
    const deltas = new Map(ids.map(id => [id, 0]))
    const types = new Map<string, AppGesture['type']>(ids.map(id => [id, 'swipe']))
    for (let s = 0; s < steps; s++) {
      const id = ids[pick(ids.length)]!
      const r = pick(12)
      if (r <= 4) {
        const phase = (['begin', 'move', 'move', 'end', 'cancel'] as const)[pick(5)]!
        // Mostly the type the app began; now and then the other, which the router must not mix in.
        if (phase === 'begin') types.set(id, random() < 0.5 ? 'swipe' : 'pinch'), unheard.add(id)
        const type = random() < 0.9 ? types.get(id)! : types.get(id) === 'swipe' ? 'pinch' : 'swipe'
        const delta = phase === 'begin' ? 0 : deltas.get(id)! + (random() - 0.5) * 200
        deltas.set(id, delta)
        log.push(`${id} ${type} ${phase}:${Math.round(delta)}${registered.has(id) ? '' : ' (unregistered)'}`)
        router.receive(id, type === 'swipe' ? swipe(phase, delta, phase === 'end' ? 0 : undefined) : pinchMessage(phase, Math.exp(delta / 400), phase === 'end' ? 0 : undefined))
      } else if (r <= 6) {
        front = random() < 0.15 ? null : id
        log.push(`front ${front}`)
      } else if (r === 7) {
        log.push(`${id} hello`)
        router.receive(id, { desk: DESK_PROTOCOL, kind: 'hello' })
      } else if (r === 8 && random() < 0.3) {
        swipeOn = !swipeOn
        log.push(`swipe setting ${swipeOn ? 'on' : 'off'}`)
      } else if (r === 8) {
        log.push(registered.has(id) ? `unregister ${id}` : `register ${id}`)
        if (registered.has(id)) router.unregister(id), registered.delete(id)
        else register(id)
      } else {
        const ms = [1, 8, 16, 50][pick(4)]!
        log.push(`tick ${ms}`)
        clock.advance(ms)
      }
    }
    for (const id of ids) router.unregister(id)
    if (live !== 0) fail(`${live} timers left after every app went`)
    if (open !== null) fail(`${open}'s swipe left open after every app went`)
  }

  it('keeps its invariants over thousands of sequences', () => {
    for (let seed = 1; seed <= 3000; seed++) drive(seed, 80)
  })
})

describe('routing pinches', () => {
  const pinch = pinchMessage

  it('has a scale above 0', () => {
    expect(isAppToHost(pinch('move', 0.8))).toBe(true)
    expect(isAppToHost(pinch('move', 0))).toBe(false)
    expect(isAppToHost(pinch('move', Number.NaN))).toBe(false)
    expect(isAppToHost({ ...pinch('move', 1), gesture: { type: 'pinch', phase: 'move', delta: 1 } })).toBe(false)
  })

  it('passes on the app in front’s only, and keeps its begin and end over the rate', () => {
    const { router, clock, phases } = setup('notes', { burst: 2, perSecond: 10 })
    expect(router.receive('garage', pinch('begin', 1))).toBe('not in front')
    router.receive('notes', pinch('begin', 1))
    for (let i = 1; i <= 5; i++) router.receive('notes', pinch('move', 1 - i / 10))
    router.receive('notes', pinch('end', 0.5, -2))
    expect(phases()).toEqual(['begin:1', 'move:0.9', 'move:0.5', 'end:0.5'])
    clock.advance(1000)
    expect(phases()).toHaveLength(4)
  })

  it('puts back a pinch at its last scale when its app leaves the front or goes, and never mixes it with a swipe', () => {
    let front: string | null = 'notes'
    const heard: string[] = []
    const router = createBroadcastRouter({ swipe: () => true, deliver: () => {}, front: () => front, gesture: (id, g) => heard.push(`${id} ${g.type} ${g.phase}:${amount(g)}`) })
    router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
    router.register({ id: 'garage', origin: 'http://127.0.0.1:2' })
    router.receive('notes', pinch('begin', 1))
    router.receive('notes', pinch('move', 0.8))
    // A swipe's move while a pinch is open is not the pinch's.
    router.receive('notes', swipe('move', 40))
    front = 'garage'
    expect(router.receive('notes', pinch('move', 0.7))).toBe('not in front')
    router.receive('garage', pinch('begin', 1))
    router.receive('garage', pinch('move', 0.9))
    router.unregister('garage')
    front = 'notes'
    router.receive('notes', pinch('begin', 1))
    router.receive('notes', pinch('move', 0.6))
    // Connecting again (a reload): the pinch it had under way is put back.
    router.receive('notes', { desk: DESK_PROTOCOL, kind: 'hello' })
    expect(heard).toEqual([
      'notes pinch begin:1', 'notes pinch move:0.8', 'notes pinch cancel:0.8',
      'garage pinch begin:1', 'garage pinch move:0.9', 'garage pinch cancel:0.9',
      'notes pinch begin:1', 'notes pinch move:0.6', 'notes pinch cancel:0.6',
    ])
  })
})
