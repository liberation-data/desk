// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CAPTURE_WAIT_MS, createPinchFeed, HostOverview, overviewTiles, switchKeys, ZOOM_ACROSS_MS, ZOOM_IN_MS, ZOOM_OUT_MS, ZOOM_SLIDE_MS } from '../../src/shell/index.js'
import { overviewPhase } from '../../src/shell/HostOverview.js'
import type { HostOverviewProps, OverviewRequest, ShellWorkspace } from '../../src/shell/index.js'
import { heldFrames } from './heldFrames.js'

// Two animation frames and a little: onCover is told once the page has painted what covers the views (desk#491).
const PAINTED_MS = 40

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const WORKSPACES: readonly ShellWorkspace[] = [
  { id: 'notes', title: 'Notes', primary: true, state: 'live' },
  { id: 'garage', title: 'Garage', state: 'live' },
  { id: 'mail', title: 'Mail', state: 'discarded' },
]

const SNAPSHOTS = { garage: 'data:image/png;base64,AAAA', mail: 'data:image/png;base64,BBBB' }

function mount(request: OverviewRequest | null, overrides: Partial<HostOverviewProps> = {}) {
  const onArrive = vi.fn()
  const onCover = vi.fn()
  const onWantCapture = vi.fn()
  const props: HostOverviewProps = { workspaces: WORKSPACES, current: 'notes', snapshots: SNAPSHOTS, request, onArrive, onCover, onWantCapture, reducedMotion: false, ...overrides }
  const view = render(<HostOverview {...props} />)
  return { onArrive, onCover, onWantCapture, unmount: view.unmount, rerender: (more: Partial<HostOverviewProps>) => view.rerender(<HostOverview {...props} {...more} />) }
}

const tilesOf = () => within(screen.getByRole('dialog', { name: 'Overview' })).getAllByRole('button')
const wait = (ms: number) => act(() => new Promise(resolve => setTimeout(resolve, ms)))
const isOpen = () => waitFor(() => expect(screen.getByRole('status').textContent).toBe('Overview, 3 workspaces'), { timeout: 2000 })

describe('the overview overlay', () => {
  it('keeps the page phase of the one showing when another mounts or goes (one to a page)', () => {
    const pose = { zoom: 1, centre: 0, fog: 1, opacity: 1 }
    const first = mount(null, { pose })
    expect(overviewPhase()).toBe('pinching')
    // A second that shows nothing, mounting and going while the first shows, changes nothing.
    mount(null).unmount()
    expect(overviewPhase()).toBe('pinching')
    // The first going while a second shows: the second's phase stays.
    const second = mount(null, { pose })
    first.unmount()
    expect(overviewPhase()).toBe('pinching')
    second.unmount()
    expect(overviewPhase()).toBe('closed')
  })

  it('draws nothing with no request', () => {
    mount(null)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows each workspace’s picture, or for one with none its icon and name', () => {
    const icon = 'data:image/png;base64,AAAA'
    mount({ kind: 'open' }, { workspaces: WORKSPACES.map(w => (w.id === 'notes' ? { ...w, icon } : w)), snapshots: { garage: SNAPSHOTS.garage } })
    const [notes, garage, mail] = tilesOf()
    expect(notes!.querySelector('.desk-overview-note strong')!.textContent).toBe('Notes')
    expect(notes!.querySelector('.desk-overview-note-icon')!.getAttribute('src')).toBe(icon)
    expect(garage!.querySelector('img')!.getAttribute('src')).toBe(SNAPSHOTS.garage)
    expect(garage!.querySelector('.desk-overview-note')).toBeNull()
    // No icon: the name alone.
    expect(mail!.querySelector('.desk-overview-note strong')!.textContent).toBe('Mail')
    expect(mail!.querySelector('img')).toBeNull()
    // Still named by its title alone, and nothing inside it takes focus.
    expect(notes!.getAttribute('aria-label')).toBe('Notes')
    expect(notes!.querySelector('.desk-overview-note')!.getAttribute('aria-hidden')).toBe('true')
    expect(notes!.querySelectorAll('a, button, input, [tabindex]').length).toBe(0)
  })
})

describe('the overview when the host draws the wallpaper', () => {
  it('draws the wallpaper under each tile’s picture, placed by the page’s edges around the desktop area', () => {
    mount({ kind: 'open' }, { drawsWallpaper: true, insets: { top: 32, right: 0, bottom: 0, left: 72 } })
    const layer = screen.getByRole('dialog', { name: 'Overview' })
    expect(layer.hasAttribute('data-draws-wallpaper')).toBe(true)
    expect(['top', 'right', 'bottom', 'left'].map(edge => layer.style.getPropertyValue(`--desk-overview-page-${edge}`))).toEqual(['32px', '0px', '0px', '72px'])
    for (const tile of tilesOf()) {
      const wall = tile.querySelector('.desk-overview-wall')!
      expect(wall.getAttribute('aria-hidden')).toBe('true')
      // Under the picture, or the icon and name of a tile with none.
      const over = tile.querySelector(':scope > img, :scope > .desk-overview-note')!
      expect(wall.compareDocumentPosition(over) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  it('draws none, and sets no page edges, when the host leaves the wallpaper to its apps', () => {
    mount({ kind: 'open' }, { insets: { top: 32, right: 0, bottom: 0, left: 72 } })
    const layer = screen.getByRole('dialog', { name: 'Overview' })
    expect(layer.hasAttribute('data-draws-wallpaper')).toBe(false)
    expect(layer.style.getPropertyValue('--desk-overview-page-left')).toBe('')
    expect(document.querySelector('.desk-overview-wall')).toBeNull()
  })
})

describe('switching through the overview', () => {
  it('asks for the current workspace’s capture at once, covers once it lands, and arrives at the target', async () => {
    const { onWantCapture, onCover, onArrive, rerender } = mount({ kind: 'switch', to: 'garage' })
    expect(onWantCapture).toHaveBeenCalledWith('notes')
    expect(onWantCapture).toHaveBeenCalledTimes(1)
    // The fog is there from the first frame, before the capture.
    expect(document.querySelector('.desk-overview-fog')).toBeTruthy()
    expect(onCover).not.toHaveBeenCalled()
    rerender({ snapshots: { ...SNAPSHOTS, notes: 'data:image/png;base64,CCCC' } })
    await waitFor(() => expect(onCover).toHaveBeenCalledTimes(1))
    expect(onArrive).not.toHaveBeenCalled()
    await waitFor(() => expect(onArrive).toHaveBeenCalledWith('garage'), { timeout: 2000 })
  })

  it('counts a capture identical to the last one as fresh when the host returns its promise', async () => {
    vi.useFakeTimers()
    // A workspace that has not changed captures byte for byte the same picture as last time.
    const same = 'data:image/png;base64,SAME'
    const onCover = vi.fn()
    const onWantCapture = vi.fn(() => Promise.resolve(same))
    mount({ kind: 'switch', to: 'garage' }, { snapshots: { ...SNAPSHOTS, notes: same }, onWantCapture, onCover })
    expect(onWantCapture).toHaveBeenCalledWith('notes')
    await act(() => vi.advanceTimersByTimeAsync(PAINTED_MS))
    // Covered at once, not after waiting out CAPTURE_WAIT_MS for a change that never comes.
    expect(onCover).toHaveBeenCalledTimes(1)
  })

  it('without a promise, waits out the capture time for a picture that does not change', async () => {
    vi.useFakeTimers()
    const same = 'data:image/png;base64,SAME'
    const onCover = vi.fn()
    mount({ kind: 'switch', to: 'garage' }, { snapshots: { ...SNAPSHOTS, notes: same }, onCover })
    await act(() => vi.advanceTimersByTimeAsync(5))
    expect(onCover).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(CAPTURE_WAIT_MS + PAINTED_MS))
    expect(onCover).toHaveBeenCalledTimes(1)
  })

  it('goes on at once from the picture it has when the promised capture fails', async () => {
    vi.useFakeTimers()
    const onCover = vi.fn()
    mount({ kind: 'switch', to: 'garage' }, { onWantCapture: () => Promise.reject(new Error('no capture')), onCover })
    await act(() => vi.advanceTimersByTimeAsync(PAINTED_MS))
    expect(onCover).toHaveBeenCalledTimes(1)
  })

  it('ignores a promised capture for a request that has since changed', async () => {
    vi.useFakeTimers()
    let first: (url: string) => void = () => {}
    const onCover = vi.fn()
    const onWantCapture = vi
      .fn<(id: string) => Promise<string>>()
      .mockReturnValueOnce(new Promise(resolve => (first = resolve)))
      .mockReturnValue(new Promise(() => {}))
    const { rerender } = mount({ kind: 'switch', to: 'garage' }, { onWantCapture, onCover })
    act(() => rerender({ request: { kind: 'switch', to: 'mail' } }))
    first('data:image/png;base64,SAME')
    await act(() => vi.advanceTimersByTimeAsync(5))
    // The new request's own capture has not come, so it waits it out.
    expect(onCover).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(CAPTURE_WAIT_MS + PAINTED_MS))
    expect(onCover).toHaveBeenCalledTimes(1)
  })

  it('covers once and arrives once under StrictMode with a promised capture', async () => {
    const onCover = vi.fn()
    const onArrive = vi.fn()
    render(
      <StrictMode>
        <HostOverview workspaces={WORKSPACES} current="notes" snapshots={SNAPSHOTS} request={{ kind: 'switch', to: 'garage' }} reducedMotion={false} onWantCapture={() => Promise.resolve(SNAPSHOTS.garage)} onCover={onCover} onArrive={onArrive} />
      </StrictMode>,
    )
    await waitFor(() => expect(onArrive).toHaveBeenCalledWith('garage'), { timeout: 2000 })
    await wait(400)
    expect(onCover).toHaveBeenCalledTimes(1)
    expect(onArrive).toHaveBeenCalledTimes(1)
  })

  it('goes on from the picture it has when no capture comes', async () => {
    const { onCover, onArrive } = mount({ kind: 'switch', to: 'mail' })
    await waitFor(() => expect(onCover).toHaveBeenCalled())
    await waitFor(() => expect(onArrive).toHaveBeenCalledWith('mail'), { timeout: 2000 })
  })

  it('jumps when the window can’t be seen', async () => {
    const { onArrive, onWantCapture } = mount({ kind: 'switch', to: 'garage' }, { visible: false })
    await waitFor(() => expect(onArrive).toHaveBeenCalledWith('garage'))
    expect(onWantCapture).not.toHaveBeenCalled()
  })

  it('fades in place under reduced motion, with no capture', async () => {
    const { onArrive, onWantCapture } = mount({ kind: 'switch', to: 'garage' }, { reducedMotion: true })
    expect(onWantCapture).not.toHaveBeenCalled()
    await waitFor(() => expect(onArrive).toHaveBeenCalledWith('garage'), { timeout: 1000 })
  })
})

describe('the open overview', () => {
  async function opened(overrides: Partial<HostOverviewProps> = {}) {
    const m = mount({ kind: 'open' }, overrides)
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Overview, 3 workspaces'), { timeout: 2000 })
    return m
  }

  it('says so once, politely, and puts the focus on the current workspace', async () => {
    await opened()
    expect(screen.getByRole('status').getAttribute('aria-live')).toBe('polite')
    const tiles = tilesOf()
    expect(document.activeElement).toBe(tiles[0])
    expect(tiles.map(t => t.tabIndex)).toEqual([0, -1, -1])
    expect(tiles.every(t => !t.hasAttribute('disabled'))).toBe(true)
  })

  it('moves the focus with the arrow keys, and goes to the tile chosen', async () => {
    const { onArrive } = await opened()
    const tiles = tilesOf()
    fireEvent.keyDown(tiles[0]!, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(tiles[1])
    fireEvent.keyDown(tiles[1]!, { key: 'End' })
    expect(document.activeElement).toBe(tiles[2])
    fireEvent.click(tiles[2]!)
    await waitFor(() => expect(onArrive).toHaveBeenCalledWith('mail'), { timeout: 2000 })
  })

  it('slides a tile clicked in a row that fits to the middle, then zooms in on it (#201): no diagonal, no long across', async () => {
    vi.useFakeTimers()
    const { onArrive } = mount({ kind: 'open' })
    // Faked, the frames and the page's clock move only as the test moves them.
    await act(() => vi.advanceTimersByTimeAsync(CAPTURE_WAIT_MS + ZOOM_OUT_MS + ZOOM_SLIDE_MS + 100))
    expect(screen.getByRole('status').textContent).toBe('Overview, 3 workspaces')
    fireEvent.click(tilesOf()[2]!)
    // The slide comes first: in alone isn't enough.
    await act(() => vi.advanceTimersByTimeAsync(ZOOM_IN_MS - 20))
    expect(onArrive).not.toHaveBeenCalled()
    // Slide and in together, well short of the longer row's across.
    await act(() => vi.advanceTimersByTimeAsync(ZOOM_SLIDE_MS + 60))
    expect(onArrive).toHaveBeenCalledWith('mail')
    expect(ZOOM_SLIDE_MS).toBeLessThan(ZOOM_ACROSS_MS)
  })

  it('closes on Escape, back into the current workspace', async () => {
    const { onArrive } = await opened()
    fireEvent.keyDown(tilesOf()[0]!, { key: 'Escape' })
    await waitFor(() => expect(onArrive).toHaveBeenCalledWith('notes'), { timeout: 2000 })
  })

  it('opens in place under reduced motion', async () => {
    const { onCover } = await opened({ reducedMotion: true })
    expect(onCover).toHaveBeenCalledTimes(1)
  })

  it('lays the row out again when a workspace comes or goes, between a row that fits and one that doesn’t', async () => {
    const { rerender } = await opened()
    const four = [...WORKSPACES, { id: 'shop', title: 'Shop', state: 'live' } as const]
    const drawn = (count: number, centre: number) =>
      tilesOf().forEach((tile, i) => {
        const place = overviewTiles(count, { zoom: 1, centre, fog: 1, opacity: 1 }, 1)[i]!
        expect(tile.style.transform, `${count}, tile ${i}`).toBe(`translate3d(${place.x}px, 0, ${place.z}px) scale(${place.scale})`)
        expect(tile.style.opacity).toBe(String(place.opacity))
      })
    act(() => rerender({ workspaces: four }))
    drawn(4, 0)
    act(() => rerender({ workspaces: WORKSPACES }))
    drawn(3, 0)
    // A move under way when one goes draws the row as it is now, to its end: the longer row moving across, then one that fits.
    act(() => rerender({ workspaces: four }))
    fireEvent.keyDown(tilesOf()[0]!, { key: 'ArrowRight' })
    act(() => rerender({ workspaces: WORKSPACES }))
    await wait(600)
    drawn(3, 1)
  })

  it('keeps a row that fits still, and whole, opened on its middle workspace: arrows and a workspace going move nothing along', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000)
    const { rerender } = await opened({ current: 'garage' })
    const placed = () => tilesOf().map(tile => tile.style.transform)
    const before = placed()
    fireEvent.keyDown(tilesOf()[1]!, { key: 'ArrowRight' })
    await wait(ZOOM_SLIDE_MS + 50)
    expect(placed()).toEqual(before)
    // One going, the two left are drawn whole, on their own middle, not slid to the centred one.
    act(() => rerender({ workspaces: WORKSPACES.slice(1) }))
    expect(placed()).toEqual(overviewTiles(2, { zoom: 1, centre: 0, fog: 1, opacity: 1 }, 1000).map(p => `translate3d(${p.x}px, 0, ${p.z}px) scale(${p.scale})`))
    vi.restoreAllMocks()
  })

  it('keeps the centred workspace in the middle when one before it comes or goes', async () => {
    const five = [...WORKSPACES, { id: 'shop', title: 'Shop', state: 'live' } as const, { id: 'docs', title: 'Docs', state: 'live' } as const]
    const { rerender } = mount({ kind: 'open' }, { workspaces: five, current: 'mail' })
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Overview, 5 workspaces'), { timeout: 2000 })
    const centred = () => tilesOf().find(tile => tile.style.transform.startsWith('translate3d(0px, 0, 0px)'))?.getAttribute('aria-label')
    expect(centred()).toBe('Mail')
    act(() => rerender({ workspaces: five.slice(1) }))
    expect(centred()).toBe('Mail')
    act(() => rerender({ workspaces: [{ id: 'news', title: 'News', state: 'live' }, ...five] }))
    expect(centred()).toBe('Mail')
  })

  it('clears when the host clears the request', async () => {
    const { rerender } = await opened()
    act(() => rerender({ request: null }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('a held pose', () => {
  it('draws the pose given and starts nothing', () => {
    const { onWantCapture } = mount({ kind: 'open' }, { pose: { zoom: 1, centre: 1, fog: 1, opacity: 1 } })
    expect(onWantCapture).not.toHaveBeenCalled()
    const [, garage] = tilesOf()
    expect(garage!.style.transform).toContain(`scale(${overviewTiles(3, { zoom: 1, centre: 1, fog: 1, opacity: 1 }, 1)[1]!.scale})`)
    expect((document.querySelector('.desk-overview-fog') as HTMLElement).style.opacity).toBe('1')
  })
})

describe('the titles', () => {
  it('are kept to the part of each tile inside the layer, and hidden where too little of it is', () => {
    const width = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth')!
    Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: () => 1124 })
    try {
      const many = Array.from({ length: 6 }, (_, i): ShellWorkspace => ({ id: `w${i}`, title: `W${i}`, state: 'live' }))
      const pose = { zoom: 1, centre: 0, fog: 1, opacity: 1 }
      mount({ kind: 'open' }, { workspaces: many, current: 'w0', pose })
      const places = overviewTiles(6, pose, 1124)
      tilesOf().forEach((tile, i) => {
        const title = tile.querySelector<HTMLElement>('.desk-overview-title')!
        const place = places[i]!.title
        expect(title.style.visibility).toBe(place ? '' : 'hidden')
        if (!place) return
        expect(title.style.left).toBe(`${place.left}px`)
        expect(title.style.right).toBe(`${place.right}px`)
        expect(title.style.transform).toBe(`scale(${place.scale})`)
      })
      // The neighbour runs off the right edge: its title keeps to the part in view.
      expect(places[1]!.title!.right).toBeGreaterThan(0)
      // Far off the edge, a title is hidden.
      expect(places[5]!.title).toBeNull()
    } finally {
      Object.defineProperty(Element.prototype, 'clientWidth', width)
    }
  })
})

describe('a move cut short', () => {
  it('covers before it jumps, and arrives once under StrictMode', async () => {
    const onCover = vi.fn()
    const onArrive = vi.fn(() => expect(onCover).toHaveBeenCalledTimes(1))
    render(
      <StrictMode>
        <HostOverview workspaces={WORKSPACES} current="notes" request={{ kind: 'switch', to: 'garage' }} visible={false} onCover={onCover} onArrive={onArrive} />
      </StrictMode>,
    )
    await wait(50)
    expect(onCover).toHaveBeenCalledTimes(1)
    expect(onArrive).toHaveBeenCalledTimes(1)
  })

  it('waits for the current workspace’s capture, not another’s, and a late one restarts nothing', async () => {
    const { onCover, onArrive, onWantCapture, rerender } = mount({ kind: 'switch', to: 'garage' })
    act(() => rerender({ snapshots: { ...SNAPSHOTS, mail: 'data:image/png;base64,DDDD' } }))
    await wait(50)
    expect(onCover).not.toHaveBeenCalled()
    await waitFor(() => expect(onCover).toHaveBeenCalledTimes(1))
    act(() => rerender({ snapshots: { ...SNAPSHOTS, notes: 'data:image/png;base64,CCCC' } }))
    await waitFor(() => expect(onArrive).toHaveBeenCalledWith('garage'), { timeout: 2000 })
    await wait(400)
    expect([onWantCapture.mock.calls.length, onCover.mock.calls.length, onArrive.mock.calls.length]).toEqual([1, 1, 1])
  })

  it('a new request during the capture wait asks again, and goes only to the new one', async () => {
    const { onCover, onArrive, onWantCapture, rerender } = mount({ kind: 'switch', to: 'garage' })
    act(() => rerender({ request: { kind: 'switch', to: 'mail' } }))
    expect(onWantCapture).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(onArrive).toHaveBeenCalledWith('mail'), { timeout: 2000 })
    await wait(400)
    expect(onArrive).toHaveBeenCalledTimes(1)
    expect(onCover).toHaveBeenCalledTimes(1)
  })

  it('does not arrive when the host clears the request mid-choice', async () => {
    const { onArrive, rerender } = mount({ kind: 'open' })
    await isOpen()
    fireEvent.click(tilesOf()[2]!)
    act(() => rerender({ request: null }))
    await wait(400)
    expect(onArrive).not.toHaveBeenCalled()
  })

  it('does not arrive after unmounting mid-choice', async () => {
    const { onArrive, unmount } = mount({ kind: 'open' })
    await isOpen()
    fireEvent.click(tilesOf()[2]!)
    unmount()
    await wait(400)
    expect(onArrive).not.toHaveBeenCalled()
  })

  it('a new switch mid-zoom carries on from where it is: no fresh capture, no blank', async () => {
    const { onArrive, onCover, onWantCapture, rerender } = mount({ kind: 'switch', to: 'garage' })
    await waitFor(() => expect(onCover).toHaveBeenCalledTimes(1))
    await wait(100)
    const [notes] = tilesOf()
    expect(Number(notes!.style.opacity)).toBeGreaterThan(0)
    act(() => rerender({ request: { kind: 'switch', to: 'mail' } }))
    expect(Number(notes!.style.opacity)).toBeGreaterThan(0)
    expect(onWantCapture).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(onArrive).toHaveBeenCalledWith('mail'), { timeout: 2000 })
    await wait(400)
    expect(onArrive).toHaveBeenCalledTimes(1)
    expect(onCover).toHaveBeenCalledTimes(1)
  })

  it('moves the Tab stop with the focus, and gives the focus back on Escape', async () => {
    const before = document.createElement('button')
    document.body.append(before)
    before.focus()
    const { onArrive, rerender } = mount({ kind: 'open' })
    await isOpen()
    const tiles = tilesOf()
    fireEvent.keyDown(tiles[0]!, { key: 'ArrowRight' })
    expect(tiles.map(t => t.tabIndex)).toEqual([-1, 0, -1])
    fireEvent.keyDown(tiles[1]!, { key: 'Escape' })
    await waitFor(() => expect(onArrive).toHaveBeenCalledWith('notes'), { timeout: 2000 })
    act(() => rerender({ request: null }))
    expect(document.activeElement).toBe(before)
    before.remove()
  })

  it('says nothing more once unmounted mid-capture', async () => {
    vi.useFakeTimers()
    const { onCover, onArrive, onWantCapture, unmount } = mount({ kind: 'switch', to: 'garage' })
    unmount()
    await vi.runAllTimersAsync()
    expect(onWantCapture).toHaveBeenCalledTimes(1)
    expect(onCover).not.toHaveBeenCalled()
    expect(onArrive).not.toHaveBeenCalled()
  })
})

describe('opened from a button', () => {
  const FROM = { x: 12, y: 700, width: 40, height: 40 }

  it('grows the fog out of the button, and covers everything once it is in', async () => {
    mount({ kind: 'open', from: FROM })
    const fog = document.querySelector<HTMLElement>('.desk-overview-fog')!
    // jsdom lays out nothing, so the layer is at 0,0 with no size: the circle stands at the button's centre.
    expect(fog.style.clipPath).toBe('circle(0px at 32px 720px)')
    await isOpen()
    // Grown, it clips nothing, so a window made bigger while it is open is still all fog.
    expect(fog.style.clipPath).toBe('')
  })

  it('draws a held pose afterwards with no circle', async () => {
    const { rerender } = mount({ kind: 'open', from: FROM })
    await isOpen()
    rerender({ request: null, pose: { zoom: 1, centre: 0, fog: 0.3, opacity: 1 } })
    expect(document.querySelector<HTMLElement>('.desk-overview-fog')!.style.clipPath).toBe('')
  })

  it('fades in place under reduced motion, with no circle', async () => {
    mount({ kind: 'open', from: FROM }, { reducedMotion: true })
    await isOpen()
    expect(document.querySelector<HTMLElement>('.desk-overview-fog')!.style.clipPath).toBe('')
  })

  it('opened by the key, has no circle', async () => {
    mount({ kind: 'open' })
    await isOpen()
    expect(document.querySelector<HTMLElement>('.desk-overview-fog')!.style.clipPath).toBe('')
  })

  it('goes back into the current workspace on a click beside the tiles', async () => {
    const { onArrive } = mount({ kind: 'open', from: FROM })
    await isOpen()
    fireEvent.click(document.querySelector('.desk-overview-fog')!)
    await waitFor(() => expect(onArrive).toHaveBeenCalledWith('notes'), { timeout: 2000 })
    expect(onArrive).toHaveBeenCalledTimes(1)
  })

  it('takes no click beside the tiles until it is open', () => {
    const { onArrive } = mount({ kind: 'open', from: FROM })
    fireEvent.click(document.querySelector('.desk-overview-fog')!)
    expect(onArrive).not.toHaveBeenCalled()
  })

  describe('hints the switching keys (#225)', () => {
    const hint = () => document.querySelector('.desk-overview-hint')?.textContent ?? null

    it('at its foot once open, in the page’s platform’s keys, so a person who clicked in learns them', async () => {
      const platform = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
      try {
        mount({ kind: 'open', from: FROM }, { keysHint: switchKeys('mac') })
        expect(hint()).toBeNull()
        await isOpen()
        expect(hint()).toBe('⌃⌘↑ to see all · ⌃⌘← → to switch')
      } finally {
        platform.mockRestore()
      }
    })

    it('not opened by the key, which the person knows, nor once the host stops passing them', async () => {
      mount({ kind: 'open' }, { keysHint: switchKeys('linux') })
      await isOpen()
      expect(hint()).toBeNull()
      cleanup()
      const clicked = mount({ kind: 'open', from: FROM }, { keysHint: switchKeys('linux') })
      await isOpen()
      expect(hint()).toBe('Super+Ctrl+↑ to see all · Super+Ctrl+← → to switch')
      clicked.rerender({ keysHint: null })
      expect(hint()).toBeNull()
    })

    it('gone once a move is asked for while it is open', async () => {
      const { rerender } = mount({ kind: 'open', from: FROM }, { keysHint: switchKeys('linux') })
      await isOpen()
      expect(hint()).not.toBeNull()
      act(() => rerender({ request: { kind: 'switch', to: 'garage' } }))
      expect(hint()).toBeNull()
    })

    it('not without keysHint', async () => {
      mount({ kind: 'open', from: FROM })
      await isOpen()
      expect(hint()).toBeNull()
    })
  })
})

/*
 * The switching keys while it is open (#276): with the modifiers still held, ← and → move between workspaces, letting go
 * goes to the highlighted one, and ↑ again closes it, a toggle. Plain arrows and Escape keep their own.
 */
describe('the switching keys in the open overview', () => {
  // jsdom's page is Linux's: GNOME's Super+Ctrl.
  const chord = { ctrlKey: true, metaKey: true }
  const press = (key: string, held: object = chord) => fireEvent.keyDown(document.activeElement ?? window, { key, ...held })
  async function opened(overrides: Partial<HostOverviewProps> = {}) {
    const m = mount({ kind: 'open' }, overrides)
    await isOpen()
    return m
  }
  const focused = () => document.activeElement?.getAttribute('aria-label')

  it('move the highlight with ← and →, to the ends and no further, going nowhere while the modifiers are held', async () => {
    const { onArrive } = await opened()
    expect(press('ArrowRight')).toBe(false)
    expect(focused()).toBe('Garage')
    expect(tilesOf().map(t => t.tabIndex)).toEqual([-1, 0, -1])
    press('ArrowRight')
    press('ArrowRight')
    expect(focused()).toBe('Mail')
    press('ArrowLeft')
    expect(focused()).toBe('Garage')
    // The arrow's own release, the chord still held: still choosing.
    fireEvent.keyUp(window, { key: 'ArrowLeft', ...chord })
    await wait(400)
    expect(onArrive).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Overview' })).toBeTruthy()
  })

  it('go to the highlighted workspace once the modifiers are let go', async () => {
    const { onArrive } = await opened()
    press('ArrowRight')
    press('ArrowRight')
    // Super still down, Ctrl let go: the chord is broken.
    fireEvent.keyUp(window, { key: 'Control', metaKey: true })
    await waitFor(() => expect(onArrive).toHaveBeenCalledExactlyOnceWith('mail'), { timeout: 2000 })
    // The other modifier's release after it chooses nothing more.
    fireEvent.keyUp(window, { key: 'Meta' })
    await wait(50)
    expect(onArrive).toHaveBeenCalledTimes(1)
  })

  it('go nowhere when the modifiers that opened it are let go before any move', async () => {
    const { onArrive } = await opened()
    fireEvent.keyUp(window, { key: 'Control', metaKey: true })
    fireEvent.keyUp(window, { key: 'Meta' })
    await wait(400)
    expect(onArrive).not.toHaveBeenCalled()
    expect(focused()).toBe('Notes')
  })

  /**
   * Opens it and presses `key` as soon as it says it is open, before any passive effect: outside act, so React runs its
   * passive effects when it will, the observer acting in the task the status changes. Then `after`, still outside act.
   */
  async function pressAsItOpens(key: string, after: (m: ReturnType<typeof mount>) => Promise<void>) {
    const flag = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean | undefined }
    const was = flag.IS_REACT_ACT_ENVIRONMENT
    flag.IS_REACT_ACT_ENVIRONMENT = false
    const taken: boolean[] = []
    const watcher = new MutationObserver(() => {
      if (screen.queryByRole('status')?.textContent === 'Overview, 3 workspaces' && !taken.length) taken.push(press(key))
    })
    try {
      watcher.observe(document.body, { subtree: true, childList: true, characterData: true })
      const m = mount({ kind: 'open' })
      await waitFor(() => expect(taken).toEqual([false]), { timeout: 2000 })
      await after(m)
    } finally {
      watcher.disconnect()
      flag.IS_REACT_ACT_ENVIRONMENT = was
    }
  }

  it('takes a switching key pressed as soon as it says it is open, before any passive effect (desk#499)', () =>
    pressAsItOpens('ArrowUp', async ({ onArrive }) => {
      await waitFor(() => expect(onArrive).toHaveBeenCalledExactlyOnceWith('notes'), { timeout: 2000 })
    }))

  it('keeps the chord of a move pressed as soon as it says it is open, its release going there (desk#499)', () =>
    pressAsItOpens('ArrowRight', async ({ onArrive, rerender }) => {
      // Past the commit's passive effects, which React runs before it renders again: the chord is still this one's.
      rerender({})
      fireEvent.keyUp(window, { key: 'Control', metaKey: true })
      await waitFor(() => expect(onArrive).toHaveBeenCalledExactlyOnceWith('garage'), { timeout: 2000 })
    }))

  it('close it with ↑ again, back where it was opened from', async () => {
    const { onArrive } = await opened()
    expect(press('ArrowUp')).toBe(false)
    await waitFor(() => expect(onArrive).toHaveBeenCalledExactlyOnceWith('notes'), { timeout: 2000 })
  })

  it('close it with ↑ again on the highlighted workspace, once the person has moved', async () => {
    const { onArrive } = await opened()
    press('ArrowRight')
    press('ArrowUp')
    await waitFor(() => expect(onArrive).toHaveBeenCalledExactlyOnceWith('garage'), { timeout: 2000 })
  })

  it('reach it with the focus elsewhere on the page, from the current workspace', async () => {
    const outside = document.createElement('button')
    document.body.append(outside)
    try {
      const { onArrive } = await opened({ current: 'garage' })
      outside.focus()
      fireEvent.keyDown(outside, { key: 'ArrowRight', ...chord })
      expect(focused()).toBe('Mail')
      outside.focus()
      fireEvent.keyDown(outside, { key: 'ArrowUp', ...chord })
      await waitFor(() => expect(onArrive).toHaveBeenCalledExactlyOnceWith('garage'), { timeout: 2000 })
    } finally {
      outside.remove()
    }
  })

  it('leave plain arrows, Return and Escape their own: Escape still goes back to the current workspace', async () => {
    const { onArrive } = await opened()
    // The modifiers that opened it let go, as plain arrows need: nothing chosen.
    fireEvent.keyUp(window, { key: 'Control', metaKey: true })
    press('ArrowRight', {})
    press('ArrowRight', {})
    expect(focused()).toBe('Mail')
    fireEvent.keyUp(window, { key: 'ArrowRight' })
    press('Escape', {})
    await waitFor(() => expect(onArrive).toHaveBeenCalledExactlyOnceWith('notes'), { timeout: 2000 })
  })

  it('leave an arrow with other modifiers alone: it is not a step', async () => {
    const { onArrive } = await opened()
    for (const held of [{ ctrlKey: true, altKey: true }, { shiftKey: true }, { ctrlKey: true }, { metaKey: true, altKey: true }]) {
      press('ArrowRight', held)
      press('ArrowUp', held)
    }
    expect(focused()).toBe('Notes')
    await wait(400)
    expect(onArrive).not.toHaveBeenCalled()
  })

  it('take the person’s own keys, and then not the defaults', async () => {
    const keys = { previous: { key: 'PageUp', ctrl: true, alt: true }, next: { key: 'PageDown', ctrl: true, alt: true }, overview: { key: 'Home', ctrl: true, alt: true } }
    const { onArrive } = await opened({ keys })
    press('ArrowRight')
    expect(focused()).toBe('Notes')
    press('PageDown', { ctrlKey: true, altKey: true })
    expect(focused()).toBe('Garage')
    press('PageDown', { ctrlKey: true, altKey: true })
    press('PageUp', { ctrlKey: true, altKey: true })
    expect(focused()).toBe('Garage')
    // Alt let go, Ctrl still down.
    fireEvent.keyUp(window, { key: 'Alt', ctrlKey: true })
    await waitFor(() => expect(onArrive).toHaveBeenCalledExactlyOnceWith('garage'), { timeout: 2000 })
  })

  it('take the person’s own overview key as the toggle', async () => {
    const keys = { ...switchKeys('linux', 'kde') }
    const { onArrive } = await opened({ keys })
    press('ArrowUp')
    expect(onArrive).not.toHaveBeenCalled()
    press('ArrowUp', { ctrlKey: true, altKey: true })
    await waitFor(() => expect(onArrive).toHaveBeenCalledExactlyOnceWith('notes'), { timeout: 2000 })
  })

  it('take none with keys: null', async () => {
    const { onArrive } = await opened({ keys: null })
    expect(press('ArrowRight')).toBe(true)
    press('ArrowUp')
    expect(focused()).toBe('Notes')
    await wait(400)
    expect(onArrive).not.toHaveBeenCalled()
  })

  it('take each platform’s defaults with keys left out: Ctrl+⌘ on a Mac, Ctrl+Alt on Windows', async () => {
    const platform = vi.spyOn(navigator, 'platform', 'get')
    try {
      for (const [name, held, other] of [['MacIntel', { ctrlKey: true, metaKey: true }, { ctrlKey: true, altKey: true }], ['Win32', { ctrlKey: true, altKey: true }, { ctrlKey: true, metaKey: true }]] as const) {
        platform.mockReturnValue(name)
        const { onArrive } = await opened()
        press('ArrowRight', other)
        expect(focused()).toBe('Notes')
        press('ArrowRight', held)
        expect(focused()).toBe('Garage')
        press('ArrowUp', held)
        await waitFor(() => expect(onArrive).toHaveBeenCalledExactlyOnceWith('garage'), { timeout: 2000 })
        cleanup()
      }
    } finally {
      platform.mockRestore()
    }
  })

  it('choose nothing on a release it never heard: the window left mid-chord, a later plain arrow only steps', async () => {
    const { onArrive } = await opened()
    press('ArrowRight')
    // Alt-tab away with the chord held: the modifiers' release goes to another window.
    fireEvent.blur(window)
    press('ArrowRight', {})
    fireEvent.keyUp(window, { key: 'ArrowRight' })
    await wait(400)
    expect(onArrive).not.toHaveBeenCalled()
    expect(focused()).toBe('Mail')
  })

  it('leave ↑ held from opening it: its repeats are no toggle', async () => {
    const { onArrive } = await opened()
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp', ...chord, repeat: true })
    await wait(400)
    expect(onArrive).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Overview' })).toBeTruthy()
  })

  it('take none while it is still opening', async () => {
    const { onArrive } = mount({ kind: 'open' })
    expect(press('ArrowRight')).toBe(true)
    press('ArrowUp')
    await isOpen()
    expect(focused()).toBe('Notes')
    expect(onArrive).not.toHaveBeenCalled()
  })
})

/*
 * An Escape right after it opens (#379): the layer takes the focus as it shows, so its keys reach it from the first
 * frame, and Escape during the move in goes back to the workspace it opened over, as it does once open.
 */
describe('Escape as the overview opens', () => {
  const layerOf = () => screen.getByRole('dialog', { name: 'Overview' })
  const escape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })

  it('goes back straight after the open request, before the move ends, arriving once on the workspace it opened over', async () => {
    vi.useFakeTimers()
    const { onArrive, onCover, rerender } = mount({ kind: 'open' }, { current: 'garage' })
    escape()
    expect(onArrive).toHaveBeenCalledExactlyOnceWith('garage')
    // Nothing covered yet (the capture still awaited): the live views were never hidden.
    expect(onCover).not.toHaveBeenCalled()
    // A second Escape, before the host has cleared it, does nothing more.
    escape()
    await act(() => vi.advanceTimersByTimeAsync(CAPTURE_WAIT_MS + ZOOM_OUT_MS + ZOOM_SLIDE_MS + 100))
    expect(screen.getByRole('status').textContent).toBe('')
    expect(onArrive).toHaveBeenCalledTimes(1)
    act(() => rerender({ request: null }))
    escape()
    expect(onArrive).toHaveBeenCalledTimes(1)
  })

  it('goes back mid-zoom, once covered, zooming back in rather than finishing the open', async () => {
    vi.useFakeTimers()
    const { onArrive, onCover } = mount({ kind: 'open' })
    await act(() => vi.advanceTimersByTimeAsync(CAPTURE_WAIT_MS + 60))
    expect(onCover).toHaveBeenCalledTimes(1)
    expect(onArrive).not.toHaveBeenCalled()
    escape()
    escape()
    await act(() => vi.advanceTimersByTimeAsync(ZOOM_OUT_MS + ZOOM_IN_MS + ZOOM_SLIDE_MS + 100))
    expect(onArrive).toHaveBeenCalledExactlyOnceWith('notes')
    expect(onCover).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status').textContent).toBe('')
    expect(tilesOf().every(t => t.hasAttribute('disabled'))).toBe(true)
  })

  it('goes back at once under reduced motion', async () => {
    vi.useFakeTimers()
    const { onArrive } = mount({ kind: 'open' }, { reducedMotion: true })
    await act(() => vi.advanceTimersByTimeAsync(CAPTURE_WAIT_MS + 20))
    escape()
    expect(onArrive).toHaveBeenCalledExactlyOnceWith('notes')
    await act(() => vi.advanceTimersByTimeAsync(400))
    expect(onArrive).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status').textContent).toBe('')
  })

  it('leaves other keys alone while it opens, and an Escape during a switch', async () => {
    const { onArrive } = mount({ kind: 'open' })
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' })
    await isOpen()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Notes')
    expect(onArrive).not.toHaveBeenCalled()
    cleanup()
    const switching = mount({ kind: 'switch', to: 'garage' })
    escape()
    await waitFor(() => expect(switching.onArrive).toHaveBeenCalledExactlyOnceWith('garage'), { timeout: 2000 })
  })

  it('has the focus on the layer from its first render, and gives it back on closing', () => {
    const before = document.createElement('button')
    document.body.append(before)
    try {
      before.focus()
      const { onArrive, rerender } = mount({ kind: 'open' })
      expect(document.activeElement).toBe(layerOf())
      expect(layerOf().tabIndex).toBe(-1)
      escape()
      expect(onArrive).toHaveBeenCalledTimes(1)
      act(() => rerender({ request: null }))
      expect(document.activeElement).toBe(before)
    } finally {
      before.remove()
    }
  })

  it('keeps Tab and Shift+Tab inside once open: the focus stays on the tile highlighted (#380)', async () => {
    mount({ kind: 'open' })
    await isOpen()
    for (const shiftKey of [false, true]) {
      const on = document.activeElement
      expect(on?.classList.contains('desk-overview-tile')).toBe(true)
      // Not cancelled, the browser would move the focus out of the modal overview, to the page beneath.
      expect(fireEvent.keyDown(on as Element, { key: 'Tab', shiftKey })).toBe(false)
      expect(document.activeElement).toBe(on)
    }
    // With the focus on the layer itself, Tab brings it to the tile highlighted.
    layerOf().focus()
    expect(fireEvent.keyDown(layerOf(), { key: 'Tab' })).toBe(false)
    expect(document.activeElement?.classList.contains('desk-overview-tile')).toBe(true)
    // Moved off the current one, Tab keeps it on the tile moved to, not the current workspace's.
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowRight' })
    const moved = tilesOf()[1]
    expect(document.activeElement).toBe(moved)
    for (const shiftKey of [false, true]) {
      expect(fireEvent.keyDown(moved as Element, { key: 'Tab', shiftKey })).toBe(false)
      expect(document.activeElement).toBe(moved)
    }
  })

  it('keeps the focus through a Tab while it opens, so an Escape after it still goes back', () => {
    const { onArrive } = mount({ kind: 'open' })
    const tab = fireEvent.keyDown(layerOf(), { key: 'Tab' })
    // Not cancelled, the browser would move the focus past the layer, to the page beneath.
    expect(tab).toBe(false)
    expect(fireEvent.keyDown(layerOf(), { key: 'Tab', shiftKey: true })).toBe(false)
    escape()
    expect(onArrive).toHaveBeenCalledExactlyOnceWith('notes')
  })

  it('gives the focus back to the app’s frame it was opened from', () => {
    const frame = document.createElement('iframe')
    document.body.append(frame)
    try {
      frame.focus()
      expect(document.activeElement).toBe(frame)
      const { rerender } = mount({ kind: 'open' })
      expect(document.activeElement).toBe(layerOf())
      escape()
      act(() => rerender({ request: null }))
      expect(document.activeElement).toBe(frame)
    } finally {
      frame.remove()
    }
  })

  it('still goes back on Escape once open, with the focus on the layer itself', async () => {
    const { onArrive } = mount({ kind: 'open' })
    await isOpen()
    layerOf().focus()
    escape()
    escape()
    await waitFor(() => expect(onArrive).toHaveBeenCalledExactlyOnceWith('notes'), { timeout: 2000 })
    await wait(400)
    expect(onArrive).toHaveBeenCalledTimes(1)
  })
})

describe('the focus during a move that opens nothing', () => {
  it('stays where the person was typing through a switch', async () => {
    vi.useFakeTimers()
    const typing = document.createElement('input')
    document.body.append(typing)
    try {
      typing.focus()
      const { onArrive } = mount({ kind: 'switch', to: 'garage' })
      expect(document.activeElement).toBe(typing)
      await act(() => vi.advanceTimersByTimeAsync(CAPTURE_WAIT_MS + ZOOM_OUT_MS + ZOOM_ACROSS_MS + ZOOM_IN_MS + 100))
      expect(onArrive).toHaveBeenCalledExactlyOnceWith('garage')
      expect(document.activeElement).toBe(typing)
    } finally {
      typing.remove()
    }
  })
})

describe('Escape as the overview opens, racing the rest', () => {
  const escape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })

  it('covers nothing and opens nothing when the capture it was waiting for comes after', async () => {
    vi.useFakeTimers()
    let give: (url: string) => void = () => {}
    const onWantCapture = vi.fn(() => new Promise<string>(resolve => (give = resolve)))
    const onCover = vi.fn()
    const { onArrive } = mount({ kind: 'open' }, { onWantCapture, onCover })
    escape()
    expect(onArrive).toHaveBeenCalledExactlyOnceWith('notes')
    await act(async () => give('data:image/png;base64,LATE'))
    await act(() => vi.advanceTimersByTimeAsync(CAPTURE_WAIT_MS + ZOOM_OUT_MS + ZOOM_IN_MS + 100))
    expect(onCover).not.toHaveBeenCalled()
    expect(onArrive).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status').textContent).toBe('')
    expect(tilesOf().every(t => t.hasAttribute('disabled'))).toBe(true)
  })

  it('arrives nowhere when cleared or unmounted while it zooms back', async () => {
    vi.useFakeTimers()
    const first = mount({ kind: 'open' })
    await act(() => vi.advanceTimersByTimeAsync(CAPTURE_WAIT_MS + 60))
    escape()
    act(() => first.rerender({ request: { kind: 'switch', to: 'mail' } }))
    await act(() => vi.advanceTimersByTimeAsync(CAPTURE_WAIT_MS + ZOOM_OUT_MS + ZOOM_ACROSS_MS + ZOOM_IN_MS + 100))
    // The new request's arrival alone, not the Escape's.
    expect(first.onArrive).toHaveBeenCalledExactlyOnceWith('mail')
    cleanup()
    const second = mount({ kind: 'open' })
    await act(() => vi.advanceTimersByTimeAsync(CAPTURE_WAIT_MS + 60))
    escape()
    second.unmount()
    await act(() => vi.advanceTimersByTimeAsync(ZOOM_OUT_MS + ZOOM_IN_MS + 100))
    expect(second.onArrive).not.toHaveBeenCalled()
  })
  it('zooms back in on the workspace it opened over when one has come before it on the way', async () => {
    vi.useFakeTimers()
    const first = mount({ kind: 'open' })
    await act(() => vi.advanceTimersByTimeAsync(CAPTURE_WAIT_MS + 60))
    const more = [{ id: 'inbox', title: 'Inbox', state: 'live' as const }, ...WORKSPACES]
    act(() => first.rerender({ workspaces: more }))
    escape()
    await act(() => vi.advanceTimersByTimeAsync(ZOOM_OUT_MS + ZOOM_IN_MS + ZOOM_SLIDE_MS + 100))
    expect(first.onArrive).toHaveBeenCalledExactlyOnceWith('notes')
    const notes = tilesOf()[1]!
    expect(notes.getAttribute('aria-label')).toBe('Notes')
    const place = overviewTiles(4, { zoom: 0, centre: 1, fog: 1, opacity: 1 }, 1)[1]!
    expect(notes.style.transform).toBe(`translate3d(${place.x}px, 0, ${place.z}px) scale(${place.scale})`)
  })

  it('fades back under reduced motion when an open comes over views already covered, as a choice does', async () => {
    vi.useFakeTimers()
    const view = mount({ kind: 'switch', to: 'notes' }, { reducedMotion: true })
    await act(() => vi.advanceTimersByTimeAsync(CAPTURE_WAIT_MS + 200))
    expect(view.onCover).toHaveBeenCalledTimes(1)
    act(() => view.rerender({ request: { kind: 'open' } }))
    await act(() => vi.advanceTimersByTimeAsync(30))
    escape()
    await act(() => vi.advanceTimersByTimeAsync(20))
    // A fade in place: the row is back at the desktop's size at once, nothing zooms.
    const place = overviewTiles(3, { zoom: 0, centre: 0, fog: 1, opacity: 1 }, 1)[0]!
    expect(tilesOf()[0]!.style.transform).toBe(`translate3d(${place.x}px, 0, ${place.z}px) scale(${place.scale})`)
    await act(() => vi.advanceTimersByTimeAsync(400))
    expect(view.onArrive).toHaveBeenLastCalledWith('notes')
    expect(view.onArrive).toHaveBeenCalledTimes(2)
  })

  it('goes back as a close does from there: reduced motion as it is at the Escape, and arriving at the tile it shows', async () => {
    vi.useFakeTimers()
    const view = mount({ kind: 'open' })
    await act(() => vi.advanceTimersByTimeAsync(CAPTURE_WAIT_MS + 60))
    // Less motion asked for on the way: the way back fades, as a choice made now would.
    act(() => view.rerender({ reducedMotion: true }))
    escape()
    await act(() => vi.advanceTimersByTimeAsync(20))
    const place = overviewTiles(3, { zoom: 0, centre: 0, fog: 1, opacity: 1 }, 1)[0]!
    expect(tilesOf()[0]!.style.transform).toBe(`translate3d(${place.x}px, 0, ${place.z}px) scale(${place.scale})`)
    await act(() => vi.advanceTimersByTimeAsync(400))
    expect(view.onArrive).toHaveBeenCalledExactlyOnceWith('notes')
    cleanup()
    // The workspace it opened over gone on the way: back at the first, whose picture comes to full size, as a close goes.
    const gone = mount({ kind: 'open' })
    await act(() => vi.advanceTimersByTimeAsync(CAPTURE_WAIT_MS + 60))
    act(() => gone.rerender({ workspaces: WORKSPACES.slice(1) }))
    escape()
    await act(() => vi.advanceTimersByTimeAsync(ZOOM_OUT_MS + ZOOM_IN_MS + ZOOM_SLIDE_MS + 100))
    expect(gone.onArrive).toHaveBeenCalledExactlyOnceWith('garage')
  })

  it('goes back once under StrictMode, straight away and mid-zoom', async () => {
    vi.useFakeTimers()
    const strict = (onArrive: () => void, onCover: () => void) =>
      render(
        <StrictMode>
          <HostOverview workspaces={WORKSPACES} current="notes" snapshots={SNAPSHOTS} request={{ kind: 'open' }} reducedMotion={false} onCover={onCover} onArrive={onArrive} />
        </StrictMode>,
      )
    const early = vi.fn()
    const earlyCover = vi.fn()
    strict(early, earlyCover)
    expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'Overview' }))
    escape()
    await act(() => vi.advanceTimersByTimeAsync(CAPTURE_WAIT_MS + ZOOM_OUT_MS + ZOOM_IN_MS + 100))
    expect(early).toHaveBeenCalledExactlyOnceWith('notes')
    expect(earlyCover).not.toHaveBeenCalled()
    cleanup()
    const late = vi.fn()
    const lateCover = vi.fn()
    strict(late, lateCover)
    await act(() => vi.advanceTimersByTimeAsync(CAPTURE_WAIT_MS + 60))
    escape()
    await act(() => vi.advanceTimersByTimeAsync(ZOOM_OUT_MS + ZOOM_IN_MS + ZOOM_SLIDE_MS + 100))
    expect(late).toHaveBeenCalledExactlyOnceWith('notes')
    expect(lateCover).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status').textContent).toBe('')
  })
})

/*
 * The host is told once the page has painted (desk#491): onOver two frames after a move begins, with the overlay's first
 * frame over the live views, so a host whose page sits under its apps lifts it then; onCover two frames after the
 * picture stands over them, so a hidden view never shows what is under it. Never onArrive before onCover.
 */
describe('telling the host once the page has painted (desk#491)', () => {
  const MOVES = [
    { name: 'an open', request: (): OverviewRequest => ({ kind: 'open' }) },
    { name: 'a switch', request: (): OverviewRequest => ({ kind: 'switch', to: 'garage' }) },
    { name: 'a pinch', request: (): OverviewRequest => ({ kind: 'pinch', feed: createPinchFeed() }) },
  ] as const
  const PICTURE = 'data:image/png;base64,CCCC'

  let painted: ReturnType<typeof heldFrames>
  beforeEach(() => void (painted = heldFrames()))
  afterEach(() => vi.unstubAllGlobals())

  it.each(MOVES)('tells onOver once, two frames after $name begins', ({ request }) => {
    const onOver = vi.fn()
    mount(request(), { onOver })
    expect(onOver).not.toHaveBeenCalled()
    painted(1)
    expect(onOver).not.toHaveBeenCalled()
    painted(1)
    expect(onOver).toHaveBeenCalledTimes(1)
    painted()
    expect(onOver).toHaveBeenCalledTimes(1)
  })

  // A jump paints nothing over the live views: there is no frame to lift the page for.
  it.each(MOVES)('tells no onOver for $name that jumps, the overlay not visible', ({ request }) => {
    const onOver = vi.fn()
    mount(request(), { onOver, visible: false })
    painted()
    expect(onOver).not.toHaveBeenCalled()
  })

  it.each(MOVES.flatMap(move => [
    { ...move, gone: 'is cleared', end: (view: ReturnType<typeof mount>) => act(() => view.rerender({ request: null })) },
    { ...move, gone: 'is unmounted', end: (view: ReturnType<typeof mount>) => view.unmount() },
  ]))('tells no onOver for $name that $gone before its frames', ({ request, end }) => {
    const onOver = vi.fn()
    const view = mount(request(), { onOver })
    painted(1)
    end(view)
    painted()
    expect(onOver).not.toHaveBeenCalled()
  })

  it('tells onCover only two frames after the picture stands over the live views, and once', async () => {
    const { onCover } = mount({ kind: 'switch', to: 'garage' }, { snapshots: { ...SNAPSHOTS, notes: PICTURE }, onWantCapture: () => Promise.resolve(PICTURE) })
    // The capture is in and the picture painted over the view: covering is decided, the frames still to come.
    await wait(20)
    expect(onCover).not.toHaveBeenCalled()
    painted(1)
    expect(onCover).not.toHaveBeenCalled()
    painted(1)
    expect(onCover).toHaveBeenCalledTimes(1)
    painted()
    expect(onCover).toHaveBeenCalledTimes(1)
  })

  it('covers only once the tile itself shows the captured picture, or after the capture wait without it', async () => {
    // A host whose snapshot comes a render after its capture answers: until the tile shows it, covering would leave a
    // blank tile over hidden views (desk#491).
    const view = mount({ kind: 'switch', to: 'garage' }, { onWantCapture: () => Promise.resolve(PICTURE) })
    await wait(40)
    painted()
    expect(view.onCover).not.toHaveBeenCalled()
    act(() => view.rerender({ snapshots: { ...SNAPSHOTS, notes: PICTURE } }))
    await wait(40)
    painted()
    expect(view.onCover).toHaveBeenCalledTimes(1)
    // Never shown, it covers anyway once the capture wait is out.
    cleanup()
    const late = mount({ kind: 'switch', to: 'garage' }, { onWantCapture: () => Promise.resolve(PICTURE) })
    await wait(CAPTURE_WAIT_MS + 40)
    painted()
    expect(late.onCover).toHaveBeenCalledTimes(1)
  })

  it('covers after the capture wait though the wall clock is set back while the tile waits for its picture', async () => {
    // The wall clock can jump back an hour (a time sync): the wait is timed by timers, not by it.
    const real = Date.now
    let read = 0
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => (read++ ? real() - 3_600_000 : real()))
    try {
      const view = mount({ kind: 'switch', to: 'garage' }, { onWantCapture: () => Promise.resolve(PICTURE) })
      await wait(CAPTURE_WAIT_MS + 40)
      painted()
      expect(view.onCover).toHaveBeenCalledTimes(1)
    } finally {
      clock.mockRestore()
    }
  })

  it('waits at most CAPTURE_WAIT_MS after the capture for its picture to decode and show, not twice that', async () => {
    // A picture that never finishes decoding: the tile shows it, and covering waits for it no longer than the capture wait.
    // jsdom has no decode(): give images one for this test.
    Object.defineProperty(HTMLImageElement.prototype, 'decode', { configurable: true, value: () => new Promise(() => {}) })
    try {
      const view = mount({ kind: 'switch', to: 'garage' }, { snapshots: { ...SNAPSHOTS, notes: PICTURE }, onWantCapture: () => Promise.resolve(PICTURE) })
      await wait(CAPTURE_WAIT_MS + 40)
      painted()
      expect(view.onCover).toHaveBeenCalledTimes(1)
    } finally {
      delete (HTMLImageElement.prototype as { decode?: unknown }).decode
    }
  })

  it.each([
    { name: 'cleared', end: (view: ReturnType<typeof mount>) => act(() => view.rerender({ request: null })) },
    { name: 'taken by a held pose', end: (view: ReturnType<typeof mount>) => act(() => view.rerender({ pose: { zoom: 0.5, centre: 0, fog: 0.5, opacity: 1 } })) },
    { name: 'unmounted', end: (view: ReturnType<typeof mount>) => view.unmount() },
  ])('never tells onCover for a request $name between covering and its frames', async ({ end }) => {
    const view = mount({ kind: 'switch', to: 'garage' }, { snapshots: { ...SNAPSHOTS, notes: PICTURE }, onWantCapture: () => Promise.resolve(PICTURE) })
    await wait(20)
    painted(1)
    end(view)
    painted()
    await wait(20)
    expect(view.onCover).not.toHaveBeenCalled()
  })

  // Frames held throughout, the move ends on its watchdog: onArrive still waits for nothing, and onCover comes first.
  it.each([
    {
      name: 'a pinch let go short',
      start: async () => {
        const feed = createPinchFeed()
        const view = mount({ kind: 'pinch', feed }, { snapshots: { ...SNAPSHOTS, notes: PICTURE }, onWantCapture: () => Promise.resolve(PICTURE) })
        act(() => feed.push({ type: 'pinch', phase: 'begin', scale: 1 }))
        act(() => feed.push({ type: 'pinch', phase: 'move', scale: 0.9 }))
        await wait(20)
        act(() => feed.push({ type: 'pinch', phase: 'end', scale: 0.9, velocity: 0 }))
        return { view, to: 'notes' }
      },
    },
    { name: 'a reduced-motion switch', start: async () => ({ view: mount({ kind: 'switch', to: 'garage' }, { reducedMotion: true }), to: 'garage' }) },
    { name: 'a switch', start: async () => ({ view: mount({ kind: 'switch', to: 'garage' }, { snapshots: { ...SNAPSHOTS, notes: PICTURE }, onWantCapture: () => Promise.resolve(PICTURE) }), to: 'garage' }) },
    {
      name: 'an open turned back with Escape once covered',
      start: async () => {
        const view = mount({ kind: 'open' }, { snapshots: { ...SNAPSHOTS, notes: PICTURE }, onWantCapture: () => Promise.resolve(PICTURE) })
        await wait(20)
        fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
        return { view, to: 'notes' }
      },
    },
  ])('tells onCover before onArrive in $name', async ({ start }) => {
    const { view, to } = await start()
    await waitFor(() => expect(view.onArrive).toHaveBeenCalledWith(to), { timeout: 2000 })
    expect(view.onCover).toHaveBeenCalledTimes(1)
    expect(view.onCover.mock.invocationCallOrder[0]).toBeLessThan(view.onArrive.mock.invocationCallOrder[0]!)
  })

  /*
   * The order by construction, for every way a move ends: whatever path tells onArrive or onDismiss, no onCover or onOver
   * comes after it, even with the frames painted later and a host that has not yet cleared its request (as one that
   * clears it over IPC). A new ending is added here, and passes only if it goes through the one way of telling the host.
   */
  const pinchTo = (end: 'end' | 'cancel', picture: boolean) => async (more: Partial<HostOverviewProps>) => {
    const feed = createPinchFeed()
    mount({ kind: 'pinch', feed }, { ...more, onWantCapture: () => (picture ? Promise.resolve(PICTURE) : new Promise(() => {})) })
    act(() => feed.push({ type: 'pinch', phase: 'begin', scale: 1 }))
    act(() => feed.push({ type: 'pinch', phase: 'move', scale: 0.9 }))
    await wait(20)
    act(() => feed.push({ type: 'pinch', phase: end, scale: 0.9, velocity: 0 }))
  }
  const ENDINGS: readonly { name: string; start: (more: Partial<HostOverviewProps>) => Promise<void> }[] = [
    { name: 'a pinch let go short', start: pinchTo('end', true) },
    { name: 'a pinch cancelled once covered', start: pinchTo('cancel', true) },
    { name: 'a pinch cancelled before its picture', start: pinchTo('cancel', false) },
    { name: 'a switch', start: async more => void mount({ kind: 'switch', to: 'garage' }, { ...more, onWantCapture: () => Promise.resolve(PICTURE) }) },
    { name: 'a reduced-motion switch', start: async more => void mount({ kind: 'switch', to: 'garage' }, { ...more, reducedMotion: true }) },
    {
      name: 'an open turned back with Escape once covered',
      start: async more => {
        mount({ kind: 'open' }, { ...more, onWantCapture: () => Promise.resolve(PICTURE) })
        await wait(20)
        fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
      },
    },
    {
      name: 'an open turned back with Escape before its picture',
      start: async more => {
        mount({ kind: 'open' }, { ...more, onWantCapture: () => new Promise(() => {}) })
        fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
      },
    },
  ]
  it.each(ENDINGS.flatMap(ending => [{ ...ending, dismisses: true }, { ...ending, dismisses: false }]))(
    'tells nothing after the end of $name (onDismiss given: $dismisses)',
    async ({ start, dismisses }) => {
      const told: string[] = []
      const record = (name: string) => () => void told.push(name)
      await start({ onCover: record('cover'), onOver: record('over'), onArrive: record('arrive'), ...(dismisses ? { onDismiss: record('dismiss') } : {}) })
      await waitFor(() => expect(told.some(name => name === 'arrive' || name === 'dismiss')).toBe(true), { timeout: 2000 })
      painted()
      await wait(20)
      painted()
      const end = told.findIndex(name => name === 'arrive' || name === 'dismiss')
      expect(told.slice(end + 1).filter(name => name === 'cover' || name === 'over')).toEqual([])
    },
  )

  // Dismissed on the watchdog with onCover still waiting: told first, so it never comes after, hiding views the host showed again.
  it('tells onCover before onDismiss in a pinch cancelled once covered', async () => {
    const feed = createPinchFeed()
    const onDismiss = vi.fn()
    const view = mount({ kind: 'pinch', feed }, { onDismiss, snapshots: { ...SNAPSHOTS, notes: PICTURE }, onWantCapture: () => Promise.resolve(PICTURE) })
    act(() => feed.push({ type: 'pinch', phase: 'begin', scale: 1 }))
    act(() => feed.push({ type: 'pinch', phase: 'move', scale: 0.9 }))
    await wait(20)
    act(() => feed.push({ type: 'pinch', phase: 'cancel', scale: 0.9 }))
    await waitFor(() => expect(onDismiss).toHaveBeenCalledTimes(1), { timeout: 2000 })
    painted()
    expect(view.onCover).toHaveBeenCalledTimes(1)
    expect(view.onCover.mock.invocationCallOrder[0]).toBeLessThan(onDismiss.mock.invocationCallOrder[0]!)
    expect(view.onArrive).not.toHaveBeenCalled()
  })
})

// In a page that reads right to left the row mirrors (desk#606), as the switcher above it does: the first workspace at
// the right, and Left and Right follow the line. The overview's own layer says which way it reads.
describe('the overview in right to left', () => {
  const xOf = (tile: HTMLElement) => Number(/translate3d\((-?[\d.]+)px/.exec(tile.style.transform)?.[1])
  const opened = async () => {
    mount({ kind: 'open' })
    await isOpen()
  }
  const inPage = async (page: 'rtl' | 'ltr', body: 'rtl' | 'ltr' | null, check: () => Promise<void>) => {
    document.documentElement.dir = page
    if (body) document.body.dir = body
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000)
    try {
      await check()
    } finally {
      document.documentElement.removeAttribute('dir')
      document.body.removeAttribute('dir')
      vi.restoreAllMocks()
    }
  }

  it('puts the first workspace at the right and the last at the left', () =>
    inPage('rtl', null, async () => {
      await opened()
      const [notes, garage, mail] = tilesOf().map(xOf)
      expect(notes).toBeGreaterThan(garage!)
      expect(garage).toBeGreaterThan(mail!)
      expect(tilesOf().map(t => t.style.transform)).toEqual(
        overviewTiles(3, { zoom: 1, centre: 0, fog: 1, opacity: 1 }, 1000, true).map(p => `translate3d(${p.x}px, 0, ${p.z}px) scale(${p.scale})`),
      )
    }))

  it('opens the workspace of the tile at the right, the first, on a click', () =>
    inPage('rtl', null, async () => {
      const { onArrive } = mount({ kind: 'open' })
      await isOpen()
      const rightmost = tilesOf().reduce((a, b) => (xOf(b) > xOf(a) ? b : a))
      expect(rightmost.getAttribute('aria-label')).toBe('Notes')
      fireEvent.click(tilesOf().reduce((a, b) => (xOf(b) < xOf(a) ? b : a)))
      await waitFor(() => expect(onArrive).toHaveBeenCalledWith('mail'), { timeout: 2000 })
    }))

  it('steps to the next workspace on Left and back on Right', () =>
    inPage('rtl', null, async () => {
      await opened()
      const tiles = tilesOf()
      fireEvent.keyDown(tiles[0]!, { key: 'ArrowLeft' })
      expect(document.activeElement).toBe(tiles[1])
      fireEvent.keyDown(tiles[1]!, { key: 'ArrowLeft' })
      expect(document.activeElement).toBe(tiles[2])
      fireEvent.keyDown(tiles[2]!, { key: 'ArrowRight' })
      expect(document.activeElement).toBe(tiles[1])
    }))

  it('keeps Home on the first workspace, now at the right, and End on the last: the list’s order, not the line’s', () =>
    inPage('rtl', null, async () => {
      await opened()
      const tiles = tilesOf()
      fireEvent.keyDown(tiles[0]!, { key: 'End' })
      expect(document.activeElement).toBe(tiles[2])
      fireEvent.keyDown(tiles[2]!, { key: 'Home' })
      expect(document.activeElement).toBe(tiles[0])
    }))

  it('reads left to right inside a left-to-right part of a right-to-left page: its own layer rules', () =>
    inPage('rtl', 'ltr', async () => {
      await opened()
      const tiles = tilesOf()
      expect(xOf(tiles[0]!)).toBeLessThan(xOf(tiles[2]!))
      fireEvent.keyDown(tiles[0]!, { key: 'ArrowRight' })
      expect(document.activeElement).toBe(tiles[1])
      fireEvent.keyDown(tiles[1]!, { key: 'ArrowLeft' })
      expect(document.activeElement).toBe(tiles[0])
    }))

  it('leaves left to right as it was', () =>
    inPage('ltr', null, async () => {
      await opened()
      expect(tilesOf().map(t => t.style.transform)).toEqual(
        overviewTiles(3, { zoom: 1, centre: 0, fog: 1, opacity: 1 }, 1000).map(p => `translate3d(${p.x}px, 0, ${p.z}px) scale(${p.scale})`),
      )
      expect(xOf(tilesOf()[0]!)).toBeLessThan(0)
      fireEvent.keyDown(tilesOf()[0]!, { key: 'ArrowRight' })
      expect(document.activeElement).toBe(tilesOf()[1])
    }))
})
