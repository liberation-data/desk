// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDesk, focusedId } from '../../src/core/index.js'
import { Desktop, DeskProvider, DeskShell, DragProvider, useDraggable, useDragging, useDragSource, useDropTarget } from '../../src/react/index.js'
import type { Accepts } from '../../src/react/index.js'

afterEach(cleanup)

interface Ride {
  readonly name: string
}

const RIDE: Ride = { name: 'Dandenongs loop' }

function Rides() {
  const { dragProps, dragging } = useDraggable<Ride>({ type: 'ride', payload: RIDE, preview: RIDE.name })
  return (
    <p {...dragProps} data-testid="ride">
      {RIDE.name}
      {dragging && ' (lifted)'}
    </p>
  )
}

function MapView() {
  const [drawn, setDrawn] = useState<string>('nothing')
  const { dropProps, over, ready } = useDropTarget<Ride>({ accepts: 'ride', onDrop: drag => setDrawn(`${drag.payload.name} from ${drag.from}`) })
  return (
    <div {...dropProps} data-testid="map">
      <p>{`map: ${drawn}`}</p>
      <p>{`${ready ? 'ready' : 'idle'} ${over ? 'over' : ''}`.trim()}</p>
    </div>
  )
}

function Notes() {
  const { dropProps } = useDropTarget({ accepts: 'document', onDrop: () => {} })
  return <div {...dropProps} data-testid="notes">notes</div>
}

function mount() {
  const desk = createDesk()
  render(
    <DeskShell desk={desk}>
      <Desktop title={id => id} renderWindow={id => (id === 'rides' ? <Rides /> : id === 'map' ? <MapView /> : <Notes />)} />
    </DeskShell>,
  )
  act(() => {
    desk.open('rides')
    desk.open('map')
    desk.open('notes')
  })
  return desk
}

/** jsdom has no layout, so say what is under the pointer. */
const pointAt = (element: HTMLElement | null) => {
  document.elementFromPoint = () => element
}

const pickUp = (from: HTMLElement) => {
  fireEvent.pointerDown(from, { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
}

const moveTo = (x: number, y: number) => {
  act(() => {
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, bubbles: true, cancelable: true }))
  })
}

const release = (x: number, y: number) => {
  act(() => {
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: y, bubbles: true }))
  })
}

beforeEach(() => {
  Element.prototype.setPointerCapture = () => {}
  pointAt(null)
})

describe('dragging between windows', () => {
  it('carries the payload to a target that accepts it, and says where it came from', () => {
    mount()
    pointAt(screen.getByTestId('map'))
    pickUp(screen.getByTestId('ride'))
    moveTo(200, 200)
    release(200, 200)
    expect(screen.getByText('map: Dandenongs loop from rides')).toBeTruthy()
  })

  it('brings the window that took it forward', () => {
    const desk = mount()
    act(() => desk.focus('rides'))
    pointAt(screen.getByTestId('map'))
    pickUp(screen.getByTestId('ride'))
    moveTo(200, 200)
    release(200, 200)
    expect(focusedId(desk.getState())).toBe('map')
  })

  it('marks what could take it, and what it is over', () => {
    mount()
    const map = screen.getByTestId('map')
    pointAt(map)
    pickUp(screen.getByTestId('ride'))
    moveTo(200, 200)
    expect(map.dataset.ready).toBe('true')
    expect(map.dataset.over).toBe('true')
    expect(screen.getByTestId('notes').dataset.ready).toBeUndefined()
    expect(screen.getByText(/\(lifted\)/)).toBeTruthy()
  })

  it('shows what is being carried', () => {
    mount()
    pickUp(screen.getByTestId('ride'))
    moveTo(120, 90)
    const preview = document.querySelector('.desk-drag-preview') as HTMLElement
    expect(preview.textContent).toBe('Dandenongs loop')
    expect(preview.style.left).toBe('120px')
    release(120, 90)
    expect(document.querySelector('.desk-drag-preview')).toBeNull()
  })

  it('drops nothing on a target that does not take it', () => {
    mount()
    pointAt(screen.getByTestId('notes'))
    pickUp(screen.getByTestId('ride'))
    moveTo(200, 200)
    release(200, 200)
    expect(screen.getByText('map: nothing')).toBeTruthy()
  })

  it('does nothing when it is let go over open space', () => {
    mount()
    pointAt(null)
    pickUp(screen.getByTestId('ride'))
    moveTo(400, 400)
    release(400, 400)
    expect(screen.getByText('map: nothing')).toBeTruthy()
  })

  it('is called off by Escape', () => {
    mount()
    pointAt(screen.getByTestId('map'))
    pickUp(screen.getByTestId('ride'))
    moveTo(200, 200)
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    act(() => {
      document.dispatchEvent(escape)
    })
    expect(document.querySelector('.desk-drag-preview')).toBeNull()
    expect(escape.defaultPrevented).toBe(true)
    release(200, 200)
    expect(screen.getByText('map: nothing')).toBeTruthy()
  })

  it('is called off when the browser takes the pointer away', () => {
    mount()
    pointAt(screen.getByTestId('map'))
    pickUp(screen.getByTestId('ride'))
    moveTo(200, 200)
    act(() => {
      document.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }))
    })
    expect(document.querySelector('.desk-drag-preview')).toBeNull()
    expect(screen.queryByText(/\(lifted\)/)).toBeNull()
    release(200, 200)
    expect(screen.getByText('map: nothing')).toBeTruthy()
  })

  it('is not a drag until the pointer has actually moved', () => {
    mount()
    pointAt(screen.getByTestId('map'))
    pickUp(screen.getByTestId('ride'))
    // A shaking hand, as far as a window's title bar allows before it moves the window.
    moveTo(15, 10)
    release(15, 10)
    expect(screen.getByText('map: nothing')).toBeTruthy()
    expect(document.querySelector('.desk-drag-preview')).toBeNull()
  })

  it('is never also a click on the thing it was picked up from', () => {
    mount()
    const ride = screen.getByTestId('ride')
    const clicked = vi.fn()
    ride.addEventListener('click', clicked)
    pointAt(screen.getByTestId('map'))
    pickUp(ride)
    moveTo(200, 200)
    release(200, 200)
    // The browser follows a captured release with a click on the capture target.
    fireEvent.click(ride)
    expect(clicked).not.toHaveBeenCalled()
    // But the next real click is a click.
    return new Promise<void>(resolve =>
      setTimeout(() => {
        fireEvent.click(ride)
        expect(clicked).toHaveBeenCalledOnce()
        resolve()
      }, 5),
    )
  })

  it('stops offering a target once it is gone', () => {
    const desk = mount()
    const map = screen.getByTestId('map')
    act(() => desk.close('map'))
    pointAt(map)
    pickUp(screen.getByTestId('ride'))
    moveTo(200, 200)
    release(200, 200)
    expect(screen.queryByText(/map:/)).toBeNull()
  })
})

describe('dragging one row of a list', () => {
  const RIDES: readonly Ride[] = [{ name: 'Dandenongs loop' }, { name: 'Bay trail' }]

  function RideList() {
    const source = useDragSource<Ride>({ type: 'ride' })
    return (
      <ul>
        {RIDES.map(ride => (
          <li key={ride.name} {...source.dragProps(ride, ride.name)}>
            {ride.name}
          </li>
        ))}
      </ul>
    )
  }

  function Watcher() {
    const drag = useDragging()
    return <p>{drag ? `carrying ${(drag.payload as Ride).name}` : 'carrying nothing'}</p>
  }

  it('carries the row it was picked up from, and every window can see what is carried', () => {
    const desk = createDesk()
    render(
      <DeskShell desk={desk}>
        <Desktop title={id => id} renderWindow={id => (id === 'rides' ? <RideList /> : id === 'map' ? <MapView /> : <Watcher />)} />
      </DeskShell>,
    )
    act(() => {
      desk.open('rides')
      desk.open('map')
      desk.open('watch')
    })
    pointAt(screen.getByTestId('map'))
    pickUp(screen.getByText('Bay trail'))
    moveTo(200, 200)
    expect(screen.getByText('carrying Bay trail')).toBeTruthy()
    release(200, 200)
    expect(screen.getByText('carrying nothing')).toBeTruthy()
    expect(screen.getByText('map: Bay trail from rides')).toBeTruthy()
  })
})

describe('a target inside another', () => {
  function Attachments() {
    const { dropProps } = useDropTarget({ accepts: 'document', onDrop: () => {} })
    return <div {...dropProps} data-testid="attachments">attachments</div>
  }

  // A map with a strip for documents along its foot: a ride let go over the strip still lands on the map.
  function MapWithStrip() {
    const [drawn, setDrawn] = useState('nothing')
    const { dropProps } = useDropTarget<Ride>({ accepts: 'ride', onDrop: drag => setDrawn(drag.payload.name) })
    return (
      <div {...dropProps} data-testid="map">
        <p>{`map: ${drawn}`}</p>
        <Attachments />
      </div>
    )
  }

  it('goes to the nearest target around the pointer that takes it', () => {
    const desk = createDesk()
    render(
      <DeskShell desk={desk}>
        <Desktop title={id => id} renderWindow={id => (id === 'rides' ? <Rides /> : <MapWithStrip />)} />
      </DeskShell>,
    )
    act(() => {
      desk.open('rides')
      desk.open('map')
    })
    pointAt(screen.getByTestId('attachments'))
    pickUp(screen.getByTestId('ride'))
    moveTo(200, 200)
    expect(screen.getByTestId('map').dataset.over).toBe('true')
    release(200, 200)
    expect(screen.getByText('map: Dandenongs loop')).toBeTruthy()
  })
})

describe('what a target takes, and turning either end off', () => {
  function Source({ type, disabled }: { readonly type: string; readonly disabled?: boolean }) {
    const { dragProps } = useDraggable({ type, payload: type, ...(disabled ? { disabled } : {}) })
    return <p {...dragProps} data-testid={type}>{type}</p>
  }

  function Target({ accepts, disabled }: { readonly accepts: Accepts; readonly disabled?: boolean }) {
    const [taken, setTaken] = useState('nothing')
    const { dropProps, ready } = useDropTarget<string>({ accepts, onDrop: drag => setTaken(`${drag.payload} from ${drag.from}`), ...(disabled ? { disabled } : {}) })
    return (
      <div {...dropProps} data-testid="target">
        {`took ${taken}${ready ? ', ready' : ''}`}
      </div>
    )
  }

  const carry = (type: string) => {
    pointAt(screen.getByTestId('target'))
    pickUp(screen.getByTestId(type))
    moveTo(200, 200)
    const shown = screen.getByTestId('target').textContent
    release(200, 200)
    return { shown, took: screen.getByTestId('target').textContent }
  }

  const mountWith = (accepts: Accepts, options: { readonly target?: boolean; readonly source?: boolean } = {}) =>
    render(
      <DeskProvider>
        <Source type="ride" disabled={options.source ?? false} />
        <Source type="bike" />
        <Target accepts={accepts} disabled={options.target ?? false} />
      </DeskProvider>,
    )

  it('takes any of a list of kinds, and says it came from no window when it was picked up outside one', () => {
    mountWith(['ride', 'route'])
    expect(carry('ride')).toEqual({ shown: 'took nothing, ready', took: 'took ride from null' })
    expect(carry('bike').took).toBe('took ride from null')
  })

  it('takes whatever its test passes', () => {
    mountWith(type => type.startsWith('b'))
    expect(carry('ride').took).toBe('took nothing')
    expect(carry('bike').took).toBe('took bike from null')
  })

  it('neither lights up nor takes anything while it is turned off', () => {
    mountWith('ride', { target: true })
    expect(screen.getByTestId('target').hasAttribute('data-desk-drop')).toBe(false)
    expect(carry('ride')).toEqual({ shown: 'took nothing', took: 'took nothing' })
  })

  // Its own error, and its doc, say a DragProvider is enough: a page with no desk can still drag.
  it('carries between a source and a target under a DragProvider alone, with no desk', () => {
    render(
      <DragProvider>
        <Source type="ride" />
        <Target accepts="ride" />
      </DragProvider>,
    )
    expect(carry('ride')).toEqual({ shown: 'took nothing, ready', took: 'took ride from null' })
  })

  it('picks nothing up from a source that is turned off', () => {
    mountWith('ride', { source: true })
    expect(carry('ride')).toEqual({ shown: 'took nothing', took: 'took nothing' })
    expect(document.querySelector('.desk-drag-preview')).toBeNull()
  })

  // The mark is what apps.css gives a grab cursor, no text selection and no touch scrolling: a list whose
  // dragging is off must still scroll under a finger and let its text be selected, as a target turned off unmarks.
  it('leaves a source that is turned off unmarked, so it scrolls and selects as any other element', () => {
    mountWith('ride', { source: true })
    expect(screen.getByTestId('ride').hasAttribute('data-desk-draggable')).toBe(false)
    expect(screen.getByTestId('bike').hasAttribute('data-desk-draggable')).toBe(true)
  })
})
