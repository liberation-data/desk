// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Checklist, Loading, Spinner } from '../../src/react/index.js'
import { inMedia, parse, winner } from '../stylesheet.js'

afterEach(cleanup)

describe('Spinner', () => {
  it('says what is being waited for, without showing the words', () => {
    render(<Spinner label="Loading the conversation" />)
    // The mark carries no words of its own, so the wait is only reachable at all through this.
    expect(screen.getByRole('status').textContent).toBe('Loading the conversation')
    expect(screen.getByText('Loading the conversation').hasAttribute('data-hidden')).toBe(true)
  })

  it('shows the words when asked, and then does not hide them', () => {
    render(<Spinner label="Saving" showLabel />)
    expect(screen.getByText('Saving').hasAttribute('data-hidden')).toBe(false)
  })

  it('draws the mark at the size asked for, and keeps it out of the reading', () => {
    const { container } = render(<Spinner label="Working" size="small" />)
    const ring = container.querySelector('.desk-spinner-ring')
    expect(ring?.getAttribute('data-size')).toBe('small')
    expect(ring?.getAttribute('aria-hidden')).toBe('true')
  })
})

describe('Loading', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('shows what is on its way, and nothing else yet', () => {
    render(<Loading label="Reading what your realms brought" slow="Still reading." />)
    expect(screen.getByRole('status').textContent).toBe('Reading what your realms brought')
    expect(screen.queryByText('Still reading.')).toBeNull()
  })

  it('explains itself once the wait passes three seconds', () => {
    render(<Loading label="Loading the realms" slow="The directory is being fetched." />)
    act(() => { vi.advanceTimersByTime(2999) })
    expect(screen.queryByText('The directory is being fetched.')).toBeNull()
    act(() => { vi.advanceTimersByTime(1) })
    // Inside the same live region, so its arrival is the announcement.
    expect(screen.getByRole('status').textContent).toContain('The directory is being fetched.')
  })

  it('never explains a wait that was given nothing to say', () => {
    render(<Loading label="Loading" />)
    act(() => { vi.advanceTimersByTime(30_000) })
    expect(screen.getByRole('status').textContent).toBe('Loading')
  })

  it('waits again when the panel changes what it is waiting for', () => {
    const { rerender } = render(<Loading label="First" slow="First is slow." />)
    act(() => { vi.advanceTimersByTime(3000) })
    expect(screen.getByText('First is slow.')).toBeTruthy()
    rerender(<Loading label="Second" slow="Second is slow." />)
    // The new wait has just started; inheriting the old expired timer would explain it at once.
    expect(screen.queryByText('Second is slow.')).toBeNull()
    act(() => { vi.advanceTimersByTime(3000) })
    expect(screen.getByText('Second is slow.')).toBeTruthy()
  })
})

/*
 * A forced palette paints a ring's track, a mix of the ink, in CanvasText. An arc in Highlight on it is navy on black in
 * Chrome's light palette (about 1.9:1) and cyan on white in its dark one (about 2.4:1): it can barely be seen turning.
 * Its GrayText is no help (maroon on light, green on dark: 1.5:1 against CanvasText), and a transparent track is
 * forced to CanvasText. So the track is Canvas, the arc CanvasText: 21:1 to each other in both, and the arc 21:1 to the
 * ground (desk#582). The Spinner's ring and a working task's are one mark, so they take the same.
 */
describe('a turning ring under a forced palette (#582)', () => {
  const forced = parse([{ part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') }])
    .filter(rule => inMedia(rule, 'forced-colors: active'))
  const colours = (ring: Element) => ({
    track: winner(forced, ring, 'border-color')?.decls.get('border-color'),
    arc: winner(forced, ring, 'border-top-color')?.decls.get('border-top-color'),
  })

  it.each(['small', 'regular', 'large'] as const)('draws the %s Spinner’s arc in CanvasText on a Canvas track', size => {
    const { container } = render(<Spinner label="Working" size={size} />)
    const { track, arc } = colours(container.querySelector('.desk-spinner-ring') as Element)
    expect({ track, arc }).toEqual({ track: 'Canvas', arc: 'CanvasText' })
    expect(arc).not.toBe(track)
  })

  it('draws a working task’s arc the same', () => {
    const { container } = render(<Checklist items={[{ id: 'model', name: 'Download the model', state: 'working' }]} />)
    const { track, arc } = colours(container.querySelector('.desk-task-mark') as Element)
    expect({ track, arc }).toEqual({ track: 'Canvas', arc: 'CanvasText' })
    expect(arc).not.toBe(track)
  })
})
