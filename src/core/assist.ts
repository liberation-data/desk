/*
 * ASSISTANT FIELDS: THE APP'S LABELLED CONTROLS, AS A HOST'S ASSISTANT SEES THEM.
 *
 * A host's assistant (a chat in the host that acts for the person) can fill in any Desk app's controls, with no work in the app for the
 * common case: Desk reads the app's own labelled form controls, as a screen reader does, and lists each as a field:
 * an opaque id, its accessible name, its kind, and for a choice its options. A well-labelled app is drivable for free,
 * and a control with no accessible name is invisible to the assistant too, counted apart as `unlabelled`: the list is
 * an accessibility check as well.
 *
 * The person's data is guarded against the model, and against text in an app that tries to steer it:
 * - **Values never leave by default.** A field lists its name, kind and options, never what it holds: not a text
 *   field's text, a choice's current choice, a checkbox's state or a slider's position. An app marks a field that
 *   could share with `data-assist-value` (a search filter, say), and the host passes its value on only where the
 *   person's choice for the app lets it (`AssistSharing` in host/assist.ts: off until they turn it on).
 * - **Never listed, never set, whatever the app says:** `type=password` and `type=hidden`; an `autocomplete` of
 *   `cc-*`, `one-time-code`, `current-password` or `new-password`; anything in a `data-assist="off"` subtree.
 *   `data-assist-name` and `data-assist-value` can't bring one back. `data-assist="off"` on the root turns the whole
 *   app off.
 * - Only visible, enabled, editable controls are listed.
 * - **Set fills, it never presses.** No submit, no click on a button: setting a field changes what a person would
 *   type or choose, through the control's own path (a text field's native setter then `input` and `change`, a
 *   checkbox's or radio's own click), so frameworks see a normal edit; a form's submit and reset are blocked
 *   meanwhile. Focus stays where it was; the control gets a brief highlight, and `undoAssistField` puts the value
 *   back where the field's shape allows (`undoable`), since a browser's own undo can't undo a value set from script.
 *
 * This module is the light half every app loads: the types, the bounds, and the registry of custom fields Desk's own
 * widgets join. What reads and sets a page (src/assist, `@liberation-data/desk/assist`) is loaded the first time a host's assistant asks.
 *
 * The app answers for its own document only: which app, window or workspace to ask is the host's to choose, and the
 * host names the app (by the id it registered), never the app itself.
 */

/** What kind of value a field takes. */
export type AssistKind = 'text' | 'search' | 'number' | 'range' | 'toggle' | 'choice'

/** What a text field's text is, beyond plain text: its input type, or `multiline` for a text area. */
export type AssistFormat = 'email' | 'url' | 'tel' | 'date' | 'time' | 'datetime-local' | 'month' | 'week' | 'color' | 'multiline'

/** A value set into a field, or shared from one: text, a number, on or off, or a choice's option values. */
export type AssistValue = string | number | boolean | readonly string[]

/** One choice of a `choice` field: the value to set, and what the person reads. */
export interface AssistOption {
  readonly value: string
  readonly label: string
}

/** One field as the host's assistant sees it. */
export interface AssistField {
  /** The app's own opaque token for the control, stable while the control lives. Never a name to show. */
  readonly id: string
  /** Its accessible name: `data-assist-name`, else its aria-labelledby, aria-label, label or title. */
  readonly name: string
  readonly kind: AssistKind
  /** A text field's input type, when it isn't plain text. */
  readonly format?: AssistFormat
  /** A choice's enabled options, at most `MAX_ASSIST_OPTIONS`. */
  readonly options?: readonly AssistOption[]
  /** A choice that has more enabled options than it lists. Any of them may still be set. */
  readonly more?: true
  /** A choice of several at once: it takes a list of option values. */
  readonly multiple?: true
  /** A number's or range's bounds and step, as the control has them. */
  readonly min?: number
  readonly max?: number
  readonly step?: number
  /**
   * The app marks this field as one that could share what it holds (`data-assist-value`, or `shareValue`), whether
   * or not it holds anything now: so a host can show the person every such field, and an empty one tells nothing.
   */
  readonly offers?: true
  /** What it holds, only when the app marks this field (`data-assist-value`); the host passes it on only where the person's choice lets it. */
  readonly value?: AssistValue
  /**
   * `undoAssistField` can put back what a set changed. Decided by the field's shape alone, never by what it holds: a
   * text, number or date field, a checkbox, a single choice from a list, and a custom field that can say what it holds.
   * A radio group is never undoable.
   */
  readonly undoable?: true
}

/** The app's fields, as it answers a host: `unlabelled` counts the controls it left out for having no name. */
export interface AssistList {
  readonly fields: readonly AssistField[]
  readonly unlabelled: number
  /** The app turned assistant fields off (`data-assist="off"` on its root): it lists none, and refuses every set. */
  readonly off?: true
}

/** Why a set or undo was refused. */
export type AssistRefusal =
  | 'off'
  | 'no such field'
  | 'excluded'
  | 'disabled'
  | 'hidden'
  | 'unlabelled'
  | 'not a valid value'
  | 'not an option'
  | 'out of range'
  | 'too long'
  | 'nothing to undo'
  | 'changed since'
  | 'failed'
  /** A query's refusals (desk#371): no query of that name now; the person's choice withholds it; its result can't be cut to fit; it ran past `ASSIST_QUERY_MS`; the app has `ASSIST_QUERIES_IN_FLIGHT` running already. */
  | 'no such query'
  | 'values off'
  | 'too large'
  | 'timed out'
  | 'busy'

/** Every refusal, so a host can tell one it knows from a newer Desk's (which it takes as `failed`). */
export const ASSIST_REFUSALS: readonly AssistRefusal[] = ['off', 'no such field', 'excluded', 'disabled', 'hidden', 'unlabelled', 'not a valid value', 'not an option', 'out of range', 'too long', 'nothing to undo', 'changed since', 'failed', 'no such query', 'values off', 'too large', 'timed out', 'busy']

/** The most fields an app lists; past it, the rest are left out. */
export const MAX_ASSIST_FIELDS = 500
/** The longest name, in characters; a longer one is cut. */
export const MAX_ASSIST_NAME = 200
// eslint-disable-next-line no-control-regex
const NOT_PLAIN = /[\u0000-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g
/**
 * One line of plain text, at most `max` characters: control, line-break and direction-override characters become
 * spaces, and runs of space one. What a name shows, from an app's labels or a host's assistant's name.
 */
export const cleanAssistLine = (text: string, max = MAX_ASSIST_NAME): string => text.replace(NOT_PLAIN, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim()
/** The most options a choice lists (`more` says it has others). */
export const MAX_ASSIST_OPTIONS = 200
/** The longest text a field is set to or shares, in characters; an option's value as well. */
export const MAX_ASSIST_VALUE = 10_000
/** How long a set control stays highlighted, in milliseconds. */
export const ASSIST_HIGHLIGHT_MS = 1200
/** How long the fields settle before a watcher is told they changed, in milliseconds. */
export const ASSIST_SETTLE_MS = 250
/** The attribute a set control wears while it is highlighted, which desk.css draws. */
export const ASSIST_HIGHLIGHT = 'data-desk-assisted'

/** Whether `value` is a value a field may be set to: text, a finite number, on or off, or a short list of text. */
export const isAssistValue = (value: unknown): value is AssistValue =>
  (typeof value === 'string' && value.length <= MAX_ASSIST_VALUE) ||
  (typeof value === 'number' && Number.isFinite(value)) ||
  typeof value === 'boolean' ||
  (Array.isArray(value) && value.length <= MAX_ASSIST_OPTIONS && value.every(v => typeof v === 'string' && v.length <= MAX_ASSIST_VALUE))

/*
 * CUSTOM FIELDS: A WIDGET THAT ISN'T A NATIVE FORM CONTROL.
 */

/**
 * A field an app registers for a widget Desk doesn't read for itself: any ARIA role widget (a switch, a radio group
 * drawn as buttons, a slider, a combobox), a select of several, a colour, month or week input, or a widget of its own.
 * Desk's own Toggle, SegmentedControl and PopUpButton register themselves.
 */
export interface AssistFieldSpec {
  /**
   * Its name, and then its only one: an empty name leaves it unlabelled. Left out, the element's accessible name.
   * `data-assist-name` on the element comes first.
   */
  readonly name?: string
  readonly kind: AssistKind
  readonly format?: AssistFormat
  readonly options?: readonly AssistOption[]
  readonly multiple?: boolean
  readonly min?: number
  readonly max?: number
  readonly step?: number
  /**
   * Where the widget is drawn, in the document's own tree (one in a shadow root is never listed). It goes through the
   * same gate as every field: listed only while it is visible and
   * enabled, and never in a `data-assist="off"` region, as a password, with a secret `autocomplete`, or holding
   * a password or secret-`autocomplete` control or a `data-assist="off"` region. A set
   * highlights it.
   */
  readonly element: Element
  /** Whether it can't be set now, beside the element's own disabled state. */
  readonly disabled?: () => boolean
  /**
   * What it holds now, never null: an empty text is `''`. Given, the field is undoable (a set keeps what it held, and
   * undo sets it back); and shared with the host when `shareValue` is true. Without it, there's no undo.
   */
  readonly get?: () => AssistValue
  readonly shareValue?: boolean
  /**
   * Sets it, as the person would. Desk has checked the value against kind, options and bounds first. What it returns
   * is ignored, never awaited; a throw answers `failed`. A form's submit and reset events are blocked while it runs;
   * `form.submit()` fires none, so it must not call that.
   */
  readonly set: (value: AssistValue) => void
}

/**
 * The custom fields registered now, and who to tell when they change (src/assist reads and watches them).
 * Internal: an app registers with `registerAssistField`.
 */
export const assistRegistry = {
  fields: new Set<AssistFieldSpec>(),
  changed: new Set<() => void>(),
}

/**
 * Registers a field for a widget Desk doesn't read for itself (see `AssistFieldSpec`): the assistant lists it and may
 * set it as any field. Keyed on its element, so registering again as the widget redraws keeps its id. Returns an
 * unregister.
 */
export function registerAssistField(spec: AssistFieldSpec): () => void {
  assistRegistry.fields.add(spec)
  assistRegistry.changed.forEach(tell => tell())
  return () => {
    if (assistRegistry.fields.delete(spec)) assistRegistry.changed.forEach(tell => tell())
  }
}

/*
 * QUERIES: WHAT AN APP CAN ANSWER, SO THE ASSISTANT ASKS INSTEAD OF READING THE VIEW (desk#371).
 *
 * To answer "any warnings from the indexer in the last hour?" from the fields alone, an assistant would have to read
 * the whole log view into its prompt. An app knows how to search its own data far better, and can return only the
 * answer: it registers a query, with its params, and the host's assistant asks it by name.
 *
 * - **Read-only, by contract.** A query returns data and changes nothing. Anything that changes state stays a field
 *   set, which the person sees and can undo; there is still no press and no submit.
 * - **Checked on both sides.** The host checks the arguments against the params the app listed before it asks, and the
 *   app checks them again before `run`: neither trusts the other's word, and `run` only ever sees declared params, of
 *   their kind, within their bounds. A duration reaches `run` as a number of seconds.
 * - **Bounded.** A result is plain JSON of at most the host's `maxBytes`, never past the app's own or
 *   `MAX_ASSIST_RESULT`: one over is cut (`AssistQueryCut`), or refused when it can't be. `run` gets an AbortSignal
 *   that aborts at `ASSIST_QUERY_MS`, when the query answers `'timed out'`.
 * - **The person's choice.** A result is the app's data, so it follows the same per-app choice as field values
 *   (`AssistSharing` in host/assist.ts): with values off, no query runs.
 *
 * This is the registry and the types alone; what lists, checks, runs and cuts is in src/assist, loaded on the first ask.
 */

/** What kind of argument a query's param takes. A `duration` is ISO 8601 (`PT1H`, `P7D`) or a number of seconds. */
export type AssistParamKind = 'string' | 'number' | 'boolean' | 'duration' | 'choice'

/**
 * One param of a query, as the app lists it and the host checks against: each optional unless `required`. A
 * duration's `max` is in seconds here, however the app wrote it.
 */
export type AssistParam =
  | { readonly kind: 'string'; readonly max?: number; readonly required?: true }
  | { readonly kind: 'number'; readonly min?: number; readonly max?: number; readonly integer?: true; readonly required?: true }
  | { readonly kind: 'boolean'; readonly required?: true }
  | { readonly kind: 'duration'; readonly max?: number; readonly required?: true }
  | { readonly kind: 'choice'; readonly options: readonly string[]; readonly required?: true }

/**
 * One param as an app writes it: a kind alone for one with no bounds (`'string'`), or the kind and its bounds. A
 * string's `max` is in characters (at most `MAX_ASSIST_VALUE`, and that without one); a duration's `max` ISO 8601 or
 * seconds; a choice's `options` at most `MAX_ASSIST_OPTIONS`, each one plain line.
 */
export type AssistParamSpec =
  | 'string'
  | 'number'
  | 'boolean'
  | 'duration'
  | { readonly kind: 'string'; readonly max?: number; readonly required?: boolean }
  | { readonly kind: 'number'; readonly min?: number; readonly max?: number; readonly integer?: boolean; readonly required?: boolean }
  | { readonly kind: 'boolean'; readonly required?: boolean }
  | { readonly kind: 'duration'; readonly max?: string | number; readonly required?: boolean }
  | { readonly kind: 'choice'; readonly options: readonly string[]; readonly required?: boolean }

/** The arguments `run` is called with, checked: only declared params, a duration in seconds. */
export type AssistArgs = Readonly<Record<string, string | number | boolean>>

/** A query as the host's assistant sees it: what to offer its model as a tool. */
export interface AssistQueryInfo {
  /** A token: a lower-case letter, then lower-case letters, digits and hyphens, at most 64 (`isAssistQueryName`). */
  readonly name: string
  /** One plain line, at most `MAX_ASSIST_NAME`: what it answers, for the model to choose by. */
  readonly description: string
  readonly params: Readonly<Record<string, AssistParam>>
  /** The most the app answers with, in bytes, when it set one below `MAX_ASSIST_RESULT`. */
  readonly maxBytes?: number
}

/** A query an app registers (`registerAssistQuery`). */
export interface AssistQuerySpec {
  readonly name: string
  readonly description: string
  /** At most `MAX_ASSIST_PARAMS`, by name: a letter, then letters, digits, `_` and `-`, at most 64. */
  readonly params?: Readonly<Record<string, AssistParamSpec>>
  /** The most it answers with, in bytes of JSON (UTF-8), at most `MAX_ASSIST_RESULT`; the host may ask for less. */
  readonly maxBytes?: number
  /**
   * Answers it, from the app's own data, changing nothing: plain JSON (objects, arrays, strings, numbers, booleans,
   * null), or a promise of it. `signal` aborts at `ASSIST_QUERY_MS`, or when the host goes; stop work then. A throw,
   * or anything that isn't plain data, answers `failed`, never its words.
   */
  readonly run: (args: AssistArgs, context: { readonly signal: AbortSignal }) => unknown
}

/** The most queries an app lists; the most params a query takes. */
export const MAX_ASSIST_QUERIES = 64
export const MAX_ASSIST_PARAMS = 16
/** The runtime's hard maximum for a query's result, in bytes of JSON (UTF-8): 64 KiB. */
export const MAX_ASSIST_RESULT = 64 * 1024
/** What the host asks for when it says nothing: 16 KiB. */
export const ASSIST_RESULT_DEFAULT = 16 * 1024
/** How long a query may run, in milliseconds, before it answers `'timed out'`. */
export const ASSIST_QUERY_MS = 10_000
/** How many queries may run at once in one app: one more is refused `'busy'`, never queued. */
export const ASSIST_QUERIES_IN_FLIGHT = 2

/** The queries registered now, in order: of two with one name, the later answers until it stops (src/assist reads them). */
export const assistQueries = new Set<AssistQuerySpec>()

/**
 * Registers a read-only query the host's assistant may ask (see `AssistQuerySpec`). Registering a name again, the
 * later one answers until it stops, then the earlier again, so a view that registers on mount and stops on unmount
 * can overlap its next. A query whose spec fails Desk's checks (its name, a param, its `maxBytes`) is left out of the
 * list and answers `'no such query'`; registered over a name, it hides the earlier one until it stops, as the app
 * meant the later. Returns an unregister.
 */
export function registerAssistQuery(spec: AssistQuerySpec): () => void {
  // A copy, so the same spec registered twice is two registrations, each stopped once.
  const own = { ...spec }
  assistQueries.add(own)
  return () => void assistQueries.delete(own)
}
