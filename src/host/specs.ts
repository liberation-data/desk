import type { SlideMotion } from './slide.js'
import { WorkspaceSwitcher, type SwitchOutcome, type WorkspaceViews } from './workspaces.js'

/*
 * THE WORKSPACES HOST'S SHARED SPECS: one suite, run against every host's adapter.
 *
 * The desktop host (Electron's views) and the browser host (iframes) must switch workspaces the same way. Rather
 * than each keep tests of its own, which drift, each runs these against its own adapter: Desk against a fake and
 * the iframes (jsdom), a host built on Desk against its own views. A difference is a failing spec here; what a
 * host cannot do at all is a capability its adapter says it lacks, listed in Desk's docs (docs/browser-host.md).
 *
 * They need no test framework: the runner hands in its own `describe` and `it`, and two assertions. They drive the
 * slide with a motion of their own, so no spec waits on the slide's clock; they do wait a few milliseconds on real
 * timers for a slide to begin, so a runner must not fake the timers while they run. The adapter's area must have a
 * width, or no spec can tell where a view stands.
 */

/** The test runner's own functions. */
export interface SpecSuite {
  describe(name: string, body: () => void): void
  it(name: string, body: () => Promise<void>): void
}

/** The assertions the specs make; node:assert's and vitest's `expect` both give them in a line. */
export interface SpecAssert {
  equal(actual: unknown, expected: unknown, message?: string): void
  deepEqual(actual: unknown, expected: unknown, message?: string): void
}

/** An adapter under test, opened over [ids], with what the specs read back of it. */
export interface SpecViews {
  readonly views: WorkspaceViews
  /** Where [id]'s view stands now: its offset in the area, or null when it is hidden or not open. */
  placement(id: string): number | null
  close(): void | Promise<void>
}

/** A motion whose slides each wait until the spec lets them land, recording each slide's frames. */
function heldMotion() {
  const landing: (() => void)[] = []
  const motion: SlideMotion = {
    animate: ({ step }) => ({
      done: new Promise<string>((resolve) => {
        landing.push(() => {
          step(0.5)
          step(1)
          resolve('done')
        })
      }),
    }),
    spring: () => () => 1,
    slideOffsets: (progress, direction, width) => {
      const leaving = -direction * Math.round(progress * width)
      return { leaving, arriving: leaving + direction * Math.round(width) }
    },
    slidePlan: (reduced) => (reduced ? { kind: 'fade', durationMs: 0 } : { kind: 'slide', durationMs: 10 }),
  }
  /** Waits until a slide is under way, for at most a second: its view's prewarm comes first. */
  const sliding = async (): Promise<void> => {
    for (let i = 0; i < 200 && landing.length === 0; i++) await new Promise((r) => setTimeout(r, 5))
    if (landing.length === 0) throw new Error('No slide began')
  }
  /** Lets the slide under way land, and every one queued after it. */
  const landAll = async (): Promise<void> => {
    for (let i = 0; i < 200; i++) {
      const next = landing.shift()
      if (next) next()
      await new Promise((r) => setTimeout(r, 5))
      if (landing.length === 0) {
        await new Promise((r) => setTimeout(r, 20))
        if (landing.length === 0) return
      }
    }
  }
  return { motion, sliding, landAll, slides: () => landing.length }
}

const IDS = ['primary', 'second', 'third', 'fourth'] as const

/**
 * The specs every workspaces host keeps. [make] opens the adapter under test over the given ids; the specs open the
 * front one and show it, as a host does at start.
 */
export function workspaceHostSpecs(suite: SpecSuite, assert: SpecAssert, make: (ids: readonly string[]) => SpecViews | Promise<SpecViews>): void {
  const host = async (options: { reducedMotion?: boolean; front?: string } = {}) => {
    const under = await make(IDS)
    const held = heldMotion()
    const told = { front: [] as [string, string][], arrived: [] as string[], heldSwitch: [] as string[], overview: 0 }
    const switcher = new WorkspaceSwitcher({
      order: () => IDS,
      front: options.front ?? 'primary',
      views: under.views,
      motion: held.motion,
      reducedMotion: () => options.reducedMotion ?? false,
      onFront: (id, previous) => told.front.push([id, previous]),
      onArrived: (id) => told.arrived.push(id),
      onHeldSwitch: (id) => told.heldSwitch.push(id),
      onOverviewKey: () => told.overview++,
    })
    assert.equal(under.views.size().width > 0, true, "the adapter's area needs a width")
    const first = under.views.open(switcher.front)
    first.setBounds({ x: 0, y: 0, ...under.views.size() })
    first.setVisible(true)
    const shown = () => IDS.filter((id) => under.placement(id) !== null)
    return { ...under, ...held, switcher, told, shown }
  }

  suite.describe('the workspaces host: switching', () => {
    suite.it('starts with the primary in front, the only view shown, and the rest not opened', async () => {
      const h = await host()
      assert.equal(h.switcher.front, 'primary')
      assert.deepEqual(h.shown(), ['primary'])
      assert.equal(h.views.opened('second'), false)
      await h.close()
    })

    suite.it('a switch slides the next workspace in from the right and leaves it alone in front', async () => {
      const h = await host()
      const outcome = h.switcher.switchTo('second')
      await h.sliding()
      assert.equal(h.switcher.sliding, true)
      assert.equal(h.switcher.inFront('primary'), false)
      // Before it moves, the incoming view waits a whole desktop to the right, beside the one in front.
      assert.equal(h.placement('second'), h.views.size().width)
      assert.equal(h.placement('primary'), 0)
      await h.landAll()
      assert.equal(await outcome, 'switched')
      assert.equal(h.switcher.front, 'second')
      assert.deepEqual(h.shown(), ['second'])
      assert.equal(h.placement('second'), 0)
      assert.deepEqual(h.told.arrived, ['second'])
      assert.equal(h.switcher.inFront('second'), true)
      await h.close()
    })

    suite.it('says what became of a switch that moves nothing', async () => {
      const h = await host()
      assert.equal(await h.switcher.switchTo('primary'), 'already in front')
      assert.equal(await h.switcher.switchTo('nowhere'), 'unknown workspace')
      assert.equal(h.slides(), 0)
      await h.close()
    })

    suite.it('never drops a switch asked for during a slide: the latest follows it, and the earlier say they were replaced', async () => {
      const h = await host()
      const first = h.switcher.switchTo('second')
      await h.sliding()
      const meanwhile = h.switcher.switchTo('third')
      const latest = h.switcher.switchTo('fourth')
      await h.landAll()
      const outcomes: SwitchOutcome[] = await Promise.all([first, meanwhile, latest])
      assert.deepEqual(outcomes, ['replaced by a later switch', 'replaced by a later switch', 'switched after the slide under way'])
      assert.equal(h.switcher.front, 'fourth')
      assert.deepEqual(h.shown(), ['fourth'])
      assert.equal(h.views.opened('third'), false, 'a switch replaced before its slide opens nothing')
      await h.close()
    })

    suite.it('steps to the neighbours, without wrapping at either end', async () => {
      const h = await host()
      await h.switcher.step(-1)
      assert.equal(h.slides(), 0)
      const stepped = h.switcher.step(1)
      await h.sliding()
      await h.landAll()
      await stepped
      assert.equal(h.switcher.front, 'second')
      h.switcher.runSwitch('overview')
      assert.equal(h.told.overview, 1)
      await h.close()
    })

    suite.it('steps on from where a slide under way is going, so quick presses each go a workspace further', async () => {
      const h = await host()
      const steps = [h.switcher.step(1)]
      await h.sliding()
      steps.push(h.switcher.step(1), h.switcher.step(1))
      await h.landAll()
      await Promise.all(steps)
      assert.equal(h.switcher.front, 'fourth')
      assert.deepEqual(h.shown(), ['fourth'])
      await h.close()
    })

    suite.it('jumps rather than slides when the person asked for less motion', async () => {
      const h = await host({ reducedMotion: true })
      assert.equal(await h.switcher.switchTo('third'), 'switched')
      assert.equal(h.slides(), 0)
      assert.deepEqual(h.shown(), ['third'])
      await h.close()
    })
  })

  suite.describe('the workspaces host: the overview holds the workspaces', () => {
    suite.it('a switch while the overview holds them is the overview’s to carry on', async () => {
      const h = await host()
      assert.equal(h.switcher.hold(), true)
      assert.equal(await h.switcher.switchTo('third'), 'given to the overview')
      assert.deepEqual(h.told.heldSwitch, ['third'])
      assert.equal(h.switcher.front, 'primary')
      h.switcher.release()
      h.switcher.land('third')
      assert.equal(h.switcher.front, 'third')
      assert.deepEqual(h.told.front, [['third', 'primary']])
      await h.close()
    })

    suite.it('the overview cannot take the workspaces while a slide runs', async () => {
      const h = await host()
      const outcome = h.switcher.switchTo('second')
      await h.sliding()
      assert.equal(h.switcher.hold(), false)
      await h.landAll()
      assert.equal(await outcome, 'switched')
      assert.equal(h.switcher.hold(), true)
      await h.close()
    })
  })
}

/** A fake adapter: views that only record where they stand. What the specs hold every real adapter to. */
export function fakeViews(ids: readonly string[]): SpecViews {
  const placed = new Map<string, { x: number; shown: boolean }>()
  return {
    views: {
      capabilities: { capture: true, keysBeforePage: true, nativeMenus: false, openInTab: false, gestures: false, backends: false, attestation: false },
      open(id) {
        if (!ids.includes(id)) throw new Error(`No workspace '${id}'`)
        if (!placed.has(id)) placed.set(id, { x: 0, shown: false })
        const at = () => placed.get(id) ?? { x: 0, shown: false }
        return {
          setBounds: ({ x }) => placed.set(id, { ...at(), x }),
          setVisible: (shown) => placed.set(id, { ...at(), shown }),
          capture: () => Promise.resolve(`picture of ${id}`),
        }
      },
      opened: (id) => placed.has(id),
      size: () => ({ width: 800, height: 600 }),
      visible: () => true,
    },
    placement: (id) => {
      const at = placed.get(id)
      return at?.shown ? at.x : null
    },
    close: () => placed.clear(),
  }
}
