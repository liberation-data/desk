// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { canPerform, createDesk, DeskCommands, perform } from '../../src/core/index.js'
import type { Desk } from '../../src/core/index.js'
import { Desktop, DeskProvider } from '../../src/react/index.js'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function Draft({ id }: { readonly id: string }) {
  const [text, setText] = useState('')
  return <textarea aria-label={`${id} draft`} value={text} onChange={e => setText(e.target.value)} />
}

function mount(layout: 'auto' | 'desktop' | 'fullscreen' = 'fullscreen'): Desk {
  const desk = createDesk()
  render(
    <DeskProvider desk={desk}>
      <Desktop layout={layout} title={id => id} renderWindow={id => <Draft id={id} />} />
    </DeskProvider>,
  )
  return desk
}

// `inert` takes a window out of the accessibility tree, so find it by its window attribute.
const window_ = (id: string) => {
  const found = document.querySelector<HTMLElement>(`[data-desk-window="${id}"]`)
  if (!found) throw new Error(`No window ${id}`)
  return found
}

describe('one window at a time', () => {
  it('shows only the key window, and switches with focus', () => {
    const desk = mount()
    act(() => {
      desk.open('rides')
      desk.open('map')
    })
    expect(window_('map').dataset.hidden).toBeUndefined()
    expect(window_('rides').dataset.hidden).toBe('true')
    act(() => desk.focus('rides'))
    expect(window_('rides').dataset.hidden).toBeUndefined()
    expect(window_('map').dataset.hidden).toBe('true')
  })

  it('keeps the hidden window mounted, so its state survives the switch', () => {
    const desk = mount()
    act(() => desk.open('rides'))
    fireEvent.change(screen.getByRole('textbox', { name: 'rides draft' }), { target: { value: 'Sunday: Dandenongs' } })
    act(() => desk.open('map'))
    act(() => desk.focus('rides'))
    expect(screen.getByRole('textbox', { name: 'rides draft' })).toHaveProperty('value', 'Sunday: Dandenongs')
  })

  it('takes the offstage window out of the tab order and the accessibility tree', () => {
    const desk = mount()
    act(() => {
      desk.open('rides')
      desk.open('map')
    })
    expect(window_('rides').hasAttribute('inert')).toBe(true)
    expect(window_('map').hasAttribute('inert')).toBe(false)
  })

  it('offers close but not zoom', () => {
    const desk = mount()
    act(() => desk.open('rides'))
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Zoom' })).toBeNull()
  })

  it('fills the stage even for a window the desk calls floating', () => {
    const desk = mount()
    act(() => {
      desk.open('a')
      desk.open('b')
      desk.open('c', { mode: 'floating' })
    })
    expect(window_('c').dataset.mode).toBe('fullscreen')
    expect(window_('c').getAttribute('style')).toBeNull()
  })

  // Windows are not moved or arranged there, so Window → Arrange is not offered.
  it('does not offer Arrange', () => {
    const desk = mount()
    act(() => {
      desk.open('a')
      desk.open('b', { mode: 'floating' })
    })
    expect(canPerform(desk, DeskCommands.arrange)).toBe(false)
  })

  // Nor Zoom: it would change a mode nobody can see, and the window would come back free on a desktop.
  it('does not offer Zoom', () => {
    const desk = mount()
    act(() => desk.open('a'))
    expect(canPerform(desk, DeskCommands.zoomWindow)).toBe(false)
    act(() => void perform(desk, DeskCommands.zoomWindow))
    expect(desk.getState().windows[0]?.mode).toBe('filled')
  })

  it('still fills and floats on a desktop', () => {
    const desk = mount('desktop')
    act(() => {
      desk.open('a')
      desk.open('b')
      desk.open('c', { mode: 'floating' })
    })
    expect(window_('c').dataset.mode).toBe('floating')
    expect(window_('a').dataset.hidden).toBeUndefined()
    expect(screen.getAllByRole('button', { name: 'Zoom' }).length).toBeGreaterThan(0)
  })
})

describe('auto', () => {
  const stubMatchMedia = (touch: boolean) =>
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: touch && query.includes('coarse'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))

  it('gives a touch screen one window at a time', () => {
    stubMatchMedia(true)
    const desk = mount('auto')
    act(() => {
      desk.open('a')
      desk.open('b')
    })
    expect(window_('a').dataset.hidden).toBe('true')
  })

  it('gives a pointer device the desktop, windows layered', () => {
    stubMatchMedia(false)
    const desk = mount('auto')
    act(() => {
      desk.open('a')
      desk.open('b')
    })
    expect(window_('a').dataset.hidden).toBeUndefined()
    expect(window_('a').dataset.mode).toBe('filled')
  })
})
