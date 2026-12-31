// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Checkbox, RadioGroup, Sidebar } from '../../src/react/index.js'
import { beats, inMedia, parse, subject } from '../stylesheet.js'

/*
 * A finger needs 44 × 44 px, so a control drawn smaller extends its hit area invisibly (HIG.md §9 Touch). Under
 * (pointer: coarse) each small control's host gets an absolutely placed ::after at least 44px each way, and the host is
 * position: relative so the area is centred on it. A segment's area grows only up and down, so it can't lie over the
 * neighbour 2px away; a narrow one is drawn 44px wide instead.
 */

const controls = parse([{ part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') }])
const coarse = controls.filter(rule => inMedia(rule, 'pointer: coarse'))
const coarseFor = (selector: string) => coarse.filter(rule => rule.opened.includes(selector))
const plainFor = (selector: string) => controls.filter(rule => rule.at.length === 0 && rule.opened.includes(selector))

afterEach(cleanup)

describe('touch targets (HIG.md §9)', () => {
  it.each(['.desk-button', '.desk-toggle', '.desk-check-hit', '.desk-segment', '.desk-disclosure-toggle', '.desk-chip-remove'])(
    '%s has a 44px hit area under a finger, centred on it',
    host => {
      const after = coarseFor(`${host}::after`)
      expect(after.length, host).toBeGreaterThan(0)
      // As the cascade reads them: the later rule's declarations over the earlier's.
      const decls = new Map(after.flatMap(rule => [...rule.decls]))
      expect(decls.get('content')).toBe('""')
      expect(decls.get('position')).toBe('absolute')
      expect(decls.get('height')).toBe('max(100%, 44px)')
      // The area is placed against the host itself, not some ancestor.
      expect(plainFor(host).some(rule => rule.decls.get('position') === 'relative'), host).toBe(true)
    },
  )

  it('grows a segment only up and down, so its neighbour keeps its taps, and draws a narrow one 44px wide', () => {
    const after = new Map(coarseFor('.desk-segment::after').flatMap(rule => [...rule.decls]))
    expect(after.get('width')).toBe('100%')
    expect(after.get('left')).toBe('0')
    expect(after.get('transform')).toBe('translateY(-50%)')
    expect(coarseFor('.desk-segment').some(rule => rule.decls.get('min-width') === '44px')).toBe(true)
    // A track that scrolls sideways would otherwise scroll up and down by the overhang.
    expect(coarseFor('.desk-segmented[data-overflow]').some(rule => rule.decls.get('overflow-y') === 'hidden')).toBe(true)
  })

  it('keeps a Fill segment at least as wide as its label: a fixed least width would let it shrink under its words', () => {
    // A flex item's least width is its content's (min-width: auto) unless one is set. The coarse 44px is set, so a Fill
    // segment, which shares the row out from nothing (flex: 1 1 0), must take auto back, at a specificity that wins.
    const fill = plainFor('.desk-segmented[data-width="fill"] .desk-segment')
    expect(fill.some(rule => rule.decls.get('flex') === '1 1 0' && rule.decls.get('min-width') === 'auto')).toBe(true)
  })

  it('makes a checkbox or radio row a finger tall, so the areas in a list never overlap, and a range a finger tall', () => {
    // The box (16px and its 2px top margin) in the middle of (44 - 18) / 2 = 13px above and below: the 44px area round
    // it is the row's own height, so it doesn't reach past the row into a legend or a field above it.
    const rows = coarse.filter(rule => rule.decls.has('padding-block') && rule.selectors.some(selector => subject(selector).startsWith('.desk-check-row')))
    expect(rows).toHaveLength(1)
    const [row] = rows
    expect(row!.decls.get('padding-block')).toBe('calc((44px - 16px - 2px) / 2)')
    // It wins over the row's own padding by specificity, not by coming later, so moving either rule can't undo it.
    const own = plainFor('.desk-check-row').filter(rule => rule.decls.has('padding'))
    expect(own.length).toBeGreaterThan(0)
    for (const rule of own) {
      for (const selector of rule.selectors.filter(selector => subject(selector).includes('.desk-check-row'))) {
        // Written before it, the coarse rule still wins.
        for (const coarseSelector of row!.selectors) {
          expect(beats({ selector: coarseSelector, order: -1 }, { selector, order: rule.order }), `${coarseSelector} over ${selector}`).toBe(true)
        }
      }
    }
    // A row with a picture is 48px already (the 40px picture and the 4px padding), the radio centred in it: left as it is.
    expect(row!.selectors).toEqual(['.desk-check-row:not(:has(> .desk-radio-picture))'])
    expect(coarseFor('.desk-radiogroup[data-pictures] .desk-check-row').filter(rule => rule.decls.has('padding-block'))).toHaveLength(0)
    expect(coarseFor('.desk-slider-track').some(rule => rule.decls.get('height') === '44px')).toBe(true)
  })

  it.each(['.desk-sidebar-fold', '.desk-sidebar-item'])('draws %s a finger tall, not just its hit area (grown past it, an area would take the taps of the rows beside it), under a finger only', part => {
    expect(coarseFor(part).some(rule => rule.decls.get('min-height') === '44px')).toBe(true)
    expect(plainFor(part).some(rule => rule.decls.get('min-height') === '44px')).toBe(false)
  })

  it('draws each sidebar row a finger tall too, its icon and words centred in it, and its heading so with it', () => {
    render(
      <Sidebar label="Mailboxes" value="inbox" onChange={() => {}} sections={[{
        id: 'ada', label: 'ada@example.com', collapsible: true,
        items: [{ id: 'inbox', label: 'Inbox', icon: <svg />, badge: 3 }, { id: 'sent', label: 'Sent' }, { id: 'old', label: 'Archive', disabled: true }],
      }]} />,
    )
    const rows = [...document.querySelectorAll('.desk-sidebar button')]
    expect(rows).toHaveLength(4)
    for (const row of rows) {
      // Every least height that reaches the row itself, plain or under a finger: the one the cascade picks is drawn.
      const heights = controls
        .filter(rule => (rule.at.length === 0 || inMedia(rule, 'pointer: coarse')) && rule.decls.has('min-height'))
        .flatMap(rule => rule.selectors.filter(selector => !selector.includes('::') && row.matches(selector)).map(selector => ({ selector, order: rule.order, rule })))
      const drawn = heights.reduce<(typeof heights)[number] | undefined>((won, next) => (!won || beats(next, won) ? next : won), undefined)
      expect(drawn?.rule.decls.get('min-height'), row.className).toBe('44px')
    }
    expect(plainFor('.desk-sidebar-item').some(rule => rule.decls.get('display') === 'flex' && rule.decls.get('align-items') === 'center')).toBe(true)
  })

  it('puts a checkbox in the span that carries its area, which passes a tap on to it, with its labels unchanged', () => {
    const onChange = vi.fn()
    const { container } = render(<Checkbox checked={false} onChange={onChange} label="Include commutes" />)
    const box = screen.getByRole('checkbox', { name: 'Include commutes' })
    const hit = container.querySelector('.desk-check-hit')!
    expect(box.parentElement).toBe(hit)
    expect((box as HTMLInputElement).labels).toHaveLength(1)
    fireEvent.click(hit)
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith(true)
    // A tap on the box itself is the box's own: passed on once, not twice.
    fireEvent.click(box)
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  it('does so for a checkbox with no visible label too', () => {
    const { container } = render(<Checkbox checked={false} onChange={() => {}} aria-label="All bikes" />)
    expect(container.firstElementChild).toBe(container.querySelector('.desk-check-hit'))
    expect(screen.getByRole('checkbox', { name: 'All bikes' }).parentElement).toBe(container.firstElementChild)
  })

  it('and for each radio of a group', () => {
    const onChange = vi.fn()
    const { container } = render(
      <RadioGroup label="Brakes" value="disc" onChange={onChange} options={[{ value: 'disc', label: 'Disc' }, { value: 'rim', label: 'Rim' }]} />,
    )
    const hits = [...container.querySelectorAll('.desk-check-hit')]
    const radios = [screen.getByRole('radio', { name: 'Disc' }), screen.getByRole('radio', { name: 'Rim' })]
    expect(hits).toHaveLength(2)
    radios.forEach((radio, at) => expect(radio.parentElement).toBe(hits[at]))
    fireEvent.click(hits[1]!)
    expect(onChange).toHaveBeenCalledWith('rim')
  })

  it('passes nothing on to a disabled checkbox, or to a radio in a disabled group', () => {
    const onChange = vi.fn()
    const { container, rerender } = render(<Checkbox checked={false} onChange={onChange} label="Commutes" disabled />)
    fireEvent.click(container.querySelector('.desk-check-hit')!)
    expect(onChange).not.toHaveBeenCalled()
    rerender(<RadioGroup label="Brakes" value="disc" onChange={onChange} disabled options={[{ value: 'disc', label: 'Disc' }, { value: 'rim', label: 'Rim' }]} />)
    fireEvent.click(container.querySelectorAll('.desk-check-hit')[1]!)
    expect(onChange).not.toHaveBeenCalled()
    expect((screen.getByRole('radio', { name: 'Rim' }) as HTMLInputElement).checked).toBe(false)
  })

  it('tells nothing for a tap on the radio already chosen', () => {
    const onChange = vi.fn()
    const { container } = render(
      <RadioGroup label="Brakes" value="disc" onChange={onChange} options={[{ value: 'disc', label: 'Disc' }, { value: 'rim', label: 'Rim' }]} />,
    )
    fireEvent.click(container.querySelector('.desk-check-hit')!)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('leaves the label, Space and the box itself as they were: each changes it once', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<Checkbox checked={false} onChange={onChange} label="Include commutes" />)
    const box = screen.getByRole('checkbox', { name: 'Include commutes' })
    await user.click(screen.getByText('Include commutes'))
    expect(onChange).toHaveBeenCalledTimes(1)
    box.focus()
    await user.keyboard(' ')
    expect(onChange).toHaveBeenCalledTimes(2)
    await user.click(box)
    expect(onChange).toHaveBeenCalledTimes(3)
  })

  it('focuses the box a tap passes on to, as a tap on its label does', () => {
    const { container } = render(<Checkbox checked={false} onChange={() => {}} label="Include commutes" />)
    fireEvent.click(container.querySelector('.desk-check-hit')!)
    expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: 'Include commutes' }))
  })

  it('shows an app one click on the box, its input and change, then the tap on the area', () => {
    const seen: string[] = []
    const { container } = render(<Checkbox checked={false} onChange={() => {}} label="Include commutes" />)
    const box = screen.getByRole('checkbox', { name: 'Include commutes' })
    const hit = container.querySelector('.desk-check-hit')!
    const note = (event: Event) => seen.push(`${event.type}:${event.target === box ? 'box' : event.target === hit ? 'area' : 'other'}`)
    const types = ['click', 'input', 'change']
    types.forEach(type => document.addEventListener(type, note))
    try {
      fireEvent.click(hit)
    } finally {
      types.forEach(type => document.removeEventListener(type, note))
    }
    expect(seen).toEqual(['click:box', 'input:box', 'change:box', 'click:area'])
  })
})
