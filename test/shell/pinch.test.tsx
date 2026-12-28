// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { StrictMode, useRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DESK_PROTOCOL } from '../../src/core/index.js'
import type { AppGesture, AppPinch } from '../../src/core/index.js'
import { createBroadcastRouter } from '../../src/host/index.js'
import { createGestureGate, createPinchFeed, HostOverview, OPEN_SCALE, overviewTiles, pinchOpens, pinchSpeed, pinchZoom, switchKeys } from '../../src/shell/index.js'
import type { HostOverviewProps, OverviewRequest, PinchFeed, ShellWorkspace } from '../../src/shell/index.js'

afterEach(cleanup)

const WORKSPACES: readonly ShellWorkspace[] = [
  { id: 'notes', title: 'Notes', primary: true, state: 'live' },
  { id: 'garage', title: 'Garage', state: 'live' },
]
const SNAPSHOTS = { garage: 'data:image/png;base64,AAAA' }

const p = (phase: AppPinch['phase'], scale: number, velocity?: number): AppPinch => ({ type: 'pinch', phase, scale, ...(velocity === undefined ? {} : { velocity }) })
const wait = (ms: number) => act(() => new Promise(resolve => setTimeout(resolve, ms)))

describe('the pinch, as numbers', () => {
  it('opens one to one, from the start to OPEN_SCALE, and no further either way', () => {
    expect(pinchZoom(1)).toBe(0)
    expect(pinchZoom(1 - (1 - OPEN_SCALE) / 2)).toBeCloseTo(0.5)
    expect(pinchZoom(OPEN_SCALE)).toBe(1)
    expect(pinchZoom(0.1)).toBe(1)
    expect(pinchZoom(1.4)).toBe(0)
  })

  it('settles open past half way or on a quick pinch in, closed otherwise', () => {
    expect(pinchOpens(0.6, 0)).toBe(true)
    expect(pinchOpens(0.4, 0)).toBe(false)
    expect(pinchOpens(0.2, pinchSpeed(-1))).toBe(true)
    expect(pinchOpens(0.9, pinchSpeed(1))).toBe(false)
  })
})

describe('a pinch cut off by its app losing the front', () => {
  /** A host as small as a real one: the router, the gate, and the overlay, with its own cover. */
  function Host({ router, gate, state }: { router: ReturnType<typeof createBroadcastRouter>; gate: { current: ReturnType<typeof createGestureGate> | null }; state: HostState }) {
    const [request, setRequest] = useState<OverviewRequest | null>(null)
    const [covered, setCovered] = useState(false)
    const overview = useRef(false)
    overview.current = request !== null
    gate.current ??= createGestureGate({ swipes: { gesture: () => {}, busy: () => false }, overview: () => overview.current, start: feed => setRequest({ kind: 'pinch', feed }) })
    state.request = request
    state.covered = covered
    void router
    return (
      <HostOverview
        workspaces={WORKSPACES}
        current="notes"
        // The host keeps each capture as its snapshot, as a real one does: the tile then shows it (desk#491).
        snapshots={{ ...SNAPSHOTS, notes: 'data:image/png;base64,CCCC' }}
        request={request}
        reducedMotion={state.reduced}
        onWantCapture={() => Promise.resolve('data:image/png;base64,CCCC')}
        onCover={() => setCovered(true)}
        onArrive={id => (state.arrived.push(id), setCovered(false), setRequest(null))}
        onDismiss={() => (state.dismissed++, setCovered(false), setRequest(null))}
      />
    )
  }
  type HostState = { request: OverviewRequest | null; covered: boolean; arrived: string[]; dismissed: number; reduced: boolean }

  for (const reduced of [false, true]) {
    it(`closes the overview cleanly: no cover left on, no arrive, the gate free again${reduced ? ', under reduced motion' : ''}`, async () => {
      let front: string | null = 'notes'
      const gate: { current: ReturnType<typeof createGestureGate> | null } = { current: null }
      const started: string[] = []
      const router = createBroadcastRouter({
        deliver: () => {},
        front: () => front,
        gesture: (appId, g) => (started.push(`${appId} ${g.type} ${g.phase}`), gate.current?.gesture(g)),
        swipe: () => true,
      })
      router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
      router.register({ id: 'garage', origin: 'http://127.0.0.1:2' })
      const state: HostState = { request: null, covered: false, arrived: [], dismissed: 0, reduced }
      render(<Host router={router} gate={gate} state={state} />)
      const send = (id: string, g: AppPinch) => act(() => void router.receive(id, { desk: DESK_PROTOCOL, kind: 'gesture', gesture: g }))
      await send('notes', p('begin', 1))
      await send('notes', p('move', 0.75))
      await wait(30)
      expect(state.request?.kind).toBe('pinch')
      if (!reduced) expect(state.covered).toBe(true)
      // Another app comes to the front: the router puts the pinch back at its last scale.
      front = 'garage'
      await send('notes', p('move', 0.7))
      expect(started.at(-1)).toBe('notes pinch cancel')
      // It springs back first (at once under reduced motion), then goes.
      await waitFor(() => expect(state.dismissed).toBe(1))
      expect(state.arrived).toEqual([])
      expect(state.covered).toBe(false)
      expect(state.request).toBeNull()
      // The gate is free: the next pinch, from the app in front now, starts.
      await send('garage', p('begin', 1))
      expect(state.request?.kind).toBe('pinch')
    })
  }
})

describe('the gate', () => {
  function gated() {
    let overview = false
    let busy = false
    const swiped: string[] = []
    const feeds: PinchFeed[] = []
    const gate = createGestureGate({
      swipes: { gesture: g => swiped.push(`${g.phase}:${g.delta}`), busy: () => busy },
      overview: () => overview,
      start: feed => feeds.push(feed),
    })
    return { gate, swiped, feeds, set: (o: boolean, b: boolean) => ((overview = o), (busy = b)) }
  }
  const s = (phase: AppGesture['phase'], delta: number): AppGesture => ({ type: 'swipe', phase, delta })

  it('gives each pinch a feed, and passes swipes on', () => {
    const { gate, swiped, feeds } = gated()
    gate.gesture(s('begin', 0))
    gate.gesture(s('end', 10))
    expect(swiped).toEqual(['begin:0', 'end:10'])
    gate.gesture(p('begin', 1))
    gate.gesture(p('move', 0.8))
    expect(feeds).toHaveLength(1)
    expect(feeds[0]!.last()).toEqual(p('move', 0.8))
    gate.gesture(p('end', 0.8))
    gate.gesture(p('begin', 1))
    expect(feeds).toHaveLength(2)
  })

  it('ignores a pinch that starts while a swipe or slide moves or the overview is up, all of it', () => {
    const { gate, feeds, set } = gated()
    for (const [overview, busy] of [[true, false], [false, true]] as const) {
      set(overview, busy)
      gate.gesture(p('begin', 1))
      set(false, false)
      gate.gesture(p('move', 0.5))
      gate.gesture(p('end', 0.5))
    }
    expect(feeds).toEqual([])
  })

  it('ignores a swipe that starts while the overview is up or a pinch is open, all of it', () => {
    const { gate, swiped, feeds, set } = gated()
    set(true, false)
    gate.gesture(s('begin', 0))
    set(false, false)
    gate.gesture(s('move', 50))
    gate.gesture(s('end', 50))
    gate.gesture(p('begin', 1))
    gate.gesture(s('begin', 0))
    gate.gesture(s('move', 20))
    expect(swiped).toEqual([])
    expect(feeds).toHaveLength(1)
  })
})

function mount(overrides: Partial<HostOverviewProps> = {}) {
  const feed = createPinchFeed()
  const order: string[] = []
  const onArrive = vi.fn((id: string) => order.push(`arrive:${id}`))
  const onCover = vi.fn(() => order.push('cover'))
  let answer: (url: string) => void = () => {}
  const onWantCapture = vi.fn((id: string) => {
    order.push(`capture:${id}`)
    return new Promise<string>(resolve => (answer = resolve))
  })
  const props: HostOverviewProps = { workspaces: WORKSPACES, current: 'notes', snapshots: SNAPSHOTS, request: { kind: 'pinch', feed }, onArrive, onCover, onWantCapture, reducedMotion: false, ...overrides }
  render(<HostOverview {...props} />)
  const tile = () => screen.getAllByRole('button', { hidden: true })[0]!
  const capture = () => act(async () => answer('data:image/png;base64,CCCC'))
  return { feed, order, onArrive, onCover, onWantCapture, tile, capture, push: (g: AppPinch) => act(() => feed.push(g)) }
}

describe('a pinch on the overview', () => {
  it('asks for the picture at once, follows the fingers, and covers only once the picture is in', async () => {
    const { push, order, tile, capture, onCover } = mount()
    expect(order).toEqual(['capture:notes'])
    await push(p('begin', 1))
    await push(p('move', 0.9))
    // The fog follows at once; the picture isn't there yet, so nothing covers the live view.
    expect((document.querySelector('.desk-overview-fog') as HTMLElement).style.opacity).toBe(String(pinchZoom(0.9)))
    expect(tile().style.opacity).toBe('0')
    expect(onCover).not.toHaveBeenCalled()
    await capture()
    await waitFor(() => expect(onCover).toHaveBeenCalledTimes(1))
    expect(order).toEqual(['capture:notes', 'cover'])
    expect(tile().style.opacity).toBe('1')
    // Drawn where the fingers have taken it: a little smaller than the desktop.
    const scale = Number(/scale\(([\d.]+)\)/.exec(tile().style.transform)![1])
    expect(scale).toBeCloseTo(overviewTiles(2, { zoom: pinchZoom(0.9), centre: 0, fog: 1, opacity: 1 }, 1)[0]!.scale, 3)
    await push(p('move', 0.8))
    expect((document.querySelector('.desk-overview-fog') as HTMLElement).style.opacity).toBe(String(pinchZoom(0.8)))
  })

  it('settles open past half way, and says so', async () => {
    const { push, capture, onArrive } = mount()
    await capture()
    await push(p('begin', 1))
    await push(p('move', 0.7))
    await push(p('end', 0.7, 0))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Overview, 2 workspaces'), { timeout: 2000 })
    expect((document.querySelector('.desk-overview-fog') as HTMLElement).style.opacity).toBe('1')
    expect(onArrive).not.toHaveBeenCalled()
  })

  it('shows no hint of the switching keys once open: only an overview opened from a button does (#225)', async () => {
    const { push, capture } = mount({ keysHint: switchKeys('linux') })
    await capture()
    await push(p('begin', 1))
    await push(p('move', 0.7))
    await push(p('end', 0.7, 0))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Overview, 2 workspaces'), { timeout: 2000 })
    expect(document.querySelector('.desk-overview-hint')).toBeNull()
  })

  it('settles closed short of half way, back into the current workspace', async () => {
    const { push, capture, onArrive, order } = mount()
    await capture()
    await push(p('begin', 1))
    await push(p('move', 0.9))
    await push(p('end', 0.9, 0))
    await waitFor(() => expect(onArrive).toHaveBeenCalledWith('notes'), { timeout: 2000 })
    expect(order.indexOf('cover')).toBeLessThan(order.indexOf('arrive:notes'))
  })

  it('opens on a quick pinch from a short way, once the picture is in', async () => {
    const { push, capture } = mount()
    await push(p('begin', 1))
    await push(p('move', 0.95))
    await push(p('end', 0.95, -1.2))
    await wait(30)
    expect(screen.getByRole('status').textContent).toBe('')
    await capture()
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Overview, 2 workspaces'), { timeout: 2000 })
  })

  it('is dismissed on a cancel, without waiting for the picture or covering after', async () => {
    const onDismiss = vi.fn()
    const { push, onArrive, onCover, capture } = mount({ onDismiss })
    await push(p('begin', 1))
    await push(p('move', 0.7))
    await push(p('cancel', 0.7))
    // Only the fog had followed: it eases out, then the overlay is dismissed.
    expect(onDismiss).not.toHaveBeenCalled()
    await waitFor(() => expect(onDismiss).toHaveBeenCalledTimes(1))
    expect((document.querySelector('.desk-overview-fog') as HTMLElement).style.opacity).toBe('0')
    await capture()
    await wait(30)
    expect(onCover).not.toHaveBeenCalled()
    expect(onArrive).not.toHaveBeenCalled()
  })

  it('arrives back at the current workspace on a cancel, for a host with no onDismiss', async () => {
    const { push, onArrive } = mount()
    await push(p('begin', 1))
    await push(p('move', 0.7))
    await push(p('cancel', 0.7))
    await waitFor(() => expect(onArrive).toHaveBeenCalledWith('notes'))
  })

  it('catches up with a pinch that began before the overlay did', async () => {
    const feed = createPinchFeed()
    feed.push(p('begin', 1))
    feed.push(p('move', 0.8))
    const { tile } = (() => {
      render(<HostOverview workspaces={WORKSPACES} current="notes" snapshots={SNAPSHOTS} request={{ kind: 'pinch', feed }} onArrive={() => {}} reducedMotion={false} />)
      return { tile: () => screen.getAllByRole('button', { hidden: true })[0]! }
    })()
    expect((document.querySelector('.desk-overview-fog') as HTMLElement).style.opacity).toBe(String(pinchZoom(0.8)))
    expect(tile()).toBeTruthy()
  })

  it('takes up the rest of the pinch when its events come to the overlay, on top now, and ends it on a pause', async () => {
    const { push, capture, onArrive } = mount()
    await capture()
    await push(p('begin', 1))
    await push(p('move', 0.9))
    const layer = document.querySelector('.desk-overview')!
    for (let i = 0; i < 6; i++) {
      const event = new WheelEvent('wheel', { deltaY: 10, ctrlKey: true, bubbles: true, cancelable: true })
      act(() => void layer.dispatchEvent(event))
      expect(event.defaultPrevented).toBe(true)
      await wait(10)
    }
    // From 0.9 on, pinched in by e^(-0.6): well past half way.
    expect((document.querySelector('.desk-overview-fog') as HTMLElement).style.opacity).toBe(String(pinchZoom(0.9 * Math.exp(-0.6))))
    // The app's end says only that its events stopped: not the pinch's.
    await push(p('end', 0.9, 0))
    expect(onArrive).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Overview, 2 workspaces'), { timeout: 2000 })
  })

  it('settles open on a quick pinch ended by the overlay’s own pause, with the overlay’s speed', async () => {
    const { push, capture, onArrive } = mount()
    await capture()
    await push(p('begin', 1))
    await push(p('move', 0.97))
    const layer = document.querySelector('.desk-overview')!
    // Quick and short: 0.97 to about 0.88 in 30 ms, well short of half way.
    for (let i = 0; i < 3; i++) {
      act(() => void layer.dispatchEvent(new WheelEvent('wheel', { deltaY: 3, ctrlKey: true, bubbles: true, cancelable: true })))
      await wait(10)
    }
    expect(pinchZoom(0.97 * Math.exp(-0.09))).toBeLessThan(0.5)
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Overview, 2 workspaces'), { timeout: 2000 })
    expect(onArrive).not.toHaveBeenCalled()
  })

  it('owns a pinch it took over: the app’s late cancel is not the pinch’s, and its own pause settles it', async () => {
    const onDismiss = vi.fn()
    const { push, capture, onArrive } = mount({ onDismiss })
    await capture()
    await push(p('begin', 1))
    await push(p('move', 0.9))
    const layer = document.querySelector('.desk-overview')!
    for (let i = 0; i < 4; i++) {
      act(() => void layer.dispatchEvent(new WheelEvent('wheel', { deltaY: 10, ctrlKey: true, bubbles: true, cancelable: true })))
      await wait(10)
    }
    // The app's view, hidden by the cover, lost focus and put its run back: stale, the overlay has the pinch.
    await push(p('cancel', 0.9))
    expect(onDismiss).not.toHaveBeenCalled()
    // Its own pause ends it, well past half way: open.
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Overview, 2 workspaces'), { timeout: 2000 })
    expect(onDismiss).not.toHaveBeenCalled()
    expect(onArrive).not.toHaveBeenCalled()
  })

  it('is put back when the window loses focus while it has the pinch, and the app’s later end settles nothing', async () => {
    const onDismiss = vi.fn()
    const { push, capture, onArrive } = mount({ onDismiss })
    await capture()
    await push(p('begin', 1))
    await push(p('move', 0.9))
    const layer = document.querySelector('.desk-overview')!
    act(() => void layer.dispatchEvent(new WheelEvent('wheel', { deltaY: 10, ctrlKey: true, bubbles: true, cancelable: true })))
    act(() => void window.dispatchEvent(new Event('blur')))
    // The picture springs back to full size first.
    expect(onDismiss).not.toHaveBeenCalled()
    await waitFor(() => expect(onDismiss).toHaveBeenCalledTimes(1))
    expect(Number(/scale\(([\d.]+)\)/.exec((screen.getAllByRole('button', { hidden: true })[0] as HTMLElement).style.transform)![1])).toBeCloseTo(1, 3)
    await push(p('end', 0.5, 0))
    await wait(300)
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(onArrive).not.toHaveBeenCalled()
  })

  it('keeps a ctrl+wheel on it from zooming the page, after the pinch and in an overview opened otherwise', async () => {
    const { push, capture } = mount()
    await capture()
    await push(p('begin', 1))
    await push(p('end', 0.5, 0))
    const later = new WheelEvent('wheel', { deltaY: 10, ctrlKey: true, bubbles: true, cancelable: true })
    act(() => void document.querySelector('.desk-overview')!.dispatchEvent(later))
    expect(later.defaultPrevented).toBe(true)
    cleanup()
    render(<HostOverview workspaces={WORKSPACES} current="notes" snapshots={SNAPSHOTS} request={{ kind: 'open' }} onArrive={() => {}} reducedMotion={false} />)
    const opened = new WheelEvent('wheel', { deltaY: 10, ctrlKey: true, bubbles: true, cancelable: true })
    act(() => void document.querySelector('.desk-overview')!.dispatchEvent(opened))
    expect(opened.defaultPrevented).toBe(true)
  })

  it('leaves an overview a pinch opened its own wheels: a sideways one is not taken from the browser', async () => {
    const { push, capture } = mount()
    await capture()
    await push(p('begin', 1))
    await push(p('end', 0.5, 0))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Overview, 2 workspaces'), { timeout: 2000 })
    const sideways = new WheelEvent('wheel', { deltaX: 40, bubbles: true, cancelable: true })
    act(() => void document.querySelector('.desk-overview')!.dispatchEvent(sideways))
    expect(sideways.defaultPrevented).toBe(false)
  })

  it('under StrictMode covers once and opens once, the first run’s capture and listener stopped', async () => {
    const feed = createPinchFeed()
    let answer: (url: string) => void = () => {}
    const onWantCapture = vi.fn(() => new Promise<string>(resolve => (answer = resolve)))
    const onCover = vi.fn()
    const onArrive = vi.fn()
    render(
      <StrictMode>
        <HostOverview workspaces={WORKSPACES} current="notes" snapshots={SNAPSHOTS} request={{ kind: 'pinch', feed }} onWantCapture={onWantCapture} onCover={onCover} onArrive={onArrive} reducedMotion={false} />
      </StrictMode>,
    )
    await act(async () => answer('data:image/png;base64,CCCC'))
    act(() => feed.push(p('begin', 1)))
    act(() => feed.push(p('end', 0.5, 0)))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Overview, 2 workspaces'), { timeout: 2000 })
    await wait(400)
    expect(onCover).toHaveBeenCalledTimes(1)
    expect(onArrive).not.toHaveBeenCalled()
  })

  it('says nothing more once unmounted or cleared mid-pinch', async () => {
    const onDismiss = vi.fn()
    const feed = createPinchFeed()
    const onCover = vi.fn()
    const onArrive = vi.fn()
    const view = render(<HostOverview workspaces={WORKSPACES} current="notes" snapshots={SNAPSHOTS} request={{ kind: 'pinch', feed }} onWantCapture={() => Promise.resolve('data:image/png;base64,CCCC')} onCover={onCover} onArrive={onArrive} onDismiss={onDismiss} reducedMotion={false} />)
    act(() => feed.push(p('begin', 1)))
    const layer = document.querySelector('.desk-overview')!
    act(() => void layer.dispatchEvent(new WheelEvent('wheel', { deltaY: 10, ctrlKey: true, bubbles: true, cancelable: true })))
    view.rerender(<HostOverview workspaces={WORKSPACES} current="notes" snapshots={SNAPSHOTS} request={null} onArrive={onArrive} reducedMotion={false} />)
    act(() => feed.push(p('end', 0.5, 0)))
    await wait(300)
    view.unmount()
    expect(onCover).not.toHaveBeenCalled()
    expect(onArrive).not.toHaveBeenCalled()
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('let go short when the overlay is not visible, is dismissed with nothing covered', async () => {
    const onDismiss = vi.fn()
    const { push, capture, onCover } = mount({ visible: false, onDismiss })
    await capture()
    await push(p('begin', 1))
    await push(p('move', 0.9))
    await push(p('end', 0.9, 0))
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(onCover).not.toHaveBeenCalled()
  })

  it('under StrictMode, dismisses once a pinch that was over before the overlay began', async () => {
    const feed = createPinchFeed()
    feed.push(p('begin', 1))
    feed.push(p('end', 0.95, 0))
    const onDismiss = vi.fn()
    render(
      <StrictMode>
        <HostOverview workspaces={WORKSPACES} current="notes" snapshots={SNAPSHOTS} request={{ kind: 'pinch', feed }} onWantCapture={() => new Promise<string>(() => {})} onArrive={() => {}} onDismiss={onDismiss} reducedMotion={false} />
      </StrictMode>,
    )
    await wait(20)
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('jumps open with no motion when the overlay is not visible', async () => {
    const { push, capture, onCover } = mount({ visible: false })
    await capture()
    await push(p('begin', 1))
    await push(p('move', 0.7))
    await push(p('end', 0.7, 0))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Overview, 2 workspaces'))
    expect(onCover).toHaveBeenCalledTimes(1)
    expect((document.querySelector('.desk-overview-fog') as HTMLElement).style.opacity).toBe('1')
  })

  it('follows a spread back toward the desktop on the overlay, and settles closed', async () => {
    const { push, capture, onArrive } = mount()
    await capture()
    await push(p('begin', 1))
    await push(p('move', 0.7))
    const layer = document.querySelector('.desk-overview')!
    // Spread back: from 0.7 to about 0.95, past half way the other way.
    for (let i = 0; i < 3; i++) {
      act(() => void layer.dispatchEvent(new WheelEvent('wheel', { deltaY: -10, ctrlKey: true, bubbles: true, cancelable: true })))
      await wait(10)
    }
    expect(Number((document.querySelector('.desk-overview-fog') as HTMLElement).style.opacity)).toBeCloseTo(pinchZoom(0.7 * Math.exp(0.3)), 6)
    // The app's own end, at the scale it last saw, is not the pinch's: the overlay has it now.
    await push(p('end', 0.7, 0))
    await waitFor(() => expect(onArrive).toHaveBeenCalledWith('notes'), { timeout: 2000 })
  })

  it('let go short before the picture came, is dismissed with nothing covered', async () => {
    const onDismiss = vi.fn()
    const { push, onCover, onArrive, capture } = mount({ onDismiss })
    await push(p('begin', 1))
    await push(p('move', 0.9))
    await push(p('end', 0.9, 0))
    // Only the fog had followed: it eases out first.
    expect(onDismiss).not.toHaveBeenCalled()
    await waitFor(() => expect(onDismiss).toHaveBeenCalledTimes(1))
    expect((document.querySelector('.desk-overview-fog') as HTMLElement).style.opacity).toBe('0')
    await capture()
    await wait(30)
    expect(onCover).not.toHaveBeenCalled()
    expect(onArrive).not.toHaveBeenCalled()
  })

  it('keeps a later pinch’s wait for its picture when an earlier pinch’s capture comes in late', async () => {
    const feed1 = createPinchFeed()
    const answers: ((url: string) => void)[] = []
    const onWantCapture = vi.fn(() => new Promise<string>(resolve => answers.push(resolve)))
    const onDismiss = vi.fn()
    const onCover = vi.fn()
    const props = { workspaces: WORKSPACES, current: 'notes', onWantCapture, onCover, onDismiss, onArrive: () => {}, reducedMotion: false }
    const view = render(<HostOverview {...props} snapshots={SNAPSHOTS} request={{ kind: 'pinch', feed: feed1 }} />)
    // The first is let go short before its picture: dismissed. The second begins, and watches `snapshots`.
    act(() => feed1.push(p('begin', 1)))
    act(() => feed1.push(p('end', 0.95, 0)))
    expect(onDismiss).toHaveBeenCalledTimes(1)
    const feed2 = createPinchFeed()
    const second = { kind: 'pinch', feed: feed2 } as const
    view.rerender(<HostOverview {...props} snapshots={SNAPSHOTS} request={second} />)
    act(() => feed2.push(p('begin', 1)))
    act(() => feed2.push(p('move', 0.8)))
    // The first's capture comes in late; then the second's picture arrives in `snapshots`, before its promise.
    await act(async () => answers[0]!('data:image/png;base64,OLD'))
    view.rerender(<HostOverview {...props} snapshots={{ ...SNAPSHOTS, notes: 'data:image/png;base64,NEW' }} request={second} />)
    // Two frames on, once its picture is painted (desk#491).
    await wait(50)
    // Covered by the snapshot, well inside CAPTURE_WAIT_MS: the second's hook was still listening.
    expect(onCover).toHaveBeenCalledTimes(1)
  })

  describe('under reduced motion', () => {
    it('follows nothing, and fades open', async () => {
      const { push, capture, tile } = mount({ reducedMotion: true })
      await capture()
      await push(p('begin', 1))
      await push(p('move', 0.7))
      expect(tile().style.opacity).toBe('0')
      await push(p('end', 0.7, 0))
      await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Overview, 2 workspaces'), { timeout: 2000 })
      expect(tile().style.transform).toContain(`scale(${overviewTiles(2, { zoom: 1, centre: 0, fog: 1, opacity: 1 }, 1)[0]!.scale})`)
    })

    it('let go short, is dismissed with nothing covered: nothing was shown', async () => {
      const onDismiss = vi.fn()
      const { push, capture, onCover, onArrive } = mount({ reducedMotion: true, onDismiss })
      await capture()
      await push(p('begin', 1))
      await push(p('move', 0.9))
      await push(p('end', 0.9, 0))
      expect(onDismiss).toHaveBeenCalledTimes(1)
      expect(onCover).not.toHaveBeenCalled()
      expect(onArrive).not.toHaveBeenCalled()
    })

    it('closes at once', async () => {
      const { push, capture, onArrive } = mount({ reducedMotion: true })
      await capture()
      await push(p('begin', 1))
      await push(p('move', 0.9))
      await push(p('end', 0.9, 0))
      expect(onArrive).toHaveBeenCalledWith('notes')
    })
  })
})
