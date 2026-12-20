// @vitest-environment jsdom
import { Activity, StrictMode } from 'react'
import { hydrateRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { chainStart, createDesk, deskWindow, focusedId, perform, windowElement } from '../../src/core/index.js'
import type { Desk } from '../../src/core/index.js'
import { Desktop, DeskProvider, Sheet, useCommand } from '../../src/react/index.js'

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
  // desk#357: a desk drawn in another's window, with a window id both use, each finds its own window of that id.
  // Two desks side by side, each in its own React root, with a window id both use: each finds its own, not the first in
  // the page. (Hydrated roots can share a useId; once mounted, a desk's stage is known by its element.)
  it('keeps each desk its own windows with two React roots in one page', () => {
    const first = createDesk()
    const second = createDesk()
    const ran: string[] = []
    function Content({ name }: { readonly name: string }) {
      useCommand('test.where', () => {
        ran.push(name)
      })
      return <p>{name}</p>
    }
    const app = (desk: ReturnType<typeof createDesk>, name: string) => (
      <DeskProvider desk={desk}>
        <Desktop title={id => TITLES[id]} renderWindow={id => <Content name={`${name} ${id}`} />} />
      </DeskProvider>
    )
    render(app(first, 'first'))
    render(app(second, 'second'))
    act(() => first.open('clock'))
    act(() => second.open('clock'))
    expect(perform(second, 'test.where')).toBe(true)
    expect(perform(first, 'test.where')).toBe(true)
    expect(ran).toEqual(['second clock', 'first clock'])
  })

  it('gives a desk its own window of an id an inner desk shares, for focus and for commands', () => {
    const outer = createDesk()
    const inner = createDesk()
    const ran: string[] = []
    function Content({ name }: { readonly name: string }) {
      useCommand('test.where', () => {
        ran.push(name)
      })
      return <p>{name}</p>
    }
    render(
      <DeskProvider desk={outer}>
        <Desktop
          title={id => TITLES[id]}
          renderWindow={id =>
            id === 'notes' ? (
              <DeskProvider desk={inner}>
                <Desktop title={id => TITLES[id]} renderWindow={id => <Content name={`inner ${id}`} />} />
              </DeskProvider>
            ) : (
              <Content name={`outer ${id}`} />
            )
          }
        />
      </DeskProvider>,
    )
    // The inner clock is drawn inside the outer notes, ahead of the outer clock in the page.
    act(() => outer.open('notes'))
    act(() => inner.open('clock'))
    act(() => outer.open('clock'))
    act(() => outer.focus('notes'))
    act(() => outer.focus('clock'))
    const own = screen.getByText('outer clock').closest('[data-desk-window]')
    expect(document.activeElement).toBe(own)
    expect(perform(outer, 'test.where')).toBe(true)
    expect(ran).toEqual(['outer clock'])
    act(() => inner.focus('clock'))
    expect(perform(inner, 'test.where')).toBe(true)
    expect(ran).toEqual(['outer clock', 'inner clock'])
  })

  // desk#357: the outer desk's notes holds the inner desk; each has a clock, the inner one first in the page.
  function Nested({ outer, inner, sheet }: { readonly outer: Desk; readonly inner: Desk; readonly sheet: (name: string) => boolean }) {
    const body = (name: string) => (
      <>
        <p>{name}</p>
        <Sheet open={sheet(name)} onDismiss={() => {}} title={`${name} sheet`} />
      </>
    )
    return (
      <DeskProvider desk={outer}>
        <Desktop
          title={id => TITLES[id]}
          renderWindow={id =>
            id === 'notes' ? (
              <DeskProvider desk={inner}>
                <Desktop title={id => TITLES[id]} renderWindow={id => body(`inner ${id}`)} />
              </DeskProvider>
            ) : (
              body(`outer ${id}`)
            )
          }
        />
      </DeskProvider>
    )
  }
  const windowOf = (text: string) => screen.getByText(text).closest('[data-desk-window]')

  it('hangs a sheet from its own desk\'s window of an id an inner desk shares, open from the first render too', () => {
    const outer = createDesk()
    const inner = createDesk()
    outer.open('notes')
    inner.open('clock')
    outer.open('clock')
    // Both desks drawn at once with the sheets already open: neither Desktop has been seen yet when they look.
    render(<Nested outer={outer} inner={inner} sheet={() => true} />)
    expect(screen.getByRole('dialog', { name: 'outer clock sheet' }).closest('[data-desk-window]')).toBe(windowOf('outer clock'))
    expect(screen.getByRole('dialog', { name: 'inner clock sheet' }).closest('[data-desk-window]')).toBe(windowOf('inner clock'))
  })

  // StrictMode runs layout effects again, the sheet's before its Desktop's: it still finds the stage by its value.
  it('hangs a first-render sheet from its own desk\'s window under StrictMode too', () => {
    const outer = createDesk()
    const inner = createDesk()
    outer.open('notes')
    inner.open('clock')
    outer.open('clock')
    render(<StrictMode><Nested outer={outer} inner={inner} sheet={() => true} /></StrictMode>)
    expect(screen.getByRole('dialog', { name: 'outer clock sheet' }).closest('[data-desk-window]')).toBe(windowOf('outer clock'))
    expect(deskWindow(outer, 'clock')).toBe(windowOf('outer clock'))
  })

  // StrictMode's second layout effects, and a hidden Activity shown again, give the element back to the same keyed entry:
  // the stage is still known by its element once its value no longer finds it (as when another root's stage shares it).
  it('keeps a desk\'s stage by its element through StrictMode and a hidden Activity', () => {
    const outer = createDesk()
    const inner = createDesk()
    outer.open('notes')
    inner.open('clock')
    outer.open('clock')
    const page = (mode: 'visible' | 'hidden') => (
      <StrictMode><Activity mode={mode}><Nested outer={outer} inner={inner} sheet={() => false} /></Activity></StrictMode>
    )
    const { rerender } = render(page('visible'))
    rerender(page('hidden'))
    rerender(page('visible'))
    windowOf('outer clock')?.closest('[data-desk-stage]')?.setAttribute('data-desk-stage', 'elsewhere')
    expect(deskWindow(outer, 'clock')).toBe(windowOf('outer clock'))
  })

  // The stage's STAGE_ATTRIBUTE is its useId now, so the server's must be the one the client hydrates with.
  it('hydrates a nested desk\'s stages without a mismatch, each desk its own windows', async () => {
    const outer = createDesk()
    const inner = createDesk()
    outer.open('notes')
    inner.open('clock')
    outer.open('clock')
    const page = document.createElement('div')
    page.innerHTML = renderToString(<Nested outer={outer} inner={inner} sheet={() => false} />)
    document.body.append(page)
    // An attribute that differs is only logged, not recovered from.
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const errors: unknown[] = []
    let root: Root | undefined
    await act(async () => {
      root = hydrateRoot(page, <Nested outer={outer} inner={inner} sheet={() => false} />, { onRecoverableError: error => void errors.push(error) })
    })
    expect(errors).toEqual([])
    expect(logged).not.toHaveBeenCalled()
    logged.mockRestore()
    expect(deskWindow(outer, 'clock')).toBe(windowOf('outer clock'))
    expect(deskWindow(inner, 'clock')).toBe(windowOf('inner clock'))
    act(() => root?.unmount())
    page.remove()
  })

  it('finds a desk\'s own window, falls back to the page for one not drawn, and looks only in the document given', () => {
    const outer = createDesk()
    const inner = createDesk()
    render(<Nested outer={outer} inner={inner} sheet={() => false} />)
    act(() => outer.open('notes'))
    act(() => inner.open('clock'))
    act(() => outer.open('clock'))
    expect(deskWindow(outer, 'clock')).toBe(windowOf('outer clock'))
    expect(deskWindow(inner, 'clock')).toBe(windowOf('inner clock'))
    expect(deskWindow(createDesk(), 'clock')).toBe(windowOf('inner clock'))
    const other = document.implementation.createHTMLDocument('')
    other.body.innerHTML = '<div data-desk-stage><section data-desk-window="clock"></section></div>'
    expect(deskWindow(outer, 'clock', other)).toBe(other.querySelector('section'))
    expect(chainStart(outer, { document: other })).toBe(other.querySelector('section'))
  })

  it('keeps a desk\'s own windows across its Desktop drawn again', () => {
    const outer = createDesk()
    const inner = createDesk()
    const { unmount } = render(<Nested outer={outer} inner={inner} sheet={() => false} />)
    act(() => outer.open('notes'))
    act(() => inner.open('clock'))
    act(() => outer.open('clock'))
    unmount()
    expect(deskWindow(outer, 'clock')).toBeNull()
    render(<Nested outer={outer} inner={inner} sheet={() => false} />)
    expect(deskWindow(outer, 'clock')).toBe(windowOf('outer clock'))
  })

  it('takes only a stage\'s own windows in another frame\'s document too', () => {
    const frame = document.createElement('iframe')
    document.body.append(frame)
    const doc = frame.contentDocument!
    doc.body.innerHTML =
      '<div data-desk-stage id="outer"><section data-desk-window="notes"><div data-desk-stage><section data-desk-window="clock" id="inner"></section></div></section><section data-desk-window="clock" id="own"></section></div>'
    expect(windowElement(doc.getElementById('outer')!, 'clock')).toBe(doc.getElementById('own'))
    frame.remove()
  })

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
  // desk#367: an app's test DOM may copy only some of a browser's classes onto the global, or another DOM's; the watch
  // needs none of them. (Deleting the global here would break React itself, which reads it from this one window.)
  it('raises the window around a frame whose class is not the global HTMLIFrameElement', () => {
    vi.useFakeTimers()
    const had = Object.getOwnPropertyDescriptor(globalThis, 'HTMLIFrameElement')
    try {
      const desk = createDesk()
      render(
        <DeskProvider desk={desk}>
          <Desktop title={id => TITLES[id]} renderWindow={id => (id === 'notes' ? <iframe title="Message" /> : <p>{`${TITLES[id]} body`}</p>)} />
        </DeskProvider>,
      )
      act(() => desk.open('notes'))
      act(() => desk.open('clock'))
      vi.spyOn(document, 'activeElement', 'get').mockReturnValue(screen.getByTitle('Message'))
      Object.defineProperty(globalThis, 'HTMLIFrameElement', { value: class {}, configurable: true, writable: true })
      act(() => {
        dispatchEvent(new FocusEvent('blur'))
        vi.runOnlyPendingTimers()
      })
      expect(focusedId(desk.getState())).toBe('notes')
    } finally {
      if (had) Object.defineProperty(globalThis, 'HTMLIFrameElement', had)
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
