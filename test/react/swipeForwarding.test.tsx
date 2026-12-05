// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { createDesk, watchSwipes } from '../../src/core/index.js'
import type { AppGesture } from '../../src/core/index.js'
import { createMemoryHost } from '../../src/host/index.js'
import { DeskProvider, Desktop } from '../../src/react/index.js'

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
