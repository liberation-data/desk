// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { assistSign, connectHost, drawAssistSignIn, isAppToHost, isHostToApp, WINDOW_ATTRIBUTE } from '../../src/core/index.js'
import type { HostClient } from '../../src/core/index.js'
import { ASSIST_QUIET_MS, ASSIST_WAIT_MS, createMemoryHost } from '../../src/host/index.js'
import type { AssistDriving, MemoryHost } from '../../src/host/index.js'
import { laidOut } from '../laidOut.js'

/*
 * The assistant's sign (desk#372): the host keeps the run, and the app draws it. Driven with a clock the test moves,
 * so the quiet period is counted exactly.
 */

laidOut()
const closing: (() => void)[] = []
afterEach(() => {
  for (const close of closing.splice(0)) close()
  document.body.innerHTML = ''
})

/** A clock whose time moves only when the test says. */
function manualClock() {
  let now = 0
  let timers: { at: number; run: () => void }[] = []
  return {
    now: () => now,
    later(run: () => void, ms: number) {
      const timer = { at: now + ms, run }
      timers.push(timer)
      return () => void (timers = timers.filter(t => t !== timer))
    },
    advance(ms: number) {
      now += ms
      for (const t of timers.filter(t => t.at <= now)) {
        timers = timers.filter(x => x !== t)
        t.run()
      }
    },
  }
}

const PAGE = `<label for="rider">Rider name</label><input id="rider" value="Ada">`

const bridges = new WeakMap<MemoryHost, ReturnType<MemoryHost['connect']>>()
const bridgeOf = (host: MemoryHost) => bridges.get(host)!

function app(page = PAGE): { host: MemoryHost; client: HostClient; clock: ReturnType<typeof manualClock>; field: () => Promise<string> } {
  document.body.innerHTML = page
  const clock = manualClock()
  const host = createMemoryHost({ clock })
  const bridge = host.connect({ id: 'garage', origin: 'http://127.0.0.1:5190' })
  bridges.set(host, bridge)
  const client = connectHost(bridge)
  closing.push(() => client.close())
  const field = async () => {
    const answer = await host.router.assist.fields('garage')
    if (!answer.ok) throw new Error(answer.reason)
    return answer.fields[0]!.id
  }
  return { host, client, clock, field }
}

const frameText = () => document.querySelector('[data-desk-assist-frame] .desk-assist-sign-text')?.textContent ?? null
const said = () => document.querySelector('.desk-assist-said')?.textContent ?? null

describe("the assistant's sign", () => {
  it('starts with a set, frames a page with no Desk windows, and says so once', async () => {
    const { host, field } = app()
    const heard: (AssistDriving | null)[] = []
    host.router.assist.watchDriving((appId, driving) => appId === 'garage' && heard.push(driving))
    const id = await field()
    expect(host.router.assist.drivingOf('garage'), 'listing alone does not drive').toBeNull()

    expect((await host.router.assist.set('garage', id, 'Grace')).ok).toBe(true)
    expect(host.router.assist.drivingOf('garage')).toEqual({ name: 'Assistant', opened: false })
    expect(frameText()).toBe('Assistant is using this window')
    expect(document.querySelector('[data-desk-assist-frame] button')?.getAttribute('aria-label')).toBe('Stop Assistant')
    expect(said(), 'the region is added empty, so a screen reader hears it fill').toBe('')
    await vi.waitFor(() => expect(said()).toBe('Assistant is using this window'))

    await host.router.assist.set('garage', id, 'Hopper')
    expect(heard, 'a second call in the run is the same run').toEqual([{ name: 'Assistant', opened: false }])
  })

  it('says nothing for a run stopped before its words were due', async () => {
    const { host, field } = app()
    await host.router.assist.set('garage', await field(), 'Grace')
    host.router.assist.stop()
    await new Promise(resolve => setTimeout(resolve, 300))
    expect(said()).toBe('')
  })

  it('ends a quiet period after the last answer, not the first', async () => {
    const { host, clock, field } = app()
    const id = await field()
    await host.router.assist.set('garage', id, 'Grace')
    clock.advance(ASSIST_QUIET_MS - 1)
    await host.router.assist.undo('garage', id)
    clock.advance(ASSIST_QUIET_MS - 1)
    expect(host.router.assist.drivingOf('garage'), 'the undo kept it going').not.toBeNull()
    clock.advance(1)
    expect(host.router.assist.drivingOf('garage')).toBeNull()
    expect(frameText()).toBeNull()
    expect(said()).toBe('')
  })

  it('names the assistant, and says when it opened the window', async () => {
    const { host, field } = app()
    host.router.assist.setName('  Moon‮ ')
    host.router.assist.opened('garage')
    expect(host.router.assist.drivingOf('garage')).toEqual({ name: 'Moon', opened: true })
    expect(frameText()).toBe('Moon opened this window and is using it')
    host.router.assist.setName('')
    expect(frameText(), 'an empty name is the default').toBe('Assistant opened this window and is using it')
    await host.router.assist.set('garage', await field(), 'Grace')
    expect(host.router.assist.drivingOf('garage')?.opened, 'a set keeps what the run said').toBe(true)
  })

  it('says when the host opens the window for a run already under way', async () => {
    const { host, field } = app()
    const heard: (AssistDriving | null)[] = []
    host.router.assist.watchDriving((_, driving) => heard.push(driving))
    await host.router.assist.set('garage', await field(), 'Grace')
    host.router.assist.opened('garage')
    expect(host.router.assist.drivingOf('garage')).toEqual({ name: 'Assistant', opened: true })
    expect(frameText()).toBe('Assistant opened this window and is using it')
    host.router.assist.opened('garage')
    expect(heard, 'told once for the change, not again').toEqual([
      { name: 'Assistant', opened: false },
      { name: 'Assistant', opened: true },
    ])
  })

  it('says the sign again for the next run', async () => {
    const { host, clock, field } = app()
    const id = await field()
    await host.router.assist.set('garage', id, 'Grace')
    await vi.waitFor(() => expect(said()).toBe('Assistant is using this window'))
    clock.advance(ASSIST_QUIET_MS)
    expect(said()).toBe('')
    host.router.assist.setName('Moon')
    await host.router.assist.set('garage', id, 'Hopper')
    await vi.waitFor(() => expect(said()).toBe('Moon is using this window'))
  })

  it("ends at the sign's Stop, and tells the host", async () => {
    const { host, field } = app()
    const stops: string[] = []
    host.router.assist.onStop(appId => stops.push(appId))
    const heard: (AssistDriving | null)[] = []
    host.router.assist.watchDriving((_, driving) => heard.push(driving))
    await host.router.assist.set('garage', await field(), 'Grace')
    ;(document.querySelector('[data-desk-assist-frame] button') as HTMLButtonElement).click()
    expect(frameText(), 'gone at once').toBeNull()
    expect(stops).toEqual(['garage'])
    expect(host.router.assist.drivingOf('garage')).toBeNull()
    expect(heard.at(-1)).toBeNull()
    expect(host.log.some(entry => entry.refusal), 'nothing refused').toBe(false)
  })

  it("ends at the host's own stop, without calling onStop", async () => {
    const { host, field } = app()
    const stops: string[] = []
    host.router.assist.onStop(appId => stops.push(appId))
    await host.router.assist.set('garage', await field(), 'Grace')
    host.router.assist.stop()
    expect(host.router.assist.drivingOf('garage')).toBeNull()
    expect(frameText()).toBeNull()
    expect(stops).toEqual([])
  })

  it("ends only the named app's run at a stop, and every app's with none named", () => {
    const { host } = app()
    host.connect({ id: 'rides', origin: 'http://127.0.0.1:5191' })
    host.router.assist.opened('garage')
    host.router.assist.opened('rides')
    host.router.assist.stop('rides')
    expect(host.router.assist.drivingOf('rides')).toBeNull()
    expect(host.router.assist.drivingOf('garage')).not.toBeNull()
    host.router.assist.opened('rides')
    host.router.assist.stop()
    expect(host.router.assist.drivingOf('garage')).toBeNull()
    expect(host.router.assist.drivingOf('rides')).toBeNull()
  })

  it('starts no run in an app the host has not registered', async () => {
    const { host } = app()
    const heard: string[] = []
    host.router.assist.watchDriving(appId => heard.push(appId))
    host.router.assist.opened('nobody')
    expect(await host.router.assist.set('nobody', 'f1', 'Grace')).toMatchObject({ ok: false, reason: 'unknown app' })
    expect(host.router.assist.drivingOf('nobody')).toBeNull()
    expect(heard).toEqual([])
  })

  it('tells every watcher when one throws', () => {
    const { host } = app()
    host.router.assist.watchDriving(() => {
      throw new Error('broken')
    })
    const heard: (AssistDriving | null)[] = []
    host.router.assist.watchDriving((_, driving) => heard.push(driving))
    host.router.assist.opened('garage')
    expect(heard).toEqual([{ name: 'Assistant', opened: true }])
  })

  it('refuses a Stop from an app nobody is driving', () => {
    const { host } = app()
    expect(host.router.receive('garage', { desk: 1, kind: 'assist-stop' })).toBe('not granted')
  })

  it("keeps the host's state when the app draws nothing, and ends it when the app goes", async () => {
    const { host, client, clock, field } = app()
    const id = await field()
    client.close()
    const set = host.router.assist.set('garage', id, 'Grace')
    expect(host.router.assist.drivingOf('garage'), 'the host holds the run though no page answers').not.toBeNull()
    clock.advance(ASSIST_WAIT_MS)
    expect((await set).ok).toBe(false)
    expect(host.router.assist.drivingOf('garage'), 'and through the quiet period after').not.toBeNull()
    const heard: (AssistDriving | null)[] = []
    host.router.assist.watchDriving((_, driving) => heard.push(driving))
    host.router.unregister('garage')
    expect(host.router.assist.drivingOf('garage')).toBeNull()
    expect(heard).toEqual([null])
  })

  it('draws in a window that draws it, round what the assistant touched', async () => {
    const { host, field } = app(`<section ${WINDOW_ATTRIBUTE}="w1">${PAGE}</section>`)
    const window = document.querySelector('section')!
    closing.push(drawAssistSignIn(window))
    await host.router.assist.set('garage', await field(), 'Grace')
    expect(assistSign()?.window).toBe(window)
    expect(frameText(), 'no page frame while a window draws it').toBeNull()
  })

  it('lets a run opened for the assistant end quietly when no call comes', () => {
    const { host, clock } = app()
    host.router.assist.opened('garage')
    clock.advance(ASSIST_QUIET_MS - 1)
    expect(host.router.assist.drivingOf('garage')).not.toBeNull()
    clock.advance(1)
    expect(host.router.assist.drivingOf('garage')).toBeNull()
    expect(frameText()).toBeNull()
  })

  it('stays stopped when a call the stop overtook answers after it', async () => {
    const { host, client, clock, field } = app()
    const id = await field()
    client.close()
    const set = host.router.assist.set('garage', id, 'Grace')
    host.router.assist.stop('garage')
    const heard: (AssistDriving | null)[] = []
    host.router.assist.watchDriving((_, driving) => heard.push(driving))
    clock.advance(ASSIST_WAIT_MS)
    await set
    clock.advance(ASSIST_QUIET_MS)
    expect(host.router.assist.drivingOf('garage')).toBeNull()
    expect(heard, 'nothing started again, nothing ended twice').toEqual([])
  })

  it('ends the run when the app goes with a call still waiting', async () => {
    const { host, client, field } = app()
    const id = await field()
    client.close()
    const set = host.router.assist.set('garage', id, 'Grace')
    host.router.unregister('garage')
    expect(host.router.assist.drivingOf('garage')).toBeNull()
    expect(await set).toMatchObject({ ok: false, reason: 'unknown app' })
  })

  it('takes the sign away when the client closes, and draws it again when the page connects afresh', async () => {
    const { host, client, field } = app()
    await host.router.assist.set('garage', await field(), 'Grace')
    client.close()
    expect(assistSign()).toBeNull()
    expect(frameText()).toBeNull()
    expect(host.router.assist.drivingOf('garage'), "the host's run goes on").not.toBeNull()
    const again = connectHost(bridgeOf(host))
    closing.push(() => again.close())
    expect(frameText(), 'told again at its hello').toBe('Assistant is using this window')
  })

  it("leaves one connection's sign when another in the page closes", async () => {
    const { host, field } = app()
    const other = connectHost(host.connect({ id: 'rides', origin: 'http://127.0.0.1:5191' }))
    await host.router.assist.set('garage', await field(), 'Grace')
    other.close()
    expect(frameText()).toBe('Assistant is using this window')
  })

  it('draws the page frame again after the app rewrites its body', async () => {
    const { host, field } = app()
    const id = await field()
    await host.router.assist.set('garage', id, 'Grace')
    document.body.innerHTML = PAGE
    expect(frameText()).toBeNull()
    await host.router.assist.set('garage', await field(), 'Hopper')
    expect(frameText()).toBe('Assistant is using this window')
  })

  it('carries the messages both ways', () => {
    expect(isHostToApp({ desk: 1, kind: 'assist-driving', driving: { name: 'Moon', opened: false } })).toBe(true)
    expect(isHostToApp({ desk: 1, kind: 'assist-driving', driving: null })).toBe(true)
    expect(isHostToApp({ desk: 1, kind: 'assist-driving', driving: { name: '', opened: false } })).toBe(false)
    expect(isHostToApp({ desk: 1, kind: 'assist-driving', driving: { name: 'x'.repeat(201), opened: false } })).toBe(false)
    expect(isHostToApp({ desk: 1, kind: 'assist-driving', driving: { name: '   ', opened: false } }), 'no blank name').toBe(false)
    expect(isHostToApp({ desk: 1, kind: 'assist-driving', driving: { name: 'Moon\nis done', opened: false } }), 'one line').toBe(false)
    expect(isHostToApp({ desk: 1, kind: 'assist-driving', driving: { name: 'Moon\u202e', opened: false } }), 'plain').toBe(false)
    expect(isHostToApp({ desk: 1, kind: 'assist-driving', driving: { name: 'Moon' } })).toBe(false)
    expect(isAppToHost({ desk: 1, kind: 'assist-stop' })).toBe(true)
  })
})
