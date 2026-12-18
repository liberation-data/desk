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
 *   field's text, a choice's current choice, a checkbox's state or a slider's position. An app opts one field in
 *   with `data-assist-value` (a search filter, say).
 * - **Never listed, never set, whatever the app says:** `type=password` and `type=hidden`; an `autocomplete` of
 *   `cc-*`, `one-time-code`, `current-password` or `new-password`; anything in a `data-assist="off"` subtree.
 *   `data-assist-name` and `data-assist-value` can't bring one back. `data-assist="off"` on the root turns the whole
 *   app off.
 * - Only visible, enabled, editable controls are listed.
 * - **Set fills, it never presses.** No submit, no click on a button: setting a field changes what a person would
 *   type or choose, through the control's own path (a text field's native setter then `input` and `change`, a
 *   checkbox's or switch's own click), so frameworks see a normal edit. Focus stays where it was; the control gets
 *   a brief highlight, and `undoAssistField` puts the value back, since a browser's own undo can't undo a value set
 *   from script.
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
  /** What it holds, only when the app opts this field in (`data-assist-value`). */
  readonly value?: AssistValue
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
 * CUSTOM WIDGETS: A FIELD THAT ISN'T A FORM CONTROL.
 */

/** A field an app registers for a widget of its own, which isn't a form control Desk can read. */
export interface AssistFieldSpec {
  readonly name: string
  readonly kind: AssistKind
  readonly format?: AssistFormat
  readonly options?: readonly AssistOption[]
  readonly multiple?: boolean
  readonly min?: number
  readonly max?: number
  readonly step?: number
  /**
   * Where the widget is drawn. Given, the field is listed only while it is visible and outside a `data-assist="off"`
   * subtree, and is what a set highlights. Without it, the field is always listed and nothing is highlighted.
   */
  readonly element?: Element
  /** Whether it can be set now. */
  readonly disabled?: () => boolean
  /** What it holds now: read for undo, and shared with the host only when `shareValue` is true. */
  readonly get?: () => AssistValue | null | undefined
  readonly shareValue?: boolean
  /**
   * Sets it, as the person would. Return a refusal to refuse; other text is taken as `failed`, anything else as done.
   * Desk has checked the value against kind, options and bounds.
   */
  readonly set: (value: AssistValue) => void | AssistRefusal
}

/*
 * FINDING THE CONTROLS.
 */

/** What a field reads and sets through: a form control, a group of radios, an ARIA widget, or an app's own. */
interface Control {
  readonly key: object
  readonly kind: AssistKind
  readonly format?: AssistFormat
  /** Where its name, `data-assist-*` and visibility are read, and what a set highlights. */
  readonly el: Element | null
  /** Whether it is excluded, read on the control itself and its members. */
  readonly excluded: boolean
  readonly disabled: boolean
  readonly shown: boolean
  readonly name: string
  readonly options?: () => readonly (AssistOption & { readonly pick: () => void; readonly selected: boolean })[]
  readonly multiple?: boolean
  readonly min?: number | undefined
  readonly max?: number | undefined
  readonly step?: number | undefined
  readonly shares: boolean
  /**
   * Its state follows the app, which may draw it later (an ARIA widget, a custom field): what it holds after a set is
   * taken to be the value asked for, not read back at once.
   */
  readonly follows?: boolean
  read(): AssistValue | null
  write(value: AssistValue): void | AssistRefusal
}

const CANDIDATES = 'input, select, textarea, [role="searchbox"], [role="combobox"], [role="switch"], [role="checkbox"], [role="radiogroup"], [role="slider"]'
const TEXT_TYPES: Record<string, AssistFormat | null> = {
  '': null, text: null, search: null, email: 'email', url: 'url', tel: 'tel', date: 'date', time: 'time',
  'datetime-local': 'datetime-local', month: 'month', week: 'week', color: 'color',
}
/** Formats a browser sanitises: a value it doesn't take comes back changed, so a set is checked by reading it back. */
const SANITISED = new Set<AssistFormat>(['date', 'time', 'datetime-local', 'month', 'week', 'color'])
const NOT_FIELDS = new Set(['file', 'submit', 'reset', 'button', 'image'])
const SECRET_AUTOCOMPLETE = /^(cc-.*|one-time-code|current-password|new-password)$/

/** Whether `el` is in an app's no-go zone, or is a secret: never listed, never set, whatever else it says. */
const isExcluded = (el: Element): boolean => {
  // As a word, so `" off "` is off here as on the root.
  if (el.closest('[data-assist~="off" i]')) return true
  if (el.localName === 'input') {
    const type = (el.getAttribute('type') ?? '').toLowerCase()
    if (type === 'password' || type === 'hidden') return true
  }
  const tokens = (el.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/)
  return tokens.some(token => SECRET_AUTOCOMPLETE.test(token))
}

const isDisabled = (el: Element): boolean =>
  el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true' || el.getAttribute('aria-readonly') === 'true' ||
  ((el.localName === 'input' || el.localName === 'textarea') && (el as HTMLInputElement).readOnly)

/** The modal dialog open on top, if any; null too where a browser can't say (`:modal` unknown). */
const topModal = (doc: Document): Element | null => {
  try {
    return [...doc.querySelectorAll('dialog:modal')].at(-1) ?? null
  } catch {
    return null
  }
}

/** Whether `el` is drawn: not hidden, inert or aria-hidden, not `display: none` or `visibility: hidden`, and of some size. */
const isShown = (el: Element): boolean => {
  if (el.closest('[hidden], [inert], [aria-hidden="true"]')) return false
  // A modal dialog open makes the rest of the page inert without the attribute: only what is in it can be reached.
  const modal = topModal(el.ownerDocument)
  if (modal && !modal.contains(el)) return false
  const check = (el as Element & { checkVisibility?: (o: object) => boolean }).checkVisibility
  if (typeof check === 'function') {
    if (!check.call(el, { visibilityProperty: true })) return false
  } else {
    const view = el.ownerDocument.defaultView
    if (view && view.getComputedStyle(el).visibility === 'hidden') return false
    for (let at: Element | null = el; at; at = at.parentElement) if (view?.getComputedStyle(at).display === 'none') return false
  }
  const box = el.getBoundingClientRect()
  return box.width > 0 && box.height > 0
}

// eslint-disable-next-line no-control-regex
const NOT_PLAIN = /[\u0000-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g
/** One line of plain text, at most `max` characters. */
const clean = (text: string, max = MAX_ASSIST_NAME): string => text.replace(NOT_PLAIN, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim()

/** The text inside `node` a label reads as: its words and images' alt, never a control's contents or what is hidden. */
const textOf = (node: Node): string => {
  if (node.nodeType === 3) return node.textContent ?? ''
  if (node.nodeType !== 1) return ''
  const el = node as Element
  // An output shows a value (a slider's, say): in a name, it would carry what the field holds.
  if (el.matches('input, select, textarea, output, script, style, template, [hidden], [aria-hidden="true"]')) return ''
  if (el.localName === 'img') return ` ${el.getAttribute('alt') ?? ''} `
  // Block-ish children run together otherwise: "Name<div>Help</div>" reads "Name Help", not "NameHelp".
  return [...el.childNodes].map(child => ` ${textOf(child)} `).join('')
}

/**
 * `el`'s accessible name, as the assistant reads it: `data-assist-name`, else aria-labelledby, aria-label, its labels,
 * its legend, its own words for an ARIA radio or switch drawn as a button (`fromContent`), title.
 */
const nameOf = (el: Element, fromContent = false): string => {
  const own = clean(el.getAttribute('data-assist-name') ?? '')
  if (own) return own
  const doc = el.ownerDocument
  const by = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean).map(id => doc.getElementById(id))
  const labelled = clean(by.map(node => (node ? textOf(node) : '')).join(' '))
  if (labelled) return labelled
  const aria = clean(el.getAttribute('aria-label') ?? '')
  if (aria) return aria
  const labels = (el as HTMLInputElement).labels
  const labelText = clean(labels ? [...labels].map(textOf).join(' ') : '')
  if (labelText) return labelText
  const legend = el.localName === 'fieldset' ? el.querySelector(':scope > legend') : null
  const legendText = clean(legend ? textOf(legend) : '')
  return legendText || (fromContent ? clean(textOf(el)) : '') || clean(el.getAttribute('title') ?? '')
}

/** The native setter of `prop`, past any the instance has of its own (React's value tracker): a set it sees as an edit. */
const setNative = (el: Element, prop: 'value' | 'selected', value: unknown) => {
  for (let proto = Object.getPrototypeOf(el); proto; proto = Object.getPrototypeOf(proto)) {
    const setter = Object.getOwnPropertyDescriptor(proto, prop)?.set
    if (setter) return setter.call(el, value)
  }
}

/** Says a value changed, as typing does: `input`, then `change`, both bubbling. */
const announce = (el: Element) => {
  const view = el.ownerDocument.defaultView
  const Input = view?.InputEvent ?? view?.Event ?? Event
  el.dispatchEvent(new Input('input', { bubbles: true, composed: true, ...(Input !== Event ? { inputType: 'insertReplacementText' } : {}) }))
  el.dispatchEvent(new (view?.Event ?? Event)('change', { bubbles: true }))
}

/**
 * Clicks `el` as a person's click turns it, but never submits its form: an ARIA switch or radio drawn as a button
 * with no type is a submit button (and one typed `reset` would clear the form), and a set fills, it never presses.
 * The app's own click handlers still run.
 */
const turn = (el: HTMLElement) => {
  const view = el.ownerDocument.defaultView
  const block = (event: Event) => {
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  view?.addEventListener('submit', block, true)
  view?.addEventListener('reset', block, true)
  try {
    el.click()
  } finally {
    view?.removeEventListener('submit', block, true)
    view?.removeEventListener('reset', block, true)
  }
}

/** A number the control has in `attr`, or undefined. */
const numberAttr = (el: Element, attr: string): number | undefined => {
  const raw = el.getAttribute(attr)
  const n = raw === null || raw.trim() === '' ? NaN : Number(raw)
  return Number.isFinite(n) ? n : undefined
}

const shares = (el: Element | null) => el?.hasAttribute('data-assist-value') ?? false

/** A text, number or range input, or a text area. */
function textControl(el: HTMLInputElement | HTMLTextAreaElement, kind: AssistKind, format: AssistFormat | null): Control {
  const numeric = kind === 'number' || kind === 'range'
  const min = numeric ? numberAttr(el, 'min') : undefined
  const max = numeric ? numberAttr(el, 'max') : undefined
  // A range with no bounds of its own is 0 to 100, as the browser draws it.
  return {
    key: el, kind, el, excluded: isExcluded(el), disabled: isDisabled(el), shown: isShown(el), name: nameOf(el), shares: shares(el),
    ...(format ? { format } : {}),
    ...(numeric ? { min: min ?? (kind === 'range' ? 0 : undefined), max: max ?? (kind === 'range' ? 100 : undefined), step: numberAttr(el, 'step') } : {}),
    // An empty number reads '', not null, so a set into it can be undone like any other: else set then undo would
    // tell the host whether it held a number. Only undo writes '' back; a set must be a number.
    read: () => (numeric ? (el.value === '' || !Number.isFinite(Number(el.value)) ? '' : Number(el.value)) : el.value),
    write(value) {
      const text = numeric ? String(value) : (value as string)
      if (!numeric && el.maxLength >= 0 && text.length > el.maxLength) return 'too long'
      const before = el.value
      setNative(el, 'value', text)
      // A date, time or number the browser doesn't take comes back empty, a colour black: put the old one back. One it
      // takes may come back in its own form (a date and time loses `:00` seconds), so only empty, or a colour changed, refuses.
      const sanitised = (format && SANITISED.has(format)) || numeric
      const taken = format === 'color' ? el.value.toLowerCase() === text.toLowerCase() : text === '' || (el.value !== '' && Number.isFinite(numeric ? Number(el.value) : 0))
      if (sanitised && !taken) {
        setNative(el, 'value', before)
        return 'not a valid value'
      }
      announce(el)
    },
  }
}

/** A native select, one choice or several. */
function selectControl(el: HTMLSelectElement): Control {
  // What a person can choose: a disabled or hidden option stays as it is, chosen or not.
  const enabled = (o: HTMLOptionElement) => !o.disabled && !(o.parentElement as HTMLOptGroupElement | null)?.disabled && !o.hidden
  const options = () =>
    [...el.options]
      .filter(enabled)
      .map(o => ({ value: o.value, label: clean(o.label || o.text) || clean(o.value), selected: o.selected, pick: () => {} }))
  return {
    key: el, kind: 'choice', el, excluded: isExcluded(el), disabled: isDisabled(el), shown: isShown(el), name: nameOf(el), shares: shares(el),
    options, multiple: el.multiple,
    read: () => (el.multiple ? [...el.selectedOptions].map(o => o.value) : el.selectedIndex < 0 ? null : el.value),
    write(value) {
      if (el.multiple) {
        const wanted = new Set(value as readonly string[])
        for (const o of el.options) if (enabled(o)) setNative(o, 'selected', wanted.has(o.value))
      } else {
        // The first enabled option of that value: setting the select's value would choose the first of any, disabled too.
        // Undo may put back a disabled one the person had chosen, by value.
        const option = [...el.options].find(o => enabled(o) && o.value === value)
        if (option) setNative(option, 'selected', true)
        else setNative(el, 'value', value)
      }
      announce(el)
    },
  }
}

/** A checkbox, native or an ARIA switch or checkbox: its own click turns it, as a person's does. */
function toggleControl(el: HTMLElement): Control {
  const native = el.localName === 'input'
  const on = () => (native ? (el as HTMLInputElement).checked : el.getAttribute('aria-checked') === 'true')
  return {
    key: el, kind: 'toggle', el, excluded: isExcluded(el), disabled: isDisabled(el), shown: isShown(el), name: nameOf(el, !native), shares: shares(el), follows: !native,
    read: () => (!native && el.getAttribute('aria-checked') === 'mixed' ? null : on()),
    write(value) {
      if (on() !== value) turn(el)
    },
  }
}

/** A group of radios, native ones or ARIA's: named by its container, set by clicking the option chosen. */
function radioControl(key: Element, container: Element | null, radios: readonly HTMLElement[]): Control {
  const native = radios[0]?.localName === 'input'
  const checked = (r: HTMLElement) => (native ? (r as HTMLInputElement).checked : r.getAttribute('aria-checked') === 'true')
  const valueOf = (r: HTMLElement) => (native ? (r as HTMLInputElement).value : r.getAttribute('data-value') ?? nameOf(r, true))
  const options = () =>
    radios
      .filter(r => !isDisabled(r))
      .map(r => ({ value: valueOf(r), label: nameOf(r, !native) || clean(valueOf(r)), selected: checked(r), pick: () => turn(r) }))
  const where = container ?? radios[0] ?? null
  return {
    key, kind: 'choice', el: where,
    excluded: (container !== null && isExcluded(container)) || radios.some(isExcluded),
    disabled: (container !== null && isDisabled(container)) || radios.every(isDisabled),
    shown: container ? isShown(container) : radios.some(isShown),
    name: container ? nameOf(container) : '',
    shares: shares(container) || radios.some(shares),
    follows: !native,
    options,
    read: () => {
      const on = radios.find(checked)
      return on ? valueOf(on) : null
    },
    write(value) {
      const option = options().find(o => o.value === value)
      if (option && !option.selected) option.pick()
    },
  }
}

/** Every control in `doc` that could be a field, labelled or not, excluded or not; each radio group once. */
function controlsOf(doc: Document): Control[] {
  const found: Control[] = []
  const groups = new Map<object, Map<string, HTMLInputElement[]>>()
  const seen = new Set<Element>()
  for (const el of doc.querySelectorAll<HTMLElement>(CANDIDATES)) {
    if (seen.has(el)) continue
    const role = el.getAttribute('role')
    if (el.localName === 'input') {
      const input = el as HTMLInputElement
      const type = (el.getAttribute('type') ?? '').toLowerCase()
      if (type === 'radio') {
        // A radio in an ARIA radio group is its group's; one in none is grouped by its form (or the document) and name.
        if (el.closest('[role="radiogroup"]') || !input.name) continue
        const owner = input.form ?? doc
        const names = groups.get(owner) ?? new Map<string, HTMLInputElement[]>()
        groups.set(owner, names)
        const members = names.get(input.name) ?? []
        names.set(input.name, members)
        members.push(input)
        continue
      }
      if (type === 'checkbox') found.push(toggleControl(el))
      else if (type === 'number') found.push(textControl(input, 'number', null))
      else if (type === 'range') found.push(textControl(input, 'range', null))
      // File pickers and buttons are not fields: nothing a person types or chooses among. Any other type is text, as
      // the browser takes it; a password or hidden one is found, to be left out as excluded.
      else if (!NOT_FIELDS.has(type)) {
        const search = type === 'search' || role === 'searchbox' || el.classList.contains('desk-search-field')
        found.push(textControl(input, search ? 'search' : 'text', TEXT_TYPES[type] ?? null))
      }
      continue
    }
    if (el.localName === 'textarea') {
      found.push(textControl(el as HTMLTextAreaElement, role === 'searchbox' ? 'search' : 'text', 'multiline'))
      continue
    }
    if (el.localName === 'select') {
      found.push(selectControl(el as HTMLSelectElement))
      continue
    }
    if (role === 'radiogroup') {
      const nativeRadios = [...el.querySelectorAll<HTMLInputElement>('input[type="radio" i]')].filter(r => r.closest('[role="radiogroup"]') === el)
      const radios = nativeRadios.length > 0 ? nativeRadios : [...el.querySelectorAll<HTMLElement>('[role="radio"]')].filter(r => r.closest('[role="radiogroup"]') === el)
      if (radios.length > 0) found.push(radioControl(el, el, radios))
      continue
    }
    // An ARIA switch or checkbox drawn by the app (Desk's Toggle) turns with its own click. A searchbox, combobox or
    // slider that isn't a form control has no value Desk can set: the app registers it (`registerAssistField`).
    if (role === 'switch' || role === 'checkbox') found.push(toggleControl(el))
  }
  for (const members of [...groups.values()].flatMap(names => [...names.values()])) {
    // Named by the fieldset that holds them all, as Desk's RadioGroup and ChoiceGroup do; and only them, else two
    // groups in one fieldset would share its name and its id.
    const fieldset = members[0]?.closest('fieldset')
    const alone = (f: Element) =>
      [...f.querySelectorAll<HTMLInputElement>('input[type="radio" i]')].every(r => members.includes(r) || !r.name || r.closest('[role="radiogroup"]'))
    const container = fieldset && members.every(m => fieldset.contains(m)) && alone(fieldset) ? fieldset : null
    found.push(radioControl(container ?? members[0]!, container, members))
  }
  for (const spec of registered) found.push(customControl(spec))
  // In the order the page reads: a radio group where its container (or first radio) is; custom fields drawn nowhere last.
  const FOLLOWING = 4
  return found.sort((a, b) => (!a.el || !b.el ? Number(!a.el) - Number(!b.el) : a.el === b.el ? 0 : a.el.compareDocumentPosition(b.el) & FOLLOWING ? -1 : 1))
}

/** A field an app registered for its own widget. */
function customControl(spec: AssistFieldSpec): Control {
  const el = spec.element ?? null
  // A widget's own code that throws costs it alone, not every field the app lists: taken as disabled, or holding nothing.
  const attempt = <T>(run: () => T, failed: T): T => {
    try {
      return run()
    } catch {
      return failed
    }
  }
  return {
    // Keyed on where it is drawn, so a widget that registers again as it changes keeps its id.
    key: el ?? spec, kind: spec.kind, el,
    excluded: el !== null && isExcluded(el),
    disabled: attempt(() => spec.disabled?.() ?? false, true),
    shown: el === null || isShown(el),
    name: clean(el?.getAttribute('data-assist-name') ?? '') || clean(spec.name),
    shares: spec.shareValue === true,
    follows: true,
    ...(spec.format ? { format: spec.format } : {}),
    ...(spec.options ? { options: () => spec.options!.map(o => ({ value: o.value, label: clean(o.label) || clean(o.value), selected: false, pick: () => {} })) } : {}),
    ...(spec.multiple ? { multiple: true } : {}),
    ...(spec.min !== undefined ? { min: spec.min } : {}),
    ...(spec.max !== undefined ? { max: spec.max } : {}),
    ...(spec.step !== undefined ? { step: spec.step } : {}),
    read: () => attempt(() => spec.get?.() ?? null, null),
    // Only a refusal refuses: what else a widget's set returns (a promise, a framework's own return) is done, and
    // text that isn't a refusal is `failed`, else the answer would carry it, or fail to cross, and the host wait.
    write(value) {
      const said: unknown = spec.set(value)
      return typeof said !== 'string' ? undefined : ASSIST_REFUSALS.includes(said as AssistRefusal) ? (said as AssistRefusal) : 'failed'
    },
  }
}

/*
 * THE FIELDS, AND WHICH CONTROL EACH ID NAMES.
 */

/** Each control's id, for as long as it lives; and which control each id names now. */
const ids = new WeakMap<object, string>()
const byId = new Map<string, WeakRef<object>>()
let nextId = 1
const idOf = (key: object): string => {
  let id = ids.get(key)
  if (!id) {
    id = `f${nextId++}`
    ids.set(key, id)
    byId.set(id, new WeakRef(key))
  }
  return id
}
const keyOf = (id: string): object | undefined => byId.get(id)?.deref()
/** Forgets the ids of controls that have gone. */
const prune = () => {
  for (const [id, ref] of byId) if (!ref.deref()) byId.delete(id)
}

/** The custom fields registered now. */
const registered = new Set<AssistFieldSpec>()
/** Who to tell when they change: the watchers. */
const registryChanged = new Set<() => void>()

/**
 * Registers a field for a widget of the app's own that isn't a form control: the assistant lists it and may set it
 * as any field. Returns an unregister.
 */
export function registerAssistField(spec: AssistFieldSpec): () => void {
  registered.add(spec)
  registryChanged.forEach(tell => tell())
  return () => {
    if (registered.delete(spec)) registryChanged.forEach(tell => tell())
  }
}

/** Whether the whole app is off: `data-assist="off"` on its root, as a word as `isExcluded` reads it, else a custom field drawn nowhere would still be listed. */
const isOff = (doc: Document) => doc.documentElement?.matches('[data-assist~="off" i]') ?? false

/** The field a listable control is, without its id; null for a control that isn't listed. */
function describe(control: Control): Omit<AssistField, 'id'> | null {
  if (control.excluded || control.disabled || !control.shown || !control.name) return null
  // An option with no words to it can't be named to the assistant: it can still be set, by its value.
  const all = control.options?.().filter(o => o.label)
  const held = control.shares ? control.read() : null
  // An empty number holds no number: it shares nothing.
  const value = held === '' && (control.kind === 'number' || control.kind === 'range') ? null : held
  return {
    name: control.name,
    kind: control.kind,
    ...(control.format ? { format: control.format } : {}),
    ...(all ? { options: all.slice(0, MAX_ASSIST_OPTIONS).map(({ value, label }) => ({ value: value.slice(0, MAX_ASSIST_VALUE), label })) } : {}),
    ...(all && all.length > MAX_ASSIST_OPTIONS ? { more: true as const } : {}),
    ...(control.multiple ? { multiple: true as const } : {}),
    ...(control.min !== undefined ? { min: control.min } : {}),
    ...(control.max !== undefined ? { max: control.max } : {}),
    ...(control.step !== undefined ? { step: control.step } : {}),
    ...(value !== null && isAssistValue(value) ? { value } : {}),
  }
}

/** The app's fields, as `AssistList` gives them, and the unlabelled controls themselves, for a page that shows them. */
export interface AssistReading {
  readonly fields: readonly AssistField[]
  readonly unlabelled: readonly Element[]
  readonly off: boolean
}

/**
 * The fields the assistant sees in `doc`, and the controls it leaves out for having no name: a development page can
 * list those as an accessibility check. Values only of the fields that share them. Nothing at all while the app is off.
 */
export function readAssistFields(doc: Document = document): AssistReading {
  if (isOff(doc)) return { fields: [], unlabelled: [], off: true }
  prune()
  const fields: AssistField[] = []
  const unlabelled: Element[] = []
  for (const control of controlsOf(doc)) {
    if (!control.excluded && !control.disabled && control.shown && !control.name && control.el) unlabelled.push(control.el)
    const field = describe(control)
    if (field && fields.length < MAX_ASSIST_FIELDS) fields.push({ id: idOf(control.key), ...field })
  }
  return { fields, unlabelled, off: false }
}

/** The fields as the app answers its host: the unlabelled counted, not named. */
export function assistList(doc: Document = document): AssistList {
  const { fields, unlabelled, off } = readAssistFields(doc)
  return off ? { fields, unlabelled: 0, off: true } : { fields, unlabelled: unlabelled.length }
}

/** The control id names now, found afresh, with why it can't be set, if it can't. */
function find(doc: Document, id: string): { control: Control } | { refusal: AssistRefusal } {
  if (isOff(doc)) return { refusal: 'off' }
  const key = keyOf(id)
  const control = key ? controlsOf(doc).find(c => c.key === key) : undefined
  if (!control) return { refusal: 'no such field' }
  if (control.excluded) return { refusal: 'excluded' }
  if (control.disabled) return { refusal: 'disabled' }
  if (!control.shown) return { refusal: 'hidden' }
  if (!control.name) return { refusal: 'unlabelled' }
  return { control }
}

/** Why `value` doesn't fit `control`, or null when it does. */
function misfit(control: Control, value: AssistValue): AssistRefusal | null {
  switch (control.kind) {
    case 'text':
    case 'search':
      return typeof value !== 'string' ? 'not a valid value' : value.length > MAX_ASSIST_VALUE ? 'too long' : null
    case 'number':
    case 'range':
      if (typeof value !== 'number' || !Number.isFinite(value)) return 'not a valid value'
      return (control.min !== undefined && value < control.min) || (control.max !== undefined && value > control.max) ? 'out of range' : null
    case 'toggle':
      return typeof value === 'boolean' ? null : 'not a valid value'
    case 'choice': {
      const values = new Set((control.options?.() ?? []).map(o => o.value))
      if (control.multiple) return Array.isArray(value) ? (value.every(v => values.has(v)) ? null : 'not an option') : 'not a valid value'
      return typeof value !== 'string' ? 'not a valid value' : values.has(value) ? null : 'not an option'
    }
  }
}

/** Per control, the last set's value before and after, so `undoAssistField` can put it back. */
const undos = new WeakMap<object, { readonly before: AssistValue; readonly after: AssistValue }>()
const same = (a: AssistValue | null, b: AssistValue | null) => JSON.stringify(a) === JSON.stringify(b)

/** Highlights `el` for `ASSIST_HIGHLIGHT_MS`, starting afresh if it already is. */
const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>()
function highlight(el: Element | null) {
  if (!el) return
  clearTimeout(timers.get(el))
  el.removeAttribute(ASSIST_HIGHLIGHT)
  // Read between, so the animation starts again rather than carrying on.
  void (el as HTMLElement).offsetWidth
  el.setAttribute(ASSIST_HIGHLIGHT, '')
  timers.set(el, setTimeout(() => el.removeAttribute(ASSIST_HIGHLIGHT), ASSIST_HIGHLIGHT_MS))
}

/** Writes `value` into `control`, highlighted; a refusal when the control refused it. */
function write(control: Control, value: AssistValue): AssistRefusal | null {
  const refused = control.write(value)
  if (refused) return refused
  highlight(control.el)
  return null
}

/**
 * Sets field `id` to `value`, as a person would, leaving focus where it is: refused, with why, for an id that names
 * no listed field now, an excluded, disabled or hidden one, or a value it doesn't take. A choice's value must be one
 * of its enabled options; a number's within its bounds. Undoable with `undoAssistField` until the field changes again.
 */
export function setAssistField(id: string, value: AssistValue, doc: Document = document): AssistRefusal | null {
  const found = find(doc, id)
  if ('refusal' in found) return found.refusal
  const { control } = found
  const wrong = misfit(control, value)
  if (wrong) return wrong
  const before = control.read()
  const refused = write(control, value)
  if (refused) return refused
  // A value that had none before (no radio chosen) can't be put back: there is nothing to undo then. A set that
  // changed nothing is undone alike, or set then undo would tell the host whether the field already held the value.
  const after = control.follows ? value : control.read()
  if (before !== null && after !== null) undos.set(control.key, { before, after })
  else undos.delete(control.key)
  return null
}

/** Puts back what field `id` held before the assistant's last set, unless it has changed since. */
export function undoAssistField(id: string, doc: Document = document): AssistRefusal | null {
  const found = find(doc, id)
  if ('refusal' in found) return found.refusal
  const { control } = found
  const last = undos.get(control.key)
  if (!last) return 'nothing to undo'
  if (!same(control.read(), last.after)) return 'changed since'
  undos.delete(control.key)
  return write(control, last.before)
}

/**
 * Calls `changed` when the fields `doc` lists change: a control comes or goes, is renamed, hidden or turned off, or a
 * shared value changes. Settles for `ASSIST_SETTLE_MS` first, so a burst of changes is one call. Returns a stop.
 */
export function watchAssistFields(doc: Document, changed: () => void): () => void {
  const signature = () => JSON.stringify(assistList(doc))
  let last = signature()
  let timer: ReturnType<typeof setTimeout> | undefined
  const settle = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      const now = signature()
      if (now === last) return
      last = now
      changed()
    }, ASSIST_SETTLE_MS)
  }
  const View = doc.defaultView
  const observer = View?.MutationObserver ? new View.MutationObserver(settle) : null
  observer?.observe(doc.documentElement, { subtree: true, childList: true, attributes: true, characterData: true })
  doc.addEventListener('input', settle, true)
  doc.addEventListener('change', settle, true)
  registryChanged.add(settle)
  return () => {
    clearTimeout(timer)
    observer?.disconnect()
    doc.removeEventListener('input', settle, true)
    doc.removeEventListener('change', settle, true)
    registryChanged.delete(settle)
  }
}
