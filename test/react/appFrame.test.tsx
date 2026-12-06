// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDesk, focusedId, MAX_TOPIC } from '../../src/core/index.js'
import type { Desk } from '../../src/core/index.js'
import { AppFrame, Desktop, DeskShell, useBus, useDraggable, withAppBridge } from '../../src/react/index.js'
import type { Bus } from '../../src/core/index.js'

/*
 * The host side of the bridge. jsdom does not run a sandboxed frame's scripts, so
 * the app is played by hand: its messages are dispatched as if they came from the
 * frame's window, and what the host sends it is caught on that window.
 */

afterEach(cleanup)

let bus: Bus
function Capture() {
  bus = useBus()
  return null
}

function mount(props: Partial<Parameters<typeof AppFrame>[0]> = {}): { desk: Desk; frame: HTMLIFrameElement; sent: ReturnType<typeof vi.fn> } {
  const desk = createDesk()
  render(
    <DeskShell desk={desk}>
      <Capture />
      <Desktop
        title={id => id}
        renderWindow={id =>
          id === 'card' ? (
            <AppFrame title="Ride card" srcDoc="<p>card</p>" listens={['ride.*']} says={['ride.selected']} accepts="ride" opens={['map']} {...props} />
          ) : (
            <p>{id}</p>
          )
        }
      />
    </DeskShell>,
  )
  act(() => desk.open('card'))
  const frame = document.querySelector('iframe') as HTMLIFrameElement
  const sent = vi.fn()
  ;(frame.contentWindow as Window).postMessage = sent as unknown as Window['postMessage']
  return { desk, frame, sent }
}

/** A message as if the app inside the frame sent it. */
const fromApp = (frame: HTMLIFrameElement, data: unknown) =>
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data, source: frame.contentWindow }))
  })

beforeEach(() => {
  vi.restoreAllMocks()
})

describe('AppFrame', () => {
  it('runs the app sandboxed: scripts, but no same-origin access', () => {
    const { frame } = mount()
    expect(frame.getAttribute('title')).toBe('Ride card')
    const sandbox = frame.getAttribute('sandbox') ?? ''
    expect(sandbox).toContain('allow-scripts')
    expect(sandbox).not.toContain('allow-same-origin')
  })

  it('says hello when the app is ready, with what it was granted', () => {
    const { frame, sent } = mount()
    fromApp(frame, { desk: 1, kind: 'ready' })
    expect(sent).toHaveBeenCalledWith({ desk: 1, kind: 'hello', window: 'card', listens: ['ride.*'], says: ['ride.selected'], theme: null }, '*')
  })

  it('passes on the topics it may hear, and nothing else', () => {
    const { sent } = mount()
    act(() => {
      bus.publish('ride.selected', { name: 'Dandenongs loop' }, { from: 'rides' })
      bus.publish('part.worn', { name: 'Chain' }, { from: 'parts' })
    })
    expect(sent).toHaveBeenCalledTimes(1)
    expect(sent).toHaveBeenCalledWith({ desk: 1, kind: 'event', topic: 'ride.selected', payload: { name: 'Dandenongs loop' }, from: 'rides' }, '*')
  })

  it('publishes what the app says on a granted topic, stamped with its window', () => {
    const { frame } = mount()
    const heard = vi.fn()
    act(() => {
      bus.subscribe('ride.selected', heard)
    })
    fromApp(frame, { desk: 1, kind: 'publish', topic: 'ride.selected', payload: { name: 'Beach Road bunch' } })
    expect(heard).toHaveBeenCalledWith(expect.objectContaining({ topic: 'ride.selected', from: 'card', payload: { name: 'Beach Road bunch' } }))
  })

  it('drops anything the app says on a topic it was not granted', () => {
    const { frame } = mount()
    const heard = vi.fn()
    act(() => {
      bus.subscribe('*', heard)
    })
    fromApp(frame, { desk: 1, kind: 'publish', topic: 'account.delete', payload: {} })
    expect(heard).not.toHaveBeenCalled()
  })

  it('drops a topic longer than MAX_TOPIC, even under a granted branch', () => {
    const { frame } = mount({ says: ['ride.*'] })
    const heard = vi.fn()
    act(() => {
      bus.subscribe('*', heard)
    })
    fromApp(frame, { desk: 1, kind: 'publish', topic: `ride.${'x'.repeat(MAX_TOPIC)}`, payload: {} })
    expect(heard).not.toHaveBeenCalled()
    fromApp(frame, { desk: 1, kind: 'publish', topic: 'ride.x', payload: {} })
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it('does not echo the app its own words', () => {
    const { frame, sent } = mount()
    fromApp(frame, { desk: 1, kind: 'publish', topic: 'ride.selected', payload: {} })
    expect(sent).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'event' }), '*')
  })

  it('ignores messages that do not come from its own frame', () => {
    mount()
    const heard = vi.fn()
    act(() => {
      bus.subscribe('*', heard)
    })
    act(() => {
      window.dispatchEvent(new MessageEvent('message', { data: { desk: 1, kind: 'publish', topic: 'ride.selected', payload: {} }, source: window }))
    })
    expect(heard).not.toHaveBeenCalled()
  })

  it('ignores messages in another protocol', () => {
    const { frame } = mount()
    const heard = vi.fn()
    act(() => {
      bus.subscribe('*', heard)
    })
    fromApp(frame, { desk: 2, kind: 'publish', topic: 'ride.selected', payload: {} })
    fromApp(frame, 'ride.selected')
    expect(heard).not.toHaveBeenCalled()
  })

  it('opens a window the app may ask for, and only that', () => {
    const { desk, frame } = mount()
    fromApp(frame, { desk: 1, kind: 'open', window: 'map' })
    expect(focusedId(desk.getState())).toBe('map')
    fromApp(frame, { desk: 1, kind: 'open', window: 'settings' })
    expect(desk.getState().windows.map(w => w.id)).not.toContain('settings')
  })

  it('keeps an event it cannot pass to the app from the rest of the desk, which still hears it', () => {
    const { sent } = mount()
    // As a browser's postMessage does: what cannot be cloned throws, here inside the bus's delivery.
    sent.mockImplementation((message: unknown) => void structuredClone(message))
    const after = vi.fn()
    bus.subscribe('ride.*', after)
    const payload = { name: 'Dandenongs loop', onPick: () => {} }
    expect(() => act(() => void bus.publish('ride.selected', payload, { from: 'rides' }))).not.toThrow()
    expect(sent).toHaveBeenCalledTimes(1)
    expect(after).toHaveBeenCalledWith(expect.objectContaining({ payload }))
  })

  it('makes its window a drop target for the types it accepts', () => {
    mount()
    expect(document.querySelector('.desk-app-frame')?.hasAttribute('data-desk-drop')).toBe(true)
  })

  it('passes what is dropped on it to the app, with its type and where it came from', () => {
    cleanup()
    const desk = createDesk()
    function Rides() {
      const { dragProps } = useDraggable({ type: 'ride', payload: { name: 'Dandenongs loop' }, preview: 'Dandenongs loop' })
      return <p {...dragProps} data-testid="ride">ride</p>
    }
    render(
      <DeskShell desk={desk}>
        <Desktop
          title={id => id}
          renderWindow={id => (id === 'rides' ? <Rides /> : <AppFrame title="Ride card" srcDoc="<p>card</p>" accepts="ride" />)}
        />
      </DeskShell>,
    )
    act(() => {
      desk.open('rides')
      desk.open('card')
    })
    const sent = vi.fn()
    const frame = document.querySelector('iframe') as HTMLIFrameElement
    ;(frame.contentWindow as Window).postMessage = sent as unknown as Window['postMessage']
    Element.prototype.setPointerCapture = () => {}
    document.elementFromPoint = () => document.querySelector('.desk-app-frame')
    fireEvent.pointerDown(screen.getByTestId('ride'), { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    act(() => {
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 200, clientY: 200, bubbles: true, cancelable: true }))
    })
    // While something is carried the frame lets the pointer through, so the desk sees it over the app.
    expect(frame.style.pointerEvents).toBe('none')
    act(() => {
      document.dispatchEvent(new PointerEvent('pointerup', { clientX: 200, clientY: 200, bubbles: true }))
    })
    expect(sent).toHaveBeenCalledWith({ desk: 1, kind: 'drop', type: 'ride', payload: { name: 'Dandenongs loop' }, from: 'rides' }, '*')
    expect(frame.style.pointerEvents).toBe('auto')
    // The click a drag's release makes is swallowed: made here, so the next test's click is not.
    fireEvent.click(document.body)
    delete (document as { elementFromPoint?: unknown }).elementFromPoint
  })

  it('stops hearing its frame and the bus once it is gone', () => {
    const { frame, sent } = mount()
    const removed = vi.spyOn(window, 'removeEventListener')
    const contentWindow = frame.contentWindow
    cleanup()
    expect(removed).toHaveBeenCalledWith('message', expect.any(Function))
    const heard = vi.fn()
    bus.subscribe('*', heard)
    act(() => {
      window.dispatchEvent(new MessageEvent('message', { data: { desk: 1, kind: 'publish', topic: 'ride.selected', payload: {} }, source: contentWindow }))
      bus.publish('ride.selected', {}, { from: 'rides' })
    })
    expect(heard).toHaveBeenCalledTimes(1)
    expect(sent).not.toHaveBeenCalled()
  })

  it('follows its grants as they change: one taken away stops at once', () => {
    cleanup()
    const desk = createDesk()
    function Narrowing() {
      const [wide, setWide] = useState(true)
      return (
        <>
          <button type="button" onClick={() => setWide(false)}>Narrow</button>
          <Capture />
          <AppFrame
            title="Ride card"
            src="https://app.example/card"
            sandbox="allow-scripts"
            listens={wide ? ['ride.*'] : ['part.*']}
            says={wide ? ['ride.selected'] : []}
            opens={wide ? ['map'] : []}
          />
        </>
      )
    }
    render(
      <DeskShell desk={desk}>
        <Desktop title={id => id} renderWindow={() => <Narrowing />} />
      </DeskShell>,
    )
    act(() => desk.open('card'))
    const frame = document.querySelector('iframe') as HTMLIFrameElement
    expect(frame.getAttribute('src')).toBe('https://app.example/card')
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
    const sent = vi.fn()
    ;(frame.contentWindow as Window).postMessage = sent as unknown as Window['postMessage']
    fireEvent.click(screen.getByRole('button', { name: 'Narrow' }))
    const heard = vi.fn()
    act(() => {
      bus.subscribe('ride.selected', heard)
    })
    fromApp(frame, { desk: 1, kind: 'publish', topic: 'ride.selected', payload: {} })
    fromApp(frame, { desk: 1, kind: 'open', window: 'map' })
    act(() => {
      bus.publish('ride.selected', { name: 'Dandenongs loop' }, { from: 'rides' })
      bus.publish('part.worn', { name: 'Chain' }, { from: 'parts' })
    })
    fromApp(frame, { desk: 1, kind: 'ready' })
    expect(heard.mock.calls.map(([event]) => event.from)).toEqual(['rides'])
    expect(desk.getState().windows.map(w => w.id)).not.toContain('map')
    expect(sent.mock.calls.map(([message]) => message.kind === 'event' ? message.topic : message.kind)).toEqual(['part.worn', 'hello'])
    expect(sent).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'hello', listens: ['part.*'], says: [] }), '*')
  })

  it('is no drop target when it accepts nothing', () => {
    cleanup()
    const desk = createDesk()
    render(
      <DeskShell desk={desk}>
        <Desktop title={id => id} renderWindow={() => <AppFrame title="Clock" srcDoc="<p>12:00</p>" />} />
      </DeskShell>,
    )
    act(() => desk.open('clock'))
    expect(document.querySelector('.desk-app-frame')?.getAttribute('data-desk-drop')).toBeNull()
  })
})

describe('withAppBridge', () => {
  it('puts the bridge at the top of the head', () => {
    const page = withAppBridge('<html><head><title>Card</title></head><body></body></html>')
    expect(page.indexOf('<script>')).toBeLessThan(page.indexOf('<title>'))
    expect(page).toContain("kind: 'ready'")
  })

  it('works on a fragment with no head', () => {
    expect(withAppBridge('<p>hello</p>').startsWith('<script>')).toBe(true)
  })
})

describe('AppFrame and the desk’s look', () => {
  const LIGHT = { mode: 'light' as const, tokens: { '--sb-bg-dark': '#eef1f6', '--sb-accent': '#336699' } }
  const DARK = { mode: 'dark' as const, tokens: { '--sb-bg-dark': '#07090f', '--sb-accent': '#625fff' } }

  it('offers the theme in its hello, so an app is themed before it draws', () => {
    const { frame, sent } = mount({ theme: LIGHT })
    fromApp(frame, { desk: 1, kind: 'ready' })
    expect(sent).toHaveBeenCalledWith(expect.objectContaining({ kind: 'hello', theme: LIGHT }), '*')
  })

  it('sends it again when it changes, because a person switching theme switched the app too', () => {
    const sent = vi.fn()
    const desk = createDesk()
    function Switcher() {
      const [theme, setTheme] = useState(LIGHT as typeof LIGHT | typeof DARK)
      return (
        <>
          <button type="button" onClick={() => setTheme(DARK)}>Dark</button>
          <AppFrame title="Ride card" srcDoc="<p>card</p>" theme={theme} />
        </>
      )
    }
    render(
      <DeskShell desk={desk}>
        <Desktop title={id => id} renderWindow={() => <Switcher />} />
      </DeskShell>,
    )
    act(() => desk.open('card'))
    const frame = document.querySelector('iframe') as HTMLIFrameElement
    Object.defineProperty(frame, 'contentWindow', { value: { postMessage: sent }, configurable: true })
    fromApp(frame, { desk: 1, kind: 'ready' })
    sent.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }))
    expect(sent).toHaveBeenCalledWith({ desk: 1, kind: 'theme', theme: DARK }, '*')
  })

  it('says nothing about the theme when it was given none', () => {
    const { frame, sent } = mount()
    fromApp(frame, { desk: 1, kind: 'ready' })
    sent.mockClear()
    expect(sent).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'theme' }), '*')
  })
})
