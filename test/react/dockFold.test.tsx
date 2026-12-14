// @vitest-environment jsdom
import { StrictMode } from 'react'
import { renderToString } from 'react-dom/server'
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
const NO_FOLD: readonly string[] = []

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

const toolbar = () => screen.getByRole('toolbar', { name: /^Dock/ })
const shown = () => [...toolbar().querySelectorAll<HTMLElement>('.desk-dock-item, .desk-dock-separator')].map(e => e.getAttribute('aria-label') ?? '|')

describe('a dock folding into More (desk#274)', () => {
  it.each(['left', 'bottom'] as const)('folds the last windows into one More stack that says its count, on the %s', side => {
    // Room for six buttons and both rules at the least size.
    const room = 18 + 2 * 9 + 6 * 48 + 7 * 6
    mount(room, { side })
    const drawn = shown()
    expect(drawn.slice(0, 2)).toEqual(['Home', '|'])
    expect(drawn.at(-1)).toBe('Garage')
    const more = within(toolbar()).getByRole('button', { name: /^More, \d items$/ })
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
    expect(shown()).toEqual(['X', 'More, 4 items'])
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
    expect(shown()).toEqual(['X', 'A', 'More, 3 items'])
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
    // Focus that left the dock is not brought back to More.
    expect(document.activeElement).toBe(document.body)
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
    const room = 18 + 2 * 9 + 6 * 48 + 7 * 6
    const layout = fakeDockLayout(tokens, room)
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
    // The probe drawn at the sizes is resized, in the same room.
    act(() => layout.resize(room))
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

  // More shows only its own count: a folded window waiting on the person gives it the attention dot, and says so in its
  // name, never a second number beside the count that would read as one with it (HIG §4).
  it.each([
    [['Eight'], '1 needs attention'],
    [['Seven', 'Eight'], '2 need attention'],
  ])("gives More the attention dot, not the folded windows' badges, for %j", (badged, said) => {
    const entries = ENTRIES.map(e => (badged.includes(e.id) && e.type === 'item' ? { ...e, badge: 3 } : e))
    mount(18 + 2 * 9 + 6 * 48 + 7 * 6, { entries })
    const more = within(toolbar()).getByRole('button', { name: new RegExp(`^More, \\d items, ${said}$`) })
    expect(more.hasAttribute('aria-describedby')).toBe(false)
    const badges = [...more.querySelectorAll('.desk-dock-badge')]
    expect(badges).toHaveLength(1)
    expect(badges[0]?.hasAttribute('data-dot')).toBe(true)
    expect(badges[0]?.textContent).toBe('')
    expect(badges[0]?.getAttribute('aria-hidden')).toBe('true')
    // Its count is all the number it draws.
    expect(more.querySelector('.desk-dock-more')?.textContent).toBe(/\d+/.exec(more.getAttribute('aria-label') ?? '')?.[0])
    // Inside, each window keeps its own badge.
    fireEvent.click(more)
    const panel = screen.getByRole('dialog', { name: more.getAttribute('aria-label') ?? '' })
    expect([...panel.querySelectorAll('.desk-dock-badge')].map(b => b.textContent)).toEqual(badged.map(() => '3'))
  })

  it('draws no dot on More when no folded window is waiting, and none on an ordinary stack', () => {
    mount(18 + 2 * 9 + 6 * 48 + 7 * 6)
    expect(within(toolbar()).getByRole('button', { name: /^More, \d items$/ }).querySelector('.desk-dock-badge')).toBeNull()
  })

  it('keeps the summed badge on an ordinary stack', () => {
    const entries = ENTRIES.map(e =>
      e.type === 'stack' ? { ...e, items: [{ id: 'bikes', label: 'Bikes', icon, badge: 2 }, { id: 'tools', label: 'Tools', icon, badge: 3 }] } : e,
    )
    mount(18 + 2 * 9 + 6 * 48 + 7 * 6, { entries })
    const garage = within(toolbar()).getByRole('button', { name: 'Garage' })
    expect(garage.querySelector('[data-dot]')).toBeNull()
    expect(document.getElementById(garage.getAttribute('aria-describedby') ?? '')?.textContent).toBe('5')
  })

  it('leaves its fit alone while it is not drawn, as in a hidden workspace', () => {
    const layout = mount(18 + 2 * 9 + 10 * 52 + 11 * 6)
    act(() => layout.resize(0))
    expect(screen.queryByRole('button', { name: /^More/ })).toBeNull()
    expect(toolbar().style.getPropertyValue('--desk-dock-size')).toBe('52px')
  })

  // An unset or invalid token draws the probe at 0 px (a page without tokens.css): no fit, rather than a fit to nothing.
  it.each([
    { largest: 0, least: 48 },
    { largest: 56, least: 0 },
    { largest: -4, least: -4 },
  ])('leaves its fit off while a size draws nothing, %j', tokens => {
    fakeDockLayout(tokens, 18 + 2 * 9 + 6 * 48 + 7 * 6)
    render(
      <DeskProvider desk={createDesk()}>
        <Dock entries={ENTRIES} fold={FOLD} />
      </DeskProvider>,
    )
    expect(screen.queryByRole('button', { name: /^More/ })).toBeNull()
    expect(toolbar().style.getPropertyValue('--desk-dock-size')).toBe('')
  })

  it('folds nothing without fold, and settles rather than measuring each render', () => {
    fakeDockLayout({ largest: 56, least: 48 }, 100)
    const desk = createDesk()
    const dock = (n: number) => (
      <DeskProvider desk={desk}>
        <Dock entries={ENTRIES} fold={NO_FOLD} label={`Dock ${n}`} />
      </DeskProvider>
    )
    const { rerender } = render(dock(0))
    expect(screen.queryByRole('button', { name: /^More/ })).toBeNull()
    expect(toolbar().style.getPropertyValue('--desk-dock-size')).toBe('48px')
    // A measure reads the dock's style; a render that changes nothing the fit depends on reads nothing.
    const measures = () => vi.mocked(window.getComputedStyle).mock.calls.filter(([el]) => el.classList.contains('desk-dock-probe')).length
    const before = measures()
    expect(before).toBeGreaterThan(0)
    rerender(dock(1))
    rerender(dock(2))
    expect(measures()).toBe(before)
  })
})

/* Whose items fold (desk#274 review): a fold held under the pointer or the keyboard is held for the same items only. */
describe("More and its fold's owner", () => {
  const group = (names: readonly string[]): DockEntry[] => [dockItem({ id: 'home', label: 'Home', icon }), dockSeparator('a'), ...names.map(n => dockItem({ id: n, label: n, icon }))]
  const A = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10']
  const B = ['B1', 'B2', 'B3']
  // Room for Home, a rule and six buttons at 48: A must fold, B fits whole.
  const ROOM = 18 + 9 + 7 * 48 + 7 * 6
  const focusVisible = () => {
    const matches = Element.prototype.matches
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
      return selector === ':focus-visible' ? this === document.activeElement : matches.call(this, selector)
    })
  }
  function shown(first: readonly string[], key?: (names: readonly string[]) => string, onHoverChange?: (hovered: boolean) => void) {
    fakeDockLayout({ largest: 56, least: 48 }, ROOM)
    const desk = createDesk()
    const ui = (names: readonly string[]) => (
      <DeskProvider desk={desk}>
        <Dock entries={group(names)} fold={names} {...(key ? { foldKey: key(names) } : {})} {...(onHoverChange ? { onHoverChange } : {})} />
      </DeskProvider>
    )
    const r = render(ui(first))
    return (names: readonly string[]) => act(() => r.rerender(ui(names)))
  }
  const more = () => within(toolbar()).queryByRole('button', { name: /^More/ })

  it.each([
    ['without a foldKey', undefined],
    ['with a foldKey', (names: readonly string[]) => names[0]?.slice(0, 1) ?? ''],
  ])('refits at once for another workspace under the pointer, %s', (_, key) => {
    const show = shown(A, key)
    expect(more()).toBeTruthy()
    // The person clicked B's workspace icon in the dock.
    fireEvent.pointerEnter(toolbar())
    show(B)
    expect(more()).toBeNull()
    // And back: A overflows no more than it did.
    show(A)
    expect(more()?.getAttribute('aria-label')).toMatch(/^More, \d items$/)
  })

  it('refits at once for another workspace with the keyboard on the dock', () => {
    focusVisible()
    const show = shown(A)
    act(() => within(toolbar()).getByRole('button', { name: 'Home' }).focus())
    show(B)
    expect(more()).toBeNull()
  })

  it("keeps More open, and focus in its panel, as its last window closes", () => {
    focusVisible()
    const show = shown(A)
    const button = more()
    if (!button) throw new Error('no More')
    act(() => button.focus())
    fireEvent.click(button)
    const first = within(screen.getByRole('dialog')).getAllByRole('button')[0]
    act(() => first?.focus())
    expect(toolbar().contains(document.activeElement)).toBe(true)
    // A10, the last folded window (not the focused one), closes.
    show(A.slice(0, -1))
    expect(more()).toBe(button)
    expect(screen.queryByRole('dialog')).not.toBeNull()
    expect(document.activeElement).toBe(first)
  })

  it('moves focus to the item that takes its place as More goes', () => {
    const show = shown(A)
    const button = more()
    if (!button) throw new Error('no More')
    act(() => button.focus())
    const at = within(toolbar()).getAllByRole('button').indexOf(button)
    // The first window More holds is at its place, and the ones after it close: the rest fit, and More goes with focus on it.
    const taking = A[at - 1] ?? ''
    show(A.slice(0, at))
    expect(more()).toBeNull()
    const into = within(toolbar()).getByRole('button', { name: taking })
    expect(within(toolbar()).getAllByRole('button').indexOf(into)).toBe(at)
    expect(document.activeElement).toBe(into)
    expect(within(toolbar()).getAllByRole('button').filter(b => b.tabIndex === 0)).toEqual([into])
  })

  it('leaves focus where it went once it has left the dock, as More goes', () => {
    const show = shown(A)
    const button = more()
    if (!button) throw new Error('no More')
    act(() => button.focus())
    const at = within(toolbar()).getAllByRole('button').indexOf(button)
    // The person clicks the desk: focus leaves the dock for nowhere.
    act(() => button.blur())
    show(A.slice(0, at))
    expect(more()).toBeNull()
    expect(document.activeElement).toBe(document.body)
  })

  // Another workspace's items that fold too (desk#274 round 3): More goes with focus on it and the new More comes a commit
  // later, once the fit is the new owner's. Focus goes to that More, not to whatever stood at the old one's place.
  const C = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10', 'C11', 'C12']
  const byLetter = (names: readonly string[]) => names[0]?.slice(0, 1) ?? ''
  describe.each([
    ['without a foldKey', undefined],
    ['with a foldKey', byLetter],
  ])('switching workspace with focus on More, %s', (_, key) => {
    it("moves focus to the other workspace's More when its items fold too", () => {
      focusVisible()
      const show = shown(A, key)
      act(() => more()?.focus())
      show(C)
      expect(more()?.getAttribute('aria-label')).toMatch(/^More, \d+ items$/)
      expect(document.activeElement).toBe(more())
    })

    it.each([['C', C], ['B', B]] as const)('tells the host of no hover change as the keyboard on More switches to %s', (_, to) => {
      focusVisible()
      const calls: boolean[] = []
      const show = shown(A, key, hovered => calls.push(hovered))
      act(() => more()?.focus())
      calls.length = 0
      show(to)
      expect(calls).toEqual([])
      expect(toolbar().contains(document.activeElement)).toBe(true)
    })

    it("moves focus from More's panel to the other workspace's More", () => {
      focusVisible()
      const show = shown(A, key)
      const button = more()
      if (!button) throw new Error('no More')
      act(() => button.focus())
      fireEvent.click(button)
      act(() => within(screen.getByRole('dialog')).getAllByRole('button')[0]?.focus())
      show(C)
      expect(document.activeElement).toBe(more())
    })

    it("moves focus to the item at More's place when the other workspace's items fit", () => {
      focusVisible()
      const show = shown(A, key)
      const button = more()
      if (!button) throw new Error('no More')
      act(() => button.focus())
      const at = within(toolbar()).getAllByRole('button').indexOf(button)
      show(B)
      expect(more()).toBeNull()
      const buttons = within(toolbar()).getAllByRole('button')
      expect(document.activeElement).toBe(buttons[Math.min(at, buttons.length - 1)])
    })
  })

  // An item that went with its workspace did not fold: focus stays where it went, whether the next workspace folds or not.
  it.each([
    ['without a foldKey', 'C', undefined, C],
    ['with a foldKey', 'C', byLetter, C],
    ['without a foldKey', 'B', undefined, B],
  ])('leaves focus where it went when the item it was on goes with its workspace, %s, to %s', (_, __, key, next) => {
    focusVisible()
    const show = shown(A, key)
    act(() => within(toolbar()).getByRole('button', { name: 'A3' }).focus())
    show(next)
    expect(document.activeElement).toBe(document.body)
  })

  it("moves focus to the other workspace's More when the pointer had put it on More", () => {
    const show = shown(A, byLetter)
    act(() => more()?.focus())
    show(C)
    expect(document.activeElement).toBe(more())
  })

  it('follows More as the windows before it close, and hands focus to the item at its last place as it goes', () => {
    focusVisible()
    // Two workspaces after the front one's items, so a place More has left names another item.
    const trailing = (names: readonly string[]): DockEntry[] => [
      ...group(names),
      dockSeparator('b'),
      dockItem({ id: 'w1', label: 'W1', icon }),
      dockItem({ id: 'w2', label: 'W2', icon }),
    ]
    fakeDockLayout({ largest: 56, least: 48 }, 18 + 2 * 9 + 9 * 48 + 10 * 6)
    const desk = createDesk()
    const ui = (names: readonly string[]) => (
      <DeskProvider desk={desk}>
        <Dock entries={trailing(names)} fold={names} foldKey="A" />
      </DeskProvider>
    )
    const r = render(ui(A))
    const button = more()
    if (!button) throw new Error('no More')
    act(() => button.focus())
    const buttons = () => within(toolbar()).getAllByRole('button')
    expect(buttons().indexOf(button)).toBe(6)
    // Under the keyboard the fold is held: as windows close More takes the place of the first it holds, further left.
    for (let n = A.length - 1; n >= 2; n--) {
      act(() => r.rerender(ui(A.slice(0, n))))
      expect(document.activeElement).toBe(more())
    }
    expect(buttons().indexOf(more() ?? button)).toBe(1)
    act(() => r.rerender(ui(['A1'])))
    expect(more()).toBeNull()
    // A1 now stands where More last was; at More's first place stands W2.
    expect(document.activeElement).toBe(within(toolbar()).getByRole('button', { name: 'A1' }))
  })

  it('hands focus to the item at the place More was last drawn, when windows before it close and the rest fit at once', () => {
    // A pointer focused More: the fold is not held, so More goes in the commits that follow one change. Where it stood in
    // between was never painted.
    fakeDockLayout({ largest: 56, least: 48 }, 18 + 2 * 9 + 9 * 48 + 10 * 6)
    const trailing = (names: readonly string[]): DockEntry[] => [
      ...group(names),
      dockSeparator('b'),
      dockItem({ id: 'w1', label: 'W1', icon }),
      dockItem({ id: 'w2', label: 'W2', icon }),
    ]
    const desk = createDesk()
    const ui = (names: readonly string[]) => (
      <DeskProvider desk={desk}>
        <Dock entries={trailing(names)} fold={names} foldKey="A" />
      </DeskProvider>
    )
    const r = render(ui(A))
    const button = more()
    if (!button) throw new Error('no More')
    act(() => button.focus())
    expect(within(toolbar()).getAllByRole('button').indexOf(button)).toBe(6)
    // A2 to A5, before More, close, and the rest fit.
    act(() => r.rerender(ui(['A1', ...A.slice(5)])))
    expect(more()).toBeNull()
    expect(within(toolbar()).getAllByRole('button').indexOf(document.activeElement as HTMLButtonElement)).toBe(6)
  })

  it("moves focus to More when the window focused in its panel closes", () => {
    focusVisible()
    const show = shown(A)
    const button = more()
    if (!button) throw new Error('no More')
    act(() => button.focus())
    fireEvent.click(button)
    const last = within(screen.getByRole('dialog')).getAllByRole('button').at(-1)
    act(() => last?.focus())
    expect(last?.textContent).toBe('A10')
    show(A.slice(0, -1))
    expect(more()).toBe(button)
    expect(document.activeElement).toBe(button)
  })

  it('forgets More once the arrows take focus to an item, as that item and More go', () => {
    focusVisible()
    const show = shown(A)
    const button = more()
    if (!button) throw new Error('no More')
    act(() => button.focus())
    fireEvent.keyDown(button, { key: 'ArrowUp' })
    expect(document.activeElement).not.toBe(button)
    // The item the arrows reached goes with its workspace: focus stays where it went, not at More's old place.
    show(B)
    expect(more()).toBeNull()
    expect(document.activeElement).toBe(document.body)
  })

  it("leaves focus on a workspace's item that stays, as the next workspace's items fold", () => {
    focusVisible()
    const show = shown(B, byLetter)
    const home = within(toolbar()).getByRole('button', { name: 'Home' })
    act(() => home.focus())
    show(C)
    expect(more()).not.toBeNull()
    expect(document.activeElement).toBe(home)
  })

  it('moves focus to More when the item it is on folds into it, whatever put it there', () => {
    // A pointer focused it: no focus ring, so the fold is not held for it.
    const matches = Element.prototype.matches
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
      return selector === ':focus-visible' ? false : matches.call(this, selector)
    })
    const layout = fakeDockLayout({ largest: 56, least: 48 }, 2000)
    render(
      <DeskProvider desk={createDesk()}>
        <Dock entries={group(A)} fold={A} />
      </DeskProvider>,
    )
    act(() => within(toolbar()).getByRole('button', { name: 'A10' }).focus())
    expect(more()).toBeNull()
    act(() => layout.resize(ROOM))
    expect(more()?.getAttribute('aria-label')).toMatch(/^More, \d+ items$/)
    expect(document.activeElement).toBe(more())
  })

  it('leaves focus where it went when an item it was on closed, as a later fold comes', () => {
    const layout = fakeDockLayout({ largest: 56, least: 48 }, 2000)
    const desk = createDesk()
    const ui = (names: readonly string[]) => (
      <DeskProvider desk={desk}>
        <Dock entries={group(names)} fold={names} foldKey="A" />
      </DeskProvider>
    )
    const r = render(ui(A))
    act(() => within(toolbar()).getByRole('button', { name: 'A10' }).focus())
    // A10's window closes: focus goes with it, to nowhere.
    act(() => r.rerender(ui(A.slice(0, -1))))
    expect(document.activeElement).toBe(document.body)
    act(() => layout.resize(ROOM))
    expect(more()).not.toBeNull()
    expect(document.activeElement).toBe(document.body)
  })

  it('makes one probe across renders, in StrictMode too, and none when drawn on the server', () => {
    fakeDockLayout({ largest: 56, least: 48 }, ROOM)
    const made = vi.spyOn(document, 'createElement')
    const probes = () => made.mock.results.filter(x => (x.value as HTMLElement).className === 'desk-dock-probe').length
    const desk = createDesk()
    const ui = (names: readonly string[]) => (
      <StrictMode>
        <DeskProvider desk={desk}>
          <Dock entries={group(names)} fold={names} />
        </DeskProvider>
      </StrictMode>
    )
    const r = render(ui(A))
    const first = probes()
    for (let i = 0; i < 10; i++) r.rerender(ui(i % 2 ? A : A.slice(0, 9)))
    expect(document.querySelectorAll('.desk-dock-probe')).toHaveLength(1)
    expect(probes()).toBe(first)
    r.unmount()
    const html = renderToString(
      <DeskProvider desk={createDesk()}>
        <Dock entries={group(A)} fold={A} />
      </DeskProvider>,
    )
    expect(html).toContain('desk-dock')
    expect(html).not.toContain('desk-dock-probe')
  })

  it('draws its probe hidden from everyone, in the dock\'s parent, and takes it away with the dock', () => {
    const { unmount } = render(
      <div data-testid="room">
        <DeskProvider desk={createDesk()}>
          <Dock entries={group(A)} fold={A} />
        </DeskProvider>
      </div>,
    )
    const probe = screen.getByTestId('room').querySelector(':scope > .desk-dock-probe')
    expect(probe?.getAttribute('aria-hidden')).toBe('true')
    expect((probe as HTMLElement | null)?.style.position).toBe('absolute')
    expect((probe as HTMLElement | null)?.style.visibility).toBe('hidden')
    unmount()
    expect(document.querySelector('.desk-dock-probe')).toBeNull()
  })
})
