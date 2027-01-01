// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { createDesk } from '../../src/core/index.js'
import type { Desk } from '../../src/core/index.js'
import type { ReactNode } from 'react'
import { Alert, Desktop, DeskProvider, Sheet } from '../../src/react/index.js'
import { PARTS, parse, winner } from '../stylesheet.js'
import type { Rule } from '../stylesheet.js'

/*
 * A window resizes from a band outside its frame, as on a Mac, and over its 1px border, never over what is in it: a
 * scroll bar against the window's side or bottom takes its own presses, and its end arrow too (desk#591). The window
 * clips to its rounded corners, so the band is drawn beside it, not in it.
 */

afterEach(cleanup)

const SIDES = ['top', 'left', 'right', 'bottom'] as const
const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const

function mount(bare?: (id: string) => boolean): Desk {
  const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
  render(
    <DeskProvider desk={desk}>
      <Desktop layout="desktop" title={id => id} renderWindow={id => <p>{id}</p>} {...(bare ? { bare } : {})} />
    </DeskProvider>,
  )
  return desk
}

const shown = (id: string) => document.querySelector<HTMLElement>(`[data-desk-window="${id}"]`)!
const edgesOf = (id: string) => document.querySelector<HTMLElement>(`[data-desk-edges="${id}"]`)

describe('a window’s edges and corners', () => {
  it('are beside the window’s clipped box, not in it', () => {
    const desk = mount()
    act(() => desk.open('notes', { frame: { x: 100, y: 100, width: 400, height: 300 } }))
    const window = shown('notes')
    expect(window.querySelector('.desk-edge, .desk-grip')).toBeNull()
    const edges = edgesOf('notes')!
    expect(edges).toBeTruthy()
    expect(window.contains(edges)).toBe(false)
    expect(edges.parentElement).toBe(window.parentElement)
    expect([...edges.querySelectorAll<HTMLElement>('.desk-edge')].map(edge => edge.dataset.edge)).toEqual([...SIDES])
    expect([...edges.querySelectorAll<HTMLElement>('.desk-grip')].map(grip => grip.dataset.corner)).toEqual([...CORNERS])
    // In the window's place among the others: in front of the one behind, behind the one in front.
    expect(edges.style.zIndex).toBe(window.style.zIndex)
    expect(edges.getAttribute('aria-hidden')).toBe('true')
  })

  it('go with the window: none for a bare one, nor for a minimized one', () => {
    const desk = mount(id => id === 'inbox')
    act(() => {
      desk.open('inbox')
      desk.open('notes', { frame: { x: 100, y: 100, width: 400, height: 300 } })
    })
    expect(edgesOf('inbox')).toBeNull()
    expect(edgesOf('notes')).toBeTruthy()
    act(() => desk.minimize('notes'))
    expect(edgesOf('notes')).toBeNull()
    expect(document.querySelectorAll('.desk-edge, .desk-grip')).toHaveLength(0)
  })

  it('bring a window behind forward on a press, as a press in it does, and its edges with it', () => {
    const desk = mount()
    act(() => {
      desk.open('a', { frame: { x: 100, y: 100, width: 400, height: 300 } })
      desk.open('b', { frame: { x: 200, y: 150, width: 400, height: 300 } })
    })
    expect(shown('a').hasAttribute('data-focused')).toBe(false)
    const before = Number(edgesOf('a')!.style.zIndex)
    fireEvent.pointerDown(edgesOf('a')!.querySelector('[data-edge="left"]')!, { button: 0, clientX: 98, clientY: 200, pointerId: 1 })
    expect(shown('a').hasAttribute('data-focused')).toBe(true)
    expect(Number(edgesOf('a')!.style.zIndex)).toBeGreaterThan(before)
    expect(edgesOf('a')!.style.zIndex).toBe(shown('a').style.zIndex)
    fireEvent.pointerUp(edgesOf('a')!.querySelector('[data-edge="left"]')!, { pointerId: 1 })
  })

  it('come in where the stage would cut the band off, on that side alone', () => {
    const at = { left: 0, top: 0, width: 0, height: 0 }
    const stage = { width: 1000, height: 700 }
    const saved = ['getBoundingClientRect', 'clientWidth', 'clientHeight'].map(
      name => [name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)] as const,
    )
    const isStage = (el: HTMLElement) => el.hasAttribute('data-desk-stage')
    Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
      configurable: true,
      value(this: HTMLElement) {
        if (isStage(this)) return DOMRect.fromRect(stage)
        return this.hasAttribute('data-desk-window') ? DOMRect.fromRect({ x: at.left, y: at.top, width: at.width, height: at.height }) : DOMRect.fromRect()
      },
    })
    for (const name of ['clientWidth', 'clientHeight'] as const) {
      Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get(this: HTMLElement) { return isStage(this) ? stage[name === 'clientWidth' ? 'width' : 'height'] : 0 } })
    }
    try {
      const desk = mount()
      // Against the stage's right edge and 2px from its bottom: the left and top bands are whole.
      Object.assign(at, { left: 600, top: 398, width: 400, height: 300 })
      act(() => desk.open('notes', { frame: { x: 600, y: 398, width: 400, height: 300 } }))
      const edges = edgesOf('notes')!
      expect({ left: edges.style.left, top: edges.style.top, width: edges.style.width, height: edges.style.height }).toEqual({
        left: '600px',
        top: '398px',
        width: '400px',
        height: '300px',
      })
      const out = (side: string) => edges.style.getPropertyValue(`--desk-edge-out-${side}`)
      expect(SIDES.map(out)).toEqual(['', '', '0px', '2px'])
      // Dragged clear of the edges, the band is whole all round, as the stylesheet has it.
      Object.assign(at, { left: 300, top: 200 })
      act(() => desk.float('notes', { x: 300, y: 200, width: 400, height: 300 }))
      expect(SIDES.map(out)).toEqual(['', '', '', ''])
      // Part way off the stage, the side off it comes to the frame, never further in over what is in the window.
      Object.assign(at, { left: -50, top: 200 })
      act(() => desk.float('notes', { x: -50, y: 200, width: 400, height: 300 }))
      expect(SIDES.map(out)).toEqual(['', '0px', '', ''])
    } finally {
      for (const [name, descriptor] of saved) {
        if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor)
        else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name]
      }
    }
  })
  it('follow the window and the stage as either changes size between renders, and stop watching once gone', () => {
    // Every observer alive, with what it watches.
    const watching = new Set<{ callback: () => void; targets: Element[] }>()
    const had = globalThis.ResizeObserver
    globalThis.ResizeObserver = class {
      readonly entry: { callback: () => void; targets: Element[] }
      constructor(callback: () => void) {
        this.entry = { callback, targets: [] }
        watching.add(this.entry)
      }
      observe(target: Element) {
        this.entry.targets.push(target)
      }
      unobserve() {}
      disconnect() {
        watching.delete(this.entry)
      }
    } as unknown as typeof ResizeObserver
    const watchers = (target: Element) => [...watching].filter(entry => entry.targets.includes(target))
    const resized = (target: Element) => watchers(target).forEach(entry => entry.callback())
    const stage = { width: 1000, height: 700 }
    const at = { left: 100, top: 100, width: 400, height: 300 }
    const saved = ['getBoundingClientRect', 'clientWidth', 'clientHeight'].map(
      name => [name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)] as const,
    )
    const isStage = (el: HTMLElement) => el.hasAttribute('data-desk-stage')
    Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
      configurable: true,
      value(this: HTMLElement) {
        if (isStage(this)) return DOMRect.fromRect(stage)
        return this.hasAttribute('data-desk-window') ? DOMRect.fromRect({ x: at.left, y: at.top, width: at.width, height: at.height }) : DOMRect.fromRect()
      },
    })
    for (const name of ['clientWidth', 'clientHeight'] as const) {
      Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get(this: HTMLElement) { return isStage(this) ? stage[name === 'clientWidth' ? 'width' : 'height'] : 0 } })
    }
    try {
      const desk = mount()
      act(() => desk.open('notes', { frame: { x: 100, y: 100, width: 400, height: 300 } }))
      const window = shown('notes')
      const edges = edgesOf('notes')!
      const stageElement = window.parentElement!
      const before = { window: watchers(window).length, stage: watchers(stageElement).length }
      // The stage narrows to the window's right edge with nothing rendered: the right band comes in.
      stage.width = 500
      resized(stageElement)
      expect(edges.style.getPropertyValue('--desk-edge-out-right')).toBe('0px')
      // What is in it grows the window, again with nothing rendered: the edges go with it.
      at.height = 350
      resized(window)
      expect(edges.style.height).toBe('350px')
      // Minimized, nothing is watched for its edges any more.
      act(() => desk.minimize('notes'))
      expect({ window: watchers(window).length, stage: watchers(stageElement).length }).toEqual({ window: before.window - 1, stage: before.stage - 1 })
    } finally {
      globalThis.ResizeObserver = had
      for (const [name, descriptor] of saved) {
        if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor)
        else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name]
      }
    }
  })

  it('sit on the window’s box to the fraction of a px: a window snapped to half the desk is often at a half px', () => {
    const saved = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'getBoundingClientRect')
    const drawn = { left: 0, top: 0, width: 0, height: 0 }
    Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
      configurable: true,
      value(this: HTMLElement) {
        // The stage is drawn 20px in on the page; the window where its frame says, inside it.
        if (this.hasAttribute('data-desk-stage')) return DOMRect.fromRect({ x: 20, y: 30, width: 1000, height: 700 })
        if (this.hasAttribute('data-desk-window')) return DOMRect.fromRect({ x: 20 + drawn.left, y: 30 + drawn.top, width: drawn.width, height: drawn.height })
        return DOMRect.fromRect()
      },
    })
    try {
      const desk = mount()
      Object.assign(drawn, { left: 100.5, top: 50.5, width: 400.5, height: 300.5 })
      act(() => desk.open('notes', { frame: { x: 100.5, y: 50.5, width: 400.5, height: 300.5 } }))
      const edges = edgesOf('notes')!
      expect({ left: edges.style.left, top: edges.style.top, width: edges.style.width, height: edges.style.height }).toEqual({
        left: '100.5px',
        top: '50.5px',
        width: '400.5px',
        height: '300.5px',
      })
    } finally {
      if (saved) Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', saved)
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>).getBoundingClientRect
    }
  })
})

/*
 * Under a sheet. A window's own sheet blocks what is in that window, and not its frame: as on a Mac, the window still
 * resizes from its band, which lies outside it, beyond the sheet's scrim. A desk-level sheet or an alert is modal to the
 * whole desk, so the rest of the page is inert (holdDesk), the edges with it.
 */
describe('a window’s edges under a sheet', () => {
  /** A press and a drag as a browser sends them: nothing to what is inert, which jsdom leaves to the page. */
  const resize = (edge: Element, from: readonly [number, number], to: readonly [number, number]) => {
    if (edge.closest('[inert]')) return
    fireEvent.pointerDown(edge, { button: 0, pointerId: 1, clientX: from[0], clientY: from[1] })
    fireEvent.pointerMove(edge, { pointerId: 1, clientX: to[0], clientY: to[1] })
    fireEvent.pointerUp(edge, { pointerId: 1, clientX: to[0], clientY: to[1] })
  }
  const mountWith = (inWindow: (id: string) => ReactNode) => {
    const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    const tree = (beside?: ReactNode) => (
      <DeskProvider desk={desk}>
        <Desktop layout="desktop" title={id => id} renderWindow={id => <>{inWindow(id)}</>} />
        {beside}
      </DeskProvider>
    )
    const { rerender } = render(tree())
    return { desk, beside: (node: ReactNode) => rerender(tree(node)) }
  }
  const frameOf = (desk: Desk, id: string) => {
    const window = desk.getState().windows.find(w => w.id === id)
    return window?.mode === 'floating' ? window.frame : null
  }
  const FRAME = { x: 100, y: 100, width: 400, height: 300 }

  it('resize the window from its band while the window’s own sheet is up', () => {
    const { desk } = mountWith(id => <Sheet open title="Rename" onDismiss={() => {}}><p>{id}</p></Sheet>)
    act(() => desk.open('notes', { frame: FRAME }))
    const scrim = shown('notes').querySelector('.desk-sheet-scrim[data-level="window"]')
    expect(scrim).toBeTruthy()
    const edges = edgesOf('notes')!
    // Beyond the window, so the sheet's scrim, which covers the window, doesn't cover its band.
    expect(shown('notes').contains(edges)).toBe(false)
    expect(edges.closest('[inert]')).toBeNull()
    resize(edges.querySelector('[data-edge="right"]')!, [501, 200], [561, 200])
    expect(frameOf(desk, 'notes')).toEqual({ ...FRAME, width: 460 })
  })

  it.each([
    ['a desk-level sheet', <Sheet key="sheet" open title="New mailbox" onDismiss={() => {}} />],
    ['an alert', <Alert key="alert" open title="Delete?" confirmLabel="Delete" onConfirm={() => {}} onCancel={() => {}} />],
  ])('are held inert with the rest of the desk while %s is up, and a press on them resizes nothing', (_, modal) => {
    const { desk, beside } = mountWith(id => <p>{id}</p>)
    act(() => desk.open('notes', { frame: FRAME }))
    const edges = edgesOf('notes')!
    expect(edges.closest('[inert]')).toBeNull()
    beside(modal)
    expect(document.querySelector('.desk-sheet-scrim, [role="alertdialog"]')).toBeTruthy()
    expect(edges.closest('[inert]')).toBeTruthy()
    resize(edges.querySelector('[data-edge="right"]')!, [501, 200], [561, 200])
    expect(frameOf(desk, 'notes')).toEqual(FRAME)
    // Once it closes, the band resizes again.
    beside(null)
    resize(edges.querySelector('[data-edge="right"]')!, [501, 200], [561, 200])
    expect(frameOf(desk, 'notes')).toEqual({ ...FRAME, width: 460 })
  })
})

/* The stylesheet's geometry: from a window's frame, how far out each part reaches and how far in. */
describe('the band’s geometry (windows.css, looks.css)', () => {
  // With, last, what Desktop.tsx sets on the layer for a side the stage leaves no room outside: every side, here.
  const inside = `.desk-window-edges[data-in] { ${SIDES.map(side => `--desk-edge-out-${side}: 0px`).join('; ')} }`
  const rules = parse([...PARTS.map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') })), { part: 'inline', css: inside }]).filter(rule => rule.at.length === 0)

  /** The declared value of `name` for `element`: its own rules, then, for a custom property, its parents'. */
  const declared = (element: Element | null, name: string): string | undefined => {
    if (!element) return undefined
    const value = winner(rules, element, name)?.decls.get(name)
    return value ?? (name.startsWith('--') ? declared(element.parentElement, name) : undefined)
  }
  /** The value a ::after of `element` declares for `name`, the later of equally specific rules winning. */
  const after = (element: Element, name: string): string | undefined =>
    rules
      .filter((rule: Rule) => rule.decls.has(name) && rule.selectors.some(s => s.endsWith('::after') && element.matches(s.slice(0, -'::after'.length))))
      .at(-1)
      ?.decls.get(name)
  /** A length in px, its var()s looked up from `element` and its calc() worked out. */
  const px = (element: Element, value: string | undefined): number => {
    if (value === undefined) throw new Error('not set')
    const resolved = value.replace(/var\((--[\w-]+)\)/g, (_, name: string) => {
      const found = declared(element, name)
      if (found === undefined) throw new Error(`${name} not set`)
      return `(${px(element, found)}px)`
    })
    const sum = resolved.replace(/^calc/, '').replace(/(-?[\d.]+)px/g, '$1')
    if (!/^[\d.\s+\-*()]+$/.test(sum)) throw new Error(`can't work out ${value}`)
    return Number(new Function(`return (${sum})`)())
  }

  const build = (look?: string, brought = false) => {
    document.body.innerHTML = `<div ${look ? `data-look="${look}"` : ''}><div class="desk-window-edges"${brought ? ' data-in' : ''}>${SIDES.map(side => `<div class="desk-edge" data-edge="${side}"></div>`).join('')}${CORNERS.map(corner => `<div class="desk-grip" data-corner="${corner}"></div>`).join('')}</div></div>`
    return document.querySelector('.desk-window-edges')!
  }
  const across = (side: string) => (side === 'left' || side === 'right' ? 'width' : 'height')

  it.each(SIDES)('the %s edge reaches 4px out and 1px in, over the border alone', side => {
    const edge = build().querySelector(`[data-edge="${side}"]`)!
    const offset = px(edge, declared(edge, side))
    const thickness = px(edge, declared(edge, across(side)))
    expect({ out: -offset, in: thickness + offset }).toEqual({ out: 4, in: 1 })
  })

  it.each(['mac', 'gnome', 'windows'].flatMap(look => CORNERS.map(corner => [look, corner] as const)))(
    'in the %s look, the %s corner reaches out into the band along both edges, and 1px in',
    (look, corner) => {
      const grip = build(look).querySelector(`[data-corner="${corner}"]`)!
      const [vertical, horizontal] = corner.split('-') as [string, string]
      // The grip is the arm along the top or bottom edge; its ::after, the one along the side, from the grip's own corner.
      const rowOffset = px(grip, declared(grip, vertical))
      const rowThickness = px(grip, declared(grip, 'height'))
      const rowLength = px(grip, declared(grip, 'width'))
      const sideOffset = px(grip, declared(grip, horizontal))
      const columnThickness = px(grip, after(grip, 'width'))
      const columnLength = px(grip, after(grip, 'height'))
      expect(after(grip, horizontal)).toBe('0')
      expect(after(grip, vertical)).toBe('0')
      expect({ out: -rowOffset, in: rowThickness + rowOffset }).toEqual({ out: 4, in: 1 })
      expect({ out: -sideOffset, in: columnThickness + sideOffset }).toEqual({ out: 4, in: 1 })
      // Along the edges, as far as the corner's catch always went: 16px, 10px at the top, less beside a flush close.
      const reach = look === 'windows' && corner === 'top-right' ? 5 : vertical === 'top' ? 10 : 16
      expect(rowLength + sideOffset).toBe(reach)
      expect(columnLength + rowOffset).toBe(reach)
    },
  )

  it.each(SIDES)('brought in, the %s edge is 5px inside the frame', side => {
    const edge = build(undefined, true).querySelector(`[data-edge="${side}"]`)!
    const offset = px(edge, declared(edge, side))
    const thickness = px(edge, declared(edge, across(side)))
    expect({ out: -offset, in: thickness + offset }).toEqual({ out: 0, in: 5 })
  })

  it.each(['mac', 'gnome', 'windows'].flatMap(look => CORNERS.map(corner => [look, corner] as const)))(
    'brought in, in the %s look, the %s corner is 5px inside along both edges, and reaches no further along them',
    (look, corner) => {
      const grip = build(look, true).querySelector(`[data-corner="${corner}"]`)!
      const [vertical, horizontal] = corner.split('-') as [string, string]
      const rowOffset = px(grip, declared(grip, vertical))
      const sideOffset = px(grip, declared(grip, horizontal))
      expect({ out: [-rowOffset, -sideOffset], row: px(grip, declared(grip, 'height')), column: px(grip, after(grip, 'width')) }).toEqual({ out: [0, 0], row: 5, column: 5 })
      // Clear of the close control, 12px in and 8px down on a Mac, flush to the corner on Windows.
      const reach = look === 'windows' && corner === 'top-right' ? 5 : vertical === 'top' ? 10 : 16
      expect({ along: px(grip, declared(grip, 'width')), down: px(grip, after(grip, 'height')) }).toEqual({ along: reach, down: reach })
    },
  )

  it('press through where nothing is drawn: the band is only where the edges and corners are', () => {
    const edges = build()
    expect(declared(edges, 'pointer-events')).toBe('none')
    for (const part of edges.children) expect(declared(part, 'pointer-events')).toBe('auto')
  })

  it('keep their clicks under a host window’s drag strip', () => {
    const shared = parse([{ part: 'tokens', css: readFileSync('src/css/tokens.css', 'utf8') }]).filter(rule => rule.decls.get('app-region') === 'no-drag')
    document.documentElement.setAttribute('data-desk-host-frame', '')
    try {
      for (const part of build().children) expect(winner(shared, part, 'app-region')?.decls.get('app-region')).toBe('no-drag')
    } finally {
      document.documentElement.removeAttribute('data-desk-host-frame')
    }
  })
})
