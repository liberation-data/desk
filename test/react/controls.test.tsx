// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Button, ChoiceGroup, RadioGroup, SegmentedControl, TextField, Toggle } from '../../src/react/index.js'
import { inMedia, parse } from '../stylesheet.js'

afterEach(cleanup)

describe('Button', () => {
  it('is a button that does not submit unless asked', () => {
    render(<Button>Save ride</Button>)
    expect(screen.getByRole('button', { name: 'Save ride' }).getAttribute('type')).toBe('button')
  })

  it('marks the one action a view leads with', () => {
    render(<Button intent="default">Save ride</Button>)
    expect(screen.getByRole('button').dataset.intent).toBe('default')
  })

  it('marks a tinted secondary action, in either size and with an icon (#610)', () => {
    render(<><Button intent="tinted" size="small" icon={<svg />}>Share ride</Button><Button intent="tinted" icon={<svg />} aria-label="Add a bike" /></>)
    const [small, iconOnly] = screen.getAllByRole('button')
    expect([small!.dataset.intent, small!.dataset.size]).toEqual(['tinted', 'small'])
    expect(small!.querySelector('.desk-button-icon')).toBeTruthy()
    expect(iconOnly!.dataset.intent).toBe('tinted')
    expect(iconOnly!.hasAttribute('data-icon-only')).toBe(true)
  })

  it('does not act while disabled', () => {
    const onClick = vi.fn()
    render(<Button disabled onClick={onClick}>Delete</Button>)
    fireEvent.click(screen.getByRole('button'))
    expect(onClick).not.toHaveBeenCalled()
  })

  it('keeps an icon out of the accessible name', () => {
    render(<Button icon={<svg />} aria-label="Close">{null}</Button>)
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy()
  })
})

describe('SegmentedControl', () => {
  const OPTIONS = [
    { value: 'all', label: 'All' },
    { value: 'road', label: 'Road' },
    { value: 'gravel', label: 'Gravel', disabled: true },
    { value: 'mtb', label: 'MTB' },
  ] as const

  function Harness() {
    const [value, setValue] = useState<(typeof OPTIONS)[number]['value']>('all')
    return <SegmentedControl label="Filter by bike" options={OPTIONS} value={value} onChange={setValue} />
  }

  it('is a radio group with one checked option', () => {
    render(<Harness />)
    expect(screen.getByRole('radiogroup', { name: 'Filter by bike' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'All' }).getAttribute('aria-checked')).toBe('true')
  })

  it('sizes options to their labels unless asked to fill the row', () => {
    // jsdom lays nothing out, so the WIDTH is the stylesheet's business and only the attribute it
    // keys on can be asserted here. What matters is that the default did not change: a control in
    // a toolbar still sizes to its labels.
    render(<Harness />)
    expect(screen.getByRole('radiogroup').getAttribute('data-width')).toBe('fit')
  })

  it('fills the row when the control heads the thing it governs', () => {
    render(<SegmentedControl label="How this key connects" width="fill" value="direct" onChange={() => {}}
      options={[{ value: 'direct', label: 'Direct' }, { value: 'via', label: 'Via an endpoint' }]} />)
    expect(screen.getByRole('radiogroup').getAttribute('data-width')).toBe('fill')
  })

  it('disables every option when the whole control is disabled, so a click chooses nothing', () => {
    const onChange = vi.fn()
    render(<SegmentedControl label="Filter by bike" options={OPTIONS} value="all" onChange={onChange} disabled />)
    expect(screen.getAllByRole('radio').every(radio => (radio as HTMLButtonElement).disabled)).toBe(true)
    fireEvent.click(screen.getByRole('radio', { name: 'Road' }))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('selects on click', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('radio', { name: 'Road' }))
    expect(screen.getByRole('radio', { name: 'Road' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('radio', { name: 'All' }).getAttribute('aria-checked')).toBe('false')
  })

  it('goes to the first and last option that can be chosen on Home and End (#202)', () => {
    const disabledEnds = [{ value: 'x', label: 'X', disabled: true }, ...OPTIONS, { value: 'z', label: 'Z', disabled: true }] as const
    function Ends() {
      const [value, setValue] = useState<(typeof disabledEnds)[number]['value']>('road')
      return <SegmentedControl label="Filter by bike" options={disabledEnds} value={value} onChange={setValue} />
    }
    render(<Ends />)
    const road = screen.getByRole('radio', { name: 'Road' })
    road.focus()
    fireEvent.keyDown(road, { key: 'End' })
    expect(screen.getByRole('radio', { name: 'MTB' }).getAttribute('aria-checked')).toBe('true')
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'MTB' }))
    const home = fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Home' })
    expect(screen.getByRole('radio', { name: 'All' }).getAttribute('aria-checked')).toBe('true')
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'All' }))
    // Taken from the page: Home and End scroll nothing else.
    expect(home).toBe(false)
  })

  it('says an accessible label for an option whose visible label is shorthand (#202)', () => {
    render(
      <SegmentedControl label="Filter models" value="chat" onChange={() => {}}
        options={[{ value: 'all', label: 'All (9)', accessibleLabel: 'All, 9 matches' }, { value: 'chat', label: 'Chat (6)', accessibleLabel: 'Chat, 6 matches' }, { value: 'embed', label: 'Embed' }]} />,
    )
    const chat = screen.getByRole('radio', { name: 'Chat, 6 matches' })
    expect(chat.textContent).toBe('Chat (6)')
    expect(chat.getAttribute('aria-checked')).toBe('true')
    // Without one, the label is the name.
    expect(screen.getByRole('radio', { name: 'Embed' }).hasAttribute('aria-label')).toBe(false)
  })

  it('takes more than five options, and scrolls only its own row to keep the selection in view (#202)', () => {
    const many = ['all', 'chat', 'embed', 'rerank', 'vision', 'audio', 'code', 'tools'].map(value => ({ value, label: value }))
    function Many() {
      const [value, setValue] = useState('all')
      return <SegmentedControl label="Filter models" options={many} value={value} onChange={setValue} />
    }
    render(<Many />)
    expect(screen.getAllByRole('radio')).toHaveLength(8)
    const track = screen.getByRole('radiogroup')
    // jsdom lays nothing out: give the track a width and each option a place, as a browser would.
    Object.defineProperty(track, 'clientWidth', { value: 200, configurable: true })
    Object.defineProperty(track, 'scrollWidth', { value: 800, configurable: true })
    screen.getAllByRole('radio').forEach((radio, i) => {
      Object.defineProperty(radio, 'offsetLeft', { value: i * 100, configurable: true })
      Object.defineProperty(radio, 'offsetWidth', { value: 100, configurable: true })
    })
    fireEvent.click(screen.getByRole('radio', { name: 'tools' }))
    expect(track.scrollLeft).toBe(600)
    fireEvent.click(screen.getByRole('radio', { name: 'chat' }))
    expect(track.scrollLeft).toBe(100)
    // Already in view: left where it is.
    fireEvent.click(screen.getByRole('radio', { name: 'embed' }))
    expect(track.scrollLeft).toBe(100)
    // Only the row's own scroll moved: the page's stayed put.
    expect(document.scrollingElement?.scrollLeft ?? 0).toBe(0)
  })

  it('scrolls the track\'s inset into view with an end option, so its thumb is not cut at the edge (#202)', () => {
    const many = ['all', 'chat', 'embed', 'rerank', 'vision', 'audio', 'code', 'tools'].map(value => ({ value, label: value }))
    function Many() {
      const [value, setValue] = useState('all')
      return <SegmentedControl label="Filter models" options={many} value={value} onChange={setValue} />
    }
    render(<Many />)
    const track = screen.getByRole('radiogroup')
    // The stylesheet's 2px inset, and options laid out inside it, as a browser would.
    track.style.padding = '2px'
    Object.defineProperty(track, 'clientWidth', { value: 200, configurable: true })
    Object.defineProperty(track, 'scrollWidth', { value: 804, configurable: true })
    screen.getAllByRole('radio').forEach((radio, i) => {
      Object.defineProperty(radio, 'offsetLeft', { value: 2 + i * 100, configurable: true })
      Object.defineProperty(radio, 'offsetWidth', { value: 100, configurable: true })
    })
    fireEvent.click(screen.getByRole('radio', { name: 'tools' }))
    expect(track.scrollLeft).toBe(604)
    fireEvent.click(screen.getByRole('radio', { name: 'all' }))
    expect(track.scrollLeft).toBe(0)
  })

  it('leaves a row the person scrolled where it is when it renders again with the same selection (#202)', () => {
    const many = ['all', 'chat', 'embed', 'rerank', 'vision', 'audio', 'code', 'tools'].map(value => ({ value, label: value }))
    const { rerender } = render(<SegmentedControl label="Filter models" options={many} value="all" onChange={() => {}} />)
    const track = screen.getByRole('radiogroup')
    Object.defineProperty(track, 'clientWidth', { value: 200, configurable: true })
    Object.defineProperty(track, 'scrollWidth', { value: 800, configurable: true })
    screen.getAllByRole('radio').forEach((radio, i) => {
      Object.defineProperty(radio, 'offsetLeft', { value: i * 100, configurable: true })
      Object.defineProperty(radio, 'offsetWidth', { value: 100, configurable: true })
    })
    track.scrollLeft = 500
    // A count in a label changing, say: the same selection, so the row is not pulled back to it.
    rerender(<SegmentedControl label="Filter models" options={many.map(o => ({ ...o, label: `${o.label} (1)` }))} value="all" onChange={() => {}} />)
    expect(track.scrollLeft).toBe(500)
  })

  it('keeps the selection in view when the track narrows (#202)', () => {
    let resized = () => {}
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resized = callback }
      observe() {}
      disconnect() {}
    })
    try {
      const many = ['all', 'chat', 'embed', 'rerank', 'vision', 'audio', 'code', 'tools'].map(value => ({ value, label: value }))
      render(<SegmentedControl label="Filter models" options={many} value="tools" onChange={() => {}} />)
      const track = screen.getByRole('radiogroup')
      Object.defineProperty(track, 'clientWidth', { value: 200, configurable: true })
      Object.defineProperty(track, 'scrollWidth', { value: 800, configurable: true })
      screen.getAllByRole('radio').forEach((radio, i) => {
        Object.defineProperty(radio, 'offsetLeft', { value: i * 100, configurable: true })
        Object.defineProperty(radio, 'offsetWidth', { value: 100, configurable: true })
      })
      resized()
      expect(track.scrollLeft).toBe(600)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('does nothing on Home and End with no option that can be chosen, leaving the keys to the page (#202)', () => {
    const onChange = vi.fn()
    render(<SegmentedControl label="Filter by bike" value="all" onChange={onChange}
      options={[{ value: 'all', label: 'All', disabled: true }, { value: 'road', label: 'Road', disabled: true }]} />)
    const all = screen.getByRole('radio', { name: 'All' })
    expect(fireEvent.keyDown(all, { key: 'Home' })).toBe(true)
    expect(fireEvent.keyDown(all, { key: 'End' })).toBe(true)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('scrolls only a track whose options don\'t fit, so one that fits is drawn as before (#202)', () => {
    const rules = parse([{ part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') }])
    // A scroller clips the thumb's shadow and an outside ring: no overflow rule on the plain track.
    expect(rules.filter(rule => rule.selectors.includes('.desk-segmented')).some(rule => rule.decls.has('overflow-x') || rule.decls.has('overflow'))).toBe(false)
    expect(rules.find(rule => rule.selectors.includes('.desk-segmented[data-overflow]'))?.decls.get('overflow-x')).toBe('auto')
    // The ring goes inside only where the track scrolls; elsewhere it keeps the shared outside offset.
    expect(rules.filter(rule => rule.selectors.includes('.desk-segment:focus-visible')).every(rule => parseFloat(rule.decls.get('outline-offset') ?? '0') >= 0)).toBe(true)
    const inside = rules.filter(rule => rule.selectors.includes('.desk-segmented[data-overflow] .desk-segment:focus-visible') && rule.decls.has('outline-offset'))
    expect(parseFloat(inside[0]!.decls.get('outline-offset')!)).toBeLessThan(0)
  })

  it('keeps a focused option\'s ring apart from the thumb\'s in forced colours, in a track that scrolls (#202)', () => {
    const rules = parse([{ part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') }])
    const offset = (selector: string) => rules.filter(rule => rule.selectors.includes(selector) && inMedia(rule, 'forced-colors') && rule.decls.has('outline-offset')).at(-1)?.decls.get('outline-offset')
    // The thumb's 2px ring fills the option's outer 2px: the focus ring goes within it, or it covers it exactly.
    expect(parseFloat(offset('.desk-segmented[data-overflow] .desk-segment:focus-visible') ?? '0')).toBeLessThanOrEqual(parseFloat(offset('.desk-segment-thumb') ?? '0') - 2)
  })

  it('marks the track data-overflow on the render that adds options it can\'t fit, without a resize (#202)', () => {
    const many = ['all', 'chat', 'embed', 'rerank', 'vision', 'audio', 'code', 'tools'].map(value => ({ value, label: value }))
    const widths = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('role') === 'radiogroup' ? this.querySelectorAll('[role="radio"]').length * 100 : 0
    })
    const client = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400)
    try {
      const { rerender } = render(<SegmentedControl label="Filter models" options={many.slice(0, 3)} value="all" onChange={() => {}} />)
      const track = screen.getByRole('radiogroup')
      expect(track.hasAttribute('data-overflow')).toBe(false)
      rerender(<SegmentedControl label="Filter models" options={many} value="all" onChange={() => {}} />)
      expect(track.hasAttribute('data-overflow')).toBe(true)
    } finally {
      widths.mockRestore()
      client.mockRestore()
    }
  })

  it('marks the track data-overflow only while its options don\'t fit, as it is resized (#202)', () => {
    let resized = () => {}
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resized = callback }
      observe() {}
      disconnect() {}
    })
    try {
      render(<Harness />)
      const track = screen.getByRole('radiogroup')
      // jsdom lays nothing out: 0 fits in 0.
      expect(track.hasAttribute('data-overflow')).toBe(false)
      Object.defineProperty(track, 'clientWidth', { value: 200, configurable: true })
      Object.defineProperty(track, 'scrollWidth', { value: 320, configurable: true })
      resized()
      expect(track.hasAttribute('data-overflow')).toBe(true)
      Object.defineProperty(track, 'clientWidth', { value: 400, configurable: true })
      resized()
      expect(track.hasAttribute('data-overflow')).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('fits a track that scrolls, its inset included, within the width it is given (#202)', () => {
    const rules = parse([{ part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') }])
    // max-width: 100% (and fill's width: 100%) on a content box would put the 2px inset outside it.
    expect(rules.filter(rule => rule.selectors.includes('.desk-segmented')).map(rule => rule.decls.get('box-sizing'))).toContain('border-box')
  })

  it('is as wide as its options under a field\'s label, not a track stretched across the row (#306)', () => {
    const rules = parse([{ part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') }])
    // .desk-field is a column that stretches its children: a fit track would draw empty past its last option.
    expect(rules.find(rule => rule.selectors.includes('.desk-field > .desk-segmented'))?.decls.get('align-self')).toBe('start')
  })

  it('lets options that fill the row scroll, not squeeze their labels into each other (#202)', () => {
    const rules = parse([{ part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') }])
    const fill = rules.filter(rule => rule.selectors.includes('.desk-segmented[data-width="fill"] .desk-segment'))
    expect(fill.map(rule => rule.decls.get('min-width')).filter(Boolean)).not.toContain('0')
  })

  it('is one tab stop, and arrow keys move the selection past disabled options', () => {
    render(<Harness />)
    const radios = screen.getAllByRole('radio')
    expect(radios.filter(r => r.tabIndex === 0)).toHaveLength(1)
    radios[0]?.focus()
    fireEvent.keyDown(radios[0] as HTMLElement, { key: 'ArrowRight' })
    expect(screen.getByRole('radio', { name: 'Road' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowRight' })
    expect(screen.getByRole('radio', { name: 'MTB' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowRight' })
    expect(screen.getByRole('radio', { name: 'All' }).getAttribute('aria-checked')).toBe('true')
  })

  it('keeps a tab stop when nothing usable is chosen: the first option that can be', () => {
    render(<SegmentedControl label="Filter by bike" options={OPTIONS} value={'tandem' as 'all'} onChange={() => {}} />)
    expect(screen.getAllByRole('radio').filter(radio => radio.tabIndex === 0).map(radio => radio.textContent)).toEqual(['All'])
    cleanup()
    render(<SegmentedControl label="Filter by bike" options={OPTIONS} value="gravel" onChange={() => {}} />)
    expect(screen.getAllByRole('radio').filter(radio => radio.tabIndex === 0).map(radio => radio.textContent)).toEqual(['All'])
  })

  it('with nothing usable chosen, moves on from its one tab stop: left goes round to the last, right to the next', () => {
    const onChange = vi.fn()
    render(<SegmentedControl label="Filter by bike" options={OPTIONS} value="gravel" onChange={onChange} />)
    const all = screen.getByRole('radio', { name: 'All' })
    fireEvent.keyDown(all, { key: 'ArrowLeft' })
    expect(onChange).toHaveBeenLastCalledWith('mtb')
    fireEvent.keyDown(all, { key: 'ArrowRight' })
    expect(onChange).toHaveBeenLastCalledWith('road')
  })

  // The options lie along the line (desk#601): in right to left the next one is to the left.
  it('moves to the next option on Left where it reads right to left; Up, Down, Home and End unchanged', () => {
    const onChange = vi.fn()
    render(<div dir="rtl"><SegmentedControl label="Filter by bike" options={OPTIONS} value="road" onChange={onChange} /></div>)
    const road = screen.getByRole('radio', { name: 'Road' })
    fireEvent.keyDown(road, { key: 'ArrowLeft' })
    expect(onChange).toHaveBeenLastCalledWith('mtb')
    fireEvent.keyDown(road, { key: 'ArrowRight' })
    expect(onChange).toHaveBeenLastCalledWith('all')
    fireEvent.keyDown(road, { key: 'ArrowDown' })
    expect(onChange).toHaveBeenLastCalledWith('mtb')
    fireEvent.keyDown(road, { key: 'ArrowUp' })
    expect(onChange).toHaveBeenLastCalledWith('all')
    fireEvent.keyDown(road, { key: 'End' })
    expect(onChange).toHaveBeenLastCalledWith('mtb')
    fireEvent.keyDown(road, { key: 'Home' })
    expect(onChange).toHaveBeenLastCalledWith('all')
  })

  it('reads the direction at the control, so a left-to-right one in a right-to-left page moves on with Right', () => {
    const onChange = vi.fn()
    render(<div dir="rtl"><div dir="ltr"><SegmentedControl label="Filter by bike" options={OPTIONS} value="road" onChange={onChange} /></div></div>)
    const road = screen.getByRole('radio', { name: 'Road' })
    fireEvent.keyDown(road, { key: 'ArrowRight' })
    expect(onChange).toHaveBeenLastCalledWith('mtb')
    fireEvent.keyDown(road, { key: 'ArrowLeft' })
    expect(onChange).toHaveBeenLastCalledWith('all')
  })

  it('leaves Alt, ⌘ and Ctrl with the arrows to the browser and the app: Alt+← is Back', () => {
    const onChange = vi.fn()
    render(<SegmentedControl label="Filter by bike" options={OPTIONS} value="all" onChange={onChange} />)
    const all = screen.getByRole('radio', { name: 'All' })
    for (const modifier of ['altKey', 'metaKey', 'ctrlKey'])
      for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End']) expect(fireEvent.keyDown(all, { key, [modifier]: true }), `${modifier} ${key}`).toBe(true)
    expect(onChange).not.toHaveBeenCalled()
  })

  describe('the thumb under the selection', () => {
    // jsdom lays nothing out, so each option is given a box: 60 wide, side by side, 2 down.
    const boxes = () => {
      const at = (el: HTMLElement) => OPTIONS.findIndex(o => o.value === el.dataset.value)
      vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) { return 2 + at(this) * 60 })
      vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockReturnValue(2)
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(60)
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(28)
    }
    const thumb = () => document.querySelector('.desk-segment-thumb') as HTMLElement

    afterEach(() => vi.restoreAllMocks())

    it('is one mark, and not one more option', () => {
      render(<Harness />)
      expect(document.querySelectorAll('.desk-segment-thumb')).toHaveLength(1)
      expect(thumb().getAttribute('aria-hidden')).toBe('true')
      expect(screen.getAllByRole('radio')).toHaveLength(OPTIONS.length)
    })

    it('sits on the selected option, at its size', () => {
      boxes()
      render(<Harness />)
      expect(thumb().style.transform).toBe('translate(2px, 2px)')
      expect(thumb().style.width).toBe('60px')
      expect(thumb().style.height).toBe('28px')
    })

    it('follows the selection', () => {
      boxes()
      render(<Harness />)
      fireEvent.click(screen.getByRole('radio', { name: 'MTB' }))
      expect(thumb().style.transform).toBe('translate(182px, 2px)')
    })

    it('is placed without sliding there, and slides only when the selection changes', () => {
      boxes()
      render(<Harness />)
      expect(thumb().style.transition).toBe('none')
      fireEvent.click(screen.getByRole('radio', { name: 'Road' }))
      expect(thumb().style.transition).toBe('')
    })

    it('is not shown when the value is none of the options', () => {
      render(<SegmentedControl label="Filter by bike" options={OPTIONS} value={'tandem' as 'all'} onChange={() => {}} />)
      expect(thumb().style.opacity).toBe('0')
    })
  })
})

describe('Toggle', () => {
  function Harness() {
    const [on, setOn] = useState(false)
    return <Toggle checked={on} onChange={setOn} label="Service reminders" description="Remind me at 90% wear" />
  }

  it('is a switch labelled by its row, described by its note', () => {
    render(<Harness />)
    const toggle = screen.getByRole('switch', { name: 'Service reminders' })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText('Remind me at 90% wear').id).toBe(toggle.getAttribute('aria-describedby'))
  })

  it('flips on click and from the keyboard', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const toggle = screen.getByRole('switch')
    await user.click(toggle)
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    await user.keyboard('{ }')
    expect(toggle.getAttribute('aria-checked')).toBe('false')
  })

  it('can stand alone with an aria-label', () => {
    render(<Toggle checked onChange={() => {}} aria-label="Kilometres" />)
    expect(screen.getByRole('switch', { name: 'Kilometres' })).toBeTruthy()
  })
})

describe('TextField', () => {
  it('links its label and help text', () => {
    render(<TextField label="Rider name" help="Shown on exported rides" />)
    const input = screen.getByRole('textbox', { name: 'Rider name' })
    expect(screen.getByText('Shown on exported rides').id).toBe(input.getAttribute('aria-describedby'))
  })

  it('marks itself invalid and points at the error', () => {
    render(<TextField label="Wheel size" error="Enter a size in millimetres, like 622" />)
    const input = screen.getByRole('textbox', { name: 'Wheel size' })
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText(/millimetres/).id).toBe(input.getAttribute('aria-describedby'))
  })

  it('shows the error instead of the help text', () => {
    render(<TextField label="Wheel size" help="Usually 622" error="Enter a number" />)
    expect(screen.queryByText('Usually 622')).toBeNull()
  })

  it('keeps a hidden label available to assistive technology', () => {
    render(<TextField label="Search rides" labelHidden placeholder="Search" />)
    expect(screen.getByRole('textbox', { name: 'Search rides' })).toBeTruthy()
  })

  it('types', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<TextField label="Rider name" onChange={onChange} />)
    await user.type(screen.getByRole('textbox'), 'Jordan')
    expect(onChange).toHaveBeenCalledTimes(6)
  })
})

describe('ChoiceGroup', () => {
  function Maps({ onChange = () => {} }: { readonly onChange?: (value: string) => void }) {
    const [value, setValue] = useState<'online' | 'offline' | 'none'>('online')
    return (
      <ChoiceGroup
        label="Map source"
        value={value}
        onChange={next => {
          setValue(next)
          onChange(next)
        }}
        options={[
          { value: 'online', label: 'As you go', description: 'Nothing to download.' },
          { value: 'offline', label: 'On this machine', tag: '~1.1 GB', description: 'Works with no signal.' },
          { value: 'none', label: 'Not now', disabled: true },
        ]}
      />
    )
  }

  it('is a group of radios, one of them chosen, named by its label', () => {
    render(<Maps />)
    const group = screen.getByRole('group', { name: 'Map source' })
    const radios = within(group).getAllByRole('radio')
    expect(radios).toHaveLength(3)
    expect(new Set(radios.map(r => r.getAttribute('name'))).size).toBe(1)
    expect(screen.getByRole('radio', { name: /As you go/ })).toHaveProperty('checked', true)
    expect(screen.getByRole('radio', { name: /On this machine/ }).getAttribute('aria-describedby')).toBeTruthy()
  })

  it('marks the chosen card with a ✓ and draws no radio, the radio still saying it is selected (desk#300)', () => {
    const { container } = render(<Maps />)
    const marks = [...container.querySelectorAll('.desk-choice-mark')]
    expect(marks.map(m => m.textContent)).toEqual(['✓', '', ''])
    expect(marks.every(m => m.getAttribute('aria-hidden') === 'true')).toBe(true)
    // The ✓ follows the choice.
    fireEvent.click(screen.getByText('Works with no signal.'))
    expect([...container.querySelectorAll('.desk-choice-mark')].map(m => m.textContent)).toEqual(['', '✓', ''])
    expect(screen.getByRole('radio', { name: /On this machine/ })).toHaveProperty('checked', true)
    // The ✓ is hidden from assistive technology, so it is no part of the card's name.
    expect(screen.queryByRole('radio', { name: /✓/ })).toBeNull()
  })

  it('puts the ✓ at the end of the card, after its icon and its words, and on a disabled card that is chosen (desk#300)', () => {
    const { container } = render(
      <ChoiceGroup label="Map source" value="none" onChange={() => {}} options={[
        { value: 'online', label: 'As you go', icon: <svg />, tag: '~1.1 GB', description: 'Nothing to download.' },
        { value: 'none', label: 'Not now', disabled: true },
      ]} />,
    )
    const cards = [...container.querySelectorAll('.desk-choice')]
    expect(cards.map(card => card.lastElementChild?.className)).toEqual(['desk-choice-mark', 'desk-choice-mark'])
    expect(cards.map(card => card.lastElementChild?.textContent)).toEqual(['', '✓'])
  })

  it('chooses a card when it is pressed anywhere', () => {
    const onChange = vi.fn()
    render(<Maps onChange={onChange} />)
    fireEvent.click(screen.getByText('Works with no signal.'))
    expect(onChange).toHaveBeenCalledWith('offline')
    expect(screen.getByRole('radio', { name: /On this machine/ })).toHaveProperty('checked', true)
  })

  it('links each card to its description whatever its value holds', () => {
    render(<ChoiceGroup label="Map source" value={null} onChange={() => {}} options={[{ value: 'on this machine', label: 'Offline', description: 'Works with no signal.' }]} />)
    expect(screen.getByRole('radio', { name: /Offline/, description: 'Works with no signal.' })).toBeTruthy()
  })

  it('does not choose a disabled card', () => {
    const onChange = vi.fn()
    render(<Maps onChange={onChange} />)
    fireEvent.click(screen.getByText('Not now'))
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('RadioGroup', () => {
  // Values are any string: one with a space in it must not break the link to its description.
  const OPTIONS = [
    { value: 'road', label: 'Road', description: 'Tarmac only.' },
    { value: 'gravel and dirt', label: 'Gravel', description: 'Anything with a surface.' },
    { value: 'mtb', label: 'Mountain', disabled: true },
  ]

  it('is a named group of radios, each described by its note, that chooses on click, with a disabled one out of reach', () => {
    const onChange = vi.fn()
    render(<RadioGroup label="Surface" labelHidden options={OPTIONS} value="road" onChange={onChange} />)
    const group = screen.getByRole('group', { name: 'Surface' })
    expect(group.querySelector('legend')?.dataset.hidden).toBe('true')
    expect(screen.getByRole('radio', { name: 'Road', description: 'Tarmac only.' })).toHaveProperty('checked', true)
    const gravel = screen.getByRole('radio', { name: 'Gravel', description: 'Anything with a surface.' })
    fireEvent.click(gravel)
    expect(onChange).toHaveBeenCalledWith('gravel and dirt')
    expect(screen.getByRole('radio', { name: 'Mountain' })).toHaveProperty('disabled', true)
  })

  it('disables every choice when the group is disabled', () => {
    render(<RadioGroup label="Surface" options={OPTIONS} value="road" onChange={() => {}} disabled />)
    expect(screen.getAllByRole('radio').every(radio => (radio as HTMLInputElement).matches(':disabled'))).toBe(true)
  })

  describe('with pictures', () => {
    const PICTURES = [
      { value: 'dunes', label: 'Dunes', description: 'Warm sand at dusk.', picture: <img src="dunes.jpg" alt="" /> },
      { value: 'reef', label: 'Reef', picture: <img src="reef.jpg" alt="" />, disabled: true },
      { value: 'none', label: 'None' },
    ]

    it('puts each picture between its radio and its label, hidden from screen readers, so the names stay the labels', () => {
      render(<RadioGroup label="Background" options={PICTURES} value="dunes" onChange={() => {}} />)
      const dunes = screen.getByRole('radio', { name: 'Dunes', description: 'Warm sand at dusk.' })
      const row = dunes.closest('.desk-check-row')!
      // The radio in the span that carries its hit area under a finger (HIG.md §9).
      expect([...row.children].map(child => child.className)).toEqual(['desk-check-hit', 'desk-radio-picture', 'desk-check-text'])
      expect(dunes.parentElement).toBe(row.firstElementChild)
      const picture = row.querySelector('.desk-radio-picture')!
      expect(picture.getAttribute('aria-hidden')).toBe('true')
      expect(picture.querySelector('img')?.getAttribute('src')).toBe('dunes.jpg')
      expect(screen.getByRole('group', { name: 'Background' }).dataset.pictures).toBe('true')
    })

    it('keeps an empty square for an option without one, so the labels line up', () => {
      render(<RadioGroup label="Background" options={PICTURES} value="dunes" onChange={() => {}} />)
      const none = screen.getByRole('radio', { name: 'None' }).closest('.desk-check-row')!.querySelector<HTMLElement>('.desk-radio-picture')
      expect(none?.dataset.empty).toBe('true')
      expect(none?.childElementCount).toBe(0)
    })

    it('chooses when its picture is clicked, and not when the option is disabled', () => {
      const onChange = vi.fn()
      render(<RadioGroup label="Background" options={PICTURES} value="none" onChange={onChange} />)
      const pictureOf = (name: string) => screen.getByRole('radio', { name }).closest('.desk-check-row')!.querySelector('.desk-radio-picture')!
      fireEvent.click(pictureOf('Reef'))
      expect(onChange).not.toHaveBeenCalled()
      fireEvent.click(pictureOf('Dunes'))
      expect(onChange).toHaveBeenCalledWith('dunes')
    })

    it('focuses the radio when its picture is clicked, as its label does, so the arrow keys move on from it', () => {
      render(<RadioGroup label="Background" options={PICTURES} value="none" onChange={() => {}} />)
      const dunes = screen.getByRole('radio', { name: 'Dunes' })
      fireEvent.click(dunes.closest('.desk-check-row')!.querySelector('.desk-radio-picture')!)
      expect(document.activeElement).toBe(dunes)
    })

    it('focuses without a focus ring, since a pointer chose it, as a click on the label does', () => {
      render(<RadioGroup label="Background" options={PICTURES} value="none" onChange={() => {}} />)
      const dunes = screen.getByRole('radio', { name: 'Dunes' })
      const focus = vi.spyOn(dunes, 'focus')
      fireEvent.click(dunes.closest('.desk-check-row')!.querySelector('.desk-radio-picture')!)
      expect(focus).toHaveBeenCalledWith({ focusVisible: false })
    })

    it('does not choose from a picture when the whole group is disabled', () => {
      const onChange = vi.fn()
      render(<RadioGroup label="Background" options={PICTURES} value="none" onChange={onChange} disabled />)
      fireEvent.click(screen.getByRole('radio', { name: 'Dunes' }).closest('.desk-check-row')!.querySelector('.desk-radio-picture')!)
      expect(onChange).not.toHaveBeenCalled()
    })

    it('treats a falsy picture as none, as ChoiceGroup and PopUpButton treat a falsy icon', () => {
      const options = [{ value: 'zero', label: 'Zero', picture: 0 }, { value: 'blank', label: 'Blank', picture: '' }]
      const { container } = render(<RadioGroup label="Background" options={options} value="zero" onChange={() => {}} />)
      expect(container.querySelector('.desk-radio-picture')).toBeNull()
      expect(container.textContent).not.toContain('0')
      cleanup()
      render(<RadioGroup label="Background" options={[...options, PICTURES[0]!]} value="zero" onChange={() => {}} />)
      const square = (name: string) => screen.getByRole('radio', { name }).closest('.desk-check-row')!.querySelector<HTMLElement>('.desk-radio-picture')!
      for (const name of ['Zero', 'Blank']) {
        expect(square(name).dataset.empty, name).toBe('true')
        expect(square(name).textContent, name).toBe('')
      }
    })

    it('draws no squares in a group without pictures', () => {
      const { container } = render(<RadioGroup label="Surface" options={OPTIONS} value="road" onChange={() => {}} />)
      expect(container.querySelector('.desk-radio-picture')).toBeNull()
      expect(screen.getByRole('group', { name: 'Surface' }).dataset.pictures).toBeUndefined()
    })
  })
})
