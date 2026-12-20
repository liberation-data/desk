// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { assistTouched, showAssistDriving } from '../../src/core/assistSign.js'
import { createDesk } from '../../src/core/index.js'
import { Desktop, DeskProvider } from '../../src/react/index.js'

/* The assistant's sign in a Desk window's own title bar (desk#372). The host's half is test/host/assistSign.test.ts. */

afterEach(() => {
  act(() => showAssistDriving(null, null))
  cleanup()
})

function mount(bare = false, strict = false) {
  const desk = createDesk()
  const tree = (
    <DeskProvider desk={desk}>
      <Desktop title={() => 'Garage'} bare={() => bare} renderWindow={() => <input aria-label="Rider name" />} />
    </DeskProvider>
  )
  const view = render(strict ? <StrictMode>{tree}</StrictMode> : tree)
  act(() => desk.open('garage'))
  return Object.assign(view.container, { desk })
}

describe("a window's assistant sign", () => {
  it('borders the window round what the assistant touched, and names it in the title bar', () => {
    const page = mount()
    const stop = vi.fn()
    act(() => showAssistDriving({ name: 'Moon', opened: true }, stop))
    act(() => assistTouched(page.querySelector('input')))
    const window = page.querySelector('.desk-window')!
    expect(window.hasAttribute('data-assisted')).toBe(true)
    expect(window.querySelector('.desk-titlebar .desk-assist-sign-text')?.textContent).toBe('Moon opened this window and is using it')
    expect(document.querySelector('[data-desk-assist-frame]'), 'no page frame while the window draws it').toBeNull()

    fireEvent.click(window.querySelector('.desk-assist-sign-stop')!)
    expect(stop).toHaveBeenCalledOnce()
    expect(window.hasAttribute('data-assisted'), 'gone at the Stop').toBe(false)
  })

  it('frames the page until the assistant touches something in a window', () => {
    const page = mount()
    act(() => showAssistDriving({ name: 'Moon', opened: false }, () => {}))
    expect(document.querySelector('[data-desk-assist-frame]')).not.toBeNull()
    act(() => assistTouched(page.querySelector('input')))
    expect(document.querySelector('[data-desk-assist-frame]')).toBeNull()
  })

  it('draws in its window under StrictMode, whose effects run twice', () => {
    const page = mount(false, true)
    act(() => showAssistDriving({ name: 'Moon', opened: false }, () => {}))
    act(() => assistTouched(page.querySelector('input')))
    expect(page.querySelector('.desk-window')?.hasAttribute('data-assisted')).toBe(true)
    expect(document.querySelector('[data-desk-assist-frame]')).toBeNull()
  })

  it('hands the sign to the page frame when its window closes', () => {
    const page = mount()
    act(() => showAssistDriving({ name: 'Moon', opened: false }, () => {}))
    act(() => assistTouched(page.querySelector('input')))
    const id = page.desk.getState().windows[0]!.id
    act(() => page.desk.close(id))
    expect(page.querySelector('.desk-window')).toBeNull()
    expect(document.querySelector('[data-desk-assist-frame] .desk-assist-sign-text')?.textContent).toBe('Moon is using this window')
  })

  it('hands the sign to the page frame while its window is minimized, and takes it back after', () => {
    const page = mount()
    act(() => showAssistDriving({ name: 'Moon', opened: false }, () => {}))
    act(() => assistTouched(page.querySelector('input')))
    const id = page.desk.getState().windows[0]!.id
    act(() => page.desk.minimize(id))
    expect(page.querySelector('.desk-window')?.hasAttribute('data-assisted')).toBe(false)
    expect(document.querySelector('[data-desk-assist-frame] .desk-assist-sign-text')?.textContent).toBe('Moon is using this window')
    act(() => page.desk.focus(id))
    expect(page.querySelector('.desk-window')?.hasAttribute('data-assisted')).toBe(true)
    expect(document.querySelector('[data-desk-assist-frame]')).toBeNull()
  })

  it('leaves a bare window to the page frame', () => {
    const page = mount(true)
    act(() => showAssistDriving({ name: 'Moon', opened: false }, () => {}))
    act(() => assistTouched(page.querySelector('input')))
    expect(page.querySelector('.desk-window')?.hasAttribute('data-assisted')).toBe(false)
    expect(document.querySelector('[data-desk-assist-frame] .desk-assist-sign-text')?.textContent).toBe('Moon is using this window')
  })
})
