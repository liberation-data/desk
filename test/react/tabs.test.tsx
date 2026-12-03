// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { useState } from 'react'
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
