// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDesk } from '../../src/core/index.js'
import type { Look } from '../../src/core/look.js'
import { Button, Desktop, DeskProvider, useWindowProgress } from '../../src/react/index.js'

/*
 * jsdom does no layout, so the bar's widths are a model: the bar needs NEED px, plus the actions' width or
 * More's in their place, plus the count's words unless the bar is crowded. The real layout is measured in a
 * browser by `npm run check:titlebar`.
 */
const NEED = 200
const ACTIONS = 100
const MORE = 30
const COUNT = 40
let barWidth = 1000
let titleCut = 0
const observers = new Set<() => void>()

function needed(bar: Element) {
  return (
    NEED +
    (bar.querySelector('.desk-window-actions') ? ACTIONS : bar.querySelector('.desk-window-more') ? MORE : 0) +
    (bar.querySelector('.desk-window-progress') && !bar.hasAttribute('data-crowded') ? COUNT : 0)
  )
}

const saved = ['clientWidth', 'scrollWidth'].map(key => [key, Object.getOwnPropertyDescriptor(HTMLElement.prototype, key)] as const)
const frames = [globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame] as const

beforeEach(() => {
  barWidth = 1000
  titleCut = 0
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      if (this.classList.contains('desk-titlebar')) return barWidth
      if (this.classList.contains('desk-title')) return 80 - titleCut
      return 0
    },
  })
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
    configurable: true,
    get(this: HTMLElement) {
      if (this.classList.contains('desk-titlebar')) return Math.max(barWidth, needed(this))
      if (this.classList.contains('desk-title')) return 80
      return 0
    },
  })
  // A resize is checked at the next frame: here, at once.
  globalThis.requestAnimationFrame = callback => (callback(0), 0)
  globalThis.cancelAnimationFrame = () => {}
  globalThis.ResizeObserver = class {
    readonly callback: () => void
    constructor(callback: () => void) {
      this.callback = callback
    }
    observe() {
      observers.add(this.callback)
    }
    disconnect() {
      observers.delete(this.callback)
    }
    unobserve() {}
  } as unknown as typeof ResizeObserver
})

afterEach(() => {
  cleanup()
  observers.clear()
  for (const [key, descriptor] of saved) {
    if (descriptor) Object.defineProperty(HTMLElement.prototype, key, descriptor)
    else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[key]
  }
  delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver
  ;[globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame] = frames
})

/** The bar is now `width` wide: what a ResizeObserver would say. */
function resize(width: number) {
  barWidth = width
  act(() => observers.forEach(callback => callback()))
}

let refreshed = 0

function Counting() {
  useWindowProgress({ value: 3, max: 12, label: 'Steps done' })
  return <p>body</p>
}

function mount({ look = 'windows', actions = true, progress = false }: { look?: Look; actions?: boolean; progress?: boolean } = {}) {
  const desk = createDesk()
  desk.open('rides')
  refreshed = 0
  render(
    <DeskProvider desk={desk} look={look}>
      <Desktop
        layout="desktop"
        title={() => 'Rides'}
        note={() => 'GET /api/v1/rides'}
        actions={() => (actions ? <Button onClick={() => refreshed++}>Refresh</Button> : null)}
        renderWindow={() => (progress ? <Counting /> : <p>body</p>)}
      />
    </DeskProvider>,
  )
  return document.querySelector<HTMLElement>('.desk-titlebar')!
}

describe('a narrow title bar', () => {
  it('shows the actions in the bar while it has room for them', () => {
    mount()
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull()
  })

  it('folds the actions behind More when the bar lacks room, and lists them in its popover', () => {
    mount()
    resize(250)
    expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.getByRole('dialog', { name: 'More actions' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(refreshed).toBe(1)
    // A choice made there is done with, as from a menu.
    expect(screen.queryByRole('dialog', { name: 'More actions' })).toBeNull()
  })

  it('unfolds the actions only once the bar is as wide as it needed with them', () => {
    mount()
    resize(250)
    resize(NEED + ACTIONS - 1)
    expect(screen.getByRole('button', { name: 'More actions' })).toBeTruthy()
    resize(NEED + ACTIONS)
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull()
  })

  it('folds the actions when the title would be cut below its least, though nothing runs past the bar', () => {
    mount()
    titleCut = 30
    resize(1000)
    expect(screen.getByRole('button', { name: 'More actions' })).toBeTruthy()
  })

  it('crowds the bar once the actions are folded and it still lacks room: the count is still read out', () => {
    const bar = mount({ progress: true })
    resize(NEED + MORE + COUNT - 1)
    expect(screen.getByRole('button', { name: 'More actions' })).toBeTruthy()
    expect(bar.hasAttribute('data-crowded')).toBe(true)
    expect(screen.getByRole('progressbar', { name: 'Steps done' })).toBeTruthy()
    // Back out in the same order: the count's words first, then the actions.
    resize(NEED + MORE + COUNT)
    expect(bar.hasAttribute('data-crowded')).toBe(false)
    expect(screen.getByRole('button', { name: 'More actions' })).toBeTruthy()
    resize(NEED + ACTIONS + COUNT)
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy()
  })

  it('crowds a bar with no actions to fold straight away', () => {
    const bar = mount({ actions: false, progress: true })
    resize(NEED + COUNT - 1)
    expect(bar.hasAttribute('data-crowded')).toBe(true)
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull()
  })

  it('closes More when the bar widens under it, so it starts closed when it folds again', () => {
    mount()
    resize(250)
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    resize(1000)
    resize(250)
    expect(screen.queryByRole('dialog', { name: 'More actions' })).toBeNull()
  })

  it('puts a GNOME bar in three parts: the (i) and the way back, the heading, then the count, actions and controls', () => {
    const bar = mount({ look: 'gnome', progress: true })
    const parts = [...bar.children].map(child => child.className)
    expect(parts).toEqual(['desk-titlebar-start', 'desk-titlebar-heading', 'desk-titlebar-end'])
    const end = bar.querySelector('.desk-titlebar-end')!
    expect([...end.children].map(child => child.className)).toEqual(['desk-window-progress', 'desk-window-actions', 'desk-controls'])
  })
})
