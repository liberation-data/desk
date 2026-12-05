// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { createDesk, watchSwipes } from '../../src/core/index.js'
import type { AppGesture } from '../../src/core/index.js'
import { createMemoryHost } from '../../src/host/index.js'
import { DeskProvider, Desktop } from '../../src/react/index.js'
import { seeded } from '../seeded.js'

afterEach(cleanup)

const flush = () => act(() => Promise.resolve())

/** A clock a test moves by hand. */
function fakeClock() {
  let now = 0
  let timers: { at: number; run: () => void; live: boolean }[] = []
  return {
    now: () => now,
    later(run: () => void, ms: number) {
      const t = { at: now + ms, run, live: true }
      timers.push(t)
      return () => void (t.live = false)
    },
    advance(ms: number) {
      now += ms
      for (const t of timers.filter(t => t.live && t.at <= now)) (t.live = false), t.run()
      timers = timers.filter(t => t.live)
    },
  }
}

const wheel = (target: Element, init: WheelEventInit) => {
  const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}

function watched() {
  const root = document.createElement('div')
  const background = document.createElement('div')
  const win = document.createElement('div')
  win.setAttribute('data-desk-window', 'notes')
  const inWin = document.createElement('p')
  win.append(inWin)
  root.append(background, win)
  document.body.append(root)
  const sent: AppGesture[] = []
  const clock = fakeClock()
  const stop = watchSwipes(root, g => sent.push(g), { clock })
  return { root, background, inWin, sent, clock, stop, phases: () => sent.map(g => g.phase) }
}

describe('watchSwipes', () => {
  it('passes on a sideways run on the background as begin, moves and end, with the totals', () => {
    const { background, sent, clock, phases } = watched()
    for (let i = 0; i < 5; i++) {
      // Taken from the browser, so it is not also back or forward.
      expect(wheel(background, { deltaX: 10, deltaY: 1 }).defaultPrevented).toBe(true)
      clock.advance(16)
    }
    expect(phases()).toEqual(['begin', 'move', 'move', 'move', 'move', 'move'])
    expect(sent.at(-1)!.delta).toBe(50)
    clock.advance(200)
    const end = sent.at(-1)!
    expect(end).toMatchObject({ phase: 'end', delta: 50 })
    // 10 px a 16 ms frame: 625 px a second.
    expect(end.velocity).toBeCloseTo(625, 0)
  })

  it('leaves a run that starts in a window to the window', () => {
    const { inWin, sent, clock } = watched()
    const event = wheel(inWin, { deltaX: 30 })
    wheel(inWin, { deltaX: 30 })
    clock.advance(200)
    expect(sent).toEqual([])
    expect(event.defaultPrevented).toBe(false)
  })

  it('leaves a run that goes up and down first to scrolling, until it pauses', () => {
    const { background, sent, clock, phases } = watched()
    wheel(background, { deltaY: 20 })
    wheel(background, { deltaX: 40 })
    clock.advance(200)
    expect(sent).toEqual([])
    wheel(background, { deltaX: 40 })
    expect(phases()).toEqual(['begin', 'move'])
  })

  it('takes lines and pages as pixels, and leaves shift and ctrl wheels alone', () => {
    const { background, sent, clock } = watched()
    wheel(background, { deltaX: 3, deltaMode: 1 })
    expect(sent.at(-1)).toMatchObject({ phase: 'move', delta: 120 })
    clock.advance(200)
    sent.length = 0
    wheel(background, { deltaX: 40, shiftKey: true })
    wheel(background, { deltaX: 40, ctrlKey: true })
    clock.advance(200)
    expect(sent).toEqual([])
  })

  it('cancels a swipe the window loses mid-way, and one under way when stopped', () => {
    const { background, sent, stop, phases } = watched()
    wheel(background, { deltaX: 20 })
    window.dispatchEvent(new Event('blur'))
    expect(phases()).toEqual(['begin', 'move', 'cancel'])
    wheel(background, { deltaX: 20 })
    stop()
    expect(sent.at(-1)!.phase).toBe('cancel')
  })

  it('takes a page as the width, cancels when the page is hidden, and hears nothing once stopped', () => {
    const { root, background, sent, stop, phases } = watched()
    Object.defineProperty(root, 'clientWidth', { value: 800 })
    wheel(background, { deltaX: 0.5, deltaMode: 2 })
    expect(sent.at(-1)).toMatchObject({ phase: 'move', delta: 400 })
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    delete (document as { visibilityState?: unknown }).visibilityState
    expect(phases()).toEqual(['begin', 'move', 'cancel'])
    stop()
    sent.length = 0
    expect(wheel(background, { deltaX: 40 }).defaultPrevented).toBe(false)
    expect(sent).toEqual([])
  })

  it('passes no move after a begin that stops it', () => {
    const root = document.createElement('div')
    document.body.append(root)
    const sent: AppGesture[] = []
    const stop = watchSwipes(root, g => (sent.push(g), g.phase === 'begin' && stop()), { clock: fakeClock() })
    expect(wheel(root, { deltaX: 30 }).defaultPrevented).toBe(false)
    expect(sent.map(g => g.phase)).toEqual(['begin', 'cancel'])
    root.remove()
  })

  it('leaves a run on the widget list to the list, between widgets too', () => {
    const { root, sent, clock } = watched()
    const list = document.createElement('div')
    list.className = 'desk-widget-list'
    root.append(list)
    wheel(list, { deltaX: 30 })
    wheel(list, { deltaX: 30 })
    clock.advance(200)
    expect(sent).toEqual([])
  })
})

describe('a hosted desktop', () => {
  function mount(hosted: boolean) {
    const heard: AppGesture[] = []
    const host = createMemoryHost({ gesture: (_, g) => heard.push(g) })
    const bridge = host.connect({ id: 'notes', origin: 'http://127.0.0.1:1' })
    const desk = createDesk()
    const view = render(
      <DeskProvider desk={desk} host={hosted ? bridge : null}>
        <Desktop renderWindow={() => <p>inside</p>} title={() => 'Notes'} />
      </DeskProvider>,
    )
    return { heard, desk, view }
  }

  it('forwards a swipe on its background to the host', async () => {
    const { heard, view } = mount(true)
    await flush()
    wheel(view.container.querySelector('.desk-stage')!, { deltaX: 30 })
    expect(heard.map(g => g.phase)).toEqual(['begin', 'move'])
  })

  it('puts back a swipe under way when it goes', async () => {
    const { heard, view } = mount(true)
    await flush()
    wheel(view.container.querySelector('.desk-stage')!, { deltaX: 30 })
    view.unmount()
    expect(heard.map(g => g.phase)).toEqual(['begin', 'move', 'cancel'])
  })

  it('watches once under StrictMode, and puts back a swipe once whichever goes first, the desktop or the connection', async () => {
    const heard: AppGesture[] = []
    const host = createMemoryHost({ gesture: (_, g) => heard.push(g) })
    const bridge = host.connect({ id: 'notes', origin: 'http://127.0.0.1:1' })
    const tree = (desktop: boolean, themeFromHost: boolean) => (
      <StrictMode>
        <DeskProvider desk={createDesk()} host={bridge} app={{ name: 'Notes', themeFromHost }}>
          {desktop && <Desktop renderWindow={() => <p>inside</p>} title={() => 'Notes'} />}
        </DeskProvider>
      </StrictMode>
    )
    const view = render(tree(true, true))
    await flush()
    const stage = () => view.container.querySelector('.desk-stage')!
    wheel(stage(), { deltaX: 30 })
    expect(heard.map(g => g.phase)).toEqual(['begin', 'move'])
    // The desktop goes, the connection stays.
    view.rerender(tree(false, true))
    expect(heard.map(g => g.phase)).toEqual(['begin', 'move', 'cancel'])
    view.rerender(tree(true, true))
    await flush()
    heard.length = 0
    wheel(stage(), { deltaX: 30 })
    // The connection goes and another comes, the desktop stays: the next swipe goes on the new one.
    view.rerender(tree(true, false))
    await flush()
    expect(heard.map(g => g.phase)).toEqual(['begin', 'move', 'cancel'])
    heard.length = 0
    wheel(stage(), { deltaX: 30 })
    expect(heard.map(g => g.phase)).toEqual(['begin', 'move'])
  })

  it('keeps a swipe inside a window', async () => {
    const { heard, desk, view } = mount(true)
    await flush()
    act(() => desk.open('notes'))
    wheel(view.getByText('inside'), { deltaX: 30 })
    expect(heard).toEqual([])
  })

  it('never forwards unhosted', async () => {
    const { heard, view } = mount(false)
    await flush()
    const event = wheel(view.container.querySelector('.desk-stage')!, { deltaX: 30 })
    expect(heard).toEqual([])
    expect(event.defaultPrevented).toBe(false)
  })
})

describe('watchSwipes, driven at random', () => {
  const END_MS = 120

  function drive(seed: number, steps: number) {
    const random = seeded(seed)
    const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)]!
    const root = document.createElement('div')
    const background = document.createElement('div')
    const win = document.createElement('div')
    win.setAttribute('data-desk-window', 'notes')
    const inWin = document.createElement('p')
    win.append(inWin)
    const list = document.createElement('div')
    list.className = 'desk-widget-list'
    const widget = document.createElement('div')
    list.append(widget)
    root.append(background, win, list)
    document.body.append(root)
    const targets = [
      { el: root, bg: true },
      { el: background, bg: true },
      { el: win, bg: false },
      { el: inWin, bg: false },
      { el: list, bg: false },
      { el: widget, bg: false },
    ]

    let now = 0
    let timers: { at: number; run: () => void; live: boolean }[] = []
    const clock = {
      now: () => now,
      later(run: () => void, ms: number) {
        const timer = { at: now + ms, run, live: true }
        timers.push(timer)
        return () => void (timer.live = false)
      },
    }
    const log: string[] = []
    const fail = (what: string) => expect.fail(`seed ${seed}: ${what}\n${log.join('\n')}`)
    const sent: AppGesture[] = []
    let stopped = false
    let stopInSend = false
    const stop = watchSwipes(
      root,
      g => {
        log.push(`  -> ${g.phase} ${g.delta}${g.velocity === undefined ? '' : ` @${g.velocity}`}`)
        if (stopped) fail(`${g.phase} after stop`)
        sent.push(g)
        if (stopInSend) (stopInSend = false), halt()
      },
      { clock },
    )
    const halt = () => {
      log.push('stop')
      stop()
      stopped = true
    }

    // The model: a run of unmodified wheels with no pause as long as END_MS, broken by blur, a hidden page or stop.
    let run: { bg: boolean; x: number; y: number; kind: 'deciding' | 'swiping' | 'scrolling'; last: number } | null = null
    const expectOut = (expected: { phase: AppGesture['phase']; delta: number }[], what: string) => {
      const got = sent.splice(0).map(g => ({ phase: g.phase, delta: g.delta }))
      if (JSON.stringify(got) !== JSON.stringify(expected)) fail(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`)
    }
    const closeRun = (phase: 'end' | 'cancel') => {
      const expected = run?.kind === 'swiping' ? [{ phase, delta: run.x }] : []
      const velocity = sent.find(g => g.phase === 'end')?.velocity
      expectOut(expected, phase)
      if (phase === 'end' && expected.length && !Number.isFinite(velocity)) fail(`end velocity ${velocity}`)
      run = null
    }
    const advance = (ms: number) => {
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
      if (run && !stopped && now - run.last >= END_MS) closeRun('end')
      expectOut([], 'a pause with no run open')
    }
    const page = (mode: number, horizontal: boolean) => (mode === 2 ? (horizontal ? innerWidth : innerHeight) : mode === 1 ? 40 : 1)

    for (let step = 0; step < steps && !stopped; step++) {
      const roll = random()
      if (roll < 0.7) {
        const target = pick(targets)
        const mode = pick([0, 0, 0, 0, 1, 2])
        const scale = mode === 0 ? 40 : mode === 1 ? 2 : 0.2
        const dx = random() < 0.2 ? 0 : (random() - 0.5) * scale
        const dy = random() < 0.4 ? 0 : (random() - 0.5) * scale
        const shiftKey = random() < 0.08
        const ctrlKey = random() < 0.08
        stopInSend = random() < 0.02
        log.push(`wheel ${dx},${dy} mode ${mode} on ${target.el === root ? 'root' : target.el.className || target.el.tagName}${shiftKey ? ' shift' : ''}${ctrlKey ? ' ctrl' : ''}`)
        const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: dx, deltaY: dy, deltaMode: mode, shiftKey, ctrlKey })
        target.el.dispatchEvent(event)
        const wasStopInSend = !stopInSend
        stopInSend = false
        const expected: { phase: AppGesture['phase']; delta: number }[] = []
        if (!shiftKey && !ctrlKey) {
          run ??= { bg: target.bg, x: 0, y: 0, kind: target.bg ? 'deciding' : 'scrolling', last: now }
          run.last = now
          if (run.kind !== 'scrolling') {
            run.x += dx * page(mode, true)
            run.y += dy * page(mode, false)
            if (run.kind === 'deciding' && Math.abs(run.x) + Math.abs(run.y) >= 6) {
              run.kind = Math.abs(run.x) <= 1.5 * Math.abs(run.y) ? 'scrolling' : 'swiping'
              if (run.kind === 'swiping') expected.push({ phase: 'begin', delta: 0 })
            }
            if (run.kind === 'swiping') expected.push({ phase: 'move', delta: run.x })
          }
        }
        if (wasStopInSend && stopped) {
          // Stopped from inside the first send: that send, then the cancel, then nothing.
          const first = expected[0]
          const cancel = run?.kind === 'swiping' ? [{ phase: 'cancel' as const, delta: run.x }] : []
          expected.splice(0, expected.length, ...(first ? [first] : []), ...cancel)
          run = null
        }
        // Taken from the browser only when a move of it is passed on.
        if (event.defaultPrevented !== expected.some(g => g.phase === 'move')) fail(`defaultPrevented ${event.defaultPrevented}`)
        expectOut(expected, 'wheel')
      } else if (roll < 0.9) {
        const ms = pick([0, 1, 8, 16, 16, 60, END_MS - 1, END_MS, END_MS + 1, 400])
        log.push(`wait ${ms}`)
        advance(ms)
      } else if (roll < 0.95) {
        log.push('blur')
        window.dispatchEvent(new Event('blur'))
        closeRun('cancel')
      } else if (roll < 0.985) {
        const hidden = random() < 0.5
        log.push(hidden ? 'hidden' : 'visible')
        Object.defineProperty(document, 'visibilityState', { value: hidden ? 'hidden' : 'visible', configurable: true })
        document.dispatchEvent(new Event('visibilitychange'))
        delete (document as { visibilityState?: unknown }).visibilityState
        if (hidden) closeRun('cancel')
        else expectOut([], 'visible')
      } else {
        halt()
        closeRun('cancel')
      }
    }
    if (!stopped) {
      halt()
      closeRun('cancel')
    }
    if (timers.some(t => t.live)) fail('a timer left after stop')
    // Nothing is heard once stopped, and nothing is taken from the browser.
    const after = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 40 })
    background.dispatchEvent(after)
    window.dispatchEvent(new Event('blur'))
    advance(1000)
    if (after.defaultPrevented || sent.length) fail('heard after stop')
    root.remove()
  }

  it('keeps every swipe whole and nothing after stop, over many random sequences', () => {
    for (let seed = 1; seed <= 2000; seed++) drive(seed, 120)
  })
})
