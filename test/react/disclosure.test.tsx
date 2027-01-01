// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Chip, Disclosure, Sidebar } from '../../src/react/index.js'
import { parse, PARTS, winner } from '../stylesheet.js'

afterEach(cleanup)

function Filters() {
  const [open, setOpen] = useState(false)
  return (
    <Disclosure label="Filter" open={open} onOpenChange={setOpen} summary={<Chip>tagged contracts</Chip>}>
      <input aria-label="From" defaultValue="2026-01-01" />
    </Disclosure>
  )
}

describe('Disclosure', () => {
  it('folds its body behind one button, and says so', () => {
    render(<Filters />)
    const toggle = screen.getByRole('button', { name: 'Filter' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    const body = document.getElementById(toggle.getAttribute('aria-controls') ?? '')
    expect(body?.hidden).toBe(true)

    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(body?.hidden).toBe(false)
  })

  it('keeps the summary on the line whether folded or open', () => {
    const { container } = render(<Filters />)
    const head = container.querySelector('.desk-disclosure-head')
    expect(head?.textContent).toContain('tagged contracts')
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
    expect(head?.textContent).toContain('tagged contracts')
  })

  it('keeps a folded field mounted, so what it holds is not lost', () => {
    render(<Filters />)
    const field = screen.getByLabelText('From') as HTMLInputElement
    fireEvent.change(field, { target: { value: '2026-03-01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
    expect((screen.getByLabelText('From') as HTMLInputElement).value).toBe('2026-03-01')
  })
})

/*
 * The caret, Disclosure's and a folding Sidebar heading's, is two borders of a square turned to point (desk#597): folded,
 * along the line toward where its contents run, so the other way in a right-to-left page; open, down, either way.
 */
describe('the disclosure caret in a right-to-left page (desk#597)', () => {
  const rules = parse(PARTS.map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') }))).filter(rule => rule.at.length === 0)
  const value = (element: Element, name: string) => winner(rules, element, name)?.decls.get(name)
  /** The caret's turn, in degrees clockwise: it must be one rotate() and nothing else. */
  const turn = (caret: Element) => {
    const transform = value(caret, 'transform') ?? ''
    const match = /^rotate\((-?\d+(?:\.\d+)?)deg\)$/.exec(transform)
    expect(match, transform).not.toBeNull()
    return Number(match![1])
  }
  /*
   * Where the caret points, in degrees clockwise from the inline end of a left-to-right line: the two borders drawn are
   * the right and the bottom, whose corner points down and to the right, 45° before it is turned.
   */
  const points = (caret: Element) => (((turn(caret) + 45) % 360) + 360) % 360
  /** Mirrored across the vertical: a way that points right points left, one that points down still points down. */
  const mirror = (degrees: number) => (((180 - degrees) % 360) + 360) % 360

  function Carets({ open }: { readonly open: boolean }) {
    return (
      <>
        <Disclosure label="Filter" open={open} onOpenChange={() => {}}>
          <p>filters</p>
        </Disclosure>
        <Sidebar
          label="Mailboxes"
          value=""
          onChange={() => {}}
          sections={[{ id: 'f', label: 'Folders', collapsible: true, collapsed: !open, onCollapsedChange: () => {}, items: [{ id: 'a', label: 'Inbox' }] }]}
        />
      </>
    )
  }
  const carets = (dir: 'ltr' | 'rtl', open: boolean) => {
    const { container, unmount } = render(<div dir={dir}><Carets open={open} /></div>)
    const found = [...container.querySelectorAll('.desk-disclosure-caret')]
    expect(found).toHaveLength(2)
    const ways = found.map(points)
    unmount()
    return ways
  }

  it('points folded the other way along the line in a right-to-left page', () => {
    const [ltrDisclosure, ltrSidebar] = carets('ltr', false)
    expect(ltrDisclosure).toBe(0)
    expect(ltrSidebar).toBe(0)
    for (const way of carets('rtl', false)) expect(way).toBe(mirror(0))
  })

  it('points open down in either direction', () => {
    for (const dir of ['ltr', 'rtl'] as const) for (const way of carets(dir, true)) expect(way, dir).toBe(90)
  })

  it('turns the short way, a quarter turn, between folded and open in either direction', () => {
    for (const dir of ['ltr', 'rtl'] as const) {
      const { container, rerender } = render(<div dir={dir}><Carets open={false} /></div>)
      const shut = [...container.querySelectorAll('.desk-disclosure-caret')].map(turn)
      rerender(<div dir={dir}><Carets open={true} /></div>)
      const opened = [...container.querySelectorAll('.desk-disclosure-caret')].map(turn)
      shut.forEach((from, i) => expect(Math.abs(opened[i]! - from), dir).toBe(90))
      cleanup()
    }
  })

  it('mirrors its margins in a right-to-left page: logical ones, no physical side', () => {
    const { container } = render(<div dir="rtl"><Carets open={false} /></div>)
    for (const caret of container.querySelectorAll('.desk-disclosure-caret')) {
      expect(value(caret, 'margin-inline')).toBe('1px 3px')
      for (const name of ['margin', 'margin-left', 'margin-right', 'margin-inline-start', 'margin-inline-end']) expect(value(caret, name), name).toBeUndefined()
    }
  })
})

describe('Chip', () => {
  it('is plain words when there is nothing to take away', () => {
    const { container } = render(<Chip>contracts</Chip>)
    expect(container.querySelector('.desk-chip')?.textContent).toBe('contracts')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('ends in a × named for what it removes', () => {
    const onRemove = vi.fn()
    render(<Chip onRemove={onRemove} removeLabel="Clear the tag">tagged contracts</Chip>)
    fireEvent.click(screen.getByRole('button', { name: 'Clear the tag' }))
    expect(onRemove).toHaveBeenCalledOnce()
  })

  it('keeps the class an app gives it', () => {
    const { container } = render(<Chip className="mine">x</Chip>)
    expect(container.querySelector('.desk-chip')?.classList.contains('mine')).toBe(true)
  })
})
