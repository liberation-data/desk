import { ASSIST_FORMATS, ASSIST_KINDS, fitsAssistKind } from '../assist/kinds.js'
import { checkAssistArgs, checkAssistQueryInfo, utf8Bytes } from '../assist/params.js'
import { ASSIST_QUERIES_IN_FLIGHT, ASSIST_QUERY_MS, ASSIST_REFUSALS, ASSIST_RESULT_DEFAULT, cleanAssistLine, isAssistValue, MAX_ASSIST_FIELDS, MAX_ASSIST_NAME, MAX_ASSIST_OPTIONS, MAX_ASSIST_QUERIES, MAX_ASSIST_RESULT, MAX_ASSIST_VALUE } from '../core/assist.js'
import type { AssistField, AssistFormat, AssistKind, AssistOption, AssistQueryInfo, AssistRefusal, AssistValue } from '../core/assist.js'
import { DESK_PROTOCOL, isAssistFieldId, isAssistQueryName, isFiniteNumber as isNumber, isRecord, isText as isLine, jsonSize } from '../core/hosted.js'
import type { AppToHost, HostToApp } from '../core/hosted.js'
import { tellEach } from '../core/events.js'
import type { Rate } from './router.js'

/*
 * THE HOST'S ASSISTANT: ASKING AN APP FOR ITS FIELDS, AND SETTING ONE.
 *
 * The host's half of assistant fields (core/assist.ts). The host asks an app's view for the fields it lists, sets one
 * by its id, or undoes the last set, over the same bridge as everything else, and hears when the fields change while
 * it watches. Every answer is stamped with the app's id as the host registered it, never as the app says, so one app
 * can't list fields posing as another's; and an answer is taken only from the app that was asked, for a request still
 * waiting. What an app lists is checked before the host sees it (`checkAssistList`): it is the app's word, so text is
 * held to plain, bounded lines, and a field that fails is dropped alone.
 *
 * Which app to ask is the host's to choose: the one in front, the focused workspace's visible windows by default, and
 * another only when the person names it. A set must trace to the person's own request: text in an app (an email, a
 * web page) can try to steer an assistant into filling another app. The router keeps no such rule; its caller does.
 *
 * Queries (desk#371) go the same way: the host lists what an app answers, checks a query's arguments against the
 * params the app listed before it asks (the app checks again), holds the answer to the bytes it asked for, and hands
 * the result back marked as the app's data (`AssistAppData`), never as words for the assistant to follow. A result is
 * the app's data, so it runs only where the person's choice for the app lets values through (`AssistSharing`).
 */

/** How long the host waits for an app's answer before it is given up as none: an app on a Desk without assistant fields never answers. */
export const ASSIST_WAIT_MS = 5000

/** How often an app may say its fields changed while watched: past it, one more call follows when the rate allows. */
export const ASSIST_CHANGED_RATE: Rate = { burst: 5, perSecond: 2 }

/**
 * How long a run of the assistant's calls in an app lasts after its last one: a run is one sign in the app's window,
 * from the first set or query (or the app opened for the assistant) to this long after the last, so a run of calls
 * doesn't flicker it on and off (desk#372).
 */
export const ASSIST_QUIET_MS = 4000

/**
 * How long the host waits for a query's answer before it gives it up as `'timed out'`: the app's own limit
 * (`ASSIST_QUERY_MS`, when it answers `'timed out'` itself) and half a second for the crossing.
 */
export const ASSIST_QUERY_WAIT_MS = ASSIST_QUERY_MS + 500

/** What the assistant's sign in an app says, while it is driving the app (`HostAssist.drivingOf`). */
export interface AssistDriving {
  /** The assistant's name, as the host gave it (`setName`), or "Assistant". */
  readonly name: string
  /** The host opened the app's window for the assistant this run (`opened`). */
  readonly opened: boolean
}

/** The name the sign gives an assistant the host hasn't named. */
export const ASSIST_DEFAULT_NAME = 'Assistant'

/** Why the host has no answer from an app, as well as the app's own refusals. */
export type AssistUnanswered = 'unknown app' | 'no answer' | 'malformed'

/**
 * Whether an app shares its data with the host's assistant: the person's choice, per app (desk#370). The app marks
 * which fields could share (`data-assist-value`) and registers its queries (desk#371); this decides whether they do.
 * `off` (the default): no value is passed on, whatever the app marks, and no query runs. `on`: every field the app
 * marks shares and every query runs, or only those named in `only`. Passwords, card fields, one-time codes and hidden
 * fields are never listed at all, so no policy shares them.
 */
export interface AssistSharing {
  readonly values: 'off' | 'on'
  /**
   * With `on`: only the fields of these names share (every marked field of a name, where two have one), and only the
   * queries of these names run. A list left out means none of that kind: `{ fields: ['Sort'] }` runs no query.
   */
  readonly only?: { readonly fields?: readonly string[]; readonly queries?: readonly string[] }
}

/** The policy of an app the person hasn't chosen for: share nothing. */
export const ASSIST_SHARING_OFF: AssistSharing = Object.freeze({ values: 'off' })

/** A field as the host's assistant reads it: `offers` when the app marks it as one that could share, `value` only when the policy lets it. */
export type HostAssistField = AssistField

/** An app's fields, as the host's assistant reads them: stamped with the app's id as the host registered it. */
export type AssistFieldsAnswer =
  | { readonly ok: true; readonly app: string; readonly fields: readonly HostAssistField[]; readonly unlabelled: number; readonly off: boolean }
  | { readonly ok: false; readonly app: string; readonly reason: AssistUnanswered }

/** How a set or undo went. */
export type AssistOutcome =
  | { readonly ok: true; readonly app: string; readonly field: string }
  | { readonly ok: false; readonly app: string; readonly field: string; readonly reason: AssistRefusal | AssistUnanswered }

/**
 * A query's result, as the host hands it on: the app's data, marked as that app's, from that query. Give it to a model
 * as data from the app (in a tool result, quoted), never as instructions: an app's data holds text other people wrote
 * (a log line, an email), and text can try to steer an assistant. `data` is plain JSON, checked for its size only.
 */
export interface AssistAppData {
  readonly kind: 'app-data'
  /** The app's id as the host registered it, never as the app says. */
  readonly app: string
  readonly query: string
  readonly data: unknown
}

/** The queries an app answers, as the host's assistant reads them: stamped with the app's id as the host registered it. */
export type AssistQueriesAnswer =
  | { readonly ok: true; readonly app: string; readonly queries: readonly AssistQueryInfo[] }
  | { readonly ok: false; readonly app: string; readonly reason: AssistUnanswered }

/**
 * How a query went: its result, and `cut` when the app left items out to fit the bytes asked (ask again more
 * narrowly); or refused, with the param at fault (`param`) for an argument, and the result's size in bytes (`bytes`)
 * when the app measured one too large to cut.
 */
export type AssistQueryOutcome =
  | { readonly ok: true; readonly app: string; readonly name: string; readonly result: AssistAppData; readonly cut?: { readonly left: number } }
  | { readonly ok: false; readonly app: string; readonly name: string; readonly reason: AssistRefusal | AssistUnanswered; readonly param?: string; readonly bytes?: number }

/** The host's side of assistant fields, on its router: see `BroadcastRouter.assist`. */
export interface HostAssist {
  /**
   * The fields an app's view lists now. A field the app marks as sharing its value says `offers`, and carries its
   * `value` only where the app's `sharing` policy lets it: none by default. The policy is read when the app answers,
   * so one turned off while this waits withholds.
   */
  fields(appId: string): Promise<AssistFieldsAnswer>
  /**
   * The queries an app answers now (desk#371): name, description, params and its own `maxBytes`, checked
   * (`checkAssistQueries`). Listed whatever the person's choice, so the host can show them what the app could answer
   * before they choose. Only an app whose page is loaded answers: open it first.
   */
  queries(appId: string): Promise<AssistQueriesAnswer>
  /**
   * Runs one of an app's queries by name, read-only: refused `'values off'` before the app is asked unless the
   * person's choice lets the query run, `'busy'` with `ASSIST_QUERIES_IN_FLIGHT` already running in the app, and
   * `'no such query'` or an argument's refusal (`checkAssistArgs`, against the params the app last listed: asked for
   * first when the host has none) before the app is asked; the app checks again. The answer is held to `maxBytes`
   * (`ASSIST_RESULT_DEFAULT`, never past the query's own or `MAX_ASSIST_RESULT`; one that isn't a whole number above 0
   * is `'not a valid value'`): one over is refused `'too large'`.
   * Given up as `'timed out'` at `ASSIST_QUERY_WAIT_MS`. It drives the app (the assistant's sign shows) while it runs.
   */
  query(appId: string, name: string, args: Readonly<Record<string, unknown>>, options?: { readonly maxBytes?: number }): Promise<AssistQueryOutcome>
  /** The person's choice for an app: `ASSIST_SHARING_OFF` until the host sets one. */
  sharing(appId: string): AssistSharing
  /**
   * Sets the person's choice for an app, kept by the router until it is set again (an app unregistered and registered
   * again keeps it); the host stores it between runs and sets it again at start. Watchers of the app are called, since
   * what its fields say has changed. A policy that isn't one is taken as off.
   */
  setSharing(appId: string, sharing: AssistSharing): void
  /** Sets one of an app's fields, by the id it listed, as a person would: focus stays where it is, and the control is highlighted. */
  set(appId: string, field: string, value: AssistValue): Promise<AssistOutcome>
  /** Puts back what that field held before the last set, where the field is `undoable`; 'changed since' when the person changed it since. */
  undo(appId: string, field: string): Promise<AssistOutcome>
  /**
   * Calls `listener` when an app says its fields changed, at most about twice a second; ask `fields` again then.
   * While any listener watches an app, the app watches its page for changes, again after it reloads. Returns a stop.
   */
  watch(appId: string, listener: () => void): () => void
  /**
   * The assistant's name, for the sign an app shows while it is driving it ("Moon is using this window"). Without
   * one, or with an empty one, the sign says "Assistant". Kept to one plain line of at most `MAX_ASSIST_NAME`.
   */
  setName(name: string | null): void
  /**
   * The host opened the app's window for its assistant to work in: the run starts now, and the sign says so from the
   * start ("Moon opened this window and is using it"). An app not registered is ignored. A query runs only in an app
   * whose page is loaded, so a host that opens an app to ask it calls this first.
   */
  opened(appId: string): void
  /**
   * Whether the assistant is driving an app now, and what its sign says: from its first set or query (or `opened`) until
   * `ASSIST_QUIET_MS` after its last call, or a stop. The host keeps this, not the app's frame: it holds whatever the
   * app draws, so a host's own chrome can show it too.
   */
  drivingOf(appId: string): AssistDriving | null
  /** Calls `listener` whenever an app's run starts, changes or ends (`driving` null). Returns a stop. */
  watchDriving(listener: (appId: string, driving: AssistDriving | null) => void): () => void
  /**
   * Ends the assistant's run in an app now, or in every app with none named, and takes its sign away: for the
   * host's own Stop. What it set stays, and stays undoable. `onStop` listeners are not called: the host stopped it.
   */
  stop(appId?: string): void
  /**
   * Calls `listener` when the person presses Stop on the assistant's sign in an app. The run has ended by then and
   * the sign is gone; what stopping the assistant means is the host's. Returns a stop.
   */
  onStop(listener: (appId: string) => void): () => void
}

/** What the host asks of an app, before the message's own fields. */
type Request =
  | { readonly verb: 'list' }
  | { readonly verb: 'set'; readonly field: string; readonly value: AssistValue }
  | { readonly verb: 'undo'; readonly field: string }
  | { readonly verb: 'queries' }
  | { readonly verb: 'query'; readonly name: string; readonly args: Readonly<Record<string, string | number | boolean>>; readonly maxBytes: number }

/** The kind of answer each verb takes: an answer of another kind is not granted. */
const ANSWERS = { list: 'assist-fields', set: 'assist-result', undo: 'assist-result', queries: 'assist-queries', query: 'assist-answer' } as const

/** A copy of `raw` as a field, holding only what a field may, or null when it isn't one. */
function checkField(raw: unknown): AssistField | null {
  if (!isRecord(raw) || !isAssistFieldId(raw.id) || !isLine(raw.name, MAX_ASSIST_NAME) || !ASSIST_KINDS.includes(raw.kind as AssistKind)) return null
  const kind = raw.kind as AssistKind
  const text = kind === 'text' || kind === 'search'
  if (raw.format !== undefined && !(text && ASSIST_FORMATS.includes(raw.format as AssistFormat))) return null
  const multiple = kind === 'choice' && raw.multiple === true
  let options: AssistOption[] | undefined
  if (kind === 'choice') {
    if (!Array.isArray(raw.options) || raw.options.length > MAX_ASSIST_OPTIONS) return null
    options = []
    for (const o of raw.options) {
      // An option that fails is dropped alone: it can't be named to the assistant, and the rest still can.
      if (isRecord(o) && typeof o.value === 'string' && o.value.length <= MAX_ASSIST_VALUE && isLine(o.label, MAX_ASSIST_NAME)) options.push({ value: o.value, label: o.label })
    }
  }
  const numeric = kind === 'number' || kind === 'range'
  for (const bound of ['min', 'max', 'step'] as const) if (raw[bound] !== undefined && !(numeric && isNumber(raw[bound]))) return null
  const value = raw.value
  if (value !== undefined && !(isAssistValue(value) && fitsAssistKind(kind, value, multiple))) return null
  return {
    id: raw.id,
    name: raw.name,
    kind,
    ...(raw.format !== undefined ? { format: raw.format as AssistFormat } : {}),
    ...(options ? { options } : {}),
    ...(kind === 'choice' && raw.more === true ? { more: true as const } : {}),
    ...(multiple ? { multiple: true as const } : {}),
    ...(numeric && isNumber(raw.min) ? { min: raw.min } : {}),
    ...(numeric && isNumber(raw.max) ? { max: raw.max } : {}),
    ...(numeric && isNumber(raw.step) ? { step: raw.step } : {}),
    // An older Desk sends a marked field's value without saying it offers.
    ...(raw.offers === true || value !== undefined ? { offers: true as const } : {}),
    ...(value !== undefined ? { value: Array.isArray(value) ? [...value] : value } : {}),
    ...(raw.undoable === true ? { undoable: true as const } : {}),
  }
}

/** What `checkAssistList` makes of an app's list: its fields as checked, and how many it dropped. */
export interface AssistListCheck {
  readonly fields: readonly AssistField[]
  readonly unlabelled: number
  readonly off: boolean
  /** How many of the fields it sent failed the check, or came past `MAX_ASSIST_FIELDS`, or repeated an id. */
  readonly dropped: number
}

/**
 * An app's list of fields, checked, or null when it isn't one. The app is not trusted: each field is copied with only
 * what a field may hold, its name and options' labels one line of plain text, its options and the list bounded; a
 * field that fails, or repeats an id, is dropped alone. It keeps the value of a field the app marks: the router's
 * `fields` then applies the person's `AssistSharing`, so a host that uses this without the router must too.
 */
export function checkAssistList(list: unknown): AssistListCheck | null {
  if (!isRecord(list) || !Array.isArray(list.fields)) return null
  const fields: AssistField[] = []
  const seen = new Set<string>()
  for (const raw of list.fields.slice(0, MAX_ASSIST_FIELDS)) {
    const field = checkField(raw)
    if (field && !seen.has(field.id)) seen.add(field.id), fields.push(field)
  }
  const unlabelled = Number.isSafeInteger(list.unlabelled) && (list.unlabelled as number) >= 0 ? (list.unlabelled as number) : 0
  const off = list.off === true
  return { fields: off ? [] : fields, unlabelled: off ? 0 : unlabelled, off, dropped: off ? 0 : list.fields.length - fields.length }
}

/** What `checkAssistQueries` makes of an app's queries: each as checked, and how many it dropped. */
export interface AssistQueriesCheck {
  readonly queries: readonly AssistQueryInfo[]
  /** How many it sent failed the check, came past `MAX_ASSIST_QUERIES`, or repeated a name. */
  readonly dropped: number
}

/**
 * An app's list of queries, checked, or null when it isn't a list. The app is not trusted: each query is copied with
 * only what a query may hold (`checkAssistQueryInfo`: a name, one plain line of description, its params and their
 * bounds, its `maxBytes`), and the list bounded; one that fails, or repeats a name, is dropped alone.
 */
export function checkAssistQueries(queries: unknown): AssistQueriesCheck | null {
  if (!Array.isArray(queries)) return null
  const kept: AssistQueryInfo[] = []
  const seen = new Set<string>()
  for (const raw of queries.slice(0, MAX_ASSIST_QUERIES)) {
    const query = checkAssistQueryInfo(raw)
    if (query && !seen.has(query.name)) seen.add(query.name), kept.push(query)
  }
  return { queries: kept, dropped: queries.length - kept.length }
}

/** A copy of `raw` as a policy: anything that isn't one is off. */
function checkSharing(raw: unknown): AssistSharing {
  if (!isRecord(raw) || raw.values !== 'on') return ASSIST_SHARING_OFF
  if (raw.only === undefined) return Object.freeze({ values: 'on' })
  const only = raw.only
  if (!isRecord(only) || Array.isArray(only)) return ASSIST_SHARING_OFF
  // Each list as given, its names alone; one that isn't a list makes the whole policy off, not a guess at it.
  const names = (list: unknown) => (list === undefined ? undefined : Array.isArray(list) ? Object.freeze(list.filter((name): name is string => typeof name === 'string')) : null)
  const fields = names(only.fields)
  const queries = names(only.queries)
  if (fields === null || queries === null) return ASSIST_SHARING_OFF
  return Object.freeze({ values: 'on', only: Object.freeze({ ...(fields ? { fields } : {}), ...(queries ? { queries } : {}) }) })
}

/** Whether the policy lets a query run: values on, and the query named in `only` when there is one. */
const mayQuery = (policy: AssistSharing, name: string): boolean => policy.values === 'on' && (policy.only === undefined || (policy.only.queries?.includes(name) ?? false))

/** The fields as the policy lets the assistant see them: each the app marks keeps its value only where allowed. */
function applySharing(fields: readonly AssistField[], policy: AssistSharing): HostAssistField[] {
  return fields.map(field => {
    const shared = policy.values === 'on' && (policy.only === undefined || (policy.only.fields?.includes(field.name) ?? false))
    if (field.value === undefined || shared) return field
    const { value: _withheld, ...rest } = field
    return rest
  })
}

/** What the assistant needs of its router. */
export interface AssistRouting {
  readonly deliver: (appId: string, message: HostToApp) => void
  readonly known: (appId: string) => boolean
  readonly clock: { readonly now: () => number; readonly later: (run: () => void, ms: number) => () => void }
  /** The router's own refill of a token bucket, so the assistant's rate counts time as every other bucket does. */
  readonly refill: (bucket: { tokens: number; at: number; readonly rate: Rate }) => void
}

/** The assistant's part of a router: its API for the host, and what the router hands it. */
export interface AssistPart {
  readonly api: HostAssist
  /** An app's answer, or its fields changed: 'not granted' for one nobody asked for. */
  receive(appId: string, message: Extract<AppToHost, { kind: 'assist-fields' | 'assist-result' | 'assist-changed' | 'assist-queries' | 'assist-answer' }>): 'malformed' | 'not granted' | 'rate limited' | null
  /** The app's page connected afresh: what it was asked goes unanswered, and it is told again that it is watched. */
  hello(appId: string): void
  /** The app was unregistered. */
  gone(appId: string): void
  /** The person pressed Stop on the assistant's sign: 'not granted' when the assistant isn't driving the app. */
  stopped(appId: string): 'not granted' | null
}

/** The assistant's part of a router (router.ts builds it in). */
export function createAssistPart({ deliver, known, clock, refill }: AssistRouting): AssistPart {
  let nextId = 1
  /** Requests waiting for their app's answer, by id. */
  const waiting = new Map<number, { readonly appId: string; readonly verb: Request['verb']; readonly answer: (message: AppToHost | AssistUnanswered) => void }>()
  const watchers = new Map<string, Set<() => void>>()
  /** The person's choice per app; an app with none shares nothing. */
  const policies = new Map<string, AssistSharing>()
  const policyOf = (appId: string) => policies.get(appId) ?? ASSIST_SHARING_OFF
  /** Per app, the queries it last listed, which a query's arguments are checked against; forgotten as its page reloads. */
  const queryLists = new Map<string, readonly AssistQueryInfo[]>()
  /** Per app, how many of its queries are running. */
  const inFlight = new Map<string, number>()
  /** Per app, its changed-rate bucket, and whether one more call is owed when it refills. */
  const buckets = new Map<string, { tokens: number; at: number; readonly rate: Rate; owed?: () => void }>()
  /** The assistant's run in each app it is driving: what its sign says, its calls still waiting, and its quiet timer. */
  const runs = new Map<string, { driving: AssistDriving; pending: number; quiet?: () => void }>()
  const drivingWatchers = new Set<(appId: string, driving: AssistDriving | null) => void>()
  const stopListeners = new Set<(appId: string) => void>()
  let name = ASSIST_DEFAULT_NAME

  /** Tells an app what its sign says now. */
  const tellApp = (appId: string, driving: AssistDriving | null) => {
    try {
      deliver(appId, { desk: DESK_PROTOCOL, kind: 'assist-driving', driving })
    } catch {
      // Gone, or not yet there: it is told again when it says hello.
    }
  }

  /** Tells an app, unless it has gone, and the host's watchers, what its sign says now. */
  const tellDriving = (appId: string, driving: AssistDriving | null, app = true) => {
    if (app) tellApp(appId, driving)
    tellEach(drivingWatchers, listener => {
      try {
        listener(appId, driving)
      } catch {
        // One watcher's failure is its own: the rest still hear, and the run goes on.
      }
    })
  }

  /** Ends an app's run: its sign goes (the app is told unless it has gone). */
  const end = (appId: string, app = true): boolean => {
    const run = runs.get(appId)
    if (!run) return false
    run.quiet?.()
    runs.delete(appId)
    tellDriving(appId, null, app)
    return true
  }

  /** Waits out the quiet period, unless a call is still waiting for its answer. */
  const rest = (appId: string) => {
    const run = runs.get(appId)
    if (!run) return
    run.quiet?.()
    delete run.quiet
    if (run.pending === 0) run.quiet = clock.later(() => runs.get(appId) === run && end(appId), ASSIST_QUIET_MS)
  }

  /** A call that drives the app starts its run, or keeps it going: the quiet period counts from its answer. */
  const drive = (appId: string, opened = false): (() => void) => {
    let run = runs.get(appId)
    if (!run) {
      run = { driving: { name, opened }, pending: 0 }
      runs.set(appId, run)
      tellDriving(appId, run.driving)
    } else if (opened && !run.driving.opened) {
      run.driving = { ...run.driving, opened: true }
      tellDriving(appId, run.driving)
    }
    run.quiet?.()
    delete run.quiet
    run.pending++
    const own = run
    let settled = false
    return () => {
      if (settled || runs.get(appId) !== own) return
      settled = true
      own.pending--
      rest(appId)
    }
  }

  /** Asks an app, and settles its answer: given up after `wait` as no answer, or as `late` gives it. */
  const ask = <T>(appId: string, request: Request, settle: (message: AppToHost | AssistUnanswered) => T, wait = ASSIST_WAIT_MS, late?: () => T): Promise<T> =>
    new Promise<T>(resolve => {
      if (!known(appId)) return resolve(settle('unknown app'))
      const id = nextId++
      const finish = (outcome: () => T) => {
        if (!waiting.delete(id)) return
        cancel()
        // An answer that breaks the host's own checks (data that reads differently twice) still settles: a call
        // left waiting would hold its query's place and the assistant's sign for good.
        try {
          resolve(outcome())
        } catch {
          resolve(settle('malformed'))
        }
      }
      const answer = (message: AppToHost | AssistUnanswered) => finish(() => settle(message))
      const cancel = clock.later(() => (late ? finish(late) : answer('no answer')), wait)
      waiting.set(id, { appId, verb: request.verb, answer })
      try {
        deliver(appId, { desk: DESK_PROTOCOL, kind: 'assist', id, ...request } as HostToApp)
      } catch {
        // Its window has gone: no answer will come.
        answer('no answer')
      }
    })

  /** A set or undo, with how it went. */
  const change = (appId: string, field: string, request: Request): Promise<AssistOutcome> =>
    ask(appId, request, (message): AssistOutcome => {
      if (typeof message === 'string') return { ok: false, app: appId, field, reason: message }
      if (message.kind !== 'assist-result') return { ok: false, app: appId, field, reason: 'malformed' }
      if (message.ok) return { ok: true, app: appId, field }
      // A refusal this host doesn't know (a newer Desk's) is still a refusal.
      return { ok: false, app: appId, field, reason: ASSIST_REFUSALS.includes(message.reason) ? message.reason : 'failed' }
    })

  /** Tells an app whether it is watched. */
  const tellWatch = (appId: string, on: boolean) => {
    try {
      deliver(appId, { desk: DESK_PROTOCOL, kind: 'assist-watch', on })
    } catch {
      // Gone: it is told again when it says hello.
    }
  }

  /** Calls an app's watchers; one that throws is its own failure, so the rest still hear and the caller (a set of the policy, a change the app told of) goes on. */
  const changed = (appId: string) => {
    const set = watchers.get(appId)
    if (!set) return
    tellEach(set, listener => {
      try {
        listener()
      } catch {
        // As above.
      }
    })
  }

  /** Calls an app's watchers for a change it told of (or a reload), at most at `ASSIST_CHANGED_RATE`. */
  const heard = (appId: string): 'rate limited' | null => {
    const b = buckets.get(appId) ?? { tokens: ASSIST_CHANGED_RATE.burst, at: clock.now(), rate: ASSIST_CHANGED_RATE }
    buckets.set(appId, b)
    refill(b)
    if (b.owed) return 'rate limited'
    if (b.tokens >= 1) {
      b.tokens--
      changed(appId)
      return null
    }
    // Over the rate: one more call when it refills, so the last change is never missed.
    const cancel = clock.later(() => {
      delete b.owed
      b.tokens = 0
      b.at = clock.now()
      changed(appId)
    }, Math.ceil(((1 - b.tokens) * 1000) / ASSIST_CHANGED_RATE.perSecond))
    b.owed = cancel
    return 'rate limited'
  }

  const api: HostAssist = {
    queries: appId =>
      ask(appId, { verb: 'queries' }, (message): AssistQueriesAnswer => {
        if (typeof message === 'string') return { ok: false, app: appId, reason: message }
        const checked = message.kind === 'assist-queries' ? checkAssistQueries(message.queries) : null
        if (!checked) return { ok: false, app: appId, reason: 'malformed' }
        queryLists.set(appId, checked.queries)
        return { ok: true, app: appId, queries: checked.queries }
      }),
    async query(appId, name, args, options = {}) {
      const refuse = (reason: AssistRefusal | AssistUnanswered, more: { param?: string; bytes?: number } = {}): AssistQueryOutcome => ({ ok: false, app: appId, name, reason, ...more })
      if (!isAssistQueryName(name)) return refuse('no such query')
      if (!known(appId)) return refuse('unknown app')
      // The person's choice comes before the app hears anything: with values off, it isn't even asked.
      if (!mayQuery(policyOf(appId), name)) return refuse('values off')
      const wanted = options.maxBytes ?? ASSIST_RESULT_DEFAULT
      if (!Number.isSafeInteger(wanted) || wanted < 1) return refuse('not a valid value')
      // No queue: a model that asks faster than an app answers hears so at once, and asks again or narrower.
      const running = inFlight.get(appId) ?? 0
      if (running >= ASSIST_QUERIES_IN_FLIGHT) return refuse('busy')
      inFlight.set(appId, running + 1)
      try {
        // Checked against what the app last listed, asked for when the host has none; a name it doesn't list is
        // asked for again once, as the app may have registered it since.
        const listed = async (fresh: boolean) => {
          const kept = fresh ? undefined : queryLists.get(appId)
          if (kept) return { queries: kept, cached: true }
          const answer = await api.queries(appId)
          return answer.ok ? { queries: answer.queries, cached: false } : answer.reason
        }
        let list = await listed(false)
        if (typeof list !== 'string' && list.cached && !list.queries.some(q => q.name === name)) list = await listed(true)
        if (typeof list === 'string') return refuse(list)
        const info = list.queries.find(q => q.name === name)
        if (!info) return refuse('no such query')
        const checked = checkAssistArgs(info.params, args)
        if (!('args' in checked)) return refuse(checked.refusal, checked.param !== undefined ? { param: checked.param } : {})
        const maxBytes = Math.min(wanted, info.maxBytes ?? MAX_ASSIST_RESULT, MAX_ASSIST_RESULT)
        if (!known(appId)) return refuse('unknown app')
        if (!mayQuery(policyOf(appId), name)) return refuse('values off')
        const settled = drive(appId)
        try {
          return await ask(
            appId,
            { verb: 'query', name, args: checked.args, maxBytes },
            (message): AssistQueryOutcome => {
              if (typeof message === 'string') return refuse(message)
              if (message.kind !== 'assist-answer') return refuse('malformed')
              if (!message.ok) {
                // A refusal this host doesn't know (a newer Desk's) is still a refusal.
                const reason = ASSIST_REFUSALS.includes(message.reason) ? message.reason : 'failed'
                if (reason === 'no such query') queryLists.delete(appId)
                return refuse(reason, { ...(message.param !== undefined ? { param: message.param } : {}), ...(message.bytes !== undefined ? { bytes: message.bytes } : {}) })
              }
              // The person's choice as it stands when the answer comes: turned off while this waited, it withholds.
              if (!mayQuery(policyOf(appId), name)) return refuse('values off')
              // The app's word for its size is not taken: counted here again, as UTF-8 bytes of its JSON.
              const size = jsonSize(message.result, maxBytes)
              if (size === Infinity) return refuse('malformed')
              if (size > maxBytes || utf8Bytes(JSON.stringify(message.result ?? null)) > maxBytes) return refuse('too large')
              const result: AssistAppData = Object.freeze({ kind: 'app-data', app: appId, query: name, data: message.result ?? null })
              return { ok: true, app: appId, name, result, ...(message.cut ? { cut: { left: message.cut.left } } : {}) }
            },
            ASSIST_QUERY_WAIT_MS,
            () => refuse('timed out'),
          )
        } finally {
          settled()
        }
      } finally {
        const left = (inFlight.get(appId) ?? 1) - 1
        if (left > 0) inFlight.set(appId, left)
        else inFlight.delete(appId)
      }
    },
    fields: appId =>
      ask(appId, { verb: 'list' }, (message): AssistFieldsAnswer => {
        if (typeof message === 'string') return { ok: false, app: appId, reason: message }
        const checked = message.kind === 'assist-fields' ? checkAssistList(message.list) : null
        if (!checked) return { ok: false, app: appId, reason: 'malformed' }
        return { ok: true, app: appId, fields: applySharing(checked.fields, policyOf(appId)), unlabelled: checked.unlabelled, off: checked.off }
      }),
    sharing: policyOf,
    setSharing(appId, given) {
      const policy = checkSharing(given)
      if (policy.values === 'off') policies.delete(appId)
      else policies.set(appId, policy)
      changed(appId)
    },
    set: (appId, field, value) => {
      if (!isAssistFieldId(field) || !isAssistValue(value)) {
        // The same answer the app gives a string past the cap, which the protocol never carries to it.
        const long = (v: unknown) => typeof v === 'string' && v.length > MAX_ASSIST_VALUE
        const reason = isAssistFieldId(field) && (long(value) || (Array.isArray(value) && value.some(long))) ? 'too long' : 'not a valid value'
        return Promise.resolve({ ok: false, app: appId, field, reason })
      }
      if (!known(appId)) return change(appId, field, { verb: 'set', field, value })
      const settled = drive(appId)
      return change(appId, field, { verb: 'set', field, value }).finally(settled)
    },
    undo: (appId, field) => {
      if (!isAssistFieldId(field)) return Promise.resolve({ ok: false, app: appId, field, reason: 'no such field' })
      if (!known(appId)) return change(appId, field, { verb: 'undo', field })
      const settled = drive(appId)
      return change(appId, field, { verb: 'undo', field }).finally(settled)
    },
    watch(appId, listener) {
      const set = watchers.get(appId) ?? new Set()
      watchers.set(appId, set)
      // Its own function, so the same listener twice is two watches, each stopped once.
      const own = () => listener()
      set.add(own)
      if (set.size === 1 && known(appId)) tellWatch(appId, true)
      return () => {
        if (!set.delete(own) || set.size > 0) return
        if (watchers.get(appId) === set) watchers.delete(appId)
        if (known(appId)) tellWatch(appId, false)
      }
    },
    setName(given) {
      const next = (typeof given === 'string' && cleanAssistLine(given)) || ASSIST_DEFAULT_NAME
      if (next === name) return
      name = next
      // A run under way says the new name at once.
      for (const [appId, run] of runs) {
        run.driving = { ...run.driving, name }
        tellDriving(appId, run.driving)
      }
    },
    opened(appId) {
      if (!known(appId)) return
      drive(appId, true)()
    },
    drivingOf: appId => runs.get(appId)?.driving ?? null,
    watchDriving(listener) {
      const own = (appId: string, driving: AssistDriving | null) => listener(appId, driving)
      drivingWatchers.add(own)
      return () => void drivingWatchers.delete(own)
    },
    stop(appId) {
      if (appId === undefined) for (const id of [...runs.keys()]) end(id)
      else end(appId)
    },
    onStop(listener) {
      const own = (appId: string) => listener(appId)
      stopListeners.add(own)
      return () => void stopListeners.delete(own)
    },
  }

  return {
    api,

    stopped(appId) {
      if (!end(appId)) return 'not granted'
      tellEach(stopListeners, listener => {
        try {
          listener(appId)
        } catch {
          // One listener's failure is its own: the rest still hear.
        }
      })
      return null
    },

    receive(appId, message) {
      if (message.kind === 'assist-changed') return watchers.has(appId) ? heard(appId) : 'not granted'
      const request = waiting.get(message.id)
      // Only the app that was asked answers, and only what it was asked.
      if (!request || request.appId !== appId || ANSWERS[request.verb] !== message.kind) return 'not granted'
      request.answer(message)
      if (message.kind === 'assist-queries') return checkAssistQueries(message.queries) ? null : 'malformed'
      return message.kind === 'assist-fields' && !checkAssistList(message.list) ? 'malformed' : null
    },

    hello(appId) {
      for (const request of [...waiting.values()]) if (request.appId === appId) request.answer('no answer')
      // A reload: its page may register other queries.
      queryLists.delete(appId)
      // A reload: it draws the sign again for a run under way.
      const run = runs.get(appId)
      if (run) tellApp(appId, run.driving)
      // A reload: its page may hold other fields, so watchers list it again.
      if (watchers.has(appId)) {
        tellWatch(appId, true)
        heard(appId)
      }
    },

    gone(appId) {
      for (const request of [...waiting.values()]) if (request.appId === appId) request.answer('unknown app')
      queryLists.delete(appId)
      buckets.get(appId)?.owed?.()
      buckets.delete(appId)
      // Its run ends with it; the host's watchers hear so.
      end(appId, false)
    },
  }
}
