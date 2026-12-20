// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { answerAssist, fitAssistResult, listAssistQueries, parseAssistDuration, runAssistQuery } from '../../src/assist/index.js'
import {
  ASSIST_QUERIES_IN_FLIGHT,
  ASSIST_QUERY_MS,
  ASSIST_REFUSALS,
  ASSIST_RESULT_DEFAULT,
  connectHost,
  DESK_PROTOCOL,
  isAppToHost,
  isHostToApp,
  MAX_ASSIST_PARAMS,
  MAX_ASSIST_QUERIES,
  MAX_ASSIST_RESULT,
  registerAssistQuery,
} from '../../src/core/index.js'
import type { AppToHost, AssistArgs, AssistParamSpec, AssistQuerySpec, HostToApp } from '../../src/core/index.js'

/*
 * An app's queries (desk#371), at the app's end: what it lists, how it checks arguments before `run`, how it holds a
 * result to the bytes asked, and how long it lets one run. The host checks again (test/host/assistQuery.test.ts).
 */

const closing: (() => void)[] = []
afterEach(() => {
  for (const close of closing.splice(0)) close()
  vi.useRealTimers()
})
const register = (spec: AssistQuerySpec) => closing.push(registerAssistQuery(spec))

const LOG = [
  { level: 'error', text: 'indexer stopped', at: 10 },
  { level: 'warn', text: 'indexer slow', at: 20 },
  { level: 'info', text: 'indexer started', at: 30 },
  { level: 'warn', text: 'disk nearly full', at: 40 },
]

/** The log search the issue asks for, recording what `run` was called with. */
function search(calls: AssistArgs[] = []): AssistQuerySpec {
  return {
    name: 'search',
    description: 'Log lines matching a level, text and time range',
    params: {
      level: { kind: 'choice', options: ['error', 'warn', 'info'] },
      text: { kind: 'string', max: 20 },
      since: { kind: 'duration', max: 'P7D' },
      limit: { kind: 'number', min: 1, max: 200, integer: true },
      exact: 'boolean',
    },
    run: args => {
      calls.push(args)
      const lines = LOG.filter(l => (args.level === undefined || l.level === args.level) && (args.text === undefined || l.text.includes(args.text as string)))
      return { lines: lines.slice(0, (args.limit as number | undefined) ?? lines.length), more: lines.length > ((args.limit as number | undefined) ?? lines.length) }
    },
  }
}

describe('queries: what an app lists', () => {
  it('lists a registered query with its params as the host checks them: a kind alone made a param, a duration in seconds', () => {
    register(search())
    expect(listAssistQueries()).toEqual([
      {
        name: 'search',
        description: 'Log lines matching a level, text and time range',
        params: {
          level: { kind: 'choice', options: ['error', 'warn', 'info'] },
          text: { kind: 'string', max: 20 },
          since: { kind: 'duration', max: 604_800 },
          limit: { kind: 'number', min: 1, max: 200, integer: true },
          exact: { kind: 'boolean' },
        },
      },
    ])
  })

  it('keeps required only as true, and lists its own maxBytes', () => {
    register({ name: 'one', description: 'One', params: { a: { kind: 'string', required: true }, b: { kind: 'number', required: false, integer: false } }, maxBytes: 1000, run: () => null })
    expect(listAssistQueries()).toEqual([{ name: 'one', description: 'One', params: { a: { kind: 'string', required: true }, b: { kind: 'number' } }, maxBytes: 1000 }])
  })

  it('makes a description one plain line', () => {
    register({ name: 'one', description: 'Two\nlines‮ reversed', run: () => null })
    expect(listAssistQueries()[0]?.description).toBe('Two lines reversed')
  })

  it('leaves out a query whose spec fails, and answers it as no such query', async () => {
    const many = Object.fromEntries(Array.from({ length: MAX_ASSIST_PARAMS + 1 }, (_, i) => [`p${i}`, 'string' as const]))
    const bad: AssistQuerySpec[] = [
      { name: 'Search', description: 'Capitals', run: () => null },
      { name: '1st', description: 'A digit first', run: () => null },
      { name: 'x'.repeat(65), description: 'Too long a name', run: () => null },
      { name: 'empty', description: ' ', run: () => null },
      { name: 'params', description: 'Too many params', params: many, run: () => null },
      { name: 'param-name', description: 'A bad param name', params: { 'no spaces': 'string' }, run: () => null },
      { name: 'proto', description: 'A param named __proto__', params: JSON.parse('{"__proto__": "string"}'), run: () => null },
      { name: 'kind', description: 'A kind that is none', params: { a: 'date' as never }, run: () => null },
      { name: 'choice', description: 'A choice of nothing', params: { a: { kind: 'choice', options: [] } }, run: () => null },
      { name: 'twice', description: 'An option twice', params: { a: { kind: 'choice', options: ['x', 'x'] } }, run: () => null },
      { name: 'month', description: 'A month has no fixed length', params: { a: { kind: 'duration', max: 'P1M' } }, run: () => null },
      { name: 'bounds', description: 'A min past its max', params: { a: { kind: 'number', min: 5, max: 1 } }, run: () => null },
      { name: 'long', description: 'A string past the cap', params: { a: { kind: 'string', max: 10_001 } }, run: () => null },
      { name: 'big', description: 'Past the maximum', maxBytes: MAX_ASSIST_RESULT + 1, run: () => null },
      { name: 'zero', description: 'Nothing at all', maxBytes: 0, run: () => null },
      { name: 'run', description: 'No run', run: 'yes' as never },
    ]
    for (const spec of bad) register(spec)
    expect(listAssistQueries()).toEqual([])
    for (const spec of bad) expect(await runAssistQuery(spec.name, {}), spec.description).toEqual({ ok: false, reason: 'no such query' })
  })

  it('answers by the later of two with one name until it stops, then the earlier again', async () => {
    register({ name: 'who', description: 'First', run: () => 'first' })
    const stop = registerAssistQuery({ name: 'who', description: 'Second', run: () => 'second' })
    expect(listAssistQueries().map(q => q.description)).toEqual(['Second'])
    expect(await runAssistQuery('who', {})).toEqual({ ok: true, result: 'second' })
    stop()
    expect(await runAssistQuery('who', {})).toEqual({ ok: true, result: 'first' })
  })

  it('hides an earlier query behind a later one of its name that fails the checks, until the later stops', async () => {
    register({ name: 'who', description: 'First', run: () => 'first' })
    const stop = registerAssistQuery({ name: 'who', description: 'Broken', params: { a: 'date' as never }, run: () => 'broken' })
    expect(listAssistQueries()).toEqual([])
    expect(await runAssistQuery('who', {})).toEqual({ ok: false, reason: 'no such query' })
    stop()
    expect(listAssistQueries().map(q => q.description)).toEqual(['First'])
    expect(await runAssistQuery('who', {})).toEqual({ ok: true, result: 'first' })
  })

  it('takes the same spec registered twice as two registrations, each stopped once', () => {
    const spec: AssistQuerySpec = { name: 'who', description: 'Who', run: () => null }
    const a = registerAssistQuery(spec)
    register(spec)
    a()
    a()
    expect(listAssistQueries().map(q => q.name)).toEqual(['who'])
  })

  it('lists at most MAX_ASSIST_QUERIES', () => {
    for (let i = 0; i < MAX_ASSIST_QUERIES + 5; i++) register({ name: `q${i}`, description: `Query ${i}`, run: () => null })
    expect(listAssistQueries()).toHaveLength(MAX_ASSIST_QUERIES)
  })

  it('leaves out a query whose spec throws as it is read', () => {
    register({ name: 'ok', description: 'Fine', run: () => null })
    register({ name: 'bad', description: 'Bad', params: { get level(): AssistParamSpec { throw new Error('getter broke') } }, run: () => null })
    expect(listAssistQueries().map(q => q.name)).toEqual(['ok'])
  })
})

describe('queries: arguments, checked before run', () => {
  it('calls run with the checked arguments, a duration as seconds', async () => {
    const calls: AssistArgs[] = []
    register(search(calls))
    expect(await runAssistQuery('search', { level: 'warn', since: 'PT1H30M', limit: 1, exact: true, text: undefined })).toEqual({
      ok: true,
      result: { lines: [{ level: 'warn', text: 'indexer slow', at: 20 }], more: true },
    })
    expect(calls).toEqual([{ level: 'warn', since: 5400, limit: 1, exact: true }])
    await runAssistQuery('search', { since: 86_400 })
    expect(calls[1]).toEqual({ since: 86_400 })
  })

  it('refuses what its params do not take, naming the param, and never calls run', async () => {
    const calls: AssistArgs[] = []
    register(search(calls))
    const cases: [unknown, string, string?][] = [
      [{ level: 'debug' }, 'not an option', 'level'],
      [{ level: 3 }, 'not a valid value', 'level'],
      [{ text: 'x'.repeat(21) }, 'too long', 'text'],
      [{ text: 4 }, 'not a valid value', 'text'],
      [{ limit: 0 }, 'out of range', 'limit'],
      [{ limit: 201 }, 'out of range', 'limit'],
      [{ limit: 2.5 }, 'not a valid value', 'limit'],
      [{ limit: '5' }, 'not a valid value', 'limit'],
      [{ limit: Number.NaN }, 'not a valid value', 'limit'],
      [{ since: 'P8D' }, 'out of range', 'since'],
      [{ since: 'P1Y' }, 'not a valid value', 'since'],
      [{ since: 'yesterday' }, 'not a valid value', 'since'],
      [{ since: -1 }, 'not a valid value', 'since'],
      [{ exact: 'yes' }, 'not a valid value', 'exact'],
      [{ verbose: true }, 'not a valid value', 'verbose'],
      [{ 'not a name': true }, 'not a valid value'],
      [{ constructor: 'x' }, 'not a valid value', 'constructor'],
      [null, 'not a valid value'],
      [['warn'], 'not a valid value'],
    ]
    for (const [args, reason, param] of cases) {
      expect(await runAssistQuery('search', args), JSON.stringify(args)).toEqual({ ok: false, reason, ...(param ? { param } : {}) })
    }
    expect(calls).toEqual([])
  })

  it('refuses a missing required param', async () => {
    let ran = false
    register({ name: 'find', description: 'Find', params: { text: { kind: 'string', required: true } }, run: () => (ran = true) })
    expect(await runAssistQuery('find', {})).toEqual({ ok: false, reason: 'not a valid value', param: 'text' })
    expect(ran).toBe(false)
    expect(await runAssistQuery('find', { text: 'x' })).toEqual({ ok: true, result: true })
  })

  it('reads ISO 8601 durations in weeks, days, hours, minutes and seconds, never years or months', () => {
    expect(parseAssistDuration('P1W')).toBe(604_800)
    expect(parseAssistDuration('P1DT2H3M4.5S')).toBe(86_400 + 7200 + 180 + 4.5)
    expect(parseAssistDuration('pt1h')).toBe(3600)
    expect(parseAssistDuration(0)).toBe(0)
    for (const bad of ['P', 'PT', 'P1DT', 'PT5', 'P1Y', 'P1M', '1H', 'P-1D', `P${'9'.repeat(70)}D`, Infinity, -1, null, true]) expect(parseAssistDuration(bad), String(bad)).toBeNull()
  })
})

describe('queries: the result, held to the bytes asked', () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ n: i, text: 'x'.repeat(50) }))
  const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length

  it('answers a result that fits whole', () => {
    expect(fitAssistResult({ lines: rows(2) }, 1000)).toEqual({ ok: true, result: { lines: rows(2) } })
  })

  it('cuts a list from the end until it fits, saying how many it left out', () => {
    const answer = fitAssistResult(rows(100), 1000)
    if (!answer.ok) throw new Error(answer.reason)
    const kept = answer.result as unknown[]
    expect(bytes(kept)).toBeLessThanOrEqual(1000)
    expect(bytes(rows(kept.length + 1))).toBeGreaterThan(1000)
    expect(kept).toEqual(rows(kept.length))
    expect(answer.cut).toEqual({ left: 100 - kept.length })
  })

  it("cuts an object's largest list, keeping the rest of it and its keys' order", () => {
    const answer = fitAssistResult({ query: 'warn', tags: ['a', 'b'], lines: rows(100), more: false }, 1000)
    if (!answer.ok) throw new Error(answer.reason)
    const result = answer.result as { lines: unknown[] }
    expect(Object.keys(result)).toEqual(['query', 'tags', 'lines', 'more'])
    expect(result).toMatchObject({ query: 'warn', tags: ['a', 'b'], more: false })
    expect(bytes(result)).toBeLessThanOrEqual(1000)
    expect(bytes({ ...result, lines: rows(result.lines.length + 1) })).toBeGreaterThan(1000)
    expect(answer.cut).toEqual({ left: 100 - result.lines.length })
  })

  it('refuses what it cannot cut, with its size', () => {
    const huge = 'x'.repeat(2000)
    expect(fitAssistResult(huge, 1000)).toEqual({ ok: false, reason: 'too large', bytes: 2002 })
    expect(fitAssistResult({ text: huge }, 1000)).toEqual({ ok: false, reason: 'too large', bytes: 2011 })
    // The list cut to nothing still leaves too much beside it.
    expect(fitAssistResult({ text: huge, lines: [1, 2] }, 1000)).toMatchObject({ ok: false, reason: 'too large' })
  })

  it('counts bytes as UTF-8, not characters', () => {
    // 400 characters of three bytes each: 1202 bytes, though 402 characters.
    expect(fitAssistResult('€'.repeat(400), 1000)).toEqual({ ok: false, reason: 'too large', bytes: 1202 })
  })

  it('answers what is not plain data as failed, and gives back exactly the JSON it measured', () => {
    const cycle: Record<string, unknown> = {}
    cycle.self = cycle
    for (const bad of [new Map([['a', 1]]), { when: new Set([1]) }, cycle, 10n]) expect(fitAssistResult(bad, 1000)).toEqual({ ok: false, reason: 'failed' })
    expect(fitAssistResult({ a: undefined, b: Number.NaN, c: new Date(0) }, 1000)).toEqual({ ok: true, result: { b: null, c: '1970-01-01T00:00:00.000Z' } })
    expect(fitAssistResult(undefined, 1000)).toEqual({ ok: true, result: null })
  })

  it('holds a run to the bytes asked, its own maxBytes and the maximum, by default ASSIST_RESULT_DEFAULT', async () => {
    register({ name: 'big', description: 'Big', run: () => rows(5000) })
    register({ name: 'small', description: 'Small', maxBytes: 500, run: () => rows(5000) })
    const keptBytes = async (name: string, maxBytes?: number) => {
      const answer = await runAssistQuery(name, {}, maxBytes === undefined ? {} : { maxBytes })
      if (!answer.ok) throw new Error(answer.reason)
      return bytes(answer.result)
    }
    expect(await keptBytes('big')).toBeLessThanOrEqual(ASSIST_RESULT_DEFAULT)
    expect(await keptBytes('big')).toBeGreaterThan(ASSIST_RESULT_DEFAULT - 100)
    expect(await keptBytes('big', 10 * MAX_ASSIST_RESULT)).toBeLessThanOrEqual(MAX_ASSIST_RESULT)
    expect(await keptBytes('big', 10 * MAX_ASSIST_RESULT)).toBeGreaterThan(MAX_ASSIST_RESULT - 100)
    expect(await keptBytes('small', 10_000)).toBeLessThanOrEqual(500)
  })

  it('measures only the items of a long list it keeps, not every one it cuts', () => {
    const many = rows(100_000)
    const stringify = vi.spyOn(JSON, 'stringify')
    try {
      const answer = fitAssistResult({ lines: many }, 1000)
      if (!answer.ok) throw new Error(answer.reason)
      expect(answer.cut!.left).toBe(100_000 - (answer.result as { lines: unknown[] }).lines.length)
      expect(answer.cut!.left).toBeGreaterThan(99_900)
      // The whole result a few times over, and each item kept or the one past it: never the 100,000.
      expect(stringify.mock.calls.length).toBeLessThan(50)
    } finally {
      stringify.mockRestore()
    }
  })

  it('answers a run that throws as failed, never its words', async () => {
    register({ name: 'throws', description: 'Throws', run: () => { throw new Error('secret path /home/ada') } })
    register({ name: 'rejects', description: 'Rejects', run: () => Promise.reject(new Error('secret')) })
    expect(await runAssistQuery('throws', {})).toEqual({ ok: false, reason: 'failed' })
    expect(await runAssistQuery('rejects', {})).toEqual({ ok: false, reason: 'failed' })
  })
})

describe('queries: time', () => {
  it('aborts run at ASSIST_QUERY_MS and answers timed out', async () => {
    vi.useFakeTimers()
    let signal: AbortSignal | null = null
    register({ name: 'slow', description: 'Slow', run: (_args, context) => ((signal = context.signal), new Promise(() => {})) })
    const answer = runAssistQuery('slow', {})
    await vi.advanceTimersByTimeAsync(ASSIST_QUERY_MS - 1)
    expect(signal!.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await answer).toEqual({ ok: false, reason: 'timed out' })
    expect(signal!.aborted).toBe(true)
  })

  it('answers timed out for a run that ignores its signal, and drops what it gives later', async () => {
    vi.useFakeTimers()
    register({ name: 'deaf', description: 'Deaf', run: () => new Promise(resolve => setTimeout(() => resolve('late'), ASSIST_QUERY_MS * 2)) })
    const answer = runAssistQuery('deaf', {})
    await vi.advanceTimersByTimeAsync(ASSIST_QUERY_MS)
    expect(await answer).toEqual({ ok: false, reason: 'timed out' })
    await vi.advanceTimersByTimeAsync(ASSIST_QUERY_MS)
    expect(await answer).toEqual({ ok: false, reason: 'timed out' })
  })

  it('answers a run that ends in time', async () => {
    vi.useFakeTimers()
    register({ name: 'slow', description: 'Slow', run: () => new Promise(resolve => setTimeout(() => resolve('done'), ASSIST_QUERY_MS - 1)) })
    const answer = runAssistQuery('slow', {})
    await vi.advanceTimersByTimeAsync(ASSIST_QUERY_MS - 1)
    expect(await answer).toEqual({ ok: true, result: 'done' })
  })

  it('aborts run when the host goes, at once', async () => {
    let signal: AbortSignal | null = null
    register({ name: 'slow', description: 'Slow', run: (_args, context) => ((signal = context.signal), new Promise(() => {})) })
    const host = new AbortController()
    const answer = runAssistQuery('slow', {}, { signal: host.signal })
    await Promise.resolve()
    host.abort()
    expect(await answer).toEqual({ ok: false, reason: 'failed' })
    expect(signal!.aborted).toBe(true)
  })
})

describe('queries: over the connection', () => {
  const settle = async () => {
    for (let i = 0; i < 20; i++) await new Promise(resolve => setTimeout(resolve, 0))
  }
  /** An app connected to a host that is only a list of what it sent and a way to say something. */
  function connected() {
    let listener: (message: HostToApp) => void = () => {}
    const sent: AppToHost[] = []
    const client = connectHost({ version: DESK_PROTOCOL, send: m => sent.push(m), onMessage: l => ((listener = l), () => {}) })
    closing.push(() => client.close())
    sent.length = 0
    return { client, sent, say: (message: HostToApp) => listener(message) }
  }

  it('answers queries and a query, and checks the arguments again whatever the host checked', async () => {
    register(search())
    const { sent, say } = connected()
    say({ desk: DESK_PROTOCOL, kind: 'assist', id: 1, verb: 'queries' })
    say({ desk: DESK_PROTOCOL, kind: 'assist', id: 2, verb: 'query', name: 'search', args: { level: 'error' }, maxBytes: 1000 })
    say({ desk: DESK_PROTOCOL, kind: 'assist', id: 3, verb: 'query', name: 'search', args: { level: 'debug' }, maxBytes: 1000 })
    // Two at once, as a host keeps to (a third would be busy).
    await settle()
    say({ desk: DESK_PROTOCOL, kind: 'assist', id: 4, verb: 'query', name: 'search', args: {}, maxBytes: 30 })
    await settle()
    sent.sort((a, b) => (a as { id: number }).id - (b as { id: number }).id)
    expect(sent.map(m => isAppToHost(m))).toEqual([true, true, true, true])
    expect(sent).toEqual([
      { desk: DESK_PROTOCOL, kind: 'assist-queries', id: 1, queries: listAssistQueries() },
      { desk: DESK_PROTOCOL, kind: 'assist-answer', id: 2, ok: true, result: { lines: [LOG[0]], more: false } },
      { desk: DESK_PROTOCOL, kind: 'assist-answer', id: 3, ok: false, reason: 'not an option', param: 'level' },
      { desk: DESK_PROTOCOL, kind: 'assist-answer', id: 4, ok: true, result: { lines: [], more: false }, cut: { left: 4 } },
    ])
  })

  it('sends nothing for a query still running when the connection closes, and aborts it', async () => {
    let signal: AbortSignal | null = null
    register({ name: 'slow', description: 'Slow', run: (_args, context) => ((signal = context.signal), new Promise(() => {})) })
    const { client, sent, say } = connected()
    say({ desk: DESK_PROTOCOL, kind: 'assist', id: 1, verb: 'query', name: 'slow', args: {}, maxBytes: 1000 })
    await settle()
    expect(signal!.aborted).toBe(false)
    client.close()
    await settle()
    expect(signal!.aborted).toBe(true)
    expect(sent.filter(m => m.kind === 'assist-answer')).toEqual([])
  })

  it(`refuses a query past ${ASSIST_QUERIES_IN_FLIGHT} at once as busy, whatever the host sent, and frees its place as one ends`, async () => {
    const ends: (() => void)[] = []
    register({ name: 'slow', description: 'Slow', run: () => new Promise<string>(resolve => ends.push(() => resolve('done'))) })
    const { sent, say } = connected()
    const ask = (id: number) => say({ desk: DESK_PROTOCOL, kind: 'assist', id, verb: 'query', name: 'slow', args: {}, maxBytes: 1000 })
    for (let id = 1; id <= ASSIST_QUERIES_IN_FLIGHT + 1; id++) ask(id)
    await settle()
    expect(ends).toHaveLength(ASSIST_QUERIES_IN_FLIGHT)
    expect(sent).toEqual([{ desk: DESK_PROTOCOL, kind: 'assist-answer', id: ASSIST_QUERIES_IN_FLIGHT + 1, ok: false, reason: 'busy' }])
    ends[0]!()
    await settle()
    ask(10)
    await settle()
    expect(ends).toHaveLength(ASSIST_QUERIES_IN_FLIGHT + 1)
    for (const end of ends) end()
    await settle()
    expect(sent.filter(m => m.kind === 'assist-answer' && m.ok).map(m => (m as { id: number }).id).sort((a, b) => a - b)).toEqual([1, 2, 10])
  })

  it('frees its place before it sends the answer, so a host that asks again on hearing it is never busy', async () => {
    const ends: (() => void)[] = []
    register({ name: 'slow', description: 'Slow', run: () => new Promise<string>(resolve => ends.push(() => resolve('done'))) })
    const query = (id: number) => ({ desk: DESK_PROTOCOL, kind: 'assist', id, verb: 'query', name: 'slow', args: {}, maxBytes: 1000 }) as const
    const again: (AppToHost | Promise<AppToHost>)[] = []
    let say: (message: HostToApp) => void = () => {}
    const client = connectHost({
      version: DESK_PROTOCOL,
      // The host's answer to an answer, at once: asked in the same turn as the send.
      send: m => void (m.kind === 'assist-answer' && m.id === 1 && again.push(answerAssist(query(3), null))),
      onMessage: l => ((say = l), () => {}),
    })
    closing.push(() => client.close())
    say(query(1))
    say(query(2))
    await settle()
    expect(ends).toHaveLength(ASSIST_QUERIES_IN_FLIGHT)
    ends[0]!()
    await settle()
    expect(again).toHaveLength(1)
    expect(again[0]).toBeInstanceOf(Promise)
    for (const end of ends) end()
    expect(await again[0]).toMatchObject({ id: 3, ok: true })
  })

  it('frees its place for a query refused before it runs, and one whose run throws', async () => {
    register({
      name: 'boom',
      description: 'Boom',
      run: () => {
        throw new Error('no')
      },
    })
    register(search())
    const ask = (id: number, name: string, args: Record<string, string>) => answerAssist({ desk: DESK_PROTOCOL, kind: 'assist', id, verb: 'query', name, args, maxBytes: 1000 }, null)
    for (let i = 0; i < ASSIST_QUERIES_IN_FLIGHT + 1; i++) {
      expect(await ask(i, 'nothing', {})).toMatchObject({ ok: false, reason: 'no such query' })
      expect(await ask(i, 'search', { level: 'debug' })).toMatchObject({ ok: false, reason: 'not an option' })
      expect(await ask(i, 'boom', {})).toMatchObject({ ok: false, reason: 'failed' })
    }
    expect(await ask(9, 'search', {})).toMatchObject({ ok: true })
  })

  it('sends one answer, timed out, for a run that ignores its signal and gives a result later', async () => {
    vi.useFakeTimers()
    register({ name: 'deaf', description: 'Deaf', run: () => new Promise(resolve => setTimeout(() => resolve('late'), ASSIST_QUERY_MS * 2)) })
    const { sent, say } = connected()
    say({ desk: DESK_PROTOCOL, kind: 'assist', id: 1, verb: 'query', name: 'deaf', args: {}, maxBytes: 1000 })
    await vi.advanceTimersByTimeAsync(ASSIST_QUERY_MS * 3)
    expect(sent.filter(m => m.kind === 'assist-answer')).toEqual([{ desk: DESK_PROTOCOL, kind: 'assist-answer', id: 1, ok: false, reason: 'timed out' }])
  })

  it('answers queries in a page without a document: they read the app’s data, not its page', async () => {
    register({ name: 'who', description: 'Who', run: () => 'me' })
    expect(answerAssist({ desk: DESK_PROTOCOL, kind: 'assist', id: 1, verb: 'queries' }, null)).toMatchObject({ kind: 'assist-queries', queries: [{ name: 'who' }] })
    expect(await answerAssist({ desk: DESK_PROTOCOL, kind: 'assist', id: 2, verb: 'query', name: 'who', args: {}, maxBytes: 100 }, null)).toEqual({
      desk: DESK_PROTOCOL,
      kind: 'assist-answer',
      id: 2,
      ok: true,
      result: 'me',
    })
    expect(answerAssist({ desk: DESK_PROTOCOL, kind: 'assist', id: 3, verb: 'list' }, null)).toMatchObject({ kind: 'assist-fields', list: { off: true } })
  })
})

describe('queries: the protocol', () => {
  const d = DESK_PROTOCOL
  it('checks the host’s queries and query', () => {
    expect(isHostToApp({ desk: d, kind: 'assist', id: 1, verb: 'queries' })).toBe(true)
    expect(isHostToApp({ desk: d, kind: 'assist', id: 1, verb: 'query', name: 'search', args: { level: 'warn', limit: 5, exact: false }, maxBytes: 16_384 })).toBe(true)
    const many = Object.fromEntries(Array.from({ length: MAX_ASSIST_PARAMS + 1 }, (_, i) => [`p${i}`, 1]))
    for (const bad of [
      { verb: 'query', name: 'Search', args: {}, maxBytes: 1 },
      { verb: 'query', name: 'search', args: [], maxBytes: 1 },
      { verb: 'query', name: 'search', args: null, maxBytes: 1 },
      { verb: 'query', name: 'search', args: many, maxBytes: 1 },
      { verb: 'query', name: 'search', args: { level: { a: 1 } }, maxBytes: 1 },
      { verb: 'query', name: 'search', args: { level: ['warn'] }, maxBytes: 1 },
      { verb: 'query', name: 'search', args: { level: null }, maxBytes: 1 },
      { verb: 'query', name: 'search', args: { limit: Infinity }, maxBytes: 1 },
      { verb: 'query', name: 'search', args: { text: 'x'.repeat(10_001) }, maxBytes: 1 },
      { verb: 'query', name: 'search', args: { 'a b': 1 }, maxBytes: 1 },
      { verb: 'query', name: 'search', args: {}, maxBytes: 0 },
      { verb: 'query', name: 'search', args: {}, maxBytes: MAX_ASSIST_RESULT + 1 },
      { verb: 'query', name: 'search', args: {}, maxBytes: 1.5 },
      { verb: 'query', name: 'search', args: {} },
      { verb: 'run', name: 'search', args: {}, maxBytes: 1 },
    ]) {
      expect(isHostToApp({ desk: d, kind: 'assist', id: 1, ...bad }), JSON.stringify(bad).slice(0, 80)).toBe(false)
    }
  })

  it('checks the app’s queries and answer', () => {
    expect(isAppToHost({ desk: d, kind: 'assist-queries', id: 1, queries: [] })).toBe(true)
    expect(isAppToHost({ desk: d, kind: 'assist-answer', id: 1, ok: true, result: { lines: [] } })).toBe(true)
    expect(isAppToHost({ desk: d, kind: 'assist-answer', id: 1, ok: true, result: null, cut: { left: 3 } })).toBe(true)
    expect(isAppToHost({ desk: d, kind: 'assist-answer', id: 1, ok: false, reason: 'not an option', param: 'level' })).toBe(true)
    expect(isAppToHost({ desk: d, kind: 'assist-answer', id: 1, ok: false, reason: 'too large', bytes: 70_000 })).toBe(true)
    for (const bad of [
      { kind: 'assist-queries', id: 1, queries: {} },
      { kind: 'assist-queries', id: 'one', queries: [] },
      { kind: 'assist-answer', id: 1, ok: true },
      { kind: 'assist-answer', id: 1, ok: true, result: 1, cut: { left: 0 } },
      { kind: 'assist-answer', id: 1, ok: true, result: 1, cut: 3 },
      { kind: 'assist-answer', id: 1, ok: false, reason: 'x'.repeat(65) },
      { kind: 'assist-answer', id: 1, ok: false, reason: 'failed', param: 'not a name' },
      { kind: 'assist-answer', id: 1, ok: false, reason: 'too large', bytes: -1 },
      { kind: 'assist-answer', id: 1, ok: 'yes', result: 1 },
    ]) {
      expect(isAppToHost({ desk: d, ...bad }), JSON.stringify(bad).slice(0, 80)).toBe(false)
    }
  })

  it('knows the query refusals', () => {
    for (const reason of ['no such query', 'values off', 'too large', 'timed out', 'busy']) expect(ASSIST_REFUSALS).toContain(reason)
  })
})
