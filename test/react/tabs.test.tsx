// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { StrictMode, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Tabs } from '../../src/react/index.js'

afterEach(cleanup)

type View = 'rides' | 'bikes' | 'parts' | 'service'

const TABS = [
  { value: 'rides', label: 'Rides', badge: 12 },
  { value: 'bikes', label: 'Bikes' },
  { value: 'parts', label: 'Parts', disabled: true },
  { value: 'service', label: 'Service' },
] as const

function Garage({ initial = 'rides' }: { initial?: View }) {
  const [view, setView] = useState<View>(initial)
  return (
    <Tabs<View> label="Garage" tabs={TABS} value={view} onChange={setView}>
      <p>Showing {view}</p>
    </Tabs>
  )
}

describe('Tabs', () => {
  it('names the strip and marks the selected tab', () => {
    render(<Garage />)
    expect(screen.getByRole('tablist', { name: 'Garage' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: /Rides/ }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tab', { name: 'Bikes' }).getAttribute('aria-selected')).toBe('false')
  })

  it('shows the selected view in a panel the selected tab names', () => {
    render(<Garage initial="bikes" />)
    const panel = screen.getByRole('tabpanel', { name: 'Bikes' })
    expect(panel.textContent).toBe('Showing bikes')
    expect(screen.getByRole('tab', { name: 'Bikes' }).getAttribute('aria-controls')).toBe(panel.id)
  })

  it('switches view on click', async () => {
    render(<Garage />)
    await userEvent.click(screen.getByRole('tab', { name: 'Service' }))
    expect(screen.getByRole('tabpanel').textContent).toBe('Showing service')
  })

  it('is one tab stop', () => {
    render(<Garage />)
    const stops = screen.getAllByRole('tab').filter(t => t.tabIndex === 0)
    expect(stops.map(t => t.dataset.value)).toEqual(['rides'])
  })

  it('moves with the arrow keys, past a disabled tab, and wraps', async () => {
    render(<Garage initial="bikes" />)
    screen.getByRole('tab', { name: 'Bikes' }).focus()
    await userEvent.keyboard('{ArrowRight}')
    expect(document.activeElement?.getAttribute('data-value')).toBe('service')
    expect(screen.getByRole('tabpanel').textContent).toBe('Showing service')
    await userEvent.keyboard('{ArrowRight}')
    expect(document.activeElement?.getAttribute('data-value')).toBe('rides')
    await userEvent.keyboard('{ArrowLeft}')
    expect(document.activeElement?.getAttribute('data-value')).toBe('service')
  })

  it('jumps to the ends with Home and End', async () => {
    render(<Garage initial="bikes" />)
    screen.getByRole('tab', { name: 'Bikes' }).focus()
    await userEvent.keyboard('{End}')
    expect(document.activeElement?.getAttribute('data-value')).toBe('service')
    await userEvent.keyboard('{Home}')
    expect(document.activeElement?.getAttribute('data-value')).toBe('rides')
  })

  it('does not select a disabled tab on click', async () => {
    render(<Garage />)
    await userEvent.click(screen.getByRole('tab', { name: 'Parts' }))
    expect(screen.getByRole('tabpanel').textContent).toBe('Showing rides')
  })

  it('puts actions at the end of the strip, outside the tablist', async () => {
    const onRefresh = vi.fn()
    render(
      <Tabs label="Garage" tabs={TABS} value="rides" onChange={() => {}}
            actions={<button type="button" onClick={onRefresh}>Refresh</button>}>
        <p>Showing rides</p>
      </Tabs>,
    )
    const refresh = screen.getByRole('button', { name: 'Refresh' })
    expect(screen.getByRole('tablist').contains(refresh)).toBe(false)
    expect(screen.getByRole('tabpanel').contains(refresh)).toBe(false)
    await userEvent.click(refresh)
    expect(onRefresh).toHaveBeenCalledOnce()
  })

  it('shows a badge beside the label', () => {
    render(<Garage />)
    expect(screen.getByRole('tab', { name: /Rides/ }).querySelector('.desk-tab-badge')?.textContent).toBe('12')
  })

  describe('a tab unavailable for a reason', () => {
    const WAITING = [
      { value: 'steps', label: 'Steps' },
      { value: 'photo', label: 'Photo', disabled: 'Waiting for the aerial photo' },
      { value: 'terrain', label: 'Terrain' },
    ] as const
    type Run = 'steps' | 'photo' | 'terrain'
    function Readout({ onChange = () => {} }: { onChange?: (v: Run) => void }) {
      const [view, setView] = useState<Run>('steps')
      return (
        <Tabs<Run> label="Readout" tabs={WAITING} value={view} onChange={v => { setView(v); onChange(v) }}>
          <p>Showing {view}</p>
        </Tabs>
      )
    }

    it('is described by its reason, and marked unavailable rather than removed', () => {
      render(<Readout />)
      const photo = screen.getByRole('tab', { name: 'Photo', description: 'Waiting for the aerial photo' })
      expect(photo.getAttribute('aria-disabled')).toBe('true')
      expect(photo.hasAttribute('disabled')).toBe(false)
      expect(photo.getAttribute('title')).toBe('Waiting for the aerial photo')
    })

    it('does not select on click', async () => {
      const onChange = vi.fn()
      render(<Readout onChange={onChange} />)
      await userEvent.click(screen.getByRole('tab', { name: 'Photo' }))
      expect(onChange).not.toHaveBeenCalled()
      expect(screen.getByRole('tabpanel').textContent).toBe('Showing steps')
    })

    it('arrows stop on it, and Enter does not select it', async () => {
      const onChange = vi.fn()
      render(<Readout onChange={onChange} />)
      screen.getByRole('tab', { name: 'Steps' }).focus()
      await userEvent.keyboard('{ArrowRight}')
      expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Photo' }))
      await userEvent.keyboard('{Enter}')
      await userEvent.keyboard(' ')
      expect(onChange).not.toHaveBeenCalled()
      expect(screen.getByRole('tabpanel').textContent).toBe('Showing steps')
      await userEvent.keyboard('{ArrowRight}')
      expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Terrain' }))
      expect(onChange).toHaveBeenCalledWith('terrain')
      await userEvent.keyboard('{ArrowLeft}')
      expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Photo' }))
      expect(onChange).toHaveBeenCalledTimes(1)
    })

    it('Home and End stop on it too', async () => {
      const LAST = [
        { value: 'steps', label: 'Steps' },
        { value: 'photo', label: 'Photo', disabled: 'Waiting for the aerial photo' },
      ] as const
      const onChange = vi.fn()
      render(<Tabs<'steps' | 'photo'> label="Readout" tabs={LAST} value="steps" onChange={onChange}><p /></Tabs>)
      screen.getByRole('tab', { name: 'Steps' }).focus()
      await userEvent.keyboard('{End}')
      expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Photo' }))
      await userEvent.keyboard('{Home}')
      expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Steps' }))
      expect(onChange).toHaveBeenCalledTimes(1)
      expect(onChange).toHaveBeenCalledWith('steps')
    })

    it('keeps the plain disabled tab as it was: no description, no title', () => {
      render(<Garage />)
      const parts = screen.getByRole('tab', { name: 'Parts' })
      expect(parts.hasAttribute('disabled')).toBe(true)
      expect(parts.hasAttribute('aria-describedby')).toBe(false)
      expect(parts.hasAttribute('title')).toBe(false)
    })
  })
})

describe('the markup', () => {
  const PINNED = [
    { value: 'rides', label: 'Rides', badge: 12 },
    { value: 'bikes', label: 'Bikes' },
    { value: 'parts', label: 'Parts', disabled: true },
    { value: 'service', label: 'Service', disabled: 'Booked out' },
  ] as const
  type Pinned = (typeof PINNED)[number]['value']

  it('is byte for byte what it was before panels could be drawn elsewhere (desk#441)', () => {
    const html = renderToStaticMarkup(
      <Tabs<Pinned> label="Garage" tabs={PINNED} value="bikes" onChange={() => {}}
                    actions={<button type="button">Refresh</button>}>
        <p>Showing bikes</p>
      </Tabs>,
    )
    expect(html).toBe([
      '<div class="desk-tabs"><div class="desk-tabbar"><div role="tablist" aria-label="Garage" class="desk-tablist">',
      '<span class="desk-tab-indicator" aria-hidden="true"></span>',
      '<button id="_R_0_-tab-rides" type="button" role="tab" aria-selected="false" data-value="rides" class="desk-tab" tabindex="-1">',
      '<span class="desk-tab-label" data-label="Rides">Rides</span>',
      '<span class="desk-tab-badge">12</span></button>',
      '<button id="_R_0_-tab-bikes" type="button" role="tab" aria-selected="true" aria-controls="_R_0_-panel" data-value="bikes" class="desk-tab" tabindex="0">',
      '<span class="desk-tab-label" data-label="Bikes">Bikes</span></button>',
      '<button id="_R_0_-tab-parts" type="button" role="tab" aria-selected="false" data-value="parts" class="desk-tab" tabindex="-1" disabled="">',
      '<span class="desk-tab-label" data-label="Parts">Parts</span></button>',
      '<button id="_R_0_-tab-service" type="button" role="tab" aria-selected="false" data-value="service" class="desk-tab" tabindex="-1" aria-disabled="true" aria-describedby="_R_0_-tab-service-why" title="Booked out">',
      '<span class="desk-tab-label" data-label="Service">Service</span>',
      '<span id="_R_0_-tab-service-why" class="desk-tab-why" aria-hidden="true">Booked out</span></button></div>',
      '<div class="desk-tabs-actions"><button type="button">Refresh</button></div></div>',
      '<div role="tabpanel" id="_R_0_-panel" aria-labelledby="_R_0_-tab-bikes" class="desk-tabpanel"><p>Showing bikes</p></div></div>',
    ].join(''))
  })

  it('with controls: the same strip, no panel, and each tab named for its own panel', () => {
    const html = renderToStaticMarkup(
      <Tabs<Pinned> label="Garage" tabs={PINNED.map(t => ({ ...t, controls: `pane-${t.value}` }))} value="bikes" onChange={() => {}}
                    actions={<button type="button">Refresh</button>} />,
    )
    expect(html).toBe([
      '<div class="desk-tabs"><div class="desk-tabbar"><div role="tablist" aria-label="Garage" class="desk-tablist">',
      '<span class="desk-tab-indicator" aria-hidden="true"></span>',
      '<button id="pane-rides-tab" type="button" role="tab" aria-selected="false" aria-controls="pane-rides" data-value="rides" class="desk-tab" tabindex="-1">',
      '<span class="desk-tab-label" data-label="Rides">Rides</span><span class="desk-tab-badge">12</span></button>',
      '<button id="pane-bikes-tab" type="button" role="tab" aria-selected="true" aria-controls="pane-bikes" data-value="bikes" class="desk-tab" tabindex="0">',
      '<span class="desk-tab-label" data-label="Bikes">Bikes</span></button>',
      '<button id="pane-parts-tab" type="button" role="tab" aria-selected="false" aria-controls="pane-parts" data-value="parts" class="desk-tab" tabindex="-1" disabled="">',
      '<span class="desk-tab-label" data-label="Parts">Parts</span></button>',
      '<button id="pane-service-tab" type="button" role="tab" aria-selected="false" aria-controls="pane-service" data-value="service" class="desk-tab" tabindex="-1" ',
      'aria-disabled="true" aria-describedby="pane-service-tab-why" title="Booked out">',
      '<span class="desk-tab-label" data-label="Service">Service</span>',
      '<span id="pane-service-tab-why" class="desk-tab-why" aria-hidden="true">Booked out</span></button>',
      '</div><div class="desk-tabs-actions"><button type="button">Refresh</button></div></div></div>',
    ].join(''))
  })
})

describe('tabs whose panels are drawn elsewhere (desk#441)', () => {
  const PANES = TABS.map(t => ({ ...t, controls: `pane-${t.value}` }))

  // The host draws every panel, as a library's own panes are, and hides all but the selected one.
  function Studio({ initial = 'rides', onChange = () => {} }: { initial?: View; onChange?: (v: View) => void }) {
    const [view, setView] = useState<View>(initial)
    return (
      <>
        <Tabs<View> label="Studio" tabs={PANES} value={view} onChange={v => { setView(v); onChange(v) }}
                    actions={<button type="button">Refresh</button>} />
        {PANES.map(t => (
          <section key={t.value} role="tabpanel" id={t.controls} aria-labelledby={`${t.controls}-tab`} hidden={t.value !== view}>
            Pane {t.value}
          </section>
        ))}
      </>
    )
  }

  afterEach(() => { vi.restoreAllMocks() })

  it('draws no tabpanel of its own', () => {
    const { container } = render(<Studio />)
    expect(container.querySelector('.desk-tabs [role="tabpanel"]')).toBeNull()
    expect(container.querySelector('.desk-tabpanel')).toBeNull()
  })

  it('points every tab at its own panel, each of which is there', () => {
    render(<Studio initial="bikes" />)
    for (const tab of screen.getAllByRole('tab')) {
      const controls = tab.getAttribute('aria-controls')
      expect(controls).toBe(`pane-${tab.dataset.value}`)
      expect(document.getElementById(controls!)).toBeTruthy()
    }
  })

  it('lets the host label each panel by its tab', () => {
    render(<Studio initial="bikes" />)
    expect(screen.getByRole('tabpanel', { name: 'Bikes' }).id).toBe('pane-bikes')
  })

  it('keeps the arrows, Home and End, and one tab stop', async () => {
    const onChange = vi.fn()
    render(<Studio initial="bikes" onChange={onChange} />)
    expect(screen.getAllByRole('tab').filter(t => t.tabIndex === 0).map(t => t.dataset.value)).toEqual(['bikes'])
    screen.getByRole('tab', { name: 'Bikes' }).focus()
    await userEvent.keyboard('{ArrowRight}')
    expect(document.activeElement?.getAttribute('data-value')).toBe('service')
    expect(screen.getByRole('tabpanel', { name: 'Service' }).id).toBe('pane-service')
    await userEvent.keyboard('{Home}')
    expect(document.activeElement?.getAttribute('data-value')).toBe('rides')
    await userEvent.keyboard('{End}')
    expect(document.activeElement?.getAttribute('data-value')).toBe('service')
    expect(onChange.mock.calls.map(c => c[0])).toEqual(['service', 'rides', 'service'])
    expect(screen.getAllByRole('tab').filter(t => t.tabIndex === 0).map(t => t.dataset.value)).toEqual(['service'])
  })

  it('keeps its actions at the end of the strip, outside the tablist', () => {
    render(<Studio />)
    const refresh = screen.getByRole('button', { name: 'Refresh' })
    expect(screen.getByRole('tablist').contains(refresh)).toBe(false)
    expect(refresh.closest('.desk-tabs-actions')).toBeTruthy()
  })

  it('warns nothing when every tab gives controls and no children are passed', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    render(<Studio />)
    expect(warn).not.toHaveBeenCalled()
  })

  it('warns when only some tabs give controls, and keeps its own panel', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const MIXED = [{ ...TABS[0], controls: 'pane-rides' }, ...TABS.slice(1)]
    render(<Tabs<View> label="Mixed" tabs={MIXED} value="bikes" onChange={() => {}}><p>Showing bikes</p></Tabs>)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('some of the "Mixed" tabs give controls and some don\'t'))
    const panel = screen.getByRole('tabpanel', { name: 'Bikes' })
    expect(panel.textContent).toBe('Showing bikes')
    expect(screen.getByRole('tab', { name: 'Bikes' }).getAttribute('aria-controls')).toBe(panel.id)
    expect(screen.getByRole('tab', { name: /Rides/ }).hasAttribute('aria-controls')).toBe(false)
  })

  it('warns when children are passed as well, and does not show them', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    render(<Tabs<View> label="Doubled" tabs={PANES} value="bikes" onChange={() => {}}><p>Showing bikes</p></Tabs>)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('the "Doubled" tabs give controls'))
    expect(screen.queryByText('Showing bikes')).toBeNull()
    expect(screen.queryByRole('tabpanel')).toBeNull()
  })
})

describe('the indicator under the selected tab (desk#235)', () => {
  // jsdom lays nothing out, so each tab is given a box: 80 wide, 36 tall, `perRow` to a row, its label 12 in and 40 wide.
  // As in a browser, a label's offsets are from the strip, the nearest positioned box, unless an app positions the tab.
  // `tabPositioned` may be a test of the tab, as Desk's own focused tab is positioned; `size.tab` may change, as a resize does;
  // `size.hidden` lays the strip out as a hidden window's is: no offset parent, and 0 everywhere.
  const boxes = ({ perRow = 4, tabPositioned = false as boolean | ((tab: HTMLElement) => boolean), size = { tab: 80, hidden: false } } = {}) => {
    const tabs = () => [...document.querySelectorAll<HTMLElement>('[role="tab"]')]
    const label = (el: HTMLElement) => el.classList.contains('desk-tab-label')
    const tabOf = (el: HTMLElement) => el.closest<HTMLElement>('[role="tab"]')
    const column = (el: HTMLElement) => tabs().indexOf(el) % perRow
    const positioned = (tab: HTMLElement | null) => !!tab && (typeof tabPositioned === 'function' ? tabPositioned(tab) : tabPositioned)
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (this: HTMLElement) {
      if (size.hidden) return null
      return label(this) && positioned(tabOf(this)) ? tabOf(this) : this.parentElement?.closest('[role="tablist"]') ?? null
    })
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
      if (size.hidden) return 0
      const tab = tabOf(this)
      if (!label(this)) return tab ? column(tab) * size.tab : 0
      return 12 + (positioned(tab) || !tab ? 0 : column(tab) * size.tab)
    })
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('role') === 'tab' && !size.hidden ? Math.floor(tabs().indexOf(this) / perRow) * 36 : 0
    })
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return size.hidden ? 0 : label(this) ? 40 : size.tab })
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return size.hidden ? 0 : this.classList.contains('desk-tab-indicator') ? 3 : 36 })
  }
  const mark = () => document.querySelector('.desk-tab-indicator') as HTMLElement
  // A ResizeObserver the test drives: what it watches, whether it was let go, and `resize()` to report a new size.
  const observer = () => {
    let callback = () => {}
    const seen = { resize: () => callback(), watched: [] as Element[], disconnected: false }
    vi.stubGlobal('ResizeObserver', class {
      constructor(report: () => void) { callback = report }
      observe(target: Element) { seen.watched.push(target) }
      disconnect() { seen.disconnected = true }
    })
    return seen
  }

  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

  it('is one mark, hidden from assistive technology, and not one more tab', () => {
    render(<Garage />)
    expect(document.querySelectorAll('.desk-tab-indicator')).toHaveLength(1)
    expect(mark().getAttribute('aria-hidden')).toBe('true')
    expect(screen.getAllByRole('tab')).toHaveLength(TABS.length)
  })

  it('sits under the selected tab\'s label, at the label\'s width, on the tab\'s bottom edge', () => {
    boxes()
    render(<Garage initial="bikes" />)
    expect(mark().style.transform).toBe('translate(92px, 33px)')
    expect(mark().style.width).toBe('40px')
  })

  it('measures the label from its tab when an app positions the tab', () => {
    boxes({ tabPositioned: true })
    render(<Garage initial="bikes" />)
    expect(mark().style.transform).toBe('translate(92px, 33px)')
  })

  it('sits under the selected tab when the panels are drawn elsewhere, and follows it (desk#441)', () => {
    boxes()
    const PANES = TABS.map(t => ({ ...t, controls: `pane-${t.value}` }))
    const { rerender } = render(<Tabs<View> label="Garage" tabs={PANES} value="bikes" onChange={() => {}} />)
    expect(document.querySelectorAll('.desk-tab-indicator')).toHaveLength(1)
    expect(mark().style.transform).toBe('translate(92px, 33px)')
    expect(mark().style.width).toBe('40px')
    expect(mark().style.opacity).toBe('')
    rerender(<Tabs<View> label="Garage" tabs={PANES} value="service" onChange={() => {}} />)
    expect(mark().style.transform).toBe('translate(252px, 33px)')
    expect(mark().style.transition).toBe('')
  })

  it('goes to the selected tab\'s row when the strip wraps', () => {
    boxes({ perRow: 2 })
    render(<Garage initial="service" />)
    expect(mark().style.transform).toBe('translate(92px, 69px)')
  })

  it('follows its tab when the tabs change and the value does not', () => {
    boxes()
    const { rerender } = render(<Tabs label="Garage" tabs={TABS} value="bikes" onChange={() => {}} />)
    expect(mark().style.transform).toBe('translate(92px, 33px)')
    rerender(<Tabs label="Garage" tabs={[...TABS].reverse()} value="bikes" onChange={() => {}} />)
    expect(mark().style.transform).toBe('translate(172px, 33px)')
  })

  it('follows the selection, and slides only once it has been placed', () => {
    boxes()
    render(<Garage />)
    expect(mark().style.transition).toBe('none')
    fireEvent.click(screen.getByRole('tab', { name: 'Service' }))
    expect(mark().style.transform).toBe('translate(252px, 33px)')
    expect(mark().style.transition).toBe('')
  })

  it('does not slide in from the corner when the first tab is chosen after none was', () => {
    boxes()
    const tabs = (value: string) => <Tabs label="Garage" tabs={TABS} value={value as View} onChange={() => {}} />
    const { rerender } = render(tabs('tandem'))
    rerender(tabs('bikes'))
    expect(mark().style.transform).toBe('translate(92px, 33px)')
    expect(mark().style.transition).toBe('none')
    rerender(tabs('service'))
    expect(mark().style.transition).toBe('')
  })

  it('stays under its label as focus comes and goes, the focused tab being positioned', async () => {
    const strip = observer()
    boxes({ tabPositioned: tab => tab === document.activeElement })
    render(<Garage initial="bikes" />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: 'Bikes' }))
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Service' }))
    expect(mark().style.transform).toBe('translate(252px, 33px)')
    // Focus leaves with no render; the label's offsets are the strip's again, and a resize places it at the same place.
    screen.getByRole('tab', { name: 'Service' }).blur()
    strip.resize()
    expect(mark().style.transform).toBe('translate(252px, 33px)')
  })

  it('moves with its tab when the strip changes size', () => {
    const strip = observer()
    const size = { tab: 80, hidden: false }
    boxes({ size })
    render(<Garage initial="service" />)
    expect(mark().style.transform).toBe('translate(252px, 33px)')
    size.tab = 100
    strip.resize()
    expect(mark().style.transform).toBe('translate(312px, 33px)')
    expect(mark().style.width).toBe('40px')
  })

  it('does not slide from the corner when its window is hidden and shown again', () => {
    const strip = observer()
    const size = { tab: 80, hidden: false }
    boxes({ size })
    render(<Garage initial="bikes" />)
    fireEvent.click(screen.getByRole('tab', { name: 'Service' }))
    expect(mark().style.transition).toBe('')
    size.hidden = true
    strip.resize()
    expect(mark().style.transform).toBe('translate(252px, 33px)')
    size.hidden = false
    strip.resize()
    expect(mark().style.transform).toBe('translate(252px, 33px)')
    expect(mark().style.transition).toBe('none')
    fireEvent.click(screen.getByRole('tab', { name: 'Bikes' }))
    expect(mark().style.transform).toBe('translate(92px, 33px)')
    expect(mark().style.transition).toBe('')
  })

  it('appears under the tab chosen after none was, not sliding from the one before', () => {
    boxes()
    const tabs = (value: string) => <Tabs label="Garage" tabs={TABS} value={value as View} onChange={() => {}} />
    const { rerender } = render(tabs('bikes'))
    rerender(tabs('service'))
    expect(mark().style.transition).toBe('')
    rerender(tabs('tandem'))
    expect(mark().style.opacity).toBe('0')
    rerender(tabs('bikes'))
    expect(mark().style.opacity).toBe('')
    expect(mark().style.transform).toBe('translate(92px, 33px)')
    expect(mark().style.transition).toBe('none')
    rerender(tabs('service'))
    expect(mark().style.transition).toBe('')
  })

  it('is placed without sliding under StrictMode\'s doubled effects, and slides after', () => {
    boxes()
    render(<StrictMode><Garage initial="bikes" /></StrictMode>)
    expect(mark().style.transition).toBe('none')
    fireEvent.click(screen.getByRole('tab', { name: 'Service' }))
    expect(mark().style.transform).toBe('translate(252px, 33px)')
    expect(mark().style.transition).toBe('')
  })

  it('watches the strip for a new size, and stops when the tabs go', () => {
    const seen = observer()
    const { unmount } = render(<Garage />)
    expect(seen.watched).toEqual([screen.getByRole('tablist')])
    unmount()
    expect(seen.disconnected).toBe(true)
  })

  it('is not shown when the value is none of the tabs', () => {
    render(<Tabs label="Garage" tabs={TABS} value={'tandem' as View} onChange={() => {}} />)
    expect(mark().style.opacity).toBe('0')
  })

  it('leaves each tab\'s name its label alone, with the label carried for its reserved bold width', () => {
    render(<Garage />)
    const bikes = screen.getByRole('tab', { name: 'Bikes' })
    expect(bikes.querySelector('.desk-tab-label')?.getAttribute('data-label')).toBe('Bikes')
  })
})
