// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDesk, focusedId } from '../../src/core/index.js'
import { Desktop, DeskProvider } from '../../src/react/index.js'

afterEach(cleanup)

const TITLES: Record<string, string> = { notes: 'Notes', clock: 'Clock', inspector: 'Inspector' }

function mount() {
  const desk = createDesk()
  render(
    <DeskProvider desk={desk}>
      <Desktop
        title={id => TITLES[id]}
        renderWindow={id => <p>{`${TITLES[id]} body`}</p>}
        empty={<p>Nothing open</p>}
      />
    </DeskProvider>,
  )
  return desk
}

describe('Desktop', () => {
  it('shows the empty state until a window opens', () => {
    const desk = mount()
    expect(screen.getByText('Nothing open')).toBeTruthy()
    act(() => desk.open('notes'))
    expect(screen.queryByText('Nothing open')).toBeNull()
    expect(screen.getByRole('region', { name: 'Notes' })).toBeTruthy()
    expect(screen.getByText('Notes body')).toBeTruthy()
  })

  it('closes a window from its close button', () => {
    const desk = mount()
    act(() => desk.open('notes'))
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(desk.getState().windows).toHaveLength(0)
  })

  it('offers close and zoom in the title bar', () => {
    const desk = mount()
    act(() => desk.open('notes'))
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Zoom' })).toBeTruthy()
  })

  it('focuses a window when it is pressed', () => {
    const desk = mount()
    act(() => {
      desk.open('notes')
      desk.open('clock')
    })
    fireEvent.pointerDown(screen.getByText('Notes body'))
    expect(focusedId(desk.getState())).toBe('notes')
    expect(screen.getByRole('region', { name: 'Notes' }).dataset.focused).toBe('true')
  })

  it('brings a window forward when the keyboard moves into it', () => {
    const desk = mount()
    act(() => {
      desk.open('notes')
      desk.open('clock')
    })
    // Tab into the window behind: commands such as Close Window now reach it, not the one that was in front.
    fireEvent.keyDown(document.body, { key: 'Tab' })
    act(() => screen.getAllByRole('button', { name: 'Close' })[0]?.focus())
    expect(focusedId(desk.getState())).toBe('notes')
  })

  it('names each window by its own title when two desks open the same id', () => {
    const one = createDesk()
    const two = createDesk()
    render(
      <>
        <DeskProvider desk={one}>
          <Desktop title={() => 'First'} renderWindow={() => null} />
        </DeskProvider>
        <DeskProvider desk={two}>
          <Desktop title={() => 'Second'} renderWindow={() => null} />
        </DeskProvider>
      </>,
    )
    act(() => {
      one.open('notes')
      two.open('notes')
    })
    expect(screen.getByRole('region', { name: 'First' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Second' })).toBeTruthy()
  })

  it('keeps each window’s DOM when focus changes', () => {
    const desk = mount()
    act(() => {
      desk.open('notes')
      desk.open('clock')
    })
    const body = screen.getByText('Notes body')
    act(() => desk.focus('notes'))
    expect(screen.getByText('Notes body')).toBe(body)
  })

  it('does not draw a window’s content again when windows are focused, moved or zoomed', () => {
    const desk = createDesk()
    const drawn: string[] = []
    const renderWindow = (id: string) => {
      drawn.push(id)
      return <p>{id}</p>
    }
    render(
      <DeskProvider desk={desk}>
        <Desktop title={id => id} renderWindow={renderWindow} />
      </DeskProvider>,
    )
    act(() => {
      desk.open('notes')
      desk.open('clock')
    })
    const before = drawn.length
    act(() => desk.focus('notes'))
    act(() => desk.float('clock', { x: 10, y: 10, width: 300, height: 200 }))
    act(() => desk.toggleMode('clock'))
    expect(drawn.length).toBe(before)
  })

  it('adds the app’s class to the stage', () => {
    render(
      <DeskProvider desk={createDesk()}>
        <Desktop className="garage-desk" title={id => id} renderWindow={id => id} />
      </DeskProvider>,
    )
    expect(document.querySelector('[data-desk-stage]')?.className).toBe('desk-stage garage-desk')
  })

  // desk#343: Chromium sends a frame no focus for a click inside it; the page blurs, with the frame then active.
  it('brings forward the window whose frame was clicked inside, and no other', () => {
    vi.useFakeTimers()
    try {
      const desk = createDesk()
      render(
        <DeskProvider desk={desk}>
          <Desktop title={id => TITLES[id]} renderWindow={id => (id === 'notes' ? <iframe title="Message" /> : id === 'inspector' ? <iframe title="Inspector frame" /> : <p>{`${TITLES[id]} body`}</p>)} />
        </DeskProvider>,
      )
      act(() => desk.open('notes'))
      act(() => desk.open('clock'))
      expect(focusedId(desk.getState())).toBe('clock')
      const frame = screen.getByTitle('Message')
      vi.spyOn(document, 'activeElement', 'get').mockReturnValue(frame)
      act(() => {
        dispatchEvent(new FocusEvent('blur'))
        vi.runOnlyPendingTimers()
      })
      expect(focusedId(desk.getState())).toBe('notes')
      // Away to another app with nothing in a frame active: the windows stay as they are.
      vi.spyOn(document, 'activeElement', 'get').mockReturnValue(document.body)
      act(() => desk.focus('clock'))
      act(() => {
        dispatchEvent(new FocusEvent('blur'))
        vi.runOnlyPendingTimers()
      })
      expect(focusedId(desk.getState())).toBe('clock')
      // From a frame in the window in front straight into one behind, which this page hears nothing of.
      act(() => desk.open('inspector'))
      vi.spyOn(document, 'activeElement', 'get').mockReturnValue(screen.getByTitle('Inspector frame'))
      act(() => {
        dispatchEvent(new FocusEvent('blur'))
        vi.runOnlyPendingTimers()
      })
      expect(focusedId(desk.getState())).toBe('inspector')
      vi.spyOn(document, 'activeElement', 'get').mockReturnValue(frame)
      act(() => vi.advanceTimersByTime(100))
      expect(focusedId(desk.getState())).toBe('notes')
      // A frame left with the keys raises nothing again: the window the person moved in front stays there.
      act(() => desk.focus('clock'))
      act(() => vi.advanceTimersByTime(500))
      expect(focusedId(desk.getState())).toBe('clock')
    } finally {
      vi.restoreAllMocks()
      vi.useRealTimers()
    }
  })
  // desk#343: a desk inside another's window, both using one id, a frame in neither's window, and the page taking the
  // keys back, or losing the frame that had them.
  it('raises each desk its own window around a frame, nothing for a frame outside them, and stops when the keys come back', () => {
    vi.useFakeTimers()
    try {
      const outer = createDesk()
      const inner = createDesk()
      const { unmount } = render(
        <DeskProvider desk={outer}>
          <iframe title="Panel frame" />
          <Desktop
            title={id => TITLES[id]}
            renderWindow={id =>
              id === 'notes' ? (
                <DeskProvider desk={inner}>
                  <Desktop title={id => TITLES[id]} renderWindow={id => (id === 'clock' ? <iframe title="Inner frame" /> : <p>{`${TITLES[id]} inner`}</p>)} />
                </DeskProvider>
              ) : (
                <iframe title={`${TITLES[id]} frame`} />
              )
            }
          />
        </DeskProvider>,
      )
      // The outer clock first, ahead of the inner one in the page, where the outer desk's own focus looks for it.
      act(() => outer.open('clock'))
      act(() => outer.open('notes'))
      act(() => inner.open('clock'))
      act(() => inner.open('inspector'))
      act(() => outer.focus('clock'))
      const active = vi.spyOn(document, 'activeElement', 'get')
      const blur = () =>
        act(() => {
          dispatchEvent(new FocusEvent('blur'))
          vi.runOnlyPendingTimers()
        })
      active.mockReturnValue(screen.getByTitle('Panel frame'))
      blur()
      expect([focusedId(outer.getState()), focusedId(inner.getState())]).toEqual(['clock', 'inspector'])
      // The inner clock comes forward on its desk, and the outer desk's notes, not its own clock, on the outer one.
      active.mockReturnValue(screen.getByTitle('Inner frame'))
      act(() => vi.advanceTimersByTime(100))
      expect([focusedId(outer.getState()), focusedId(inner.getState())]).toEqual(['notes', 'clock'])
      // The frame with the keys taken away, then a press into another, which the page hears nothing of.
      active.mockReturnValue(document.body)
      act(() => vi.advanceTimersByTime(100))
      active.mockReturnValue(screen.getByTitle('Clock frame'))
      act(() => vi.advanceTimersByTime(100))
      expect(focusedId(outer.getState())).toBe('clock')
      // Back in the page: the watch stops, and a frame active without a blur raises nothing.
      act(() => {
        dispatchEvent(new FocusEvent('focus'))
      })
      active.mockReturnValue(screen.getByTitle('Inner frame'))
      act(() => vi.advanceTimersByTime(500))
      expect(focusedId(outer.getState())).toBe('clock')
      // Gone mid-watch, even before the first read: nothing is left to raise.
      act(() => outer.focus('notes'))
      active.mockReturnValue(screen.getByTitle('Clock frame'))
      dispatchEvent(new FocusEvent('blur'))
      unmount()
      expect(vi.getTimerCount()).toBe(0)
      vi.advanceTimersByTime(500)
      expect(focusedId(outer.getState())).toBe('notes')
    } finally {
      vi.restoreAllMocks()
      vi.useRealTimers()
    }
  })
})
