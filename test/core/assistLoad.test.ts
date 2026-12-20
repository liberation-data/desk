// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import type { HostToApp } from '../../src/core/index.js'

/** How many loads of the page reader fail before one succeeds; and how often a watch was armed. */
let failing = 0
const armed = vi.fn()
vi.mock('../../src/assist/index.js', async importOriginal => {
  if (failing > 0) {
    failing--
    throw new Error('A chunk the network dropped')
  }
  const real = await importOriginal<typeof import('../../src/assist/index.js')>()
  return {
    ...real,
    watchAssistFields: (...args: Parameters<typeof real.watchAssistFields>) => {
      armed()
      return real.watchAssistFields(...args)
    },
  }
})

afterEach(() => {
  document.body.innerHTML = ''
})

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise(resolve => setTimeout(resolve, 0))
}

it('tries the page reader again at the next ask after a load that failed, and arms a waiting watch once', async () => {
  failing = 1
  const { connectHost, DESK_PROTOCOL } = await import('../../src/core/index.js')
  document.body.innerHTML = '<label>Name <input id="f" value="Ada"></label>'
  let listener: (message: HostToApp) => void = () => {}
  const sent: { kind: string; id?: number }[] = []
  const client = connectHost({ version: DESK_PROTOCOL, send: m => sent.push(m as never), onMessage: l => ((listener = l), () => {}) })
  sent.length = 0
  // The watch and the first asks share the load that fails: no list, a set that failed, and no watch armed.
  listener({ desk: DESK_PROTOCOL, kind: 'assist-watch', on: true })
  listener({ desk: DESK_PROTOCOL, kind: 'assist', id: 1, verb: 'list' })
  listener({ desk: DESK_PROTOCOL, kind: 'assist', id: 2, verb: 'set', field: 'f1', value: 'x' })
  // And a query's: no list of queries (the host gives up on it), and a query that failed, as its own kind of answer.
  listener({ desk: DESK_PROTOCOL, kind: 'assist', id: 5, verb: 'queries' })
  listener({ desk: DESK_PROTOCOL, kind: 'assist', id: 6, verb: 'query', name: 'search', args: {}, maxBytes: 100 })
  await settle()
  expect(sent).toEqual([
    { desk: DESK_PROTOCOL, kind: 'assist-result', id: 2, ok: false, reason: 'failed' },
    { desk: DESK_PROTOCOL, kind: 'assist-answer', id: 6, ok: false, reason: 'failed' },
  ])
  sent.length = 1
  expect(armed).not.toHaveBeenCalled()
  // The next ask loads it again: answered, and the waiting watch armed, once however many asks follow.
  listener({ desk: DESK_PROTOCOL, kind: 'assist', id: 3, verb: 'list' })
  listener({ desk: DESK_PROTOCOL, kind: 'assist', id: 4, verb: 'list' })
  // Its first real load transforms the module and what it imports, which takes longer than a few ticks.
  await vi.waitFor(() =>
    expect(sent.slice(1).map(m => [m.kind, m.id])).toEqual([
      ['assist-fields', 3],
      ['assist-fields', 4],
    ]),
  )
  expect(armed).toHaveBeenCalledTimes(1)
  client.close()
})
