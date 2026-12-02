// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDesk, focusedId } from '../../src/core/index.js'
import type { Desk } from '../../src/core/index.js'
import { Desktop, DeskProvider } from '../../src/react/index.js'
import type { Applet, DesktopProps } from '../../src/react/index.js'

afterEach(cleanup)

const body = (id: string) => <input aria-label={`${id} field`} />

const tree = (desk: Desk, props: Partial<DesktopProps>) => (
  <DeskProvider desk={desk}>
    <Desktop layout="desktop" title={id => id} renderWindow={body} {...props} />
  </DeskProvider>
)

function mount(props: Partial<DesktopProps>, desk = createDesk()) {
  const { rerender } = render(tree(desk, props))
  return { desk, update: (next: Partial<DesktopProps>) => rerender(tree(desk, next)) }
}

const applet = (id: string, extra: Partial<Applet> = {}): Applet => ({ id, label: id, content: `${id} content`, onSelect: () => {}, ...extra })
// Only shows: no click.
const shown = (id: string): Applet => ({ id, label: id, content: `${id} content` })
const THREE = [applet('one'), applet('two'), applet('three')]

const list = () => screen.getByRole('toolbar', { name: 'Applets' })
const button = (name: string) => within(list()).getByRole('button', { name: new RegExp(`^${name}`) })
const box = () => document.querySelector<HTMLElement>('.desk-applets')

describe('applets', () => {
  it('are nothing at all when the app gives none', () => {
    const without = mount({})
    expect(box()).toBeNull()
    const before = document.body.innerHTML
    without.update({ applets: [] })
    expect(document.body.innerHTML).toBe(before)
  })

  it('stand in the stage, before the windows, top right unless told otherwise', () => {
    const { desk, update } = mount({ applets: THREE })
    act(() => desk.open('rides'))
    const stage = document.querySelector('.desk-stage')
    expect(stage?.firstElementChild).toBe(box())
    expect(stage?.lastElementChild?.getAttribute('data-desk-window')).toBe('rides')
    expect(box()?.dataset.corner).toBe('top-right')
    update({ applets: THREE, appletCorner: 'bottom-left' })
    expect(box()?.dataset.corner).toBe('bottom-left')
  })

  it('are named for what they are and what they show', () => {
    mount({ applets: [applet('Service', { content: '2 jobs due' })] })
    expect(screen.getByRole('button', { name: 'Service 2 jobs due' })).toBeTruthy()
  })

  it('do what they are for when clicked', async () => {
    const desk = createDesk()
    mount({ applets: [applet('Service', { onSelect: () => desk.open('service') })] }, desk)
    await userEvent.click(button('Service'))
    expect(focusedId(desk.getState())).toBe('service')
    expect(document.activeElement?.getAttribute('data-desk-window')).toBe('service')
  })

  it('with nothing to click are a named group, and no tab stop', async () => {
    mount({ applets: [{ id: 'km', label: 'Distance', content: '231 km' }] })
    expect(screen.getByRole('group', { name: 'Distance' }).textContent).toBe('231 km')
    expect(screen.getByRole('group', { name: 'Applets' })).toBeTruthy()
    expect(screen.queryByRole('toolbar')).toBeNull()
    await userEvent.tab()
    expect(document.activeElement).toBe(document.body)
  })

  it('leave a window its state when they come and go', () => {
    const { desk, update } = mount({})
    act(() => desk.open('rides'))
    const field = screen.getByRole('textbox')
    update({ applets: THREE })
    update({})
    expect(screen.getByRole('textbox')).toBe(field)
  })

  it('give way to one window at a time', () => {
    mount({ applets: THREE, layout: 'fullscreen' })
    expect(box()).toBeNull()
  })

  // A scroller that does not take the pointer is passed over by the wheel: too many could not be scrolled to.
  it('scroll when there are too many, by the wheel too', () => {
    const css = readFileSync('src/css/windows.css', 'utf8')
    const rule = css.slice(css.indexOf('.desk-applet-list {'), css.indexOf('}', css.indexOf('.desk-applet-list {')))
    expect(rule).toMatch(/overflow: hidden auto/)
    expect(rule).toMatch(/pointer-events: auto/)
  })

  it('render on a server', () => {
    const html = renderToString(tree(createDesk(), { applets: THREE, layout: 'auto' }))
    expect(html).toContain('one content')
  })
})

describe('applets and the keyboard', () => {
  it('are one tab stop, with arrows, Home and End along the ones that can be clicked', async () => {
    const user = userEvent.setup()
    mount({ applets: [applet('one'), shown('shown'), applet('two'), applet('three')] })
    await user.tab()
    expect(document.activeElement).toBe(button('one'))
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(button('two'))
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(button('three'))
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(button('one'))
    await user.keyboard('{ArrowUp}')
    expect(document.activeElement).toBe(button('three'))
    await user.keyboard('{Home}{ArrowDown}')
    // It comes back to the one it left.
    await user.tab()
    expect(document.activeElement).toBe(document.body)
    await user.tab()
    expect(document.activeElement).toBe(button('two'))
  })

  it('leave the keys that belong to the browser alone', async () => {
    const user = userEvent.setup()
    mount({ applets: THREE })
    await user.tab()
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}')
    expect(document.activeElement).toBe(button('one'))
  })

  it('go back to the key window on Escape', async () => {
    const user = userEvent.setup()
    const { desk } = mount({ applets: THREE })
    act(() => desk.open('rides'))
    act(() => button('two').focus())
    await user.keyboard('{Escape}')
    expect(document.activeElement?.getAttribute('data-desk-window')).toBe('rides')
  })

  it('keep a tab stop when the one that was it goes', async () => {
    const { update } = mount({ applets: THREE })
    act(() => button('two').focus())
    act(() => button('two').blur())
    update({ applets: [applet('one'), applet('three')] })
    expect(button('one').tabIndex).toBe(0)
    expect(document.activeElement).toBe(document.body)
  })

  it('hand the keyboard on when the one that has it is taken away', () => {
    const { desk, update } = mount({ applets: THREE })
    act(() => desk.open('rides'))
    act(() => button('two').focus())
    update({ applets: [applet('one'), applet('three')] })
    expect(document.activeElement).toBe(button('three'))
    update({ applets: [applet('one')] })
    expect(document.activeElement).toBe(button('one'))
    expect(button('one').tabIndex).toBe(0)
    update({ applets: [] })
    expect(document.activeElement?.getAttribute('data-desk-window')).toBe('rides')
  })

  it('hand it on when the layout changes, or a click is taken from the one that has it', () => {
    const { desk, update } = mount({ applets: THREE })
    act(() => desk.open('rides'))
    act(() => button('one').focus())
    update({ applets: [shown('one'), applet('two')] })
    expect(document.activeElement).toBe(button('two'))
    update({ applets: THREE, layout: 'fullscreen' })
    expect(document.activeElement?.getAttribute('data-desk-window')).toBe('rides')
  })

  it('take focus from nobody', () => {
    const { desk, update } = mount({ applets: THREE })
    act(() => desk.open('rides'))
    act(() => screen.getByRole('textbox').focus())
    update({ applets: [applet('one')] })
    update({ applets: THREE })
    expect(document.activeElement).toBe(screen.getByRole('textbox'))
  })

  // What windows.css lifts them by is focus without this mark.
  it('go back under the windows when pressed, until the keyboard moves', async () => {
    const user = userEvent.setup()
    const desk = createDesk()
    desk.open('service')
    mount({ applets: [applet('one', { onSelect: () => desk.open('service') })] }, desk)
    const one = button('one')
    act(() => one.focus())
    const pressed = () => one.hasAttribute('data-pressed')
    expect(pressed()).toBe(false)
    // The window is key already, so nothing takes focus.
    await user.keyboard('{Enter}')
    expect(document.activeElement).toBe(one)
    expect(pressed()).toBe(true)
    // Switching tabs and back is not the keyboard moving.
    act(() => void one.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
    act(() => void one.dispatchEvent(new FocusEvent('focusin', { bubbles: true })))
    expect(pressed()).toBe(true)
    // An arrow with nowhere to go still asks to see where it is.
    await user.keyboard('{ArrowDown}')
    expect(pressed()).toBe(false)
    await user.keyboard('{Enter}')
    expect(pressed()).toBe(true)
    act(() => one.blur())
    act(() => one.focus())
    expect(pressed()).toBe(false)
  })

  it('keep the keyboard, and the element, while their content changes', () => {
    const { update } = mount({ applets: THREE })
    const two = button('two')
    act(() => two.focus())
    update({ applets: [applet('one'), applet('two', { content: <p>much longer than it was</p> }), applet('three')] })
    expect(document.activeElement).toBe(two)
  })

  // A control of its own, in an applet that only shows.
  const own: Applet = { id: 'own', label: 'own', content: <button type="button">inner</button> }

  it('go back to the key window on Escape from a control in the content', async () => {
    const { desk } = mount({ applets: [own] })
    act(() => desk.open('rides'))
    act(() => screen.getByRole('button', { name: 'inner' }).focus())
    await userEvent.keyboard('{Escape}')
    expect(document.activeElement?.getAttribute('data-desk-window')).toBe('rides')
  })

  it('hand the keyboard on when the one whose content has it is taken away', () => {
    const { desk, update } = mount({ applets: [applet('one'), own] })
    act(() => desk.open('rides'))
    act(() => screen.getByRole('button', { name: 'inner' }).focus())
    update({ applets: [applet('one')] })
    expect(document.activeElement).toBe(button('one'))
  })

  it('hand it on when that happens while the browser is in the background', () => {
    const { update } = mount({ applets: THREE })
    act(() => button('two').focus())
    // Switching tabs blurs what has focus, and leaves it focused.
    act(() => void button('two').dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
    update({ applets: [applet('one'), applet('three')] })
    expect(document.activeElement).toBe(button('three'))
  })

  it('hand it on when a desk made small hides them', () => {
    const { desk } = mount({ applets: THREE })
    act(() => desk.open('rides'))
    act(() => button('two').focus())
    // What the browser does to a focused element that stops being drawn; jsdom draws nothing.
    Object.assign(button('two'), { checkVisibility: () => false })
    act(() => button('two').blur())
    expect(document.activeElement?.getAttribute('data-desk-window')).toBe('rides')
  })
})

describe('applets that say something', () => {
  const status = () => {
    const region = document.querySelector<HTMLElement>('.desk-applets > [aria-live="polite"]')
    if (!region) throw new Error('No live region')
    return region
  }

  it('say nothing unless asked, however the content changes', () => {
    const { update } = mount({ applets: [applet('job', { content: '10%' })] })
    update({ applets: [applet('job', { content: '20%' })] })
    expect(status().textContent).toBe('')
  })

  it('say what they are given, politely, each on its own', () => {
    const { update } = mount({ applets: [applet('job'), applet('link', { announce: 'Connected.' })] })
    const region = status()
    const line = within(region).getByText('Connected.')
    update({ applets: [applet('job', { announce: 'Backup done.' }), applet('link', { announce: 'Connected.' })] })
    expect(status()).toBe(region)
    expect(region.hasAttribute('aria-atomic')).toBe(false)
    expect(within(region).getByText('Backup done.')).toBeTruthy()
    // Untouched, so it is not said again.
    expect(within(region).getByText('Connected.')).toBe(line)
    // Outside what is drawn, so nothing in there is announced along with it.
    expect(list().contains(region)).toBe(false)
  })

  it('never interrupt', () => {
    mount({ applets: [applet('job', { announce: 'Backup done.' })] })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(document.querySelector('[aria-live="assertive"]')).toBeNull()
  })
})

// `onSelect` is called with nothing: an event would be a second contract nobody asked for.
it('calls onSelect once a press', async () => {
  const onSelect = vi.fn()
  mount({ applets: [applet('one', { onSelect })] })
  await userEvent.tab()
  await userEvent.keyboard('{Enter}')
  expect(onSelect).toHaveBeenCalledTimes(1)
  expect(onSelect).toHaveBeenCalledWith()
})
