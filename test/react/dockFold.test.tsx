// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDesk } from '../../src/core/index.js'
import { Dock, DeskProvider, dockItem, dockSeparator, dockStack } from '../../src/react/index.js'
import type { DockEntry, DockSide } from '../../src/react/index.js'
import { fakeDockLayout } from '../dockLayout.js'

/* A dock that cannot hold its buttons folds the entries it may into one More stack (desk#274), drawn. */

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const icon = <svg />
const WINDOWS = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight']
const ENTRIES: readonly DockEntry[] = [
  dockItem({ id: 'home', label: 'Home', icon }),
  dockSeparator('a'),
  ...WINDOWS.map(label => dockItem({ id: label, label, icon })),
  dockSeparator('b'),
  dockStack({ id: 'garage', label: 'Garage', items: [{ id: 'bikes', label: 'Bikes', icon }] }),
]
// The windows may fold, and the stack is named too: only items fold.
const FOLD = [...WINDOWS, 'garage']

function mount(room: number, { side, entries = ENTRIES, fold = FOLD, onStackOpenChange }: { side?: DockSide; entries?: readonly DockEntry[]; fold?: readonly string[]; onStackOpenChange?: (open: boolean) => void } = {}) {
  const layout = fakeDockLayout({ largest: 56, least: 48 }, room)
  const dock = (
    <DeskProvider desk={createDesk()}>
      <Dock entries={entries} fold={fold} {...(side ? { side } : {})} {...(onStackOpenChange ? { onStackOpenChange } : {})} />
    </DeskProvider>
  )
  render(dock)
  return layout
}

const toolbar = () => screen.getByRole('toolbar', { name: 'Dock' })
const shown = () => [...toolbar().querySelectorAll<HTMLElement>('.desk-dock-item, .desk-dock-separator')].map(e => e.getAttribute('aria-label') ?? '|')

describe('a dock folding into More (desk#274)', () => {
  it.each(['left', 'bottom'] as const)('folds the last windows into one More stack that says its count, on the %s', side => {
    // Room for six buttons and both rules at the least size.
    const room = 18 + 2 * 9 + 6 * 48 + 7 * 6
    mount(room, { side })
    const drawn = shown()
    expect(drawn.slice(0, 2)).toEqual(['Home', '|'])
    expect(drawn.at(-1)).toBe('Garage')
    const more = within(toolbar()).getByRole('button', { name: /^More, \d windows$/ })
    const count = Number(/\d+/.exec(more.getAttribute('aria-label') ?? '')?.[0])
    expect(more.querySelector('.desk-dock-more')?.textContent).toBe(String(count))
    expect(drawn).toEqual(['Home', '|', ...WINDOWS.slice(0, 8 - count), more.getAttribute('aria-label'), '|', 'Garage'])
    // What is drawn fits, at the least size.
    expect(toolbar().style.getPropertyValue('--desk-dock-size')).toBe('48px')
    expect(18 + 2 * 9 + drawn.filter(l => l !== '|').length * 48 + (drawn.length - 1) * 6).toBeLessThanOrEqual(room)
    fireEvent.click(more)
    const panel = screen.getByRole('dialog', { name: more.getAttribute('aria-label') ?? '' })
    expect(within(panel).getAllByRole('button').map(b => b.textContent)).toEqual(WINDOWS.slice(8 - count))
  })

  it('keeps one tab stop, and the arrows reach More', () => {
    mount(18 + 2 * 9 + 6 * 48 + 7 * 6)
    const buttons = within(toolbar()).getAllByRole('button')
    expect(buttons.filter(b => b.tabIndex === 0).map(b => b.getAttribute('aria-label'))).toEqual(['Home'])
    const more = within(toolbar()).getByRole('button', { name: /^More/ })
    act(() => buttons[0]?.focus())
    for (let i = 0; i < buttons.indexOf(more); i++) fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(more)
    expect(within(toolbar()).getAllByRole('button').filter(b => b.tabIndex === 0)).toHaveLength(1)
  })

  it('grows smaller before it folds, and gives the size back to the host when the room comes back', () => {
    const layout = mount(18 + 2 * 9 + 10 * 52 + 11 * 6)
    expect(screen.queryByRole('button', { name: /^More/ })).toBeNull()
    expect(toolbar().style.getPropertyValue('--desk-dock-size')).toBe('52px')
    // The length forced on it to measure its room is gone again.
    expect(toolbar().style.height).toBe('')
    act(() => layout.resize(2000))
    // Not held at 56 px on the dock itself: the host's own value holds again, as it changes.
    expect(toolbar().style.getPropertyValue('--desk-dock-size')).toBe('')
  })

  it('unfolds when the room comes back, and closes More if it was open', () => {
    const told = vi.fn()
    const layout = mount(18 + 2 * 9 + 6 * 48 + 7 * 6, { onStackOpenChange: told })
    fireEvent.click(within(toolbar()).getByRole('button', { name: /^More/ }))
    expect(screen.getByRole('dialog')).toBeTruthy()
    act(() => layout.resize(2000))
    expect(shown()).toEqual(['Home', '|', ...WINDOWS, '|', 'Garage'])
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(told.mock.calls).toEqual([[true], [false]])
  })

  it('leaves no rule behind a group whose windows all folded', () => {
    const entries = [
      dockItem({ id: 'x', label: 'X', icon }),
      dockItem({ id: 'a', label: 'A', icon }),
      dockItem({ id: 'b', label: 'B', icon }),
      dockSeparator('kept'),
      dockItem({ id: 'c', label: 'C', icon }),
      dockItem({ id: 'd', label: 'D', icon }),
    ]
    mount(150, { entries, fold: ['a', 'b', 'c', 'd'] })
    expect(shown()).toEqual(['X', 'More, 4 windows'])
  })

  it('settles where folding tidies a rule away, rather than folding and unfolding a window in turn', () => {
    const entries = [
      dockItem({ id: 'x', label: 'X', icon }),
      dockItem({ id: 'a', label: 'A', icon }),
      dockItem({ id: 'b', label: 'B', icon }),
      dockSeparator('kept'),
      dockItem({ id: 'c', label: 'C', icon }),
      dockItem({ id: 'd', label: 'D', icon }),
    ]
    // Three folded fits once the rule goes; two would fit only were the rule gone, and keep it.
    mount(230, { entries, fold: ['a', 'b', 'c', 'd'] })
    expect(shown()).toEqual(['X', 'A', 'More, 3 windows'])
  })

  it("measures its buttons, not an open stack's panel hanging past its end", () => {
    // Every button fits at the least size, with no room to spare.
    mount(18 + 2 * 9 + 10 * 48 + 11 * 6)
    fireEvent.click(within(toolbar()).getByRole('button', { name: 'Garage' }))
    expect(screen.getByRole('dialog', { name: 'Garage' })).toBeTruthy()
    expect(shown()).toEqual(['Home', '|', ...WINDOWS, '|', 'Garage'])
    expect(toolbar().style.getPropertyValue('--desk-dock-size')).toBe('48px')
  })

  it('keeps the focused item where the keyboard is, and folds once focus leaves the dock', () => {
    // jsdom matches no :focus-visible; focus moved by the arrows would.
    const matches = Element.prototype.matches
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
      return selector === ':focus-visible' ? this === document.activeElement : matches.call(this, selector)
    })
    const layout = mount(2000)
    const eight = within(toolbar()).getByRole('button', { name: 'Eight' })
    act(() => eight.focus())
    act(() => layout.resize(18 + 2 * 9 + 6 * 48 + 7 * 6))
    expect(document.activeElement).toBe(eight)
    expect(screen.queryByRole('button', { name: /^More/ })).toBeNull()
    act(() => eight.blur())
    expect(within(toolbar()).getByRole('button', { name: /^More/ })).toBeTruthy()
  })

  it("holds the fold while the keyboard is in More's panel, and refits once it leaves the dock", () => {
    const matches = Element.prototype.matches
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
      return selector === ':focus-visible' ? this === document.activeElement : matches.call(this, selector)
    })
    const layout = mount(18 + 2 * 9 + 6 * 48 + 7 * 6)
    const more = within(toolbar()).getByRole('button', { name: /^More/ })
    fireEvent.click(more)
    const inPanel = within(screen.getByRole('dialog')).getAllByRole('button')[0]
    act(() => inPanel?.focus())
    act(() => layout.resize(2000))
    expect(document.activeElement).toBe(inPanel)
    expect(within(toolbar()).getByRole('button', { name: /^More/ })).toBe(more)
    act(() => inPanel?.blur())
    expect(shown()).toEqual(['Home', '|', ...WINDOWS, '|', 'Garage'])
  })

  it('grows smaller while the keyboard is on it', () => {
    const matches = Element.prototype.matches
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
      return selector === ':focus-visible' ? this === document.activeElement : matches.call(this, selector)
    })
    const layout = mount(2000)
    const eight = within(toolbar()).getByRole('button', { name: 'Eight' })
    act(() => eight.focus())
    // Every button fits at the least size: shrinking moves nothing out from under the keyboard.
    act(() => layout.resize(18 + 2 * 9 + 10 * 48 + 11 * 6))
    expect(toolbar().style.getPropertyValue('--desk-dock-size')).toBe('48px')
    expect(document.activeElement).toBe(eight)
  })

  it('refits once the pointer leaves', () => {
    const layout = mount(2000)
    fireEvent.pointerEnter(toolbar())
    act(() => layout.resize(18 + 2 * 9 + 6 * 48 + 7 * 6))
    expect(screen.queryByRole('button', { name: /^More/ })).toBeNull()
    fireEvent.pointerLeave(toolbar())
    expect(within(toolbar()).getByRole('button', { name: /^More/ })).toBeTruthy()
  })

  it('unfolds when its sizes change in the same room, as a host changing its dock size would', () => {
    const tokens = { largest: 56, least: 48 }
    fakeDockLayout(tokens, 18 + 2 * 9 + 6 * 48 + 7 * 6)
    const desk = createDesk()
    const dock = () => (
      <DeskProvider desk={desk}>
        <Dock entries={ENTRIES} fold={FOLD} />
      </DeskProvider>
    )
    const { rerender } = render(dock())
    expect(within(toolbar()).getByRole('button', { name: /^More/ })).toBeTruthy()
    // Every button fits at 24 px.
    tokens.least = 24
    rerender(dock())
    expect(screen.queryByRole('button', { name: /^More/ })).toBeNull()
    expect(shown()).toEqual(['Home', '|', ...WINDOWS, '|', 'Garage'])
  })

  it('unfolds when the windows it folded close, in the same room', () => {
    fakeDockLayout({ largest: 56, least: 48 }, 18 + 2 * 9 + 6 * 48 + 7 * 6)
    const desk = createDesk()
    const dock = (entries: readonly DockEntry[], fold: readonly string[]) => (
      <DeskProvider desk={desk}>
        <Dock entries={entries} fold={fold} />
      </DeskProvider>
    )
    const { rerender } = render(dock(ENTRIES, FOLD))
    expect(within(toolbar()).getByRole('button', { name: /^More/ })).toBeTruthy()
    // All but three windows close: what is left fits.
    const kept = ENTRIES.filter(e => !WINDOWS.slice(3).includes(e.id))
    rerender(dock(kept, WINDOWS.slice(0, 3)))
    expect(shown()).toEqual(['Home', '|', ...WINDOWS.slice(0, 3), '|', 'Garage'])
  })

  it("shows a folded window's badge on More", () => {
    const entries = ENTRIES.map(e => (e.id === 'Eight' && e.type === 'item' ? { ...e, badge: 3 } : e))
    mount(18 + 2 * 9 + 6 * 48 + 7 * 6, { entries })
    const more = within(toolbar()).getByRole('button', { name: /^More/ })
    expect(document.getElementById(more.getAttribute('aria-describedby') ?? '')?.textContent).toBe('3')
  })

  it('leaves its fit alone while it is not drawn, as in a hidden workspace', () => {
    const layout = mount(18 + 2 * 9 + 10 * 52 + 11 * 6)
    act(() => layout.resize(0))
    expect(screen.queryByRole('button', { name: /^More/ })).toBeNull()
    expect(toolbar().style.getPropertyValue('--desk-dock-size')).toBe('52px')
  })

  it('folds nothing without fold, and settles rather than measuring each render', () => {
    mount(100, { fold: [] })
    expect(screen.queryByRole('button', { name: /^More/ })).toBeNull()
    expect(toolbar().style.getPropertyValue('--desk-dock-size')).toBe('48px')
  })
})
