// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDesk, focusedId } from '../../src/core/index.js'
import { Desktop, Dock, DeskProvider, dockAbout, dockItem, dockSeparator, dockSettings, dockStack, Sheet } from '../../src/react/index.js'
import type { DockEntry, DockSide } from '../../src/react/index.js'
import { hostDockModel, selectDockItem } from '../../src/react/hostDock.js'
import { beats, inMedia, parse, PARTS, SEPARATE, subject } from '../stylesheet.js'

// A drag swallows the click that ends it, until a zero-delay timer drops the listener: let that timer run, so a
// test that drags cannot eat the first click of the test after it.
afterEach(async () => {
  cleanup()
  await new Promise(resolve => setTimeout(resolve, 0))
})

const icon = <svg />

function mount(entries: readonly DockEntry[], side?: DockSide) {
  const desk = createDesk()
  render(
    <DeskProvider desk={desk}>
      <Dock entries={entries} {...(side ? { side } : {})} />
    </DeskProvider>,
  )
  return desk
}

const ENTRIES: readonly DockEntry[] = [
  dockItem({ id: 'rides', label: 'Rides', icon }),
  dockItem({ id: 'service', label: 'Service', icon, badge: 2 }),
  dockSeparator('sep'),
  dockStack({
    id: 'garage',
    label: 'Garage',
    items: [
      { id: 'bikes', label: 'Bikes', icon, description: 'Every bike you own' },
      { id: 'parts', label: 'Parts', icon },
    ],
  }),
]

const dock = () => screen.getByRole('toolbar', { name: 'Dock' })

describe('Dock', () => {
  it('opens an item’s window and marks it running and focused', () => {
    const desk = mount(ENTRIES)
    const rides = within(dock()).getByRole('button', { name: 'Rides' })
    fireEvent.click(rides)
    expect(focusedId(desk.getState())).toBe('rides')
    expect(rides.dataset.running).toBe('true')
    expect(rides.dataset.focused).toBe('true')
  })

  it('drops the focus mark but keeps the running mark when another window takes focus', () => {
    const desk = mount(ENTRIES)
    act(() => {
      desk.open('rides')
      desk.open('service')
    })
    const rides = within(dock()).getByRole('button', { name: 'Rides' })
    expect(rides.dataset.running).toBe('true')
    expect(rides.dataset.focused).toBeUndefined()
  })

  it('opens a different window when the item names one', () => {
    const desk = mount([dockItem({ id: 'map', label: 'Map', icon, window: 'routes' })])
    fireEvent.click(screen.getByRole('button', { name: 'Map' }))
    expect(focusedId(desk.getState())).toBe('routes')
  })

  it('marks an item that opens one window of a kind running and focused while that window is, and not for another of the kind', () => {
    const desk = mount([dockItem({ id: 'app#rides', label: 'Rides', icon }), dockItem({ id: 'app#notes', label: 'Notes', icon })])
    const rides = within(dock()).getByRole('button', { name: 'Rides' })
    const notes = within(dock()).getByRole('button', { name: 'Notes' })
    fireEvent.click(rides)
    expect(focusedId(desk.getState())).toBe('app#rides')
    expect(rides.dataset.running).toBe('true')
    expect(rides.dataset.focused).toBe('true')
    expect(notes.dataset.running).toBeUndefined()
    expect(notes.dataset.focused).toBeUndefined()
  })

  it('calls onSelect instead of opening a window', () => {
    const onSelect = vi.fn()
    const desk = mount([dockItem({ id: 'search', label: 'Search', icon, onSelect })])
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(onSelect).toHaveBeenCalledOnce()
    expect(desk.getState().windows).toHaveLength(0)
  })

  it('shows a badge', () => {
    mount(ENTRIES)
    expect(within(dock()).getByRole('button', { name: 'Service' }).textContent).toContain('2')
  })

  it('fans a stack out, opens the chosen window, and folds away', () => {
    const desk = mount(ENTRIES)
    const garage = screen.getByRole('button', { name: 'Garage' })
    expect(garage.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(garage)
    const panel = screen.getByRole('dialog', { name: 'Garage' })
    expect(garage.getAttribute('aria-expanded')).toBe('true')
    expect(within(panel).getByText('Every bike you own')).toBeTruthy()
    fireEvent.click(within(panel).getByRole('button', { name: /Parts/ }))
    expect(focusedId(desk.getState())).toBe('parts')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(garage.dataset.running).toBe('true')
  })

  it('focuses the first item when a stack opens, and Escape returns focus to the stack', () => {
    mount(ENTRIES)
    const garage = screen.getByRole('button', { name: 'Garage' })
    fireEvent.click(garage)
    const panel = screen.getByRole('dialog', { name: 'Garage' })
    expect(document.activeElement).toBe(within(panel).getByRole('button', { name: /Bikes/ }))
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(garage)
  })

  it('folds a stack away on Escape while a window has a sheet up, and leaves the sheet: the stack is in front of it', () => {
    const desk = createDesk()
    desk.open('rides')
    const onDismiss = vi.fn()
    render(
      <DeskProvider desk={desk}>
        <Desktop title={id => id} renderWindow={() => <Sheet open onDismiss={onDismiss} title="Export rides" />} />
        <Dock entries={ENTRIES} />
      </DeskProvider>,
    )
    const garage = screen.getByRole('button', { name: 'Garage' })
    fireEvent.click(garage)
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Garage' })).toBeNull()
    expect(document.activeElement).toBe(garage)
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('moves among a stack’s items with every arrow key, and never out into the dock', () => {
    mount(ENTRIES, 'bottom')
    fireEvent.click(screen.getByRole('button', { name: 'Garage' }))
    const panel = screen.getByRole('dialog', { name: 'Garage' })
    const [bikes, parts] = within(panel).getAllByRole('button') as [HTMLElement, HTMLElement]
    expect(document.activeElement).toBe(bikes)
    fireEvent.keyDown(bikes, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(parts)
    fireEvent.keyDown(parts, { key: 'ArrowRight' }) // wraps within the stack, not on to the dock
    expect(document.activeElement).toBe(bikes)
    fireEvent.keyDown(bikes, { key: 'End' })
    expect(document.activeElement).toBe(parts)
    fireEvent.keyDown(parts, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(bikes)
    expect(screen.getByRole('dialog', { name: 'Garage' })).toBe(panel)
  })

  it('folds a stack away when Tab takes focus out of it, and not while focus moves inside it', () => {
    mount(ENTRIES, 'bottom')
    fireEvent.click(screen.getByRole('button', { name: 'Garage' }))
    const panel = screen.getByRole('dialog', { name: 'Garage' })
    const [bikes, parts] = within(panel).getAllByRole('button') as [HTMLElement, HTMLElement]
    act(() => parts.focus())
    expect(screen.queryByRole('dialog')).not.toBeNull()
    act(() => bikes.focus())
    act(() => screen.getByRole('button', { name: 'Rides' }).focus())
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('folds a stack away on Escape, or when focus moves on along the dock, after Shift+Tab took focus back to its button', () => {
    mount(ENTRIES, 'bottom')
    const garage = screen.getByRole('button', { name: 'Garage' })
    fireEvent.click(garage)
    act(() => garage.focus()) // Shift+Tab out of the panel lands on its button: the stack stays open
    expect(screen.queryByRole('dialog')).not.toBeNull()
    fireEvent.keyDown(garage, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(garage)

    fireEvent.click(garage)
    act(() => garage.focus())
    act(() => screen.getByRole('button', { name: 'Rides' }).focus())
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('gives focus back to the stack when an item chosen from it moves focus nowhere', () => {
    // An onSelect that opens no window would otherwise leave focus on the body, as the panel goes.
    const onSelect = vi.fn()
    mount([dockStack({ id: 's', label: 'Stack', items: [{ id: 'find', label: 'Find', icon, onSelect }] })])
    const stack = screen.getByRole('button', { name: 'Stack' })
    fireEvent.click(stack)
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Stack' })).getByRole('button', { name: /Find/ }))
    expect(onSelect).toHaveBeenCalledOnce()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(stack)
  })

  it('lifts a stack that would open past the bottom of the screen back inside it', () => {
    // jsdom has no layout: a 300px-tall stack from a slot 600px down, in a 768px window.
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(80, 600, 400, 300))
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(300)
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(400)
    try {
      mount(ENTRIES)
      fireEvent.click(screen.getByRole('button', { name: 'Garage' }))
      expect(screen.getByRole('dialog', { name: 'Garage' }).style.translate).toBe(`0px ${768 - 12 - 900}px`)
    } finally {
      rect.mockRestore()
      height.mockRestore()
      width.mockRestore()
    }
  })

  it('closes a stack when the pointer goes down outside it', () => {
    mount(ENTRIES)
    fireEvent.click(screen.getByRole('button', { name: 'Garage' }))
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('is one tab stop, with arrow keys moving between items and skipping separators', () => {
    mount(ENTRIES, 'bottom')
    const buttons = within(dock()).getAllByRole('button')
    expect(buttons.filter(b => b.tabIndex === 0)).toHaveLength(1)
    const [rides, service, garage] = buttons as [HTMLElement, HTMLElement, HTMLElement]
    rides.focus()
    fireEvent.keyDown(rides, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(service)
    fireEvent.keyDown(service, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(garage)
    fireEvent.keyDown(garage, { key: 'Home' })
    expect(document.activeElement).toBe(rides)
    fireEvent.keyDown(rides, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(garage)
  })

  // HIG §9: along a horizontal row, Left and Right follow the line (desk#603): in right to left the next item is to the left.
  const mountIn = (dirs: readonly ('ltr' | 'rtl')[], side: DockSide, entries = ENTRIES) => {
    const dock = <DeskProvider desk={createDesk()}><Dock entries={entries} side={side} /></DeskProvider>
    render(dirs.reduceRight((inner, dir) => <div dir={dir}>{inner}</div>, dock))
  }

  it('moves to the next item on Left along a bottom dock that reads right to left; Home and End stay first and last', () => {
    mountIn(['rtl'], 'bottom')
    const [rides, service, garage] = within(dock()).getAllByRole('button') as [HTMLElement, HTMLElement, HTMLElement]
    rides.focus()
    fireEvent.keyDown(rides, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(service)
    fireEvent.keyDown(service, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(rides)
    fireEvent.keyDown(rides, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(garage)
    fireEvent.keyDown(garage, { key: 'Home' })
    expect(document.activeElement).toBe(rides)
    fireEvent.keyDown(rides, { key: 'End' })
    expect(document.activeElement).toBe(garage)
  })

  it('reads the direction at the dock, so a left-to-right one in a right-to-left page moves on with Right', () => {
    mountIn(['rtl', 'ltr'], 'bottom')
    const [rides, service] = within(dock()).getAllByRole('button') as [HTMLElement, HTMLElement]
    rides.focus()
    fireEvent.keyDown(rides, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(service)
    fireEvent.keyDown(service, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(rides)
  })

  it('keeps Up and Down along a dock on either side in right to left, and leaves Left and Right alone', () => {
    for (const side of ['left', 'right'] as const) {
      mountIn(['rtl'], side)
      const [rides, service] = within(dock()).getAllByRole('button') as [HTMLElement, HTMLElement]
      rides.focus()
      fireEvent.keyDown(rides, { key: 'ArrowLeft' })
      fireEvent.keyDown(rides, { key: 'ArrowRight' })
      expect(document.activeElement).toBe(rides)
      fireEvent.keyDown(rides, { key: 'ArrowDown' })
      expect(document.activeElement).toBe(service)
      cleanup()
    }
  })

  it('moves to a stack’s next item on Left where the stack reads right to left; Down is still next', () => {
    const shed = dockStack({ id: 'shed', label: 'Shed', items: ['Bikes', 'Parts', 'Tools'].map(label => ({ id: label.toLowerCase(), label, icon })) })
    mountIn(['rtl'], 'bottom', [shed])
    fireEvent.click(screen.getByRole('button', { name: 'Shed' }))
    const [bikes, parts, tools] = within(screen.getByRole('dialog', { name: 'Shed' })).getAllByRole('button') as [HTMLElement, HTMLElement, HTMLElement]
    expect(document.activeElement).toBe(bikes)
    fireEvent.keyDown(bikes, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(parts)
    fireEvent.keyDown(parts, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(bikes)
    fireEvent.keyDown(bikes, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(tools)
    fireEvent.keyDown(tools, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(bikes)
  })

  it('stands on the left unless told otherwise, and reads top to bottom', () => {
    // A bottom dock takes height from every window, and on a Mac it sits on top of the real one.
    mount(ENTRIES)
    expect(dock().dataset.side).toBe('left')
    expect(dock().getAttribute('aria-orientation')).toBe('vertical')
  })

  it('moves along a dock on either side with Up and Down, not Left and Right', () => {
    for (const side of ['left', 'right'] as const) {
      mount(ENTRIES, side)
      const [rides, service] = within(dock()).getAllByRole('button') as [HTMLElement, HTMLElement]
      rides.focus()
      fireEvent.keyDown(rides, { key: 'ArrowRight' })
      expect(document.activeElement).toBe(rides)
      fireEvent.keyDown(rides, { key: 'ArrowDown' })
      expect(document.activeElement).toBe(service)
      fireEvent.keyDown(service, { key: 'ArrowUp' })
      expect(document.activeElement).toBe(rides)
      cleanup()
    }
  })

  // A modified arrow may be a shell's switching key (Super+Ctrl+↑ opens the overview): never a step along too (#276).
  it('leaves an arrow, Home or End with Ctrl, Alt, Meta or Shift alone, on every side and in a stack', () => {
    const mods = [{ ctrlKey: true, metaKey: true }, { ctrlKey: true, altKey: true }, { ctrlKey: true }, { altKey: true }, { metaKey: true }, { shiftKey: true }]
    for (const side of ['left', 'right', 'bottom'] as const) {
      mount(ENTRIES, side)
      const [rides] = within(dock()).getAllByRole('button') as [HTMLElement]
      rides.focus()
      for (const held of mods)
        for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']) {
          const event = fireEvent.keyDown(rides, { key, ...held })
          expect(document.activeElement).toBe(rides)
          // Not taken either: the key is still the page's.
          expect(event).toBe(true)
        }
      expect(within(dock()).getAllByRole('button').filter(b => b.tabIndex === 0)).toEqual([rides])
      cleanup()
    }
    mount(ENTRIES)
    fireEvent.click(within(dock()).getByRole('button', { name: 'Garage' }))
    const bikes = within(screen.getByRole('dialog', { name: 'Garage' })).getByRole('button', { name: /Bikes/ })
    expect(document.activeElement).toBe(bikes)
    fireEvent.keyDown(bikes, { key: 'ArrowRight', ctrlKey: true, metaKey: true })
    expect(document.activeElement).toBe(bikes)
  })

  it('lies along the bottom when asked, and reads left to right', () => {
    mount(ENTRIES, 'bottom')
    expect(dock().dataset.side).toBe('bottom')
    expect(dock().getAttribute('aria-orientation')).toBe('horizontal')
  })

  it('adds up the numbers waiting inside a stack', () => {
    // A stack hides its items, so what they are counting is invisible until somebody opens it —
    // which is the one thing a badge exists to prevent. Three here and five there is eight
    // waiting behind the icon; reporting "2" answers a question nobody asked.
    mount([dockStack({ id: 's', label: 'Stack', items: [{ id: 'a', label: 'A', icon, badge: 3 }, { id: 'b', label: 'B', icon, badge: 5 }] })])
    expect(screen.getByRole('button', { name: 'Stack' }).textContent).toContain('8')
  })

  it('falls back to counting when a badge is not a number', () => {
    // A badge is a ReactNode: a dot, a glyph, or "99+" for a count the app already capped. Those
    // cannot be summed, and a partial sum would read as a total — so mixed stays mixed.
    mount([dockStack({ id: 's', label: 'Stack', items: [{ id: 'a', label: 'A', icon, badge: '!' }, { id: 'b', label: 'B', icon, badge: 3 }] })])
    expect(screen.getByRole('button', { name: 'Stack' }).textContent).toContain('2')
  })

  it('shows no badge on a stack with nothing waiting', () => {
    // Null rather than zero: an icon that always carries a badge is one people stop reading.
    mount([dockStack({ id: 's', label: 'Stack', items: [{ id: 'a', label: 'A', icon }] })])
    expect(screen.getByRole('button', { name: 'Stack' }).querySelector('.desk-dock-badge')).toBeNull()
  })

  it('draws no badge for false, as `failed && "!"` gives, nor counts it in a stack, as the hosted dock does', () => {
    mount([
      dockItem({ id: 'a', label: 'A', icon, badge: false }),
      dockStack({ id: 's', label: 'Stack', items: [{ id: 'b', label: 'B', icon, badge: false }, { id: 'c', label: 'C', icon, badge: 2 }] }),
    ])
    expect(screen.getByRole('button', { name: 'A' }).querySelector('.desk-dock-badge')).toBeNull()
    expect(screen.getByRole('button', { name: 'Stack' }).querySelector('.desk-dock-badge')?.textContent).toBe('2')
  })

  it('says what a badge counts to assistive technology, which hears only the label otherwise', () => {
    mount(ENTRIES)
    const description = (button: HTMLElement) =>
      (button.getAttribute('aria-describedby') ?? '').split(' ').map(id => document.getElementById(id)?.textContent ?? '').join(' ').trim()
    expect(description(screen.getByRole('button', { name: 'Service' }))).toBe('2')
    expect(screen.getByRole('button', { name: 'Rides' }).hasAttribute('aria-describedby')).toBe(false)
    mount([dockStack({ id: 's', label: 'Stack', items: [{ id: 'a', label: 'A', icon, badge: 3 }] })])
    expect(description(screen.getByRole('button', { name: 'Stack' }))).toBe('3')
  })

  it('draws no rule at an end or doubled, as a kept group with nothing kept yet leaves', () => {
    // The README's pattern: `...fixed, dockSeparator('kept'), ...kept`, with nothing kept.
    const entries = [dockItem({ id: 'rides', label: 'Rides', icon }), dockSeparator('kept')]
    mount(entries)
    expect(within(dock()).queryAllByRole('separator')).toHaveLength(0)
    cleanup()
    // Declared, Desk adds its own system group after it: one rule before Settings and About, not two.
    render(
      <DeskProvider desk={createDesk()} app={{ name: 'Garage' }}>
        <Dock entries={[dockSeparator('lead'), ...entries]} />
      </DeskProvider>,
    )
    expect(within(dock()).queryAllByRole('separator')).toHaveLength(1)
    expect(within(dock()).getAllByRole('button').map(b => b.getAttribute('aria-label'))).toEqual(['Rides', 'About'])
  })

  it('keeps a tab stop on the first item that can be reached, when the first cannot', () => {
    mount([dockItem({ id: 'off', label: 'Off', icon, disabled: true }), dockItem({ id: 'on', label: 'On', icon })])
    expect(screen.getByRole('button', { name: 'On' }).tabIndex).toBe(0)
  })

  it('keeps one tab stop when the item that had it leaves the dock', () => {
    // Arrow to a kept item, then "Remove from Dock" from its menu: the dock must still be reachable with Tab.
    const desk = createDesk()
    const view = (entries: readonly DockEntry[]) => (
      <DeskProvider desk={desk}>
        <Dock entries={entries} side="bottom" />
      </DeskProvider>
    )
    const { rerender } = render(view(ENTRIES))
    const rides = screen.getByRole('button', { name: 'Rides' })
    rides.focus()
    fireEvent.keyDown(rides, { key: 'ArrowRight' })
    rerender(view(ENTRIES.filter(e => e.id !== 'service')))
    expect(within(dock()).getAllByRole('button').filter(b => b.tabIndex === 0)).toHaveLength(1)
  })
})

describe('a press and its release (desk#297)', () => {
  // A press an earlier test let go with no click still claims its click for a while; a new press anywhere takes that
  // off, as it does on a page.
  beforeEach(() => {
    fireEvent.pointerDown(document.body, { button: 0, isPrimary: true, pointerId: 9 })
  })
  // As a browser sends them: a click follows only a release over the pressed item; let go anywhere else, none comes.
  const press = (item: Element, at: object = { clientX: 30, clientY: 30 }) => fireEvent.pointerDown(item, { button: 0, isPrimary: true, pointerId: 1, ...at })
  const release = (over: Element, at: object = { clientX: 30, clientY: 30 }) => fireEvent.pointerUp(over, { button: 0, isPrimary: true, pointerId: 1, ...at })
  // A pointer's click, as a browser makes it: its count of clicks in a row in `detail`, from 1.
  const click = (on: Element, count = 1) => fireEvent.click(on, { detail: count })

  function mounted() {
    const chosen = vi.fn()
    const entries = (first: readonly DockEntry[]): DockEntry[] => [
      ...first,
      dockItem({ id: 'music', label: 'Music', icon, onSelect: () => chosen('music') }),
    ]
    const desk = createDesk()
    const view = render(
      <DeskProvider desk={desk}>
        <Dock entries={entries([dockItem({ id: 'mail', label: 'Mail', icon })])} />
      </DeskProvider>,
    )
    const redraw = (first: readonly DockEntry[]) =>
      view.rerender(
        <DeskProvider desk={desk}>
          <Dock entries={entries(first)} />
        </DeskProvider>,
      )
    return { chosen, redraw, unmount: view.unmount, music: () => within(dock()).getByRole('button', { name: 'Music' }) }
  }

  it('chooses the pressed item when the dock moved it from under the pointer before it was let go', () => {
    const { chosen, redraw, music } = mounted()
    press(music())
    // A switch lands mid-press: the items before Music change, and the release falls on one of them.
    redraw([dockItem({ id: 'inbox', label: 'Inbox', icon }), dockItem({ id: 'drafts', label: 'Drafts', icon })])
    release(within(dock()).getByRole('button', { name: 'Drafts' }))
    expect(chosen).toHaveBeenCalledTimes(1)
  })

  it('chooses it once when let go over it, where the browser clicks it too', () => {
    const { chosen, music } = mounted()
    press(music())
    release(music())
    click(music())
    expect(chosen).toHaveBeenCalledTimes(1)
  })

  // WebKitGTK and Electron can make no click of a press and release on the same item.
  it('chooses it once when let go over it and the browser makes no click of it', () => {
    const { chosen, music } = mounted()
    press(music())
    release(music())
    expect(chosen).toHaveBeenCalledTimes(1)
  })

  it.each(['mouse', 'touch', 'pen'])('chooses it once for a %s, let go over it or elsewhere', pointerType => {
    const { chosen, music } = mounted()
    press(music(), { clientX: 30, clientY: 30, pointerType })
    release(music(), { clientX: 30, clientY: 30, pointerType })
    click(music())
    expect(chosen).toHaveBeenCalledTimes(1)
    press(music(), { clientX: 30, clientY: 30, pointerType })
    release(dock(), { clientX: 30, clientY: 30, pointerType })
    expect(chosen).toHaveBeenCalledTimes(2)
  })

  // A finger's pointer is captured by what it touched: the release goes there, though the item moved and the browser's
  // click goes to what came under the finger, which was not pressed.
  it('chooses a touched item once when it moved, its release captured to it and the click going elsewhere', () => {
    const { chosen, redraw, music } = mounted()
    press(music(), { clientX: 30, clientY: 30, pointerType: 'touch' })
    redraw([dockItem({ id: 'inbox', label: 'Inbox', icon }), dockItem({ id: 'drafts', label: 'Drafts', icon })])
    release(music(), { clientX: 30, clientY: 30, pointerType: 'touch' })
    click(dock())
    expect(chosen).toHaveBeenCalledTimes(1)
  })

  it('ends the press at a release that says no buttons are held', () => {
    const { chosen, music } = mounted()
    press(music())
    fireEvent.pointerUp(dock(), { button: 0, buttons: 0, isPrimary: true, pointerId: 1, clientX: 30, clientY: 30 })
    expect(chosen).toHaveBeenCalledTimes(1)
  })

  it('chooses it once for a click with no press before it: from the keyboard, a script or an assistive tool', () => {
    const { chosen, music } = mounted()
    fireEvent.click(music())
    expect(chosen).toHaveBeenCalledTimes(1)
    click(music())
    expect(chosen).toHaveBeenCalledTimes(2)
  })

  it('chooses it once per click of a double and a triple click, as each click is one', () => {
    const { chosen, music } = mounted()
    for (const count of [1, 2]) {
      press(music())
      release(music())
      click(music(), count)
    }
    expect(chosen).toHaveBeenCalledTimes(2)
    for (const count of [1, 2, 3]) {
      press(music())
      release(music())
      click(music(), count)
    }
    expect(chosen).toHaveBeenCalledTimes(5)
  })

  it('chooses it once for a press moved less than a drag, and not for one moved further, though let go over it', () => {
    const { chosen, music } = mounted()
    press(music())
    fireEvent.pointerMove(document, { pointerId: 1, clientX: 34.9, clientY: 30 })
    release(music(), { clientX: 34.9, clientY: 30 })
    click(music())
    expect(chosen).toHaveBeenCalledTimes(1)
    press(music())
    fireEvent.pointerMove(document, { pointerId: 1, clientX: 36, clientY: 30 })
    release(music(), { clientX: 36, clientY: 30 })
    click(music())
    expect(chosen).toHaveBeenCalledTimes(1)
  })

  it('does not take another pointer moving far as the press being carried into a drag', () => {
    const { chosen, music } = mounted()
    press(music())
    fireEvent.pointerMove(document, { pointerId: 2, clientX: 300, clientY: 300 })
    release(music())
    click(music())
    expect(chosen).toHaveBeenCalledTimes(1)
  })

  it('chooses the pressed item, and not the one let go over, when items before it came or went', () => {
    const { chosen, redraw, music } = mounted()
    const arrived = vi.fn()
    // Mail goes from before Music, then two come.
    press(music())
    redraw([])
    release(dock())
    expect(chosen).toHaveBeenCalledTimes(1)
    press(music())
    redraw([dockItem({ id: 'studio', label: 'Studio', icon, onSelect: arrived }), dockItem({ id: 'log', label: 'Log', icon, onSelect: arrived })])
    release(within(dock()).getByRole('button', { name: 'Log' }))
    expect(chosen).toHaveBeenCalledTimes(2)
    expect(arrived).not.toHaveBeenCalled()
  })

  it('chooses it once with Enter and once with Space', async () => {
    const { chosen, music } = mounted()
    const user = userEvent.setup()
    music().focus()
    await user.keyboard('{Enter}')
    expect(chosen).toHaveBeenCalledTimes(1)
    await user.keyboard(' ')
    expect(chosen).toHaveBeenCalledTimes(2)
  })

  it('opens the menu for a right-click and chooses nothing', () => {
    const chosen = vi.fn()
    mount([dockItem({ id: 'music', label: 'Music', icon, onSelect: chosen, contextMenu: () => [{ type: 'action', label: 'Open', onSelect: () => {} }] })])
    const music = within(dock()).getByRole('button', { name: 'Music' })
    fireEvent.pointerDown(music, { button: 2, buttons: 2, isPrimary: true, pointerId: 1, clientX: 30, clientY: 30 })
    fireEvent.contextMenu(music, { clientX: 30, clientY: 30 })
    fireEvent.pointerUp(music, { button: 2, buttons: 0, isPrimary: true, pointerId: 1, clientX: 30, clientY: 30 })
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(chosen).not.toHaveBeenCalled()
  })

  it('chooses nothing when the press moved as far as starts a drag, came back, or was cancelled', () => {
    const { chosen, music } = mounted()
    press(music())
    fireEvent.pointerMove(document, { pointerId: 1, clientX: 60, clientY: 30 })
    release(dock())
    press(music())
    fireEvent.pointerCancel(dock(), { pointerId: 1 })
    expect(chosen).not.toHaveBeenCalled()
  })

  it('chooses nothing for a press that opened a menu, a right button, or another finger', () => {
    const { chosen, music } = mounted()
    press(music())
    fireEvent.contextMenu(music())
    release(dock())
    fireEvent.pointerDown(music(), { button: 2, isPrimary: true, pointerId: 1, clientX: 30, clientY: 30 })
    release(dock())
    press(music())
    fireEvent.pointerUp(dock(), { button: 0, pointerId: 2, clientX: 30, clientY: 30 })
    expect(chosen).not.toHaveBeenCalled()
  })

  it('chooses it once when pressed again before the first press was let go', () => {
    // A release the page never saw (it went to another window): the next press starts over, not as a second listener.
    const { chosen, music } = mounted()
    press(music())
    press(music())
    release(dock())
    expect(chosen).toHaveBeenCalledTimes(1)
  })

  it('chooses nothing when the dock went away before the press was let go', () => {
    const { chosen, unmount, music } = mounted()
    press(music())
    unmount()
    release(document.body)
    expect(chosen).not.toHaveBeenCalled()
  })

  it('passes by the click of a press that was cancelled or opened a menu', () => {
    const { chosen, music } = mounted()
    press(music())
    fireEvent.pointerCancel(dock(), { pointerId: 1 })
    click(music())
    press(music())
    fireEvent.contextMenu(music())
    release(music())
    click(music())
    expect(chosen).not.toHaveBeenCalled()
  })

  it('takes a later click as a click once the next press came, or a second after a release with no click', () => {
    const { chosen, music } = mounted()
    press(music())
    release(music())
    fireEvent.pointerDown(document.body, { button: 0, isPrimary: true, pointerId: 3 })
    click(music())
    expect(chosen).toHaveBeenCalledTimes(2)
    vi.useFakeTimers()
    try {
      press(music())
      release(music())
      vi.advanceTimersByTime(1000)
      click(music())
      expect(chosen).toHaveBeenCalledTimes(4)
    } finally {
      vi.useRealTimers()
    }
  })

  // Another finger down while the first is held is the same gesture: the first's click is still its own.
  it('chooses it once when another finger touches the dock while it is held', () => {
    const { chosen, music } = mounted()
    press(music(), { clientX: 30, clientY: 30, pointerType: 'touch' })
    fireEvent.pointerDown(dock(), { button: 0, isPrimary: false, pointerId: 2, pointerType: 'touch', clientX: 80, clientY: 30 })
    release(music(), { clientX: 30, clientY: 30, pointerType: 'touch' })
    click(music())
    expect(chosen).toHaveBeenCalledTimes(1)
  })

  it('opens a stack pressed and let go elsewhere, once', () => {
    mount(ENTRIES)
    const garage = within(dock()).getByRole('button', { name: 'Garage' })
    press(garage)
    release(dock())
    expect(garage.getAttribute('aria-expanded')).toBe('true')
  })

  it('toggles a stack for a click with no press before it, and ignores another pointer being let go', () => {
    mount(ENTRIES)
    const garage = within(dock()).getByRole('button', { name: 'Garage' })
    click(garage, 0)
    expect(garage.getAttribute('aria-expanded')).toBe('true')
    click(garage, 0)
    expect(garage.getAttribute('aria-expanded')).toBe('false')
    press(garage)
    fireEvent.pointerUp(dock(), { button: 0, isPrimary: true, pointerId: 7, clientX: 30, clientY: 30 })
    expect(garage.getAttribute('aria-expanded')).toBe('false')
    release(dock())
    expect(garage.getAttribute('aria-expanded')).toBe('true')
  })

  it('opens a stack once let go over it, with the click the browser makes of it or with none', () => {
    mount(ENTRIES)
    const garage = within(dock()).getByRole('button', { name: 'Garage' })
    press(garage)
    release(garage)
    click(garage)
    expect(garage.getAttribute('aria-expanded')).toBe('true')
    cleanup()
    mount(ENTRIES)
    const again = within(dock()).getByRole('button', { name: 'Garage' })
    press(again)
    release(again)
    expect(again.getAttribute('aria-expanded')).toBe('true')
  })
})

// A host whose page sits under its apps' views lifts it while a stack's panel shows: the dock says when, on its own too.
describe('telling a host a stack shows', () => {
  const TWO: readonly DockEntry[] = [
    ...ENTRIES,
    dockStack({ id: 'shed', label: 'Shed', items: [{ id: 'mower', label: 'Mower', icon }] }),
  ]
  const view = (entries: readonly DockEntry[], onStackOpenChange: (open: boolean) => void, strict = false) => {
    const dock = (
      <DeskProvider desk={createDesk()}>
        <Dock entries={entries} onStackOpenChange={onStackOpenChange} />
      </DeskProvider>
    )
    return strict ? <StrictMode>{dock}</StrictMode> : dock
  }

  it('says open with the panel already on the page, and nothing moving from one stack to another', () => {
    const panels: boolean[] = []
    const told = vi.fn((open: boolean) => panels.push(screen.queryByRole('dialog') !== null))
    render(view(TWO, told))
    fireEvent.click(screen.getByRole('button', { name: 'Garage' }))
    expect(told.mock.calls).toEqual([[true]])
    expect(panels).toEqual([true])
    fireEvent.click(screen.getByRole('button', { name: 'Shed' }))
    expect(screen.getByRole('dialog', { name: 'Shed' })).toBeTruthy()
    expect(told.mock.calls).toEqual([[true]])
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    expect(told.mock.calls).toEqual([[true], [false]])
  })

  it('says closed when the open stack leaves the dock', () => {
    const told = vi.fn()
    const { rerender } = render(view(TWO, told))
    fireEvent.click(screen.getByRole('button', { name: 'Shed' }))
    rerender(view(TWO.filter(e => e.id !== 'shed'), told))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(told.mock.calls).toEqual([[true], [false]])
  })

  // As a menu: left open while the window is away, a lifted page would stay over the app the person comes back to.
  it('closes and says so as the window loses focus', () => {
    const told = vi.fn()
    render(view(TWO, told))
    fireEvent.click(screen.getByRole('button', { name: 'Garage' }))
    fireEvent.blur(window)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(told.mock.calls).toEqual([[true], [false]])
  })

  // A menu from the dock is lifted with it, as a panel is: an item's menu and a stack's own say so alike (desk#508).
  it('says open while an item’s menu or a stack’s own menu is open, and closed as it goes', () => {
    const menu = () => [{ type: 'action' as const, label: 'Remove', onSelect: () => {} }]
    const told = vi.fn()
    render(
      view(
        [
          dockItem({ id: 'music', label: 'Music', icon, contextMenu: menu }),
          dockStack({ id: 'tools', label: 'Tools', items: [{ id: 'find', label: 'Find', icon }], contextMenu: menu }),
        ],
        told,
      ),
    )
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Music' }), { clientX: 30, clientY: 30 })
    expect(told.mock.calls).toEqual([[true]])
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(told.mock.calls).toEqual([[true], [false]])
    const tools = screen.getByRole('button', { name: 'Tools' })
    fireEvent.contextMenu(tools, { clientX: 30, clientY: 30 })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(tools.hasAttribute('data-menu-open')).toBe(true)
    expect(told.mock.calls).toEqual([[true], [false], [true]])
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(tools.hasAttribute('data-menu-open')).toBe(false)
    expect(told.mock.calls).toEqual([[true], [false], [true], [false]])
  })

  const MENUED = (menu = () => [{ type: 'action' as const, label: 'Remove', onSelect: () => {} }]): readonly DockEntry[] => [
    dockItem({ id: 'music', label: 'Music', icon, contextMenu: menu }),
    dockStack({ id: 'tools', label: 'Tools', items: [{ id: 'find', label: 'Find', icon }], contextMenu: menu }),
  ]

  it('says open once as a stack’s own menu takes over from its panel, and closed as the menu goes', () => {
    const told = vi.fn()
    render(view(MENUED(), told))
    const tools = screen.getByRole('button', { name: 'Tools' })
    fireEvent.click(tools)
    expect(screen.getByRole('dialog', { name: 'Tools' })).toBeTruthy()
    fireEvent.contextMenu(tools, { clientX: 30, clientY: 30 })
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(told.mock.calls).toEqual([[true]])
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(told.mock.calls).toEqual([[true], [false]])
  })

  // An item's menu opened over a stack's open panel takes over from it, as a stack's own menu does: no closed in
  // between, or a host that lifts its page for either would drop it for a moment (desk#511).
  it('says open once as an item\u2019s menu takes over from an open stack\u2019s panel, and closed as the menu goes', () => {
    const told = vi.fn()
    render(view(MENUED(), told))
    fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
    expect(screen.getByRole('dialog', { name: 'Tools' })).toBeTruthy()
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Music' }), { clientX: 30, clientY: 30 })
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(told.mock.calls).toEqual([[true]])
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(told.mock.calls).toEqual([[true], [false]])
  })

  // A mouse's right-click presses first: the press on an item that opens its menu leaves the panel for the menu to take
  // over, and a left press outside still folds it (desk#511).
  // As a real browser orders a right-click: the press moves focus to the item at mousedown, before the right-click
  // comes, so the panel must not fold on that focus move (seen in Chrome; jsdom moves no focus on a press).
  it('keeps the panel through a right-click as a browser orders it: press, focus to the item, then the menu', () => {
    const told = vi.fn()
    render(view(MENUED(), told))
    fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
    const music = screen.getByRole('button', { name: 'Music' })
    fireEvent.pointerDown(music, { button: 2, pointerType: 'mouse', clientX: 30, clientY: 30 })
    act(() => music.focus())
    expect(told.mock.calls).toEqual([[true]])
    fireEvent.contextMenu(music, { clientX: 30, clientY: 30 })
    fireEvent.pointerUp(music, { button: 2, pointerType: 'mouse' })
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(told.mock.calls).toEqual([[true]])
  })

  it('keeps the panel through a right press on an item, so its menu takes over without a closed between', () => {
    const told = vi.fn()
    render(view(MENUED(), told))
    fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
    const music = screen.getByRole('button', { name: 'Music' })
    fireEvent.pointerDown(music, { button: 2, clientX: 30, clientY: 30 })
    expect(told.mock.calls).toEqual([[true]])
    fireEvent.contextMenu(music, { clientX: 30, clientY: 30 })
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(told.mock.calls).toEqual([[true]])
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
    fireEvent.pointerDown(document.body, { button: 0 })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(told.mock.calls).toEqual([[true], [false], [true], [false]])
  })

  // A press on the panel's title leaves focus nowhere, so no focus leaving the panel folds it: the right-click does.
  it('folds the panel as an item\u2019s menu opens even with focus already out of the panel', () => {
    const told = vi.fn()
    render(view(MENUED(), told))
    fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
    ;(document.activeElement as HTMLElement).blur()
    expect(screen.getByRole('dialog', { name: 'Tools' })).toBeTruthy()
    const music = screen.getByRole('button', { name: 'Music' })
    fireEvent.pointerDown(music, { button: 2, clientX: 30, clientY: 30 })
    fireEvent.contextMenu(music, { clientX: 30, clientY: 30 })
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(told.mock.calls).toEqual([[true]])
  })

  // A press elsewhere in the dock waits for its release: a right-click or a long press there opens a menu first, which
  // takes over from the panel. A press outside the dock folds it at once (desk#511, #520).
  it('folds the panel at the release of a press elsewhere in the dock, and at once for a press outside it', () => {
    vi.useFakeTimers()
    try {
      const told = vi.fn()
      render(view(MENUED(), told))
      fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
      const music = screen.getByRole('button', { name: 'Music' })
      fireEvent.pointerDown(music, { button: 0, pointerType: 'mouse' })
      expect(screen.getByRole('dialog', { name: 'Tools' })).toBeTruthy()
      fireEvent.pointerUp(music, { button: 0, pointerType: 'mouse' })
      act(() => vi.runAllTimers())
      expect(screen.queryByRole('dialog')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
      fireEvent.pointerDown(document.body, { button: 0, pointerType: 'mouse' })
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(told.mock.calls).toEqual([[true], [false], [true], [false]])
    } finally {
      vi.useRealTimers()
    }
  })

  // A press held in the dock keeps the panel only for its release: a cancelled press folds it as a release does, and
  // switching away folds it at once, held or not.
  it('folds the panel as a press held in the dock is cancelled, and at once as the window loses focus while held', () => {
    vi.useFakeTimers()
    try {
      const told = vi.fn()
      render(view(MENUED(), told))
      fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
      const music = screen.getByRole('button', { name: 'Music' })
      fireEvent.pointerDown(music, { button: 0, pointerType: 'touch' })
      fireEvent.pointerCancel(music, { pointerType: 'touch' })
      act(() => vi.runAllTimers())
      expect(screen.queryByRole('dialog')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
      fireEvent.pointerDown(music, { button: 0, pointerType: 'mouse' })
      act(() => music.focus())
      expect(screen.getByRole('dialog', { name: 'Tools' })).toBeTruthy()
      fireEvent(window, new Event('blur'))
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(told.mock.calls).toEqual([[true], [false], [true], [false]])
    } finally {
      vi.useRealTimers()
    }
  })

  // The system's own menu, as at a right press on the dock's rule, can keep the release: the next press starts over.
  it('forgets a press in the dock whose release never came, at the next press in the panel', () => {
    vi.useFakeTimers()
    try {
      render(view(MENUED(), vi.fn()))
      fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
      fireEvent.pointerDown(screen.getByRole('toolbar'), { button: 2, pointerType: 'mouse' })
      const title = within(screen.getByRole('dialog', { name: 'Tools' })).getByText('Tools')
      fireEvent.pointerDown(title, { button: 0, pointerType: 'mouse' })
      fireEvent.pointerUp(title, { button: 0, pointerType: 'mouse' })
      act(() => vi.runAllTimers())
      expect(screen.getByRole('dialog', { name: 'Tools' })).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  // A pointer's whole click, as a browser gives it: the press, the release, then the click. A mouse's press moves
  // focus to what has it; a finger's does only after its release.
  const clickThrough = (on: HTMLElement, pointerType = 'mouse') => {
    const at = { button: 0, isPrimary: true, pointerId: 1, pointerType, clientX: 30, clientY: 30 }
    fireEvent.pointerDown(on, at)
    if (pointerType !== 'touch') act(() => on.focus())
    fireEvent.pointerUp(on, at)
    if (pointerType === 'touch') act(() => on.focus())
    fireEvent.click(on, { detail: 1 })
    act(() => vi.runAllTimers())
  }

  // The dock holds a close only for a press elsewhere in it: one on the open stack's own button, in its panel, or on the
  // next stack, does what it did before the hold (desk#521).
  it('folds a stack at a pointer click on its own button, and opens and chooses through whole pointer clicks', () => {
    vi.useFakeTimers()
    try {
      for (const pointerType of ['mouse', 'touch']) {
        const told = vi.fn()
        const { unmount } = render(view(TWO, told))
        const garage = screen.getByRole('button', { name: 'Garage' })
        clickThrough(garage, pointerType)
        expect(garage.getAttribute('aria-expanded')).toBe('true')
        clickThrough(garage, pointerType)
        expect(garage.getAttribute('aria-expanded')).toBe('false')
        clickThrough(garage, pointerType)
        clickThrough(screen.getByRole('button', { name: 'Shed' }), pointerType)
        expect(screen.getByRole('dialog', { name: 'Shed' })).toBeTruthy()
        clickThrough(within(screen.getByRole('dialog', { name: 'Shed' })).getByRole('button', { name: 'Mower' }), pointerType)
        expect(screen.queryByRole('dialog')).toBeNull()
        expect(told.mock.calls).toEqual([[true], [false], [true], [false]])
        unmount()
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('says open once as a long press on an item opens its menu over the panel (desk#520)', () => {
    vi.useFakeTimers()
    try {
      const told = vi.fn()
      render(view(MENUED(), told))
      fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
      const music = screen.getByRole('button', { name: 'Music' })
      fireEvent.pointerDown(music, { button: 0, pointerType: 'touch', isPrimary: true, clientX: 30, clientY: 30 })
      act(() => vi.advanceTimersByTime(1000))
      expect(screen.getByRole('menu')).toBeTruthy()
      expect(screen.queryByRole('dialog')).toBeNull()
      fireEvent.pointerUp(music, { button: 0, pointerType: 'touch' })
      act(() => vi.runAllTimers())
      expect(screen.getByRole('menu')).toBeTruthy()
      expect(told.mock.calls).toEqual([[true]])
    } finally {
      vi.useRealTimers()
    }
  })

  // With nothing to open, the right-click is the browser's own, and the panel goes at the release, as for any press.
  it('folds the panel at a right-click on an item with no menu, or an empty one', () => {
    vi.useFakeTimers()
    try {
      for (const entries of [
        [dockItem({ id: 'music', label: 'Music', icon }), ...MENUED().slice(1)],
        MENUED(() => []),
      ]) {
        const told = vi.fn()
        const { unmount } = render(view(entries, told))
        fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
        const music = screen.getByRole('button', { name: 'Music' })
        fireEvent.pointerDown(music, { button: 2, pointerType: 'mouse' })
        fireEvent.contextMenu(music, { clientX: 30, clientY: 30 })
        fireEvent.pointerUp(music, { button: 2, pointerType: 'mouse' })
        act(() => vi.runAllTimers())
        expect(screen.queryByRole('menu')).toBeNull()
        expect(screen.queryByRole('dialog')).toBeNull()
        expect(told.mock.calls).toEqual([[true], [false]])
        unmount()
      }
    } finally {
      vi.useRealTimers()
    }
  })

  // Moving from one dock menu to the next, or from a menu to a stack's panel, hands the dock's layer over: a press in
  // the dock leaves the open menu's layer for what it opens to take, so the host hears no closed between (desk#521).
  const HANDOFF = (launch = () => {}): readonly DockEntry[] => [
    ...MENUED(),
    dockItem({ id: 'notes', label: 'Notes', icon, contextMenu: () => [{ type: 'action' as const, label: 'Quit', onSelect: () => {} }] }),
    dockItem({ id: 'rides', label: 'Rides', icon, onSelect: launch }),
  ]

  const withTimers = (check: () => void) => {
    vi.useFakeTimers()
    try {
      check()
    } finally {
      vi.useRealTimers()
    }
  }

  it('says open once as a right-click on another item takes over from an open item\u2019s or stack\u2019s menu (desk#521)', () =>
    withTimers(() => {
      for (const from of ['Music', 'Tools']) {
        const told = vi.fn()
        const { unmount } = render(view(HANDOFF(), told))
        fireEvent.contextMenu(screen.getByRole('button', { name: from }), { clientX: 30, clientY: 30 })
        expect(screen.getByRole('menu', { name: from })).toBeTruthy()
        const notes = screen.getByRole('button', { name: 'Notes' })
        fireEvent.pointerDown(notes, { button: 2, pointerType: 'mouse', clientX: 30, clientY: 30 })
        act(() => notes.focus())
        fireEvent.contextMenu(notes, { clientX: 30, clientY: 30 })
        fireEvent.pointerUp(notes, { button: 2, pointerType: 'mouse' })
        act(() => vi.runAllTimers())
        const menus = screen.getAllByRole('menu')
        expect(menus.map(m => m.getAttribute('aria-label'))).toEqual(['Notes'])
        expect(menus[0]?.contains(document.activeElement)).toBe(true)
        expect(told.mock.calls).toEqual([[true]])
        fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
        expect(screen.queryByRole('menu')).toBeNull()
        expect(told.mock.calls).toEqual([[true], [false]])
        unmount()
      }
    }))

  it('says open once as a right-click on the same item opens its menu again (desk#521)', () =>
    withTimers(() => {
      const told = vi.fn()
      render(view(HANDOFF(), told))
      const music = screen.getByRole('button', { name: 'Music' })
      fireEvent.contextMenu(music, { clientX: 30, clientY: 30 })
      fireEvent.pointerDown(music, { button: 2, pointerType: 'mouse', clientX: 40, clientY: 40 })
      fireEvent.contextMenu(music, { clientX: 40, clientY: 40 })
      fireEvent.pointerUp(music, { button: 2, pointerType: 'mouse' })
      act(() => vi.runAllTimers())
      expect(screen.getAllByRole('menu').map(m => m.getAttribute('aria-label'))).toEqual(['Music'])
      expect(told.mock.calls).toEqual([[true]])
    }))

  it('says open once as a click on a stack takes over from an open item\u2019s menu (desk#521)', () =>
    withTimers(() => {
      const told = vi.fn()
      render(view(HANDOFF(), told))
      fireEvent.contextMenu(screen.getByRole('button', { name: 'Music' }), { clientX: 30, clientY: 30 })
      const tools = screen.getByRole('button', { name: 'Tools' })
      fireEvent.pointerDown(tools, { button: 0, pointerType: 'mouse' })
      act(() => tools.focus())
      fireEvent.pointerUp(tools, { button: 0, pointerType: 'mouse' })
      fireEvent.click(tools)
      act(() => vi.runAllTimers())
      const panel = screen.getByRole('dialog', { name: 'Tools' })
      expect(screen.queryByRole('menu')).toBeNull()
      expect(panel.contains(document.activeElement)).toBe(true)
      expect(told.mock.calls).toEqual([[true]])
    }))

  it('closes an item\u2019s menu at a press on the dock\u2019s empty space, and says closed once', () =>
    withTimers(() => {
      const told = vi.fn()
      render(view(HANDOFF(), told))
      fireEvent.contextMenu(screen.getByRole('button', { name: 'Music' }), { clientX: 30, clientY: 30 })
      fireEvent.pointerDown(screen.getByRole('toolbar'), { button: 0, pointerType: 'mouse' })
      fireEvent.pointerUp(screen.getByRole('toolbar'), { button: 0, pointerType: 'mouse' })
      act(() => vi.runAllTimers())
      expect(screen.queryByRole('menu')).toBeNull()
      expect(told.mock.calls).toEqual([[true], [false]])
    }))

  it('closes an item\u2019s menu and launches at a click on a plain item, saying closed once', () =>
    withTimers(() => {
      const told = vi.fn()
      const launch = vi.fn()
      render(view(HANDOFF(launch), told))
      fireEvent.contextMenu(screen.getByRole('button', { name: 'Music' }), { clientX: 30, clientY: 30 })
      const rides = screen.getByRole('button', { name: 'Rides' })
      fireEvent.pointerDown(rides, { button: 0, pointerType: 'mouse' })
      fireEvent.pointerUp(rides, { button: 0, pointerType: 'mouse' })
      fireEvent.click(rides)
      act(() => vi.runAllTimers())
      expect(launch).toHaveBeenCalledTimes(1)
      expect(screen.queryByRole('menu')).toBeNull()
      expect(told.mock.calls).toEqual([[true], [false]])
    }))

  // The system's own menu can keep the release from the page: the right-click itself ends the press.
  it('says closed once at a right-click on an item with no menu, its release kept by the system\u2019s menu', () =>
    withTimers(() => {
      const told = vi.fn()
      render(view(HANDOFF(), told))
      fireEvent.contextMenu(screen.getByRole('button', { name: 'Music' }), { clientX: 30, clientY: 30 })
      const rides = screen.getByRole('button', { name: 'Rides' })
      fireEvent.pointerDown(rides, { button: 2, pointerType: 'mouse' })
      fireEvent.contextMenu(rides, { clientX: 30, clientY: 30 })
      act(() => vi.runAllTimers())
      expect(screen.queryByRole('menu')).toBeNull()
      expect(told.mock.calls).toEqual([[true], [false]])
    }))

  it('says open once as a long press on another item takes over from an open item\u2019s menu (desk#521)', () =>
    withTimers(() => {
      const told = vi.fn()
      render(view(HANDOFF(), told))
      fireEvent.contextMenu(screen.getByRole('button', { name: 'Music' }), { clientX: 30, clientY: 30 })
      const notes = screen.getByRole('button', { name: 'Notes' })
      fireEvent.pointerDown(notes, { button: 0, pointerType: 'touch', isPrimary: true, pointerId: 7, clientX: 30, clientY: 30 })
      act(() => vi.advanceTimersByTime(1000))
      fireEvent.pointerUp(notes, { button: 0, pointerType: 'touch', isPrimary: true, pointerId: 7 })
      act(() => vi.runAllTimers())
      expect(screen.getAllByRole('menu').map(m => m.getAttribute('aria-label'))).toEqual(['Notes'])
      expect(told.mock.calls).toEqual([[true]])
    }))

  // A release kept from the page (lost outside the window, taken by something else) leaves nothing held for good.
  it('says closed at once at a press outside the dock after a press in it whose release never came', () =>
    withTimers(() => {
      const told = vi.fn()
      render(view(HANDOFF(), told))
      fireEvent.contextMenu(screen.getByRole('button', { name: 'Music' }), { clientX: 30, clientY: 30 })
      fireEvent.pointerDown(screen.getByRole('button', { name: 'Rides' }), { button: 0, pointerType: 'mouse' })
      act(() => vi.runAllTimers())
      expect(told.mock.calls).toEqual([[true]])
      fireEvent.pointerDown(document.body, { button: 0, pointerType: 'mouse' })
      expect(told.mock.calls).toEqual([[true], [false]])
    }))

  it('says closed at the release of the next press in the dock after one whose release never came, its menu gone', () =>
    withTimers(() => {
      const told = vi.fn()
      render(view(HANDOFF(), told))
      fireEvent.contextMenu(screen.getByRole('button', { name: 'Music' }), { clientX: 30, clientY: 30 })
      fireEvent.pointerDown(screen.getByRole('button', { name: 'Rides' }), { button: 0, pointerType: 'mouse' })
      fireEvent.pointerDown(screen.getByRole('toolbar'), { button: 0, pointerType: 'mouse' })
      fireEvent.pointerUp(screen.getByRole('toolbar'), { button: 0, pointerType: 'mouse' })
      act(() => vi.runAllTimers())
      expect(told.mock.calls).toEqual([[true], [false]])
    }))

  it('says closed at once as the window loses focus during a press in the dock, and nothing more as the dock goes', () =>
    withTimers(() => {
      const told = vi.fn()
      const { unmount } = render(view(HANDOFF(), told))
      fireEvent.contextMenu(screen.getByRole('button', { name: 'Music' }), { clientX: 30, clientY: 30 })
      fireEvent.pointerDown(screen.getByRole('button', { name: 'Notes' }), { button: 2, pointerType: 'mouse' })
      act(() => void window.dispatchEvent(new Event('blur')))
      expect(told.mock.calls).toEqual([[true], [false]])
      unmount()
      act(() => vi.runAllTimers())
      expect(told.mock.calls).toEqual([[true], [false]])
    }))

  it('says closed as the dock goes during a press in it with a menu up, and no later release opens or closes anything', () =>
    withTimers(() => {
      const told = vi.fn()
      const { unmount } = render(view(HANDOFF(), told))
      fireEvent.contextMenu(screen.getByRole('button', { name: 'Music' }), { clientX: 30, clientY: 30 })
      fireEvent.pointerDown(screen.getByRole('button', { name: 'Notes' }), { button: 2, pointerType: 'mouse' })
      unmount()
      expect(told.mock.calls).toEqual([[true], [false]])
      fireEvent.pointerUp(document.body, { button: 2, pointerType: 'mouse' })
      act(() => vi.runAllTimers())
      expect(told.mock.calls).toEqual([[true], [false]])
    }))

  it('closes an item\u2019s menu at once at a press outside the dock, and at Escape', () => {
    const told = vi.fn()
    render(view(HANDOFF(), told))
    const music = screen.getByRole('button', { name: 'Music' })
    fireEvent.contextMenu(music, { clientX: 30, clientY: 30 })
    fireEvent.pointerDown(document.body, { button: 0, pointerType: 'mouse' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(told.mock.calls).toEqual([[true], [false]])
    fireEvent.contextMenu(music, { clientX: 30, clientY: 30 })
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(music)
    expect(told.mock.calls).toEqual([[true], [false], [true], [false]])
  })

  it('says closed as the dock goes with an item\u2019s menu open over where the panel was', () => {
    const told = vi.fn()
    const { unmount } = render(view(MENUED(), told))
    fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Music' }), { clientX: 30, clientY: 30 })
    unmount()
    expect(told.mock.calls).toEqual([[true], [false]])
  })

  it('says closed when a stack leaves the dock with its own menu open, and open again for the next menu', () => {
    const told = vi.fn()
    const menu = () => [{ type: 'action' as const, label: 'Remove', onSelect: () => {} }]
    const { rerender } = render(view(MENUED(menu), told))
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Tools' }), { clientX: 30, clientY: 30 })
    expect(told.mock.calls).toEqual([[true]])
    rerender(view(MENUED(menu).filter(e => e.id !== 'tools'), told))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(told.mock.calls).toEqual([[true], [false]])
    // The layer is clear, not stuck: the next menu says open, and closing it says closed.
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Music' }), { clientX: 30, clientY: 30 })
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(told.mock.calls).toEqual([[true], [false], [true], [false]])
  })

  it('says each change once under StrictMode, to the latest callback', () => {
    const first = vi.fn()
    const latest = vi.fn()
    const { rerender } = render(view(TWO, first, true))
    fireEvent.click(screen.getByRole('button', { name: 'Garage' }))
    rerender(view(TWO, latest, true))
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    expect(first.mock.calls).toEqual([[true]])
    expect(latest.mock.calls).toEqual([[false]])
  })
})

// The dock on its own says when it is hovered, as it says when a stack shows; the host's shell covers the rest (#216).
describe('telling a host the dock is hovered', () => {
  it('says hovered for a pointer, not for a touch, and each change once under StrictMode to the latest callback', () => {
    const first = vi.fn()
    const latest = vi.fn()
    const view = (told: (hovered: boolean) => void) => (
      <StrictMode>
        <DeskProvider desk={createDesk()}>
          <Dock entries={ENTRIES} onHoverChange={told} />
        </DeskProvider>
      </StrictMode>
    )
    const { rerender } = render(view(first))
    const dock = screen.getByRole('toolbar')
    fireEvent.pointerEnter(dock, { pointerType: 'touch' })
    expect(first).not.toHaveBeenCalled()
    fireEvent.pointerEnter(dock, { pointerType: 'pen' })
    rerender(view(latest))
    fireEvent.pointerLeave(dock, { pointerType: 'pen' })
    expect(first.mock.calls).toEqual([[true]])
    expect(latest.mock.calls).toEqual([[false]])
  })
})

// A picture is sized like a drawn glyph: a 64 px PNG from a hosted app must not spill out of the dock, out of a
// stack's preview cell, or out of the picture carried while dragging.
describe('a dock icon that is a picture', () => {
  const css = readFileSync('src/css/dock.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  // The declarations of the rule whose selector list includes every one of `selectors`.
  const declarations = (...selectors: string[]) => {
    for (const [, list, body] of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const names = list!.split(',').map(name => name.trim())
      if (selectors.every(selector => names.includes(selector))) return body!
    }
    throw new Error(`no rule for ${selectors.join(', ')}`)
  }

  it('fills the glyph’s share of the tile, as an svg does, without stretching', () => {
    expect(declarations('.desk-dock-icon > svg', '.desk-dock-icon > img')).toMatch(/width: 100%;[\s\S]*height: 100%;[\s\S]*object-fit: contain;/)
  })

  it('fits a stack preview’s cell, which may shrink below the picture’s own size', () => {
    expect(declarations('.desk-dock-preview svg', '.desk-dock-preview img')).toMatch(/width: 100%;[\s\S]*height: 100%;[\s\S]*object-fit: contain;/)
    expect(declarations('.desk-dock-preview > span')).toMatch(/min-width: 0;[\s\S]*min-height: 0;/)
  })

  it('is carried at a fixed size while dragging, as an icon view’s is', () => {
    expect(declarations('.desk-drag-preview > .desk-dock-icon')).toMatch(/width: 40px;[\s\S]*height: 40px;/)
  })

  // The rules above are child selectors: they hold only while the dock draws the picture straight inside its glyph.
  it('is drawn where those rules reach: a tile, a stack’s preview cell and its popup, and the drag picture', () => {
    Element.prototype.setPointerCapture = () => {}
    document.elementFromPoint = () => null
    const picture = <img src="data:image/png;base64,AA" alt="" />
    const desk = createDesk()
    render(
      <DeskProvider desk={desk}>
        <Dock
          entries={[dockItem({ id: 'p', label: 'Paint', icon: picture, movable: true }), dockStack({ id: 's', label: 'More', items: [{ id: 'm', label: 'Mixer', icon: picture }] })]}
          pins={{ accepts: 'app', onPin: () => {}, onMove: () => {} }}
        />
      </DeskProvider>,
    )
    expect(screen.getByRole('button', { name: 'Paint' }).querySelector('.desk-dock-icon > img')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'More' }).querySelector('.desk-dock-preview > span > img')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    expect(screen.getByRole('button', { name: 'Mixer' }).querySelector('.desk-dock-icon > img')).toBeTruthy()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Paint' }), { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    act(() => {
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 200, clientY: 200, bubbles: true }))
    })
    expect(document.querySelector('.desk-drag-preview > .desk-dock-icon > img')).toBeTruthy()
    act(() => {
      document.dispatchEvent(new PointerEvent('pointerup', { clientX: 200, clientY: 200, bubbles: true }))
    })
  })
})

// An item in a stack that cannot open says so, as one on the dock does: it is skipped, does nothing, and looks it.
describe('a disabled item in a stack', () => {
  it('cannot be chosen or reached with arrow keys, and is drawn dimmed', () => {
    const onSelect = vi.fn()
    render(
      <DeskProvider desk={createDesk()}>
        <Dock
          entries={[
            dockStack({
              id: 'more',
              label: 'More',
              items: [
                { id: 'a', label: 'A', icon: <svg /> },
                { id: 'off', label: 'Off', icon: <svg />, disabled: true, onSelect },
                { id: 'b', label: 'B', icon: <svg /> },
              ],
            }),
          ]}
        />
      </DeskProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    const off = screen.getByRole('button', { name: 'Off' })
    expect((off as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(off)
    expect(onSelect).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByRole('button', { name: 'A' }), { key: 'ArrowRight' })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'B' }))

    const css = readFileSync('src/css/dock.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const rule = (selector: string) => [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].find(([, list]) => list!.split(',').map(s => s.trim()).includes(selector))?.[2]
    // Its parts dimmed, not its description, which is read in full muted (desk#475).
    expect(rule('.desk-stack-item:disabled')).toMatch(/cursor: not-allowed;/)
    expect(rule('.desk-stack-item:disabled > :not(.desk-stack-description)')).toMatch(/opacity: \.45;/)
  })
})

// Only a stack's 2×2 preview is drawn larger than one glyph: a stack with an icon of its own (as a host's dock
// always draws one) is the size of the items around it.
describe('a stack’s glyph', () => {
  it('is marked as a preview only when the stack has no icon of its own', () => {
    render(
      <DeskProvider desk={createDesk()}>
        <Dock
          entries={[
            dockStack({ id: 'grid', label: 'Grid', items: [{ id: 'a', label: 'A', icon: <svg /> }] }),
            dockStack({ id: 'own', label: 'Own', icon: <svg />, items: [{ id: 'b', label: 'B', icon: <svg /> }] }),
          ]}
        />
      </DeskProvider>,
    )
    expect(screen.getByRole('button', { name: 'Grid' }).hasAttribute('data-preview')).toBe(true)
    expect(screen.getByRole('button', { name: 'Own' }).hasAttribute('data-preview')).toBe(false)
  })

  // The card edges behind a stack's own glyph (#216) read as a rendering glitch and went (#227): a stack's own
  // picture is drawn as an item's, and its badge, where it has one, sits on its corner as on any item.
  it('keeps a preview\'s cells square for a stack of two: two rows always, as two columns', () => {
    const css = readFileSync('src/css/dock.css', 'utf8')
    const rule = css.slice(css.indexOf('.desk-dock-preview {'), css.indexOf('}', css.indexOf('.desk-dock-preview {')))
    expect(rule).toMatch(/grid-template-columns: 1fr 1fr;/)
    expect(rule).toMatch(/grid-template-rows: 1fr 1fr;/)
  })

  // A stack of one has one cell: left in the 2×2 grid's first cell it sits in the tile's top-left corner (#507).
  // It stands centred instead, at a cell's size; a stack of two, three or four fills the grid's cells in order.
  it('draws a stack of one’s picture centred in the tile, at a cell’s size, and leaves stacks of two to four in their cells', () => {
    const style = document.head.appendChild(document.createElement('style'))
    style.textContent = readFileSync('src/css/dock.css', 'utf8')
    const members = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `${n}-${i}`, label: `M${n}-${i}`, icon: <svg /> }))
    try {
      render(
        <DeskProvider desk={createDesk()}>
          <Dock entries={[1, 2, 3, 4].map(n => dockStack({ id: `s${n}`, label: `Stack of ${n}`, items: members(n) }))} />
        </DeskProvider>,
      )
      const cells = (n: number) => [...screen.getByRole('button', { name: `Stack of ${n}` }).querySelectorAll<HTMLElement>('.desk-dock-preview > span')]
      const placed = (cell: HTMLElement) => {
        const s = getComputedStyle(cell)
        // jsdom keeps a shorthand as written, without its longhands: the grid's whole area, centred in it.
        return {
          area: s.getPropertyValue('grid-area'),
          place: s.getPropertyValue('place-self'),
          width: s.getPropertyValue('width'),
          height: s.getPropertyValue('height'),
          sizing: s.getPropertyValue('box-sizing'),
        }
      }
      // Half the preview, less half its 3px gap: the size each cell of the 2×2 grid has.
      const cell = 'calc(50% - 1.5px)'
      const [one] = cells(1)
      expect(cells(1)).toHaveLength(1)
      expect(placed(one!)).toEqual({ area: '1 / 1 / -1 / -1', place: 'center', width: cell, height: cell, sizing: 'border-box' })
      for (const n of [2, 3, 4]) {
        expect(cells(n)).toHaveLength(n)
        for (const each of cells(n)) expect(placed(each), `a cell of a stack of ${n}`).toEqual({ area: '', place: '', width: 'auto', height: 'auto', sizing: 'content-box' })
      }
    } finally {
      style.remove()
    }
  })

  it('draws no card edges behind a stack, with its own glyph or with a preview, forced colours included', () => {
    const css = readFileSync('src/css/dock.css', 'utf8')
    expect(css).not.toMatch(/\[data-stack\][^{]*::(before|after)/)
  })
})

// The running dot belongs to its tile: a 4px dot 2px off it, under a bottom dock and beside a side one alike.
describe('the running dot', () => {
  it('sits 2px off its tile on every side', () => {
    const css = readFileSync('src/css/dock.css', 'utf8')
    const rule = (selector: string) => css.slice(css.indexOf(selector), css.indexOf('}', css.indexOf(selector)))
    expect(rule('.desk-dock-item[data-running]::after {')).toMatch(/bottom: -6px;/)
    expect(rule('.desk-dock[data-side="left"] .desk-dock-item[data-running]::after {')).toMatch(/left: -6px;/)
    expect(rule('.desk-dock[data-side="right"] .desk-dock-item[data-running]::after {')).toMatch(/right: -6px;/)
  })

  // GNOME's tiles are transparent, so its dot stands by the glyph: 46% of the item (a stack's 2×2 preview 72%),
  // centred, so 27% (14%) in; 4px off it, and 4px wide.
  it('sits 4px off the glyph in the GNOME look, where no tile shows', () => {
    const css = readFileSync('src/css/looks.css', 'utf8')
    const rule = (selector: string) => css.slice(css.indexOf(selector), css.indexOf('}', css.indexOf(selector)))
    expect(rule('[data-look="gnome"] .desk-dock {\n  --desk-dock-dot-glyph')).toMatch(/--desk-dock-dot-glyph: calc\(27% - 8px\)/)
    expect(rule('[data-look="gnome"] .desk-dock .desk-dock-item[data-stack][data-preview] {')).toMatch(/--desk-dock-dot-glyph: calc\(14% - 8px\)/)
    for (const [side, edge] of [['bottom', 'bottom'], ['left', 'left'], ['right', 'right']])
      expect(rule(`[data-look="gnome"] .desk-dock[data-side="${side}"] .desk-dock-item[data-running]::after {`))
        .toMatch(new RegExp(`${edge}: var\\(--desk-dock-dot-glyph\\)`))
    // the glyph's share of its item, which the 27% and 14% come from
    const dock = readFileSync('src/css/dock.css', 'utf8')
    expect(dock.slice(dock.indexOf('.desk-dock-icon {'), dock.indexOf('}', dock.indexOf('.desk-dock-icon {')))).toMatch(/width: 46%;/)
    expect(dock).toMatch(/\.desk-dock-item\[data-stack\]\[data-preview\] \.desk-dock-icon \{\s*width: 72%;/)
  })
})

// More's count is its picture (desk#274). Where tiles are transparent, GNOME and Windows, it stands on the plate a tile
// shows lit; a forced palette draws it as a button, with its edge, in every look and over that plate and its hover.
describe("More's plate", () => {
  const rules = parse([
    { part: 'dock', css: readFileSync('src/css/dock.css', 'utf8') },
    { part: 'looks', css: readFileSync('src/css/looks.css', 'utf8') },
  ])
  const more = '.desk-dock .desk-dock-item:has(> .desk-dock-icon > .desk-dock-more)'

  it.each(['gnome', 'windows'])('stands on the lit plate in the %s look, as a hovered tile does', look => {
    const plate = rules.find(r => !r.at.length && r.selectors.includes(`[data-look="${look}"] ${more}`))
    expect(plate?.decls.get('background')).toBe('var(--desk-dock-plate)')
    const hover = rules.find(r => !r.at.length && r.selectors.includes(`[data-look="${look}"] .desk-dock .desk-dock-item:hover:not(:disabled)`))
    expect(hover?.decls.get('background')).toBe('var(--desk-dock-plate)')
    const token = rules.find(r => !r.at.length && r.selectors.includes(`[data-look="${look}"] .desk-dock`) && r.decls.has('--desk-dock-plate'))
    expect(token?.decls.get('--desk-dock-plate')).toBe('color-mix(in srgb, var(--desk-ink) 12%, transparent)')
  })

  // Lit already, More would show no hover on the plate a hovered tile gets: it deepens to a plate of its own.
  it.each(['gnome', 'windows'])('deepens to the hover plate under the pointer in the %s look', look => {
    const hover = rules.find(r => !r.at.length && r.selectors.includes(`[data-look="${look}"] ${more}:hover:not(:disabled)`))
    expect(hover?.decls.get('background')).toBe('var(--desk-dock-plate-hover)')
    const plate = rules.find(r => !r.at.length && r.selectors.includes(`[data-look="${look}"] ${more}`))
    expect(hover?.order).toBeGreaterThan(plate?.order ?? Infinity)
    const token = rules.find(r => !r.at.length && r.selectors.includes(`[data-look="${look}"] .desk-dock`) && r.decls.has('--desk-dock-plate-hover'))
    const share = (value: string | undefined) => Number(/var\(--desk-ink\) (\d+)%, transparent\)$/.exec(value ?? '')?.[1])
    expect(share(token?.decls.get('--desk-dock-plate-hover'))).toBe(20)
    expect(share(token?.decls.get('--desk-dock-plate-hover'))).toBeGreaterThan(share(token?.decls.get('--desk-dock-plate')))
  })

  it('is ButtonFace under ButtonText, with an edge, in forced colours, after the plate and the hover', () => {
    const forced = rules.find(r => inMedia(r, 'forced-colors: active') && r.selectors.includes(`:root ${more}`))
    expect(forced?.selectors).toContain(`:root ${more}:hover:not(:disabled)`)
    expect(forced?.decls.get('background')).toBe('ButtonFace')
    expect(forced?.decls.get('color')).toBe('ButtonText')
    expect(forced?.decls.get('border')).toBe('1px solid ButtonText')
    const lit = rules.filter(r => r.selectors.some(s => /^\[data-look="(gnome|windows)"\] \.desk-dock \.desk-dock-item(:hover|:has)/.test(s)))
    expect(lit.length).toBeGreaterThan(0)
    for (const r of lit) expect(r.order).toBeLessThan(forced?.order ?? -1)
  })

  it("draws More's attention dot as a badge with nothing in it, CanvasText in forced colours", () => {
    const dot = rules.find(r => !r.at.length && r.selectors.includes('.desk-dock-badge[data-dot]'))
    expect(dot?.decls.get('padding')).toBe('0')
    expect(dot?.decls.get('width')).toBe(dot?.decls.get('height'))
    const forced = rules.find(r => inMedia(r, 'forced-colors: active') && r.selectors.includes('.desk-dock-badge[data-dot]'))
    expect(forced?.decls.get('background')).toBe('CanvasText')
  })
})

// What a hosted app's dock sends a host: every field the host draws, and a disabled item it cannot run.
describe('hostDockModel', () => {
  it('sends separators, descriptions and disabled items, and selecting a disabled one does nothing', () => {
    const desk = createDesk()
    const onSelect = vi.fn()
    const { model, run } = hostDockModel(
      [
        dockItem({ id: 'rides', label: 'Rides', icon }),
        dockSeparator('kept'),
        dockStack({ id: 'more', label: 'More', image: '/more.png', items: [{ id: 'log', label: 'Log', icon, description: 'What happened', disabled: true, onSelect }] }),
      ],
      desk.getState(),
    )
    expect(model[1]).toEqual({ type: 'separator', id: 'kept' })
    expect(model[2]).toEqual({
      type: 'stack',
      id: 'more',
      label: 'More',
      image: '/more.png',
      items: [{ type: 'item', id: 'log', label: 'Log', description: 'What happened', disabled: true, running: false, focused: false, minimized: false }],
    })
    selectDockItem(desk, run.get('log')!)
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('leaves no rule at an end or doubled where the host’s Settings and About were taken out', () => {
    const desk = createDesk()
    const ids = (entries: DockEntry[]) => hostDockModel(entries, desk.getState()).model.map(e => e.id)
    // The system group as the README writes it, holding only Desk's own items: nothing left after its rule.
    expect(ids([dockItem({ id: 'rides', label: 'Rides', icon }), dockSeparator('system'), dockSettings(), dockAbout()])).toEqual(['rides'])
    // A System stack emptied between two groups: one rule left between them, not two.
    expect(
      ids([
        dockItem({ id: 'rides', label: 'Rides', icon }),
        dockSeparator('a'),
        dockStack({ id: 'system', label: 'System', items: [dockSettings(), dockAbout()] }),
        dockSeparator('b'),
        dockItem({ id: 'log', label: 'Log', icon }),
      ]),
    ).toEqual(['rides', 'a', 'log'])
  })
})

describe('an item whose name says more than its label (desk#482)', () => {
  it('is named and tipped by its name, in the dock and in a stack, while a stack shows its label', async () => {
    mount([
      dockItem({ id: 'mail', label: 'Mail', name: 'Mail, asleep', icon }),
      dockStack({ id: 'more', label: 'More', items: [{ id: 'maps', label: 'Maps', name: 'Maps, closed', icon }] }),
    ])
    const mail = within(dock()).getByRole('button', { name: 'Mail, asleep' })
    expect(mail.querySelector('.desk-dock-tip')?.textContent).toBe('Mail, asleep')
    fireEvent.click(within(dock()).getByRole('button', { name: 'More' }))
    const maps = await within(await screen.findByRole('dialog', { name: 'More' })).findByRole('button', { name: 'Maps, closed' })
    expect(maps.querySelector('.desk-stack-label')?.textContent).toBe('Maps')
  })

  // An empty name is no name (desk#566): `??` kept '' and the button lost its accessible name and its tip.
  it('is named and tipped by its label when its name is empty, in the dock and in a stack', async () => {
    mount([
      dockItem({ id: 'mail', label: 'Mail', name: '', icon }),
      dockStack({ id: 'more', label: 'More', items: [{ id: 'maps', label: 'Maps', name: '', icon }] }),
    ])
    const mail = within(dock()).getByRole('button', { name: 'Mail' })
    expect(mail.getAttribute('aria-label')).toBe('Mail')
    expect(mail.querySelector('.desk-dock-tip')?.textContent).toBe('Mail')
    fireEvent.click(within(dock()).getByRole('button', { name: 'More' }))
    const maps = await within(await screen.findByRole('dialog', { name: 'More' })).findByRole('button', { name: 'Maps' })
    expect(maps.hasAttribute('aria-label')).toBe(false)
  })
})

// With a stack or an item's menu open, no item shows its name tip, as a Mac's dock shows none (desk#506): another
// item's tip drew over the open panel. The rule keys on the dock holding an open item; each keeps its accessible name.
describe('the name tips while a stack or a menu is open', () => {
  const OPEN = '.desk-dock:has(.desk-dock-item:is([aria-expanded="true"], [data-menu-open]))'
  const rules = parse([{ part: 'dock', css: readFileSync('src/css/dock.css', 'utf8') }])

  it('hides every tip in the dock, over every rule in any part that shows one', () => {
    const hidden = rules.find(r => !r.at.length && r.selectors.includes(`${OPEN} .desk-dock-tip`))
    expect(hidden?.decls.get('opacity')).toBe('0')
    // Every part, in desk.css's order: a rule there that sets a tip's opacity and wins would bring it back.
    const all = parse([...PARTS, ...SEPARATE].map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') })))
    const hiding = all.find(r => !r.at.length && r.selectors.includes(`${OPEN} .desk-dock-tip`))!
    const showing = all.flatMap(r =>
      r === hiding || !r.decls.has('opacity') ? [] : r.selectors.filter(s => subject(s).startsWith('.desk-dock-tip')).map(selector => ({ selector, order: r.order })),
    )
    expect(showing.map(s => s.selector)).toContain('.desk-dock-item:hover .desk-dock-tip')
    expect(showing.map(s => s.selector)).toContain('.desk-dock-item:focus-visible .desk-dock-tip')
    expect(showing.filter(s => !beats({ selector: `${OPEN} .desk-dock-tip`, order: hiding.order }, s))).toEqual([])
  })

  it('marks the dock as holding an open stack while it is open, and keeps every item named', () => {
    mount(ENTRIES)
    expect(dock().matches(OPEN)).toBe(false)
    const garage = within(dock()).getByRole('button', { name: 'Garage' })
    fireEvent.click(garage)
    expect(screen.getByRole('dialog', { name: 'Garage' })).toBeTruthy()
    expect(dock().matches(OPEN)).toBe(true)
    // Named by aria-label, not the tip, which is hidden from assistive tech: the name holds while the tips are hidden.
    for (const name of ['Rides', 'Service', 'Garage']) {
      const button = within(dock()).getByRole('button', { name })
      expect(button.getAttribute('aria-label')).toBe(name)
      expect(button.querySelector('.desk-dock-tip')?.getAttribute('aria-hidden')).toBe('true')
    }
    fireEvent.click(garage)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(dock().matches(OPEN)).toBe(false)
  })

  it('marks the dock as holding an open menu while an item’s menu is open', () => {
    mount([
      dockItem({ id: 'music', label: 'Music', icon, contextMenu: () => [{ type: 'action', label: 'Open', onSelect: () => {} }] }),
      dockItem({ id: 'rides', label: 'Rides', icon }),
    ])
    expect(dock().matches(OPEN)).toBe(false)
    const music = within(dock()).getByRole('button', { name: 'Music' })
    fireEvent.contextMenu(music, { clientX: 30, clientY: 30 })
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(dock().matches(OPEN)).toBe(true)
    expect(within(dock()).getByRole('button', { name: 'Rides' })).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(dock().matches(OPEN)).toBe(false)
  })

  it('marks the dock as holding an open menu while a stack’s own menu is open', () => {
    mount([
      dockStack({ id: 'tools', label: 'Tools', items: [{ id: 'find', label: 'Find', icon }], contextMenu: () => [{ type: 'action', label: 'Remove', onSelect: () => {} }] }),
      dockItem({ id: 'rides', label: 'Rides', icon }),
    ])
    const tools = within(dock()).getByRole('button', { name: 'Tools' })
    fireEvent.contextMenu(tools, { clientX: 30, clientY: 30 })
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(dock().matches(OPEN)).toBe(true)
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(dock().matches(OPEN)).toBe(false)
  })
})
