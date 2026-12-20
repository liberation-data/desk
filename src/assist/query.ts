import { ASSIST_QUERY_MS, ASSIST_RESULT_DEFAULT, assistQueries, cleanAssistLine, MAX_ASSIST_PARAMS, MAX_ASSIST_QUERIES, MAX_ASSIST_RESULT } from '../core/assist.js'
import type { AssistParam, AssistQueryInfo, AssistQuerySpec, AssistRefusal } from '../core/assist.js'
import { isAssistParamName, isRecord, jsonSize } from '../core/hosted.js'
import { checkAssistArgs, checkAssistQueryInfo, normalizeAssistParam, utf8Bytes } from './params.js'

/*
 * QUERIES: LISTING AND RUNNING AN APP'S OWN (desk#371; the heavy half of core/assist.ts's registry).
 *
 * One pipeline: find the query by name → check the arguments against its params (the host has checked them already,
 * and the app checks again: it never takes the host's word) → run with a signal that aborts at `ASSIST_QUERY_MS` →
 * take the result as plain JSON → cut it to the bytes asked, or refuse. Answers are truthful and generic: a result, a
 * refusal, or `'failed'` when the app's own code threw or gave something that isn't data, never its words.
 */

/** How a query went, as the runner answers it: the `assist-answer` message's own fields. */
export type AssistQueryAnswer =
  | { readonly ok: true; readonly result: unknown; readonly cut?: { readonly left: number } }
  | { readonly ok: false; readonly reason: AssistRefusal; readonly param?: string; readonly bytes?: number }

/** A registered query as it is listed, or null when its spec fails Desk's checks (a getter that throws included). */
function describe(spec: AssistQuerySpec): AssistQueryInfo | null {
  try {
    if (typeof spec.run !== 'function') return null
    const given: unknown = spec.params ?? {}
    if (!isRecord(given) || Array.isArray(given) || Object.keys(given).length > MAX_ASSIST_PARAMS) return null
    const params: Record<string, AssistParam> = {}
    for (const [key, value] of Object.entries(given)) {
      const param = isAssistParamName(key) ? normalizeAssistParam(value as never) : null
      if (!param) return null
      params[key] = param
    }
    const description = typeof spec.description === 'string' ? cleanAssistLine(spec.description) : ''
    return checkAssistQueryInfo({ name: spec.name, description, params, ...(spec.maxBytes !== undefined ? { maxBytes: spec.maxBytes } : {}) })
  } catch {
    return null
  }
}

/** The queries that answer now, by name, in the order their names were first registered: of two with a name, the later. */
function live(): Map<string, { readonly spec: AssistQuerySpec; readonly info: AssistQueryInfo }> {
  const latest = new Map<unknown, AssistQuerySpec>()
  for (const spec of assistQueries) latest.set(spec.name, spec)
  const found = new Map<string, { spec: AssistQuerySpec; info: AssistQueryInfo }>()
  for (const spec of latest.values()) {
    if (found.size >= MAX_ASSIST_QUERIES) break
    // One whose spec fails is left out, not its earlier namesake brought back: the app meant the later one.
    const info = describe(spec)
    if (info) found.set(info.name, { spec, info })
  }
  return found
}

/** The queries the app answers now, as its host's assistant sees them: at most `MAX_ASSIST_QUERIES`. */
export const listAssistQueries = (): AssistQueryInfo[] => [...live().values()].map(q => q.info)

/** The largest `k` items of `sizes` that fit `room` bytes as a JSON array's contents, with their commas. */
function fitting(sizes: readonly number[], room: number): number {
  let used = 0
  for (let k = 0; k < sizes.length; k++) {
    used += sizes[k]! + (k > 0 ? 1 : 0)
    if (used > room) return k
  }
  return sizes.length
}

/**
 * A result held to `max` bytes of JSON: whole when it fits; else cut, when it is a list (items dropped from the end) or
 * an object with a list (its largest list by bytes cut from the end), saying how many items were left out; else
 * refused `'too large'` with its size. Anything that isn't plain data answers `'failed'`.
 */
export function fitAssistResult(result: unknown, max: number): AssistQueryAnswer {
  let json: string
  try {
    if (jsonSize(result, Infinity) === Infinity) return { ok: false, reason: 'failed' }
    json = JSON.stringify(result ?? null)
  } catch {
    return { ok: false, reason: 'failed' }
  }
  // What crosses is exactly the JSON measured: a structured clone would carry what JSON drops (undefined, NaN, a Date's object).
  const data: unknown = JSON.parse(json)
  const whole = utf8Bytes(json)
  if (whole <= max) return { ok: true, result: data }
  const tooLarge: AssistQueryAnswer = { ok: false, reason: 'too large', bytes: whole }
  const sizesOf = (list: readonly unknown[]) => list.map(item => utf8Bytes(JSON.stringify(item)))
  if (Array.isArray(data)) {
    const sizes = sizesOf(data)
    const kept = fitting(sizes, max - 2)
    return max < 2 ? tooLarge : { ok: true, result: data.slice(0, kept), cut: { left: data.length - kept } }
  }
  if (!isRecord(data)) return tooLarge
  // Its largest list, the first of equals: what a result like { lines, more } holds most of.
  let key: string | null = null
  let listBytes = 0
  for (const [k, v] of Object.entries(data)) {
    if (!Array.isArray(v)) continue
    const bytes = utf8Bytes(JSON.stringify(v))
    if (bytes > listBytes) (key = k), (listBytes = bytes)
  }
  if (key === null) return tooLarge
  const list = data[key] as unknown[]
  const room = max - (whole - listBytes) - 2
  if (room < 0) return tooLarge
  const kept = fitting(sizesOf(list), room)
  return { ok: true, result: { ...data, [key]: list.slice(0, kept) }, cut: { left: list.length - kept } }
}

/**
 * Runs a query the app registered, by name, as its host's assistant asks: `args` are checked against its params first
 * (`checkAssistArgs`), and `run` is called with the checked copy and a signal that aborts at `ASSIST_QUERY_MS` (then
 * answering `'timed out'`) or when `signal` does (the host has gone: `'failed'`, which nobody hears). The result is held
 * to `maxBytes` (`ASSIST_RESULT_DEFAULT` by default), never past the query's own `maxBytes` nor `MAX_ASSIST_RESULT`
 * (`fitAssistResult`). For tests and pages that play the assistant; a hosted app's runtime calls it for its host.
 */
export async function runAssistQuery(name: string, args: unknown, options: { readonly maxBytes?: number; readonly signal?: AbortSignal } = {}): Promise<AssistQueryAnswer> {
  const found = live().get(name)
  if (!found) return { ok: false, reason: 'no such query' }
  const { spec, info } = found
  const checked = checkAssistArgs(info.params, args)
  if (!('args' in checked)) return { ok: false, reason: checked.refusal, ...(checked.param !== undefined ? { param: checked.param } : {}) }
  const asked = Number.isSafeInteger(options.maxBytes) && options.maxBytes! > 0 ? options.maxBytes! : ASSIST_RESULT_DEFAULT
  const max = Math.min(asked, info.maxBytes ?? MAX_ASSIST_RESULT, MAX_ASSIST_RESULT)
  const outer = options.signal
  if (outer?.aborted) return { ok: false, reason: 'failed' }
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  let gone = () => {}
  // What ends the wait before `run` does: its time, or the host going. Either aborts `run`'s signal; a run that
  // ignores it goes on unheard, and what it answers then is dropped.
  const stopped = new Promise<'timed out' | 'failed'>(resolve => {
    timer = setTimeout(() => resolve('timed out'), ASSIST_QUERY_MS)
    gone = () => resolve('failed')
    outer?.addEventListener('abort', gone)
  })
  try {
    // Called in a step of its own, so a run that throws as it is called fails like one that rejects.
    const ran = Promise.resolve().then(() => spec.run(checked.args, { signal: controller.signal })).then(result => ({ result }))
    const settled = await Promise.race([ran, stopped])
    if (typeof settled === 'string') {
      controller.abort()
      return { ok: false, reason: settled }
    }
    return fitAssistResult(settled.result, max)
  } catch {
    return { ok: false, reason: 'failed' }
  } finally {
    clearTimeout(timer)
    outer?.removeEventListener('abort', gone)
  }
}
