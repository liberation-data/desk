import { WILL_PERFORM } from '../core/commands.js'
import { followAnchor, openedFrom, placePopover, shadowOf } from '../react/follow.js'
import { openLayer } from '../react/layerStack.js'
import { activeIn, CLOSED, next, returnIn, shownIn } from './list.js'
import type { ListEvent, ListState, ReferenceAnswer, ReferenceChoice } from './list.js'
import { addressedAt, addressedIn, canWrite, carriedIn, draftOf, edited, goesOn, inserted, partOf, saysMore, soughtAt, valueOf, wholeOf, withNames } from './text.js'
import type { Draft, Edited, PlacedReference, Reference, ReferenceSign, Sought, Span } from './text.js'

/*
 * References in a text field the page already has: a list as `@` or `/` is typed, and each reference marked in the text.
 *
 * The field stays the page's own, a native <textarea> or <input>, so its keys, its undo, an input method, spelling and a
 * screen reader work as in any other. What is added is drawn beside it: marks laid over its text, in the same type, and
 * the list, in the body, placed under the sign being typed after. No React: `useReferences` is this, held by a component.
 *
 * The field stands in a box of its own, which its marks are laid in too. So whatever moves the one moves the other, and
 * nothing of the page around them is watched: only the field's own size, scrolling and text. The marks are measured
 * against the box, so a zoom is the box's: one on the field alone lays them off its words.
 */

/** A text area, or an input of plain text: `text`, `search` or `tel`. */
export type ReferenceInput = HTMLTextAreaElement | HTMLInputElement

/** What to look for, as a person types after a sign. */
export interface ReferenceQuery {
  readonly sign: ReferenceSign
  /** The words typed after it: `''` as the sign is typed. */
  readonly words: string
  /** The sign is the first thing in the text, where a command or an address goes. */
  readonly first: boolean
}

/**
 * Finds what a query may name, and hands it to `show`: once, or again as more arrives (what the page knows at once, then
 * what a server finds). Returns how to give up, called as the words change, the list closes or the field goes.
 */
export type ReferenceLookup = (query: ReferenceQuery, show: (answer: ReferenceAnswer) => void) => (() => void) | void

export interface ReferenceOptions {
  readonly lookup: ReferenceLookup
  /**
   * Everyone `@` can address, `sign: '@'` each: one of another sign is left out. One of these names in full, typed or
   * pasted, is that person or agent without choosing it from the list, where nobody else here has it. Text in code is
   * left alone. Another array as they change: one changed in place is not read again.
   */
  readonly addresses?: readonly Reference[] | undefined
  /** The value after each change: the text, with each reference written out. */
  readonly onChange: (value: string) => void
  /**
   * Whose keys these are: an account's or a workspace's id, say. What is copied, cut or dragged from one field to another
   * keeps its `#` references where both have the same one. Without it, or blank, only the words go, as a key may name
   * something else in the other. Back into its own field every one is kept, of any sign and wherever it stands.
   */
  readonly scope?: string | undefined
  /** A reference in the text was clicked, or Alt+Enter pressed with the caret in it: say what it names now, beside `mark`: the field itself where it has no box of its own to show marks in. */
  readonly onInspect?: ((reference: Reference, mark: Element) => void) | undefined
}

export interface ReferenceHandle {
  /** Shows a value, as an app puts one there: a draft kept, or none after a send. The same value changes nothing. */
  set(value: string): void
  /** Types a sign at the caret, as a button for it does, and opens its list. */
  start(sign: ReferenceSign): void
  /** Takes the marks, the list and every listener away. The field, and its text, stay as they were. */
  detach(): void
}

let fields = 0

const TEXT_TYPES = ['text', 'search', 'tel']
/** How many characters of earlier drafts are kept for Undo: a hundred drafts of a long brief, or thousands of a message. */
const MOST_KEPT = 2_000_000
/** How long an answer may take before the list says it is looking: most come before that would be read. */
const SLOW = 400
/** How long until it says that none is coming, and Return is the field's again. An answer after that is still shown. */
const TOO_SLOW = 6000
/** What deletes to one side of the caret, no further than the word there. */
const BACK = ['deleteContentBackward', 'deleteWordBackward']
const FORWARD = ['deleteContentForward', 'deleteWordForward']

/** What of the field's type its marks are drawn in, so each stands exactly over its words. */
const TYPE = [
  'direction', 'fontFamily', 'fontSize', 'fontStretch', 'fontStyle', 'fontVariant', 'fontWeight', 'letterSpacing', 'lineHeight',
  'overflowWrap', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'tabSize', 'textAlign', 'textIndent', 'textTransform',
  'unicodeBidi', 'whiteSpace', 'wordBreak', 'wordSpacing',
] as const

/**
 * What a copy is known by where it is pasted, beside its words: the last copy and the last drag, each its own. Any page or
 * app can read a clipboard, and a key means something only where it is from, so the `piece`, its words and references,
 * stays in this page, and in its `scope`, or in the field it is `from` where there is none. Words alone carry nothing
 * beside them, `as` is '' then, and are known again by what they say, as the same words from elsewhere then are too.
 */
const CARRIED = 'application/x-desk-references'
const carrying: Partial<Record<'copy' | 'drag', { readonly as: string; readonly piece: Draft; readonly scope: string; from?: ReferenceInput | undefined }>> = {}

const isPaste = (inputType: string | undefined) => inputType === 'insertFromPaste' || inputType === 'insertFromDrop'
/** What the list is for now, if it is open. */
const seekingIn = (state: ListState): Sought | undefined => (state.is === 'looking' || state.is === 'answered' ? state.sought : undefined)

const make = (name: string, className: string) => {
  const element = document.createElement(name)
  element.className = className
  return element
}

/** A dialog over all of the page. None where a browser can't say, as a page of tests (jsdom's) may not. */
const isModal = (one: Element) => {
  try {
    return one.localName === 'dialog' && one.matches(':modal')
  } catch {
    return false
  }
}

const counted = (count: number) => (count === 1 ? '1 suggestion' : `${count} suggestions`)

export function attachReferences(field: ReferenceInput, value: string, options: () => ReferenceOptions): ReferenceHandle {
  const oneLine = field.localName === 'input'
  // Any other kind has no caret to be told of, and a password's words are for no mark to draw.
  if (oneLine && !TEXT_TYPES.includes(field.type)) throw new TypeError(`references need a text field, not input[type=${field.type}]`)
  const id = `desk-references-${++fields}`
  /** A value as the field can show it: one line has no line ends. */
  const read = (to: string) => draftOf(oneLine ? to.replace(/[\r\n]+/g, '') : to)
  let draft: Draft = read(value)
  let state: ListState = CLOSED
  let giveUp: (() => void) | undefined
  let closeList: (() => void) | undefined
  /** What a choice puts in the field, while the field itself is told to type it. */
  let putting: Edited | undefined
  /** Where the `@` stands whose name is being typed, and how far it was: it is somebody's in full, or may yet be. */
  let naming: Span | undefined
  /** What is selected as the browser is about to change the text. None where a script changes it. */
  let over: Span | undefined
  /** Return went to the list and is still down: its repeats are the list's too, or one long press would also send. */
  let held = false
  /** The draft an input method began in, while it is composing: its words aren't words yet. */
  let composing: Draft | undefined
  /** It is being ended here, for a row that was pressed: what it puts in after would undo the choice. */
  let ending = false
  /** The answer looked for is taking long. */
  let slow: ReturnType<typeof setTimeout> | true | undefined
  let tooSlow: ReturnType<typeof setTimeout> | undefined
  let gone = false

  /**
   * Each draft there has been, in order, and which of them is shown, for Undo and Redo: the browser puts back the text, and
   * this what stood in it. By order, not by text: two people of one name read the same.
   */
  let past: readonly Draft[] = []
  let shown = 0
  /** What there was before the change the app is being told of: it may turn that down. */
  let before: { readonly draft: Draft; readonly past: readonly Draft[]; readonly shown: number; readonly selected: Span } | undefined

  const marks = make('div', 'desk-reference-marks')
  marks.setAttribute('aria-hidden', 'true')
  marks.dataset.field = oneLine ? 'line' : 'lines'
  const said = make('span', 'desk-reference-said')
  said.setAttribute('role', 'status')
  const names = make('span', 'desk-reference-said')
  names.id = `${id}-names`
  names.hidden = true
  /** In the field's box, and in its slot where a shadow root lays it out. An app may put it in another later. */
  const stand = () => {
    if (marks.parentNode !== field.parentNode) field.after(marks, said, names)
    for (const one of [marks, said, names]) if (one.slot !== field.slot) one.slot = field.slot
  }
  stand()
  /** What the page gave each attribute written here, and what was written. */
  const own = new Map<string, string | null>()
  const wrote = new Map<string, string | null>()
  /** An attribute of the field's while it has references, or what the page gives it, which it may change at any time. */
  const name = (attribute: string, to?: string) => {
    const has = field.getAttribute(attribute)
    if (!wrote.has(attribute) || has !== wrote.get(attribute)) own.set(attribute, has)
    const said = to ?? own.get(attribute) ?? null
    wrote.set(attribute, said)
    if (said === has) return
    if (said === null) field.removeAttribute(attribute)
    else field.setAttribute(attribute, said)
  }
  /** What the field is described by: the page's own, which it may change at any time, and the names `linked` in it. */
  const describe = (linked: boolean) => {
    const ids = (field.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean)
    if (ids.includes(names.id) === linked) return
    const to = linked ? [...ids, names.id] : ids.filter(one => one !== names.id)
    if (to.length) field.setAttribute('aria-describedby', to.join(' '))
    else field.removeAttribute('aria-describedby')
  }
  name('aria-autocomplete', 'list')
  name('autocomplete', 'off')
  // A text area has no such role to take: what its list holds is said instead.
  const combobox = oneLine && !field.getAttribute('role')
  if (combobox) {
    name('role', 'combobox')
    name('aria-haspopup', 'listbox')
    name('aria-expanded', 'false')
  }
  if (options().onInspect) name('aria-keyshortcuts', [field.getAttribute('aria-keyshortcuts'), 'Alt+Enter'].filter(Boolean).join(' '))
  /** In a shadow root the document knows only its host as active. */
  const active = () => (field.getRootNode() as Document | ShadowRoot).activeElement === field
  // A field nobody has been in has its caret at the start, and a button's sign belongs after the words.
  let entered = active()

  const panel = make('div', 'desk-reference-panel')
  const path = panel.appendChild(make('p', 'desk-reference-path'))
  const list = panel.appendChild(make('div', 'desk-reference-list'))
  const note = panel.appendChild(make('p', 'desk-reference-note'))
  list.id = `${id}-list`
  list.setAttribute('role', 'listbox')
  list.setAttribute('aria-label', 'Suggestions')

  /* ── The text ── */

  function show(to: { readonly draft: Draft; readonly caret: number }) {
    draft = to.draft
    if (field.value !== draft.text) field.value = draft.text
    if (active() && field.selectionEnd !== to.caret) field.setSelectionRange(to.caret, to.caret)
    drawMarks()
  }

  /** Remembers the draft shown, after the one before it (what was undone from there is no more), or `instead` of it. */
  function keep(instead = false) {
    past = [...past.slice(0, instead ? shown : shown + 1), draft]
    let kept = 0
    const from = past.findLastIndex(({ text }) => (kept += text.length + 1) > MOST_KEPT) + 1
    past = past.slice(Math.min(from, past.length - 1))
    shown = past.length - 1
  }

  /** The draft of this text that is the fewest steps away: back for an Undo, on for a Redo. */
  function remembered(text: string, inputType: string): Draft | undefined {
    const at = inputType === 'historyRedo' ? past.findIndex((one, i) => i > shown && one.text === text) : past.findLastIndex((one, i) => i < shown && one.text === text)
    if (at >= 0) shown = at
    return past[at]
  }

  const selected = (): Span => ({ from: field.selectionStart ?? 0, to: field.selectionEnd ?? 0 })
  const writable = () => !field.disabled && !field.readOnly

  /**
   * Shows a change, remembers it and tells the app, which may turn it down, take the field away, or put another text in it.
   * Whether the change stands, for the field to go on from.
   */
  function change(to: { readonly draft: Draft; readonly caret: number }, step: 'new' | 'same' | 'old'): boolean {
    before = { draft, past, shown, selected: over ?? selected() }
    show(to)
    if (step !== 'old' && !composing) keep(step === 'same')
    options().onChange(valueOf(draft))
    before = undefined
    return !gone && draft === to.draft
  }

  /** What a change makes of the draft: `text` is what the browser has, or is about to have, in the field. */
  function made(text: string, caret: number, inputType: string | undefined): Edited {
    const one = isPaste(inputType) ? carried(text) : undefined
    const to = one ? carriedIn(draft, over!, one.piece) : edited(draft, text, caret, over)
    // A name the paste finishes began before it. Back in its own field a piece is all it was.
    return isPaste(inputType) && !one?.own ? addressedIn(to, Math.min(naming?.from ?? to.from, to.from), to.caret, everyone()) : to
  }

  /**
   * What a paste or a drop brings of this page's, where `text` is the field with as much of the piece's own words as fits,
   * and no others, in place of what was selected: the references that came in whole.
   */
  function carried(text: string) {
    if (!brought || !over) return undefined
    const length = text.length - draft.text.length + over.to - over.from
    const fit = text === draft.text.slice(0, over.from) + brought.piece.text.slice(0, length) + draft.text.slice(over.to)
    return fit ? { ...brought, piece: partOf(brought.piece, { from: 0, to: length }) } : undefined
  }

  /**
   * The browser is about to change the text. Where that isn't what the change comes to here (part of a reference deleted, a
   * link pasted), the whole of it is typed instead, in one, so that one Undo takes it back. A paste or a drop that comes out
   * right, or doesn't fit, is the browser's, and what it names is taken up as it is heard.
   */
  function onBeforeInput(event: InputEvent) {
    if (putting) return
    over = selected()
    const { from, to } = over
    const { inputType, data } = event
    if (!event.cancelable || event.isComposing || composing) return
    let next: Edited | undefined
    // A drag takes what was selected and no more, as that is what it carries.
    if (inputType.startsWith('delete') && inputType !== 'deleteByDrag') {
      const one = from < to ? over : BACK.includes(inputType) ? { from: from - 1, to } : FORWARD.includes(inputType) ? { from, to: to + 1 } : over
      const all = wholeOf(draft, one)
      if (all.from !== one.from || all.to !== one.to || (from === to && draft.references.some(({ at, end }) => at === all.from && end === all.to)))
        next = edited(draft, draft.text.slice(0, all.from) + draft.text.slice(all.to), all.from, all)
    } else {
      const put = inputType === 'insertText' || isPaste(inputType) ? (data ?? event.dataTransfer?.getData('text/plain'))?.replace(/\r\n?/g, '\n') : undefined
      if (put && !(oneLine && put.includes('\n'))) {
        const text = draft.text.slice(0, from) + put + draft.text.slice(to)
        next = made(text, from + put.length, inputType)
        // What doesn't fit the browser cuts to fit.
        if (!fits(next) || next.draft.text === text) next = undefined
      }
    }
    if (!next) return
    event.preventDefault()
    if (inputType !== 'insertFromDrop') return void (put(next) && goOn(inputType))
    // A browser types nothing for a page until its drop is over, and has already taken the words from where they were
    // dragged in this field. Its Undo puts them back first, so that the move is one step of its own.
    queueMicrotask(() => {
      if (gone) return
      if (lifted && active()) document.execCommand?.('undo')
      if (put(next)) goOn(inputType)
    })
  }

  /** The words dragged were taken out of this field, just now: the browser drops them next. */
  let lifted = false

  /** What a paste or a drop brings from this field, every reference in it, or from one of the same scope, its `#` alone: where its words are the piece's own, all of it, or nothing. */
  let brought: { readonly piece: Draft; readonly own: boolean } | undefined

  /** Whose keys these are, '' for nobody's: a blank scope, spaces alone too, is none. */
  const scopeOf = () => {
    const { scope = '' } = options()
    return scope.trim() ? scope : ''
  }

  /** Copies, cuts or drags the references too, for this field or one of the same scope; any other place gets their names. A cut takes each it touches whole. */
  function onCarry(event: ClipboardEvent | DragEvent) {
    const data = 'clipboardData' in event ? event.clipboardData : event.dataTransfer
    const cut = event.type === 'cut' && writable()
    const all = cut ? wholeOf(draft, selected()) : selected()
    // What the page put there itself stands.
    if (!data || event.defaultPrevented || composing || all.from === all.to) return
    const drag = event.type === 'dragstart'
    const piece = partOf(draft, all)
    // Words alone are the browser's to copy and to cut, as in any field, and the page hears of both as it does there.
    const as = drag || piece.references.length ? `${Date.now()}-${Math.random()}` : ''
    carrying[drag ? 'drag' : 'copy'] = { as, piece, scope: scopeOf(), from: field }
    if (!as) return
    data.setData('text/plain', piece.text)
    data.setData(CARRIED, as)
    if (drag) return
    event.preventDefault()
    if (!cut) return
    over = selected()
    if (put(edited(draft, draft.text.slice(0, all.from) + draft.text.slice(all.to), all.from, all))) leave()
  }

  function onBring(event: ClipboardEvent | DragEvent) {
    const data = 'clipboardData' in event ? event.clipboardData : event.dataTransfer
    const as = data?.getData(CARRIED)
    const words = data?.getData('text/plain').replace(/\r\n?/g, '\n')
    const scope = scopeOf()
    // A blank scope is none: back in its own field a key is as it was, and no other field knows whose it is.
    const { piece, from } = Object.values(carrying).find(one => one.scope === scope && (one.as || as ? one.as === as : one.piece.text === words)) ?? {}
    brought = piece && (from === field ? { piece, own: true } : scope ? { piece: { ...piece, references: piece.references.filter(({ sign }) => sign === '#') }, own: false } : undefined)
    // The browser types it as soon as this is heard.
    setTimeout(() => (brought = undefined))
  }

  /** Whether the field takes as much: less than it holds always, as from the person's own hands. */
  const fits = ({ draft: { text } }: Edited) => field.maxLength < 0 || text.length <= Math.max(field.maxLength, field.value.length)

  /** The field's text changed under the person's hands, or a script's. */
  function onInput(event: Event) {
    if (putting) {
      const to = putting
      putting = undefined
      stands = change(to, 'new')
      return
    }
    const caret = field.selectionEnd ?? field.value.length
    const { inputType, isComposing } = event as InputEvent
    const history = !!inputType?.startsWith('history')
    const script = !over && !history
    const was = history ? remembered(field.value, inputType) : undefined
    const to = was ? { draft: was, caret } : history || inputType === 'deleteByDrag' ? edited(draft, field.value, caret, over, false) : made(field.value, caret, inputType)
    if (inputType === 'deleteByDrag') {
      lifted = true
      setTimeout(() => (lifted = false))
    }
    // More went than the browser took, or a link came in: that is typed too, so the person can undo it.
    const more = 'from' in to && !script && !history && !isComposing && to.draft.text !== field.value
    const goes = more ? put(to) : change(to, was ? 'old' : 'new')
    over = undefined
    // An input method's words aren't words yet, but a phone's are for the list: it composes every one.
    if (goes && isComposing) tell({ on: 'typed', sought: soughtNow() })
    if (!goes || isComposing) return
    // A script in a field nobody is in, its Undo too, looks for nobody.
    if ((script || history) && !active()) leave()
    else goOn(inputType)
  }

  /** An input method is done: what it left is one change, or none where it was given up. */
  function onComposed() {
    const was = composing
    composing = undefined
    if (was?.text === draft.text) {
      if (was !== draft && !change({ draft: was, caret: field.selectionEnd ?? 0 }, 'old')) return
    } else if (was) keep()
    seek(true)
  }

  /** The text changed: what is being named now. */
  function goOn(inputType: string | undefined) {
    // Nobody is looking for a name in what they pasted.
    if (isPaste(inputType)) {
      naming = undefined
      tell({ on: 'leave' })
    } else seek(!inputType?.startsWith('history'))
  }

  const soughtNow = () => soughtAt(draft, field.selectionEnd ?? draft.text.length, seekingIn(state))

  function seek(typing: boolean) {
    const sought = soughtNow()
    if (!typing) naming = undefined
    // The person put the list away from this sign: their words stay words.
    else if (sought?.sign === '@' && sought.at === (naming?.from ?? sought.at) && !(state.is === 'put away' && state.at === sought.at && state.none === undefined))
      naming = { from: sought.at, to: sought.end }
    tell({ on: 'typed', sought })
    settle(!!naming && sought?.at === naming.from)
  }

  let told = false
  let asked: readonly Reference[] = []
  let people = asked
  function everyone() {
    const all = options().addresses ?? []
    // The same for the same, as what is made of them to find a name by is kept with them.
    if (all === asked) return people
    asked = all
    people = all.filter(({ sign }) => sign === '@')
    if (people.length < all.length && !told) {
      told = true
      console.error('desk: `addresses` are who `@` can address, so one of another sign is left out', all.find(({ sign }) => sign !== '@'))
    }
    return people
  }

  /**
   * Whom the person has typed in full they needn't choose too: the name becomes a reference as it ends, by a space or a
   * mark, by Return, or by leaving the field. Not while they are `typing` it still, nor where it is part of a longer one.
   */
  function settle(typing = false) {
    if (!naming || gone) return
    const { from, to } = naming
    const who = addressedAt(draft, from, everyone())
    const typed = typing ? to : draft.text.slice(0, to).trimEnd().length
    const part = typed !== who?.end && goesOn(draft, from, typed, everyone())
    if (typing && (part || typed === who?.end)) return
    naming = undefined
    if (!who || part || !writable()) return
    // Not the list of a sign typed right after it.
    if ((seekingIn(state)?.at ?? from) === from) tell({ on: 'leave' })
    change(withNames({ draft, caret: field.selectionEnd ?? who.end, from }, [who]), 'same')
  }

  /** The person went elsewhere, or sends what is there: whom they named in full stands. */
  function leave() {
    settle()
    naming = undefined
    tell({ on: 'leave' })
  }

  /** Whether what was last put in stands. */
  let stands = false

  /** `to` typed into the field by the browser, in place of what it has, so the person can undo it. Whether it stands. */
  function put(to: Edited): boolean {
    if (!writable() || !fits(to)) return false
    const [was, text] = [field.value, to.draft.text]
    // The same words again, of somebody else: typed all the same, for an Undo to have what to take back.
    let from = was === text ? to.from : 0
    while (was !== text && from < was.length && from < text.length && was[from] === text[from]) from++
    let rest = was === text ? text.length - to.caret : 0
    while (was !== text && rest < was.length - from && rest < text.length - from && was.at(-1 - rest) === text.at(-1 - rest)) rest++
    const words = text.slice(from, text.length - rest)
    over ??= selected()
    putting = to
    stands = false
    field.focus()
    field.setSelectionRange(from, was.length - rest)
    // The one way to type for somebody that keeps their undo. Every browser has it; one that stopped would be told here.
    if (words) document.execCommand?.('insertText', false, words)
    else document.execCommand?.('delete')
    if (putting && !gone) {
      field.setRangeText(words, from, was.length - rest, 'end')
      field.dispatchEvent(new (globalThis.InputEvent ?? Event)('input', { bubbles: true, inputType: 'insertReplacementText' }))
    }
    putting = undefined
    over = undefined
    if (stands) reveal()
    return stands
  }

  /** Scrolls the field to its caret, as typing does and what a script types doesn't. */
  function reveal() {
    // Words with nothing in them to mark are drawn too, for as long as their caret is looked for.
    const bare = !marks.firstChild
    if (bare) drawMarks(true)
    let left = field.selectionEnd ?? 0
    const range = document.createRange()
    for (const part of marks.childNodes) {
      const text = part.firstChild ?? part
      const length = text.textContent!.length
      if (left <= length) {
        range.setStart(text, left)
        break
      }
      left -= length
    }
    const [at, box] = [range.getBoundingClientRect?.(), marks.getBoundingClientRect()]
    if (bare) marks.replaceChildren()
    if (!at) return
    field.scrollLeft += Math.max(at.right + 1 - box.right, 0) + Math.min(at.left - box.left, 0)
    field.scrollTop += Math.max(at.bottom - box.bottom, 0) + Math.min(at.top - box.top, 0)
  }

  /* ── The marks ── */

  const marked = new Map<Element, PlacedReference>()

  function drawMarks(all = false) {
    stand()
    const sought = seekingIn(state)
    // The field's text reads the same with a name in it or the words alone, so which are names is its description.
    const linked = draft.references.length ? `Linked: ${draft.references.map(({ sign, name }) => sign + name).join(', ')}` : ''
    if (names.textContent !== linked) names.textContent = linked
    describe(!!linked)
    marks.replaceChildren()
    marked.clear()
    if (!draft.references.length && !sought && !all) return
    let from = 0
    // The sign being typed after is marked too, unseen: the list is placed beside it.
    const places: { at: number; end: number; reference?: PlacedReference }[] = draft.references.map(reference => ({ at: reference.at, end: reference.end, reference }))
    if (sought) places.push({ at: sought.at, end: sought.at + 1 })
    for (const { at, end, reference } of places.sort((a, b) => a.at - b.at)) {
      const mark = make('span', reference ? 'desk-reference-mark' : 'desk-reference-sign')
      mark.textContent = draft.text.slice(at, end)
      marks.append(draft.text.slice(from, at), mark)
      if (reference) marked.set(mark, reference)
      from = end
    }
    // A last line that is empty still has its height.
    marks.append(draft.text.slice(from) + '\u200b')
    fit()
  }

  /** Where the marks were last placed, and in what type. */
  let placed = ''
  let frame: number | undefined
  /** The field has no box of its own, so its marks would be left behind: none are shown. */
  let alone = false
  /** That was said, once. */
  let saidAlone = false
  /** Placed again with the marks, where the list is open. */
  let placeList: (() => void) | undefined

  /** Lays the marks over the field's text, in its type. */
  function fit() {
    stand()
    if (!marks.firstChild) return
    // Asked of the marks: a table cell is the field's own offset parent, positioned or not. The page's body is anybody's.
    // Asked each time, as the page may give it a box later. Unseen, they still find the caret for `reveal`.
    const box = marks.offsetParent
    alone = !!box && (box !== field.parentElement || (box === document.body && getComputedStyle(box).position === 'static'))
    marks.style.visibility = alone ? 'hidden' : ''
    if (alone && !saidAlone) {
      saidAlone = true
      console.error('desk: a field with references needs a box of its own around it, with `position: relative`, or its marks would be left behind as it moves, so none are shown', field)
    }
    const type = getComputedStyle(field)
    let [left, top, width, height] = [field.clientLeft, field.clientTop, field.clientWidth, field.clientHeight]
    if (oneLine) {
      // An input's words scroll inside its padding, in the middle of its box, however tall that is. Browsers don't agree
      // on whether its client box has the padding in it, so none of that is asked.
      const inset = (side: 'Left' | 'Top' | 'Right' | 'Bottom') => parseFloat(type[`border${side}Width`]) + parseFloat(type[`padding${side}`]) || 0
      left = inset('Left')
      top = inset('Top')
      width = field.offsetWidth - left - inset('Right')
      height = field.offsetHeight - top - inset('Bottom')
    }
    const style: Record<string, string> = Object.fromEntries(TYPE.map(name => [name, type[name]]))
    // Inside the field's border, and short of its scroll bar.
    Object.assign(style, { left: `${field.offsetLeft + left}px`, top: `${field.offsetTop + top}px`, width: `${width}px`, height: `${height}px` })
    if (oneLine) Object.assign(style, { padding: '0', lineHeight: `${height}px`, whiteSpace: 'pre' })
    const now = Object.values(style).join()
    if (now !== placed) {
      placed = now
      Object.assign(marks.style, style)
      placeList?.()
    }
    marks.scrollTop = field.scrollTop
    marks.scrollLeft = field.scrollLeft
  }

  /**
   * Fits them again in the next frame, once however much changes before it. Not at once: what is placed while sizes are
   * being told can change one of them again, and the page hears of that as an error.
   */
  function soon() {
    frame ??= requestAnimationFrame(() => {
      frame = undefined
      if (!gone) fit()
    })
  }
  // Its padding can change either box and leave the other as it was.
  const sizes = typeof ResizeObserver === 'undefined' ? [] : (['content-box', 'border-box'] as const).map(box => {
    const observer = new ResizeObserver(soon)
    observer.observe(field, { box })
    return observer
  })

  /* ── The list ── */

  function tell(event: ListEvent) {
    if (gone) return
    const was = state
    state = next(was, event)
    if (state === was) return
    const [before, now] = [seekingIn(was), seekingIn(state)]
    const same = before && now && before.at === now.at && before.sign === now.sign && before.words === now.words
    const to = state
    if (!same) stopLooking()
    // Giving up is the page's own code, which may have done anything.
    if (gone || state !== to) return
    if (before?.at !== now?.at) drawMarks()
    // Asked before the list is drawn: what is known at once is shown at once.
    if (now && !same) look(now)
    else drawList()
  }

  function stopLooking() {
    const stop = giveUp
    giveUp = undefined
    if (slow !== true) clearTimeout(slow)
    clearTimeout(tooSlow)
    slow = undefined
    try {
      stop?.()
    } catch (error) {
      console.error('desk: a reference lookup could not be given up', error)
    }
  }

  function takesLong() {
    if (slow !== true) clearTimeout(slow)
    slow = true
    drawList()
  }

  function look({ sign, words, at }: Sought) {
    const asked = state
    let wanted = true
    slow = setTimeout(takesLong, SLOW)
    tooSlow = setTimeout(() => {
      if (!shownIn(state).length || state.is === 'looking') tell({ on: 'answer', answer: { choices: [], note: 'Suggestions are taking too long. Keep typing to try again.' } })
    }, TOO_SLOW)
    let stop: ReturnType<ReferenceLookup> = undefined
    giveUp = () => {
      wanted = false
      stop?.()
    }
    const answer = (to: ReferenceAnswer) => {
      if (!wanted) return
      if (!to.more) {
        if (slow !== true) clearTimeout(slow)
        clearTimeout(tooSlow)
      }
      tell({ on: 'answer', answer: to })
    }
    try {
      const end = options().lookup({ sign, words, first: !draft.text.slice(0, at).trim() }, answer)
      // An answer given at once can end the search already (nothing has this name).
      if (wanted) stop = end
      else end?.()
    } catch (error) {
      console.error('desk: a reference lookup failed', error)
      answer({ choices: [], note: 'Suggestions aren’t available right now. Keep typing to try again.' })
    }
    if (state === asked) drawList()
  }

  function drawList() {
    const choices = shownIn(state)
    const active = activeIn(state)
    const answer = state.is === 'answered' ? state.answer : undefined
    const looking = state.is === 'looking' || !!(answer?.more && !choices.length && !answer.note)
    const open = !!seekingIn(state)
    list.replaceChildren(...choices.map((choice, i) => row(choice, i, choice === active)))
    list.hidden = !choices.length
    // Nothing to show yet, and no time to say so.
    panel.toggleAttribute('data-waiting', looking && !choices.length && slow !== true)
    // Kept while the next letters' choices are looked for, as the choices are.
    if (answer || !choices.length) path.textContent = answer?.within?.join(' › ') ?? ''
    path.hidden = !path.textContent
    note.textContent = answer?.note ?? (looking ? (slow === true ? 'Looking…' : '') : choices.length ? '' : 'No matches. Keep typing, or press Escape to close this.')
    note.hidden = !note.textContent
    const saying = !open ? '' : answer && !looking ? [path.textContent, choices.length ? counted(choices.length) : '', note.textContent].filter(Boolean).join('. ') : note.textContent || said.textContent
    if (said.textContent !== saying) said.textContent = saying
    if (open && !closeList) openList()
    if (!open) closeList?.()
    const at = active && open ? choices.indexOf(active) : -1
    name('aria-controls', open && choices.length ? list.id : undefined)
    name('aria-activedescendant', at < 0 ? undefined : `${id}-${at}`)
    if (combobox) name('aria-expanded', String(open && !!choices.length))
    // An id says nothing out of a shadow root, where the list is: the elements themselves do.
    if (open && shadowOf(field)) {
      field.ariaControlsElements = choices.length ? [list] : null
      field.ariaActiveDescendantElement = list.children[at] ?? null
    }
    list.children[at]?.scrollIntoView?.({ block: 'nearest' })
  }

  function row(choice: ReferenceChoice, i: number, active: boolean) {
    const option = make('div', 'desk-reference-option')
    option.id = `${id}-${i}`
    option.setAttribute('role', 'option')
    option.setAttribute('aria-selected', String(active))
    option.toggleAttribute('data-active', active)
    // One of the last answer's, for other words: shown, so the list doesn't blink, and not to be taken.
    if (state.is === 'looking') option.setAttribute('aria-disabled', 'true')
    const words = option.appendChild(make('span', 'desk-reference-words'))
    const title = words.appendChild(make('span', 'desk-reference-name'))
    title.dir = 'auto'
    title.textContent = choice.name
    if (choice.detail) words.appendChild(make('span', 'desk-reference-detail')).textContent = choice.detail
    if (choice.kind) option.appendChild(make('span', 'desk-reference-kind')).textContent = choice.kind
    // The press that ends on it chooses it, as a menu's does; the panel keeps the focus in the text meanwhile.
    option.addEventListener('click', () => {
      if (state.is !== 'answered') return
      const { sought } = state
      if (composing) {
        // Every browser ends it as the field loses the focus, which the choice gives back.
        ending = true
        field.blur()
        if (composing) onComposed()
        ending = false
      }
      take(sought, choice.insert)
    })
    return option
  }

  function openList() {
    delete panel.dataset.side
    // A modal dialog is over all of the body, and nothing out of it can be pressed. In one, the list is over the page as the
    // dialog is, so that nothing of the dialog's moves it or cuts it off.
    let over: Element | null | undefined = field
    while (over && !isModal(over)) over = over.parentElement ?? shadowOf(over)?.host
    ;(over ?? document.body).append(panel)
    if (over && panel.showPopover) {
      panel.popover = 'manual'
      panel.showPopover()
    } else panel.removeAttribute('popover')
    panel.dir = getComputedStyle(field).direction
    const anchor = () => (alone ? null : marks.querySelector<HTMLElement>('.desk-reference-sign')) ?? field
    // On the side it opened on for as long as it is open: one that grew would jump over the text otherwise.
    const place = () => placePopover(anchor(), panel, panel.dataset.side === 'above' ? 'above' : 'below', panel.dir === 'rtl' ? 'end' : 'start', 4, innerHeight * 0.4)
    placeList = place
    const unfollow = followAnchor({ current: panel }, place, { anchor: field, control: () => openedFrom(field), onHidden: leave, content: list })
    const closeLayer = openLayer(id, () => {
      naming = undefined
      tell({ on: 'dismiss' })
    })
    closeList = () => {
      closeList = placeList = undefined
      unfollow()
      closeLayer()
      panel.remove()
    }
  }

  function take({ at, rest }: Pick<Sought, 'at' | 'rest'>, choice: ReferenceChoice['insert']) {
    if (typeof choice !== 'string' && !canWrite(choice)) console.error('desk: not a reference that can be written, so its name goes in as words', choice)
    if (!writable()) return leave()
    // In place of all that was typed for it, also what the caret went back over.
    const to = inserted(draft, at, draft.text.length - rest, choice)
    if (!fits(to)) return tell({ on: 'answer', answer: { ...(state.is === 'answered' ? state.answer : { choices: [] }), note: 'That doesn’t fit: this field takes no more.' } })
    const { name = '', detail } = (state.is === 'answered' && state.answer.choices.find(({ insert }) => insert === choice)) || {}
    naming = undefined
    tell({ on: 'leave' })
    if (!put(to)) return
    if (typeof choice === 'string' && choice.endsWith(':')) seek(true)
    else said.textContent = `${name || (typeof choice === 'string' ? choice : choice.name)}${detail ? `, ${detail}` : ''}, added`
  }

  /* ── The person ── */

  function onKeyDown(event: KeyboardEvent) {
    // On its way to the field: this one's, before the sheet or popover around it hears the key.
    // Out of a closed shadow root only its host is said.
    const [at] = event.composedPath()
    const root = shadowOf(field)
    if (at !== field && !(root && at === root.host && root.activeElement === field)) return
    const ours = () => {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    if (event.key === 'Enter' && event.repeat && held) return ours()
    held = false
    // An input method's own. Safari ends the composition before the Return that confirms it, whose keyCode still says so.
    if (event.isComposing || event.keyCode === 229 || event.shiftKey) return
    const { key } = event
    const modified = event.altKey || event.ctrlKey || event.metaKey
    if (modified && key !== 'Enter') return
    if (event.altKey && options().onInspect && inspect((at, end, caret) => at < caret && caret <= end)) return ours()
    const sought = seekingIn(state)
    // Whom they typed in full is who they mean, though a longer name is listed too, and this Return is the field's:
    // unless they have said nothing yet, when it only puts the name in, to go on from.
    const typed = key !== 'Enter' || (state.is === 'answered' && state.moved) ? undefined : !sought ? naming : naming?.from === sought.at ? { from: sought.at, to: sought.end } : undefined
    const who = typed && addressedAt(draft, typed.from, everyone())
    const named = who?.end === typed?.to ? who : undefined
    const says = !!named && saysMore(draft, named)
    const whole = named && !modified && (sought || !says) && {
      at: named.at,
      rest: sought?.rest ?? draft.text.length - named.end,
      insert: { sign: named.sign, kind: named.kind, key: named.key, name: named.name },
    }
    // A field it fills has no room to go on from it, so with no list to say so this Return is the field's.
    if (whole && ((sought && !says) || fits(inserted(draft, whole.at, draft.text.length - whole.rest, whole.insert)))) {
      ours()
      held = true
      take(whole, whole.insert)
    } else if (!sought) {
      // A Return that is the field's may send what is in it, or act on it: whom it names in full is named by then. With no
      // list there is none to close, and one the person put away stays so.
      if (key === 'Enter') settle()
    } else if ((key === 'ArrowDown' || key === 'ArrowUp') && state.is === 'answered' && state.answer.choices.length) {
      ours()
      tell({ on: 'step', by: key === 'ArrowDown' ? 1 : -1 })
    } else if (key === 'Enter' || key === 'Tab') {
      const whose = returnIn(state, key)
      if (named || whose === 'pass' || (modified && whose === 'take')) return leave()
      ours()
      held = key === 'Enter'
      const choice = activeIn(state)
      if (whose === 'take' && choice) take(sought, choice.insert)
      // A press that does nothing yet says why at once.
      else if (slow !== true) takesLong()
    } else if (key === 'Backspace' && field.selectionStart === field.selectionEnd && sought.words.endsWith(':') && state.is === 'answered' && state.answer.within?.length) {
      // Back out of the last part of a path, in one press as it was chosen.
      ours()
      const { at, end, words } = sought
      const from = at + 1 + words.lastIndexOf(':', words.length - 2) + 1
      if (put(edited(draft, draft.text.slice(0, from) + draft.text.slice(end), from))) seek(true)
    }
  }

  /** The caret moved without typing: the list follows it within its words, and closes as it leaves them. */
  function onCaret() {
    const sought = seekingIn(state)
    if (!(sought || naming) || composing || putting || !active()) return
    const now = field.selectionStart === field.selectionEnd ? soughtNow() : null
    // Past all that was typed for it is elsewhere too, though a name could go on over what stands there.
    const typed = sought ? draft.text.length - sought.rest : naming!.to
    if (now?.at !== (sought?.at ?? naming!.from) || now.end > typed) leave()
    else if (sought && now.end !== sought.end) tell({ on: 'typed', sought: now })
  }

  /** Shows what the reference the caret is `on` names. Whether there is one. */
  function inspect(on: (at: number, end: number, caret: number) => boolean): boolean {
    const caret = field.selectionStart
    if (caret === null || caret !== field.selectionEnd) return false
    const [mark, reference] = [...marked].find(([, { at, end }]) => on(at, end, caret)) ?? []
    if (!mark || !reference) return false
    const { sign, kind, name, key } = reference
    // With no marks shown, what is said of one is said beside the field.
    options().onInspect?.({ sign, kind, name, key }, alone ? field : mark)
    return true
  }

  const listening: (() => void)[] = []
  const on = <E extends Event>(target: EventTarget, type: string, hear: (event: E) => void, capture = false) => {
    target.addEventListener(type, hear as EventListener, capture)
    listening.push(() => target.removeEventListener(type, hear as EventListener, capture))
  }
  on(field, 'beforeinput', onBeforeInput)
  on(field, 'input', onInput)
  on(field, 'compositionstart', () => (composing = draft))
  // An input method that ends its words in place says so here, and in no input event after.
  on(field, 'compositionend', onComposed)
  on(window, 'keydown', onKeyDown, true)
  on(field, 'keyup', () => (held = false))
  on(field, 'focus', () => (entered = true))
  on(field, 'blur', () => ending || leave())
  // A command that acts on what the field shows, run from a menu or a shortcut, which never takes the focus.
  on(field, WILL_PERFORM, leave)
  on(field, 'click', () => inspect((at, end, caret) => at < caret && caret < end))
  on(field, 'scroll', () => fit())
  for (const type of ['copy', 'cut', 'dragstart']) on(field, type, onCarry)
  for (const type of ['paste', 'drop']) on(field, type, onBring)
  // Emptied once all have heard of it, with no input event.
  if (field.form) on(field.form, 'reset', event => setTimeout(() => !gone && !event.defaultPrevented && field.value !== draft.text && onInput(event)))
  on(document, 'selectionchange', onCaret)
  // One in a shadow root is told of only here.
  on(field, 'selectionchange', onCaret)
  on(panel, 'pointerdown', event => event.preventDefault())
  on(panel, 'mousedown', event => event.preventDefault())
  // What can set its text otherwise and leave it its size: a style for a window this wide, and one that came while nobody was in it.
  on(window, 'resize', fit)
  on(field, 'focus', () => {
    describe(!!draft.references.length)
    fit()
  })

  show({ draft, caret: field.value === draft.text ? (field.selectionEnd ?? 0) : draft.text.length })
  keep()
  /** The value the app last gave, while the draft is still that one: written otherwise than here, it is no change. */
  let given = { value, draft }

  return {
    set(to) {
      const is = (one: Draft) => (to === given.value && one === given.draft) || to === valueOf(one)
      if (is(draft)) return
      if (before && is(before.draft)) {
        // The app turned the change down: all is as it was, the list and what it looks for too.
        const { selected: { from, to: end } } = before
        ;({ past, shown } = before)
        show({ draft: before.draft, caret: end })
        if (active()) field.setSelectionRange(from, end)
        return
      }
      naming = undefined
      tell({ on: 'leave' })
      const put = read(to)
      show({ draft: put, caret: put.text.length })
      past = []
      keep()
      given = { value: to, draft }
    },
    start(sign) {
      if (!writable()) return
      const at = (entered ? field.selectionStart : null) ?? field.value.length
      const end = (entered ? field.selectionEnd : null) ?? at
      const gap = at && !/\s$/u.test(draft.text.slice(at - 1, at)) ? ' ' : ''
      if (put(edited(draft, draft.text.slice(0, at) + gap + sign + draft.text.slice(end), at + gap.length + 1, { from: at, to: end }))) seek(true)
    },
    detach() {
      tell({ on: 'leave' })
      gone = true
      // Taken away by its own lookup as the list was closing, the list is still there.
      closeList?.()
      listening.forEach(stop => stop())
      for (const one of sizes) one.disconnect()
      describe(false)
      // Its copy is only words now, for any field but one of its scope.
      for (const one of Object.values(carrying)) if (one.from === field) one.from = undefined
      marks.remove()
      said.remove()
      names.remove()
      for (const attribute of [...wrote.keys()]) name(attribute)
    },
  }
}
