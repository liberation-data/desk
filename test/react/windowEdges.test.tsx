// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { createDesk } from '../../src/core/index.js'
import type { Desk } from '../../src/core/index.js'
import { Desktop, DeskProvider } from '../../src/react/index.js'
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

  it('come in where the stage would cut the band off, on that side alone', () => {
    const at = { left: 0, top: 0, width: 0, height: 0 }
    const stage = { width: 1000, height: 700 }
    const box = (name: string, get: (el: HTMLElement) => number) =>
      Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get(this: HTMLElement) { return get(this) } })
    const saved = ['offsetLeft', 'offsetTop', 'offsetWidth', 'offsetHeight', 'clientWidth', 'clientHeight'].map(
      name => [name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)] as const,
    )
    const isWindow = (el: HTMLElement) => el.hasAttribute('data-desk-window')
    box('offsetLeft', el => (isWindow(el) ? at.left : 0))
    box('offsetTop', el => (isWindow(el) ? at.top : 0))
    box('offsetWidth', el => (isWindow(el) ? at.width : 0))
    box('offsetHeight', el => (isWindow(el) ? at.height : 0))
    box('clientWidth', el => (el.hasAttribute('data-desk-stage') ? stage.width : 0))
    box('clientHeight', el => (el.hasAttribute('data-desk-stage') ? stage.height : 0))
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
    } finally {
      for (const [name, descriptor] of saved) {
        if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor)
        else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name]
      }
    }
  })
})

/* The stylesheet's geometry: from a window's frame, how far out each part reaches and how far in. */
describe('the band’s geometry (windows.css, looks.css)', () => {
  const rules = parse(PARTS.map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') }))).filter(rule => rule.at.length === 0)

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

  const build = (look?: string) => {
    document.body.innerHTML = `<div ${look ? `data-look="${look}"` : ''}><div class="desk-window-edges">${SIDES.map(side => `<div class="desk-edge" data-edge="${side}"></div>`).join('')}${CORNERS.map(corner => `<div class="desk-grip" data-corner="${corner}"></div>`).join('')}</div></div>`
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
