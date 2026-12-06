// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode, useLayoutEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDesk, DeskCommands, perform, syncWithLocation } from '../../src/core/index.js'
import type { Desk, DeskOptions, WindowLimits } from '../../src/core/index.js'
import { Desktop, DeskProvider } from '../../src/react/index.js'
import type { DesktopProps } from '../../src/react/index.js'

/* jsdom has no layout, so the stage says how big it is, and its padding comes from a stylesheet. */
let stage = { width: 0, height: 0 }
/* Every observer made: the stage's is one of several (a title bar watches its own width too). */
const observers: (() => void)[] = []
let style: HTMLStyleElement

beforeEach(() => {
  stage = { width: 1920, height: 1032 }
  observers.length = 0
  style = document.head.appendChild(document.createElement('style'))
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return this.hasAttribute('data-desk-stage') ? stage.width : 0 } })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get() { return this.hasAttribute('data-desk-stage') ? stage.height : 0 } })
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { observers.push(callback) }
    observe() {}
    disconnect() {}
  })
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => (run(), 0))
})

afterEach(() => {
  cleanup()
  style.remove()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
  Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight')
  window.location.hash = ''
})

const limits = (id: string): WindowLimits | null => (id.startsWith('form') ? { preferredWidth: 480, preferredHeight: 400 } : null)

const tree = (desk: Desk, props: Partial<DesktopProps> = {}) => (
  <DeskProvider desk={desk}>
    <Desktop layout="desktop" title={id => id} renderWindow={id => <p>{id}</p>} {...props} />
  </DeskProvider>
)
const mount = (props: Partial<DesktopProps> = { limits }, options: DeskOptions = {}) => {
  const desk = createDesk(options)
  return { desk, ...render(tree(desk, props)) }
}
const frameOf = (desk: Desk, id: string) => {
  const w = desk.getState().windows.find(w => w.id === id)
  return w?.mode === 'floating' ? [w.frame.x, w.frame.y, w.frame.width, w.frame.height] : w?.mode
}
const MIDDLE = [720, 316, 480, 400]

describe('a preferred size given to <Desktop>', () => {
  it('reaches the desk, so whatever opens the window opens it free', () => {
    const { desk } = mount()
    act(() => desk.open('form'))
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
    const drawn = screen.getByRole('region', { name: 'form' }).style
    expect([drawn.left, drawn.top, drawn.width, drawn.height]).toEqual(['720px', '316px', '480px', '400px'])
  })

  it('limits nothing: no maximum or minimum is drawn, free or filling', () => {
    const { desk } = mount()
    act(() => desk.open('form'))
    const drawn = () => screen.getByRole('region', { name: 'form' }).style
    expect([drawn().maxWidth, drawn().maxHeight, drawn().minWidth, drawn().minHeight]).toEqual(['', '', '', ''])
    act(() => desk.fill('form'))
    expect([drawn().maxWidth, drawn().margin]).toEqual(['', ''])
  })

  it('places a window opened before there was a Desktop, before anyone sees it', () => {
    const desk = createDesk()
    desk.open('form')
    render(tree(desk, { limits }))
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
  })

  it('places one opened by a window as it first appears', () => {
    const desk = createDesk()
    desk.open('rides')
    const Opens = () => {
      useLayoutEffect(() => desk.open('form'), [])
      return null
    }
    render(tree(desk, { limits, renderWindow: id => (id === 'rides' ? <Opens /> : null) }))
    expect(frameOf(desk, 'form')).toEqual([48, 44, 480, 400])
  })

  it('places one opened while the desk was hidden, when it is shown', () => {
    stage = { width: 0, height: 0 }
    const { desk } = mount()
    act(() => desk.open('form'))
    expect(frameOf(desk, 'form')).toBe('filled')
    stage = { width: 1920, height: 1032 }
    act(() => observers.forEach(observed => observed()))
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
  })

  it('waits rather than guess when the Desktop has gone, and places it when it is back', () => {
    const { desk, unmount } = mount()
    unmount()
    desk.open('form')
    expect(frameOf(desk, 'form')).toBe('filled')
    render(tree(desk, { limits }))
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
  })

  it('keeps clear of the dock and the padding', () => {
    style.textContent = '[data-desk-stage] { padding: 20px 20px 120px 100px }'
    const { desk } = mount()
    act(() => desk.open('form'))
    // 100 to 1900 across, 20 to 912 down.
    expect(frameOf(desk, 'form')).toEqual([760, 266, 480, 400])
  })

  it('uses the space a menu bar drawn by the shell leaves it', () => {
    const { desk } = mount()
    stage = { width: 1920, height: 1060 }
    act(() => desk.open('form'))
    expect(frameOf(desk, 'form')).toEqual([720, 330, 480, 400])
  })

  it('follows a limits function that changes, without moving what is open', () => {
    const { desk, rerender } = mount({ limits: () => null })
    act(() => desk.open('form'))
    rerender(tree(desk, { limits }))
    expect(frameOf(desk, 'form')).toBe('filled')
    act(() => desk.openInstance('form'))
    expect(frameOf(desk, 'form#2')).toEqual([48, 44, 480, 400])
  })

  it('opens two in one tick beside each other', () => {
    const { desk } = mount()
    act(() => {
      desk.open('form')
      desk.openInstance('form')
    })
    expect([frameOf(desk, 'form'), frameOf(desk, 'form#2')]).toEqual([MIDDLE, [1216, 316, 480, 400]])
  })

  it('places one from a URL under StrictMode, which runs every effect twice', () => {
    window.location.hash = '#w=form~'
    const desk = createDesk()
    const App = () => {
      useLayoutEffect(() => syncWithLocation(desk, () => stage, { isKnown: () => true }), [])
      return tree(desk, { limits })
    }
    render(<StrictMode><App /></StrictMode>)
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
  })

  it('is arranged as any other window', () => {
    const { desk } = mount()
    act(() => {
      desk.open('form')
      desk.open('rides')
    })
    act(() => void perform(desk, DeskCommands.arrange))
    expect(frameOf(desk, 'form')).toEqual([960, 0, 960, 1032])
    expect(frameOf(desk, 'rides')).toEqual([0, 0, 960, 1032])
  })

  it('zooms to fill and back from its title bar', () => {
    const { desk } = mount()
    act(() => desk.open('form'))
    const bar = document.querySelector('.desk-titlebar')!
    fireEvent.doubleClick(bar)
    expect(frameOf(desk, 'form')).toBe('filled')
    fireEvent.doubleClick(bar)
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
  })

  it('still shows one window at a time on touch, over the whole screen', () => {
    const { desk } = mount({ limits, layout: 'fullscreen' })
    act(() => {
      desk.open('rides')
      desk.open('form')
    })
    const form = document.querySelector<HTMLElement>('[data-desk-window="form"]')!
    expect(form.dataset.mode).toBe('fullscreen')
    expect([form.style.left, form.style.width, form.style.height]).toEqual(['', '', ''])
    expect(document.querySelector<HTMLElement>('[data-desk-window="rides"]')!.dataset.hidden).toBe('true')
  })

  it('is placed from the left in a page that runs right to left, where its frame is drawn', () => {
    document.documentElement.dir = 'rtl'
    const { desk } = mount()
    act(() => {
      desk.open('form')
      desk.openInstance('form')
    })
    expect(frameOf(desk, 'form#2')).toEqual([1216, 316, 480, 400])
    document.documentElement.dir = ''
  })
})

describe('limits given to the desk', () => {
  const given = (id: string): WindowLimits | null => (id === 'form' ? { preferredWidth: 480, preferredHeight: 400, maxWidth: 600 } : null)

  it('are what <Desktop> draws, when it is given none of its own', () => {
    const { desk } = mount({}, { limits: given })
    act(() => desk.open('form'))
    expect(frameOf(desk, 'form')).toEqual(MIDDLE)
    expect(screen.getByRole('region', { name: 'form' }).style.maxWidth).toBe('600px')
  })

  it('give way to those <Desktop> has', () => {
    const { desk } = mount({ limits: () => null }, { limits: given })
    act(() => desk.open('form'))
    expect(frameOf(desk, 'form')).toBe('filled')
    expect(screen.getByRole('region', { name: 'form' }).style.maxWidth).toBe('')
  })
})
