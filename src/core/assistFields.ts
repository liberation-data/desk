import { ASSIST_HIGHLIGHT, ASSIST_HIGHLIGHT_MS, ASSIST_SETTLE_MS, assistRegistry, fitsAssistKind, isAssistValue, MAX_ASSIST_FIELDS, MAX_ASSIST_NAME, MAX_ASSIST_OPTIONS, MAX_ASSIST_VALUE } from './assist.js'
import type { AssistField, AssistFieldSpec, AssistFormat, AssistKind, AssistList, AssistOption, AssistRefusal, AssistValue } from './assist.js'

/*
 * ASSISTANT FIELDS: READING AND SETTING A PAGE (the heavy half of assist.ts, loaded the first time a host asks).
 *
 * One pipeline, and a table of shapes. A shape knows one kind of control: how to find it, describe it, read it and
 * write it. Only the pipeline calls a shape, and every way in goes through the same steps:
 *
 * - list:  gate → describe, each control on its own, so one that throws costs it alone;
 * - set:   find → gate → check the value against what the field says it takes → plan (resolve the target, writing
 *          nothing) → apply, with the form's submit and reset blocked → highlight;
 * - undo:  find → gate → restore, for a shape that is undoable; 'nothing to undo' for one that isn't.
 *
 * The gate alone decides what is excluded, disabled, hidden or unlabelled; the pipeline alone adds a field's name and
 * the value it shares. A shape writes only through three primitives: `setValue` (the native setter, then `input` and
 * `change`), `setSelected` (one option of a select) and `toggleNative` (a click on a native checkbox or radio).
 *
 * What the assistant learns never depends on what a field holds: whether a field is undoable is its shape's, never its
 * value's, and an undo answers alike whatever was there before the set. 'changed since' tells only that the field
 * changed since the assistant's own set.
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
}

/**
 * One kind of control. `plan` writes nothing: it resolves what a set writes (the option to choose, the text) or says
 * why not. `snapshot` and `restore` exist for an undoable shape; `settled` is what one holds after a set when it can't
 * be read back at once (a widget the app draws later).
 */
interface Shape {
  describe(c: Control): Described
  share(c: Control): AssistValue | null
  plan(c: Control, value: AssistValue): AssistRefusal | { readonly target: unknown }
  apply(c: Control, target: unknown): AssistRefusal | void
  undoable(c: Control): boolean
  snapshot?(c: Control): unknown
  settled?(value: AssistValue): unknown
  /** Whether what it holds now is what the last set left; by default, the same as `after`. */
  unchanged?(now: unknown, last: { readonly before: unknown; readonly after: unknown }): boolean
  restore?(c: Control, held: unknown): AssistRefusal | void
}

/*
 * THE GATE.
 */

const SECRET_AUTOCOMPLETE = /^(cc-.*|one-time-code|current-password|new-password)$/

/** Whether `el` is in an app's no-go zone, or is a secret: never listed, never set, whatever else it says. */
const isExcluded = (el: Element): boolean => {
  if (el.closest(OFF)) return true
  if (el.localName === 'input') {
    const type = (el as HTMLInputElement).type
    if (type === 'password' || type === 'hidden') return true
  }
  return (el.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/).some(token => SECRET_AUTOCOMPLETE.test(token))
}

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

// eslint-disable-next-line no-control-regex
const NOT_PLAIN = /[\u0000-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g
/** One line of plain text, at most `max` characters. */
const clean = (text: string, max = MAX_ASSIST_NAME): string => text.replace(NOT_PLAIN, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim()

/** What a name never reads from: controls, what shows a value, and what isn't text. */
const NOT_NAME =
  'input, select, textarea, output, meter, progress, [contenteditable]:not([contenteditable="false" i]), ' +
  '[role="textbox" i], [role="combobox" i], [role="listbox" i], [role="slider" i], [role="spinbutton" i], [role="searchbox" i], ' +
  'script, style, template, [hidden]'

/** Whether `el` is a registered field's element: a widget whose own words may show what it holds. */
const isRegistered = (el: Element) => [...assistRegistry.fields].some(spec => attempt(() => spec.element, null) === el)

/** The text inside `node` a label reads as: its words and images' alt, never a control's contents or what is hidden. */
const textOf = (node: Node): string => {
  if (node.nodeType === 3) return node.textContent ?? ''
  if (node.nodeType !== 1) return ''
  const el = node as Element
  // An output, a meter or another widget shows a value (a slider's, a pop-up's choice, an editor's text): in a name,
  // it would carry what that field holds.
  if (el.matches(NOT_NAME) || ariaTrue(el, 'aria-hidden') || isRegistered(el)) return ''
  if (el.localName === 'img') return ` ${el.getAttribute('alt') ?? ''} `
  // Block-ish children run together otherwise: "Name<div>Help</div>" reads "Name Help", not "NameHelp".
  return [...el.childNodes].map(child => ` ${textOf(child)} `).join('')
}

/** `el`'s accessible name, as the assistant reads it: `data-assist-name`, else aria-labelledby, aria-label, its labels, its legend, title. */
const nameOf = (el: Element): string => {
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
  return clean(legend ? textOf(legend) : '') || clean(el.getAttribute('title') ?? '')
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
  if (isExcluded(c.el) || c.members.some(isExcluded)) return { refusal: 'excluded' }
  // A group is disabled when its container is, or every member; a custom field when its element or its app says so.
  if ((container && isDisabled(container)) || c.members.every(isDisabled) || (c.spec?.disabled && attempt(c.spec.disabled, true))) return { refusal: 'disabled' }
  if ((container && !isShown(container)) || !c.members.some(isShown)) return { refusal: 'hidden' }
  // A registered field that names itself is named only so: its element's own name may carry what it holds (a pop-up
  // button's shows its choice), so an empty name is unlabelled, never the element's.
  const named = c.spec && typeof c.spec.name === 'string' ? clean(c.el.getAttribute('data-assist-name') ?? '') || clean(c.spec.name) : null
  const name = named ?? (c.shape === radioShape ? (container ? nameOf(container) : '') : nameOf(c.el))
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

/** Says a value changed, as typing does: `input`, then `change`, both bubbling. */
const announce = (el: Element) => {
  const view = el.ownerDocument.defaultView
  const Input = view?.InputEvent ?? view?.Event ?? Event
  el.dispatchEvent(new Input('input', { bubbles: true, composed: true, ...(Input !== Event ? { inputType: 'insertReplacementText' } : {}) }))
  el.dispatchEvent(new (view?.Event ?? Event)('change', { bubbles: true }))
}

type TextControl = HTMLInputElement | HTMLTextAreaElement

/**
 * Writes `text` into a text, number or date field, as typing does. A browser empties a value its type doesn't take
 * (a date that isn't one), and may write one it takes in its own form (a time loses `:00` seconds): only text that
 * comes back empty is refused, and the old text put back.
 */
function setValue(el: TextControl, text: string): AssistRefusal | void {
  const before = el.value
  setNative(el, 'value', text)
  if (text !== '' && el.value === '') {
    setNative(el, 'value', before)
    return 'not a valid value'
  }
  announce(el)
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
  describe(c) {
    const el = c.el as TextControl
    const search = el.type === 'search' || el.getAttribute('role') === 'searchbox' || el.classList.contains('desk-search-field')
    const format = el.localName === 'textarea' ? 'multiline' : TEXT_TYPES[el.type]
    return { kind: search ? 'search' : 'text', ...(format ? { format } : {}) }
  },
  share: c => (c.el as TextControl).value,
  plan(c, value) {
    const el = c.el as TextControl
    return el.maxLength >= 0 && (value as string).length > el.maxLength ? 'too long' : { target: value }
  },
  apply: (c, text) => setValue(c.el as TextControl, text as string),
  undoable: () => true,
  snapshot: c => (c.el as TextControl).value,
  restore: (c, held) => setValue(c.el as TextControl, held as string),
}

/** A number or a range. Kept for undo as the raw text, so an empty one is put back empty. */
const numberShape: Shape = {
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
  plan: (c, value) => ({ target: String(value) }),
  apply: (c, text) => setValue(c.el as HTMLInputElement, text as string),
  undoable: () => true,
  snapshot: c => (c.el as HTMLInputElement).value,
  restore: (c, held) => setValue(c.el as HTMLInputElement, held as string),
}

/** A native checkbox. */
const checkboxShape: Shape = {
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
    if (held !== null && ![...el.options].includes(held as HTMLOptionElement)) return 'changed since'
    setSelected(el, held as HTMLOptionElement | null)
  },
}

/**
 * A group of native radios, named by the fieldset or radio group that holds it alone. Never undoable: a group may have
 * none chosen, which no click puts back, and an undo that worked only when one was chosen would tell which.
 */
const radioShape: Shape = {
  describe: c => ({
    kind: 'choice',
    options: (c.members as HTMLInputElement[]).filter(r => !isDisabled(r) && isShown(r)).map(r => ({ value: r.value, label: nameOf(r) || clean(r.value) })),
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

const KINDS: readonly AssistKind[] = ['text', 'search', 'number', 'range', 'toggle', 'choice']

/** A field an app registered. Undoable when it can say what it holds (`get`); after a set, it holds what was asked. */
const customShape: Shape = {
  describe(c) {
    const spec = c.spec!
    if (!KINDS.includes(spec.kind)) throw new Error(`No kind of field: ${String(spec.kind)}`)
    const number = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : undefined)
    const [min, max, step] = [number(spec.min), number(spec.max), number(spec.step)]
    return {
      kind: spec.kind,
      ...(spec.format ? { format: spec.format } : {}),
      ...(spec.kind === 'choice' ? { options: (spec.options ?? []).filter(o => typeof o.value === 'string').map(o => ({ value: o.value, label: clean(String(o.label ?? '')) || clean(o.value) })) } : {}),
      ...(spec.kind === 'choice' && spec.multiple ? { multiple: true as const } : {}),
      ...(min !== undefined ? { min } : {}),
      ...(max !== undefined ? { max } : {}),
      ...(step !== undefined ? { step } : {}),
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
  settled: value => value,
  // Always put back. A widget may draw a set later (React does) and keep its own form of a value (trim, clamp), so
  // what it says after a set can't tell the assistant's change from the person's; and an undo refused for some
  // values and not others would tell what it held.
  unchanged: () => true,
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
  const found: Control[] = [...custom].map(([el, spec]) => ({ shape: customShape, key: el, el, members: [el], spec }))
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
      if (shape) found.push({ shape, key: el, el, members: [el] })
    } else if (el.localName === 'textarea') {
      found.push({ shape: textShape, key: el, el, members: [el] })
    } else if (!(el as HTMLSelectElement).multiple) {
      found.push({ shape: selectShape, key: el, el, members: [el] })
    }
  }
  for (const members of [...groups.values()].flatMap(names => [...names.values()])) {
    // Named by the fieldset or radio group that holds them all, and only them, else two groups would share its name.
    const container = members[0]!.closest('fieldset, [role="radiogroup"]')
    const alone = container && members.every(m => container.contains(m)) && [...container.querySelectorAll<HTMLInputElement>('input[type="radio" i]')].every(r => members.includes(r) || !r.name)
    found.push({ shape: radioShape, key: members[0]!, el: alone ? container : members[0]!, members })
  }
  return found.sort((a, b) => (a.el === b.el ? 0 : a.el.compareDocumentPosition(b.el) & FOLLOWING ? -1 : 1))
}

/*
 * THE PIPELINE.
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
  const held = shares(c) ? attempt(() => c.shape.share(c), null) : null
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
function reach(doc: Document, id: string): { readonly control: Control } | { readonly refusal: AssistRefusal } {
  if (isOff(doc)) return { refusal: 'off' }
  const key = byId.get(id)?.deref()
  const control = key ? controlsOf(doc).find(c => c.key === key) : undefined
  if (!control) return { refusal: 'no such field' }
  const gated = gate(control)
  return 'refusal' in gated ? gated : { control }
}

/** Why `value` doesn't fit what the field says it takes, or null when it does. */
function fits(d: Described, value: AssistValue): AssistRefusal | null {
  if (typeof value === 'string' && value.length > MAX_ASSIST_VALUE) return 'too long'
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

/** Per control, what the last set found and left, so `undoAssistField` can put it back. */
const undos = new WeakMap<object, { readonly before: unknown; readonly after: unknown }>()
const same = (a: unknown, b: unknown) => a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]))

/** Highlights `el` for `ASSIST_HIGHLIGHT_MS`, starting afresh if it already is. */
const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>()
function highlight(el: Element) {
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
 * until it changes again. Anything that throws (a widget's own code) answers `failed`.
 */
export function setAssistField(id: string, value: AssistValue, doc: Document = document): AssistRefusal | null {
  try {
    const reached = reach(doc, id)
    if ('refusal' in reached) return reached.refusal
    const { control: c } = reached
    const wrong = fits(c.shape.describe(c), value)
    if (wrong) return wrong
    const plan = c.shape.plan(c, value)
    if (typeof plan === 'string') return plan
    const undoable = c.shape.undoable(c)
    const before = undoable ? { held: c.shape.snapshot!(c) } : null
    const refused = guarded(doc, () => c.shape.apply(c, plan.target))
    if (refused) return refused
    highlight(c.el)
    // Kept alike whatever the field held, a set that changed nothing too, so set then undo never tells what was there.
    if (before) undos.set(c.key, { before: before.held, after: c.shape.settled ? c.shape.settled(value) : c.shape.snapshot!(c) })
    else undos.delete(c.key)
    return null
  } catch {
    return 'failed'
  }
}

/** Puts back what field `id` held before the assistant's last set, unless it has changed since; 'nothing to undo' for a field that isn't `undoable`. */
export function undoAssistField(id: string, doc: Document = document): AssistRefusal | null {
  try {
    const reached = reach(doc, id)
    if ('refusal' in reached) return reached.refusal
    const { control: c } = reached
    const last = c.shape.undoable(c) ? undos.get(c.key) : undefined
    if (!last) return 'nothing to undo'
    const now = c.shape.snapshot!(c)
    if (!(c.shape.unchanged ? c.shape.unchanged(now, last) : same(now, last.after))) return 'changed since'
    undos.delete(c.key)
    const refused = guarded(doc, () => c.shape.restore!(c, last.before))
    if (refused) return refused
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
