// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { watchPulls } from '../../src/core/index.js'
import { PULL_HELD, PULL_MOST, PULL_PX, pullDrawn } from '../../src/core/pull.js'

const stops: (() => void)[] = []
afterEach(() => {
  while (stops.length) stops.pop()!()
  document.body.replaceChildren()
})

/** A clock a test moves by hand. */
function fakeClock() {
  let now = 0
  let timers: { at: number; run: () => void }[] = []
  return {
    now: () => now,
    later(run: () => void, ms: number) {
      const t = { at: now + ms, run }
      timers.push(t)
      return () => void (timers = timers.filter(x => x !== t))
    },
    advance(ms: number) {
      now += ms
      const due = timers.filter(t => t.at <= now)
      timers = timers.filter(t => t.at > now)
      for (const t of due) t.run()
    },
  }
}

function watched(ready = () => true) {
  const list = document.createElement('div')
  const row = document.createElement('p')
  list.append(row)
  document.body.append(list)
  const clock = fakeClock()
  const heard: string[] = []
  const drawn: number[] = []
  const stop = watchPulls(
    list,
    { onMove: px => void drawn.push(px), onPull: () => void heard.push('pull'), onCancel: () => void heard.push('cancel') },
    { clock, ready },
  )
  stops.push(stop)
  const wheel = (init: WheelEventInit, target: Element = row) => {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init })
    target.dispatchEvent(event)
    clock.advance(16)
    return event
  }
  /** [n] trackpad steps of [dy] each. */
  const steps = (n: number, dy: number, init: WheelEventInit = {}) => {
    for (let i = 0; i < n; i++) wheel({ deltaY: dy, ...init })
  }
  const touch = (type: string, points: readonly (readonly [number, number])[], target: Element = row) => {
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.assign(event, { touches: points.map(([clientX, clientY]) => ({ clientX, clientY })) })
    target.dispatchEvent(event)
    return event
  }
  return { list, row, clock, heard, drawn, stop, wheel, steps, touch }
}

describe('watchPulls, on a trackpad', () => {
  it('counts a pull begun at the top once it has gone far enough, once a run, its momentum ignored', () => {
    const { heard, steps, clock } = watched()
    steps(11, -10)
    expect(heard).toEqual([])
    steps(1, -10)
    expect(heard).toEqual(['pull'])
    steps(40, -10)
    clock.advance(200)
    expect(heard).toEqual(['pull'])
    steps(12, -10)
    expect(heard).toEqual(['pull', 'pull'])
  })

  it('never counts a run begun further down, though it arrives at the top and goes on', () => {
    const { list, heard, drawn, steps, clock } = watched()
    list.scrollTop = 200
    steps(5, -40)
    list.scrollTop = 0
    steps(40, -40)
    clock.advance(200)
    expect([heard, drawn]).toEqual([[], []])
  })

  it('counts one begun a part of a px short of the top, where a fractional zoom can leave it', () => {
    const { list, heard, steps } = watched()
    list.scrollTop = 0.5
    steps(12, -10)
    expect(heard).toEqual(['pull'])
  })

  it('lets go of one that stops short, after the pause that ends a run', () => {
    const { heard, steps, clock } = watched()
    steps(5, -10)
    clock.advance(200)
    expect(heard).toEqual(['cancel'])
  })

  it('lets go as the fingers go back, and leaves the rest of the run to the list', () => {
    const { heard, steps } = watched()
    steps(5, -10)
    steps(2, 5)
    expect(heard).toEqual(['cancel'])
    steps(20, -10)
    expect(heard).toEqual(['cancel'])
  })

  it('is not moved by a tremble of a px or two', () => {
    const { heard, steps } = watched()
    steps(11, -10)
    steps(1, 2)
    steps(2, -10)
    expect(heard).toEqual(['pull'])
  })

  it('lets go once the list is no longer at its top: rows put in above it, or scrolled by the app', () => {
    const { list, heard, steps } = watched()
    steps(5, -10)
    list.scrollTop = 2
    steps(1, -10)
    expect(heard).toEqual([])
    list.scrollTop = 100
    steps(7, -10)
    expect(heard).toEqual(['cancel'])
  })

  it('leaves a sideways run, a scroll down, and one with a modifier key held', () => {
    for (const init of [{ deltaX: -10, deltaY: -5 }, { deltaY: 10 }, { deltaY: -10, ctrlKey: true }, { deltaY: -10, altKey: true }, { deltaY: -10, shiftKey: true }, { deltaY: -10, metaKey: true }]) {
      const { heard, drawn, wheel, clock } = watched()
      for (let i = 0; i < 30; i++) wheel(init)
      clock.advance(200)
      expect([init, heard, drawn]).toEqual([init, [], []])
    }
  })

  it('never counts a mouse wheel: a notch is a hundred px or more at once, or in lines', () => {
    for (const init of [{ deltaY: -120 }, { deltaY: -180 }, { deltaY: -3, deltaMode: 1 }, { deltaY: -1, deltaMode: 2 }]) {
      const { heard, drawn, wheel } = watched()
      for (let i = 0; i < 10; i++) wheel(init)
      expect([init, heard, drawn]).toEqual([init, [], []])
    }
  })

  it('never counts a notch however the page is scaled: zoomed in, it is fewer px', () => {
    // Of 120 px, as on Linux, or 100, as on Windows: the last, multiplied back, is a hair under 100.
    const scale = window.devicePixelRatio
    try {
      for (const [zoom, notch] of [[1.25, 96], [2, 60], [3, 40], [0.5, 240], [3, 100 / 3], [2, 50], [2, 100], [Math.fround(1.1), Math.fround(100 / 1.1)]] as const) {
        Object.defineProperty(window, 'devicePixelRatio', { value: zoom, configurable: true })
        const { heard, drawn, wheel } = watched()
        for (let i = 0; i < 10; i++) wheel({ deltaY: -notch })
        expect([zoom, heard, drawn]).toEqual([zoom, [], []])
      }
    } finally {
      Object.defineProperty(window, 'devicePixelRatio', { value: scale, configurable: true })
    }
  })

  it('counts a quick trackpad run on a dense screen, whose first step is large but no notch', () => {
    const scale = window.devicePixelRatio
    try {
      for (const [dense, first] of [[2, 49.5], [2, 52], [2, 75], [3, 33], [3, 45]] as const) {
        Object.defineProperty(window, 'devicePixelRatio', { value: dense, configurable: true })
        const { heard, wheel } = watched()
        for (const dy of [first, first + 7, first + 15]) wheel({ deltaY: -dy })
        wheel({ deltaY: -30 })
        expect([dense, first, heard]).toEqual([dense, first, ['pull']])
      }
    } finally {
      Object.defineProperty(window, 'devicePixelRatio', { value: scale, configurable: true })
    }
  })

  it('counts a trackpad run whose first step is of no px at all', () => {
    const { heard, wheel, steps } = watched()
    wheel({ deltaY: 0 })
    steps(12, -10)
    expect(heard).toEqual(['pull'])
  })

  it('takes a step of a notch’s size with some sideways to it for a trackpad’s', () => {
    const scale = window.devicePixelRatio
    try {
      Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true })
      const { heard, wheel } = watched()
      for (let i = 0; i < 3; i++) wheel({ deltaX: 1, deltaY: -50 })
      expect(heard).toEqual(['pull'])
    } finally {
      Object.defineProperty(window, 'devicePixelRatio', { value: scale, configurable: true })
    }
  })

  it('leaves a run something inside uses for itself', () => {
    const { row, heard, drawn, steps } = watched()
    row.addEventListener('wheel', e => e.preventDefault())
    steps(30, -10)
    expect([heard, drawn]).toEqual([[], []])
  })

  it('leaves a run over something inside that can still scroll up itself', () => {
    const { row, heard, steps, clock } = watched()
    row.style.overflowY = 'auto'
    Object.defineProperties(row, { scrollHeight: { value: 500 }, clientHeight: { value: 100 } })
    row.scrollTop = 50
    steps(30, -10)
    expect(heard).toEqual([])
    clock.advance(200)
    row.scrollTop = 0
    steps(12, -10)
    expect(heard).toEqual(['pull'])
  })

  it('counts nothing while it is not ready, nor a run begun then', () => {
    let ready = false
    const { heard, steps, clock } = watched(() => ready)
    steps(5, -10)
    ready = true
    steps(30, -10)
    expect(heard).toEqual([])
    clock.advance(200)
    steps(5, -10)
    ready = false
    steps(30, -10)
    expect(heard).toEqual(['cancel'])
  })

  it('lets go when the window loses the keyboard, and when it is stopped, and hears nothing after', () => {
    const { heard, steps, stop, clock } = watched()
    steps(5, -10)
    dispatchEvent(new Event('blur'))
    expect(heard).toEqual(['cancel'])
    clock.advance(200)
    steps(5, -10)
    stop()
    expect(heard).toEqual(['cancel', 'cancel'])
    steps(30, -10)
    expect(heard).toEqual(['cancel', 'cancel'])
  })
})

describe('watchPulls, between runs', () => {
  it('lets go as the page is hidden', () => {
    const { heard, steps } = watched()
    steps(5, -10)
    const seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    seen.mockRestore()
    expect(heard).toEqual(['cancel'])
  })

  it('leaves no timer when stopped before the pause', () => {
    const { heard, steps, stop, clock } = watched()
    steps(5, -10)
    stop()
    clock.advance(1000)
    expect(heard).toEqual(['cancel'])
  })

  it('counts the first pull after the window was left with nothing under way', () => {
    const { heard, steps } = watched()
    dispatchEvent(new Event('blur'))
    steps(12, -10)
    expect(heard).toEqual(['pull'])
  })

  it('can be stopped from inside any of its handlers, and hears nothing after', () => {
    for (const from of ['move', 'pull', 'cancel']) {
      const list = document.createElement('div')
      document.body.append(list)
      const clock = fakeClock()
      const heard: string[] = []
      const hear = (what: string) => {
        heard.push(what)
        if (what === from) stop()
      }
      const stop = watchPulls(list, { onMove: () => hear('move'), onPull: () => hear('pull'), onCancel: () => hear('cancel') }, { clock })
      const steps = (n: number) => {
        for (let i = 0; i < n; i++) list.dispatchEvent(new WheelEvent('wheel', { deltaY: -40 }))
      }
      steps(from === 'pull' ? 3 : 1)
      clock.advance(200)
      const ends = { move: ['move', 'cancel'], pull: ['move', 'move', 'move', 'pull'], cancel: ['move', 'cancel'] }[from]
      expect(heard).toEqual(ends)
      steps(3)
      clock.advance(200)
      expect(heard).toEqual(ends)
    }
  })
})

describe('watchPulls, on a touch screen', () => {
  it('is let go when the system takes the touch, however far it went', () => {
    const { heard, touch } = watched()
    touch('touchstart', [[50, 100]])
    touch('touchmove', [[50, 300]])
    touch('touchcancel', [])
    expect(heard).toEqual(['cancel'])
  })

  it('is let go by a wheel, which adds nothing to it', () => {
    const { heard, touch, wheel, steps, clock } = watched()
    touch('touchstart', [[50, 100]])
    touch('touchmove', [[50, 210]])
    wheel({ deltaY: -120 })
    touch('touchmove', [[50, 300]])
    touch('touchend', [])
    // Still the wheel's run.
    steps(12, -10)
    clock.advance(200)
    expect(heard).toEqual(['cancel'])
  })

  it('lets go of a trackpad’s pull under way, and begins its own', () => {
    const { heard, steps, touch } = watched()
    steps(5, -10)
    touch('touchstart', [[50, 100]])
    expect(heard).toEqual(['cancel'])
    touch('touchmove', [[50, 300]])
    touch('touchend', [])
    expect(heard).toEqual(['cancel', 'pull'])
  })

  it('leaves the next pull able to count though the refresh threw', () => {
    const list = document.createElement('div')
    document.body.append(list)
    let pulls = 0
    stops.push(watchPulls(list, { onMove: () => {}, onCancel: () => {}, onPull: () => { pulls++; throw new Error('offline') } }, { clock: fakeClock() }))
    const errors: string[] = []
    const caught = (event: ErrorEvent) => (event.preventDefault(), void errors.push(event.message))
    addEventListener('error', caught)
    stops.push(() => removeEventListener('error', caught))
    const touch = (type: string, touches: unknown[]) => list.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { touches }))
    touch('touchstart', [{ clientX: 50, clientY: 100 }])
    touch('touchmove', [{ clientX: 50, clientY: 300 }])
    touch('touchend', [])
    for (let i = 0; i < 12; i++) list.dispatchEvent(new WheelEvent('wheel', { deltaY: -10 }))
    expect([pulls, errors.length]).toEqual([2, 2])
  })

  it('counts as the finger lifts, far enough down', () => {
    const { heard, touch } = watched()
    touch('touchstart', [[50, 100]])
    expect(touch('touchmove', [[52, 160]]).defaultPrevented).toBe(true)
    touch('touchmove', [[52, 100 + PULL_PX]])
    expect(heard).toEqual([])
    touch('touchend', [])
    expect(heard).toEqual(['pull'])
  })

  it('is let go by dragging back up, or by a second finger', () => {
    const back = watched()
    back.touch('touchstart', [[50, 100]])
    back.touch('touchmove', [[50, 260]])
    // Still far enough, but on its way back: it stays with the finger, and doesn't count.
    expect(back.touch('touchmove', [[50, 240]]).defaultPrevented).toBe(true)
    expect(back.drawn.at(-1)).toBeCloseTo(pullDrawn(140))
    back.touch('touchend', [])
    expect(back.heard).toEqual(['cancel'])
    // Above where it began, it is drawn no higher than it was.
    back.touch('touchstart', [[50, 100]])
    back.touch('touchmove', [[50, 260]])
    back.touch('touchmove', [[50, 60]])
    expect(back.drawn.at(-1)).toBe(0)
    back.touch('touchend', [])
    expect(back.heard).toEqual(['cancel', 'cancel'])
    const two = watched()
    two.touch('touchstart', [[50, 100]])
    two.touch('touchmove', [[50, 260]])
    two.touch('touchstart', [[50, 260], [90, 260]])
    two.touch('touchend', [])
    expect(two.heard).toEqual(['cancel'])
  })

  it('leaves a touch on something inside that can still scroll up itself', () => {
    const { row, heard, touch } = watched()
    row.style.overflowY = 'auto'
    Object.defineProperties(row, { scrollHeight: { value: 500 }, clientHeight: { value: 100 } })
    row.scrollTop = 50
    touch('touchstart', [[50, 100]])
    expect(touch('touchmove', [[50, 300]]).defaultPrevented).toBe(false)
    touch('touchend', [])
    expect(heard).toEqual([])
  })

  it('leaves a touch on something inside that is dragged up and down itself', () => {
    for (const [action, counts] of [['none', false], ['pan-x', false], ['pan-x pinch-zoom', false], ['pinch-zoom', false], ['pan-down', false], ['pan-left pan-down', false], ['', true], ['auto', true], ['pan-up', true], ['pan-right pan-up', true], ['pan-y', true], ['pan-y pinch-zoom', true], ['pan-x pan-y', true], ['manipulation', true]] as const) {
      const { row, heard, touch } = watched()
      row.style.touchAction = action
      touch('touchstart', [[50, 100]])
      expect(touch('touchmove', [[50, 300]]).defaultPrevented).toBe(counts)
      touch('touchend', [])
      expect([action, heard]).toEqual([action, counts ? ['pull'] : []])
    }
  })

  it('is let go as the finger lifts off a row that was taken away under it', () => {
    const { list, row, heard, touch } = watched()
    touch('touchstart', [[50, 100]])
    touch('touchmove', [[50, 300]])
    row.remove()
    touch('touchend', [])
    expect(heard).toEqual(['cancel'])
    touch('touchstart', [[50, 100]], list)
    touch('touchmove', [[50, 300]], list)
    touch('touchend', [], list)
    expect(heard).toEqual(['cancel', 'pull'])
  })

  it('is let go as the system takes a touch whose row was taken away under it', () => {
    const { row, heard, touch } = watched()
    touch('touchstart', [[50, 100]])
    touch('touchmove', [[50, 300]])
    row.remove()
    touch('touchcancel', [])
    expect(heard).toEqual(['cancel'])
  })

  it('leaves a touch whose moves something inside uses for itself', () => {
    const { row, heard, drawn, touch } = watched()
    row.addEventListener('touchmove', e => e.preventDefault())
    touch('touchstart', [[50, 100]])
    touch('touchmove', [[50, 200]])
    touch('touchmove', [[50, 300]])
    touch('touchend', [])
    expect([heard, drawn]).toEqual([[], []])
  })

  it('leaves two fingers moved down together', () => {
    const { heard, drawn, touch } = watched()
    touch('touchstart', [[50, 100], [90, 100]])
    touch('touchmove', [[50, 300], [90, 300]])
    touch('touchend', [])
    expect([heard, drawn]).toEqual([[], []])
  })

  it('is not let go by the pause of a wheel’s run before it', () => {
    const { heard, steps, touch, clock } = watched()
    steps(1, 10)
    touch('touchstart', [[50, 100]])
    touch('touchmove', [[50, 300]])
    clock.advance(200)
    expect(heard).toEqual([])
    touch('touchend', [])
    expect(heard).toEqual(['pull'])
  })

  it('leaves a drag up, a sideways one, and one begun further down', () => {
    for (const [x, y, top] of [[50, 20, 0], [200, 130, 0], [50, 300, 40]] as const) {
      const { list, heard, touch } = watched()
      list.scrollTop = top
      touch('touchstart', [[50, 100]])
      expect(touch('touchmove', [[x, y]]).defaultPrevented).toBe(false)
      list.scrollTop = 0
      touch('touchmove', [[50, 400]])
      touch('touchend', [])
      expect(heard).toEqual([])
    }
  })
})

describe('pullDrawn', () => {
  it('moves less the further the pull goes: held at the threshold, and never past the most', () => {
    expect(pullDrawn(0)).toBe(0)
    expect(pullDrawn(PULL_PX)).toBeCloseTo(PULL_HELD)
    expect(pullDrawn(40)).toBeGreaterThan(pullDrawn(80) - pullDrawn(40))
    expect(pullDrawn(10_000)).toBeLessThanOrEqual(PULL_MOST)
  })
})
