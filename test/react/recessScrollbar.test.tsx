// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Pane, Sidebar } from '../../src/react/index.js'
import { contrast, hex, mix } from '../contrast.js'
import { parse, PARTS, winner } from '../stylesheet.js'

/*
 * A scroll bar on the recess (desk#583): with classic scroll bars, its track is the recess, not Chrome's white strip
 * down the trailing edge, on a recessed Pane body, any part marked recessed, and a Sidebar. Scroll bars anywhere else
 * keep the browser's own. jsdom has no layout, so the cascade is read from the CSS.
 */

afterEach(cleanup)

const rules = parse(PARTS.map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') })))
const plain = rules.filter(rule => rule.at.length === 0)
const drawn = (element: Element | null, name: string) => (element ? winner(plain, element, name)?.decls.get(name) : undefined)
/** A light token, from tokens.css's :root. */
const token = (name: string) => plain.filter(rule => rule.part === 'tokens' && rule.opened.includes(':root') && rule.decls.has(name)).at(-1)?.decls.get(name)
/** A value with a var() of a token followed to the light token's own. */
const light = (value: string | undefined) => value?.replace(/^var\((--[\w-]+)\)$/, (_, name: string) => token(name) ?? '')

const SECTIONS = [{ id: 'people', label: 'People', items: [{ id: 'alex', label: 'Alex' }, { id: 'sam', label: 'Sam' }] }]

describe('a scroll bar on the recess (desk#583)', () => {
  it.each([
    ['a recessed Pane body', () => render(<Pane recessed><p>Alex</p></Pane>).container.querySelector('.desk-pane-body')],
    ['a part marked recessed', () => render(<div className="desk-recessed"><p>Alex</p></div>).container.querySelector('.desk-recessed')],
    ['a Sidebar', () => render(<Sidebar label="People" sections={SECTIONS} value="alex" onChange={() => {}} />).container.querySelector('.desk-sidebar')],
  ])('draws its track in the ground under it, with a thumb that shows, on %s', (_, draw) => {
    const color = light(drawn(draw(), 'scrollbar-color'))
    expect(color).toMatch(/ transparent$/)
    expect(color?.replace(/ transparent$/, '')).not.toMatch(/^(transparent|auto)?$/)
  })

  it('draws a thumb 3:1 or more on the recess', () => {
    const [, ink, share, ground] = /^color-mix\(in srgb, var\((--[\w-]+)\) (\d+)%, var\((--[\w-]+)\)\) transparent$/.exec(token('--desk-recess-scrollbar') ?? '') ?? []
    expect(ground).toBe('--desk-recess')
    const under = hex(token(ground!)!)
    expect(contrast(mix(hex(token(ink!)!), under, Number(share) / 100), under)).toBeGreaterThanOrEqual(3)
  })

  /*
   * initial is the guaranteed-invalid value: a scrollbar-color of var() of it is invalid at computed-value time, so it is
   * inherited, as with no rule at all. An app's own scrollbar-color on :root or an ancestor reaches the recess in dark,
   * as before desk#583; auto would cut it off.
   */
  it('leaves dark’s scroll bars as if Desk set none, inherited, where the recess is see-through already', () => {
    const { container } = render(<Pane recessed><div className="list"><p>Alex</p></div></Pane>)
    const names = [container.querySelector('.desk-pane-body'), container.querySelector('.list')].map(element => /^var\((--[\w-]+)\)$/.exec(drawn(element, 'scrollbar-color') ?? '')?.[1])
    expect(names).toEqual(['--desk-recess-scrollbar', '--desk-recess-scrollbar-within'])
    const dark = rules.filter(rule => rule.part === 'tokens' && rule.decls.has('--desk-recess') && rule.decls.get('--desk-recess') === 'transparent')
    expect(dark.length).toBeGreaterThanOrEqual(2)
    for (const rule of dark) for (const name of names) expect(rule.decls.get(name!), `${name} in ${rule.opened.join(', ')}`).toBe('initial')
  })

  it('leaves a plain body’s scroll bar the browser’s own', () => {
    expect(drawn(render(<Pane><p>Alex</p></Pane>).container.querySelector('.desk-pane-body'), 'scrollbar-color')).toBeUndefined()
  })

  it.each([
    ['a recessed Pane body', () => render(<Pane recessed><div className="list"><p>Alex</p></div></Pane>).container.querySelector('.list')],
    ['a part marked recessed', () => render(<div className="desk-recessed"><div className="list"><p>Alex</p></div></div>).container.querySelector('.list')],
    ['a Sidebar', () => render(<Sidebar label="People" sections={SECTIONS} value="alex" onChange={() => {}} />).container.querySelector('.desk-sidebar ul')],
  ])('gives a scroller standing on %s the browser’s own scroll bar back, not the recess’s', (_, draw) => {
    expect(light(drawn(draw(), 'scrollbar-color'))).toBe('auto')
  })

  it('keeps the recess’s scroll bar on a recessed part inside a recessed one, a Sidebar in a recessed Pane', () => {
    const { container } = render(<Pane recessed><Sidebar label="People" sections={SECTIONS} value="alex" onChange={() => {}} /></Pane>)
    expect(drawn(container.querySelector('.desk-sidebar'), 'scrollbar-color')).toBe('var(--desk-recess-scrollbar)')
  })
})
