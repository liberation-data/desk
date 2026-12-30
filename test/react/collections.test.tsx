// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bindShortcuts, createDesk, DeskCommands, focusedId, perform } from '../../src/core/index.js'
import { Checkbox, Desktop, DeskProvider, Popover, PopUpButton, Sheet, Sidebar, Slider, Table, TextField, useCommand, useDeskState } from '../../src/react/index.js'
import type { Column, Sort } from '../../src/react/index.js'

afterEach(cleanup)

describe('Checkbox', () => {
  it('checks, unchecks and carries a description', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<Checkbox checked={false} onChange={onChange} label="Include commutes" description="Rides under 30 km" />)
    const box = screen.getByRole('checkbox', { name: 'Include commutes' })
    expect(box.getAttribute('aria-describedby')).toBe(screen.getByText('Rides under 30 km').id)
    await user.click(box)
    expect(onChange).toHaveBeenCalledWith(true)
  })

  it('can stand for a mixed set', () => {
    render(<Checkbox checked={false} indeterminate onChange={() => {}} aria-label="All bikes" />)
    expect(screen.getByRole('checkbox')).toHaveProperty('indeterminate', true)
  })
})

describe('Slider', () => {
  it('reads its value in words, and reports what it is moved to', () => {
    function Harness() {
      const [psi, setPsi] = useState(80)
      return <Slider label="Tyre pressure" value={psi} onChange={setPsi} min={60} max={120} format={v => `${v} psi`} />
    }
    render(<Harness />)
    const slider = screen.getByRole('slider', { name: 'Tyre pressure' })
    expect(slider.getAttribute('aria-valuetext')).toBe('80 psi')
    // jsdom has no keyboard behaviour for a range input, so drive its value directly.
    fireEvent.change(slider, { target: { value: '81' } })
    expect(screen.getByText('81 psi')).toBeTruthy()
    expect(slider.getAttribute('aria-valuetext')).toBe('81 psi')
  })
})

describe('PopUpButton', () => {
  const OPTIONS = [
    { value: 'road', label: 'Road' },
    { value: 'gravel', label: 'Gravel', description: 'Steel, flat-mount discs' },
    { value: 'retired', label: 'Retired bike', disabled: true },
    { value: 'mtb', label: 'MTB' },
  ] as const

  function Harness() {
    const [value, setValue] = useState<(typeof OPTIONS)[number]['value'] | null>(null)
    return <PopUpButton label="Bike" options={OPTIONS} value={value} onChange={setValue} placeholder="Choose a bike" />
  }

  const trigger = () => screen.getByRole('button', { name: /Bike/ })

  it('shows a placeholder until something is chosen', () => {
    render(<Harness />)
    expect(trigger().textContent).toContain('Choose a bike')
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
  })

  it('opens a listbox, chooses, and shows what was chosen', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(trigger())
    const list = screen.getByRole('listbox', { name: 'Bike' })
    expect(within(list).getByText('Steel, flat-mount discs')).toBeTruthy()
    await user.click(within(list).getByRole('option', { name: /Gravel/ }))
    expect(trigger().textContent).toContain('Gravel')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('works from the keyboard, skipping what cannot be chosen', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    trigger().focus()
    await user.keyboard('{ArrowDown}')
    const list = screen.getByRole('listbox')
    expect(document.activeElement).toBe(list)
    await user.keyboard('{ArrowDown}{ArrowDown}') // Road → Gravel → skips Retired → MTB
    await user.keyboard('{Enter}')
    expect(trigger().textContent).toContain('MTB')
    expect(document.activeElement).toBe(trigger())
  })

  it('moves to the next option starting with a letter each time it is typed again (desk#474)', async () => {
    const user = userEvent.setup()
    render(<PopUpButton label="Model" options={[{ value: 'gemma', label: 'Gemma' }, { value: 'granite', label: 'Granite' }, { value: 'llama', label: 'Llama' }]} value={null} onChange={() => {}} />)
    await user.click(screen.getByRole('button', { name: /Model/ }))
    const highlighted = () => [...screen.getByRole('listbox').querySelectorAll('[data-active]')].map(o => o.textContent)
    // It opens on Gemma, so the first g moves on, as a native select's does.
    expect(highlighted()).toEqual(['Gemma'])
    await user.keyboard('g')
    expect(highlighted()).toEqual(['Granite'])
    await user.keyboard('g')
    expect(highlighted()).toEqual(['Gemma'])
  })

  it('jumps to an option by typing', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(trigger())
    await user.keyboard('g{Enter}')
    expect(trigger().textContent).toContain('Gravel')
  })

  it('closes on Escape without choosing', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(trigger())
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(trigger().textContent).toContain('Choose a bike')
  })
})

// A long list held to its room scrolls: the chosen option is in sight as it opens, and the one the arrows reach as they
// move (desk#529: in a small sheet the chosen date sat cut off at the list's foot).
describe('PopUpButton keeps its highlighted option in sight', () => {
  const DATES = Array.from({ length: 17 }, (_, i) => ({ value: `d${i}`, label: `Date ${i}` }))
  function Harness() {
    const [value, setValue] = useState<string | null>('d8')
    return <PopUpButton label="Received" options={DATES} value={value} onChange={setValue} />
  }

  it('scrolls the chosen option into view as it opens, and the highlighted one as the arrows move', async () => {
    const seen: string[] = []
    const scroll = vi.fn(function (this: Element) { seen.push(this.textContent ?? '') })
    const had = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scroll
    try {
      const user = userEvent.setup()
      render(<Harness />)
      await user.click(screen.getByRole('button', { name: /Received/ }))
      expect(seen.at(-1)).toContain('Date 8')
      await user.keyboard('{ArrowDown}')
      expect(seen.at(-1)).toContain('Date 9')
      expect(scroll).toHaveBeenLastCalledWith({ block: 'nearest' })
    } finally {
      Element.prototype.scrollIntoView = had
    }
  })

  it('never scrolls the option the pointer rests on, as a menu doesn’t: it would jump out from under it', async () => {
    const scroll = vi.fn()
    const had = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scroll
    try {
      const user = userEvent.setup()
      render(<Harness />)
      await user.click(screen.getByRole('button', { name: /Received/ }))
      scroll.mockClear()
      fireEvent.pointerMove(screen.getByRole('option', { name: 'Date 16' }))
      expect(screen.getByRole('option', { name: 'Date 16' }).hasAttribute('data-active')).toBe(true)
      expect(scroll).not.toHaveBeenCalled()
    } finally {
      Element.prototype.scrollIntoView = had
    }
  })
})

describe('PopUpButton with disabled options (desk#473)', () => {
  // The option drawn with the highlight (the accent): the keyboard's place in the list.
  const highlighted = () => [...screen.getByRole('listbox').querySelectorAll('[role="option"][data-active]')].map(o => o.textContent)
  const activeId = () => screen.getByRole('listbox').getAttribute('aria-activedescendant')

  function Pick({ options, initial = null }: { options: { value: string; label: string; disabled?: boolean }[]; initial?: string | null }) {
    const [value, setValue] = useState<string | null>(initial)
    return <PopUpButton label="Model" options={options} value={value} onChange={setValue} placeholder="Choose a model" />
  }
  const trigger = () => screen.getByRole('button', { name: /Model/ })

  it('opens on the first enabled option when the first is disabled', async () => {
    const user = userEvent.setup()
    render(<Pick options={[{ value: 'ltx', label: 'LTX', disabled: true }, { value: 'wan', label: 'Wan' }]} />)
    await user.click(trigger())
    expect(highlighted()).toEqual(['Wan'])
  })

  it('opens on the chosen option when it is enabled, not the first', async () => {
    const user = userEvent.setup()
    render(<Pick initial="wan" options={[{ value: 'ltx', label: 'LTX' }, { value: 'wan', label: 'Wan' }]} />)
    await user.click(trigger())
    expect(highlighted()).toEqual(['✓Wan'])
  })

  it('never highlights the chosen option when it is disabled, and Enter there chooses the highlighted one', async () => {
    const user = userEvent.setup()
    render(<Pick initial="ltx" options={[{ value: 'wan', label: 'Wan' }, { value: 'ltx', label: 'LTX', disabled: true }]} />)
    trigger().focus()
    await user.keyboard('{ArrowDown}')
    expect(highlighted()).toEqual(['Wan'])
    await user.keyboard('{Enter}')
    expect(trigger().textContent).toContain('Wan')
  })

  it('highlights nothing when every option is disabled, whatever key is pressed, and Enter chooses nothing', async () => {
    const user = userEvent.setup()
    const options = [{ value: 'ltx', label: 'LTX', disabled: true }, { value: 'hun', label: 'Hunyuan', disabled: true }]
    render(<Pick options={options} />)
    await user.click(trigger())
    expect(highlighted()).toEqual([])
    expect(activeId()).toBeNull()
    for (const key of ['{ArrowDown}', '{ArrowUp}', '{Home}', '{End}', 'l']) {
      await user.keyboard(key)
      expect(highlighted()).toEqual([])
      expect(activeId()).toBeNull()
    }
    await user.keyboard('{Enter}')
    expect(screen.getByRole('listbox')).toBeTruthy()
    expect(trigger().textContent).toContain('Choose a model')
  })

  it('Up from the first wraps past disabled options to the last enabled one, and End and Home skip them too', async () => {
    const user = userEvent.setup()
    render(<Pick options={[{ value: 'x', label: 'X', disabled: true }, { value: 'a', label: 'A' }, { value: 'b', label: 'B', disabled: true }, { value: 'c', label: 'C' }, { value: 'e', label: 'E' }, { value: 'd', label: 'D', disabled: true }]} />)
    await user.click(trigger())
    expect(highlighted()).toEqual(['A'])
    await user.keyboard('{ArrowUp}')
    expect(highlighted()).toEqual(['E'])
    // Pressed from the middle and twice over: one arrow step could land where Home or End does, a second could not.
    await user.keyboard('{ArrowUp}{Home}{Home}')
    expect(highlighted()).toEqual(['A'])
    await user.keyboard('{ArrowDown}{End}{End}')
    expect(highlighted()).toEqual(['E'])
  })

  it('drops the highlight from an option disabled while the list is open, and never gives it to one under the pointer', async () => {
    const user = userEvent.setup()
    const options = (wanOff: boolean) => [{ value: 'wan', label: 'Wan', disabled: wanOff }, { value: 'ltx', label: 'LTX', disabled: true }, { value: 'hun', label: 'Hunyuan' }]
    const onChange = vi.fn()
    const { rerender } = render(<PopUpButton label="Model" options={options(false)} value={null} onChange={onChange} />)
    await user.click(trigger())
    expect(highlighted()).toEqual(['Wan'])
    await user.hover(screen.getByRole('option', { name: 'LTX' }))
    expect(highlighted()).toEqual(['Wan'])
    await user.keyboard('l') // typeahead passes over LTX too
    expect(highlighted()).toEqual(['Wan'])
    rerender(<PopUpButton label="Model" options={options(true)} value={null} onChange={onChange} />)
    expect(highlighted()).toEqual([])
    expect(activeId()).toBeNull()
    await user.keyboard('{Enter}')
    expect(onChange).not.toHaveBeenCalled()
    await user.keyboard('{ArrowDown}')
    expect(highlighted()).toEqual(['Hunyuan'])
  })

  it('Up from no highlight goes to the last enabled option, once options are enabled in an open list', async () => {
    const user = userEvent.setup()
    const options = (off: boolean) => ['A', 'B', 'C'].map(label => ({ value: label, label, disabled: off }))
    const { rerender } = render(<PopUpButton label="Model" options={options(true)} value={null} onChange={() => {}} />)
    await user.click(trigger())
    rerender(<PopUpButton label="Model" options={options(false)} value={null} onChange={() => {}} />)
    expect(highlighted()).toEqual([])
    await user.keyboard('{ArrowUp}')
    expect(highlighted()).toEqual(['C'])
    // A key pressed while all are disabled forgets the place: Down then starts from the top.
    // From B, not the last, so that a remembered place would send Down to C.
    await user.keyboard('{ArrowUp}')
    expect(highlighted()).toEqual(['B'])
    rerender(<PopUpButton label="Model" options={options(true)} value={null} onChange={() => {}} />)
    await user.keyboard('{End}')
    rerender(<PopUpButton label="Model" options={options(false)} value={null} onChange={() => {}} />)
    await user.keyboard('{ArrowDown}')
    expect(highlighted()).toEqual(['A'])
  })
})

describe('PopUpButton icons', () => {
  const lamp = (state: string) => <i data-testid={`lamp-${state}`} />
  const icons = () => [...screen.getByRole('listbox').querySelectorAll('[role="option"]')].map(o => o.querySelector('.desk-popup-icon'))

  it('shows each option its icon in the open list, hidden from assistive technology, with a column kept for one without', async () => {
    const user = userEvent.setup()
    const options = [
      { value: 'small', label: 'Small', icon: lamp('loaded') },
      { value: 'large', label: 'Large', icon: lamp('loading') },
      { value: 'none', label: 'None' },
    ] as const
    render(<PopUpButton label="Model" options={options} value="small" onChange={() => {}} />)
    await user.click(screen.getByRole('button', { name: /Model/ }))
    const [small, large, none] = icons()
    expect(small?.querySelector('[data-testid="lamp-loaded"]')).toBeTruthy()
    expect(large?.querySelector('[data-testid="lamp-loading"]')).toBeTruthy()
    expect(none?.childElementCount).toBe(0)
    for (const icon of icons()) expect(icon?.getAttribute('aria-hidden')).toBe('true')
    expect(screen.getByRole('option', { name: 'Large' })).toBeTruthy()
  })

  it('draws no icon column in a list whose options have none', async () => {
    const user = userEvent.setup()
    render(<PopUpButton label="Bike" options={[{ value: 'road', label: 'Road' }, { value: 'mtb', label: 'MTB' }]} value="road" onChange={() => {}} />)
    await user.click(screen.getByRole('button', { name: /Bike/ }))
    expect(icons()).toEqual([null, null])
  })
})

describe('Table', () => {
  interface Ride {
    readonly id: string
    readonly name: string
    readonly km: number
  }
  const RIDES: Ride[] = [
    { id: '1', name: 'Dandenongs loop', km: 92.4 },
    { id: '2', name: 'Beach Road bunch', km: 61.8 },
    { id: '3', name: 'Yarra Trail commute', km: 24.1 },
  ]
  const COLUMNS: Column<Ride>[] = [
    { key: 'name', header: 'Ride', sortable: true },
    { key: 'km', header: 'km', numeric: true, sortable: true, render: r => r.km.toFixed(1) },
  ]

  function Harness({ onActivate }: { readonly onActivate?: (id: string) => void }) {
    const [selected, setSelected] = useState<string | null>(null)
    const [sort, setSort] = useState<Sort | null>(null)
    const rows = sort
      ? [...RIDES].sort((a, b) => (sort.direction === 'ascending' ? 1 : -1) * (sort.key === 'km' ? a.km - b.km : a.name.localeCompare(b.name)))
      : RIDES
    return (
      <Table
        label="Rides"
        rows={rows}
        columns={COLUMNS}
        rowId={r => r.id}
        selected={selected}
        onSelect={id => setSelected(id)}
        {...(onActivate ? { onActivate: (id: string) => onActivate(id) } : {})}
        sort={sort}
        onSortChange={setSort}
      />
    )
  }

  it('renders rows, with figures lined up', () => {
    render(<Harness />)
    // Rows that can be chosen: a grid, whose rows can say they are selected.
    const table = screen.getByRole('grid', { name: 'Rides' })
    expect(within(table).getAllByRole('row')).toHaveLength(4) // header and three rides
    expect(within(table).getByText('92.4')).toBeTruthy()
  })

  it('sorts when a heading is chosen, and says which way', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const heading = screen.getByRole('columnheader', { name: /km/ })
    expect(heading.getAttribute('aria-sort')).toBe('none')
    await user.click(within(heading).getByRole('button'))
    expect(heading.getAttribute('aria-sort')).toBe('ascending')
    expect(screen.getAllByRole('row')[1]?.textContent).toContain('Yarra Trail commute')
    await user.click(within(heading).getByRole('button'))
    expect(heading.getAttribute('aria-sort')).toBe('descending')
  })

  it('selects with a click and with the arrow keys', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const rows = screen.getAllByRole('row').slice(1)
    await user.click(rows[1] as HTMLElement)
    expect(rows[1]?.dataset.selected).toBe('true')
    ;(rows[1] as HTMLElement).focus()
    fireEvent.keyDown(rows[1] as HTMLElement, { key: 'ArrowDown' })
    expect(screen.getAllByRole('row')[3]?.dataset.selected).toBe('true')
  })

  it('activates on Enter and on a double click', async () => {
    const user = userEvent.setup()
    const onActivate = vi.fn()
    render(<Harness onActivate={onActivate} />)
    const row = screen.getAllByRole('row')[1] as HTMLElement
    await user.dblClick(row)
    expect(onActivate).toHaveBeenCalledWith('1')
    row.focus()
    fireEvent.keyDown(row, { key: 'Enter' })
    expect(onActivate).toHaveBeenCalledTimes(2)
  })

  it('is a plain table when nothing can be chosen', () => {
    render(<Table label="Rides" rows={RIDES} columns={COLUMNS} rowId={(r: Ride) => r.id} />)
    const table = screen.getByRole('table', { name: 'Rides' })
    expect(screen.queryByRole('grid')).toBeNull()
    expect(within(table).getAllByRole('row')[1]?.hasAttribute('aria-selected')).toBe(false)
    expect(within(table).queryAllByRole('gridcell')).toHaveLength(0)
  })

  describe('chosen by key (chooseOn="key")', () => {
    function Chooser({ onSelect, onActivate, mark = true }: { readonly onSelect: (id: string) => void; readonly onActivate?: (id: string) => void; readonly mark?: boolean }) {
      const [selected, setSelected] = useState<string | null>('1')
      return (
        <Table
          label="Voices"
          rows={RIDES}
          columns={COLUMNS}
          rowId={r => r.id}
          selected={selected}
          onSelect={id => { setSelected(id); onSelect(id) }}
          {...(onActivate ? { onActivate: (id: string) => onActivate(id) } : {})}
          chooseOn="key"
          chosenMark={mark}
        />
      )
    }
    const bodyRows = () => screen.getAllByRole('row').slice(1) as HTMLElement[]

    it('moves the focus with the arrows, Home and End, and chooses nothing', () => {
      const onSelect = vi.fn()
      render(<Chooser onSelect={onSelect} />)
      const rows = bodyRows()
      rows[0]?.focus()
      fireEvent.keyDown(rows[0] as HTMLElement, { key: 'ArrowDown' })
      expect(document.activeElement).toBe(bodyRows()[1])
      fireEvent.keyDown(bodyRows()[1] as HTMLElement, { key: 'End' })
      expect(document.activeElement).toBe(bodyRows()[2])
      fireEvent.keyDown(bodyRows()[2] as HTMLElement, { key: 'Home' })
      expect(document.activeElement).toBe(bodyRows()[0])
      expect(onSelect).not.toHaveBeenCalled()
      expect(bodyRows()[0]?.getAttribute('aria-selected')).toBe('true')
    })

    it('chooses with Space, with Return and with a click, and says so', async () => {
      const onSelect = vi.fn()
      const onActivate = vi.fn()
      const user = userEvent.setup()
      render(<Chooser onSelect={onSelect} onActivate={onActivate} />)
      bodyRows()[0]?.focus()
      fireEvent.keyDown(bodyRows()[0] as HTMLElement, { key: 'ArrowDown' })
      fireEvent.keyDown(bodyRows()[1] as HTMLElement, { key: ' ' })
      expect(onSelect).toHaveBeenLastCalledWith('2')
      expect(bodyRows()[1]?.getAttribute('aria-selected')).toBe('true')
      expect(bodyRows()[0]?.getAttribute('aria-selected')).toBe('false')
      fireEvent.keyDown(bodyRows()[1] as HTMLElement, { key: 'ArrowDown' })
      fireEvent.keyDown(bodyRows()[2] as HTMLElement, { key: 'Enter' })
      expect(onSelect).toHaveBeenLastCalledWith('3')
      // Return chooses here; activating is a double click's.
      expect(onActivate).not.toHaveBeenCalled()
      await user.click(bodyRows()[0] as HTMLElement)
      expect(onSelect).toHaveBeenLastCalledWith('1')
      expect(screen.getByRole('grid', { name: 'Voices' })).toBeTruthy()
      expect(within(bodyRows()[0] as HTMLElement).getAllByRole('gridcell')).toHaveLength(COLUMNS.length)
    })

    it('keeps the one tab stop on the chosen row, takes Shift with the arrows as a move, and keeps Space from scrolling', () => {
      const onSelect = vi.fn()
      render(<Chooser onSelect={onSelect} />)
      bodyRows()[0]?.focus()
      fireEvent.keyDown(bodyRows()[0] as HTMLElement, { key: 'ArrowDown', shiftKey: true })
      expect(document.activeElement).toBe(bodyRows()[1])
      expect(onSelect).not.toHaveBeenCalled()
      // Tabbing out and back lands on the choice, not on where the arrows left off.
      expect(bodyRows().map(row => row.tabIndex)).toEqual([0, -1, -1])
      expect(fireEvent.keyDown(bodyRows()[1] as HTMLElement, { key: ' ' })).toBe(false)
      expect(bodyRows().map(row => row.tabIndex)).toEqual([-1, 0, -1])
    })

    it('marks the chosen row with a ✓ that assistive technology does not read twice', () => {
      render(<Chooser onSelect={() => {}} />)
      const marks = bodyRows().map(row => row.querySelector('.desk-table-mark'))
      expect(marks.map(mark => mark?.textContent)).toEqual(['✓', '', ''])
      expect(marks.every(mark => mark?.getAttribute('aria-hidden') === 'true')).toBe(true)
      expect(screen.getAllByRole('row')[0]?.querySelector('th.desk-table-mark')?.getAttribute('aria-hidden')).toBe('true')
    })

    it('draws no mark column unless asked', () => {
      render(<Chooser onSelect={() => {}} mark={false} />)
      expect(document.querySelector('.desk-table-mark')).toBeNull()
    })
  })

  it('shows an empty state instead of a bare table', () => {
    render(<Table label="Rides" rows={[]} columns={COLUMNS} rowId={(r: Ride) => r.id} empty={<p>No rides yet</p>} />)
    expect(screen.getByText('No rides yet')).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
  })
})

/*
 * jsdom lays nothing out, so the list's width is checked where it is decided — the stylesheet and its placing — and its
 * place with the boxes a browser would measure.
 */
describe('PopUpButton list', () => {
  const css = readFileSync('src/css/controls.css', 'utf8')
  // The rule whose selector is [selector] alone, from the start of its line: not a longer one ending in it.
  const rule = (selector: string) => { const at = css.indexOf(`\n${selector} {`); return at < 0 ? '' : css.slice(at, css.indexOf('}', at)) }
  const LONG = [{ value: 'world', label: 'Your world', description: 'Everything you can open' }, { value: 'mine', label: 'Mine' }] as const
  afterEach(() => vi.restoreAllMocks())

  it('is as wide as its widest option, and an option is one line', () => {
    expect(rule('.desk-popup-list')).toMatch(/width: max-content/)
    expect(rule('.desk-popup-list')).toMatch(/max-width: min\(360px, calc\(100vw - 32px\)\)/)
    expect(rule('.desk-popup-list')).toMatch(/position: fixed/)
    expect(rule('.desk-popup-label')).toMatch(/white-space: nowrap/)
    render(<PopUpButton label="Show" size="small" options={LONG} value="mine" onChange={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /Show/ }))
    expect(screen.getByText('Your world').className).toBe('desk-popup-label')
  })

  type Box = { left: number; right: number; top?: number; bottom?: number }
  /** Opens the list in a window 300 wide and 400 tall, with the button and the list measured as given. */
  function measured(button: Box, list: Box, dir?: 'rtl') {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const box: Box = this.matches('[data-desk-window]') ? { left: 0, right: 300, top: 0, bottom: 400 } : this.matches('.desk-popup-list') ? list : this.matches('.desk-popup-button') ? button : { left: 0, right: 0 }
      const [top, bottom] = [box.top ?? 0, box.bottom ?? 0]
      return { ...box, top, bottom, width: box.right - box.left, height: bottom - top, x: box.left, y: top, toJSON: () => ({}) } as DOMRect
    })
    render(<div data-desk-window="w" dir={dir}><PopUpButton label="Show" options={LONG} value="mine" onChange={() => {}} /></div>)
    fireEvent.click(screen.getByRole('button', { name: /Show/ }))
    return screen.getByRole('listbox')
  }
  const BUTTON = { left: 100, right: 180, top: 40, bottom: 64 }

  it('hangs below its button, at its start, at least as wide as it', () => {
    const list = measured(BUTTON, { left: 0, right: 120, top: 0, bottom: 100 })
    expect([list.style.left, list.style.top, list.style.minWidth]).toEqual(['100px', '68px', '80px'])
    expect(list.dataset.side).toBe('below')
  })

  it('moves left to stay inside its window, never past its left edge', () => {
    expect(measured(BUTTON, { left: 0, right: 220 }).style.left).toBe('72px')
    cleanup()
    expect(measured(BUTTON, { left: 0, right: 400 }).style.left).toBe('8px')
  })

  it('opens above its button where there is room above and none below', () => {
    const list = measured({ left: 100, right: 180, top: 320, bottom: 344 }, { left: 0, right: 120, top: 0, bottom: 100 })
    expect(list.dataset.side).toBe('above')
    expect(list.style.top).toBe('216px')
  })

  it('in a right-to-left layout, starts at its button’s right edge and reads right to left', () => {
    const list = measured(BUTTON, { left: 0, right: 120, top: 0, bottom: 100 }, 'rtl')
    expect(list.style.left).toBe('60px')
    expect(list.dir).toBe('rtl')
  })
})

/*
 * In a sheet, the list is drawn in the body, beside its button, not inside the sheet's body, which scrolls and so cut a
 * long list off at its foot (desk#529). jsdom can't measure the clipping; where the list is drawn is its cause.
 */
describe('PopUpButton in a Sheet (desk#529)', () => {
  const OPTIONS = [{ value: 'road', label: 'Road' }, { value: 'gravel', label: 'Gravel' }, { value: 'mtb', label: 'MTB' }] as const

  function InSheet({ onDismiss = () => {} }: { readonly onDismiss?: () => void }) {
    const [value, setValue] = useState<(typeof OPTIONS)[number]['value']>('road')
    return (
      <Sheet open title="New ride" onDismiss={onDismiss}>
        <PopUpButton label="Bike" options={OPTIONS} value={value} onChange={setValue} />
      </Sheet>
    )
  }

  it('draws its open list outside the sheet’s scrolling body', async () => {
    const user = userEvent.setup()
    render(<InSheet />)
    await user.click(screen.getByRole('button', { name: /Bike/ }))
    const list = screen.getByRole('listbox', { name: 'Bike' })
    expect(list.closest('.desk-sheet-body')).toBeNull()
    expect(list.closest('.desk-sheet')).toBeNull()
  })

  it('keeps its keys: the arrows, type-to-select and Return choose, and the focus goes back to the button', async () => {
    const user = userEvent.setup()
    render(<InSheet />)
    const button = screen.getByRole('button', { name: /Bike/ })
    button.focus()
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(screen.getByRole('listbox'))
    await user.keyboard('{ArrowDown}{Enter}')
    expect(button.textContent).toContain('Gravel')
    expect(document.activeElement).toBe(button)
    await user.keyboard('{Enter}')
    await user.keyboard('m{Enter}')
    expect(button.textContent).toContain('MTB')
  })

  it('Tab closes it and gives the focus back to its button, which the sheet’s focus trap leaves alone', async () => {
    const user = userEvent.setup()
    render(<InSheet />)
    const button = screen.getByRole('button', { name: /Bike/ })
    await user.click(button)
    await user.keyboard('{Tab}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(document.activeElement).toBe(button)
  })

  it('is not made inert by a desk-level sheet, which holds the rest of the page', async () => {
    const user = userEvent.setup()
    render(<><button type="button">Behind</button><InSheet /></>)
    expect(screen.getByText('Behind').closest('[inert]')).not.toBeNull()
    await user.click(screen.getByRole('button', { name: /Bike/ }))
    const list = screen.getByRole('listbox')
    expect(list.closest('[inert]')).toBeNull()
    await user.click(within(list).getByRole('option', { name: 'MTB' }))
    expect(screen.getByRole('button', { name: /Bike/ }).textContent).toContain('MTB')
  })

  it('a press on the list is not outside it; a press outside closes it and leaves the sheet', async () => {
    const user = userEvent.setup()
    const dismissed = vi.fn()
    render(<InSheet onDismiss={dismissed} />)
    await user.click(screen.getByRole('button', { name: /Bike/ }))
    fireEvent.pointerDown(screen.getByRole('listbox'))
    expect(screen.getByRole('listbox')).toBeTruthy()
    fireEvent.pointerDown(screen.getByRole('heading', { name: 'New ride' }))
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(dismissed).not.toHaveBeenCalled()
  })
})

describe('PopUpButton in a Popover (desk#529)', () => {
  function InPopover({ onOpenChange }: { readonly onOpenChange: (open: boolean) => void }) {
    const [open, setOpen] = useState(true)
    const [bike, setBike] = useState<'road' | 'mtb'>('road')
    return (
      <Popover open={open} onOpenChange={next => { onOpenChange(next); setOpen(next) }} label="Filter" trigger={props => <button type="button" {...props}>Filter</button>}>
        <PopUpButton label="Bike" options={[{ value: 'road', label: 'Road' }, { value: 'mtb', label: 'MTB' }]} value={bike} onChange={setBike} />
      </Popover>
    )
  }

  it('draws its list outside the popover, and a press or a choice in it keeps the popover open', async () => {
    const user = userEvent.setup()
    const changed = vi.fn()
    render(<InPopover onOpenChange={changed} />)
    await user.click(screen.getByRole('button', { name: /Bike/ }))
    const list = screen.getByRole('listbox')
    expect(list.closest('.desk-popover')).toBeNull()
    await user.click(within(list).getByRole('option', { name: 'MTB' }))
    expect(changed).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Filter' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Bike/ }).textContent).toContain('MTB')
  })

  it('Escape closes the list alone, then the popover', async () => {
    const user = userEvent.setup()
    const changed = vi.fn()
    render(<InPopover onOpenChange={changed} />)
    await user.click(screen.getByRole('button', { name: /Bike/ }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(changed).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Bike/ }))
    await user.keyboard('{Escape}')
    expect(changed).toHaveBeenCalledWith(false)
  })
})

/*
 * The open list is the topmost layer, as a popover or a context menu is: Escape closes it alone and leaves the focus on its
 * button; the sheet under it, and what was typed there, stay (desk#532).
 */
describe('PopUpButton: Escape in a Sheet (desk#532)', () => {
  function Form() {
    const [open, setOpen] = useState(true)
    const [bike, setBike] = useState<'road' | 'mtb'>('road')
    return (
      <Sheet open={open} title="New ride" onDismiss={() => setOpen(false)}>
        <TextField label="Name" />
        <PopUpButton label="Bike" options={[{ value: 'road', label: 'Road' }, { value: 'mtb', label: 'MTB' }]} value={bike} onChange={setBike} />
      </Sheet>
    )
  }

  it('closes only the list; the sheet and its typed text stay, and a second Escape closes the sheet', async () => {
    const user = userEvent.setup()
    render(<Form />)
    await user.click(screen.getByRole('textbox', { name: 'Name' }))
    await user.keyboard('Morning loop')
    const button = screen.getByRole('button', { name: /Bike/ })
    await user.click(button)
    expect(screen.getByRole('listbox', { name: 'Bike' })).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(screen.getByRole('dialog', { name: 'New ride' })).toBeTruthy()
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveProperty('value', 'Morning loop')
    expect(document.activeElement).toBe(button)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'New ride' })).toBeNull()
  })
})

/*
 * Drawn in the body, the list no longer moves or hides with its window: a window moved, zoomed or arranged from the
 * keyboard or the host's menus fires no scroll or resize, and a minimized one stays mounted (desk#529).
 */
describe('PopUpButton in a window that moves or is minimized (desk#529)', () => {
  afterEach(() => vi.restoreAllMocks())
  const OPTIONS = [{ value: 'road', label: 'Road' }, { value: 'mtb', label: 'MTB' }] as const

  function mount() {
    const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    render(
      <DeskProvider desk={desk}>
        <Desktop title={id => id} renderWindow={() => <PopUpButton label="Bike" options={OPTIONS} value="road" onChange={() => {}} />} />
      </DeskProvider>,
    )
    act(() => {
      desk.open('rides')
      desk.float('rides', { x: 100, y: 100, width: 400, height: 300 })
    })
    return desk
  }

  it('follows its button as its window moves', async () => {
    // The button measured where its window is: the window's inline left and top, as a browser would lay it out.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const frame = this.closest<HTMLElement>('[data-desk-window]')
      const [x, y] = [parseFloat(frame?.style.left ?? '') || 0, parseFloat(frame?.style.top ?? '') || 0]
      const box = this.matches('[data-desk-window]') ? { left: x, top: y, right: x + 400, bottom: y + 300 } : this.matches('.desk-popup-button') ? { left: x + 20, top: y + 40, right: x + 120, bottom: y + 64 } : { left: 0, top: 0, right: 0, bottom: 0 }
      return { ...box, width: box.right - box.left, height: box.bottom - box.top, x: box.left, y: box.top, toJSON: () => ({}) } as DOMRect
    })
    const desk = mount()
    fireEvent.click(screen.getByRole('button', { name: /Bike/ }))
    expect(screen.getByRole('listbox').style.left).toBe('120px')
    await act(async () => desk.float('rides', { x: 300, y: 100, width: 400, height: 300 }))
    expect(screen.getByRole('listbox').style.left).toBe('320px')
  })

  it('closes as its window is minimized, rather than staying on the desk without it', async () => {
    const desk = mount()
    fireEvent.click(screen.getByRole('button', { name: /Bike/ }))
    expect(screen.getByRole('listbox')).toBeTruthy()
    await act(async () => desk.minimize('rides'))
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('goes from the body with its button', () => {
    const desk = mount()
    fireEvent.click(screen.getByRole('button', { name: /Bike/ }))
    act(() => desk.close('rides'))
    expect(document.querySelector('.desk-popup-list')).toBeNull()
  })
})

/*
 * Where a browser would lay a control out in nested windows: each frame's inline left and top, added up from the
 * outermost frame in, and the button 20 in and 40 down from its window's corner.
 */
function measureByFrames() {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    let [x, y] = [0, 0]
    for (let frame = this.closest<HTMLElement>('[data-desk-window]'); frame; frame = frame.parentElement?.closest<HTMLElement>('[data-desk-window]') ?? null) {
      x += parseFloat(frame.style.left) || 0
      y += parseFloat(frame.style.top) || 0
    }
    const box = this.matches('[data-desk-window]') ? { left: x, top: y, right: x + 400, bottom: y + 300 } : this.matches('.desk-popup-button') ? { left: x + 20, top: y + 40, right: x + 120, bottom: y + 64 } : { left: 0, top: 0, right: 0, bottom: 0 }
    return { ...box, width: box.right - box.left, height: box.bottom - box.top, x: box.left, y: box.top, toJSON: () => ({}) } as DOMRect
  })
}

// Desks nest: a desk drawn in another's window. Its window moves with the outer one, and the list with both (desk#529).
describe('PopUpButton in a window of a desk inside another desk’s window (desk#529)', () => {
  afterEach(() => vi.restoreAllMocks())
  const OPTIONS = [{ value: 'road', label: 'Road' }, { value: 'mtb', label: 'MTB' }] as const

  it('follows its button as the outer window moves, though its own window’s frame doesn’t change', async () => {
    measureByFrames()
    const outer = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    const inner = createDesk({ stage: () => ({ width: 400, height: 300 }) })
    render(
      <DeskProvider desk={outer}>
        <Desktop title={id => id} renderWindow={() => (
          <DeskProvider desk={inner}>
            <Desktop title={id => id} renderWindow={() => <PopUpButton label="Bike" options={OPTIONS} value="road" onChange={() => {}} />} />
          </DeskProvider>
        )} />
      </DeskProvider>,
    )
    act(() => {
      outer.open('garage')
      outer.float('garage', { x: 100, y: 100, width: 400, height: 300 })
      inner.open('rides')
      inner.float('rides', { x: 10, y: 10, width: 300, height: 200 })
    })
    fireEvent.click(screen.getByRole('button', { name: /Bike/ }))
    expect(screen.getByRole('listbox').style.left).toBe('130px')
    await act(async () => outer.float('garage', { x: 300, y: 100, width: 400, height: 300 }))
    expect(screen.getByRole('listbox').style.left).toBe('330px')
  })

  it('closes as the outer window is minimized', async () => {
    const outer = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    const inner = createDesk({ stage: () => ({ width: 400, height: 300 }) })
    render(
      <DeskProvider desk={outer}>
        <Desktop title={id => id} renderWindow={() => (
          <DeskProvider desk={inner}>
            <Desktop title={id => id} renderWindow={() => <PopUpButton label="Bike" options={OPTIONS} value="road" onChange={() => {}} />} />
          </DeskProvider>
        )} />
      </DeskProvider>,
    )
    act(() => {
      outer.open('garage')
      inner.open('rides')
    })
    fireEvent.click(screen.getByRole('button', { name: /Bike/ }))
    expect(screen.getByRole('listbox')).toBeTruthy()
    await act(async () => outer.minimize('garage'))
    expect(screen.queryByRole('listbox')).toBeNull()
  })
})

/*
 * The list is drawn above every window (it is in the body), so another window brought to the front with it open would sit
 * under it. It closes as its window stops being the key window, as a menu closes on a key that isn't its own (desk#529).
 */
describe('PopUpButton when another window comes to the front (desk#529)', () => {
  const OPTIONS = [{ value: 'road', label: 'Road' }, { value: 'mtb', label: 'MTB' }] as const

  function mount() {
    const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    render(
      <DeskProvider desk={desk}>
        <Desktop title={id => id} renderWindow={id => (id === 'rides' ? <PopUpButton label="Bike" options={OPTIONS} value="road" onChange={() => {}} /> : <p>Notes</p>)} />
      </DeskProvider>,
    )
    act(() => {
      desk.open('notes')
      desk.open('rides')
    })
    fireEvent.click(screen.getByRole('button', { name: /Bike/ }))
    expect(screen.getByRole('listbox')).toBeTruthy()
    return desk
  }

  it('closes as another window is focused, and leaves the focus in that window', async () => {
    const desk = mount()
    await act(async () => desk.focus('notes'))
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(screen.getByText('Notes').closest('[data-desk-window]')?.contains(document.activeElement)).toBe(true)
  })

  it('closes as the next window is brought forward by its command, sent with the focus in the list', async () => {
    const desk = mount()
    expect(document.activeElement).toBe(screen.getByRole('listbox'))
    await act(async () => void perform(desk, DeskCommands.nextWindow))
    expect(focusedId(desk.getState())).toBe('notes')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('stays open in a window that stays in front as another opens behind it, nor when it is focused again', async () => {
    const desk = mount()
    await act(async () => desk.focus('rides'))
    expect(screen.getByRole('listbox')).toBeTruthy()
  })
})

// Its window reads the desk, and gives it new options and a new onChange each render: it renders again in the commit that
// minimizes the window or moves the focus, so the list still closes however that commit runs its effects (desk#529).
describe('PopUpButton in a window that reads the desk (desk#529)', () => {
  function Rides() {
    const state = useDeskState()
    return <PopUpButton label="Bike" options={[{ value: 'road', label: `Road (${focusedId(state) ?? 'none'})` }, { value: 'mtb', label: 'MTB' }]} value="road" onChange={() => {}} />
  }
  function mount() {
    const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    render(
      <DeskProvider desk={desk}>
        <Desktop title={id => id} renderWindow={id => (id === 'rides' ? <Rides /> : <p>Notes</p>)} />
      </DeskProvider>,
    )
    act(() => {
      desk.open('notes')
      desk.open('rides')
    })
    fireEvent.click(screen.getByRole('button', { name: /Bike/ }))
    expect(screen.getByRole('listbox')).toBeTruthy()
    return desk
  }

  it('closes as its window is minimized', async () => {
    const desk = mount()
    await act(async () => desk.minimize('rides'))
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('closes as another window comes to the front', async () => {
    const desk = mount()
    await act(async () => desk.focus('notes'))
    expect(screen.queryByRole('listbox')).toBeNull()
  })
})

// A desk-level sheet opened over an open list (from a timer, say) holds the list inert, but the list, above every window,
// would still be drawn over its scrim: it closes (desk#529).
describe('PopUpButton under a desk-level sheet that opens over it (desk#529)', () => {
  it('closes as the sheet opens', async () => {
    const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    let ask = () => {}
    function Later() {
      const [open, setOpen] = useState(false)
      ask = () => setOpen(true)
      return <Sheet open={open} title="Update ready" onDismiss={() => setOpen(false)}><p>Restart to update.</p></Sheet>
    }
    render(
      <DeskProvider desk={desk}>
        <Desktop title={id => id} renderWindow={() => <PopUpButton label="Bike" options={[{ value: 'road', label: 'Road' }]} value="road" onChange={() => {}} />} />
        <Later />
      </DeskProvider>,
    )
    act(() => desk.open('rides'))
    fireEvent.click(screen.getByRole('button', { name: /Bike/ }))
    expect(screen.getByRole('listbox')).toBeTruthy()
    await act(async () => ask())
    expect(screen.getByRole('dialog', { name: 'Update ready' })).toBeTruthy()
    expect(screen.queryByRole('listbox')).toBeNull()
  })
})

// The focus in the list, drawn in the body, is outside its window: a command sent then still reaches that window (desk#529).
describe('Commands with the focus in a PopUpButton’s list (desk#529)', () => {
  it('Close Window closes the window the list belongs to', async () => {
    const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    const where: string[] = []
    function Rides() {
      useCommand('test.where', () => void where.push('rides'))
      return <PopUpButton label="Bike" options={[{ value: 'road', label: 'Road' }]} value="road" onChange={() => {}} />
    }
    render(
      <DeskProvider desk={desk}>
        <Desktop title={id => id} renderWindow={id => (id === 'rides' ? <Rides /> : <p>Notes</p>)} />
      </DeskProvider>,
    )
    act(() => {
      desk.open('notes')
      desk.open('rides')
    })
    fireEvent.click(screen.getByRole('button', { name: /Bike/ }))
    expect(document.activeElement).toBe(screen.getByRole('listbox'))
    expect(perform(desk, 'test.where')).toBe(true)
    expect(where).toEqual(['rides'])
    await act(async () => void perform(desk, DeskCommands.closeWindow))
    expect(desk.getState().windows.map(w => w.id)).toEqual(['notes'])
  })

  it('so does its shortcut, pressed in the list', async () => {
    const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    render(
      <DeskProvider desk={desk}>
        <Desktop title={id => id} renderWindow={id => (id === 'rides' ? <PopUpButton label="Bike" options={[{ value: 'road', label: 'Road' }]} value="road" onChange={() => {}} /> : <p>Notes</p>)} />
      </DeskProvider>,
    )
    act(() => {
      desk.open('notes')
      desk.open('rides')
    })
    const unbind = bindShortcuts(desk, { 'mod+w': DeskCommands.closeWindow }, { apple: true })
    try {
      fireEvent.click(screen.getByRole('button', { name: /Bike/ }))
      await act(async () => void fireEvent.keyDown(screen.getByRole('listbox'), { key: 'w', metaKey: true }))
      expect(desk.getState().windows.map(w => w.id)).toEqual(['notes'])
    } finally {
      unbind()
    }
  })
})

describe('Sidebar', () => {
  const SECTIONS = [
    { id: 'garage', label: 'Garage', items: [{ id: 'bikes', label: 'Bikes' }, { id: 'parts', label: 'Parts', badge: 2 }] },
    { id: 'plan', label: 'Plan', items: [{ id: 'routes', label: 'Routes' }, { id: 'old', label: 'Archive', disabled: true }] },
  ]

  function Harness() {
    const [value, setValue] = useState('bikes')
    return <Sidebar label="Places" sections={SECTIONS} value={value} onChange={setValue} />
  }

  it('marks where you are', () => {
    render(<Harness />)
    const nav = screen.getByRole('navigation', { name: 'Places' })
    expect(within(nav).getByRole('button', { name: 'Bikes' }).getAttribute('aria-current')).toBe('page')
    expect(within(nav).getByText('Garage')).toBeTruthy()
  })

  it('moves with the arrow keys, skipping what cannot be chosen, and wraps', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    screen.getByRole('button', { name: 'Bikes' }).focus()
    await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('button', { name: /Parts/ }).getAttribute('aria-current')).toBe('page')
    await user.keyboard('{ArrowDown}{ArrowDown}')
    expect(screen.getByRole('button', { name: 'Bikes' }).getAttribute('aria-current')).toBe('page')
  })

  it('is one tab stop', () => {
    render(<Harness />)
    const buttons = within(screen.getByRole('navigation')).getAllByRole('button')
    expect(buttons.filter(b => b.tabIndex === 0)).toHaveLength(1)
  })
})
