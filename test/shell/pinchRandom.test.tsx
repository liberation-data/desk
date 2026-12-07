// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { useRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DESK_PROTOCOL } from '../../src/core/index.js'
import type { AppGesture } from '../../src/core/index.js'
import { createBroadcastRouter } from '../../src/host/index.js'
import { createGestureGate, createSwipeController, HostOverview } from '../../src/shell/index.js'
import type { OverviewRequest, ShellWorkspace, SwipeController } from '../../src/shell/index.js'
import { seeded } from '../seeded.js'

/*
 * Swipes and pinches interleaved at random, through the router, the gate, the swipe controller and
 * the overlay together, as a host wires them, on fake time. Whatever comes, in whatever order, with
 * apps losing the front and reduced motion turned on and off:
 *   - never two drivers at once: no slide frame while the overview is up, no pinch while a slide moves;
 *   - every pinch begun ends open, or closed (arrived or dismissed);
 *   - every arrive comes after the cover;
 *   - at rest the gate is free: the next pinch starts.
 */

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const WORKSPACES: readonly ShellWorkspace[] = [
  { id: 'notes', title: 'Notes', primary: true, state: 'live' },
  { id: 'garage', title: 'Garage', state: 'live' },
]
const APPS = ['notes', 'garage']

interface World {
  request: OverviewRequest | null
  setRequest: (r: OverviewRequest | null) => void
  reduced: boolean
  setReduced: (r: boolean) => void
}

async function drive(seed: number, steps: number) {
  const random = seeded(seed)
  const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)]!
  const log: string[] = []
  const fail = (what: string): never => expect.fail(`seed ${seed}: ${what}\n${log.join('\n')}`)

  let front: string | null = 'notes'
  let current = 0
  /** The pinch the overlay is showing: whether it has covered, and how it ended. */
  let pinch: { covered: boolean; outcome: 'open' | 'arrived' | 'dismissed' | null } | null = null
  let pinches = 0
  let ended = 0
  const world = {} as World

  const swipes: SwipeController = createSwipeController({
    count: () => WORKSPACES.length,
    current: () => current,
    width: () => 1000,
    reducedMotion: () => world.reduced,
    frame: () => {
      if (world.request !== null) fail('a slide frame while the overview is up')
    },
    arrive: i => {
      log.push(`  slide arrives ${i}`)
      current = i
    },
  })
  const gate = createGestureGate({
    swipes,
    overview: () => world.request !== null,
    start: feed => {
      log.push('  pinch starts')
      if (swipes.busy()) fail('a pinch started while a slide moves')
      if (pinch) fail('a pinch started over another')
      pinch = { covered: false, outcome: null }
      pinches++
      world.setRequest({ kind: 'pinch', feed })
    },
  })
  const router = createBroadcastRouter({
    deliver: () => {},
    front: () => front,
    acceptGestures: ['swipe', 'pinch'],
    gesture: (appId, g) => {
      log.push(`  host ← ${appId} ${g.type} ${g.phase}`)
      gate.gesture(g)
    },
  })
  for (const id of APPS) router.register({ id, origin: `http://127.0.0.1:${APPS.indexOf(id) + 1}`, primary: id === 'notes' })

  /** Whether Escape may close what is up: no pinch, or one that has opened the overview. */
  const closable = () => pinch === null || pinch.outcome === 'open'
  const finish = (outcome: 'arrived' | 'dismissed') => {
    if (!pinch) return
    if (pinch.outcome === null) ended++
    pinch.outcome = outcome
    pinch = null
  }

  function Host() {
    const [request, setRequest] = useState<OverviewRequest | null>(null)
    const [reduced, setReduced] = useState(false)
    const live = useRef(world)
    Object.assign(live.current, { request, reduced })
    world.setRequest = r => ((world.request = r), setRequest(r))
    world.setReduced = r => ((world.reduced = r), setReduced(r))
    return (
      <HostOverview
        workspaces={WORKSPACES}
        current={WORKSPACES[current]!.id}
        snapshots={{ garage: 'data:image/png;base64,AAAA' }}
        request={request}
        reducedMotion={reduced}
        onWantCapture={() => new Promise<string>(resolve => setTimeout(() => resolve('data:image/png;base64,CCCC'), pick([1, 5, 20, 150])))}
        onCover={() => {
          log.push('  cover')
          if (pinch) pinch.covered = true
        }}
        onArrive={id => {
          log.push(`  arrive ${id}`)
          if (pinch && !pinch.covered) fail('arrived before the cover')
          current = WORKSPACES.findIndex(w => w.id === id)
          finish('arrived')
          world.setRequest(null)
        }}
        onDismiss={() => {
          log.push('  dismiss')
          finish('dismissed')
          world.setRequest(null)
        }}
      />
    )
  }
  world.request = null
  world.reduced = false
  const view = render(<Host />)

  const step = (what: () => void) => act(async () => what())
  const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
  const notice = () => {
    // The overview has opened from a pinch: that pinch has ended, open.
    const said = view.container.querySelector('[role=status]')?.textContent ?? ''
    if (pinch && pinch.outcome === null && said.startsWith('Overview')) {
      if (!pinch.covered) fail('opened without covering')
      pinch.outcome = 'open'
      ended++
    }
  }

  /** Per app: the gesture it has under way, as it thinks, and where it has got to. */
  const under = new Map<string, { type: AppGesture['type']; at: number } | null>(APPS.map(id => [id, null]))
  const send = (id: string, g: AppGesture) => {
    log.push(`${id} ${g.type} ${g.phase} ${g.type === 'swipe' ? Math.round(g.delta) : g.scale.toFixed(2)}`)
    router.receive(id, { desk: DESK_PROTOCOL, kind: 'gesture', gesture: g })
  }

  for (let s = 0; s < steps; s++) {
    const r = random()
    const id = random() < 0.8 && front ? front : pick(APPS)
    const mine = under.get(id)!
    if (r < 0.55) {
      if (!mine) {
        const type = random() < 0.5 ? 'swipe' : 'pinch'
        under.set(id, { type, at: type === 'swipe' ? 0 : 1 })
        await step(() => send(id, type === 'swipe' ? { type, phase: 'begin', delta: 0 } : { type, phase: 'begin', scale: 1 }))
      } else {
        const phase = pick(['move', 'move', 'move', 'end', 'cancel'] as const)
        mine.at = mine.type === 'swipe' ? mine.at + (random() - 0.5) * 900 : Math.max(0.3, Math.min(1.3, mine.at * Math.exp((random() - 0.6) * 0.5)))
        const velocity = phase === 'end' ? (random() - 0.5) * (mine.type === 'swipe' ? 4000 : 4) : undefined
        const v = velocity === undefined ? {} : { velocity }
        if (phase !== 'move') under.set(id, null)
        await step(() => send(id, mine.type === 'swipe' ? { type: 'swipe', phase, delta: mine.at, ...v } : { type: 'pinch', phase, scale: mine.at, ...v }))
      }
    } else if (r < 0.65) {
      front = random() < 0.15 ? null : pick(APPS)
      log.push(`front ${front}`)
    } else if (r < 0.7) {
      const reduced = !world.reduced
      log.push(`reduced ${reduced}`)
      await step(() => world.setReduced(reduced))
    } else if (r < 0.75) {
      const dialog = view.container.querySelector('[role=dialog]')
      if (dialog && closable()) {
        log.push('Escape')
        await step(() => void fireEvent.keyDown(document.activeElement ?? dialog, { key: 'Escape' }))
      }
    } else {
      const ms = pick([1, 16, 50, 130, 400])
      log.push(`wait ${ms}`)
      await advance(ms)
    }
    notice()
  }

  // Every app goes, which puts back what is under way; then everything settles, and an overview
  // left open is closed.
  for (const id of APPS) await step(() => router.unregister(id))
  for (let t = 0; t < 40 && (world.request !== null || swipes.busy()); t++) {
    await advance(200)
    notice()
    if (world.request !== null && closable()) {
      const dialog = view.container.querySelector('[role=dialog]')
      if (dialog) await step(() => void fireEvent.keyDown(document.activeElement ?? dialog, { key: 'Escape' }))
    }
  }
  if (world.request !== null) fail(`the overview never came down: ${JSON.stringify(world.request)} ${view.container.innerHTML.slice(0, 300)}`)
  if (swipes.busy()) fail('a slide still moving')
  if (pinch) fail('a pinch never ended')
  if (ended !== pinches) fail(`${pinches} pinches began, ${ended} ended`)

  // At rest the gate is free: the next pinch, from the app in front, starts.
  router.register({ id: 'notes', origin: 'http://127.0.0.1:1', primary: true })
  front = 'notes'
  const before = pinches
  await step(() => send('notes', { type: 'pinch', phase: 'begin', scale: 1 }))
  if (pinches !== before + 1) fail('the gate was not free at rest')
  await step(() => send('notes', { type: 'pinch', phase: 'cancel', scale: 1 }))
  await advance(400)
  if (world.request !== null) fail('the last pinch was not put back')
  view.unmount()
  swipes.stop()
}

describe('swipes and pinches, driven at random', () => {
  it('keeps one driver, ends every pinch, covers before arriving and frees the gate', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'] })
    for (let seed = 1; seed <= 150; seed++) {
      await drive(seed, 80)
      cleanup()
    }
  }, 120_000)
})
