// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { Outline, PopUpButton, Sidebar, Table, TokenField } from '../../src/react/index.js'
import { parse, winner } from '../stylesheet.js'

/*
 * A label the app or the person supplies takes its own direction (desk#472, desk#487): a right-to-left name in a
 * left-to-right page keeps its neutral punctuation at its own end, as `<bdi>` would, because the element holding it
 * says `dir="auto"`. A label drawn as a block also aligns as its row does (what `text-align: match-parent` would
 * say), so a right-to-left one doesn't move to the far side of its row.
 */

afterEach(cleanup)

const ARABIC = 'مرحبا (2)'
const HEBREW = 'שלום!'

const rules = parse([{ part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') }])
const aligns = (element: Element) => winner(rules, element, 'text-align')?.decls.get('text-align')

const holding = (text: string, selector: string) =>
  [...document.querySelectorAll<HTMLElement>(selector)].find(element => element.textContent === text)

describe('right-to-left labels', () => {
  it('TokenField: each token, each suggestion’s label and detail, and the text take their own direction', async () => {
    interface Person { readonly name: string; readonly address: string }
    const people: Person[] = [{ name: ARABIC, address: 'alex@example.com' }]
    function Field() {
      const [value, setValue] = useState<Person[]>([{ name: HEBREW, address: 'sam@example.com' }])
      return (
        <TokenField<Person>
          label="To"
          value={value}
          onChange={setValue}
          parse={text => [{ name: '', address: text }]}
          format={person => person.name || person.address}
          suggestionDetail={person => person.address}
          suggest={() => people}
        />
      )
    }
    render(<Field />)
    const token = holding(HEBREW, '.desk-token-label')
    expect(token?.getAttribute('dir')).toBe('auto')
    const input = screen.getByRole('combobox', { name: 'To' })
    expect(aligns(input)).toBe('left')
    await userEvent.setup().type(input, 'a')
    expect(input.getAttribute('dir')).toBe('auto')
    const label = holding(ARABIC, '.desk-token-suggestion .desk-popup-label')
    const detail = holding('alex@example.com', '.desk-token-suggestion .desk-help')
    expect(label?.getAttribute('dir')).toBe('auto')
    expect(detail?.getAttribute('dir')).toBe('auto')
    expect(aligns(label!)).toBe('left')
    expect(aligns(detail!)).toBe('left')
  })

  // `dir="auto"` on an empty input is left to right whatever the page: the placeholder is not read for it.
  it('TokenField: an empty text field keeps the page’s direction, for its placeholder', async () => {
    render(<TokenField<string> label="Tags" value={[]} onChange={() => {}} parse={text => [text]} format={tag => tag} placeholder={HEBREW} />)
    const input = screen.getByRole('combobox', { name: 'Tags' })
    expect(input.hasAttribute('dir')).toBe(false)
    const user = userEvent.setup()
    await user.type(input, 'a')
    expect(input.getAttribute('dir')).toBe('auto')
    await user.clear(input)
    expect(input.hasAttribute('dir')).toBe(false)
  })

  it('TokenField: a token being edited takes its own direction', async () => {
    render(<TokenField<string> label="Tags" value={[HEBREW]} onChange={() => {}} parse={text => [text]} format={tag => tag} />)
    fireEvent.doubleClick(holding(HEBREW, '.desk-token-label')!)
    const edit = document.querySelector('.desk-token-edit')
    expect(edit?.getAttribute('dir')).toBe('auto')
  })

  it('PopUpButton: the button’s label and each option’s take their own direction', () => {
    const options = [{ value: 'a', label: HEBREW, description: ARABIC }, { value: 'b', label: 'Alex' }]
    render(<PopUpButton label="Account" options={options} value="a" onChange={() => {}} />)
    const shown = holding(HEBREW, '.desk-popup-value')
    expect(shown?.getAttribute('dir')).toBe('auto')
    fireEvent.click(screen.getByRole('button'))
    const label = holding(HEBREW, '.desk-popup-option .desk-popup-label')
    const description = holding(ARABIC, '.desk-popup-option .desk-help')
    expect(label?.getAttribute('dir')).toBe('auto')
    expect(description?.getAttribute('dir')).toBe('auto')
    expect(aligns(label!)).toBe('left')
  })

  it('Sidebar: each item’s label and each heading take their own direction', () => {
    render(
      <Sidebar
        label="Mailboxes"
        value="inbox"
        onChange={() => {}}
        sections={[
          { id: 'plain', label: HEBREW, asWritten: true, items: [{ id: 'inbox', label: ARABIC }] },
          { id: 'folds', label: ARABIC, asWritten: true, collapsible: true, items: [{ id: 'sent', label: 'Sent' }] },
        ]}
      />,
    )
    expect(holding(ARABIC, '.desk-sidebar-label')?.getAttribute('dir')).toBe('auto')
    // The plain heading's name, inline in it: the heading keeps the list's direction, and so its padding and alignment.
    const plain = document.querySelector('[data-section="plain"] .desk-sidebar-heading')!
    expect(plain.hasAttribute('dir')).toBe(false)
    expect(holding(HEBREW, '[data-section="plain"] .desk-sidebar-heading span')?.getAttribute('dir')).toBe('auto')
    // The folding heading's name, but not its button: the caret stays at the row's end.
    const fold = holding(ARABIC, '.desk-sidebar-fold-label')
    expect(fold?.getAttribute('dir')).toBe('auto')
    expect(document.querySelector('.desk-sidebar-fold')?.hasAttribute('dir')).toBe(false)
    expect(aligns(fold!)).toBe('left')
  })

  it('Outline: each row’s label takes its own direction', () => {
    render(<Outline label="Sections" rows={[{ id: 'a', label: HEBREW, depth: 1 }]} value="a" onChange={() => {}} />)
    const label = holding(HEBREW, '.desk-outline-label')
    expect(label?.getAttribute('dir')).toBe('auto')
    expect(aligns(label!)).toBe('left')
  })

  it('aligns a label drawn as a block as its row does in a right-to-left page too', async () => {
    render(
      <div dir="rtl">
        <Outline label="Sections" rows={[{ id: 'a', label: 'Alex!', depth: 1 }]} value="a" onChange={() => {}} />
        <Sidebar label="Mailboxes" value="" onChange={() => {}} sections={[{ id: 'f', label: 'Folders', collapsible: true, items: [] }]} />
        <PopUpButton label="Account" options={[{ value: 'a', label: 'Alex', description: 'Work' }]} value="a" onChange={() => {}} />
        <TokenField<string> label="Tags" value={['Sam']} onChange={() => {}} parse={text => [text]} format={tag => tag} suggest={() => ['Alex']} />
      </div>,
    )
    const right = (...selectors: string[]) => { for (const s of selectors) expect(aligns(document.querySelector(s)!), s).toBe('right') }
    right('.desk-outline-label', '.desk-sidebar-fold-label', '.desk-token-input')
    fireEvent.click(screen.getByRole('button', { name: /Account/ }))
    right('.desk-popup-option .desk-popup-label', '.desk-popup-option .desk-help')
    await userEvent.setup().type(screen.getByRole('combobox', { name: 'Tags' }), 'a')
    right('.desk-token-suggestion .desk-popup-label')
    fireEvent.doubleClick(holding('Sam', '.desk-token-label')!)
    right('.desk-token-edit')
  })

  /*
   * Which side a block's lines go to (desk#563): its own `text-align`, else its nearest ancestor's, with `start` and
   * `end` read against its own direction, as a browser reads them.
   */
  const side = (element: Element) => {
    let value: string | undefined
    for (let at: Element | null = element; at && !value; at = at.parentElement) value = aligns(at)
    const holder = element.closest('[dir]')
    const dir = holder?.getAttribute('dir') === 'auto'
      ? (/^[^\p{L}]*[\u0590-\u08FF]/u.test(holder.textContent ?? '') ? 'rtl' : 'ltr')
      : holder?.getAttribute('dir') ?? 'ltr'
    if (value === 'start') return dir === 'rtl' ? 'right' : 'left'
    if (value === 'end') return dir === 'rtl' ? 'left' : 'right'
    return value ?? (dir === 'rtl' ? 'right' : 'left')
  }

  function Page({ dir }: { readonly dir: 'ltr' | 'rtl' }) {
    interface Row { readonly id: string; readonly name: string; readonly count: number }
    return (
      <div dir={dir}>
        <Sidebar
          label="Mailboxes"
          value="a"
          onChange={() => {}}
          sections={[{ id: 's', label: 'Mail', items: [{ id: 'a', label: HEBREW, badge: 3 }, { id: 'b', label: 'Alex' }] }]}
        />
        <PopUpButton label="Account" options={[{ value: 'a', label: HEBREW }, { value: 'b', label: 'Alex' }]} value="a" onChange={() => {}} />
        <PopUpButton label="Person" options={[{ value: 'b', label: 'Alex' }]} value="b" onChange={() => {}} />
        <Table<Row>
          label="People"
          rows={[{ id: '1', name: HEBREW, count: 12 }]}
          rowId={row => row.id}
          columns={[{ key: 'name', header: 'Name' }, { key: 'count', header: 'Count', numeric: true }]}
        />
      </div>
    )
  }

  it('a right-to-left page aligns Sidebar items, a PopUpButton’s value and Table headers to the start, numbers to the end (desk#563)', () => {
    render(<Page dir="rtl" />)
    for (const label of document.querySelectorAll('.desk-sidebar-label, .desk-popup-value')) {
      expect(aligns(label), label.textContent!).toBe('right')
      expect(side(label), label.textContent!).toBe('right')
    }
    // The rows themselves, for whatever in them has no alignment of its own.
    for (const item of document.querySelectorAll('.desk-sidebar-item, .desk-popup-button')) expect(side(item)).toBe('right')
    // The popup button's wider side stays at its start, the chevron's narrower at its end: logical padding, no physical side.
    const button = document.querySelector('.desk-popup-button')!
    expect(winner(rules, button, 'padding-inline')?.decls.get('padding-inline')).toBe('var(--desk-space-3) var(--desk-space-2)')
    for (const name of ['padding-left', 'padding-right', 'padding-inline-start', 'padding-inline-end']) expect(winner(rules, button, name), name).toBeUndefined()
    const [name, count] = screen.getAllByRole('columnheader')
    expect(aligns(name!)).toBe('start')
    expect(side(name!)).toBe('right')
    // Mirrored, as a Mac mirrors a whole table: the number column keeps to the row's end, which is its left.
    expect(aligns(count!)).toBe('end')
    expect(side(count!)).toBe('left')
    const cells = screen.getAllByRole('cell')
    expect(side(cells[0]!)).toBe('right')
    expect(aligns(cells[1]!)).toBe('end')
    expect(side(cells[1]!)).toBe('left')
    // The text in a cell is inline, in its own direction: the cell's lines, not the span's, take the alignment.
    expect(cells[0]!.querySelector('span[dir="auto"]')).not.toBeNull()
    expect(cells.every(cell => !cell.hasAttribute('dir'))).toBe(true)
  })

  it('a left-to-right page still aligns them left, and numbers right (desk#563)', () => {
    render(<Page dir="ltr" />)
    for (const label of document.querySelectorAll('.desk-sidebar-label, .desk-popup-value')) expect(side(label), label.textContent!).toBe('left')
    for (const item of document.querySelectorAll('.desk-sidebar-item, .desk-popup-button')) expect(side(item)).toBe('left')
    const [name, count] = screen.getAllByRole('columnheader')
    expect(side(name!)).toBe('left')
    expect(side(count!)).toBe('right')
    const cells = screen.getAllByRole('cell')
    expect(side(cells[0]!)).toBe('left')
    expect(side(cells[1]!)).toBe('right')
  })

  it('Table: a cell of text takes its own direction inline, and the cell keeps the column’s', () => {
    interface Row { readonly id: string; readonly name: string; readonly count: number }
    render(
      <Table<Row>
        label="People"
        rows={[{ id: '1', name: ARABIC, count: 12 }]}
        rowId={row => row.id}
        columns={[{ key: 'name', header: 'Name' }, { key: 'count', header: 'Count', numeric: true }]}
      />,
    )
    const cells = screen.getAllByRole('cell')
    expect(cells.every(cell => !cell.hasAttribute('dir'))).toBe(true)
    expect(cells[0]!.querySelector('span')?.getAttribute('dir')).toBe('auto')
    expect(cells[0]!.textContent).toBe(ARABIC)
    // A number is left as it is: digits carry no direction of their own.
    expect(cells[1]!.children).toHaveLength(0)
  })

  it('Table: a rendered string is wrapped as a value is, and a rendered element is left as the app made it', () => {
    render(
      <Table<{ readonly id: string }>
        label="People"
        rows={[{ id: '1' }]}
        rowId={row => row.id}
        columns={[
          { key: 'text', header: 'Text', render: () => ARABIC },
          { key: 'element', header: 'Element', render: () => <em>{HEBREW}</em> },
        ]}
      />,
    )
    const cells = screen.getAllByRole('cell')
    expect(cells[0]!.firstElementChild?.getAttribute('dir')).toBe('auto')
    expect(cells[1]!.innerHTML).toBe(`<em>${HEBREW}</em>`)
  })
})
