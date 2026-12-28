// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Split } from '../../src/react/index.js'

/*
 * Two panels in one window, with the edge between them to drag. jsdom has no layout, so the side
 * panel says how wide it is drawn.
 */

afterEach(() => {
  cleanup()
  localStorage.clear()
})

let drawn = 280
beforeEach(() => {
  drawn = 280
  Element.prototype.setPointerCapture = () => {}
  // The side panel is `drawn` across whichever way it is laid out: jsdom has no layout to say.
  Element.prototype.getBoundingClientRect = function () {
    const size = this.hasAttribute('data-side') ? drawn : 0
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
  afterEach(() => vi.restoreAllMocks())

  // A scroll bar that takes 15 px, as Windows' does: the probe's content is 15 px narrower than the probe.
  const classicBars = () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(85)
  }

  it('adds the bar’s room to its minimum, and to a size below that', () => {
    classicBars()
    render(<Split side={<p>side</p>} size={210} min={200} sideScrolls><p>main</p></Split>)
    expect(edge().getAttribute('aria-valuemin')).toBe('215')
    expect(size()).toBe('min(215px, 50%)')
    act(() => void fireEvent.keyDown(edge(), { key: 'ArrowRight' }))
    act(() => void fireEvent.keyDown(edge(), { key: 'Home' }))
    expect(size()).toBe('min(215px, 50%)')
  })

  it('keeps its size where that is already wide enough', () => {
    classicBars()
    render(<Split side={<p>side</p>} size={280} min={200} sideScrolls><p>main</p></Split>)
    expect(size()).toBe('min(280px, 50%)')
  })

  it('adds nothing one above the other, where the bar takes width, not the height that is sized', () => {
    classicBars()
    render(<Split side={<p>side</p>} orientation="vertical" size={210} min={200} sideScrolls><p>main</p></Split>)
    expect(edge().getAttribute('aria-valuemin')).toBe('200')
    expect(size()).toBe('min(210px, 50%)')
  })

  it('adds nothing unless asked', () => {
    classicBars()
    render(<Split side={<p>side</p>} size={210} min={200}><p>main</p></Split>)
    expect(edge().getAttribute('aria-valuemin')).toBe('200')
    expect(size()).toBe('min(210px, 50%)')
  })
})
