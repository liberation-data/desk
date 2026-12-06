// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { canPerform, createDesk, DeskCommands, focusedId, perform } from '../../src/core/index.js'
import type { Desk, Frame } from '../../src/core/index.js'
import { Desktop, DeskProvider } from '../../src/react/index.js'
import { arrangement } from '../../src/react/arrange.js'

const AREA = { x: 0, y: 0, width: 1000, height: 700, gap: 0 }
const LIMITS = { minWidth: 240, minHeight: 160 }

describe('where Arrange puts windows', () => {
  it('fills the area with one', () => {
    expect(arrangement(['a'], 'a', null, AREA, LIMITS)).toEqual({ a: { x: 0, y: 0, width: 1000, height: 700 } })
  })

  it('puts two side by side, the focused one first', () => {
    expect(arrangement(['a', 'b'], 'b', 'a', AREA, LIMITS)).toEqual({
      b: { x: 0, y: 0, width: 500, height: 700 },
      a: { x: 500, y: 0, width: 500, height: 700 },
    })
  })

  it('gives three one tall place and two stacked, leaving the gap between them', () => {
    const frames = arrangement(['a', 'b', 'c'], 'a', null, { ...AREA, gap: 10 }, LIMITS)
    expect(frames).toEqual({
      a: { x: 0, y: 0, width: 495, height: 700 },
      b: { x: 505, y: 0, width: 495, height: 345 },
      c: { x: 505, y: 355, width: 495, height: 345 },
    })
  })

  it('makes a 2 × 2 grid of four', () => {
    const frames = arrangement(['a', 'b', 'c', 'd'], 'a', null, AREA, LIMITS)
    expect(Object.values(frames).map(f => [f.x, f.y])).toEqual([[0, 0], [500, 0], [0, 350], [500, 350]])
  })

  it('does not depend on where windows are, or on which was used before the focused one', () => {
    const once = arrangement(['a', 'b', 'c', 'd', 'e'], 'a', 'c', AREA, LIMITS)
    const again = arrangement(['a', 'b', 'c', 'd', 'e'], 'a', 'e', AREA, LIMITS)
    expect(again).toEqual(once)
  })

  it('shares the area between the two most recent when a grid would be too small, and cascades the rest over the second half', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']
    const frames = arrangement(ids, 'c', 'h', { ...AREA, width: 700, height: 500 }, LIMITS)
    expect(frames.c).toEqual({ x: 0, y: 0, width: 350, height: 500 })
    expect(frames.h).toEqual({ x: 350, y: 0, width: 350, height: 500 })
    const rest = ids.filter(id => id !== 'c' && id !== 'h').map(id => frames[id] as Frame)
    expect(rest.every(f => f.x >= 350)).toBe(true)
    expect(new Set(rest.slice(0, 6).map(f => `${f.x},${f.y}`)).size).toBe(6)
  })

  it('keeps every cascaded window inside the area, the last of the cascade too', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']
    const area = { ...AREA, width: 700, height: 500, gap: 8 }
    const frames = Object.values(arrangement(ids, 'c', 'h', area, LIMITS))
    for (const f of frames) {
      expect(f.x + f.width).toBeLessThanOrEqual(area.width)
      expect(f.y + f.height).toBeLessThanOrEqual(area.height)
    }
    expect(new Set(frames.map(f => `${f.x},${f.y}`)).size).toBe(8)
  })
})

describe('the Arrange command', () => {
  afterEach(cleanup)
  // The stage's size; a test that shrinks the desk changes it.
  let stage = { width: 1000, height: 700 }
  beforeEach(() => {
    stage = { width: 1000, height: 700 }
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return this.hasAttribute('data-desk-stage') ? stage.width : 0 } })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get() { return this.hasAttribute('data-desk-stage') ? stage.height : 0 } })
  })

  const mount = (): Desk => {
    const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    render(
      <DeskProvider desk={desk}>
        <Desktop title={id => id} renderWindow={id => <p>{id}</p>} />
      </DeskProvider>,
    )
    return desk
  }

  it('is offered for two windows or more, and for one that is free', () => {
    const desk = mount()
    act(() => desk.open('a'))
    expect(canPerform(desk, DeskCommands.arrange)).toBe(false)
    act(() => desk.float('a'))
    expect(canPerform(desk, DeskCommands.arrange)).toBe(true)
    act(() => {
      desk.fill('a')
      desk.open('b')
    })
    expect(canPerform(desk, DeskCommands.arrange)).toBe(true)
  })

  it('fills the desk with a single free window', () => {
    const desk = mount()
    act(() => desk.open('a', { frame: { x: 40, y: 40, width: 300, height: 300 } }))
    act(() => void perform(desk, DeskCommands.arrange))
    expect(desk.getState().windows[0]?.mode).toBe('filled')
  })

  it('puts two layered windows side by side', () => {
    const desk = mount()
    act(() => {
      desk.open('a')
      desk.open('b')
    })
    act(() => void perform(desk, DeskCommands.arrange))
    expect(desk.getState().windows).toEqual([
      { id: 'a', mode: 'floating', frame: { x: 500, y: 0, width: 500, height: 700 } },
      { id: 'b', mode: 'floating', frame: { x: 0, y: 0, width: 500, height: 700 } },
    ])
  })

  it('places three as windows that can be moved again, keeping focus where it was', () => {
    const desk = mount()
    act(() => {
      desk.open('a')
      desk.open('b')
      desk.open('c')
      desk.focus('b')
    })
    act(() => void perform(desk, DeskCommands.arrange))
    const { windows } = desk.getState()
    expect(windows.every(w => w.mode === 'floating')).toBe(true)
    expect(windows.find(w => w.id === 'b')).toMatchObject({ frame: { x: 0, y: 0, width: 500, height: 700 } })
    expect(focusedId(desk.getState())).toBe('b')
  })

  // The desk shrinking under the windows, as when an external display is unplugged; the window's resize stands in
  // for the stage's own where there is no ResizeObserver.
  const shrink = async (width: number, height: number) => {
    stage = { width, height }
    await act(async () => {
      dispatchEvent(new Event('resize'))
      await new Promise(resolve => requestAnimationFrame(resolve))
    })
  }

  it('brings one window back onto a desk that shrank, leaving the other where it was', async () => {
    const desk = mount()
    act(() => {
      desk.open('a', { frame: { x: 0, y: 0, width: 300, height: 300 } })
      desk.open('b', { frame: { x: 800, y: 0, width: 400, height: 300 } })
    })
    await shrink(900, 700)
    const [a, b] = desk.getState().windows
    expect(a).toEqual({ id: 'a', mode: 'floating', frame: { x: 0, y: 0, width: 300, height: 300 } })
    expect(b).toMatchObject({ mode: 'floating', frame: { width: 400, height: 300 } })
    const frame = (b as { frame: Frame }).frame
    expect(frame.x + frame.width).toBeLessThanOrEqual(900)
  })

  it('lays the windows out again when more than one had to be made smaller', async () => {
    const desk = mount()
    act(() => {
      desk.open('a', { frame: { x: 0, y: 0, width: 900, height: 600 } })
      desk.open('b', { frame: { x: 100, y: 50, width: 900, height: 600 } })
    })
    await shrink(600, 400)
    expect(desk.getState().windows).toEqual([
      { id: 'a', mode: 'floating', frame: { x: 300, y: 0, width: 300, height: 400 } },
      { id: 'b', mode: 'floating', frame: { x: 0, y: 0, width: 300, height: 400 } },
    ])
  })
})
