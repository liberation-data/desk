// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { createDesk, isAppGesture, watchSwipes } from '../../src/core/index.js'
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

/** A wheel step, with Alt held unless `init` says otherwise: a swipe needs it (#192). */
const wheel = (target: Element, init: WheelEventInit) => {
  const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, altKey: true, ...init })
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
  it('leaves a plain two-finger swipe, without Alt, to the page: its scrolling and the browser\'s back and forward (#192)', () => {
    const { background, sent, clock } = watched()
    for (let i = 0; i < 5; i++) {
      expect(wheel(background, { deltaX: 10, altKey: false }).defaultPrevented).toBe(false)
      clock.advance(16)
    }
    clock.advance(200)
    expect(sent).toEqual([])
  })

  it('leaves a run begun without Alt to the page until it pauses, Alt pressed mid-way or not (#192)', () => {
    const { background, sent, clock, phases } = watched()
    wheel(background, { deltaX: 10, altKey: false })
    clock.advance(16)
    for (let i = 0; i < 3; i++) {
      expect(wheel(background, { deltaX: 10 }).defaultPrevented).toBe(false)
      clock.advance(16)
    }
    clock.advance(200)
    expect(sent).toEqual([])
    // After the pause, a run begun with Alt is a swipe.
    wheel(background, { deltaX: 10 })
    clock.advance(200)
    expect(phases()).toEqual(['begin', 'move', 'end'])
  })

  it('marks each swipe\'s begin as begun with Alt, and keeps a swipe going when Alt is let go, as a Mac\'s momentum comes (#192)', () => {
    const { background, sent, clock, phases } = watched()
    wheel(background, { deltaX: 10 })
    clock.advance(16)
    expect(sent[0]).toEqual({ type: 'swipe', phase: 'begin', delta: 0, alt: true })
    for (let i = 0; i < 3; i++) {
      expect(wheel(background, { deltaX: 10, altKey: false }).defaultPrevented).toBe(true)
      clock.advance(16)
    }
    clock.advance(200)
    expect(phases()).toEqual(['begin', 'move', 'move', 'move', 'move', 'end'])
  })

  it('passes on a sideways run on the background as begin, moves and end, with the totals', () => {
    const { background, sent, clock, phases } = watched()
    for (let i = 0; i < 5; i++) {
      // Taken from the browser, so it is not also back or forward.
      expect(wheel(background, { deltaX: 10, deltaY: 1 }).defaultPrevented).toBe(true)
      clock.advance(16)
    }
    expect(phases()).toEqual(['begin', 'move', 'move', 'move', 'move', 'move'])
    expect(sent.at(-1)).toMatchObject({ delta: 50 })
    clock.advance(200)
    const end = sent.at(-1)!
    expect(end).toMatchObject({ phase: 'end', delta: 50 })
    // 10 px a 16 ms frame: 625 px a second.
    expect(end.velocity).toBeCloseTo(625, 0)
  })

  it('takes the background from isBackground, and ends after endAfterMs', () => {
    const root = document.createElement('div')
    const own = document.createElement('div')
    const other = document.createElement('div')
    root.append(own, other)
    document.body.append(root)
    const sent: AppGesture[] = []
    const clock = fakeClock()
    const stop = watchSwipes(root, g => sent.push(g), { clock, isBackground: t => t === own, endAfterMs: 500 })
    wheel(other, { deltaX: 30 })
    clock.advance(600)
    expect(sent).toEqual([])
    wheel(own, { deltaX: 30 })
    clock.advance(400)
    expect(sent.map(g => g.phase)).toEqual(['begin', 'move'])
    clock.advance(100)
    expect(sent.at(-1)).toMatchObject({ phase: 'end', delta: 30 })
    stop()
  })

  it('leaves a run that starts in a window to the window', () => {
    const { inWin, sent, clock } = watched()
    const event = wheel(inWin, { deltaX: 30 })
    wheel(inWin, { deltaX: 30 })
    clock.advance(200)
    expect(sent).toEqual([])
    expect(event.defaultPrevented).toBe(false)
  })

  it('leaves a run that starts on a window’s edges, beside it, to the window (desk#591)', () => {
    const { root, sent, clock } = watched()
    const edges = document.createElement('div')
    edges.className = 'desk-window-edges'
    const edge = document.createElement('div')
    edges.append(edge)
    root.append(edges)
    wheel(edge, { deltaX: 30 })
    wheel(edge, { deltaX: 30 })
    clock.advance(200)
    expect(sent).toEqual([])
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

  it('takes lines and pages as pixels, and leaves shift wheels alone', () => {
    const { background, sent, clock } = watched()
    wheel(background, { deltaX: 3, deltaMode: 1 })
    expect(sent.at(-1)).toMatchObject({ phase: 'move', delta: 120 })
    clock.advance(200)
    sent.length = 0
    wheel(background, { deltaX: 40, shiftKey: true })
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

/** A canvas on the background that pans and zooms on the wheel, using each step until it has panned [edge] px. */
function canvasOn(root: Element, edge = Infinity) {
  const canvas = document.createElement('div')
  const pan = { x: 0, zoom: 1 }
  canvas.addEventListener('wheel', event => {
    if (event.ctrlKey) pan.zoom *= Math.exp(-event.deltaY / 100)
    else if (Math.abs(pan.x) >= edge) return
    else pan.x += event.deltaX
    event.preventDefault()
  })
  root.append(canvas)
  return { canvas, pan }
}

/** A sideways scroller on the background, [room] px wider inside than out, scrolled to [at]. */
function scrollerOn(root: Element, room: number, at: number, direction = 'ltr') {
  const scroller = document.createElement('div')
  scroller.style.overflowX = 'auto'
  scroller.style.direction = direction
  Object.defineProperty(scroller, 'clientWidth', { value: 200 })
  Object.defineProperty(scroller, 'scrollWidth', { value: 200 + room })
  Object.defineProperty(scroller, 'scrollLeft', { value: at })
  const inside = document.createElement('span')
  scroller.append(inside)
  root.append(scroller)
  return inside
}

describe('a wheel something on the background has used (#281)', () => {
  it('starts no swipe on a canvas that pans on it, Alt held or not, until the pause', () => {
    const { root, sent, clock } = watched()
    const { canvas, pan } = canvasOn(root)
    for (const altKey of [true, false]) {
      for (let i = 0; i < 5; i++) wheel(canvas, { deltaX: -40, altKey }), clock.advance(16)
      clock.advance(200)
    }
    expect(sent).toEqual([])
    expect(pan.x).toBe(-400)
  })

  it('starts none when the canvas reaches its edge mid-way: the run stays the page\'s until it pauses', () => {
    const { root, sent, clock, phases } = watched()
    const { canvas, pan } = canvasOn(root, 80)
    for (let i = 0; i < 6; i++) wheel(canvas, { deltaX: -40 }), clock.advance(16)
    clock.advance(200)
    expect(pan.x).toBe(-80)
    expect(sent).toEqual([])
    // At its edge the canvas uses no more: a run begun there, nothing under it able to use it, is a swipe.
    wheel(canvas, { deltaX: -40 })
    clock.advance(200)
    expect(phases()).toEqual(['begin', 'move', 'end'])
  })

  it('starts no swipe on one used only after the first step, before it was decided', () => {
    const { background, sent, clock } = watched()
    let steps = 0
    background.addEventListener('wheel', event => void (++steps === 2 && event.preventDefault()))
    wheel(background, { deltaX: 2 })
    wheel(background, { deltaX: 2 })
    wheel(background, { deltaX: 40 })
    clock.advance(200)
    expect(sent).toEqual([])
  })

  it('opens no pinch on a canvas that zooms on it, and leaves the zoom to the canvas', () => {
    const { root, sent, clock } = watched()
    const { canvas, pan } = canvasOn(root)
    for (let i = 0; i < 5; i++) {
      // The canvas's own: not taken from it, and not the page's zoom only because the canvas said so.
      expect(wheel(canvas, { deltaY: 20, ctrlKey: true, altKey: false }).defaultPrevented).toBe(true)
      clock.advance(16)
    }
    clock.advance(200)
    expect(sent).toEqual([])
    expect(pan.zoom).toBeLessThan(1)
  })

  it('leaves a sideways run to a scroller that can still go that way, and takes one at its end', () => {
    const { root, sent, clock, phases } = watched()
    const middle = scrollerOn(root, 300, 100)
    for (const deltaX of [-40, 40]) {
      expect(wheel(middle, { deltaX }).defaultPrevented).toBe(false)
      wheel(middle, { deltaX })
      clock.advance(200)
    }
    expect(sent).toEqual([])
    // At its left end, going left: nothing under it can use it.
    wheel(scrollerOn(root, 300, 0), { deltaX: -40 })
    clock.advance(200)
    expect(phases()).toEqual(['begin', 'move', 'end'])
  })

  it('counts a right-to-left scroller from its right edge', () => {
    const { root, sent, clock, phases } = watched()
    // At its start (scrollLeft 0, the right edge): it can still go left, and not right.
    const rtl = scrollerOn(root, 300, 0, 'rtl')
    wheel(rtl, { deltaX: -40 })
    clock.advance(200)
    expect(sent).toEqual([])
    wheel(rtl, { deltaX: 40 })
    clock.advance(200)
    expect(phases()).toEqual(['begin', 'move', 'end'])
  })

  it('takes a run at a scroller\'s end at a fractional zoom, where scrollLeft stops short of a whole px', () => {
    const { root, clock, phases } = watched()
    wheel(scrollerOn(root, 300, 299.6), { deltaX: 40 })
    clock.advance(200)
    expect(phases()).toEqual(['begin', 'move', 'end'])
  })

  it('takes a run over a scroller only a rounding px wider inside than out, with nowhere to scroll', () => {
    const { root, clock, phases } = watched()
    wheel(scrollerOn(root, 1, 0), { deltaX: 40 })
    clock.advance(200)
    expect(phases()).toEqual(['begin', 'move', 'end'])
  })

  it('counts no scroller that hides its overflow, nor the watched element or what is around it', () => {
    const { root, clock, phases } = watched()
    const hidden = scrollerOn(root, 300, 100)
    hidden.parentElement!.style.overflowX = 'hidden'
    wheel(hidden, { deltaX: 40 })
    clock.advance(200)
    // The watched element is the scroller's own: a swipe on it is the gesture's.
    const outer = document.createElement('div')
    outer.style.overflowX = 'auto'
    Object.defineProperty(outer, 'clientWidth', { value: 200 })
    Object.defineProperty(outer, 'scrollWidth', { value: 500 })
    Object.defineProperty(outer, 'scrollLeft', { value: 100 })
    root.before(outer)
    outer.append(root)
    Object.defineProperty(root, 'scrollWidth', { value: 500 })
    root.style.overflowX = 'auto'
    wheel(root.firstElementChild!, { deltaX: 40 })
    clock.advance(200)
    expect(phases()).toEqual(['begin', 'move', 'end', 'begin', 'move', 'end'])
  })

  it('keeps a swipe or a pinch already passed on when something under it starts using the wheel', () => {
    const { background, clock, phases } = watched()
    let steps = 0
    background.addEventListener('wheel', event => void (++steps > 1 && event.preventDefault()))
    for (let i = 0; i < 3; i++) wheel(background, { deltaX: 40 }), clock.advance(16)
    clock.advance(200)
    expect(phases()).toEqual(['begin', 'move', 'move', 'move', 'end'])
    steps = 0
    for (let i = 0; i < 3; i++) wheel(background, { deltaY: 20, ctrlKey: true, altKey: false }), clock.advance(16)
    clock.advance(200)
    expect(phases().slice(5)).toEqual(['begin', 'move', 'move', 'move', 'end'])
  })
})

describe('a pinch', () => {
  it('on the background is passed on as begin, moves with the total scale, and end with its speed', () => {
    const { background, sent, clock, phases } = watched()
    for (let i = 0; i < 4; i++) {
      // Chromium zooms by e^(-deltaY/100) a step: 10 a step is pinching in.
      expect(wheel(background, { deltaY: 10, ctrlKey: true }).defaultPrevented).toBe(true)
      clock.advance(16)
    }
    expect(phases()).toEqual(['begin', 'move', 'move', 'move', 'move'])
    expect(sent[0]).toEqual({ type: 'pinch', phase: 'begin', scale: 1 })
    expect(sent.at(-1)).toMatchObject({ type: 'pinch', scale: expect.closeTo(Math.exp(-0.4), 6) })
    clock.advance(200)
    const end = sent.at(-1)!
    expect(end).toMatchObject({ type: 'pinch', phase: 'end' })
    expect(end.velocity).toBeLessThan(0)
  })

  it('is passed on from when it first pinches in: a spread is only kept from zooming the page', () => {
    const { background, sent, clock } = watched()
    expect(wheel(background, { deltaY: -10, ctrlKey: true }).defaultPrevented).toBe(true)
    expect(sent).toEqual([])
    wheel(background, { deltaY: 15, ctrlKey: true })
    expect(sent.map(g => g.phase)).toEqual(['begin', 'move'])
    expect(sent[1]).toMatchObject({ scale: expect.closeTo(Math.exp(-0.05), 6) })
    clock.advance(200)
    sent.length = 0
    wheel(background, { deltaY: -10, ctrlKey: true })
    clock.advance(200)
    expect(sent).toEqual([])
  })

  it('keeps a pinch on the background from the page while a scroll or a window’s pinch runs, and a swipe the same way', () => {
    const { background, inWin, sent } = watched()
    wheel(background, { deltaY: 30 })
    expect(wheel(background, { deltaY: 10, ctrlKey: true }).defaultPrevented).toBe(true)
    expect(wheel(inWin, { deltaY: 10, ctrlKey: true }).defaultPrevented).toBe(false)
    expect(sent).toEqual([])
  })

  it('holds a pinch’s scale to a finite, positive range however far the wheel spins', () => {
    const { background, sent, clock } = watched()
    for (let i = 0; i < 2000; i++) wheel(background, { deltaY: 100, ctrlKey: true })
    clock.advance(200)
    expect(sent.every(g => isAppGesture(g))).toBe(true)
    expect(sent.at(-1)).toMatchObject({ phase: 'end', scale: 0.001 })
  })

  it('sends nothing more when stopped from inside a pinch’s end', () => {
    const root = document.createElement('div')
    document.body.append(root)
    const clock = fakeClock()
    const sent: AppGesture[] = []
    const stop = watchSwipes(root, g => (sent.push(g), g.phase === 'end' && stop()), { clock })
    wheel(root, { deltaY: 10, ctrlKey: true })
    clock.advance(200)
    expect(sent.map(g => g.phase)).toEqual(['begin', 'move', 'end'])
    root.remove()
  })

  it('with pinchBegins any, passes a pinch on from its first step either way', () => {
    const root = document.createElement('div')
    document.body.append(root)
    const sent: AppGesture[] = []
    const stop = watchSwipes(root, g => sent.push(g), { pinchBegins: 'any' })
    wheel(root, { deltaY: -10, ctrlKey: true })
    expect(sent.map(g => g.phase)).toEqual(['begin', 'move'])
    expect(sent[1]).toMatchObject({ scale: expect.closeTo(Math.exp(0.1), 6) })
    stop()
    root.remove()
  })

  it('takes a mouse’s ctrl+wheel notch as a pinch: one notch down is past open', () => {
    const { background, sent } = watched()
    wheel(background, { deltaY: 100, ctrlKey: true })
    expect(sent.at(-1)).toMatchObject({ type: 'pinch', scale: expect.closeTo(Math.exp(-1), 6) })
    wheel(background, { deltaY: 3, deltaMode: 1, ctrlKey: true })
    expect(sent.at(-1)).toMatchObject({ scale: expect.closeTo(Math.exp(-1 - 1.2), 6) })
  })

  it('in a window is the window’s', () => {
    const { inWin, sent, clock } = watched()
    const event = wheel(inWin, { deltaY: 10, ctrlKey: true })
    clock.advance(200)
    expect(sent).toEqual([])
    expect(event.defaultPrevented).toBe(false)
  })

  it('waits for a swipe to pause, and a swipe for a pinch', () => {
    const { background, sent, clock } = watched()
    wheel(background, { deltaX: 30 })
    // Waiting, but still not the page's zoom, nor, the other way, the browser's back and forward.
    expect(wheel(background, { deltaY: 10, ctrlKey: true }).defaultPrevented).toBe(true)
    expect(sent.every(g => g.type === 'swipe')).toBe(true)
    clock.advance(200)
    sent.length = 0
    wheel(background, { deltaY: 10, ctrlKey: true })
    expect(wheel(background, { deltaX: 30 }).defaultPrevented).toBe(true)
    expect(sent.every(g => g.type === 'pinch')).toBe(true)
  })
})

describe('a hosted desktop', () => {
  function mount(hosted: boolean, swipe = true) {
    const heard: AppGesture[] = []
    const host = createMemoryHost({ gesture: (_, g) => heard.push(g), swipe: () => swipe })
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

  it('puts back a pinch under way at its last scale when the desktop or the connection goes', async () => {
    for (const goes of ['desktop', 'connection'] as const) {
      const heard: AppGesture[] = []
      const host = createMemoryHost({ gesture: (_, g) => heard.push(g), swipe: () => true })
      const bridge = host.connect({ id: 'notes', origin: 'http://127.0.0.1:1' })
      // The connection goes when the app's terms change: a new one is made, as in the swipe's test below.
      const tree = (themeFromHost: boolean) => (
        <DeskProvider desk={createDesk()} host={bridge} app={{ name: 'Notes', themeFromHost }}>
          <Desktop renderWindow={() => <p>inside</p>} title={() => 'Notes'} />
        </DeskProvider>
      )
      const view = render(tree(true))
      await flush()
      wheel(view.container.querySelector('.desk-stage')!, { deltaY: 20, ctrlKey: true })
      if (goes === 'desktop') view.unmount()
      else {
        view.rerender(tree(false))
        await flush()
      }
      expect(heard.map(g => `${g.type} ${g.phase}`)).toEqual(['pinch begin', 'pinch move', 'pinch cancel'])
      expect(heard.at(-1)).toMatchObject({ scale: expect.closeTo(Math.exp(-0.2), 6) })
      view.unmount()
    }
  })

  it('watches once under StrictMode, and puts back a swipe once whichever goes first, the desktop or the connection', async () => {
    const heard: AppGesture[] = []
    const host = createMemoryHost({ gesture: (_, g) => heard.push(g), swipe: () => true })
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

  it('forwards a pinch with swipes off, one that drifts sideways and one after a refused swipe (#192)', async () => {
    const { heard, view } = mount(true, false)
    await flush()
    const stage = view.container.querySelector('.desk-stage')!
    // A pinch is told by its ctrl flag, never by its direction: sideways drift in it is still a pinch.
    wheel(stage, { deltaX: 25, deltaY: 2, ctrlKey: true })
    wheel(stage, { deltaX: 25, deltaY: 10, ctrlKey: true })
    expect(heard.map(g => `${g.type}:${g.phase}`)).toEqual(['pinch:begin', 'pinch:move', 'pinch:move'])
    window.dispatchEvent(new Event('blur'))
    heard.length = 0
    // Two fingers that move sideways first: the swipe is refused; the pinch after its pause still goes.
    wheel(stage, { deltaX: 30 })
    wheel(stage, { deltaY: 10, ctrlKey: true })
    expect(heard).toEqual([])
    await act(() => new Promise(resolve => setTimeout(resolve, 200)))
    wheel(stage, { deltaY: 10, ctrlKey: true })
    expect(heard.map(g => `${g.type}:${g.phase}`)).toEqual(['pinch:begin', 'pinch:move'])
  })

  it('forwards a pinch on its background, and keeps one in a window', async () => {
    const { heard, desk, view } = mount(true)
    await flush()
    wheel(view.container.querySelector('.desk-stage')!, { deltaY: 10, ctrlKey: true })
    expect(heard.map(g => `${g.type}:${g.phase}`)).toEqual(['pinch:begin', 'pinch:move'])
    act(() => desk.open('notes'))
    heard.length = 0
    window.dispatchEvent(new Event('blur'))
    heard.length = 0
    wheel(view.getByText('inside'), { deltaY: 10, ctrlKey: true })
    expect(heard).toEqual([])
  })

  it('never forwards a pinch unhosted', async () => {
    const { heard, view } = mount(false)
    await flush()
    const event = wheel(view.container.querySelector('.desk-stage')!, { deltaY: 10, ctrlKey: true })
    expect(heard).toEqual([])
    expect(event.defaultPrevented).toBe(false)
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
        log.push(`  -> ${g.phase} ${g.type === 'swipe' ? g.delta : g.scale}${g.velocity === undefined ? '' : ` @${g.velocity}`}`)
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

    // The model: a run of plain wheels (a swipe only if begun with Alt), or of ctrl wheels (a pinch), with no pause as long as END_MS,
    // broken by blur, a hidden page or stop. A wheel of the other kind mid-run is left alone.
    type Out = { type: AppGesture['type']; phase: AppGesture['phase']; delta: number }
    let run: { x: number; y: number; scale: number; begun: boolean; kind: 'deciding' | 'swiping' | 'scrolling' | 'pinching' | 'elsewhere'; last: number } | null = null
    const isPinchRun = () => run?.kind === 'pinching' || run?.kind === 'elsewhere'
    const expectOut = (expected: Out[], what: string) => {
      const got = sent.splice(0).map(g => ({ type: g.type, phase: g.phase, delta: g.type === 'swipe' ? g.delta : g.scale }))
      if (JSON.stringify(got) !== JSON.stringify(expected)) fail(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`)
    }
    const closeRun = (phase: 'end' | 'cancel') => {
      const expected: Out[] = run?.kind === 'swiping' ? [{ type: 'swipe', phase, delta: run.x }] : run?.kind === 'pinching' && run.begun ? [{ type: 'pinch', phase, delta: run.scale }] : []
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
        const ctrlKey = random() < 0.2
        // Mostly with Alt, as a swipe needs: a run begun without it is the page's, Alt let go or pressed later or not (#192).
        const altKey = random() < 0.8
        stopInSend = random() < 0.02
        log.push(`wheel ${dx},${dy} mode ${mode} on ${target.el === root ? 'root' : target.el.className || target.el.tagName}${shiftKey ? ' shift' : ''}${ctrlKey ? ' ctrl' : ''}${altKey ? ' alt' : ''}`)
        const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: dx, deltaY: dy, deltaMode: mode, shiftKey, ctrlKey, altKey })
        target.el.dispatchEvent(event)
        const wasStopInSend = !stopInSend
        stopInSend = false
        const expected: Out[] = []
        let kept = false
        // A wheel of the other kind mid-run waits; on the background, whatever the run, it is still kept from the browser.
        if (!shiftKey && run && target.bg && ctrlKey !== isPinchRun()) kept = true
        if (ctrlKey && !shiftKey && (!run || isPinchRun())) {
          run ??= { x: 0, y: 0, scale: 1, begun: false, kind: target.bg ? 'pinching' : 'elsewhere', last: now }
          run.last = now
          if (run.kind === 'pinching') {
            kept = true
            run.scale *= Math.exp(-(dy * page(mode, false)) / 100)
            // Passed on from when it first pinches in.
            if (!run.begun && run.scale < 1) (run.begun = true), expected.push({ type: 'pinch', phase: 'begin', delta: 1 })
            if (run.begun) expected.push({ type: 'pinch', phase: 'move', delta: run.scale })
          }
        }
        if (!shiftKey && !ctrlKey && !isPinchRun()) {
          run ??= { x: 0, y: 0, scale: 1, begun: false, kind: target.bg && altKey ? 'deciding' : 'scrolling', last: now }
          run.last = now
          if (run.kind !== 'scrolling') {
            run.x += dx * page(mode, true)
            run.y += dy * page(mode, false)
            if (run.kind === 'deciding' && Math.abs(run.x) + Math.abs(run.y) >= 6) {
              run.kind = Math.abs(run.x) <= 1.5 * Math.abs(run.y) ? 'scrolling' : 'swiping'
              if (run.kind === 'swiping') expected.push({ type: 'swipe', phase: 'begin', delta: 0 })
            }
            if (run.kind === 'swiping') expected.push({ type: 'swipe', phase: 'move', delta: run.x })
          }
        }
        if (wasStopInSend && stopped) {
          // Stopped from inside the first send: that send, then the cancel, then nothing.
          const first = expected[0]
          const cancel: Out[] = run?.kind === 'swiping' ? [{ type: 'swipe', phase: 'cancel', delta: run.x }] : run?.kind === 'pinching' ? [{ type: 'pinch', phase: 'cancel', delta: run.scale }] : []
          expected.splice(0, expected.length, ...(first ? [first] : []), ...cancel)
          run = null
        }
        // Taken from the browser when a move of it is passed on, or, for a pinch on the background, always.
        if (event.defaultPrevented !== (kept || expected.some(g => g.phase === 'move'))) fail(`defaultPrevented ${event.defaultPrevented}`)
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

  it('keeps every swipe and pinch whole and nothing after stop, over many random sequences', () => {
    for (let seed = 1; seed <= 2000; seed++) drive(seed, 120)
  })
})
