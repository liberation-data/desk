import type { AssistQuerySpec } from '../core/assist.js'
import type { HostAssist } from './assist.js'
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

/*
 * THE ASSISTANT'S SHARED SPECS: what a host's assistant reads and sets in an app's page, run over each host's
 * transport (an Electron preload and its router, the browser host's frames), so a transport that loses or changes a
 * message fails here.
 */

/**
 * An app's page under test, opened with `ASSIST_SPEC_PAGE` in its body and each of `ASSIST_SPEC_QUERIES` registered
 * (`registerAssistQuery`, stopped as it closes), as a host's assistant reaches it.
 */
export interface SpecAssistApp {
  /** The host's assistant (the router's `assist`), and the id the host registered the app under. */
  readonly assist: HostAssist
  readonly appId: string
  /** What the control at `selector` in the app's page holds now: a checkbox's checked, any other's value. */
  read(selector: string): unknown
  close(): void | Promise<void>
}

/**
 * The page the specs open: three labelled fields, one more the app marks as one that could share (`data-assist-value`),
 * one control with no name, and three that must never be listed (a password, a card number and a field in a
 * `data-assist="off"` region), each with a value the host must never see.
 */
export const ASSIST_SPEC_PAGE = `
<label for="spec-rider">Rider name</label><input id="spec-rider" value="Ada">
<label>Tyre <select id="spec-tyre"><option value="road">Road</option><option value="gravel">Gravel</option></select></label>
<label><input id="spec-guards" type="checkbox"> Mudguards</label>
<label>Sort <select id="spec-sort" data-assist-value><option value="new">Newest</option><option value="old">Oldest</option></select></label>
<label>Password <input id="spec-password" type="password" value="hunter2"></label>
<label>Card <input id="spec-card" autocomplete="cc-number" data-assist-name="Card" data-assist-value value="4111111111111111"></label>
<div data-assist="off"><label>Notes <input id="spec-notes" data-assist-value value="private notes"></label></div>
<input id="spec-bare" value="unnamed">
`

/** The rides the spec query answers from: forty, alternately on road and gravel tyres, one a day back from today. */
const SPEC_RIDES = Array.from({ length: 40 }, (_, i) => ({ ride: i + 1, tyre: i % 2 ? 'gravel' : 'road', km: 20 + i, daysAgo: i }))

/**
 * The queries the specs ask (desk#371), which the app's page registers beside `ASSIST_SPEC_PAGE`, each with its own
 * `registerAssistQuery`: `rides`, the rides on a tyre within a time, newest first, at most `limit`. Its answer is
 * `{ rides, total }`, so a cut leaves out rides from the end.
 */
export const ASSIST_SPEC_QUERIES: readonly AssistQuerySpec[] = [
  {
    name: 'rides',
    description: 'Rides on a tyre within a time, newest first',
    params: {
      tyre: { kind: 'choice', options: ['road', 'gravel'] },
      since: { kind: 'duration', max: 'P30D' },
      limit: { kind: 'number', min: 1, max: 40, integer: true },
    },
    run: args => {
      const rides = SPEC_RIDES.filter(r => (args.tyre === undefined || r.tyre === args.tyre) && (args.since === undefined || r.daysAgo * 86_400 <= (args.since as number)))
      return { rides: rides.slice(0, (args.limit as number | undefined) ?? rides.length), total: rides.length }
    },
  },
]

/**
 * The specs every host's assistant keeps. [open] opens an app showing `ASSIST_SPEC_PAGE`, with `ASSIST_SPEC_QUERIES`
 * registered, connected to its host, with the person's choice of what it shares at Desk's default
 * (`ASSIST_SHARING_OFF`); a spec that changes it puts it back.
 */
export function assistHostSpecs(suite: SpecSuite, assert: SpecAssert, open: () => SpecAssistApp | Promise<SpecAssistApp>): void {
  const fieldsOf = async (app: SpecAssistApp) => {
    const answer = await app.assist.fields(app.appId)
    if (!answer.ok) throw new Error(`No fields: ${answer.reason}`)
    return answer
  }
  const idOf = async (app: SpecAssistApp, name: string) => {
    const field = (await fieldsOf(app)).fields.find(f => f.name === name)
    if (!field) throw new Error(`No field named ${name}`)
    return field.id
  }

  suite.describe("the host's assistant: what an app lists", () => {
    suite.it('lists the labelled fields, by name and kind, stamped with the app the host registered', async () => {
      const app = await open()
      const answer = await fieldsOf(app)
      assert.equal(answer.app, app.appId)
      assert.deepEqual(Object.fromEntries(answer.fields.map(f => [f.name, f.kind])), { 'Rider name': 'text', Tyre: 'choice', Mudguards: 'toggle', Sort: 'choice' })
      assert.deepEqual(answer.fields.find(f => f.name === 'Tyre')?.options, [{ value: 'road', label: 'Road' }, { value: 'gravel', label: 'Gravel' }])
      assert.equal(answer.fields.every(f => f.undoable === true), true, 'a text field, a select and a checkbox are undoable')
      assert.equal(answer.unlabelled, 1, 'the control with no name is counted, not listed')
      await app.close()
    })

    suite.it('never sends a value, nor a password, a card number or anything in an off region', async () => {
      const app = await open()
      const answer = await fieldsOf(app)
      const sent = JSON.stringify(answer)
      for (const secret of ['Ada', 'hunter2', '4111111111111111', 'private notes', 'unnamed', 'Password', 'Card', 'Notes']) {
        assert.equal(sent.includes(secret), false, `${secret} left the app`)
      }
      assert.equal(answer.fields.some(f => 'value' in f), false, 'no field shares what it holds, the choice made included')
      await app.close()
    })

    suite.it('says a marked field offers, and passes its value on only once the person turns sharing on', async () => {
      const app = await open()
      const before = await fieldsOf(app)
      assert.deepEqual(before.fields.filter(f => f.offers === true).map(f => f.name), ['Sort'], 'only the marked field offers')
      assert.equal(before.fields.some(f => 'value' in f), false, 'nothing shares until the person chooses')
      const kept = app.assist.sharing(app.appId)
      try {
        app.assist.setSharing(app.appId, { values: 'on' })
        const after = await fieldsOf(app)
        assert.deepEqual(after.fields.filter(f => 'value' in f).map(f => [f.name, f.value]), [['Sort', 'new']], 'the marked field alone shares')
        for (const secret of ['Ada', 'hunter2', '4111111111111111', 'private notes', 'unnamed']) {
          assert.equal(JSON.stringify(after).includes(secret), false, `${secret} left the app with sharing on`)
        }
      } finally {
        app.assist.setSharing(app.appId, kept)
      }
      await app.close()
    })
  })

  suite.describe("the host's assistant: setting and undoing", () => {
    suite.it('sets a text field, a choice and a checkbox in the page', async () => {
      const app = await open()
      for (const [name, value] of [['Rider name', 'Grace'], ['Tyre', 'gravel'], ['Mudguards', true]] as const) {
        const outcome = await app.assist.set(app.appId, await idOf(app, name), value)
        assert.deepEqual(outcome.ok, true, `${name}: ${JSON.stringify(outcome)}`)
      }
      assert.equal(await app.read('#spec-rider'), 'Grace')
      assert.equal(await app.read('#spec-tyre'), 'gravel')
      assert.equal(await app.read('#spec-guards'), true)
      await app.close()
    })

    suite.it('refuses a value a field does not take, and an id it never listed, changing nothing', async () => {
      const app = await open()
      const tyre = await idOf(app, 'Tyre')
      const refused = await app.assist.set(app.appId, tyre, 'unicycle')
      assert.deepEqual(refused, { ok: false, app: app.appId, field: tyre, reason: 'not an option' })
      assert.equal((await app.assist.set(app.appId, 'nope', 'x')).ok, false)
      assert.equal(await app.read('#spec-tyre'), 'road')
      assert.equal(await app.read('#spec-password'), 'hunter2')
      assert.equal(await app.read('#spec-card'), '4111111111111111')
      await app.close()
    })

    suite.it('undoes the last set, once', async () => {
      const app = await open()
      const rider = await idOf(app, 'Rider name')
      await app.assist.set(app.appId, rider, 'Grace')
      assert.deepEqual(await app.assist.undo(app.appId, rider), { ok: true, app: app.appId, field: rider })
      assert.equal(await app.read('#spec-rider'), 'Ada')
      assert.deepEqual(await app.assist.undo(app.appId, rider), { ok: false, app: app.appId, field: rider, reason: 'nothing to undo' })
      await app.close()
    })
  })

  /** Runs `body` with the app's values on (or `policy`), putting the person's choice back after. */
  const sharing = async (app: SpecAssistApp, body: () => Promise<void>, policy: Parameters<HostAssist['setSharing']>[1] = { values: 'on' }) => {
    const kept = app.assist.sharing(app.appId)
    try {
      app.assist.setSharing(app.appId, policy)
      await body()
    } finally {
      app.assist.setSharing(app.appId, kept)
    }
  }

  suite.describe("the host's assistant: an app's queries", () => {
    suite.it('lists the queries the app registered, with their params, whatever the choice', async () => {
      const app = await open()
      const answer = await app.assist.queries(app.appId)
      assert.deepEqual(answer, {
        ok: true,
        app: app.appId,
        queries: [
          {
            name: 'rides',
            description: 'Rides on a tyre within a time, newest first',
            params: { tyre: { kind: 'choice', options: ['road', 'gravel'] }, since: { kind: 'duration', max: 2_592_000 }, limit: { kind: 'number', min: 1, max: 40, integer: true } },
          },
        ],
      })
      await app.close()
    })

    suite.it("runs a query, its result marked as the app's data", async () => {
      const app = await open()
      await sharing(app, async () => {
        const outcome = await app.assist.query(app.appId, 'rides', { tyre: 'gravel', since: 'P5D', limit: 2 })
        assert.deepEqual(outcome, {
          ok: true,
          app: app.appId,
          name: 'rides',
          result: { kind: 'app-data', app: app.appId, query: 'rides', data: { rides: [{ ride: 2, tyre: 'gravel', km: 21, daysAgo: 1 }, { ride: 4, tyre: 'gravel', km: 23, daysAgo: 3 }], total: 3 } },
        })
      })
      await app.close()
    })

    suite.it('refuses arguments its params do not take, naming the param', async () => {
      const app = await open()
      await sharing(app, async () => {
        const refused = async (args: Record<string, unknown>) => {
          const outcome = await app.assist.query(app.appId, 'rides', args)
          return outcome.ok ? 'ran' : [outcome.reason, outcome.param]
        }
        assert.deepEqual(await refused({ tyre: 'unicycle' }), ['not an option', 'tyre'])
        assert.deepEqual(await refused({ limit: 41 }), ['out of range', 'limit'])
        assert.deepEqual(await refused({ limit: 1.5 }), ['not a valid value', 'limit'])
        assert.deepEqual(await refused({ since: 'P1Y' }), ['not a valid value', 'since'])
        assert.deepEqual(await refused({ since: 'P31D' }), ['out of range', 'since'])
        assert.deepEqual(await refused({ speed: 30 }), ['not a valid value', 'speed'])
        const unknown = await app.assist.query(app.appId, 'nope', {})
        assert.deepEqual(unknown, { ok: false, app: app.appId, name: 'nope', reason: 'no such query' })
      })
      await app.close()
    })

    suite.it('runs no query with values off, and only those the person names with only', async () => {
      const app = await open()
      assert.deepEqual(await app.assist.query(app.appId, 'rides', {}), { ok: false, app: app.appId, name: 'rides', reason: 'values off' })
      await sharing(app, async () => assert.deepEqual(await app.assist.query(app.appId, 'rides', {}), { ok: false, app: app.appId, name: 'rides', reason: 'values off' }), { values: 'on', only: { fields: ['Sort'] } })
      await sharing(app, async () => assert.equal((await app.assist.query(app.appId, 'rides', {})).ok, true), { values: 'on', only: { queries: ['rides'] } })
      await app.close()
    })

    suite.it('cuts a result to the bytes asked, saying how many it left out', async () => {
      const app = await open()
      await sharing(app, async () => {
        const outcome = await app.assist.query(app.appId, 'rides', {}, { maxBytes: 400 })
        if (!outcome.ok) throw new Error(`Refused: ${outcome.reason}`)
        const data = outcome.result.data as { rides: unknown[]; total: number }
        assert.equal(new TextEncoder().encode(JSON.stringify(data)).length <= 400, true, 'within the bytes asked')
        assert.equal(data.total, 40)
        assert.equal(data.rides.length > 0 && data.rides.length < 40, true, 'some rides kept, some left out')
        assert.deepEqual(outcome.cut, { left: 40 - data.rides.length })
      })
      await app.close()
    })
  })
}
