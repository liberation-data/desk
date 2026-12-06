// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDesk, focusedId } from '../../src/core/index.js'
import type { Desk } from '../../src/core/index.js'
import { Desktop, DeskProvider, TourBar, usePublish } from '../../src/react/index.js'
import type { Tour } from '../../src/react/index.js'

afterEach(cleanup)

const TOUR: Tour = {
  id: 'first',
  name: 'Find what needs doing',
  steps: [
    { window: 'service', point: 'first-job', caption: 'Here is what the bikes need.' },
    { window: 'parts', point: 'chain-wear', caption: 'Wear is counted from the rides.' },
    { window: 'parts', caption: 'Mark the chain done when you have replaced it.', yourTurn: true },
  ],
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
})

function mount() {
  const desk = createDesk()
  const onFinish = vi.fn()
  const onStop = vi.fn()
  render(
    <DeskProvider desk={desk}>
      <Desktop
        title={id => id}
        renderWindow={id =>
          id === 'service' ? <p data-tour="first-job">Replace the road chain</p> : <p data-tour="chain-wear">Chain: 95% worn</p>
        }
      />
      <TourBar tour={TOUR} onFinish={onFinish} onStop={onStop} />
    </DeskProvider>,
  )
  return { desk, onFinish, onStop }
}

/** The bar points a frame after the window opens, so tests wait for that frame. */
const settle = async () => {
  await act(async () => {
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
  })
}

const next = () => fireEvent.click(screen.getByRole('button', { name: /Next|Finish/ }))
const pointed = () => document.querySelector('[data-desk-tour-pointed]')

describe('TourBar', () => {
  it('opens the window each step is about', async () => {
    const { desk } = mount()
    await settle()
    expect(focusedId(desk.getState())).toBe('service')
    next()
    await settle()
    expect(focusedId(desk.getState())).toBe('parts')
  })

  it('points at the control it is talking about, and stops pointing when it moves on', async () => {
    mount()
    await settle()
    expect(pointed()?.textContent).toBe('Replace the road chain')
    next()
    await settle()
    expect(pointed()?.textContent).toBe('Chain: 95% worn')
  })

  it('points at what a CSS selector finds, and a bare word only by its data-tour name', async () => {
    const tour: Tour = { id: 'pick', name: 'Pick', steps: [{ point: '#ride-total', caption: 'The total.' }, { point: 'ride-total', caption: 'Not by id.' }] }
    render(
      <DeskProvider desk={createDesk()}>
        <p id="ride-total">412 km</p>
        <TourBar tour={tour} />
      </DeskProvider>,
    )
    await settle()
    expect(pointed()?.textContent).toBe('412 km')
    next()
    await settle()
    expect(pointed()).toBeNull()
  })

  it('counts the steps and says where it is', async () => {
    mount()
    await settle()
    expect(screen.getByText('Step 1 of 3')).toBeTruthy()
    expect(screen.getByText('Here is what the bikes need.')).toBeTruthy()
    next()
    await settle()
    expect(screen.getByText('Step 2 of 3')).toBeTruthy()
  })

  it('says each new step aloud: its caption is a polite live region', async () => {
    mount()
    await settle()
    const caption = screen.getByText('Here is what the bikes need.')
    expect(caption.getAttribute('aria-live')).toBe('polite')
    next()
    await settle()
    expect(screen.getByText('Wear is counted from the rides.')).toBe(caption)
  })

  it('goes back, and cannot go back from the first step', async () => {
    mount()
    await settle()
    expect(screen.getByRole('button', { name: '‹ Back' })).toHaveProperty('disabled', true)
    next()
    await settle()
    fireEvent.click(screen.getByRole('button', { name: '‹ Back' }))
    await settle()
    expect(screen.getByText('Step 1 of 3')).toBeTruthy()
  })

  it('hands over on a your-turn step', async () => {
    const { onFinish } = mount()
    await settle()
    next()
    await settle()
    next()
    await settle()
    expect(screen.getByText('Your turn')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Next/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(onFinish).toHaveBeenCalledOnce()
  })

  it('offers Finish on a last step that is not handed over, and finishes on it', async () => {
    const onFinish = vi.fn()
    const tour: Tour = { id: 'short', name: 'Two things', steps: [{ caption: 'One.' }, { caption: 'Two.' }] }
    render(<DeskProvider desk={createDesk()}><TourBar tour={tour} onFinish={onFinish} /></DeskProvider>)
    expect(screen.queryByRole('button', { name: 'Finish' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Next ›' }))
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }))
    expect(onFinish).toHaveBeenCalledOnce()
  })

  it('can be restarted, and stopped', async () => {
    const { onStop } = mount()
    await settle()
    next()
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Restart' }))
    await settle()
    expect(screen.getByText('Step 1 of 3')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Stop the tour' }))
    expect(onStop).toHaveBeenCalledOnce()
  })

  it('shows the step again: its window is opened once more and its control pointed at again', async () => {
    const { desk } = mount()
    await settle()
    desk.close('service')
    expect(desk.getState().windows.some(w => w.id === 'service')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Show me again' }))
    await settle()
    expect(focusedId(desk.getState())).toBe('service')
    expect(pointed()?.textContent).toBe('Replace the road chain')
  })

  it('leaves nothing pointed at once it is gone', async () => {
    const { unmount } = (() => {
      const result = mount()
      return { ...result, unmount: cleanup }
    })()
    await settle()
    expect(pointed()).toBeTruthy()
    unmount()
    expect(pointed()).toBeNull()
  })
})

describe('a tour that waits for the person', () => {
  const WAITING: Tour = {
    id: 'waiting',
    name: 'Choose a ride',
    description: 'Two steps: where rides are, and choosing one.',
    steps: [
      { window: 'rides', caption: 'Every ride is here.' },
      { window: 'rides', caption: 'Choose a road ride.', yourTurn: true, until: { topic: 'ride.selected', when: e => (e.payload as { bike: string }).bike === 'Road' } },
      { window: 'rides', caption: 'That ride is on the map now.' },
    ],
  }

  let publish: (topic: string, payload: unknown) => void = () => {}
  function Rides() {
    const p = usePublish()
    publish = p
    return <p>rides</p>
  }

  function mountWaiting(offer = false) {
    const desk = createDesk()
    const onStop = vi.fn()
    render(
      <DeskProvider desk={desk}>
        <Desktop title={id => id} renderWindow={() => <Rides />} />
        <TourBar tour={WAITING} offer={offer} onStop={onStop} />
      </DeskProvider>,
    )
    return { desk, onStop }
  }

  it('moves on by itself when the person does what it asked, and offers no Done', async () => {
    mountWaiting()
    await settle()
    next()
    await settle()
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull()
    act(() => publish('ride.selected', { bike: 'Gravel' }))
    expect(screen.getByText('Step 2 of 3')).toBeTruthy()
    act(() => publish('ride.selected', { bike: 'Road' }))
    expect(screen.getByText('Step 3 of 3')).toBeTruthy()
  })

  it('moves on at any event of a topic given alone, and can be skipped instead', async () => {
    const tour: Tour = {
      id: 'topic',
      name: 'Pick',
      steps: [
        { caption: 'Choose any ride.', yourTurn: true, until: 'ride.selected' },
        { caption: 'Choose another.', yourTurn: true, until: 'ride.selected' },
        { caption: 'Done.' },
      ],
    }
    render(
      <DeskProvider desk={createDesk()}>
        <Rides />
        <TourBar tour={tour} />
      </DeskProvider>,
    )
    act(() => publish('ride.selected', { bike: 'Gravel' }))
    expect(screen.getByText('Step 2 of 3')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(screen.getByText('Step 3 of 3')).toBeTruthy()
  })

  it('asks first when offered, opening nothing until the person says so', async () => {
    const { desk } = mountWaiting(true)
    await settle()
    expect(screen.getByText('Two steps: where rides are, and choosing one.')).toBeTruthy()
    expect(desk.getState().windows).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Show me' }))
    await settle()
    expect(screen.getByText('Step 1 of 3')).toBeTruthy()
    expect(focusedId(desk.getState())).toBe('rides')
  })

  it('goes away when the offer is declined', async () => {
    const { onStop } = mountWaiting(true)
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    expect(onStop).toHaveBeenCalledOnce()
  })
})
