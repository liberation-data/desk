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

/** Every refusal, so a host can tell one it knows from a newer Desk's (which it takes as `failed`). */
export const ASSIST_REFUSALS: readonly AssistRefusal[] = ['off', 'no such field', 'excluded', 'disabled', 'hidden', 'unlabelled', 'not a valid value', 'not an option', 'out of range', 'too long', 'nothing to undo', 'changed since', 'failed']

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
