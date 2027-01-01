// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode, useState } from 'react'
import { renderToString } from 'react-dom/server'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { showTextScale } from '../../src/core/index.js'
import { Sidebar, Split } from '../../src/react/index.js'
import { beats, PARTS, parse, winner } from '../stylesheet.js'
import { openedFrom } from '../../src/react/follow.js'

/*
 * Two panels in one window, with the edge between them to drag. jsdom has no layout, so the side
 * panel says how wide it is drawn.
 */

afterEach(() => {
  cleanup()
  localStorage.clear()
})

let drawn = 280
// The split's own box, across whichever way it is laid out: 0, not laid out, unless a test gives it one.
let whole = 0
beforeEach(() => {
  drawn = 280
  whole = 0
  Element.prototype.setPointerCapture = () => {}
  // The side panel is `drawn` across whichever way it is laid out: jsdom has no layout to say.
  Element.prototype.getBoundingClientRect = function () {
    const size = this.hasAttribute('data-side') ? drawn : this.classList.contains('desk-split') ? whole : 0
    return { left: 0, top: 0, right: size, bottom: size, width: size, height: size, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
  }
})

const split = () => document.querySelector<HTMLElement>('.desk-split') as HTMLElement
const edge = () => screen.getByRole('separator')
const size = () => split().style.getPropertyValue('--desk-split-size')

const drag = (from: number, to: number, axis: 'x' | 'y' = 'x') => {
  const at = (n: number) => (axis === 'x' ? { clientX: n } : { clientY: n })
  fireEvent.pointerDown(edge(), { button: 0, ...at(from), pointerId: 1 })
  act(() => {
    edge().dispatchEvent(new PointerEvent('pointermove', { ...at(to), bubbles: true }))
  })
  act(() => {
    edge().dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
  })
}

describe('a split', () => {
  it('draws the side panel, the edge and the rest, in reading order', () => {
    render(<Split side={<p>side</p>}><p>main</p></Split>)
    expect([...split().children].map(c => c.textContent || c.getAttribute('role'))).toEqual(['side', 'separator', 'main'])
    expect(size()).toBe('min(280px, 50%)')
  })

  it('puts the side panel last at the end edge', () => {
    render(<Split side={<p>side</p>} at="end"><p>main</p></Split>)
    expect([...split().children].map(c => c.textContent || c.getAttribute('role'))).toEqual(['main', 'separator', 'side'])
  })

  it('widens when the edge is dragged towards the middle, and keeps no smaller than its minimum', () => {
    render(<Split side={<p>side</p>} min={220}><p>main</p></Split>)
    drag(280, 360)
    expect(size()).toBe('min(360px, 50%)')
    drawn = 360
    drag(360, 0)
    expect(size()).toBe('min(220px, 50%)')
  })

  it('widens leftwards at the end edge', () => {
    render(<Split side={<p>side</p>} at="end"><p>main</p></Split>)
    drag(700, 650)
    expect(size()).toBe('min(330px, 50%)')
  })

  it('follows the pointer without a commit, and draws nothing new for a click', () => {
    render(<Split side={<p>side</p>} remember="w"><p>main</p></Split>)
    fireEvent.pointerDown(edge(), { button: 0, clientX: 280, pointerId: 1 })
    act(() => {
      edge().dispatchEvent(new PointerEvent('pointermove', { clientX: 300, bubbles: true }))
    })
    expect(size()).toBe('min(300px, 50%)')
    expect(split().dataset.dragging).toBe('')
    act(() => {
      edge().dispatchEvent(new PointerEvent('pointermove', { clientX: 280, bubbles: true }))
      edge().dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    })
    expect(size()).toBe('min(280px, 50%)')
    expect(split().dataset.dragging).toBeUndefined()
    expect(localStorage.getItem('desk.split.w')).toBeNull()
  })

  it('remembers the width it was left at', () => {
    const { unmount } = render(<Split side={<p>side</p>} remember="w"><p>main</p></Split>)
    drag(280, 400)
    unmount()
    render(<Split side={<p>side</p>} remember="w"><p>main</p></Split>)
    expect(size()).toBe('min(400px, 50%)')
  })

  it('ignores a remembered width that is not one', () => {
    localStorage.setItem('desk.split.w', 'wide')
    render(<Split side={<p>side</p>} remember="w" size={300}><p>main</p></Split>)
    expect(size()).toBe('min(300px, 50%)')
  })

  it('ignores a remembered width that is no positive size, and opens at its size', () => {
    for (const stored of ['0', '-40', 'Infinity', '']) {
      localStorage.setItem('desk.split.w', stored)
      const { unmount } = render(<Split side={<p>side</p>} remember="w" size={300}><p>main</p></Split>)
      expect(size()).toBe('min(300px, 50%)')
      unmount()
    }
  })

  it('opens a remembered width below its minimum at the minimum, not back at its size (desk#497)', () => {
    localStorage.setItem('desk.split.w', '150')
    render(<Split side={<p>side</p>} remember="w" size={300} min={200}><p>main</p></Split>)
    expect(size()).toBe('min(200px, 50%)')
  })

  it('widens a panel drawn narrower when its minimum is raised', () => {
    const { rerender } = render(<Split side={<p>side</p>} size={210} min={200}><p>main</p></Split>)
    expect(size()).toBe('min(210px, 50%)')
    rerender(<Split side={<p>side</p>} size={210} min={240}><p>main</p></Split>)
    expect(size()).toBe('min(240px, 50%)')
    expect(edge().getAttribute('aria-valuemin')).toBe('240')
  })

  it('moves with the arrow keys, goes to its narrowest on Home, and back to its size on Enter or a double-click', () => {
    render(<Split side={<p>side</p>} min={200} max="420px"><p>main</p></Split>)
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowRight' }))
    expect(size()).toBe('min(296px, 420px)')
    expect(edge().getAttribute('aria-valuenow')).toBe('296')
    act(() => void fireEvent.keyDown(edge(), { key: 'Home' }))
    expect(size()).toBe('min(200px, 420px)')
    act(() => void fireEvent.keyDown(edge(), { key: 'Enter' }))
    expect(size()).toBe('min(280px, 420px)')
    drag(280, 380)
    act(() => void fireEvent.doubleClick(edge()))
    expect(size()).toBe('min(280px, 420px)')
  })

  it('names the edge for assistive technology', () => {
    render(<Split side={<p>side</p>} label="Resize the catalogue"><p>main</p></Split>)
    expect(screen.getByRole('separator', { name: 'Resize the catalogue' }).getAttribute('aria-orientation')).toBe('vertical')
  })
})

describe('a split one above the other', () => {
  const vertical = () => render(<Split side={<p>editor</p>} orientation="vertical" size={240}><p>results</p></Split>)

  it('lays the panels out in rows, with an edge that runs across', () => {
    vertical()
    expect(split().dataset.orientation).toBe('vertical')
    expect(edge().getAttribute('aria-orientation')).toBe('horizontal')
    expect(size()).toBe('min(240px, 50%)')
  })

  it('grows downwards from the top, by the pointer’s height, not its width', () => {
    vertical()
    drawn = 240
    fireEvent.pointerDown(edge(), { button: 0, clientX: 0, clientY: 240, pointerId: 1 })
    act(() => {
      edge().dispatchEvent(new PointerEvent('pointermove', { clientX: 500, clientY: 300, bubbles: true }))
      edge().dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    })
    expect(size()).toBe('min(300px, 50%)')
  })

  it('grows upwards from the bottom', () => {
    render(<Split side={<p>log</p>} orientation="vertical" at="end"><p>main</p></Split>)
    drag(600, 560, 'y')
    expect(size()).toBe('min(320px, 50%)')
  })

  it('moves with the up and down arrows', () => {
    vertical()
    drawn = 240
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowDown' }))
    expect(size()).toBe('min(256px, 50%)')
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowRight' }))
    expect(size()).toBe('min(256px, 50%)')
  })
})

describe('a split whose side panel scrolls (desk#497)', () => {
  // The room a bar takes in whatever is measured: jsdom has no layout, so each box is 100 px with `shown` taken.
  let shown = 0
  beforeEach(() => {
    shown = 0
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => 100)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => 100 - shown)
  })
  // A ResizeObserver the test drives: what it watches, whether it was let go, and `resize()` to report a new size.
  // Only the side's scroller's: the one on the split's own box, which every split arms, is left out.
  const observer = () => {
    let callback = () => {}
    const seen = { resize: () => act(() => callback()), watched: [] as Element[], disconnected: 0 }
    vi.stubGlobal('ResizeObserver', class {
      scroller = false
      constructor(private readonly report: () => void) {}
      observe(target: Element) {
        if (target.classList.contains('desk-split')) return
        this.scroller = true
        callback = this.report
        seen.watched.push(target)
      }
      disconnect() { if (this.scroller) seen.disconnected += 1 }
    })
    return seen
  }
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

  const sidebar = <nav className="desk-sidebar"><p>rows</p></nav>

  it('adds the bar’s room to its minimum, and to a size below that, for Home too', () => {
    shown = 15
    observer()
    render(<Split side={sidebar} size={210} min={200} sideScrolls><p>main</p></Split>)
    expect(edge().getAttribute('aria-valuemin')).toBe('215')
    expect(size()).toBe('min(215px, 50%)')
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowRight' }))
    act(() => void fireEvent.keyDown(edge(), { key: 'Home' }))
    expect(size()).toBe('min(215px, 50%)')
  })

  it('keeps its size where that is already wide enough', () => {
    shown = 15
    observer()
    render(<Split side={sidebar} size={280} min={200} sideScrolls><p>main</p></Split>)
    expect(size()).toBe('min(280px, 50%)')
  })

  it('measures the side’s Sidebar, and keeps the bar once seen when it goes', () => {
    const watch = observer()
    render(<Split side={<div className="wrap">{sidebar}</div>} min={200} sideScrolls><p>main</p></Split>)
    expect(watch.watched).toEqual([document.querySelector('.desk-sidebar')])
    expect(edge().getAttribute('aria-valuemin'), 'no bar yet').toBe('200')
    shown = 15
    watch.resize()
    expect(edge().getAttribute('aria-valuemin')).toBe('215')
    shown = 0
    watch.resize()
    expect(edge().getAttribute('aria-valuemin'), 'kept while it no longer scrolls').toBe('215')
    shown = 12
    watch.resize()
    expect(edge().getAttribute('aria-valuemin'), 'a new reading replaces it').toBe('212')
  })

  it('takes away the scroller’s own borders, and never reads below 0', () => {
    shown = 17
    observer()
    render(<Split side={<nav className="desk-sidebar" style={{ borderLeftWidth: '1px', borderRightWidth: '1px', borderStyle: 'solid' }} />} min={200} sideScrolls><p>main</p></Split>)
    expect(edge().getAttribute('aria-valuemin')).toBe('215')
    cleanup()
    shown = -4
    render(<Split side={sidebar} min={200} sideScrolls><p>main</p></Split>)
    expect(edge().getAttribute('aria-valuemin')).toBe('200')
  })

  it('measures the panel’s first element where there is no Sidebar', () => {
    shown = 15
    const watch = observer()
    render(<Split side={<ul className="mine"><li>one</li></ul>} min={200} sideScrolls><p>main</p></Split>)
    expect(watch.watched).toEqual([document.querySelector('.mine')])
    expect(edge().getAttribute('aria-valuemin')).toBe('215')
  })

  it('arms its observer again only for another scroller, lets it go on unmount, and works in StrictMode', () => {
    const watch = observer()
    const view = (inner: ReactNode) => <StrictMode><Split side={inner} min={200} sideScrolls><p>main</p></Split></StrictMode>
    const { rerender, unmount } = render(view(<nav className="desk-sidebar">one</nav>))
    const armed = watch.watched.length
    expect(watch.disconnected, 'StrictMode’s rehearsal let its first one go').toBe(armed - 1)
    rerender(view(<nav className="desk-sidebar">two</nav>))
    expect(watch.watched, 'the same element, not watched again').toHaveLength(armed)
    rerender(view(<section className="desk-sidebar">three</section>))
    expect(watch.watched).toHaveLength(armed + 1)
    expect(watch.disconnected).toBe(armed)
    unmount()
    expect(watch.disconnected).toBe(armed + 1)
  })

  it('follows a scroller the side swaps itself, without the split drawing again', async () => {
    shown = 15
    const watch = observer()
    let load = () => {}
    function Side() {
      const [ready, setReady] = useState(false)
      load = () => setReady(true)
      return ready ? <nav className="desk-sidebar">rows</nav> : <p className="loading">loading</p>
    }
    render(<Split side={<Side />} min={200} sideScrolls><p>main</p></Split>)
    expect(watch.watched).toEqual([document.querySelector('.loading')])
    await act(async () => load())
    expect(watch.watched.at(-1), 'the Sidebar, once it is there').toBe(document.querySelector('.desk-sidebar'))
  })

  it('follows a scroller swapped deeper in the side, and lets go of one taken away', async () => {
    shown = 15
    const watch = observer()
    let set = (_: 'loading' | 'ready' | 'gone') => {}
    function Side() {
      const [state, setState] = useState<'loading' | 'ready' | 'gone'>('loading')
      set = setState
      return <div className="wrap"><header>title</header>{state === 'ready' ? <nav className="desk-sidebar">rows</nav> : state === 'loading' ? <p>loading</p> : null}</div>
    }
    render(<Split side={<Side />} min={200} sideScrolls><p>main</p></Split>)
    expect(watch.watched).toEqual([document.querySelector('.wrap')])
    await act(async () => set('ready'))
    expect(watch.watched.at(-1), 'the Sidebar inside the wrapper').toBe(document.querySelector('.desk-sidebar'))
    const disconnected = watch.disconnected
    await act(async () => set('gone'))
    expect(watch.watched.at(-1), 'back to the first element').toBe(document.querySelector('.wrap'))
    expect(watch.disconnected).toBe(disconnected + 1)
  })

  it('lets both observers go when sideScrolls turns off, and drops the bar from its minimum', async () => {
    shown = 15
    const watch = observer()
    let swaps = 0
    const Real = MutationObserver
    vi.stubGlobal('MutationObserver', class extends Real {
      constructor(callback: MutationCallback) { super(callback); swaps += 1 }
      override disconnect() { swaps -= 1; super.disconnect() }
    })
    let swap = () => {}
    function Side() {
      const [ready, setReady] = useState(false)
      swap = () => setReady(true)
      return ready ? <nav className="desk-sidebar">rows</nav> : <p>loading</p>
    }
    const { rerender } = render(<Split side={<Side />} min={200} sideScrolls><p>main</p></Split>)
    expect(edge().getAttribute('aria-valuemin')).toBe('215')
    expect(swaps).toBe(1)
    rerender(<Split side={<Side />} min={200}><p>main</p></Split>)
    expect(edge().getAttribute('aria-valuemin')).toBe('200')
    expect(swaps).toBe(0)
    expect(watch.disconnected).toBe(watch.watched.length)
    const watched = watch.watched.length
    await act(async () => swap())
    expect(watch.watched, 'nothing armed once off').toHaveLength(watched)
  })

  it('still measures where there is no MutationObserver', () => {
    shown = 15
    observer()
    vi.stubGlobal('MutationObserver', undefined)
    render(<Split side={sidebar} min={200} sideScrolls><p>main</p></Split>)
    expect(edge().getAttribute('aria-valuemin')).toBe('215')
  })

  it('opens a width remembered between its minimum and the minimum with the bar at the latter, without storing it', () => {
    shown = 15
    observer()
    localStorage.setItem('desk.split.w', '205')
    render(<Split side={sidebar} remember="w" min={200} sideScrolls><p>main</p></Split>)
    expect(size()).toBe('min(215px, 50%)')
    expect(edge().getAttribute('aria-valuenow')).toBe('215')
    expect(localStorage.getItem('desk.split.w')).toBe('205')
  })

  it('takes one reading where there is no ResizeObserver', () => {
    shown = 15
    vi.stubGlobal('ResizeObserver', undefined)
    render(<Split side={sidebar} min={200} sideScrolls><p>main</p></Split>)
    expect(edge().getAttribute('aria-valuemin')).toBe('215')
  })

  it('adds nothing one above the other, where the bar takes width, not the height that is sized', () => {
    shown = 15
    const watch = observer()
    render(<Split side={sidebar} orientation="vertical" size={210} min={200} sideScrolls><p>main</p></Split>)
    expect(edge().getAttribute('aria-valuemin')).toBe('200')
    expect(size()).toBe('min(210px, 50%)')
    expect(watch.watched).toEqual([])
  })

  it('adds the bar’s room to a min given in sp', () => {
    shown = 15
    observer()
    document.documentElement.style.setProperty('--desk-text-scale', '1.5')
    try {
      render(<Split side={sidebar} size={210} min="200sp" sideScrolls><p>main</p></Split>)
      expect(edge().getAttribute('aria-valuemin')).toBe('315')
      expect(size()).toBe('min(max(calc(200px * var(--desk-text-scale) + 15px), 210px), 50%)')
    } finally {
      document.documentElement.style.removeProperty('--desk-text-scale')
    }
  })

  it('adds the bar’s room to a min given as a fraction of the split, for Home too', () => {
    shown = 15
    whole = 1000
    observer()
    render(<Split side={sidebar} size={210} min="20%" sideScrolls><p>main</p></Split>)
    expect(edge().getAttribute('aria-valuemin')).toBe('215')
    expect(size()).toBe('min(max(calc(20% + 15px), 210px), 50%)')
    act(() => void fireEvent.keyDown(edge(), { key: 'Home' }))
    expect(size()).toBe('min(max(calc(20% + 15px), 215px), 50%)')
    expect(edge().getAttribute('aria-valuenow')).toBe('215')
  })

  it('adds nothing unless asked', () => {
    shown = 15
    const watch = observer()
    render(<Split side={sidebar} size={210} min={200}><p>main</p></Split>)
    expect(edge().getAttribute('aria-valuemin')).toBe('200')
    expect(size()).toBe('min(210px, 50%)')
    expect(watch.watched).toEqual([])
  })
})

describe('a split sized as a fraction of itself, or with the text size (desk#541, desk#501)', () => {
  // Every ResizeObserver the split arms, and `resize()` to tell them all the boxes changed.
  let callbacks: (() => void)[] = []
  const resize = () => act(() => callbacks.forEach(report => report()))
  beforeEach(() => {
    callbacks = []
    vi.stubGlobal('ResizeObserver', class {
      constructor(report: () => void) { callbacks.push(report) }
      observe() {}
      disconnect() {}
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    document.documentElement.style.removeProperty('--desk-text-scale')
  })
  const now = () => edge().getAttribute('aria-valuenow')

  it('draws a fraction of the split, which follows it as it resizes', () => {
    whole = 1000
    render(<Split side={<p>side</p>} size="50%"><p>main</p></Split>)
    expect(size()).toBe('min(max(200px, 50%), 50%)')
    expect(now()).toBe('500')
    whole = 1600
    resize()
    expect(now()).toBe('800')
    expect(size(), 'still the fraction, not the px it was').toBe('min(max(200px, 50%), 50%)')
  })

  it('announces the size drawn, not the one asked for, when max caps it', () => {
    whole = 1000
    render(<Split side={<p>side</p>} size={10000}><p>main</p></Split>)
    expect(now()).toBe('500')
    expect(edge().getAttribute('aria-valuemax')).toBe('500')
    expect(edge().getAttribute('aria-valuemin')).toBe('200')
    cleanup()
    render(<Split side={<p>side</p>} size={10000} max="420px"><p>main</p></Split>)
    expect(now()).toBe('420')
    expect(edge().getAttribute('aria-valuemax')).toBe('420')
  })

  it('remembers a fraction once dragged, which opens as a fraction and goes on following the split', () => {
    whole = 1000
    drawn = 500
    const { unmount } = render(<Split side={<p>side</p>} size="50%" max="80%" remember="w"><p>main</p></Split>)
    drag(500, 600)
    expect(localStorage.getItem('desk.split.w')).toBe('60%')
    expect(size()).toBe('min(max(200px, 60%), 80%)')
    unmount()
    render(<Split side={<p>side</p>} size="50%" max="80%" remember="w"><p>main</p></Split>)
    expect(size()).toBe('min(max(200px, 60%), 80%)')
    expect(now()).toBe('600')
    whole = 2000
    resize()
    expect(now()).toBe('1200')
  })

  it('still opens a px size remembered by an earlier version, as px', () => {
    whole = 1000
    localStorage.setItem('desk.split.w', '400')
    render(<Split side={<p>side</p>} size="50%" remember="w"><p>main</p></Split>)
    expect(size()).toBe('min(400px, 50%)')
    expect(now()).toBe('400')
  })

  it('goes back to the default fraction on a double-click or Enter, and remembers that', () => {
    whole = 1000
    drawn = 500
    render(<Split side={<p>side</p>} size="40%" remember="w"><p>main</p></Split>)
    drag(500, 450)
    expect(localStorage.getItem('desk.split.w')).toBe('45%')
    act(() => void fireEvent.doubleClick(edge()))
    expect(size()).toBe('min(max(200px, 40%), 50%)')
    expect(localStorage.getItem('desk.split.w')).toBe('40%')
    drag(500, 450)
    act(() => void fireEvent.keyDown(edge(), { key: 'Enter' }))
    expect(localStorage.getItem('desk.split.w')).toBe('40%')
  })

  it('moves a fraction with the arrow keys by the same step, and Home to its narrowest, as fractions', () => {
    whole = 1000
    drawn = 500
    render(<Split side={<p>side</p>} size="50%" max="80%" remember="w"><p>main</p></Split>)
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowRight' }))
    expect(localStorage.getItem('desk.split.w')).toBe('51.6%')
    expect(now()).toBe('516')
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowLeft' }))
    expect(localStorage.getItem('desk.split.w')).toBe('48.4%')
    act(() => void fireEvent.keyDown(edge(), { key: 'Home' }))
    expect(localStorage.getItem('desk.split.w')).toBe('20%')
    expect(now()).toBe('200')
  })

  it('sizes a fraction of the height one above the other, dragged up and down', () => {
    whole = 800
    drawn = 200
    render(<Split side={<p>editor</p>} orientation="vertical" size="25%" remember="w"><p>results</p></Split>)
    expect(now()).toBe('200')
    drag(200, 280, 'y')
    expect(localStorage.getItem('desk.split.w')).toBe('35%')
    expect(now()).toBe('280')
    drawn = 280
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowDown' }))
    expect(localStorage.getItem('desk.split.w')).toBe('37%')
  })

  it('grows a min given in sp with the text size, as the text it holds does', () => {
    document.documentElement.style.setProperty('--desk-text-scale', '1.5')
    render(<Split side={<p>side</p>} size={280} min="200sp"><p>main</p></Split>)
    expect(edge().getAttribute('aria-valuemin')).toBe('300')
    expect(now()).toBe('300')
    expect(size()).toBe('min(max(calc(200px * var(--desk-text-scale)), 280px), 50%)')
    act(() => showTextScale(1))
    expect(edge().getAttribute('aria-valuemin'), 'back to 100%').toBe('200')
    expect(now()).toBe('280')
  })

  it('grows a size given in sp with the text size, and remembers it in sp', () => {
    document.documentElement.style.setProperty('--desk-text-scale', '1.5')
    drawn = 420
    render(<Split side={<p>side</p>} size="280sp" remember="w"><p>main</p></Split>)
    expect(now()).toBe('420')
    drag(420, 450)
    expect(localStorage.getItem('desk.split.w')).toBe('300sp')
  })

  it('keeps the fraction of the split as it is on release, when the split resized mid-drag', () => {
    whole = 1000
    drawn = 400
    render(<Split side={<p>side</p>} size="40%" max="80%" remember="w"><p>main</p></Split>)
    fireEvent.pointerDown(edge(), { button: 0, clientX: 400, pointerId: 1 })
    whole = 800
    resize()
    act(() => void edge().dispatchEvent(new PointerEvent('pointermove', { clientX: 500, bubbles: true })))
    act(() => void edge().dispatchEvent(new PointerEvent('pointerup', { bubbles: true })))
    expect(localStorage.getItem('desk.split.w'), '500 px of 800, not of the 1000 it was').toBe('62.5%')
  })

  it('leaves a max it can’t read as px or % to CSS, not taking its number for px', () => {
    whole = 1000
    render(<Split side={<p>side</p>} size={280} max="30rem"><p>main</p></Split>)
    expect(now()).toBe('280')
    expect(edge().getAttribute('aria-valuemax')).toBe('1000')
  })

  it('draws on the server, with no layout and no ResizeObserver, as CSS', () => {
    vi.stubGlobal('ResizeObserver', undefined)
    const html = renderToString(<Split side={<p>side</p>} size="50%" min="200sp"><p>main</p></Split>)
    expect(html).toContain('--desk-split-size:min(max(calc(200px * var(--desk-text-scale)), 50%), 50%)')
    expect(html).toContain('aria-valuenow="200"')
  })

  it('stops following the text size once gone', () => {
    const off = vi.spyOn(document, 'removeEventListener')
    const { unmount } = render(<Split side={<p>side</p>} size="200sp"><p>main</p></Split>)
    unmount()
    expect(off).toHaveBeenCalledWith('desk-themechange', expect.any(Function))
    off.mockRestore()
  })

  it('takes a max as a number, in px', () => {
    whole = 1000
    render(<Split side={<p>side</p>} size={10000} max={420}><p>main</p></Split>)
    expect(size()).toBe('min(10000px, 420px)')
    expect(now()).toBe('420')
    expect(edge().getAttribute('aria-valuemax')).toBe('420')
  })

  it('grows a max given in sp with the text size, beside a min in sp', () => {
    whole = 1000
    document.documentElement.style.setProperty('--desk-text-scale', '1.5')
    render(<Split side={<p>side</p>} size={10000} min="200sp" max="320sp"><p>main</p></Split>)
    expect(size()).toBe('min(max(calc(200px * var(--desk-text-scale)), 10000px), calc(320px * var(--desk-text-scale)))')
    expect(now()).toBe('480')
    expect(edge().getAttribute('aria-valuemax')).toBe('480')
    act(() => showTextScale(1))
    expect(now(), 'back to 100%').toBe('320')
    expect(edge().getAttribute('aria-valuemax')).toBe('320')
  })

  it('never announces a narrowest above the most it may take, as a min in sp outgrows a max in px', () => {
    whole = 1000
    document.documentElement.style.setProperty('--desk-text-scale', '2')
    render(<Split side={<p>side</p>} size={280} min="200sp" max="320px"><p>main</p></Split>)
    expect(now()).toBe('320')
    expect(edge().getAttribute('aria-valuemax')).toBe('320')
    expect(edge().getAttribute('aria-valuemin'), 'not 400, above the value drawn').toBe('320')
  })

  it('remembers an sp size one above the other, dragged up and down', () => {
    document.documentElement.style.setProperty('--desk-text-scale', '1.5')
    drawn = 300
    render(<Split side={<p>editor</p>} orientation="vertical" size="200sp" remember="w"><p>results</p></Split>)
    expect(now()).toBe('300')
    drag(300, 360, 'y')
    expect(localStorage.getItem('desk.split.w')).toBe('240sp')
  })

  it('keeps a min given as a fraction of the split as it is now, when the split resized mid-drag', () => {
    whole = 1000
    drawn = 400
    render(<Split side={<p>side</p>} size="40%" min="20%" max="80%" remember="w"><p>main</p></Split>)
    fireEvent.pointerDown(edge(), { button: 0, clientX: 400, pointerId: 1 })
    whole = 2000
    resize()
    act(() => void edge().dispatchEvent(new PointerEvent('pointermove', { clientX: 300, bubbles: true })))
    act(() => void edge().dispatchEvent(new PointerEvent('pointerup', { bubbles: true })))
    expect(localStorage.getItem('desk.split.w'), 'the narrowest is 20% of 2000, not of the 1000 at the start').toBe('20%')
  })

  it('remembers the size drawn when dragged past max, not where the pointer went', () => {
    whole = 1000
    render(<Split side={<p>side</p>} size={280} max={420} remember="w"><p>main</p></Split>)
    drag(280, 800)
    expect(now()).toBe('420')
    expect(localStorage.getItem('desk.split.w'), 'as drawn, so a wider window opens it where it was left').toBe('420')
  })

  it('announces the size drawn under a max it leaves to CSS', () => {
    whole = 1000
    drawn = 480
    render(<Split side={<p>side</p>} size={10000} max="30rem"><p>main</p></Split>)
    expect(now(), 'the panel as drawn, 30rem, not the whole split').toBe('480')
  })

  it('remembers the size drawn when dragged past a max it leaves to CSS, not where the pointer went', () => {
    whole = 1000
    drawn = 480
    render(<Split side={<p>side</p>} size={280} max="30rem" remember="w"><p>main</p></Split>)
    drag(480, 900)
    expect(localStorage.getItem('desk.split.w'), 'the panel as drawn, 30rem').toBe('480')
  })

  it('goes back to size itself on a double-click, not to what a small split capped it at', () => {
    whole = 300
    drawn = 150
    render(<Split side={<p>side</p>} size={280} min={100} remember="w"><p>main</p></Split>)
    drag(150, 120)
    act(() => void fireEvent.doubleClick(edge()))
    expect(localStorage.getItem('desk.split.w'), 'so a wider window opens it at 280').toBe('280')
    whole = 1000
    resize()
    expect(now()).toBe('280')
  })

  it('widens a fraction at the end edge towards the middle, by the pointer and by the keys', () => {
    whole = 1000
    drawn = 400
    render(<Split side={<p>side</p>} at="end" size="40%" max="80%" remember="w"><p>main</p></Split>)
    drag(600, 500)
    expect(localStorage.getItem('desk.split.w')).toBe('50%')
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowLeft' }))
    expect(localStorage.getItem('desk.split.w')).toBe('41.6%')
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowRight' }))
    expect(localStorage.getItem('desk.split.w')).toBe('38.4%')
  })

  it('widens an sp size at the bottom edge upwards, by the pointer and by the keys', () => {
    document.documentElement.style.setProperty('--desk-text-scale', '1.5')
    drawn = 300
    render(<Split side={<p>log</p>} orientation="vertical" at="end" size="200sp" remember="w"><p>main</p></Split>)
    drag(600, 540, 'y')
    expect(localStorage.getItem('desk.split.w')).toBe('240sp')
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowUp' }))
    expect(localStorage.getItem('desk.split.w')).toBe('211sp')
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowDown' }))
    expect(localStorage.getItem('desk.split.w')).toBe('189sp')
  })

  it('remembers in the unit of size as it is now, when an app changes size from px to a fraction', () => {
    whole = 1000
    const { rerender } = render(<Split side={<p>side</p>} size={280} remember="w"><p>main</p></Split>)
    rerender(<Split side={<p>side</p>} size="40%" remember="w"><p>main</p></Split>)
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowRight' }))
    expect(localStorage.getItem('desk.split.w')).toBe('29.6%')
    act(() => void fireEvent.keyDown(edge(), { key: 'Enter' }))
    expect(localStorage.getItem('desk.split.w')).toBe('40%')
  })

  it('leaves a plain number in px at 150%, as it always was', () => {
    document.documentElement.style.setProperty('--desk-text-scale', '1.5')
    render(<Split side={<p>side</p>} size={280} min={200}><p>main</p></Split>)
    expect(size()).toBe('min(280px, 50%)')
    expect(edge().getAttribute('aria-valuemin')).toBe('200')
    expect(now()).toBe('280')
  })
})

describe('a split in a right-to-left layout (desk#547)', () => {
  // The direction is read from the layout, so a `dir` on a wrapper is enough: jsdom inherits it into `direction`.
  const rtl = (props: { at?: 'start' | 'end'; orientation?: 'vertical' } = {}) =>
    render(<div dir="rtl"><Split side={<p>side</p>} remember="w" {...props}><p>main</p></Split></div>)
  const kept = () => localStorage.getItem('desk.split.w')

  it('at the start, drawn on the right, widens as the edge is dragged leftwards, towards the middle', () => {
    rtl()
    drag(720, 640)
    expect(size()).toBe('min(360px, 50%)')
    expect(kept()).toBe('360')
    expect(edge().getAttribute('aria-valuenow')).toBe('360')
  })

  it('at the start, narrows as the edge is dragged rightwards, away from the middle', () => {
    rtl()
    drag(720, 760)
    expect(kept()).toBe('240')
  })

  it('at the start, widens on ArrowLeft, the arrow pointing away from it, and narrows on ArrowRight', () => {
    rtl()
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowLeft' }))
    expect(kept()).toBe('296')
    drawn = 296
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowRight' }))
    expect(kept()).toBe('280')
  })

  it('at the end, drawn on the left, widens as the edge is dragged rightwards, towards the middle', () => {
    rtl({ at: 'end' })
    drag(280, 330)
    expect(kept()).toBe('330')
    drawn = 330
    drag(330, 300)
    expect(kept()).toBe('300')
  })

  it('at the end, widens on ArrowRight, the arrow pointing away from it, and narrows on ArrowLeft', () => {
    rtl({ at: 'end' })
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowRight' }))
    expect(kept()).toBe('296')
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowLeft' }))
    expect(kept()).toBe('264')
  })

  it('left to right, still widens rightwards at the start and leftwards at the end, by the pointer and the keys', () => {
    render(<div dir="ltr"><Split side={<p>side</p>} remember="w"><p>main</p></Split></div>)
    drag(280, 330)
    expect(kept()).toBe('330')
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowRight' }))
    expect(kept()).toBe('296')
    cleanup()
    localStorage.clear()
    render(<div dir="ltr"><Split side={<p>side</p>} at="end" remember="w"><p>main</p></Split></div>)
    drag(700, 650)
    expect(kept()).toBe('330')
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowLeft' }))
    expect(kept()).toBe('296')
  })

  it('follows a dir changed after it drew, as the next key begins', () => {
    const { container } = render(<div dir="ltr"><Split side={<p>side</p>} remember="w"><p>main</p></Split></div>)
    ;(container.firstElementChild as HTMLElement).dir = 'rtl'
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowLeft' }))
    expect(kept()).toBe('296')
  })

  it('one above the other, is not mirrored: grows downwards from the top and upwards from the bottom', () => {
    rtl({ orientation: 'vertical' })
    drag(280, 330, 'y')
    expect(kept()).toBe('330')
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowDown' }))
    expect(kept()).toBe('296')
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowLeft' }))
    expect(kept()).toBe('296')
    cleanup()
    localStorage.clear()
    rtl({ orientation: 'vertical', at: 'end' })
    drag(600, 560, 'y')
    expect(kept()).toBe('320')
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowUp' }))
    expect(kept()).toBe('296')
  })
})

/*
 * A Sidebar in a side panel stands on the recess, so the recess fills the panel, not just the rows (desk#502): no plain
 * surface under the last row, and no app stretching it itself. jsdom has no layout, so the cascade is read from the CSS.
 */
describe('a Sidebar in a split panel (desk#502)', () => {
  const rules = parse(PARTS.map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') }))).filter(rule => rule.at.length === 0)
  const drawn = (element: Element | null, name: string) => (element ? winner(rules, element, name)?.decls.get(name) : undefined)
  const SECTIONS = [{ id: 'places', label: 'Places', items: [{ id: 'home', label: 'Home' }, { id: 'work', label: 'Work' }] }]
  const sidebar = (footer?: ReactNode) => <Sidebar label="Places" sections={SECTIONS} value="home" onChange={() => {}} footer={footer} />

  it.each([
    ['side by side', {}],
    ['with sideScrolls', { sideScrolls: true }],
    ['at the end', { at: 'end' as const }],
    ['one above the other', { orientation: 'vertical' as const }],
  ])('fills the side panel %s, and still scrolls a long list', (_, props) => {
    const { container } = render(<Split side={sidebar(<span>Add</span>)} {...props}>Detail</Split>)
    const nav = container.querySelector('.desk-split-panel[data-side] > .desk-sidebar')
    expect(drawn(nav!.parentElement, 'flex-direction')).toBe('column')
    expect(drawn(nav, 'flex')).toBe('1')
    // It scrolls itself, inside a panel that doesn't, so there is one scroll bar, and the footer ends the list.
    expect(drawn(nav, 'overflow-y')).toBe('auto')
    expect(drawn(nav!.parentElement, 'overflow')).toBe('hidden')
    expect(drawn(nav!.querySelector('.desk-sidebar-footer'), 'margin-top')).toBe('auto')
  })

  it('fills the other panel too', () => {
    const { container } = render(<Split side="List">{sidebar()}</Split>)
    expect(drawn(container.querySelector('.desk-split-panel:not([data-side]) > .desk-sidebar'), 'flex')).toBe('1')
  })

  it('leaves anything else in a panel as it was, a Sidebar deeper inside too', () => {
    const { container } = render(
      <Split side={<div className="list">{sidebar()}</div>}>
        <div className="detail">Detail</div>
      </Split>,
    )
    expect(drawn(container.querySelector('.list'), 'flex')).toBeUndefined()
    expect(drawn(container.querySelector('.detail'), 'flex')).toBeUndefined()
    expect(drawn(container.querySelector('.desk-sidebar'), 'flex')).toBeUndefined()
  })
})

/*
 * The strip that catches a drag on the edge (desk#588). A scroll bar sits at its scroller's inline end, or its block
 * end for one across, and the panel before the edge in reading order has that end against the edge, whichever side the
 * side panel is on and in either direction. So the strip takes none of the panel before it: all its slack lies after
 * the hairline, set in logical sides so right-to-left follows. Where the panel after it has a scroll bar starting at the
 * edge, at the strip's far end, the strip stops short by a classic bar's room. jsdom has no layout, so the cascade is
 * read from the CSS.
 */
describe('the strip that catches a drag on the edge (desk#588)', () => {
  const all = parse(PARTS.map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') })))
  const SIDES = ['block-start', 'block-end', 'inline-start', 'inline-end'] as const
  type Side = (typeof SIDES)[number]
  const LONG: Record<string, readonly (Side | 'left' | 'right')[]> = {
    inset: ['block-start', 'right', 'block-end', 'left'],
    'inset-block': ['block-start', 'block-end'],
    'inset-inline': ['inline-start', 'inline-end'],
    top: ['block-start'],
    bottom: ['block-end'],
    left: ['left'],
    right: ['right'],
    ...Object.fromEntries(SIDES.map(side => [`inset-${side}`, [side]])),
  }
  /** One box side's value from `inset`'s 1–4 values or a logical pair's 1–2, in that property's order. */
  const spread = (name: string, value: string) => {
    const v = value.trim().split(/\s+/) as [string, ...string[]]
    if (name === 'inset') return [v[0], v[1] ?? v[0], v[2] ?? v[0], v[3] ?? v[1] ?? v[0]]
    return [v[0], v[1] ?? v[0]]
  }
  /** The ::before's insets as the cascade gives them, by side: physical left and right kept apart, as they don't mirror. */
  const insets = (edge: Element) => {
    const rules = all.filter(rule => rule.at.length === 0)
    const set = rules.flatMap(rule => rule.selectors.filter(s => s.endsWith('::before') && edge.matches(s.slice(0, -'::before'.length))).map(selector => ({ selector, order: rule.order, rule })))
    set.sort((a, b) => (beats(a, b) ? 1 : beats(b, a) ? -1 : 0))
    const out: Partial<Record<Side | 'left' | 'right', string>> = {}
    for (const { rule } of set) {
      for (const [name, value] of rule.decls) {
        const sides = LONG[name]
        if (!sides) continue
        spread(name, value).forEach((v, i) => {
          const side = sides[i]!
          // A logical inline side and a physical one set the same side in one direction or the other: the later wins.
          if (side === 'left' || side === 'right') { delete out['inline-start']; delete out['inline-end'] }
          if (side === 'inline-start' || side === 'inline-end') { delete out.left; delete out.right }
          out[side] = v
        })
      }
    }
    return out
  }
  const edgeOf = (props: { at?: 'start' | 'end'; orientation?: 'vertical' } = {}) => {
    render(<Split side={<p>side</p>} {...props}><p>main</p></Split>)
    return edge()
  }

  it.each([
    ['at the start', {}],
    ['at the end', { at: 'end' as const }],
  ])('side by side %s, takes none of the panel before it, and reaches 12px into the one after, mirrored in right-to-left, short of its foot', (_, props) => {
    const inset = insets(edgeOf(props))
    expect(inset).toEqual({ 'block-start': '0', 'block-end': '15px', 'inline-start': '0', 'inline-end': '-12px' })
  })

  it.each([
    ['at the start', {}],
    ['at the end', { at: 'end' as const }],
  ])('one above the other %s, takes none of the panel above it, and reaches 12px into the one below, short of its inline end', (_, props) => {
    const inset = insets(edgeOf({ ...props, orientation: 'vertical' }))
    expect(inset).toEqual({ 'block-start': '0', 'block-end': '-12px', 'inline-start': '0', 'inline-end': '15px' })
  })
})

/*
 * A split whose edge doesn't move, with an empty strip between its panes, and one whose edge and strip are an open
 * folding phone's hinge, read from tokens the host sets (desk#613). Where the panes land needs real boxes: that is
 * scripts/split-fold-check.mjs. Here, what the markup and the stylesheet say.
 */
describe('a fixed split, and one at a fold (desk#613)', () => {
  const rules = parse(PARTS.map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') }))).filter(rule => rule.at.length === 0)
  const drawn = (element: Element | null, name: string) => (element ? winner(rules, element, name)?.decls.get(name) : undefined)
  const strip = () => document.querySelector<HTMLElement>('.desk-split-edge') as HTMLElement
  const kept = () => localStorage.getItem('desk.split.w')

  it('draws the markup it always did without the new props, and a gap alone changes nothing', () => {
    const markup = (props: Record<string, unknown> = {}) => renderToString(<Split side={<p>side</p>} {...props}><p>main</p></Split>)
    expect(markup()).toBe(
      '<div class="desk-split" data-at="start" data-orientation="horizontal" style="--desk-split-size:min(280px, 50%)"><div class="desk-split-panel" data-side=""><p>side</p></div><div role="separator" aria-orientation="vertical" aria-label="Resize" aria-valuenow="280" aria-valuemin="200" tabindex="0" class="desk-split-edge"></div><div class="desk-split-panel"><p>main</p></div></div>',
    )
    expect(markup({ at: 'end', orientation: 'vertical', size: 240, remember: 'w', label: 'Resize the list' })).toBe(
      '<div class="desk-split" data-at="end" data-orientation="vertical" style="--desk-split-size:min(240px, 50%)"><div class="desk-split-panel"><p>main</p></div><div role="separator" aria-orientation="horizontal" aria-label="Resize the list" aria-valuenow="240" aria-valuemin="200" tabindex="0" class="desk-split-edge"></div><div class="desk-split-panel" data-side=""><p>side</p></div></div>',
    )
    expect(markup({ size: '40%', min: '180sp', max: 420, sideScrolls: true, className: 'mine' })).toBe(
      '<div class="desk-split mine" data-at="start" data-orientation="horizontal" style="--desk-split-size:min(max(calc(180px * var(--desk-text-scale)), 40%), 420px)"><div class="desk-split-panel" data-side=""><p>side</p></div><div role="separator" aria-orientation="vertical" aria-label="Resize" aria-valuenow="180" aria-valuemin="180" aria-valuemax="420" tabindex="0" class="desk-split-edge"></div><div class="desk-split-panel"><p>main</p></div></div>',
    )
    // A gap needs an edge that doesn't move: on a handle to drag it is ignored, so the markup is the same.
    expect(markup({ gap: 24 })).toBe(markup())
    expect(markup({ fixed: false, fold: false })).toBe(markup())
  })

  it('fixed, has no edge to grab: no separator, nothing to focus, no keys and no drag, and size still places it', () => {
    render(<Split side={<p>side</p>} fixed size={320} remember="w"><p>main</p></Split>)
    expect(screen.queryByRole('separator')).toBeNull()
    expect(split().dataset.fixed).toBe('')
    expect(strip().getAttribute('tabindex')).toBeNull()
    expect(strip().getAttributeNames().filter(name => name.startsWith('aria-'))).toEqual([])
    expect(size()).toBe('min(320px, 50%)')
    fireEvent.pointerDown(strip(), { button: 0, clientX: 320, pointerId: 1 })
    act(() => {
      strip().dispatchEvent(new PointerEvent('pointermove', { clientX: 400, bubbles: true }))
      strip().dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    })
    fireEvent.keyDown(strip(), { key: 'ArrowRight' })
    fireEvent.doubleClick(strip())
    expect(size()).toBe('min(320px, 50%)')
    expect(split().dataset.dragging).toBeUndefined()
    expect(kept()).toBeNull()
  })

  it('fixed, ignores a size remembered from when it moved', () => {
    localStorage.setItem('desk.split.w', '400')
    render(<Split side={<p>side</p>} fixed size={320} remember="w"><p>main</p></Split>)
    expect(size()).toBe('min(320px, 50%)')
  })

  it('fixed, shows no resize cursor, no strip to catch a drag, and no highlight on hover', () => {
    render(<Split side={<p>side</p>} fixed><p>main</p></Split>)
    expect(drawn(strip(), 'cursor')).toBe('auto')
    expect(drawn(strip(), 'touch-action')).toBe('auto')
    const before = rules.filter(rule => rule.selectors.some(s => s.endsWith('::before') && strip().matches(s.slice(0, -'::before'.length))))
    expect(before.at(-1)?.decls.get('content')).toBe('none')
    const hover = rules.filter(rule => rule.selectors.some(s => /:hover$/.test(s) && strip().matches(s.replace(/:hover$/, ''))))
    expect(hover.filter(rule => rule.decls.has('background') || rule.decls.has('box-shadow'))).toEqual([])
  })

  it.each([
    ['side by side', {}, 'width'],
    ['one above the other', { orientation: 'vertical' as const }, 'height'],
  ])('fixed with a gap %s, leaves a strip that wide between the panes, the ground showing, with no line', (_, props, across) => {
    render(<Split side={<p>side</p>} fixed gap={34} {...props}><p>main</p></Split>)
    expect(split().style.getPropertyValue('--desk-split-gap')).toBe('34px')
    expect(split().dataset.gap).toBe('')
    expect(drawn(strip(), across)).toBe('var(--desk-split-gap)')
    expect(drawn(strip(), 'background')).toBe('none')
  })

  it('fold, is fixed too, and gives CSS the split’s own place in the viewport, taken again as it moves', () => {
    const real = Element.prototype.getBoundingClientRect
    let left = 80
    Element.prototype.getBoundingClientRect = function () {
      if (!this.classList.contains('desk-split')) return real.call(this)
      return { left, top: 40, right: left + 700, bottom: 740, width: 700, height: 700, x: left, y: 40, toJSON: () => ({}) } as DOMRect
    }
    render(<Split side={<p>side</p>} fold remember="w"><p>main</p></Split>)
    expect(screen.queryByRole('separator')).toBeNull()
    expect(split().dataset.fold).toBe('')
    expect(split().dataset.fixed).toBe('')
    expect(split().style.getPropertyValue('--desk-split-x')).toBe('80px')
    expect(split().style.getPropertyValue('--desk-split-y')).toBe('40px')
    expect(split().style.getPropertyValue('--desk-split-w')).toBe('700px')
    expect(split().style.getPropertyValue('--desk-split-h')).toBe('700px')
    // Until the tokens are set, it is drawn at its size, as a fixed split.
    expect(size()).toBe('min(280px, 50%)')
    left = 120
    act(() => void window.dispatchEvent(new Event('resize')))
    expect(split().style.getPropertyValue('--desk-split-x')).toBe('120px')
  })

  it('fold, measures again as a window frame around it moves and as anything around it scrolls, with no resize', async () => {
    let left = 80
    Element.prototype.getBoundingClientRect = function () {
      const at = this.classList.contains('desk-split') ? left : 0
      return { left: at, top: 0, right: at + 700, bottom: 700, width: 700, height: 700, x: at, y: 0, toJSON: () => ({}) } as DOMRect
    }
    render(<div data-desk-window="w"><Split side={<p>side</p>} fold><p>main</p></Split></div>)
    const frame = document.querySelector<HTMLElement>('[data-desk-window]')!
    left = 150
    await act(async () => {
      frame.style.translate = '70px 0'
      await new Promise(done => setTimeout(done))
    })
    expect(split().style.getPropertyValue('--desk-split-x')).toBe('150px')
    left = 160
    act(() => void document.body.dispatchEvent(new Event('scroll')))
    expect(split().style.getPropertyValue('--desk-split-x')).toBe('160px')
  })

  it.each([
    ['animationend', 'in the page'],
    ['transitionend', 'in the page'],
    ['animationend', 'in a shadow root'],
  ])('fold, measures again at %s around it %s: a sheet it opened in slides, with no resize or scroll', (type, where) => {
    let left = 80
    Element.prototype.getBoundingClientRect = function () {
      const at = this.classList.contains('desk-split') ? left : 0
      return { left: at, top: 0, right: at + 700, bottom: 700, width: 700, height: 700, x: at, y: 0, toJSON: () => ({}) } as DOMRect
    }
    const host = document.body.appendChild(document.createElement('div'))
    const root = where === 'in a shadow root' ? host.attachShadow({ mode: 'open' }) : host
    const container = root.appendChild(document.createElement('div'))
    const added = vi.spyOn(EventTarget.prototype, 'addEventListener')
    const removed = vi.spyOn(EventTarget.prototype, 'removeEventListener')
    const { unmount } = render(<Split side={<p>side</p>} fold><p>main</p></Split>, { container })
    const box = container.querySelector<HTMLElement>('.desk-split')!
    left = 102
    // Neither crosses a shadow root's edge, and neither bubbles to the split from the ancestor that moved.
    act(() => void container.dispatchEvent(new Event(type, { bubbles: true })))
    expect(box.style.getPropertyValue('--desk-split-x')).toBe('102px')
    // The split's own listeners, on the document and on its shadow root (React's are on the container, and stay).
    const mine = added.mock.calls.map((call, i) => [added.mock.contexts[i], ...call] as const)
      .filter(([on, name]) => name === type && on !== container)
    unmount()
    expect(mine.length).toBe(where === 'in the page' ? 1 : 2)
    for (const [on, name, listener] of mine) {
      expect(removed.mock.calls.some((call, i) => removed.mock.contexts[i] === on && call[0] === name && call[1] === listener)).toBe(true)
    }
    added.mockRestore()
    removed.mockRestore()
    host.remove()
  })

  it('fold, measures again where its window moves in the same change that takes the key window from it', async () => {
    let left = 80
    Element.prototype.getBoundingClientRect = function () {
      const at = this.classList.contains('desk-split') ? left : 0
      return { left: at, top: 0, right: at + 700, bottom: 700, width: 700, height: 700, x: at, y: 0, toJSON: () => ({}) } as DOMRect
    }
    render(<div data-desk-window="w" data-focused=""><Split side={<p>side</p>} fold><p>main</p></Split></div>)
    const frame = document.querySelector<HTMLElement>('[data-desk-window]')!
    left = 150
    await act(async () => {
      // As a host's tile command does: the window moves, and another becomes key.
      frame.style.translate = '70px 0'
      frame.removeAttribute('data-focused')
      await new Promise(done => setTimeout(done))
    })
    expect(split().style.getPropertyValue('--desk-split-x')).toBe('150px')
  })

  it('fold, is not something floating: what is inside it is opened from itself, not from the split', () => {
    render(<Split side={<p>side</p>} fold><input aria-label="field" /></Split>)
    const field = screen.getByLabelText('field')
    expect(openedFrom(field)).toBe(field)
  })

  it('fold, stops measuring and drops what it measured as it turns off, and stops as it goes', () => {
    let left = 80
    Element.prototype.getBoundingClientRect = function () {
      const at = this.classList.contains('desk-split') ? left : 0
      return { left: at, top: 0, right: at + 700, bottom: 700, width: 700, height: 700, x: at, y: 0, toJSON: () => ({}) } as DOMRect
    }
    // How many observers watch the split's own box: one for its length always, one more for its place at a fold.
    let observing = 0
    vi.stubGlobal('ResizeObserver', class {
      mine = false
      observe(element: Element) {
        this.mine = element.classList.contains('desk-split')
        if (this.mine) observing++
      }
      disconnect() {
        if (this.mine) observing--
      }
    })
    const added = vi.spyOn(window, 'addEventListener')
    const removed = vi.spyOn(window, 'removeEventListener')
    const resizes = (spy: typeof added) => spy.mock.calls.filter(([type]) => type === 'resize').map(([, listener]) => listener)
    try {
      const { rerender, unmount } = render(<Split side={<p>side</p>} fold><p>main</p></Split>)
      expect(split().style.getPropertyValue('--desk-split-x')).toBe('80px')
      const mine = resizes(added)
      expect(observing).toBe(2)
      rerender(<Split side={<p>side</p>}><p>main</p></Split>)
      expect(split().style.getPropertyValue('--desk-split-x')).toBe('')
      expect(split().style.getPropertyValue('--desk-split-w')).toBe('')
      expect(observing).toBe(1)
      expect(resizes(removed)).toEqual(expect.arrayContaining(mine))
      left = 200
      act(() => void window.dispatchEvent(new Event('resize')))
      expect(split().style.getPropertyValue('--desk-split-x')).toBe('')
      rerender(<Split side={<p>side</p>} fold><p>main</p></Split>)
      expect(split().style.getPropertyValue('--desk-split-x')).toBe('200px')
      const again = resizes(added).filter(listener => !mine.includes(listener))
      unmount()
      expect(observing).toBe(0)
      expect(resizes(removed)).toEqual(expect.arrayContaining(again))
    } finally {
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
    }
  })

  it('fold, takes its gap from the hinge, not from gap', () => {
    render(<Split side={<p>side</p>} fold gap={24}><p>main</p></Split>)
    expect(split().style.getPropertyValue('--desk-split-gap')).toBe('')
    expect(split().dataset.gap).toBeUndefined()
  })

  it('declares the fold tokens, unset until the host sets them', () => {
    const root = parse([{ part: 'tokens', css: readFileSync('src/css/tokens.css', 'utf8') }]).filter(rule => rule.opened.includes(':root'))
    for (const token of ['--desk-fold-left', '--desk-fold-width', '--desk-fold-top', '--desk-fold-height']) {
      expect(root.find(rule => rule.decls.has(token))?.decls.get(token), token).toBe('initial')
    }
  })
})
