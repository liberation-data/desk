// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HostOverview } from '../../src/shell/index.js'
import type { HostOverviewProps, OverviewRequest, ShellWorkspace } from '../../src/shell/index.js'

afterEach(cleanup)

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
  return { onArrive, onCover, onWantCapture, rerender: (more: Partial<HostOverviewProps>) => view.rerender(<HostOverview {...props} {...more} />) }
}

const tilesOf = () => within(screen.getByRole('dialog', { name: 'Overview' })).getAllByRole('button')

describe('the overview overlay', () => {
  it('draws nothing with no request', () => {
    mount(null)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows each workspace’s picture, or a note for one with none', () => {
    mount({ kind: 'open' })
    const [notes, garage] = tilesOf()
    expect(within(notes!).getByText('Live')).toBeTruthy()
    expect(garage!.querySelector('img')!.getAttribute('src')).toBe(SNAPSHOTS.garage)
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

  it('goes on from the picture it has when no capture comes', async () => {
    const { onCover, onArrive } = mount({ kind: 'switch', to: 'mail' })
    await waitFor(() => expect(onCover).toHaveBeenCalled())
    await waitFor(() => expect(onArrive).toHaveBeenCalledWith('mail'), { timeout: 2000 })
  })

  it('jumps when the window can’t be seen', () => {
    const { onArrive, onWantCapture } = mount({ kind: 'switch', to: 'garage' }, { visible: false })
    expect(onArrive).toHaveBeenCalledWith('garage')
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

  it('closes on Escape, back into the current workspace', async () => {
    const { onArrive } = await opened()
    fireEvent.keyDown(tilesOf()[0]!, { key: 'Escape' })
    await waitFor(() => expect(onArrive).toHaveBeenCalledWith('notes'), { timeout: 2000 })
  })

  it('opens in place under reduced motion', async () => {
    const { onCover } = await opened({ reducedMotion: true })
    expect(onCover).toHaveBeenCalledTimes(1)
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
    expect(garage!.style.transform).toContain('scale(0.62)')
    expect((document.querySelector('.desk-overview-fog') as HTMLElement).style.opacity).toBe('1')
  })
})
