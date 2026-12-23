// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Checkbox, RadioGroup } from '../../src/react/index.js'
import { inMedia, parse } from '../stylesheet.js'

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

  it('makes a checkbox or radio row a finger tall, so the areas in a list never overlap, and a range a finger tall', () => {
    expect(coarseFor('.desk-check-row').some(rule => rule.decls.get('min-height') === '44px')).toBe(true)
    expect(coarseFor('.desk-slider-track').some(rule => rule.decls.get('height') === '44px')).toBe(true)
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
})
