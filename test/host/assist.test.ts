// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ASSIST_SETTLE_MS, connectHost, DESK_PROTOCOL, framedHost, isAppToHost, isHostToApp, registerAssistField, registerAssistQuery } from '../../src/core/index.js'
import type { DeskHostBridge, FramedWindow, HostClient, HostToApp } from '../../src/core/index.js'
import { ASSIST_WAIT_MS, checkAssistList, createBroadcastRouter, createFrameViews, createMemoryHost } from '../../src/host/index.js'
import type { AssistFieldsAnswer, BroadcastRouter } from '../../src/host/index.js'
import { ASSIST_SPEC_PAGE, ASSIST_SPEC_QUERIES, assistHostSpecs } from '../../src/host/specs.js'
import type { SpecAssert, SpecAssistApp } from '../../src/host/specs.js'
import { laidOut } from '../laidOut.js'

laidOut()
const closing: (() => void)[] = []
afterEach(() => {
  for (const close of closing.splice(0)) close()
  document.body.innerHTML = ''
})

const assert: SpecAssert = {
  equal: (actual, expected, message) => expect(actual, message).toBe(expected),
  deepEqual: (actual, expected, message) => expect(actual, message).toEqual(expected),
}

/** The spec queries registered, as the app's page registers them, until the test ends. */
const specQueries = () => {
  for (const spec of ASSIST_SPEC_QUERIES) closing.push(registerAssistQuery(spec))
}

/** What the specs read back of the page: a checkbox's checked, any other control's value. */
const read = (selector: string) => {
  const el = document.querySelector(selector) as HTMLInputElement
  return el.type === 'checkbox' ? el.checked : el.value
}

/** An app in this page, connected to a host in memory: every message copied each way, as a preload's would be. */
function memoryApp(): SpecAssistApp & { readonly router: BroadcastRouter; readonly client: HostClient; readonly bridge: DeskHostBridge } {
  document.body.innerHTML = ASSIST_SPEC_PAGE
  specQueries()
  const host = createMemoryHost()
  const bridge = host.connect({ id: 'garage', origin: 'http://127.0.0.1:5190' })
  const client = connectHost(bridge)
  closing.push(() => client.close())
  return { assist: host.router.assist, appId: 'garage', router: host.router, client, bridge, read, close: () => client.close() }
}

/** The fields of an answer that has them. */
const listed = (answer: AssistFieldsAnswer) => {
  if (!answer.ok) throw new Error(`No fields: ${answer.reason}`)
  return answer.fields
}

const HOST_PAGE = 'http://localhost:3000'
const APP = 'http://127.0.0.1:5190'

/**
 * An app framed by the browser host: the host's frames (createFrameViews) on one side and the app's framedHost on the
 * other, each message posted between them copied, at its origin and from its window, as the browser would pass it.
 */
function framedApp(): SpecAssistApp {
  const container = document.createElement('div')
  document.body.append(container)
  const appPage = document.createElement('div')
  appPage.innerHTML = ASSIST_SPEC_PAGE
  document.body.append(appPage)
  specQueries()
  let router: BroadcastRouter | null = null
  const views = createFrameViews({
    container,
    workspaces: [{ id: 'garage', title: 'Garage', url: `${APP}/` }],
    onMessage: (id, message) => router?.receive(id, message),
  })
  router = createBroadcastRouter({ deliver: (id, message) => views.post(id, message) })
  router.register({ id: 'garage', origin: APP })
  views.open('garage')
  const frameWindow = views.frame('garage')!.contentWindow!
  // The app's window: its parent is the host page, which hears what it posts as from the frame, at the app's origin.
  const listeners = new Set<(event: MessageEvent) => void>()
  const parent = {
    postMessage(message: unknown, origin: string) {
      if (origin !== HOST_PAGE) return
      window.dispatchEvent(new MessageEvent('message', { data: structuredClone(message), origin: APP, source: frameWindow }))
    },
  }
  const appWindow: FramedWindow = { parent, addEventListener: (_t, l) => listeners.add(l), removeEventListener: (_t, l) => listeners.delete(l) }
  // The host posting to the frame reaches the app's window, from its parent, at the host page's origin.
  ;(frameWindow as unknown as { postMessage: (m: unknown, o: string) => void }).postMessage = (message, origin) => {
    if (origin !== APP) return
    for (const l of [...listeners]) l({ data: structuredClone(message), origin: HOST_PAGE, source: parent } as unknown as MessageEvent)
  }
  const client = connectHost(framedHost([HOST_PAGE], appWindow)!)
  const close = () => {
    client.close()
    views.close()
  }
  closing.push(close)
  return { assist: router.assist, appId: 'garage', read, close }
}

describe('over a host in memory, as an Electron preload passes messages', () => assistHostSpecs({ describe, it }, assert, memoryApp))
describe("over the browser host's frames", () => {
  it('runs in a page at the origin the specs expect', () => expect(location.origin).toBe(HOST_PAGE))
  assistHostSpecs({ describe, it }, assert, framedApp)
})

describe('the protocol', () => {
  it('checks the assistant messages each way', () => {
    const d = DESK_PROTOCOL
    expect(isHostToApp({ desk: d, kind: 'assist', id: 1, verb: 'list' })).toBe(true)
    expect(isHostToApp({ desk: d, kind: 'assist', id: 1, verb: 'set', field: 'f1', value: ['a'] })).toBe(true)
    expect(isHostToApp({ desk: d, kind: 'assist', id: 1, verb: 'undo', field: 'f1' })).toBe(true)
    expect(isHostToApp({ desk: d, kind: 'assist-watch', on: true })).toBe(true)
    for (const bad of [
      { kind: 'assist', id: 1, verb: 'press', field: 'f1' },
      { kind: 'assist', id: 1, verb: 'submit' },
      { kind: 'assist', id: 1, verb: 'click', field: 'f1' },
      { kind: 'assist', id: 1.5, verb: 'list' },
      { kind: 'assist', id: 1, verb: 'set', field: 'f1', value: { a: 1 } },
      { kind: 'assist', id: 1, verb: 'set', field: 'f1', value: Infinity },
      { kind: 'assist', id: 1, verb: 'set', field: 'f 1', value: 'x' },
      { kind: 'assist', id: 1, verb: 'set', field: 'f1', value: 'x'.repeat(10_001) },
      { kind: 'assist-watch', on: 'yes' },
    ]) {
      expect(isHostToApp({ desk: d, ...bad }), JSON.stringify(bad).slice(0, 80)).toBe(false)
    }
    expect(isAppToHost({ desk: d, kind: 'assist-fields', id: 1, list: { fields: [] } })).toBe(true)
    expect(isAppToHost({ desk: d, kind: 'assist-result', id: 1, ok: true })).toBe(true)
    expect(isAppToHost({ desk: d, kind: 'assist-result', id: 1, ok: false, reason: 'excluded' })).toBe(true)
    expect(isAppToHost({ desk: d, kind: 'assist-changed' })).toBe(true)
    expect(isAppToHost({ desk: d, kind: 'assist-result', id: 1, ok: false })).toBe(false)
    expect(isAppToHost({ desk: d, kind: 'assist-fields', id: 'x', list: {} })).toBe(false)
  })

  it('checks what an app lists, dropping a field that fails alone', () => {
    const good = { id: 'f1', name: 'Tyre', kind: 'choice', options: [{ value: 'road', label: 'Road' }, { value: 'x', label: '' }, { value: 'y', label: 'Two\nlines' }] }
    const checked = checkAssistList({
      fields: [
        good,
        { ...good, extra: '<script>' },
        { id: 'f2', name: 'Bad‮name', kind: 'text' },
        { id: 'f3', name: 'x'.repeat(201), kind: 'text' },
        { id: 'f4', name: 'Kind', kind: 'button' },
        { id: 'f5', name: 'Format', kind: 'toggle', format: 'email' },
        { id: 'f6', name: 'Value', kind: 'toggle', value: 'yes' },
        { id: 'f7', name: 'Bounds', kind: 'text', min: 1 },
        { id: 'f 8', name: 'Id', kind: 'text' },
        { id: 'f9', name: 'Fine', kind: 'range', min: 0, max: 10, value: 3, step: 1, undoable: true },
        { id: 'f10', name: 'Undo', kind: 'text', undoable: 'yes' },
        'nonsense',
      ],
      unlabelled: 2,
    })
    expect(checked).toEqual({
      fields: [
        { id: 'f1', name: 'Tyre', kind: 'choice', options: [{ value: 'road', label: 'Road' }] },
        { id: 'f9', name: 'Fine', kind: 'range', min: 0, max: 10, step: 1, offers: true, value: 3, undoable: true },
        { id: 'f10', name: 'Undo', kind: 'text' },
      ],
      unlabelled: 2,
      off: false,
      dropped: 9,
    })
    expect(checkAssistList({ fields: 'none' })).toBeNull()
    expect(checkAssistList({ fields: [good], unlabelled: -1, off: true })).toEqual({ fields: [], unlabelled: 0, off: true, dropped: 0 })
  })
})

describe("the router's assistant", () => {
  /** A router whose app answers by hand: what it was sent, and a way to answer as the app. */
  function manual() {
    const sent: [string, HostToApp][] = []
    const later: { run: () => void; ms: number; cancelled: boolean }[] = []
    let now = 0
    const clock = { now: () => now, later: (run: () => void, ms: number) => { const t = { run, ms, cancelled: false }; later.push(t); return () => (t.cancelled = true) } }
    const router = createBroadcastRouter({ deliver: (id, m) => sent.push([id, m]), clock })
    router.register({ id: 'a', origin: APP })
    router.register({ id: 'b', origin: 'http://127.0.0.1:5191' })
    const asked = (kind: string) => sent.filter(([, m]) => m.kind === kind)
    const tick = (ms: number) => {
      now += ms
      for (const t of later.splice(0)) if (!t.cancelled) (t.ms <= ms ? t.run() : later.push({ ...t, ms: t.ms - ms }))
    }
    return { router, sent, asked, tick }
  }

  it('takes an answer only from the app it asked, for what it asked, and stamps it with that app', async () => {
    const { router, asked } = manual()
    const fields = router.assist.fields('a')
    const [to, request] = asked('assist')[0] as [string, { id: number }]
    expect(to).toBe('a')
    const answer = { desk: 1, kind: 'assist-fields', id: request.id, list: { fields: [{ id: 'f1', name: 'Rider', kind: 'text' }], unlabelled: 0 } }
    expect(router.receive('b', answer)).toBe('not granted')
    expect(router.receive('a', { desk: 1, kind: 'assist-result', id: request.id, ok: true })).toBe('not granted')
    expect(router.receive('a', answer)).toBeNull()
    expect(router.receive('a', answer)).toBe('not granted')
    expect(await fields).toEqual({ ok: true, app: 'a', fields: [{ id: 'f1', name: 'Rider', kind: 'text' }], unlabelled: 0, off: false })
  })

  it('gives up on an app that does not answer, as one on an older Desk never does', async () => {
    const { router, tick } = manual()
    const fields = router.assist.fields('a')
    const set = router.assist.set('a', 'f1', 'x')
    tick(ASSIST_WAIT_MS)
    expect(await fields).toEqual({ ok: false, app: 'a', reason: 'no answer' })
    expect(await set).toEqual({ ok: false, app: 'a', field: 'f1', reason: 'no answer' })
    expect(await router.assist.fields('nobody')).toEqual({ ok: false, app: 'nobody', reason: 'unknown app' })
  })

  it('a page that connects afresh, or an app unregistered, leaves what it was asked unanswered', async () => {
    const { router } = manual()
    const before = router.assist.fields('a')
    router.receive('a', { desk: 1, kind: 'hello' })
    expect(await before).toEqual({ ok: false, app: 'a', reason: 'no answer' })
    const gone = router.assist.undo('a', 'f1')
    router.unregister('a')
    expect(await gone).toEqual({ ok: false, app: 'a', field: 'f1', reason: 'unknown app' })
  })

  it("passes on an app's own refusal, and one it doesn't know as failed", async () => {
    const { router, asked } = manual()
    const one = router.assist.set('a', 'f1', 'x')
    const two = router.assist.set('a', 'f1', 'y')
    const [first, second] = asked('assist').map(([, m]) => (m as { id: number }).id)
    router.receive('a', { desk: 1, kind: 'assist-result', id: first, ok: false, reason: 'excluded' })
    router.receive('a', { desk: 1, kind: 'assist-result', id: second, ok: false, reason: 'pressed it anyway' })
    expect(await one).toEqual({ ok: false, app: 'a', field: 'f1', reason: 'excluded' })
    expect(await two).toEqual({ ok: false, app: 'a', field: 'f1', reason: 'failed' })
    const three = router.assist.undo('a', 'f1')
    router.receive('a', { desk: 1, kind: 'assist-result', id: (asked('assist').at(-1)![1] as { id: number }).id, ok: false, reason: 'changed since' })
    expect(await three).toEqual({ ok: false, app: 'a', field: 'f1', reason: 'changed since' })
    expect(await router.assist.set('a', 'f 1', 'x')).toEqual({ ok: false, app: 'a', field: 'f 1', reason: 'not a valid value' })
    // Past the cap, the answer the app itself gives a long string; nothing is sent.
    const long = 'x'.repeat(10_001)
    expect(await router.assist.set('a', 'f1', long)).toEqual({ ok: false, app: 'a', field: 'f1', reason: 'too long' })
    expect(await router.assist.set('a', 'f1', ['a', long])).toEqual({ ok: false, app: 'a', field: 'f1', reason: 'too long' })
    expect(asked('assist')).toHaveLength(3)
  })

  it("answers malformed for a list that isn't one, refuses a field id no app could list, and no answer when the app can't be reached", async () => {
    const { router, asked } = manual()
    const fields = router.assist.fields('a')
    const [, request] = asked('assist')[0] as [string, { id: number }]
    expect(router.receive('a', { desk: 1, kind: 'assist-fields', id: request.id, list: { fields: 'f1' } })).toBe('malformed')
    expect(await fields).toEqual({ ok: false, app: 'a', reason: 'malformed' })
    expect(await router.assist.undo('a', 'f 1')).toEqual({ ok: false, app: 'a', field: 'f 1', reason: 'no such field' })
    expect(asked('assist')).toHaveLength(1)
    const unreachable = createBroadcastRouter({ deliver: () => { throw new Error('gone') } })
    unreachable.register({ id: 'a', origin: APP })
    expect(await unreachable.assist.set('a', 'f1', 'x')).toEqual({ ok: false, app: 'a', field: 'f1', reason: 'no answer' })
  })

  it('an app unregistered while over its rate is owed no call', () => {
    const { router, tick } = manual()
    const listener = vi.fn()
    router.assist.watch('a', listener)
    for (let i = 0; i < 6; i++) router.receive('a', { desk: 1, kind: 'assist-changed' })
    expect(listener).toHaveBeenCalledTimes(5)
    router.unregister('a')
    tick(1000)
    expect(listener).toHaveBeenCalledTimes(5)
  })

  it('a watcher that throws is no failure of the app that told of a change, and its owed call still comes', () => {
    const { router, tick } = manual()
    const listener = vi.fn()
    router.assist.watch('a', () => { throw new Error('watcher broke') })
    router.assist.watch('a', listener)
    for (let i = 0; i < 5; i++) expect(router.receive('a', { desk: 1, kind: 'assist-changed' })).toBeNull()
    expect(router.receive('a', { desk: 1, kind: 'assist-changed' })).toBe('rate limited')
    expect(listener).toHaveBeenCalledTimes(5)
    expect(() => tick(1000)).not.toThrow()
    expect(listener).toHaveBeenCalledTimes(6)
    tick(1000)
    expect(router.receive('a', { desk: 1, kind: 'assist-changed' })).toBeNull()
    expect(listener).toHaveBeenCalledTimes(7)
  })

  it('an app answers failed when setting a field throws, and changes nothing else', async () => {
    const app = memoryApp()
    document.body.insertAdjacentHTML('beforeend', '<div id="dial"></div>')
    const stop = registerAssistField({ name: 'Dial', kind: 'text', element: document.getElementById('dial')!, set: () => { throw new Error('broken') } })
    try {
      const id = listed(await app.assist.fields(app.appId)).find(f => f.name === 'Dial')!.id
      expect(await app.assist.set(app.appId, id, 'x')).toEqual({ ok: false, app: app.appId, field: id, reason: 'failed' })
    } finally {
      stop()
    }
  })

  it('calls watchers again when an app reconnects, at the change rate however often it says hello', () => {
    const { router, tick } = manual()
    const listener = vi.fn()
    const stop = router.assist.watch('a', listener)
    for (let i = 0; i < 20; i++) router.receive('a', { desk: 1, kind: 'hello' })
    expect(listener).toHaveBeenCalledTimes(5)
    tick(1000)
    expect(listener).toHaveBeenCalledTimes(6)
    stop()
  })

  it('tells an app it is watched while anyone watches, again when it reconnects, and hears its changes only then', () => {
    const { router, asked, tick } = manual()
    const changed = { desk: 1, kind: 'assist-changed' }
    expect(router.receive('a', changed)).toBe('not granted')
    const listener = vi.fn()
    const stop = router.assist.watch('a', listener)
    const stopToo = router.assist.watch('a', listener)
    expect(asked('assist-watch')).toEqual([['a', { desk: 1, kind: 'assist-watch', on: true }]])
    router.receive('a', { desk: 1, kind: 'hello' })
    expect(asked('assist-watch')).toHaveLength(2)
    // A reload may bring other fields: watchers list again.
    expect(listener).toHaveBeenCalled()
    listener.mockClear()
    expect(router.receive('a', changed)).toBeNull()
    expect(listener).toHaveBeenCalledTimes(2)
    // Past its rate, one more call when it refills, however many it sends meanwhile.
    // (The reconnect spent one of the burst.)
    for (let i = 0; i < 10; i++) router.receive('a', changed)
    expect(listener).toHaveBeenCalledTimes(8)
    tick(1000)
    expect(listener).toHaveBeenCalledTimes(10)
    stop()
    expect(asked('assist-watch')).toHaveLength(2)
    stopToo()
    stopToo()
    expect(asked('assist-watch').at(-1)).toEqual(['a', { desk: 1, kind: 'assist-watch', on: false }])
    expect(router.receive('a', changed)).toBe('not granted')
  })

  it('a hosted app tells its host when its fields change, while watched', async () => {
    const app = memoryApp()
    const changed = vi.fn()
    const stop = app.assist.watch(app.appId, changed)
    // The app loads what reads its page as the host first asks: watching from then on.
    await app.assist.fields(app.appId)
    const label = document.createElement('label')
    label.innerHTML = 'Bell <input type="checkbox">'
    document.body.append(label)
    await new Promise(resolve => setTimeout(resolve, ASSIST_SETTLE_MS + 50))
    expect(changed).toHaveBeenCalledTimes(1)
    expect(listed(await app.assist.fields(app.appId)).map(f => f.name)).toContain('Bell')
    stop()
    label.remove()
    await new Promise(resolve => setTimeout(resolve, ASSIST_SETTLE_MS + 50))
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it('an app turned off answers that it is off, and refuses every set', async () => {
    const app = memoryApp()
    const id = listed(await app.assist.fields(app.appId))[0]!.id
    document.documentElement.setAttribute('data-assist', 'off')
    try {
      expect(await app.assist.fields(app.appId)).toEqual({ ok: true, app: app.appId, fields: [], unlabelled: 0, off: true })
      expect(await app.assist.set(app.appId, id, 'x')).toEqual({ ok: false, app: app.appId, field: id, reason: 'off' })
    } finally {
      document.documentElement.removeAttribute('data-assist')
    }
  })

  it('a connection closed while the page reader loads sets nothing it was asked', async () => {
    const app = memoryApp()
    const id = listed(await app.assist.fields(app.appId)).find(f => f.name === 'Rider name')!.id
    const answer = app.assist.set(app.appId, id, 'Grace')
    app.client.close()
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(read('#spec-rider')).toBe('Ada')
    void answer
  })

  it('a closed connection answers nothing', async () => {
    vi.useFakeTimers()
    try {
      const app = memoryApp()
      app.client.close()
      const fields = app.assist.fields(app.appId)
      vi.advanceTimersByTime(ASSIST_WAIT_MS)
      expect(await fields).toEqual({ ok: false, app: app.appId, reason: 'no answer' })
    } finally {
      vi.useRealTimers()
    }
  })
})
