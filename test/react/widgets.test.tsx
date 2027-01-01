// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDesk, DeskCommands, focusedId, perform } from '../../src/core/index.js'
import type { Desk } from '../../src/core/index.js'
import { Desktop, DeskProvider, isWidgetInFront, MenuBar, menuCommand, menuSeparator, setWidgetInFront, widgetMenuItems } from '../../src/react/index.js'
import type { DesktopProps, Menu, Widget } from '../../src/react/index.js'
import { areaAround } from '../../src/react/arrange.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
})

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

const widget = (id: string, extra: Partial<Widget> = {}): Widget => ({ id, label: id, content: `${id} content`, onSelect: () => {}, ...extra })
// Only shows: no click.
const shown = (id: string): Widget => ({ id, label: id, content: `${id} content` })
const THREE = [widget('one'), widget('two'), widget('three')]

const list = () => screen.getByRole('toolbar', { name: 'Widgets' })
const button = (name: string) => within(list()).getByRole('button', { name: new RegExp(`^${name}`) })
const box = () => document.querySelector<HTMLElement>('.desk-widgets')

describe('widgets', () => {
  it('are nothing at all when the app gives none', () => {
    const without = mount({})
    expect(box()).toBeNull()
    const before = document.body.innerHTML
    without.update({ widgets: [] })
    expect(document.body.innerHTML).toBe(before)
  })

  it('stand in the stage, before the windows, top right unless told otherwise', () => {
    const { desk, update } = mount({ widgets: THREE })
    act(() => desk.open('rides'))
    const stage = document.querySelector('.desk-stage')
    expect(stage?.firstElementChild).toBe(box())
    // The window's edges are drawn beside it, after it.
    expect(stage?.lastElementChild?.previousElementSibling?.getAttribute('data-desk-window')).toBe('rides')
    expect(stage?.lastElementChild?.getAttribute('data-desk-edges')).toBe('rides')
    expect(box()?.dataset.corner).toBe('top-right')
    update({ widgets: THREE, widgetCorner: 'bottom-left' })
    expect(box()?.dataset.corner).toBe('bottom-left')
  })

  it('are named for what they are and what they show', () => {
    mount({ widgets: [widget('Service', { content: '2 jobs due' })] })
    expect(screen.getByRole('button', { name: 'Service 2 jobs due' })).toBeTruthy()
  })

  it('do what they are for when clicked', async () => {
    const desk = createDesk()
    mount({ widgets: [widget('Service', { onSelect: () => desk.open('service') })] }, desk)
    await userEvent.click(button('Service'))
    expect(focusedId(desk.getState())).toBe('service')
    expect(document.activeElement?.getAttribute('data-desk-window')).toBe('service')
  })

  it('with nothing to click are a named group, and no tab stop', async () => {
    mount({ widgets: [{ id: 'km', label: 'Distance', content: '231 km' }] })
    expect(screen.getByRole('group', { name: 'Distance' }).textContent).toBe('231 km')
    expect(screen.getByRole('group', { name: 'Widgets' })).toBeTruthy()
    expect(screen.queryByRole('toolbar')).toBeNull()
    await userEvent.tab()
    expect(document.activeElement).toBe(document.body)
  })

  it('leave a window its state when they come and go', () => {
    const { desk, update } = mount({})
    act(() => desk.open('rides'))
    const field = screen.getByRole('textbox')
    update({ widgets: THREE })
    update({})
    expect(screen.getByRole('textbox')).toBe(field)
  })

  it('give way to one window at a time', () => {
    mount({ widgets: THREE, layout: 'fullscreen' })
    expect(box()).toBeNull()
  })

  // A scroller that does not take the pointer is passed over by the wheel: too many could not be scrolled to.
  it('scroll when there are too many, by the wheel too', () => {
    const css = readFileSync('src/css/windows.css', 'utf8')
    const rule = css.slice(css.indexOf('.desk-widget-list {'), css.indexOf('}', css.indexOf('.desk-widget-list {')))
    expect(rule).toMatch(/overflow: hidden auto/)
    expect(rule).toMatch(/pointer-events: auto/)
  })

  it('render on a server', () => {
    const html = renderToString(tree(createDesk(), { widgets: THREE, layout: 'auto' }))
    expect(html).toContain('one content')
  })
})

describe('widgets and the keyboard', () => {
  it('are one tab stop, with arrows, Home and End along the ones that can be clicked', async () => {
    const user = userEvent.setup()
    mount({ widgets: [widget('one'), shown('shown'), widget('two'), widget('three')] })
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
    mount({ widgets: THREE })
    await user.tab()
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}')
    expect(document.activeElement).toBe(button('one'))
  })

  it('go back to the key window on Escape', async () => {
    const user = userEvent.setup()
    const { desk } = mount({ widgets: THREE })
    act(() => desk.open('rides'))
    act(() => button('two').focus())
    await user.keyboard('{Escape}')
    expect(document.activeElement?.getAttribute('data-desk-window')).toBe('rides')
  })

  it('keep a tab stop when the one that was it goes', async () => {
    const { update } = mount({ widgets: THREE })
    act(() => button('two').focus())
    act(() => button('two').blur())
    update({ widgets: [widget('one'), widget('three')] })
    expect(button('one').tabIndex).toBe(0)
    expect(document.activeElement).toBe(document.body)
  })

  it('hand the keyboard on when the one that has it is taken away', () => {
    const { desk, update } = mount({ widgets: THREE })
    act(() => desk.open('rides'))
    act(() => button('two').focus())
    update({ widgets: [widget('one'), widget('three')] })
    expect(document.activeElement).toBe(button('three'))
    update({ widgets: [widget('one')] })
    expect(document.activeElement).toBe(button('one'))
    expect(button('one').tabIndex).toBe(0)
    update({ widgets: [] })
    expect(document.activeElement?.getAttribute('data-desk-window')).toBe('rides')
  })

  it('hand it on when the layout changes, or a click is taken from the one that has it', () => {
    const { desk, update } = mount({ widgets: THREE })
    act(() => desk.open('rides'))
    act(() => button('one').focus())
    update({ widgets: [shown('one'), widget('two')] })
    expect(document.activeElement).toBe(button('two'))
    update({ widgets: THREE, layout: 'fullscreen' })
    expect(document.activeElement?.getAttribute('data-desk-window')).toBe('rides')
  })

  it('take focus from nobody', () => {
    const { desk, update } = mount({ widgets: THREE })
    act(() => desk.open('rides'))
    act(() => screen.getByRole('textbox').focus())
    update({ widgets: [widget('one')] })
    update({ widgets: THREE })
    expect(document.activeElement).toBe(screen.getByRole('textbox'))
  })

  // They used to come in front while the keyboard was on them. Now only the person's choice brings one forward.
  it('stay where they are while the keyboard is on them', async () => {
    const user = userEvent.setup()
    mount({ widgets: THREE })
    await user.tab()
    expect(document.activeElement).toBe(button('one'))
    expect(button('one').hasAttribute('data-front')).toBe(false)
    await user.keyboard('{Enter}')
    expect(button('one').hasAttribute('data-pressed')).toBe(false)
    const css = readFileSync('src/css/windows.css', 'utf8')
    // No widget rule that reacts to focus within it (the window controls' marks may: they are not widgets).
    expect(css).not.toMatch(/widget[^{}]*:has\(:focus/)
  })

  it('keep the keyboard, and the element, while their content changes', () => {
    const { update } = mount({ widgets: THREE })
    const two = button('two')
    act(() => two.focus())
    update({ widgets: [widget('one'), widget('two', { content: <p>much longer than it was</p> }), widget('three')] })
    expect(document.activeElement).toBe(two)
  })

  // A control of its own, in an widget that only shows.
  const own: Widget = { id: 'own', label: 'own', content: <button type="button">inner</button> }

  it('go back to the key window on Escape from a control in the content', async () => {
    const { desk } = mount({ widgets: [own] })
    act(() => desk.open('rides'))
    act(() => screen.getByRole('button', { name: 'inner' }).focus())
    await userEvent.keyboard('{Escape}')
    expect(document.activeElement?.getAttribute('data-desk-window')).toBe('rides')
  })

  it('hand the keyboard on when the one whose content has it is taken away', () => {
    const { desk, update } = mount({ widgets: [widget('one'), own] })
    act(() => desk.open('rides'))
    act(() => screen.getByRole('button', { name: 'inner' }).focus())
    update({ widgets: [widget('one')] })
    expect(document.activeElement).toBe(button('one'))
  })

  it('hand it on when that happens while the browser is in the background', () => {
    const { update } = mount({ widgets: THREE })
    act(() => button('two').focus())
    // Switching tabs blurs what has focus, and leaves it focused.
    act(() => void button('two').dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
    update({ widgets: [widget('one'), widget('three')] })
    expect(document.activeElement).toBe(button('three'))
  })

  it('hand it on when a desk made small hides them', () => {
    const { desk } = mount({ widgets: THREE })
    act(() => desk.open('rides'))
    act(() => button('two').focus())
    // What the browser does to a focused element that stops being drawn; jsdom draws nothing.
    Object.assign(button('two'), { checkVisibility: () => false })
    act(() => button('two').blur())
    expect(document.activeElement?.getAttribute('data-desk-window')).toBe('rides')
  })
})

describe('widgets that say something', () => {
  const status = () => {
    const region = document.querySelector<HTMLElement>('.desk-widgets > [aria-live="polite"]')
    if (!region) throw new Error('No live region')
    return region
  }

  it('say nothing unless asked, however the content changes', () => {
    const { update } = mount({ widgets: [widget('job', { content: '10%' })] })
    update({ widgets: [widget('job', { content: '20%' })] })
    expect(status().textContent).toBe('')
  })

  it('say what they are given, politely, each on its own', () => {
    const { update } = mount({ widgets: [widget('job'), widget('link', { announce: 'Connected.' })] })
    const region = status()
    const line = within(region).getByText('Connected.')
    update({ widgets: [widget('job', { announce: 'Backup done.' }), widget('link', { announce: 'Connected.' })] })
    expect(status()).toBe(region)
    expect(region.hasAttribute('aria-atomic')).toBe(false)
    expect(within(region).getByText('Backup done.')).toBeTruthy()
    // Untouched, so it is not said again.
    expect(within(region).getByText('Connected.')).toBe(line)
    // Outside what is drawn, so nothing in there is announced along with it.
    expect(list().contains(region)).toBe(false)
  })

  it('never interrupt', () => {
    mount({ widgets: [widget('job', { announce: 'Backup done.' })] })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(document.querySelector('[aria-live="assertive"]')).toBeNull()
  })
})

// `onSelect` is called with nothing: an event would be a second contract nobody asked for.
it('calls onSelect once a press', async () => {
  const onSelect = vi.fn()
  mount({ widgets: [widget('one', { onSelect })] })
  await userEvent.tab()
  await userEvent.keyboard('{Enter}')
  expect(onSelect).toHaveBeenCalledTimes(1)
  expect(onSelect).toHaveBeenCalledWith()
})

/* ── Behind by default, in front by choice ── */

const rect = (x: number, y: number, width: number, height: number) =>
  ({ x, y, left: x, top: y, width, height, right: x + width, bottom: y + height, toJSON: () => ({}) }) as DOMRect

/**
 * jsdom draws nothing, so every box is empty: this gives the stage, its windows and its widgets boxes. A
 * window fills a 1000 × 700 stage unless it is free; widgets stand where `widgets` says.
 */
function draw(desk: Desk, widgets: Record<string, DOMRect>) {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const id = this.getAttribute('data-desk-window')
    if (id !== null) {
      const window = desk.getState().windows.find(w => w.id === id)
      return window?.mode === 'floating' ? rect(window.frame.x, window.frame.y, window.frame.width, window.frame.height) : rect(0, 0, 1000, 700)
    }
    if (this.hasAttribute('data-desk-stage')) return rect(0, 0, 1000, 700)
    const widget = this.getAttribute('data-widget')
    return (widget !== null && widgets[widget]) || rect(0, 0, 0, 0)
  })
}

const element = (id: string) => document.querySelector<HTMLElement>(`[data-widget="${id}"]`) as HTMLElement
const front = (id: string) => element(id).hasAttribute('data-front')
const inert = (id: string) => element(id).hasAttribute('inert')
const TOP_RIGHT = { one: rect(780, 16, 200, 60), two: rect(780, 84, 200, 300), three: rect(780, 392, 200, 60), Service: rect(780, 16, 200, 60), Distance: rect(780, 84, 200, 60) }

describe('widgets behind the windows', () => {
  it('stand behind every window unless the person keeps them in front', () => {
    mount({ widgets: THREE })
    expect(['one', 'two', 'three'].some(front)).toBe(false)
    // windows.css: on the desk surface, under the windows, which start at 10; in front, above them.
    const css = readFileSync('src/css/windows.css', 'utf8')
    const rule = (selector: string) => css.slice(css.indexOf(`${selector} {`), css.indexOf('}', css.indexOf(`${selector} {`)))
    expect(rule('.desk-widget')).toMatch(/z-index: 1;/)
    expect(rule('.desk-widget[data-front]')).toMatch(/z-index: 800;/)
    expect(css).toMatch(/\.desk-window \{[^}]*position: absolute/)
  })

  it('are out of reach of Tab and a screen reader while a window covers them', async () => {
    const desk = createDesk()
    draw(desk, TOP_RIGHT)
    mount({ widgets: THREE }, desk)
    // Nothing over them: they are on the desk to be seen, and clicked.
    expect(['one', 'two', 'three'].some(inert)).toBe(false)
    act(() => desk.open('rides'))
    expect(['one', 'two', 'three'].every(inert)).toBe(true)
    act(() => screen.getByRole('textbox').blur())
    for (let i = 0; i < 8; i++) {
      await userEvent.tab()
      expect(box()?.contains(document.activeElement)).toBe(false)
    }
  })

  it('are only out of reach where a window is over them', () => {
    const desk = createDesk()
    draw(desk, TOP_RIGHT)
    mount({ widgets: THREE }, desk)
    act(() => desk.open('rides', { frame: { x: 700, y: 300, width: 200, height: 200 } }))
    act(() => desk.float('rides', { x: 700, y: 300, width: 200, height: 200 }))
    expect(['one', 'two', 'three'].map(inert)).toEqual([false, true, true])
  })

  it('are within reach again once the window over them is moved off', () => {
    const desk = createDesk()
    draw(desk, TOP_RIGHT)
    mount({ widgets: THREE }, desk)
    act(() => desk.float('rides', { x: 700, y: 0, width: 300, height: 700 }))
    act(() => desk.open('rides'))
    act(() => desk.float('rides', { x: 700, y: 0, width: 300, height: 700 }))
    expect(['one', 'two', 'three'].every(inert)).toBe(true)
    act(() => desk.float('rides', { x: 40, y: 40, width: 400, height: 300 }))
    expect(['one', 'two', 'three'].some(inert)).toBe(false)
    act(() => button('two').focus())
    expect(document.activeElement).toBe(button('two'))
  })

  it('stand with those in front nearest the corner, in the order given otherwise, and Tab follows', () => {
    setWidgetInFront('three', true)
    const order = () => [...document.querySelectorAll<HTMLElement>('[data-widget]')].map(w => w.dataset.widget)
    const { update } = mount({ widgets: THREE })
    expect(order()).toEqual(['three', 'one', 'two'])
    expect(button('three').tabIndex).toBe(0)
    // A corner at the bottom is nearest the end of the stack.
    update({ widgets: THREE, widgetCorner: 'bottom-left' })
    setWidgetInFront('one', true)
    act(() => setWidgetInFront('three', true))
    expect(order()).toEqual(['two', 'one', 'three'])
  })

  it('hand the keyboard to the key window when one comes over the widget that had it', () => {
    const desk = createDesk()
    draw(desk, TOP_RIGHT)
    mount({ widgets: THREE }, desk)
    act(() => button('two').focus())
    act(() => desk.open('rides'))
    expect(document.activeElement?.getAttribute('data-desk-window')).toBe('rides')
  })
})

function WindowMenu({ desk, widgets }: { readonly desk: Desk; readonly widgets: readonly Widget[] }) {
  const menus: Menu[] = [
    {
      id: 'window',
      label: 'Window',
      items: () => [menuCommand('Arrange', DeskCommands.arrange), ...(widgets.length ? [menuSeparator(), ...widgetMenuItems(widgets)] : [])],
    },
  ]
  return (
    <DeskProvider desk={desk}>
      <MenuBar menus={menus} />
      <Desktop layout="desktop" title={id => id} renderWindow={body} widgets={widgets} />
    </DeskProvider>
  )
}

const openWindowMenu = () => fireEvent.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'Window' }))
const tick = (name: string) => within(screen.getByRole('menu')).getByRole('menuitemcheckbox', { name })

describe('widgets in front, from the Window menu', () => {
  it('are a section of the Window menu, an item each, only when there are widgets', () => {
    const desk = createDesk()
    const { rerender } = render(<WindowMenu desk={desk} widgets={[]} />)
    openWindowMenu()
    expect(within(screen.getByRole('menu')).queryByText('Widgets in front')).toBeNull()
    expect(within(screen.getByRole('menu')).queryAllByRole('menuitemcheckbox')).toEqual([])
    expect(within(screen.getByRole('menu')).queryAllByRole('separator')).toEqual([])
    openWindowMenu()
    rerender(<WindowMenu desk={desk} widgets={[widget('Service'), shown('Distance')]} />)
    openWindowMenu()
    const menu = within(screen.getByRole('menu'))
    expect(menu.getByText('Widgets in front')).toBeTruthy()
    expect(menu.getAllByRole('menuitemcheckbox').map(item => [item.textContent, item.getAttribute('aria-checked')])).toEqual([
      [expect.stringContaining('Service'), 'false'],
      [expect.stringContaining('Distance'), 'false'],
    ])
    expect(widgetMenuItems([])).toEqual([])
  })

  it('bring a widget in front when ticked, within reach, and remember it', () => {
    const desk = createDesk()
    draw(desk, TOP_RIGHT)
    const widgets = [widget('Service'), widget('Distance')]
    render(<WindowMenu desk={desk} widgets={widgets} />)
    act(() => desk.open('rides'))
    expect(inert('Service')).toBe(true)
    openWindowMenu()
    fireEvent.click(tick('Service'))
    expect(front('Service')).toBe(true)
    expect(inert('Service')).toBe(false)
    expect(front('Distance')).toBe(false)
    expect(inert('Distance')).toBe(true)
    expect(localStorage.getItem('desk.widgets.Service')).toBe('front')
    openWindowMenu()
    expect(tick('Service').getAttribute('aria-checked')).toBe('true')

    // Tomorrow, in a page loaded again.
    cleanup()
    const again = createDesk()
    draw(again, TOP_RIGHT)
    render(<WindowMenu desk={again} widgets={widgets} />)
    act(() => again.open('rides'))
    expect(front('Service')).toBe(true)
    expect(inert('Service')).toBe(false)
    // In front, it is a tab stop again, even with a window over its corner.
    act(() => screen.getByRole('textbox').blur())
    act(() => button('Service').focus())
    expect(document.activeElement).toBe(button('Service'))
  })

  it('send it back behind when unticked', () => {
    const desk = createDesk()
    draw(desk, TOP_RIGHT)
    setWidgetInFront('Service', true)
    render(<WindowMenu desk={desk} widgets={[widget('Service')]} />)
    act(() => desk.open('rides'))
    expect(front('Service')).toBe(true)
    openWindowMenu()
    fireEvent.click(tick('Service'))
    expect(front('Service')).toBe(false)
    expect(inert('Service')).toBe(true)
    expect(isWidgetInFront('Service')).toBe(false)
    expect(localStorage.getItem('desk.widgets.Service')).toBeNull()
  })

  it('treat anything else stored as behind', () => {
    localStorage.setItem('desk.widgets.Service', 'yes please')
    expect(isWidgetInFront('Service')).toBe(false)
  })
})

describe('Arrange, with widgets in front', () => {
  afterEach(() => {
    delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth
    delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight
  })

  const arrange = (widgets: readonly Widget[], drawn: Record<string, DOMRect> = TOP_RIGHT) => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return this.hasAttribute('data-desk-stage') ? 1000 : 0 } })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get() { return this.hasAttribute('data-desk-stage') ? 700 : 0 } })
    const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    draw(desk, drawn)
    mount({ widgets }, desk)
    act(() => {
      desk.open('a')
      desk.open('b')
    })
    act(() => void perform(desk, DeskCommands.arrange))
    return Object.fromEntries(desk.getState().windows.map(w => [w.id, w.mode === 'floating' ? w.frame : null]))
  }

  it('lays the windows out over the whole desk while every widget is behind', () => {
    expect(arrange(THREE)).toEqual({ a: { x: 500, y: 0, width: 500, height: 700 }, b: { x: 0, y: 0, width: 500, height: 700 } })
  })

  it('leaves the corner of the widgets in front to them, and only of those', () => {
    // One short widget in front, the tall one under it behind: a strip along the top is cheaper than a column.
    setWidgetInFront('one', true)
    expect(arrange(THREE)).toEqual({ a: { x: 500, y: 76, width: 500, height: 624 }, b: { x: 0, y: 76, width: 500, height: 624 } })
  })

  it('gives a tall stack in front its column', () => {
    setWidgetInFront('one', true)
    setWidgetInFront('two', true)
    expect(arrange(THREE)).toEqual({ a: { x: 390, y: 0, width: 390, height: 700 }, b: { x: 0, y: 0, width: 390, height: 700 } })
  })

  // Windows start where the widgets behind do, never a gap below them, so none is left half out from under one.
  it('lays the windows over the widgets behind whole, however wide the gap', () => {
    const real = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) =>
      element.hasAttribute('data-desk-stage') ? ({ ...real(element, pseudo), columnGap: '12px' } as CSSStyleDeclaration) : real(element, pseudo),
    )
    setWidgetInFront('two', true)
    // Drawn as they stand: two in front at the top, one behind it after the stack's 8px gap.
    const frames = arrange(THREE, { two: rect(780, 16, 200, 60), one: rect(780, 84, 200, 60), three: rect(780, 152, 200, 60) })
    expect(frames.b).toMatchObject({ y: 84, height: 616 })
    expect(frames.a).toMatchObject({ y: 84, height: 616 })
  })

  it('frees a single window into the rest of the desk rather than filling it', () => {
    setWidgetInFront('one', true)
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return this.hasAttribute('data-desk-stage') ? 1000 : 0 } })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get() { return this.hasAttribute('data-desk-stage') ? 700 : 0 } })
    const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    draw(desk, TOP_RIGHT)
    mount({ widgets: THREE }, desk)
    act(() => desk.open('a', { frame: { x: 40, y: 40, width: 300, height: 300 } }))
    act(() => void perform(desk, DeskCommands.arrange))
    expect(desk.getState().windows[0]).toEqual({ id: 'a', mode: 'floating', frame: { x: 0, y: 76, width: 1000, height: 624 } })
  })

  it('takes a corner from the side it is on', () => {
    const area = { x: 10, y: 10, width: 980, height: 680, gap: 10 }
    expect(areaAround(area, { x: 0, y: 0, width: 230, height: 500 })).toEqual({ ...area, x: 230, width: 760 })
    expect(areaAround(area, { x: 0, y: 600, width: 400, height: 100 })).toEqual({ ...area, height: 590 })
    expect(areaAround(area, { x: 800, y: 0, width: 200, height: 690 })).toEqual({ ...area, width: 790 })
    // Nowhere near the area: nothing to leave.
    expect(areaAround(area, { x: 0, y: 0, width: 5, height: 5 })).toBe(area)
  })
})
