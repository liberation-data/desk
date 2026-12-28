// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDesk, setTextScale, showTextScale, THEME_CHANGE } from '../../src/core/index.js'
import type { Look } from '../../src/core/look.js'
import { StrictMode, useState } from 'react'
import { Button, Desktop, DeskProvider, useWindowBack, useWindowNote, useWindowProgress } from '../../src/react/index.js'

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
// What a longer note asks of the bar beyond NEED.
let extra = 0
const observers = new Set<() => void>()
// What each observer watches, so a test can say one element changed size and not the bar.
const watching = new Map<Element, () => void>()

function needed(bar: Element) {
  return (
    NEED +
    extra +
    (bar.querySelector('.desk-window-actions') ? ACTIONS : bar.querySelector('.desk-window-more') ? MORE : 0) +
    (bar.querySelector('.desk-window-progress') && !bar.hasAttribute('data-crowded') ? COUNT : 0)
  )
}

const saved = ['clientWidth', 'scrollWidth'].map(key => [key, Object.getOwnPropertyDescriptor(HTMLElement.prototype, key)] as const)
const frames = [globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame] as const

beforeEach(() => {
  barWidth = 1000
  titleCut = 0
  extra = 0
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
    observe(target: Element) {
      observers.add(this.callback)
      watching.set(target, this.callback)
    }
    disconnect() {
      observers.delete(this.callback)
      for (const [target, callback] of watching) if (callback === this.callback) watching.delete(target)
    }
    unobserve(target: Element) {
      if (watching.get(target) === this.callback) watching.delete(target)
    }
  } as unknown as typeof ResizeObserver
})

afterEach(() => {
  cleanup()
  observers.clear()
  watching.clear()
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

  it('neither moves nor zooms the window from inside the More popover, which React counts as in the bar', () => {
    const desk = createDesk()
    desk.open('rides')
    render(
      <DeskProvider desk={desk} look="windows">
        <Desktop layout="desktop" title={() => 'Rides'} actions={() => <Button>Refresh</Button>} renderWindow={() => <p>body</p>} />
      </DeskProvider>,
    )
    resize(250)
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    const list = screen.getByRole('dialog', { name: 'More actions' }).querySelector('.desk-window-actions')!
    const mode = desk.getState().windows[0]?.mode
    expect(fireEvent.pointerDown(list, { button: 0, clientX: 10, clientY: 10, pointerId: 1 })).toBe(true)
    act(() => void fireEvent.doubleClick(list))
    expect(desk.getState().windows[0]?.mode).toBe(mode)
  })

  it('closes More when the bar widens under it, so it starts closed when it folds again', () => {
    mount()
    resize(250)
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
    resize(1000)
    resize(250)
    expect(screen.queryByRole('dialog', { name: 'More actions' })).toBeNull()
  })

  it.each([false, true])('folds when an action grows on its own, though the bar stays the same width (StrictMode: %s)', strict => {
    let setBusy: (busy: boolean) => void = () => {}
    function Refresh() {
      const [busy, set] = useState(false)
      setBusy = set
      return <Button>{busy ? 'Refreshing…' : 'Refresh'}</Button>
    }
    const desk = createDesk()
    desk.open('rides')
    const desktop = (
      <DeskProvider desk={desk} look="windows">
        <Desktop layout="desktop" title={() => 'Rides'} actions={() => <Refresh />} renderWindow={() => <p>body</p>} />
      </DeskProvider>
    )
    // StrictMode sets the hook up, takes it down and sets it up again: the second observer must watch the actions too.
    render(strict ? <StrictMode>{desktop}</StrictMode> : desktop)
    resize(NEED + ACTIONS)
    const actions = document.querySelector('.desk-window-actions')!
    // Its longer label needs more than the bar has: only the actions say they changed size.
    extra = 40
    act(() => setBusy(true))
    act(() => watching.get(actions)?.())
    expect(screen.getByRole('button', { name: 'More actions' })).toBeTruthy()
  })

  it('puts a GNOME bar in three parts: the (i) and the way back, the heading, then the count, actions and controls', () => {
    const bar = mount({ look: 'gnome', progress: true })
    const parts = [...bar.children].map(child => child.className)
    expect(parts).toEqual(['desk-titlebar-start', 'desk-titlebar-heading', 'desk-titlebar-end'])
    const end = bar.querySelector('.desk-titlebar-end')!
    expect([...end.children].map(child => child.className)).toEqual(['desk-window-progress', 'desk-window-actions', 'desk-controls'])
  })

  it('puts the way back at the start of a GNOME bar, after the (i), so Tab meets them in the order they are seen', () => {
    function Ride() {
      useWindowBack({ label: 'Rides', title: 'Dandenongs loop', onBack: () => {} })
      return <p>body</p>
    }
    const desk = createDesk()
    desk.open('rides')
    render(
      <DeskProvider desk={desk} look="gnome">
        <Desktop layout="desktop" title={() => 'Rides'} info={() => 'Rides logged.'} renderWindow={() => <Ride />} />
      </DeskProvider>,
    )
    const start = document.querySelector('.desk-titlebar-start')!
    expect([...start.querySelectorAll('button')].map(button => button.getAttribute('aria-label'))).toEqual(['About Rides', 'Back to Rides'])
    expect(document.querySelector('.desk-titlebar-heading')!.textContent).toBe('Dandenongs loop')
  })
})

describe('a title bar whose steps change while folded', () => {
  function Rides({ actions }: { actions: boolean }) {
    return (
      <Desktop
        layout="desktop"
        title={() => 'Rides'}
        actions={() => (actions ? <Button>Refresh</Button> : null)}
        renderWindow={() => <p>body</p>}
      />
    )
  }

  it('starts again from nothing folded when the actions go, rather than calling the bar crowded', () => {
    const desk = createDesk()
    desk.open('rides')
    const { rerender } = render(<DeskProvider desk={desk} look="windows"><Rides actions /></DeskProvider>)
    resize(250)
    expect(screen.getByRole('button', { name: 'More actions' })).toBeTruthy()
    rerender(<DeskProvider desk={desk} look="windows"><Rides actions={false} /></DeskProvider>)
    expect(document.querySelector('.desk-titlebar')!.hasAttribute('data-crowded')).toBe(false)
  })

  it('starts again when the look changes, so a bar folded in one look unfolds in a roomier one', () => {
    const desk = createDesk()
    desk.open('rides')
    const { rerender } = render(<DeskProvider desk={desk} look="windows"><Rides actions /></DeskProvider>)
    // Folded with this look's needs counted in.
    extra = 60
    resize(NEED + ACTIONS + 30)
    expect(screen.getByRole('button', { name: 'More actions' })).toBeTruthy()
    // The new look needs less, and the bar has room for the actions in it.
    extra = 0
    rerender(<DeskProvider desk={desk} look="mac"><Rides actions /></DeskProvider>)
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy()
  })

  it('starts again when the text gets smaller, so a bar folded at a larger size unfolds', async () => {
    const desk = createDesk()
    desk.open('rides')
    render(<DeskProvider desk={desk}><Rides actions /></DeskProvider>)
    const size = document.createElement('style')
    size.textContent = '.desk-title { font-size: 20px }'
    document.head.append(size)
    try {
      // Folded at the larger size, which needed more than the bar has.
      extra = 60
      resize(NEED + ACTIONS + 30)
      expect(screen.getByRole('button', { name: 'More actions' })).toBeTruthy()
      // Smaller text needs less, but the bar is no wider and nothing renders: only the theme change says so.
      extra = 0
      size.textContent = '.desk-title { font-size: 14px }'
      await act(async () => void document.dispatchEvent(new CustomEvent(THEME_CHANGE)))
      expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy()
    } finally {
      size.remove()
    }
  })

  it('folds for larger text as the theme change is told, not a frame later, so no label shows cut meanwhile (desk#496)', async () => {
    const desk = createDesk()
    desk.open('rides')
    render(<DeskProvider desk={desk}><Rides actions /></DeskProvider>)
    resize(NEED + ACTIONS + 30)
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy()
    // Frames held back, as in a hidden window: only what the theme change does itself counts.
    const held: FrameRequestCallback[] = []
    globalThis.requestAnimationFrame = callback => (held.push(callback), held.length)
    globalThis.cancelAnimationFrame = () => {}
    const size = document.createElement('style')
    size.textContent = '.desk-title { font-size: 20px }'
    document.head.append(size)
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean | undefined }
    const acting = env.IS_REACT_ACT_ENVIRONMENT
    // Not in act, which would flush the fold however late React left it: a host's theme comes with no other render.
    env.IS_REACT_ACT_ENVIRONMENT = false
    try {
      extra = 60
      document.dispatchEvent(new CustomEvent(THEME_CHANGE))
      await Promise.resolve()
      expect(screen.queryByRole('button', { name: 'More actions' })).toBeTruthy()
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = acting
      size.remove()
    }
  })

  it('folds for larger text from Ctrl+= before the browser can paint: by the end of the key press, its microtasks too (desk#496)', async () => {
    const desk = createDesk()
    desk.open('rides')
    render(<DeskProvider desk={desk}><Rides actions /></DeskProvider>)
    resize(NEED + ACTIONS + 30)
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy()
    globalThis.requestAnimationFrame = () => 1
    globalThis.cancelAnimationFrame = () => {}
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean | undefined }
    const acting = env.IS_REACT_ACT_ENVIRONMENT
    // Not in act, which would flush any update however React scheduled it: only the key's task and its microtasks run.
    env.IS_REACT_ACT_ENVIRONMENT = false
    try {
      extra = 60
      dispatchEvent(new KeyboardEvent('keydown', { key: '=', ctrlKey: true }))
      for (let i = 0; i < 5; i++) await Promise.resolve()
      expect(screen.queryByRole('button', { name: 'More actions' })).toBeTruthy()
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = acting
      await act(async () => {
        setTextScale(1)
        showTextScale(1)
      })
    }
  })

  it('stops listening for theme changes once the window goes', () => {
    const desk = createDesk()
    desk.open('rides')
    const view = render(<DeskProvider desk={desk}><Rides actions /></DeskProvider>)
    const added = new Set<EventListenerOrEventListenerObject>()
    const add = document.addEventListener.bind(document)
    const remove = document.removeEventListener.bind(document)
    document.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: unknown) => {
      if (type === THEME_CHANGE) added.add(listener)
      add(type, listener, options as AddEventListenerOptions)
    }) as typeof document.addEventListener
    document.removeEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: unknown) => {
      if (type === THEME_CHANGE) added.delete(listener)
      remove(type, listener, options as EventListenerOptions)
    }) as typeof document.removeEventListener
    try {
      view.rerender(<DeskProvider desk={desk}><Rides actions key="again" /></DeskProvider>)
      expect(added.size).toBe(1)
      view.unmount()
      expect(added.size).toBe(0)
    } finally {
      document.addEventListener = add
      document.removeEventListener = remove
    }
  })

  it('folds as it renders where there is no ResizeObserver', () => {
    delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver
    barWidth = 250
    mount()
    expect(screen.getByRole('button', { name: 'More actions' })).toBeTruthy()
  })

  it('puts focus on More when the actions fold under it, and on the first action when they unfold', () => {
    mount()
    screen.getByRole('button', { name: 'Refresh' }).focus()
    resize(250)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'More actions' }))
    resize(1000)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Refresh' }))
  })

  it('leaves focus where it is when it was not in the actions', () => {
    mount()
    screen.getByRole('button', { name: 'Close' }).focus()
    resize(250)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' }))
  })

  it('starts again when the note changes, so a bar folded for a long note unfolds for a short one', () => {
    let setNote: (note: string) => void = () => {}
    function Noting() {
      const [note, set] = useState('a long note')
      setNote = set
      useWindowNote(note)
      return <p>body</p>
    }
    const desk = createDesk()
    desk.open('rides')
    render(
      <DeskProvider desk={desk} look="windows">
        <Desktop layout="desktop" title={() => 'Rides'} actions={() => <Button>Refresh</Button>} renderWindow={() => <Noting />} />
      </DeskProvider>,
    )
    // Folded with the long note's needs counted in.
    extra = 60
    resize(NEED + ACTIONS + 30)
    expect(screen.getByRole('button', { name: 'More actions' })).toBeTruthy()
    // The note is short now, and the bar has room for the actions again.
    extra = 0
    act(() => setNote('short'))
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy()
  })

  it('starts again when a note that is not plain text changes', () => {
    let setRows: (rows: number) => void = () => {}
    function Noting() {
      const [rows, set] = useState(1200)
      setRows = set
      useWindowNote(<code>{rows} rows</code>)
      return <p>body</p>
    }
    const desk = createDesk()
    desk.open('rides')
    render(
      <DeskProvider desk={desk} look="windows">
        <Desktop layout="desktop" title={() => 'Rides'} actions={() => <Button>Refresh</Button>} renderWindow={() => <Noting />} />
      </DeskProvider>,
    )
    extra = 60
    resize(NEED + ACTIONS + 30)
    expect(screen.getByRole('button', { name: 'More actions' })).toBeTruthy()
    extra = 0
    act(() => setRows(3))
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy()
  })

  it('starts again when the count ends, so the note and the actions come back to a bar with room for them', () => {
    let setDone: (done: boolean) => void = () => {}
    function Counting() {
      const [done, set] = useState(false)
      setDone = set
      useWindowProgress(done ? null : { value: 3, max: 12, label: 'Steps done' })
      return <p>body</p>
    }
    const desk = createDesk()
    desk.open('rides')
    render(
      <DeskProvider desk={desk} look="windows">
        <Desktop layout="desktop" title={() => 'Rides'} note={() => 'GET /api/v1/rides'} actions={() => <Button>Refresh</Button>} renderWindow={() => <Counting />} />
      </DeskProvider>,
    )
    resize(NEED + MORE + COUNT - 1)
    const bar = document.querySelector('.desk-titlebar')!
    expect(bar.hasAttribute('data-crowded')).toBe(true)
    // The count is done and gone: without it the bar has room for the note and the actions.
    resize(NEED + ACTIONS)
    act(() => setDone(true))
    expect(bar.hasAttribute('data-crowded')).toBe(false)
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy()
  })
})
