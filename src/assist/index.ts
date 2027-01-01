import { ASSIST_HIGHLIGHT, ASSIST_HIGHLIGHT_MS, ASSIST_QUERIES_IN_FLIGHT, ASSIST_SETTLE_MS, assistRegistry, cleanAssistLine, isAssistValue, MAX_ASSIST_FIELDS, MAX_ASSIST_OPTIONS, MAX_ASSIST_VALUE } from '../core/assist.js'
import type { AssistField, AssistFieldSpec, AssistFormat, AssistKind, AssistList, AssistOption, AssistRefusal, AssistValue } from '../core/assist.js'
import { assistTouched } from '../core/assistSign.js'
import { DESK_PROTOCOL } from '../core/hosted.js'
import { ASSIST_FORMATS, ASSIST_KINDS, fitsAssistKind } from './kinds.js'
import type { AppToHost, HostToApp } from '../core/hosted.js'
import { listAssistQueries, runAssistQuery } from './query.js'

export { ASSIST_FORMATS, ASSIST_KINDS, fitsAssistKind } from './kinds.js'
export { checkAssistArgs, checkAssistParam, checkAssistQueryInfo, normalizeAssistParam, parseAssistDuration } from './params.js'
export type { AssistArgsRefusal } from './params.js'
export { fitAssistResult, listAssistQueries, runAssistQuery } from './query.js'
export type { AssistQueryAnswer } from './query.js'

/*
 * ASSISTANT FIELDS: READING AND SETTING A PAGE (`@liberation-data/desk/assist`: the heavy half of core/assist.ts,
 * which a hosted app loads the first time its host's assistant asks).
 *
 * One pipeline, and a table of shapes. A shape knows one kind of control: how to find it, describe it, read it and
 * write it. Only the pipeline calls a shape, and every way in goes through the same steps:
 *
 * - list:  gate → describe, each control on its own, so one that throws costs it alone;
 * - set:   find → gate → check the value against what the field says it takes → plan (resolve the target, writing
 *          nothing) → keep what it held, for an undoable shape → apply, with the form's submit and reset blocked →
 *          highlight;
 * - undo:  find → gate → is the assistant's last set to this same field? → does it still hold what that set left?
 *          → restore; else 'nothing to undo' or 'changed since'.
 *
 * Answers are truthful and generic: done, a refusal, or 'failed' when a widget's own code threw, never its words.
 *
 * The gate alone decides what is excluded, disabled, hidden or unlabelled; the pipeline alone adds a field's name and
 * the value it shares. A shape writes only through three primitives: `setValue` (the native setter, then `input` and
 * `change`), `setSelected` (one option of a select) and `toggleNative` (a click on a native checkbox or radio).
 *
 * Desk never reads a value into a listing or an answer (but the values an app shares): the listing reflects which
 * controls are on screen. A name never reads text under a value-bearing element (a control, an output, an editor, a
 * registered widget, an off region), whichever way it is reached.
 */

/** A `data-assist="off"` region, the root's included: the word `off` among the attribute's, in any case. */
const OFF = '[data-assist~="off" i]'

/** What a field's shape says of it: all but its id, name, shared value and undo, which the pipeline adds. */
interface Described {
  readonly kind: AssistKind
  readonly format?: AssistFormat
  /** Every option it takes, not yet bounded for the list. */
  readonly options?: readonly AssistOption[]
  readonly multiple?: true
  readonly min?: number
  readonly max?: number
  readonly step?: number
}

/** A control found in the page. */
interface Control {
  readonly shape: Shape
  /** What its id is kept for: the control's element, a radio group's first radio. */
  readonly key: object
  /** Where its name, `data-assist-*` and visibility are read, and what a set highlights: the control, or a group's container. */
  readonly el: Element
  /** What the gate reads beside `el`: the control itself, or a group's members. */
  readonly members: readonly Element[]
  /** A custom field's spec. */
  readonly spec?: AssistFieldSpec
  /** What its name and its options' names are read against: built once per read. */
  readonly ctx: NameContext
}

/** What names are read against: the registered fields' elements, whose own words may show what they hold. */
interface NameContext {
  readonly registered: ReadonlySet<Element>
}

/**
 * One kind of control. `plan` writes nothing: it resolves what a set writes (the option to choose, the text) or says
 * why not. `snapshot` and `restore` exist for an undoable shape.
 */
interface Shape {
  /** Its identity in an undo's signature. */
  readonly id: string
  describe(c: Control): Described
  share(c: Control): AssistValue | null
  plan(c: Control, value: AssistValue): AssistRefusal | { readonly target: unknown }
  apply(c: Control, target: unknown): void
  undoable(c: Control): boolean
  snapshot?(c: Control): unknown
  restore?(c: Control, held: unknown): void
}

/*
 * THE GATE.
 */

const SECRET_AUTOCOMPLETE = /^(cc-.*|one-time-code|current-password|new-password)$/

/** Whether `el` is a secret: a password, or a secret `autocomplete`. */
const isSecret = (el: Element): boolean =>
  (el.localName === 'input' && (el as HTMLInputElement).type === 'password') ||
  (el.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/).some(token => SECRET_AUTOCOMPLETE.test(token))

/** Whether `el` is in an app's no-go zone, hidden form data, or a secret: never listed, never set, whatever else it says. */
const isExcluded = (el: Element): boolean =>
  el.closest(OFF) !== null || (el.localName === 'input' && (el as HTMLInputElement).type === 'hidden') || isSecret(el)

/** An ARIA state set true: compared as a browser does, in any case. */
const ariaTrue = (el: Element, attr: string) => el.getAttribute(attr)?.trim().toLowerCase() === 'true'

/**
 * Whether `el` can't be used: disabled (a disabled fieldset's too, which `:disabled` says only of form controls, so a
 * registered widget's element is checked against its fieldsets itself), read-only, or so in ARIA.
 */
const isDisabled = (el: Element): boolean => {
  if (el.matches(':disabled') || ariaTrue(el, 'aria-disabled') || ariaTrue(el, 'aria-readonly')) return true
  if ((el.localName === 'input' || el.localName === 'textarea') && (el as HTMLInputElement).readOnly) return true
  // What is in a disabled fieldset is disabled, but for its first legend's contents.
  for (let at = el.parentElement?.closest('fieldset'); at; at = at.parentElement?.closest('fieldset')) {
    if (at.hasAttribute('disabled') && !at.querySelector(':scope > legend')?.contains(el)) return true
  }
  return false
}

/**
 * The modal dialog open on top, if any: null for none, or where a browser can't say (`:modal` unknown). With several
 * open, which is on top is the order they opened in, which the page doesn't say: then nothing can be reached.
 */
const topModal = (doc: Document): Element | null | 'unknown' => {
  try {
    const open = [...doc.querySelectorAll('dialog:modal')]
    return open.length > 1 ? 'unknown' : (open[0] ?? null)
  } catch {
    return null
  }
}

/** Whether `el` is drawn: not hidden, inert or aria-hidden, not `display: none` or `visibility: hidden`, of some size, and not behind a modal dialog. */
const isShown = (el: Element): boolean => {
  for (let at: Element | null = el; at; at = at.parentElement) if (at.hasAttribute('hidden') || at.hasAttribute('inert') || ariaTrue(at, 'aria-hidden')) return false
  // A modal dialog open makes the rest of the page inert without the attribute: only what is in it can be reached.
  const modal = topModal(el.ownerDocument)
  if (modal === 'unknown' || (modal && !modal.contains(el))) return false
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

/** One line of plain text, at most `max` characters (core/assist.ts). */
const clean = cleanAssistLine

/**
 * What shows a value: a control, an output or meter, an editable region, an ARIA widget that holds one. A name never
 * reads text under one, nor under a registered field's element.
 */
const VALUE_BEARING = 'input, select, textarea, output, meter, progress, [aria-valuetext], [aria-valuenow], [contenteditable]:not([contenteditable="false" i])'
/** ARIA roles that hold a value or a state (checked, selected) their words may show. */
const VALUE_ROLES = new Set([
  'textbox', 'searchbox', 'combobox', 'listbox', 'slider', 'spinbutton', 'progressbar', 'meter', 'scrollbar',
  'switch', 'checkbox', 'radio', 'menuitemcheckbox', 'menuitemradio', 'option', 'treeitem', 'tab', 'gridcell',
])
/** Whether any role `el` gives, in any case, holds a value: a browser takes the first it knows, which may be any. */
const valueRole = (el: Element) => (el.getAttribute('role') ?? '').toLowerCase().split(/\s+/).some(role => VALUE_ROLES.has(role))
/** What isn't text a person reads. */
const NOT_TEXT = 'script, style, template, [hidden]'

/** What a name never reads: what shows a value, a registered widget, and an app's `data-assist="off"` region. */
const bearsValue = (el: Element, ctx: NameContext) => el.matches(VALUE_BEARING) || valueRole(el) || ctx.registered.has(el) || el.matches(OFF)

/** The words inside `node`: images' alt too; never what is value-bearing, hidden or not text. */
const wordsOf = (node: Node, ctx: NameContext): string => {
  if (node.nodeType === 3) return node.textContent ?? ''
  if (node.nodeType !== 1) return ''
  const el = node as Element
  if (bearsValue(el, ctx) || el.matches(NOT_TEXT) || ariaTrue(el, 'aria-hidden')) return ''
  if (el.localName === 'img') return ` ${el.getAttribute('alt') ?? ''} `
  // Block-ish children run together otherwise: "Name<div>Help</div>" reads "Name Help", not "NameHelp".
  return [...el.childNodes].map(child => ` ${wordsOf(child, ctx)} `).join('')
}

/**
 * The text a name reads from `root` (a label, a legend, an aria-labelledby target): nothing when it, or anything
 * around it, is value-bearing (an id inside a pop-up button's value, a span in an output), else its words.
 */
const sourceText = (root: Element, ctx: NameContext): string => {
  for (let at: Element | null = root; at; at = at.parentElement) if (bearsValue(at, ctx)) return ''
  return wordsOf(root, ctx)
}

/** `el`'s accessible name, as the assistant reads it: `data-assist-name`, else aria-labelledby, aria-label, its labels, its legend, title. */
const nameOf = (el: Element, ctx: NameContext): string => {
  const own = clean(el.getAttribute('data-assist-name') ?? '')
  if (own) return own
  const doc = el.ownerDocument
  const by = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean).map(id => doc.getElementById(id))
  const labelled = clean(by.map(node => (node ? sourceText(node, ctx) : '')).join(' '))
  if (labelled) return labelled
  const aria = clean(el.getAttribute('aria-label') ?? '')
  if (aria) return aria
  const labels = (el as HTMLInputElement).labels
  const labelText = clean(labels ? [...labels].map(label => sourceText(label, ctx)).join(' ') : '')
  if (labelText) return labelText
  const legend = el.localName === 'fieldset' ? el.querySelector(':scope > legend') : null
  return clean(legend ? sourceText(legend, ctx) : '') || clean(el.getAttribute('title') ?? '')
}

/** A widget's own code that throws costs it alone: `failed` is what it is taken as instead. */
const attempt = <T>(run: () => T, failed: T): T => {
  try {
    return run()
  } catch {
    return failed
  }
}

/** Why `c` can't be listed or set, or its name when it can. */
function gate(c: Control): { readonly name: string } | { readonly refusal: 'excluded' | 'disabled' | 'hidden' | 'unlabelled' } {
  const container = c.members.includes(c.el) ? null : c.el
  // A registered widget's element is excluded too when it holds a secret control (a design system's field wrapping a
  // password) or an off region, whatever it registered as; a hidden input it carries for its form (a switch's, a
  // listbox's) is no secret.
  const holdsSecret = c.spec && (c.el.querySelector(OFF) !== null || [...c.el.querySelectorAll('input, [autocomplete]')].some(isSecret))
  if (holdsSecret || isExcluded(c.el) || c.members.some(isExcluded)) return { refusal: 'excluded' }
  // A group is disabled when its container is, or every member; a custom field when its element or its app says so.
  if ((container && isDisabled(container)) || c.members.every(isDisabled) || (c.spec?.disabled && attempt(c.spec.disabled, true))) return { refusal: 'disabled' }
  if ((container && !isShown(container)) || !c.members.some(isShown)) return { refusal: 'hidden' }
  // A registered field that names itself is named only so: its element's own name may carry what it holds (a pop-up
  // button's shows its choice), so an empty name is unlabelled, never the element's.
  const named = c.spec && typeof c.spec.name === 'string' ? clean(c.el.getAttribute('data-assist-name') ?? '') || clean(c.spec.name) : null
  const name = named ?? (c.shape === radioShape ? (container ? nameOf(container, c.ctx) : '') : nameOf(c.el, c.ctx))
  return name ? { name } : { refusal: 'unlabelled' }
}

/*
 * THE WRITE PRIMITIVES: the only ways a shape changes the page.
 */

/** The native setter of `prop`, past any the instance has of its own (React's value tracker): a set it sees as an edit. */
const setNative = (el: Element, prop: 'value' | 'selected' | 'selectedIndex', value: unknown) => {
  for (let proto = Object.getPrototypeOf(el); proto; proto = Object.getPrototypeOf(proto)) {
    const setter = Object.getOwnPropertyDescriptor(proto, prop)?.set
    if (setter) return setter.call(el, value)
  }
}

/** Says a value changed, as typing does, or an Undo: `input`, then `change`, both bubbling. */
const announce = (el: Element, inputType = 'insertReplacementText') => {
  const view = el.ownerDocument.defaultView
  const Input = view?.InputEvent ?? view?.Event ?? Event
  el.dispatchEvent(new Input('input', { bubbles: true, composed: true, ...(Input !== Event ? { inputType } : {}) }))
  el.dispatchEvent(new (view?.Event ?? Event)('change', { bubbles: true }))
}

type TextControl = HTMLInputElement | HTMLTextAreaElement

/** Writes `text` into a text, number or date field, as typing does. */
function setValue(el: TextControl, text: string, inputType?: string) {
  setNative(el, 'value', text)
  announce(el, inputType)
}

/**
 * Whether a field of `el`'s type takes `text`, asked of a detached input of the same type, never of the field itself:
 * a browser empties a value its type doesn't take (a date that isn't one), and may keep one it takes in its own form
 * (a time loses `:00` seconds), which is taken.
 */
function takes(el: TextControl, text: string): boolean {
  if (el.localName !== 'input' || text === '') return true
  const probe = el.ownerDocument.createElement('input')
  probe.type = (el as HTMLInputElement).type
  probe.value = text
  return probe.value !== ''
}

/** Chooses `option` in `select`, or none (null), as a person's choice does. */
function setSelected(select: HTMLSelectElement, option: HTMLOptionElement | null) {
  if (option) setNative(option, 'selected', true)
  else setNative(select, 'selectedIndex', -1)
  announce(select)
}

/** Clicks a native checkbox or radio, which turns it and tells the app as a person's click does. Nothing else is clicked. */
function toggleNative(el: HTMLInputElement) {
  if (el.localName === 'input' && (el.type === 'checkbox' || el.type === 'radio')) el.click()
}

/** Runs `write` with every form's submit and reset blocked: a set fills, it never presses. */
function guarded<T>(doc: Document, write: () => T): T {
  const view = doc.defaultView
  const block = (event: Event) => {
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  view?.addEventListener('submit', block, true)
  view?.addEventListener('reset', block, true)
  try {
    return write()
  } finally {
    view?.removeEventListener('submit', block, true)
    view?.removeEventListener('reset', block, true)
  }
}

/*
 * THE SHAPES.
 */

/** Input types read as text, with the format each is listed with. */
const TEXT_TYPES: Record<string, AssistFormat | null> = {
  text: null, search: null, email: 'email', url: 'url', tel: 'tel', date: 'date', time: 'time', 'datetime-local': 'datetime-local',
  // Found to be gated out, so a field that becomes one is refused as excluded.
  password: null, hidden: null,
}

/** A text field, of any format, or a text area. */
const textShape: Shape = {
  id: 'text',
  describe(c) {
    const el = c.el as TextControl
    const search = el.type === 'search' || el.getAttribute('role') === 'searchbox' || el.classList.contains('desk-search-field')
    const format = el.localName === 'textarea' ? 'multiline' : TEXT_TYPES[el.type]
    return { kind: search ? 'search' : 'text', ...(format ? { format } : {}) }
  },
  share: c => (c.el as TextControl).value,
  plan(c, value) {
    const el = c.el as TextControl
    if (el.maxLength >= 0 && (value as string).length > el.maxLength) return 'too long'
    return takes(el, value as string) ? { target: value } : 'not a valid value'
  },
  apply: (c, text) => setValue(c.el as TextControl, text as string),
  undoable: () => true,
  snapshot: c => (c.el as TextControl).value,
  // An Undo, to a field that keeps more than its words: whom they named comes back with them.
  restore: (c, held) => setValue(c.el as TextControl, held as string, 'historyUndo'),
}

/** A number or a range. Kept for undo as the raw text, so an empty one is put back empty. */
const numberShape: Shape = {
  id: 'number',
  describe(c) {
    const el = c.el as HTMLInputElement
    const bound = (attr: string): number | undefined => {
      const raw = el.getAttribute(attr)
      const n = raw === null || raw.trim() === '' ? NaN : Number(raw)
      return Number.isFinite(n) ? n : undefined
    }
    const range = el.type === 'range'
    // A range with no bounds of its own is 0 to 100, as the browser draws it.
    const min = bound('min') ?? (range ? 0 : undefined)
    const max = bound('max') ?? (range ? 100 : undefined)
    const step = bound('step')
    return { kind: range ? 'range' : 'number', ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}), ...(step !== undefined ? { step } : {}) }
  },
  share(c) {
    const raw = (c.el as HTMLInputElement).value
    return raw === '' || !Number.isFinite(Number(raw)) ? null : Number(raw)
  },
  plan: (c, value) => (takes(c.el as HTMLInputElement, String(value)) ? { target: String(value) } : 'not a valid value'),
  apply: (c, text) => setValue(c.el as HTMLInputElement, text as string),
  undoable: () => true,
  snapshot: c => (c.el as HTMLInputElement).value,
  restore: (c, held) => setValue(c.el as HTMLInputElement, held as string),
}

/** A native checkbox. */
const checkboxShape: Shape = {
  id: 'checkbox',
  describe: () => ({ kind: 'toggle' }),
  share: c => (c.el as HTMLInputElement).checked,
  plan: (c, value) => ({ target: value }),
  apply(c, on) {
    const el = c.el as HTMLInputElement
    if (el.checked !== on) toggleNative(el)
  },
  undoable: () => true,
  snapshot: c => (c.el as HTMLInputElement).checked,
  restore(c, held) {
    const el = c.el as HTMLInputElement
    if (el.checked !== held) toggleNative(el)
  },
}

/** What a person can choose in a select: a disabled or hidden option stays as it is, chosen or not. */
const usable = (o: HTMLOptionElement) => !o.disabled && !(o.parentElement as HTMLOptGroupElement | null)?.disabled && !o.hidden

/** A select of one. Kept for undo as the option chosen, or none, so either is put back. */
const selectShape: Shape = {
  id: 'select',
  describe: c => ({
    kind: 'choice',
    options: [...(c.el as HTMLSelectElement).options].filter(usable).map(o => ({ value: o.value, label: clean(o.label || o.text) || clean(o.value) })),
  }),
  share(c) {
    const el = c.el as HTMLSelectElement
    return el.selectedIndex < 0 ? null : el.value
  },
  plan(c, value) {
    // The first usable option of that value: setting the select's value would choose the first of any, disabled too.
    const option = [...(c.el as HTMLSelectElement).options].find(o => usable(o) && o.value === value)
    return option ? { target: option } : 'not an option'
  },
  apply: (c, option) => setSelected(c.el as HTMLSelectElement, option as HTMLOptionElement),
  undoable: () => true,
  snapshot(c) {
    const el = c.el as HTMLSelectElement
    return el.selectedIndex < 0 ? null : el.options[el.selectedIndex]
  },
  restore(c, held) {
    const el = c.el as HTMLSelectElement
    // The option it held may have gone (a placeholder an app drops once a choice is made): then one of its value, or none.
    const option = held === null ? null : [...el.options].includes(held as HTMLOptionElement) ? (held as HTMLOptionElement) : ([...el.options].find(o => o.value === (held as HTMLOptionElement).value) ?? null)
    setSelected(el, option)
  },
}

/**
 * A group of native radios, named by the fieldset or radio group that holds it alone. Never undoable: a group may have
 * none chosen, which no click puts back, and an undo that worked only when one was chosen would tell which.
 */
const radioShape: Shape = {
  id: 'radio',
  describe: c => ({
    kind: 'choice',
    options: (c.members as HTMLInputElement[]).filter(r => !isDisabled(r) && isShown(r)).map(r => ({ value: r.value, label: nameOf(r, c.ctx) || clean(r.value) })),
  }),
  share: c => (c.members as HTMLInputElement[]).find(r => r.checked)?.value ?? null,
  plan(c, value) {
    const radio = (c.members as HTMLInputElement[]).find(r => !isDisabled(r) && isShown(r) && r.value === value)
    return radio ? { target: radio } : 'not an option'
  },
  apply(c, radio) {
    if (!(radio as HTMLInputElement).checked) toggleNative(radio as HTMLInputElement)
  },
  undoable: () => false,
}


/** A field an app registered. Undoable when it can say what it holds (`get`); after a set, it holds what was asked. */
const customShape: Shape = {
  id: 'custom',
  describe(c) {
    const spec = c.spec!
    if (!ASSIST_KINDS.includes(spec.kind)) throw new Error(`No kind of field: ${String(spec.kind)}`)
    const number = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : undefined)
    const [min, max, step] = [number(spec.min), number(spec.max), number(spec.step)]
    // Bounds only for a number, a format only for text: what the host's check takes, so the field isn't dropped there.
    const numeric = spec.kind === 'number' || spec.kind === 'range'
    const text = spec.kind === 'text' || spec.kind === 'search'
    return {
      kind: spec.kind,
      ...(text && spec.format && ASSIST_FORMATS.includes(spec.format) ? { format: spec.format } : {}),
      ...(spec.kind === 'choice' ? { options: (spec.options ?? []).filter(o => typeof o.value === 'string').map(o => ({ value: o.value, label: clean(String(o.label ?? '')) || clean(o.value) })) } : {}),
      ...(spec.kind === 'choice' && spec.multiple ? { multiple: true as const } : {}),
      ...(numeric && min !== undefined ? { min } : {}),
      ...(numeric && max !== undefined ? { max } : {}),
      ...(numeric && step !== undefined ? { step } : {}),
    }
  },
  share: c => c.spec!.get?.() ?? null,
  plan: (c, value) => ({ target: value }),
  apply(c, value) {
    // Whatever the widget returns is ignored: a promise is never awaited, text is never taken as a refusal.
    c.spec!.set(value as AssistValue)
  },
  undoable: c => typeof c.spec!.get === 'function',
  // What the widget says, as it says it: only ever given back to its own set, so never checked, or an undo would work
  // for some values and not others (a text too long to list, an empty one given as null).
  snapshot: c => c.spec!.get!(),
  restore(c, held) {
    c.spec!.set(held as AssistValue)
  },
}

/** The input types found as each shape; any other (a file, a button, a colour) is no field unless the app registers it. */
const shapeOfInput = (input: HTMLInputElement): Shape | null =>
  input.type === 'checkbox' ? checkboxShape : input.type === 'number' || input.type === 'range' ? numberShape : input.type in TEXT_TYPES ? textShape : null

const FOLLOWING = 4

/** Every control in `doc` that could be a field, labelled or not, gated or not, in the order the page reads. */
function controlsOf(doc: Document): Control[] {
  // A custom field over an element Desk would find itself is the app's: the latest registered for an element wins.
  const custom = new Map<Element, AssistFieldSpec>()
  for (const spec of assistRegistry.fields) {
    // Only an element in the document's own tree: in a shadow root, the gate's ancestors (an off region, inert,
    // aria-hidden) and the form guard can't reach it. A spec that throws as its element is read costs it alone.
    const el = attempt(() => spec.element, null)
    const Element = doc.defaultView?.Element
    if (el && Element && el instanceof Element && attempt(() => el.getRootNode() === doc, false)) custom.set(el, spec)
  }
  const ctx: NameContext = { registered: new Set(custom.keys()) }
  const found: Control[] = [...custom].map(([el, spec]) => ({ shape: customShape, key: el, el, members: [el], spec, ctx }))
  const groups = new Map<object, Map<string, HTMLInputElement[]>>()
  for (const el of doc.querySelectorAll<HTMLElement>('input, textarea, select')) {
    if (custom.has(el)) continue
    if (el.localName === 'input') {
      const input = el as HTMLInputElement
      if (input.type === 'radio') {
        // Grouped by its form (or the document) and name; a radio with no name is no group.
        if (!input.name) continue
        const names = groups.get(input.form ?? doc) ?? new Map<string, HTMLInputElement[]>()
        groups.set(input.form ?? doc, names)
        names.set(input.name, [...(names.get(input.name) ?? []), input])
        continue
      }
      const shape = shapeOfInput(input)
      if (shape) found.push({ shape, key: el, el, members: [el], ctx })
    } else if (el.localName === 'textarea') {
      found.push({ shape: textShape, key: el, el, members: [el], ctx })
    } else if (!(el as HTMLSelectElement).multiple) {
      found.push({ shape: selectShape, key: el, el, members: [el], ctx })
    }
  }
  for (const members of [...groups.values()].flatMap(names => [...names.values()])) {
    // Named by the fieldset or radio group that holds them all, and only them, else two groups would share its name.
    const container = members[0]!.closest('fieldset, [role="radiogroup"]')
    const alone = container && members.every(m => container.contains(m)) && [...container.querySelectorAll<HTMLInputElement>('input[type="radio" i]')].every(r => members.includes(r) || !r.name)
    found.push({ shape: radioShape, key: members[0]!, el: alone ? container : members[0]!, members, ctx })
  }
  return found.sort((a, b) => (a.el === b.el ? 0 : a.el.compareDocumentPosition(b.el) & FOLLOWING ? -1 : 1))
}

/*
 * THE PIPELINE.
 */

/**
 * Each control's id, for as long as it lives; and which control each id names now. Ids start with a token of this
 * page load, so after a reload an id the host still holds names nothing ('no such field'), not the new page's control.
 */
const ids = new WeakMap<object, string>()
const byId = new Map<string, WeakRef<object>>()
const load = crypto.getRandomValues(new Uint32Array(1))[0]!.toString(36)
let nextId = 1
const idOf = (key: object): string => {
  let id = ids.get(key)
  if (!id) {
    id = `f${load}-${nextId++}`
    ids.set(key, id)
    byId.set(id, new WeakRef(key))
  }
  return id
}
/** Forgets the ids of controls that have gone. */
const prune = () => {
  for (const [id, ref] of byId) if (!ref.deref()) byId.delete(id)
}

/** Whether the whole app is off: `data-assist="off"` on its root, read as a region's is. */
const isOff = (doc: Document) => doc.documentElement?.matches(OFF) ?? false

const shares = (c: Control) => (c.spec ? c.spec.shareValue === true : [c.el, ...c.members].some(e => e.hasAttribute('data-assist-value')))

/** `c` as the assistant sees it, named `name`: its value only when it shares it, and fits its kind. */
function fieldOf(c: Control, name: string): AssistField {
  const d = c.shape.describe(c)
  // An option with no words to it can't be named to the assistant, nor one too long to set: it can still be set, by its value.
  const options = d.options?.filter(o => o.label && o.value.length <= MAX_ASSIST_VALUE)
  const offers = shares(c)
  const held = offers ? attempt(() => c.shape.share(c), null) : null
  const value = held !== null && isAssistValue(held) && fitsAssistKind(d.kind, held, d.multiple === true) ? held : null
  return {
    id: idOf(c.key),
    name,
    kind: d.kind,
    ...(d.format ? { format: d.format } : {}),
    ...(options ? { options: options.slice(0, MAX_ASSIST_OPTIONS) } : {}),
    ...(options && options.length > MAX_ASSIST_OPTIONS ? { more: true as const } : {}),
    ...(d.multiple ? { multiple: true as const } : {}),
    ...(d.min !== undefined ? { min: d.min } : {}),
    ...(d.max !== undefined ? { max: d.max } : {}),
    ...(d.step !== undefined ? { step: d.step } : {}),
    ...(offers ? { offers: true as const } : {}),
    ...(value !== null ? { value: Array.isArray(value) ? [...value] : value } : {}),
    ...(c.shape.undoable(c) ? { undoable: true as const } : {}),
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
  for (const c of controlsOf(doc)) {
    try {
      const gated = gate(c)
      if ('refusal' in gated) {
        if (gated.refusal === 'unlabelled') unlabelled.push(c.el)
      } else if (fields.length < MAX_ASSIST_FIELDS) {
        fields.push(fieldOf(c, gated.name))
      }
    } catch {
      // One control that throws (a widget's own code) costs it alone.
    }
  }
  return { fields, unlabelled, off: false }
}

/** The fields as the app answers its host: the unlabelled counted, not named. */
export function assistList(doc: Document = document): AssistList {
  const { fields, unlabelled, off } = readAssistFields(doc)
  return off ? { fields, unlabelled: 0, off: true } : { fields, unlabelled: unlabelled.length }
}

/** The control `id` names now, through the gate: or why it can't be reached. */
function reach(doc: Document, id: string): { readonly control: Control; readonly name: string } | { readonly refusal: AssistRefusal } {
  if (isOff(doc)) return { refusal: 'off' }
  const key = byId.get(id)?.deref()
  const control = key ? controlsOf(doc).find(c => c.key === key) : undefined
  if (!control) return { refusal: 'no such field' }
  const gated = gate(control)
  return 'refusal' in gated ? gated : { control, name: gated.name }
}

/** Why `value` doesn't fit what the field says it takes, or null when it does. */
function fits(d: Described, value: AssistValue): AssistRefusal | null {
  const long = (v: unknown) => typeof v === 'string' && v.length > MAX_ASSIST_VALUE
  if (long(value) || (Array.isArray(value) && value.some(long))) return 'too long'
  if (!isAssistValue(value) || !fitsAssistKind(d.kind, value, d.multiple === true)) return 'not a valid value'
  if (d.kind === 'number' || d.kind === 'range') {
    if (!Number.isFinite(value)) return 'not a valid value'
    return (d.min !== undefined && (value as number) < d.min) || (d.max !== undefined && (value as number) > d.max) ? 'out of range' : null
  }
  if (d.kind === 'choice') {
    const values = new Set((d.options ?? []).map(o => o.value))
    return (Array.isArray(value) ? value : [value]).every(v => values.has(v as string)) ? null : 'not an option'
  }
  return null
}

/**
 * Per control, the assistant's last set: what field it was (its signature), what it held before, and what the set
 * left: read back right after the write (a field that trims or clamps), a registered widget's value as written (one
 * that draws it later), and read back again once the app has drawn (one that does both): each frozen as it is read,
 * so a widget that edits its own array in place can't make them match. Only compared inside Desk, never sent.
 */
const undos = new WeakMap<object, { readonly sig: string; readonly held: unknown; readonly left?: (string | null)[] }>()

/** An option (from any window's document, so not by instanceof); no other element is ever a read. */
const isOption = (x: unknown): x is HTMLOptionElement => (x as Node | null)?.nodeType === 1 && (x as Element).localName === 'option'
/** A shape's read as it is now: an option by its value, anything else by its JSON; null when it has none, which matches nothing. */
const freeze = (x: unknown): string | null => (isOption(x) ? `option ${x.value}` : attempt(() => `json ${JSON.stringify(x)}`, null))
/**
 * What a field held, kept apart from the widget's own: an option as itself, a list as a copy of it (a reactive store's
 * proxy too, which `structuredClone` refuses), anything else a copy where one can be made.
 */
const keep = (x: unknown): unknown => (isOption(x) ? x : Array.isArray(x) ? [...x] : attempt(() => structuredClone(x), x))

/**
 * What a field is, for an undo: its shape, element, input type, name, whether it shares its value, and a registered
 * field's kind. A field that has since become another (relabelled, retyped) has nothing to undo. One reused for the
 * next record with the same name is taken as the same field: an app that reuses elements so names each record's.
 */
const signature = (c: Control, name: string) =>
  JSON.stringify([c.shape.id, c.el.localName, c.el.localName === 'input' ? (c.el as HTMLInputElement).type : null, name, shares(c), c.spec ? [c.spec.kind, c.spec.multiple === true, c.spec.format ?? null] : null])

/** Highlights `el` for `ASSIST_HIGHLIGHT_MS`, starting afresh if it already is. */
const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>()
function highlight(el: Element) {
  // The assistant's sign moves to the window round what it just changed (core/assistSign.ts).
  assistTouched(el)
  clearTimeout(timers.get(el))
  el.removeAttribute(ASSIST_HIGHLIGHT)
  // Read between, so the animation starts again rather than carrying on.
  void (el as HTMLElement).offsetWidth
  el.setAttribute(ASSIST_HIGHLIGHT, '')
  timers.set(el, setTimeout(() => el.removeAttribute(ASSIST_HIGHLIGHT), ASSIST_HIGHLIGHT_MS))
}

/**
 * Sets field `id` to `value`, as a person would, leaving focus where it is: refused, with why, for an id that names
 * no listed field now, an excluded, disabled or hidden one, or a value it doesn't take. A choice's value must be one
 * of its enabled options; a number's within its bounds. An undoable field can be put back with `undoAssistField`
 * until the assistant's next set of it. A widget's own code that throws answers `failed`.
 */
export function setAssistField(id: string, value: AssistValue, doc: Document = document): AssistRefusal | null {
  try {
    const reached = reach(doc, id)
    if ('refusal' in reached) return reached.refusal
    const { control: c, name } = reached
    const wrong = fits(c.shape.describe(c), value)
    if (wrong) return wrong
    const plan = c.shape.plan(c, value)
    if (typeof plan === 'string') return plan
    undos.delete(c.key)
    const slot = c.shape.undoable(c) ? { sig: signature(c, name), held: keep(c.shape.snapshot!(c)) } : null
    guarded(doc, () => c.shape.apply(c, plan.target))
    highlight(c.el)
    // Kept alike whatever the field held, a set that changed nothing too.
    if (slot) {
      // The value as written only for a registered widget: a native field that didn't take it (an app refused the
      // click) never held it, so a person's later edit to it is theirs.
      const left = c.spec ? [freeze(c.shape.snapshot!(c)), freeze(value)] : [freeze(c.shape.snapshot!(c))]
      const kept = { ...slot, left }
      undos.set(c.key, kept)
      // And once the app has drawn it (a widget that trims what it was given on its next render), unless an edit came
      // first: what the person typed meanwhile is theirs, not what the set left.
      let edited = false
      const heard = (event: Event) => {
        const at = event.target as Node | null
        if (at && (c.el.contains(at) || c.members.some(m => m.contains(at)))) edited = true
      }
      // A registered widget a person clicks or keys fires neither input nor change.
      const kinds = ['input', 'change', 'click', 'keydown']
      for (const kind of kinds) doc.addEventListener(kind, heard, true)
      setTimeout(() => {
        for (const kind of kinds) doc.removeEventListener(kind, heard, true)
        if (!edited && undos.get(c.key) === kept) left.push(attempt(() => freeze(c.shape.snapshot!(c)), null))
      }, 0)
    }
    return null
  } catch {
    return 'failed'
  }
}

/**
 * Puts back what field `id` held before the assistant's last set: 'nothing to undo' for a field that isn't
 * `undoable`, or has since become another (its name, type or shape changed); 'changed since', restoring nothing, when
 * it no longer holds what that set left (the person typed since). One level.
 */
export function undoAssistField(id: string, doc: Document = document): AssistRefusal | null {
  try {
    const reached = reach(doc, id)
    if ('refusal' in reached) return reached.refusal
    const { control: c, name } = reached
    const slot = undos.get(c.key)
    undos.delete(c.key)
    if (!c.shape.undoable(c) || !slot || slot.sig !== signature(c, name)) return 'nothing to undo'
    const now = freeze(c.shape.snapshot!(c))
    if (now === null || !slot.left!.includes(now)) return 'changed since'
    guarded(doc, () => c.shape.restore!(c, slot.held))
    highlight(c.el)
    return null
  } catch {
    return 'failed'
  }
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
  assistRegistry.changed.add(settle)
  return () => {
    clearTimeout(timer)
    observer?.disconnect()
    doc.removeEventListener('input', settle, true)
    doc.removeEventListener('change', settle, true)
    assistRegistry.changed.delete(settle)
  }
}

/** How many of its host's queries the page is running: the app holds to `ASSIST_QUERIES_IN_FLIGHT` too, never taking the host's word. */
let running = 0

/**
 * The app's answer to its host's assistant (connectHost loads this module and calls it): its fields from `doc`, or a
 * set or undo done there; or its queries, or one run (desk#371), which read the app's data rather than `doc`, so
 * answer in a page without one; one past `ASSIST_QUERIES_IN_FLIGHT` is `'busy'`. `signal` aborts a query running
 * when the host goes.
 */
export function answerAssist(message: Extract<HostToApp, { kind: 'assist' }>, doc: Document | null, signal?: AbortSignal): AppToHost | Promise<AppToHost> {
  const { id } = message
  if (message.verb === 'queries') return { desk: DESK_PROTOCOL, kind: 'assist-queries', id, queries: listAssistQueries() }
  if (message.verb === 'query') {
    if (running >= ASSIST_QUERIES_IN_FLIGHT) return { desk: DESK_PROTOCOL, kind: 'assist-answer', id, ok: false, reason: 'busy' }
    running++
    return runAssistQuery(message.name, message.args, { maxBytes: message.maxBytes, ...(signal ? { signal } : {}) })
      .finally(() => running--)
      .then((answer): AppToHost => ({ desk: DESK_PROTOCOL, kind: 'assist-answer', id, ...answer }))
  }
  if (!doc) return message.verb === 'list' ? { desk: DESK_PROTOCOL, kind: 'assist-fields', id, list: { fields: [], unlabelled: 0, off: true } } : { desk: DESK_PROTOCOL, kind: 'assist-result', id, ok: false, reason: 'off' }
  if (message.verb === 'list') return { desk: DESK_PROTOCOL, kind: 'assist-fields', id, list: assistList(doc) }
  const reason = message.verb === 'set' ? setAssistField(message.field, message.value, doc) : undoAssistField(message.field, doc)
  return reason ? { desk: DESK_PROTOCOL, kind: 'assist-result', id, ok: false, reason } : { desk: DESK_PROTOCOL, kind: 'assist-result', id, ok: true }
}
