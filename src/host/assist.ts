import { ASSIST_REFUSALS, isAssistValue, MAX_ASSIST_FIELDS, MAX_ASSIST_NAME, MAX_ASSIST_OPTIONS, MAX_ASSIST_VALUE } from '../core/assist.js'
import type { AssistField, AssistFormat, AssistKind, AssistOption, AssistRefusal, AssistValue } from '../core/assist.js'
import { DESK_PROTOCOL, isAssistFieldId, isRecord, NOT_PLAIN } from '../core/hosted.js'
import type { AppToHost, HostToApp } from '../core/hosted.js'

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
 */

/** How long the host waits for an app's answer before it is given up as none: an app on a Desk without assistant fields never answers. */
export const ASSIST_WAIT_MS = 5000

/** How often an app may say its fields changed while watched: past it, one more call follows when the rate allows. */
export const ASSIST_CHANGED_RATE = { burst: 5, perSecond: 2 } as const

/** Why the host has no answer from an app, as well as the app's own refusals. */
export type AssistUnanswered = 'unknown app' | 'no answer' | 'malformed'

/** An app's fields, as the host's assistant reads them: stamped with the app's id as the host registered it. */
export type AssistFieldsAnswer =
  | { readonly ok: true; readonly app: string; readonly fields: readonly AssistField[]; readonly unlabelled: number; readonly off: boolean }
  | { readonly ok: false; readonly app: string; readonly reason: AssistUnanswered }

/** How a set or undo went. */
export type AssistOutcome =
  | { readonly ok: true; readonly app: string; readonly field: string }
  | { readonly ok: false; readonly app: string; readonly field: string; readonly reason: AssistRefusal | AssistUnanswered }

/** The host's side of assistant fields, on its router: see `BroadcastRouter.assist`. */
export interface HostAssist {
  /** The fields an app's view lists now. */
  fields(appId: string): Promise<AssistFieldsAnswer>
  /** Sets one of an app's fields, by the id it listed, as a person would: focus stays where it is, and the control is highlighted. */
  set(appId: string, field: string, value: AssistValue): Promise<AssistOutcome>
  /** Puts back what the last set changed in that field, unless the person has changed it since. */
  undo(appId: string, field: string): Promise<AssistOutcome>
  /**
   * Calls `listener` when an app says its fields changed, at most about twice a second; ask `fields` again then.
   * While any listener watches an app, the app watches its page for changes, again after it reloads. Returns a stop.
   */
  watch(appId: string, listener: () => void): () => void
}

/** What the host asks of an app, before the message's own fields. */
type Request = { readonly verb: 'list' } | { readonly verb: 'set'; readonly field: string; readonly value: AssistValue } | { readonly verb: 'undo'; readonly field: string }

const KINDS: readonly AssistKind[] = ['text', 'search', 'number', 'range', 'toggle', 'choice']
const FORMATS: readonly AssistFormat[] = ['email', 'url', 'tel', 'date', 'time', 'datetime-local', 'month', 'week', 'color', 'multiline']

/** One line of plain text with something in it, of at most `max` characters. */
const isLine = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= max && !NOT_PLAIN.test(value) && !/[\n\u2028\u2029]/.test(value)
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** Whether `value` is one a field of this kind could hold, as an app shares it. */
function fitsKind(kind: AssistKind, value: AssistValue, multiple: boolean): boolean {
  if (kind === 'toggle') return typeof value === 'boolean'
  if (kind === 'number' || kind === 'range') return typeof value === 'number'
  if (kind === 'choice') return multiple ? Array.isArray(value) : typeof value === 'string'
  return typeof value === 'string'
}

/** A copy of `raw` as a field, holding only what a field may, or null when it isn't one. */
function checkField(raw: unknown): AssistField | null {
  if (!isRecord(raw) || !isAssistFieldId(raw.id) || !isLine(raw.name, MAX_ASSIST_NAME) || !KINDS.includes(raw.kind as AssistKind)) return null
  const kind = raw.kind as AssistKind
  const text = kind === 'text' || kind === 'search'
  if (raw.format !== undefined && !(text && FORMATS.includes(raw.format as AssistFormat))) return null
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
  if (value !== undefined && !(isAssistValue(value) && fitsKind(kind, value, multiple))) return null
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
    ...(value !== undefined ? { value: Array.isArray(value) ? [...value] : value } : {}),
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
 * field that fails, or repeats an id, is dropped alone.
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

/** What the assistant needs of its router. */
export interface AssistRouting {
  readonly deliver: (appId: string, message: HostToApp) => void
  readonly known: (appId: string) => boolean
  readonly clock: { readonly now: () => number; readonly later: (run: () => void, ms: number) => () => void }
}

/** The assistant's part of a router: its API for the host, and what the router hands it. */
export interface AssistPart {
  readonly api: HostAssist
  /** An app's answer, or its fields changed: 'not granted' for one nobody asked for. */
  receive(appId: string, message: Extract<AppToHost, { kind: 'assist-fields' | 'assist-result' | 'assist-changed' }>): 'malformed' | 'not granted' | 'rate limited' | null
  /** The app's page connected afresh: what it was asked goes unanswered, and it is told again that it is watched. */
  hello(appId: string): void
  /** The app was unregistered. */
  gone(appId: string): void
}

/** The assistant's part of a router (router.ts builds it in). */
export function createAssistPart({ deliver, known, clock }: AssistRouting): AssistPart {
  let nextId = 1
  /** Requests waiting for their app's answer, by id. */
  const waiting = new Map<number, { readonly appId: string; readonly verb: 'list' | 'set' | 'undo'; readonly answer: (message: AppToHost | AssistUnanswered) => void }>()
  const watchers = new Map<string, Set<() => void>>()
  /** Per app, its changed-rate bucket, and whether one more call is owed when it refills. */
  const buckets = new Map<string, { tokens: number; at: number; owed?: () => void }>()

  const ask = <T>(appId: string, request: Request, settle: (message: AppToHost | AssistUnanswered) => T): Promise<T> =>
    new Promise<T>(resolve => {
      if (!known(appId)) return resolve(settle('unknown app'))
      const id = nextId++
      const cancel = clock.later(() => answer('no answer'), ASSIST_WAIT_MS)
      const answer = (message: AppToHost | AssistUnanswered) => {
        if (!waiting.delete(id)) return
        cancel()
        resolve(settle(message))
      }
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

  const changed = (appId: string) => {
    const set = watchers.get(appId)
    if (set) for (const listener of [...set]) listener()
  }

  return {
    api: {
      fields: appId =>
        ask(appId, { verb: 'list' }, (message): AssistFieldsAnswer => {
          if (typeof message === 'string') return { ok: false, app: appId, reason: message }
          const checked = message.kind === 'assist-fields' ? checkAssistList(message.list) : null
          if (!checked) return { ok: false, app: appId, reason: 'malformed' }
          return { ok: true, app: appId, fields: checked.fields, unlabelled: checked.unlabelled, off: checked.off }
        }),
      set: (appId, field, value) => {
        if (!isAssistFieldId(field) || !isAssistValue(value)) return Promise.resolve({ ok: false, app: appId, field, reason: 'not a valid value' })
        return change(appId, field, { verb: 'set', field, value })
      },
      undo: (appId, field) => {
        if (!isAssistFieldId(field)) return Promise.resolve({ ok: false, app: appId, field, reason: 'no such field' })
        return change(appId, field, { verb: 'undo', field })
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
    },

    receive(appId, message) {
      if (message.kind === 'assist-changed') {
        if (!watchers.has(appId)) return 'not granted'
        const b = buckets.get(appId) ?? { tokens: ASSIST_CHANGED_RATE.burst, at: clock.now() }
        buckets.set(appId, b)
        const now = clock.now()
        if (now > b.at) b.tokens = Math.min(ASSIST_CHANGED_RATE.burst, b.tokens + ((now - b.at) * ASSIST_CHANGED_RATE.perSecond) / 1000)
        b.at = Math.max(now, b.at)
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
      const request = waiting.get(message.id)
      // Only the app that was asked answers, and only what it was asked.
      if (!request || request.appId !== appId || (request.verb === 'list') !== (message.kind === 'assist-fields')) return 'not granted'
      request.answer(message)
      return message.kind === 'assist-fields' && !checkAssistList(message.list) ? 'malformed' : null
    },

    hello(appId) {
      for (const request of [...waiting.values()]) if (request.appId === appId) request.answer('no answer')
      if (watchers.has(appId)) tellWatch(appId, true)
    },

    gone(appId) {
      for (const request of [...waiting.values()]) if (request.appId === appId) request.answer('unknown app')
      buckets.get(appId)?.owed?.()
      buckets.delete(appId)
    },
  }
}
