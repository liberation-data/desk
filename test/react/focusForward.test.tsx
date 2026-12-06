// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { createDesk, focusedId } from '../../src/core/index.js'
import type { Desk } from '../../src/core/index.js'
import { Alert, Desktop, DeskProvider, useDesk } from '../../src/react/index.js'

afterEach(cleanup)
// A Tab pressed in one test is over before the next begins, as it is in a browser.
afterEach(() => new Promise(resolve => setTimeout(resolve)))

const TITLES: Record<string, string> = { notes: 'Notes', clock: 'Clock' }

// A window whose content asks first, then opens another window: focus goes back to the button that asked.
function Notes() {
  const desk = useDesk()
  const [asking, setAsking] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setAsking(true)}>New clock</button>
      <Alert
        open={asking}
        title="Open a clock?"
        confirmLabel="Open"
        onConfirm={() => {
          setAsking(false)
          desk.open('clock')
        }}
        onCancel={() => setAsking(false)}
      />
    </>
  )
}

function mount(desk: Desk) {
  render(
    <DeskProvider desk={desk}>
      <Desktop title={id => TITLES[id]} renderWindow={id => (id === 'notes' ? <Notes /> : <><input aria-label={`${id} field`} /><iframe title={`${id} app`} /></>)} />
    </DeskProvider>,
  )
}

describe('focus moving into a window', () => {
  it('leaves the window a dialog opened in front when focus goes back to the button that opened the dialog', () => {
    const desk = createDesk()
    mount(desk)
    act(() => desk.open('notes'))
    fireEvent.click(screen.getByRole('button', { name: 'New clock' }))
    fireEvent.click(screen.getByRole('button', { name: 'Open' }))
    // Focus went back to Notes' button, as a dialog's should; that is not the person choosing Notes.
    expect(focusedId(desk.getState())).toBe('clock')
  })

  it('does not reorder windows when code focuses something in a window behind', () => {
    const desk = createDesk()
    mount(desk)
    act(() => {
      desk.open('clock')
      desk.open('notes')
    })
    act(() => (screen.getByRole('textbox', { name: 'clock field' }) as HTMLInputElement).focus())
    expect(focusedId(desk.getState())).toBe('notes')
  })

  it('brings a window forward when Tab moves the keyboard into it', () => {
    const desk = createDesk()
    mount(desk)
    act(() => {
      desk.open('clock')
      desk.open('notes')
    })
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab' })
    act(() => (screen.getByRole('textbox', { name: 'clock field' }) as HTMLInputElement).focus())
    expect(focusedId(desk.getState())).toBe('clock')
  })

  it('still brings a window forward on Tab after another desk on the page has gone', () => {
    const other = render(
      <DeskProvider desk={createDesk()}>
        <Desktop title={id => id} renderWindow={() => null} />
      </DeskProvider>,
    )
    const desk = createDesk()
    mount(desk)
    act(() => {
      desk.open('clock')
      desk.open('notes')
    })
    other.unmount()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab' })
    act(() => (screen.getByRole('textbox', { name: 'clock field' }) as HTMLInputElement).focus())
    expect(focusedId(desk.getState())).toBe('clock')
  })

  it('brings a window forward when focus arrives in a frame it hosts: a press inside the frame never reaches the page', () => {
    const desk = createDesk()
    mount(desk)
    act(() => {
      desk.open('clock')
      desk.open('notes')
    })
    act(() => (screen.getByTitle('clock app') as HTMLIFrameElement).focus())
    expect(focusedId(desk.getState())).toBe('clock')
  })
})
