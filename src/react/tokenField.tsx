import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { WILL_PERFORM } from '../core/commands.js'
import type {
  ClipboardEvent as ReactClipboardEvent,
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from 'react'
import { useContextMenu } from './contextMenu.js'
import { useDragSource, useDropTarget } from './dnd.js'
import type { DraggableResult } from './dnd.js'
import { lineKey } from './direction.js'
import { DragContext, DragProvider, dragged } from './dragContext.js'
import type { Drag } from './dragContext.js'
import { useLayer } from './layers.js'
import { observeSize, useControlList } from './place.js'
import type { MenuItem } from './MenuBar.js'

/*
 * A FIELD OF TOKENS: each item typed (an address, a person, a tag) becomes one block, as in a mail app's To and Cc,
 * so nobody has to know that commas separate items. See HIG.md §6, Token fields.
 *
 * WHAT IS COMMITTED IS EXACTLY WHAT THE PERSON CHOSE. A suggestion is taken only by an explicit choice: Return or Tab
 * while the keyboard has it highlighted, or a click on it. The list opens with nothing highlighted; the arrows only move
 * the highlight; the highlight clears whenever the typed text changes, so one from earlier text is never taken for new
 * text; the pointer hovering an option only shows it, and never sets what Return or Tab would take. A separator, leaving
 * the field, or Escape and then leaving, keeps the text as typed, as does a command that acts on the form (one the app
 * marks `endsEditing`, e.g. Send), which then sees the tokens. Nothing is ever completed inline. (A well-known mail
 * app locks in a wrong suggested address; this is the rule that keeps that from happening here.)
 *
 * The item type is the app's: it says how text becomes items (`parse`), how an item reads (`format`, `fullText`), and
 * what is wrong with one (`validate`). A bad item is still an item: drawn in the bad colour with its reason, never
 * refused or dropped.
 */

/** The drag type token fields share by default: To, Cc and Bcc pass tokens to each other under it. */
export const TOKEN_DRAG = 'desk.token'

/**
 * What a token field carries when a token is dragged (`Drag.payload`, under the field's `dragType`). The field it is
 * dropped on, once it accepts the drop, inserts `items` and, once it has redrawn with them, calls `take`, which removes
 * them from the field they came from. An app's own drop target that takes tokens does the same. A field refuses a drop
 * with `accept`; a target that takes the change but doesn't keep it still takes the tokens from their source.
 */
export interface TokenDrag<T> {
  readonly items: readonly T[]
  /** Which tokens they are in the field they come from, opaque: of two equal items, only the one carried goes. */
  readonly ids: readonly number[]
  /** The field they come from, an opaque id: a field dropped on itself moves them instead. */
  readonly field: string
  /** Removes the items from the field they came from, those still there. */
  readonly take: () => void
}

/** What a token's menu acts on: that token, even beside an equal one. */
export interface TokenMenuContext<T> {
  /** Removes this token. */
  readonly remove: () => void
  /** Puts `items` in this token's place; nothing once the token is gone. */
  readonly replace: (items: readonly T[]) => void
}

export interface TokenFieldProps<T> {
  /** Every field has a visible label: the group's name and the text input's. */
  readonly label: string
  /** Keep the label for assistive technology, hide it on screen. */
  readonly labelHidden?: boolean
  readonly value: readonly T[]
  readonly onChange: (items: T[]) => void
  /**
   * Text to items: what is typed, pasted or edited. Several items in one text (`a@x.org, b@x.org`) make several
   * tokens. Non-blank text that gives no item at all stays as text: the field never drops what was typed.
   */
  readonly parse: (text: string) => T[]
  /** A token's label: a person's name. */
  readonly format: (item: T) => string
  /**
   * An item's whole value, shown on hover and focus when it differs from the label (`Ada <ada@x.org>`). It is also
   * the text editing a token starts from, so `parse(fullText(item))` should give the item back. `format` when left out.
   */
  readonly fullText?: (item: T) => string
  /** What is wrong with an item, said so the person can fix it, or null. A failing item is still a token. */
  readonly validate?: (item: T) => string | null
  /** Suggestions for the text typed so far. May be async; an answer for older text never replaces a newer one. */
  readonly suggest?: (text: string) => readonly T[] | Promise<readonly T[]>
  /**
   * A suggestion's second line: the address alone, or how the person was found ("Mum (Robin Sample)"). `''` draws none;
   * `undefined` (or leaving it out) draws `fullText` when it differs from the label. Read with the label as its name.
   */
  readonly suggestionDetail?: (item: T) => string | undefined
  /** A picture before each suggestion (an avatar: a photo or initials), drawn 24px. Decorative: never read. */
  readonly suggestionIcon?: (item: T) => ReactNode
  /**
   * A token's colour (any CSS colour: a person's, as their initials circle has), or undefined for none. Desk draws it as
   * a pale fill that keeps the label and × 4.5:1 in light and dark, and leaves it off a bad, selected or focused token.
   */
  readonly tokenTint?: (item: T) => string | undefined
  /** Mark the typed letters in each suggestion's label and second line, as a search list does. */
  readonly markMatch?: boolean
  /** A token's menu: right-click, a long press, the Menu key or Shift+F10. `token` acts on this token alone. */
  readonly tokenMenu?: (item: T, token: TokenMenuContext<T>) => readonly MenuItem[]
  /** Plain text for the clipboard when tokens are copied or cut. Default: each `fullText`, joined with ", ". */
  readonly copyText?: (items: readonly T[]) => string
  /**
   * The text typed and not yet a token, as it changes. For a command that acts on the form: Send enabled while the
   * field holds items or typed text (`to.length > 0 || typed.trim() !== ''`), as choosing it makes the text tokens.
   */
  readonly onTextChange?: (text: string) => void
  /** An example of what goes here, shown while the field holds nothing. Never the label. */
  readonly placeholder?: string
  readonly disabled?: boolean
  readonly help?: ReactNode
  /**
   * The drag type tokens carry (`TokenDrag` is the payload). Fields that share it pass tokens to each other: give
   * To, Cc and Bcc the same one, and fields of another kind of item another. `null` turns dragging off.
   */
  readonly dragType?: string | null
  /**
   * What makes an item the same one when the app makes it anew (an address): a token then keeps its edit, selection
   * and focus through a value rebuilt in another order. Without it, the same object, then the same place, decide.
   */
  readonly itemKey?: (item: T) => string | number
  /** Whether tokens dropped from another field may come in. Refused, both fields stay as they were. */
  readonly accept?: (items: readonly T[]) => boolean
}

/** A token field, with a place for drags of its own if nothing above it provides one. */
export function TokenField<T>(props: TokenFieldProps<T>) {
  // Tokens drag between fields under one DragProvider (a DeskProvider is one); alone, a field still drags within itself.
  return useContext(DragContext) ? <Field {...props} /> : <DragProvider><Field {...props} /></DragProvider>
}

/** The keys that type a separator. A typed separator never shows: it makes a token. */
const SEPARATOR_KEYS = new Set([',', ';'])
const SEPARATOR = /[,;]/

/*
 * WHICH TOKEN IS WHICH. Every token has an id that stays with it while the value changes: its edit, the selection, the
 * focus, a drag and a menu all hold ids, never places or items, so none of them can land on another token (two equal
 * items, a token moved or taken from under them). A place is read from an id only at the moment it is used.
 */

interface Ids<T> {
  readonly items: readonly T[]
  readonly ids: readonly number[]
}

/**
 * Ids for `next`, from `prev`'s: the same object (at the same place first), then the same `itemKey` if given, else the
 * same place if nothing else took that place's id (an item made anew where it was), else a new id. Exported for its tests.
 */
export function reconcileIds<T>(next: readonly T[], prev: Ids<T>, fresh: () => number, itemKey?: (item: T) => string | number): number[] {
  const ids: (number | undefined)[] = []
  const used = new Set<number>()
  // Each way of matching in one pass (desk#470): the old places of each key, earliest first, and how far into them
  // are taken, so the first not yet taken is found without scanning them all again for every token.
  const match = (key: (item: T) => unknown, anywhere = true) => {
    const places = new Map<unknown, number[]>()
    const from = new Map<unknown, number>()
    prev.items.forEach((old, j) => {
      const k = sameKey(key(old))
      places.get(k)?.push(j) ?? places.set(k, [j])
    })
    next.forEach((item, i) => {
      if (ids[i] !== undefined) return
      const k = sameKey(key(item))
      let at = i < prev.items.length && !used.has(i) && Object.is(sameKey(key(prev.items[i] as T)), k) ? i : -1
      if (at < 0 && anywhere) {
        const list = places.get(k) ?? []
        let n = from.get(k) ?? 0
        while (n < list.length && used.has(list[n]!)) n++
        from.set(k, n)
        at = list[n] ?? -1
      }
      if (at < 0) return
      used.add(at)
      ids[i] = prev.ids[at]
    })
  }
  match(item => item)
  // With `itemKey`, a different key is a different item, even in the same place.
  if (itemKey) match(itemKey)
  else match(() => 0, false)
  return next.map((_, i) => ids[i] ?? fresh())
}

/** A Map key that tells what Object.is tells: a Map takes -0 for 0, which Object.is does not. */
const MINUS_ZERO = Symbol('-0')
const sameKey = (value: unknown) => (Object.is(value, -0) ? MINUS_ZERO : value)

interface Selection {
  readonly anchor: number
  readonly focus: number
  readonly ids: readonly number[]
}

interface Editing {
  readonly id: number
  readonly text: string
  readonly startText: string
}

/** Whose text a suggestion list is for: the field's own text, or the token being edited. */
type Owner = 'main' | { readonly edit: number }

const sameOwner = (a: Owner, b: Owner) => (a === 'main' || b === 'main' ? a === b : a.edit === b.edit)

interface Suggestions<T> {
  readonly owner: Owner
  readonly forText: string
  /** The ask it answers: any later ask, or the list closing, makes it stale. */
  readonly generation: number
  readonly items: readonly T[]
  /** The keyboard's highlight, -1 for none. Only the arrows set it; the pointer never does. */
  readonly active: number
  readonly open: boolean
}

/** Where focus goes once the field has drawn: a token (by id), the text (its caret at the start, or its end), or the token being edited. */
type FocusTarget = number | 'input' | 'end' | 'edit'

const NO_ITEMS = (): readonly MenuItem[] => []

/*
 * Copy, Cut and Paste on tokens, which are no text: the key arms a listener for the clipboard event the browser sends
 * for it, which carries the app's plain text instead of whatever the page has selected. A browser that sends none (Safari
 * with nothing selected) writes through the async clipboard instead, where it can.
 */
function onClipboard(type: 'copy' | 'cut' | 'paste', run: (data: DataTransfer | null) => void, fallback?: () => void) {
  let done = false
  const on = (event: Event) => {
    done = true
    event.preventDefault()
    run((event as ClipboardEvent).clipboardData ?? null)
  }
  document.addEventListener(type, on, { capture: true, once: true })
  setTimeout(() => {
    document.removeEventListener(type, on, { capture: true })
    if (!done) fallback?.()
  }, 0)
}

const tokenSelector = (tokenId: number) => `[data-token-id="${tokenId}"]`

function Field<T>({
  label,
  labelHidden,
  value,
  onChange,
  parse,
  format,
  fullText = format,
  validate,
  suggest,
  suggestionDetail,
  suggestionIcon,
  tokenTint,
  markMatch = false,
  tokenMenu,
  copyText,
  placeholder,
  onTextChange,
  disabled = false,
  help,
  dragType = TOKEN_DRAG,
  itemKey,
  accept,
}: TokenFieldProps<T>) {
  const id = useId()
  const labelId = `${id}-label`
  const inputId = `${id}-input`
  const listId = `${id}-suggestions`
  const helpId = `${id}-help`
  const optionId = (index: number) => `${id}-option-${index}`

  const wrap = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const editInput = useRef<HTMLInputElement>(null)

  // The app's latest onChange, for handlers that run later (a cut the clipboard event finishes).
  const latest = useRef(onChange)
  latest.current = onChange

  /*
   * The ids, matched to a new value as it is drawn (pure and repeatable: drawn twice, the second finds them made). A
   * change the field made itself proposed its ids with it, used once, for the next new value and only if it describes
   * it: the same keys (`itemKey`, else `fullText`) at every place, whenever it comes. Else the value is matched against
   * what is on screen.
   */
  const counter = useRef(0)
  // Ids start at 1: none is ever 0, or used twice.
  const fresh = () => ++counter.current
  const proposed = useRef<Ids<T> | null>(null)
  const known = useRef<Ids<T> | null>(null)
  if (known.current?.items !== value) {
    const offer = proposed.current
    const key = itemKey ?? fullText
    const was = known.current
    proposed.current = null
    const fits = offer?.items.length === value.length && value.every((item, i) => Object.is(key(item), key(offer.items[i] as T)))
    known.current = { items: value, ids: fits ? offer.ids : was ? reconcileIds(value, was, fresh, itemKey) : value.map(fresh) }
  }
  const ids = known.current.ids
  const indexOf = (tokenId: number) => known.current!.ids.indexOf(tokenId)
  const itemOf = (tokenId: number) => known.current!.items[indexOf(tokenId)]

  /** Every change the field makes: the items, each with the id it keeps. */
  const change = (next: (readonly [T, number])[]) => {
    const items = next.map(pair => pair[0])
    proposed.current = { items, ids: next.map(pair => pair[1]) }
    latest.current(items)
  }
  const pairs = () => known.current!.items.map((item, i) => [item, known.current!.ids[i] as number] as const)
  /**
   * `items` in the place of the tokens `gone` (the first of them still there), else at the end; nothing when none of
   * `gone` is there and there is nothing to add. The first item keeps the id `keep` if given.
   */
  const splice = (gone: readonly number[], items: readonly T[], keep?: number) => {
    const all = pairs()
    const at = all.findIndex(pair => gone.includes(pair[1]))
    if (at < 0 && !items.length) return
    const rest = all.filter(pair => !gone.includes(pair[1]))
    rest.splice(at < 0 ? rest.length : at, 0, ...items.map((item, k) => [item, k || keep === undefined ? fresh() : keep] as const))
    change(rest)
  }
  const without = (gone: readonly number[]) => splice(gone, [])

  const [text, setTextState] = useState('')
  const textRef = useRef('')
  const textHeard = useRef(onTextChange)
  textHeard.current = onTextChange
  const setText = (next: string) => {
    const was = textRef.current
    textRef.current = next
    setTextState(next)
    if (next !== was) textHeard.current?.(next)
  }
  const [editingState, setEditingState] = useState<Editing | null>(null)
  const editingRef = useRef<Editing | null>(null)
  const setEditing = (next: Editing | null) => {
    editingRef.current = next
    setEditingState(next)
  }
  // An edit whose token is gone draws nothing; an effect below ends it.
  const editing = editingState && ids.includes(editingState.id) ? editingState : null

  const [selectionState, setSelection] = useState<Selection | null>(null)
  const [focusedToken, setFocusedToken] = useState<number | null>(null)
  const pendingFocus = useRef<FocusTarget | null>(null)
  // The edit whose input has the focus, by id, as focusedToken is for tokens.
  const editFocused = useRef<number | null>(null)
  // The ids last drawn, to find where a focused token that went was.
  const drawn = useRef<readonly number[]>(ids)

  // The selection as it stands: tokens gone leave it; its anchor gone, it anchors on its focus.
  const selected = ids.filter(tokenId => selectionState?.ids.includes(tokenId))
  const [anchorLeft, focusLeft] = [selectionState?.anchor, selectionState?.focus].map(tokenId => (selected.includes(tokenId as number) ? tokenId : undefined))
  const selectionFocus = focusLeft ?? anchorLeft ?? selected[0]
  const selectionAnchor = anchorLeft ?? selectionFocus
  const selectedCount = selected.length

  /*
   * THE LIST: one at a time, for the text of its owner. An answer is taken only for the ask it answers, and only while
   * its owner is still there; a choice from it commits only to that owner, and to nothing once the owner is gone.
   */

  // What the polite live region says when nothing is selected: said once, then cleared, so a repeat is said again.
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 5000)
    return () => clearTimeout(timer)
  }, [notice])
  // Anything the person does in the field: the notice has been said.
  const acted = () => setNotice('')
  const [list, setListState] = useState<Suggestions<T> | null>(null)
  const listRef = useRef<Suggestions<T> | null>(null)
  const setList = (next: Suggestions<T> | null) => {
    listRef.current = next
    setListState(next)
  }
  const generation = useRef(0)
  /*
   * The list's count, said in the live region as the list opens and as its count changes ("4 suggestions", "No
   * suggestions"), never again while it stays the same, so typing on through the same answers says nothing more.
   */
  const counted = useRef<number | null>(null)
  const countWords = (count: number) => (count === 0 ? 'No suggestions' : count === 1 ? '1 suggestion' : `${count} suggestions`)
  const sayCount = (count: number) => {
    if (counted.current === count) return
    counted.current = count
    setNotice(countWords(count))
  }
  // The count, once the list is gone, leaves the region too, so the same count said on reopening is new text a
  // screen reader hears. Any other notice said since stays.
  const forgetCount = () => {
    const was = counted.current
    counted.current = null
    if (was !== null) setNotice(now => (now === countWords(was) ? '' : now))
  }
  // A suggestion Tab took in the token being edited: its blur, which Tab causes, commits it, if the list is still as Tab
  // saw it. A Tab that moved no focus can't have a later blur take it once anything changed.
  const tabTook = useRef<{ generation: number; active: number; item: T } | null>(null)

  const live = (owner: Owner) => {
    const now = editingRef.current
    return owner === 'main' ? now === null : now?.id === owner.edit && indexOf(owner.edit) >= 0
  }

  const closeList = () => {
    // Anything still on its way is for text that is gone.
    generation.current++
    forgetCount()
    const now = listRef.current
    if (now) setList({ ...now, open: false, active: -1 })
  }

  const ask = (owner: Owner, typed: string) => {
    const asking = ++generation.current
    const now = listRef.current
    if (!suggest || !typed.trim()) {
      forgetCount()
      return setList(null)
    }
    if (now) setList({ ...now, active: -1 })
    Promise.resolve(suggest(typed)).then(
      found => {
        // A later keystroke wins: an answer for older text, or for an owner gone, is dropped.
        if (asking !== generation.current || !live(owner)) return
        setList({ owner, forText: typed, generation: asking, items: found, active: -1, open: found.length > 0 })
        sayCount(found.length)
      },
      () => {},
    )
  }

  const shownList = list?.open && list.items.length > 0 ? list : null
  // A layer, as every popup is: Escape closes the list and keeps the text; with the list closed, Escape goes on.
  useLayer(listId, !!shownList, closeList)
  // Drawn as a popover is, in the body beside the field, so a sheet's or a popover's scrolling body never cuts it off
  // (desk#529); placed again as its suggestions change.
  const suggestions = useRef<HTMLUListElement>(null)
  useControlList(!!shownList, box, suggestions, closeList, shownList?.items)

  /*
   * FOCUS.
   */

  useLayoutEffect(() => {
    const want = pendingFocus.current
    if (want === null) return
    pendingFocus.current = null
    if (want === 'input' || want === 'end') {
      const at = want === 'end' ? textRef.current.length : 0
      input.current?.focus()
      input.current?.setSelectionRange(at, at)
    } else if (want === 'edit') {
      editInput.current?.focus()
      editInput.current?.select()
    } else {
      box.current?.querySelector<HTMLElement>(tokenSelector(want))?.focus()
    }
  })

  /*
   * The value changed under the field. An edit whose token went ends: nothing is put back (see dropEdit), and the focus
   * goes to the text. A focus lost as tokens moved goes back to the same one, the edit's included; a focused token gone
   * passes it to the token now in its place, else the one before, else the text. Never taken back from somewhere else
   * it went, the page included.
   */
  useLayoutEffect(() => {
    const was = drawn.current
    drawn.current = ids
    if (editingState && !editing) {
      dropEdit(editingState)
      return
    }
    if (document.activeElement && document.activeElement !== document.body) return
    if (editing) {
      // Only an edit whose input lost the focus as it moved: the person's own blur clears editFocused.
      if (editFocused.current === editing.id) editInput.current?.focus()
      return
    }
    if (focusedToken === null) return
    const at = (tokenId: number | undefined) => (tokenId === undefined ? null : box.current?.querySelector<HTMLElement>(tokenSelector(tokenId)))
    const old = was.indexOf(focusedToken)
    const next = at(focusedToken) ?? (old >= 0 ? (at(ids[old]) ?? at(ids[old - 1])) : null) ?? input.current
    next?.focus()
  })

  /*
   * Only a field whose tokens don't fit scrolls (data-overflow), as a segmented control's track does: a scroller clips
   * what is drawn outside its tokens, the focus ring. Checked after every draw, as the tokens change, and as the field
   * changes size (a window narrowing wraps them onto more lines).
   */
  const fit = () => {
    const field = box.current
    if (field) field.toggleAttribute('data-overflow', field.scrollHeight > field.clientHeight + 1)
  }
  useLayoutEffect(fit)
  useLayoutEffect(() => observeSize(box.current, fit), [])

  // The text stays in view as tokens fill the field past its height.
  useLayoutEffect(() => {
    if (box.current && document.activeElement === input.current) box.current.scrollTop = box.current.scrollHeight
  }, [value.length])

  // The keyboard's highlight kept in view in a long list.
  const active = shownList?.active ?? -1
  useLayoutEffect(() => {
    if (active >= 0) document.getElementById(optionId(active))?.scrollIntoView?.({ block: 'nearest' })
  }, [active])

  /*
   * MAKING TOKENS.
   */

  const append = (items: readonly T[]) => splice([], items)

  /** The typed text as tokens: whether it made any. Blank text, or text that parses to nothing, stays as it is. */
  const commitTyped = (): boolean => {
    const typed = textRef.current.trim()
    if (!typed) return false
    const items = parse(typed)
    if (!items.length) return false
    take(items)
    return true
  }

  /** Items made of the text, or the suggestion chosen for it: the text goes. */
  function take(items: readonly T[]) {
    setText('')
    closeList()
    append(items)
  }

  const startEdit = (tokenId: number) => {
    const item = itemOf(tokenId)
    if (disabled || item === undefined) return
    setSelection(null)
    setFocusedToken(null)
    // The list was for other text, and anything still on its way.
    generation.current++
    counted.current = null
    setList(null)
    const start = fullText(item)
    setNotice('')
    setEditing({ id: tokenId, text: start, startText: start })
    pendingFocus.current = 'edit'
  }

  /**
   * Ends an edit whose token is gone: nothing put back. Changed text goes to the field's text if that is empty,
   * uncommitted; else the field's text stays as it is and the edit's is dropped, said so.
   */
  function dropEdit(now: Editing) {
    if (editingRef.current !== now) return
    setEditing(null)
    closeList()
    if (now.text !== now.startText) {
      if (textRef.current) setNotice('The item being edited was removed elsewhere.')
      else setText(now.text)
    }
    // Its input gone, the focus it had is on nothing: it goes to the text, the caret at its end.
    if (!document.activeElement || document.activeElement === document.body) pendingFocus.current = 'end'
  }

  /** Puts the token being edited back: as `items`, or as its text parsed. Whether it finished: text that parses to nothing stays being edited (until blur). */
  const finishEdit = (items: readonly T[] | null): boolean => {
    const now = editingRef.current
    if (!now) return true
    if (indexOf(now.id) < 0) {
      dropEdit(now)
      return true
    }
    const typed = now.text.trim()
    const replacement = items ?? (typed ? parse(typed) : [])
    if (!items && typed && !replacement.length) return false
    setEditing(null)
    closeList()
    splice([now.id], replacement, now.id)
    return true
  }

  /** A suggestion chosen: for its owner's text, if the owner is still there; otherwise the list closes and nothing is taken. */
  const choose = (item: T) => {
    const now = listRef.current
    if (!now || !live(now.owner)) return closeList()
    if (now.owner === 'main') take([item])
    else if (finishEdit([item])) pendingFocus.current = 'input'
  }

  /*
   * THE TEXT.
   */

  const onEntryKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>, entry: 'main' | 'edit') => {
    // Safari ends the composition before Return's keydown: its keyCode 229 still says the Return confirmed it.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    const modified = event.altKey || event.ctrlKey || event.metaKey
    const now = editingRef.current
    const owner: Owner = entry === 'main' || !now ? 'main' : { edit: now.id }
    const typed = entry === 'main' ? textRef.current : (now?.text ?? '')
    const shown = listRef.current
    const mine = shown && sameOwner(shown.owner, owner) ? shown : null
    const highlighted = mine?.open && mine.active >= 0 ? mine.items[mine.active] : undefined
    const field = event.currentTarget
    // Left and Right by the line, read at the text: the arrow towards its start is Right where it reads right to left.
    switch (lineKey(event) ?? event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        if (modified) return
        if (!mine?.open || !mine.items.length) {
          // The list again, still with nothing highlighted: the one made for this text, else asked for anew.
          if (!suggest || !typed.trim()) return
          event.preventDefault()
          // Asked for: its answer is said, even the same count as before ("No suggestions" again).
          counted.current = null
          if (mine?.forText === typed && mine.items.length) {
            setList({ ...mine, generation: ++generation.current, open: true, active: -1 })
            sayCount(mine.items.length)
          } else ask(owner, typed)
          return
        }
        event.preventDefault()
        const last = mine.items.length - 1
        // Up from the first goes back to the text as typed: nothing highlighted.
        setList({ ...mine, active: event.key === 'ArrowDown' ? Math.min(mine.active + 1, last) : mine.active < 0 ? last : mine.active - 1 })
        return
      }
      case 'Enter': {
        if (modified || event.shiftKey) return
        if (entry === 'edit') {
          event.preventDefault()
          if (finishEdit(highlighted !== undefined ? [highlighted] : null)) pendingFocus.current = 'input'
          return
        }
        if (highlighted !== undefined) {
          event.preventDefault()
          take([highlighted])
        } else if (commitTyped()) event.preventDefault()
        return
      }
      case 'Tab': {
        // Never held: Tab commits and focus moves on, as Tab does anywhere. Only Return keeps focus here.
        if (modified) return
        if (entry === 'edit') {
          tabTook.current = mine && highlighted !== undefined ? { generation: generation.current, active: mine.active, item: highlighted } : null
          return
        }
        if (highlighted !== undefined) take([highlighted])
        else commitTyped()
        return
      }
      case 'Backspace':
      case 'start': {
        // At the very start of the text, the token before it is next: selected, never half removed.
        const last = ids[ids.length - 1]
        if (entry !== 'main' || modified || last === undefined) return
        if (field.selectionStart !== 0 || field.selectionEnd !== 0) return
        if (event.key === 'Backspace' && event.shiftKey) return
        event.preventDefault()
        closeList()
        selectSpan(last)
        return
      }
      default:
    }
    if (SEPARATOR_KEYS.has(event.key) && !modified) {
      // A separator keeps the text as typed, never the highlighted suggestion.
      event.preventDefault()
      if (entry === 'main') commitTyped()
      else if (finishEdit(null)) pendingFocus.current = 'input'
      return
    }
    // Select All with nothing typed selects the tokens.
    if (entry === 'main' && (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'a' && !typed && ids.length) selectAll(event)
  }

  const onMainChange = (next: string) => {
    // A separator that came without its key (a phone's keyboard, text dropped in): what is before it becomes tokens.
    if (SEPARATOR.test(next)) {
      const cut = Math.max(next.lastIndexOf(','), next.lastIndexOf(';'))
      const before = next.slice(0, cut).replace(/[,;]+$/, '').trim()
      const items = before ? parse(before) : []
      if (items.length || !before) {
        const rest = next.slice(cut + 1)
        setText(rest)
        ask('main', rest)
        if (items.length) append(items)
        return
      }
    }
    setText(next)
    ask('main', next)
  }

  const onEditChange = (next: string) => {
    const now = editingRef.current
    if (!now) return
    setEditing({ ...now, text: next })
    ask({ edit: now.id }, next)
  }

  // Pasted text with several items in it makes several tokens; one item is pasted as text, to go on typing.
  const onMainPaste = (event: ReactClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData('text/plain')
    if (!pasted || (!/[,;\n]/.test(pasted) && parse(pasted.trim()).length < 2)) return
    event.preventDefault()
    const field = event.currentTarget
    const current = textRef.current
    const whole = current.slice(0, field.selectionStart ?? current.length) + pasted + current.slice(field.selectionEnd ?? current.length)
    const items = whole.trim() ? parse(whole.trim()) : []
    if (items.length) take(items)
    else {
      setText(whole)
      ask('main', whole)
    }
  }

  /** Ends the edit as its blur does: a suggestion Tab took is taken; text that parses to nothing keeps its token. */
  const endEdit = () => {
    const took = tabTook.current
    tabTook.current = null
    editFocused.current = null
    // No ask, close or reopen since (each a new generation), and the same highlight: the list is as Tab saw it.
    if (finishEdit(took && generation.current === took.generation && listRef.current?.active === took.active ? [took.item] : null)) return
    setEditing(null)
    closeList()
  }

  /*
   * LEAVING. Any blur in the field, its token menu's included, checks once the focus has settled (a task later: during
   * a blur nothing has it yet) whether it is still in the field or a menu opened from it. Left, an open edit ends as on
   * its blur, the typed text becomes tokens as typed, never a suggestion, and the selection goes.
   */
  const menuOpen = useRef(false)
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const leaveCheck = useRef(() => {})
  leaveCheck.current = () => {
    const at = document.activeElement
    // Switching to another window blurs the field but leaves it the active element: not leaving, so half-typed text stays text.
    if (wrap.current?.contains(at) || (menuOpen.current && at?.closest('[role="menu"]'))) return
    if (editingRef.current) endEdit()
    commitTyped()
    setSelection(null)
  }
  const checkLeft = () => {
    clearTimeout(leaveTimer.current)
    leaveTimer.current = setTimeout(() => leaveCheck.current(), 0)
  }
  const stayed = () => clearTimeout(leaveTimer.current)
  useEffect(() => stayed, [])
  // A command that acts on the form (one an app marks `endsEditing`, e.g. Send) acts on what the field shows: what is
  // typed is made tokens first, as typed, and drawn before its handler runs. The menu bar never takes the focus, so no
  // blur says so. An edit with the focus leaves it in the field, as a separator does, not on the page as its input goes.
  const beforeCommand = useRef(() => {})
  beforeCommand.current = () => {
    if (!editingRef.current && !textRef.current.trim()) return
    flushSync(() => {
      if (editingRef.current) {
        const focused = editInput.current !== null && document.activeElement === editInput.current
        endEdit()
        if (focused) pendingFocus.current = 'input'
      }
      commitTyped()
    })
  }
  useEffect(() => {
    const at = wrap.current
    const run = () => beforeCommand.current()
    at?.addEventListener(WILL_PERFORM, run)
    return () => at?.removeEventListener(WILL_PERFORM, run)
  }, [])
  // A token's menu open, stable for the token's effect: closing it, the focus may have gone with it.
  const [onMenu] = useState(() => (open: boolean) => {
    menuOpen.current = open
    if (!open) checkLeft()
  })

  /*
   * THE TOKENS.
   */

  /** Selects the tokens from `anchor` to `focus`, where they are now, and focuses `focus`. */
  function selectSpan(anchor: number, focus = anchor) {
    const [from, to] = [indexOf(anchor), indexOf(focus)].sort((a, b) => a - b) as [number, number]
    setSelection({ anchor, focus, ids: from < 0 ? [focus] : known.current!.ids.slice(from, to + 1) })
    pendingFocus.current = focus
  }

  const select = (tokenId: number, extend: boolean) => selectSpan((extend && selectionAnchor) || tokenId, tokenId)

  function selectAll(event: ReactKeyboardEvent) {
    event.preventDefault()
    selectSpan(ids[0] as number, ids[ids.length - 1])
  }

  /** No selection, and the focus to the text. */
  function toText() {
    setSelection(null)
    pendingFocus.current = 'input'
  }

  /** Removes the tokens `gone`, and the focus goes to the text. */
  const remove = (gone: readonly number[]) => {
    without(gone)
    toText()
  }

  const copyOf = (items: readonly T[]) => (copyText ? copyText(items) : items.map(fullText).join(', '))

  const onTokenKeyDown = (event: ReactKeyboardEvent<HTMLElement>, tokenId: number) => {
    if (event.defaultPrevented || disabled) return
    const mod = event.ctrlKey || event.metaKey
    const last = ids.length - 1
    const at = indexOf(selectionFocus ?? tokenId)
    // What the keys act on: the selection, else this token. Ids, so a cut or paste that lands later acts on these.
    const targets = selected.length ? selected : [tokenId]
    // Left and Right by the line, read at the token: in right to left the one before is to the right.
    const line = lineKey(event)
    switch (line ?? event.key) {
      case 'start':
      case 'end': {
        // With ⌘, Ctrl or Alt an arrow is the browser's or the host's, not a step between tokens (HIG.md §9).
        if (mod || event.altKey) return
        event.preventDefault()
        if (line === 'start') return select(ids[Math.max(0, at - 1)] as number, event.shiftKey)
        if (at >= last && !event.shiftKey) {
          toText()
          return
        }
        return select(ids[Math.min(last, at + 1)] as number, event.shiftKey)
      }
      case 'Home':
        event.preventDefault()
        return select(ids[0] as number, event.shiftKey)
      case 'End':
        event.preventDefault()
        if (event.shiftKey) return select(ids[last] as number, true)
        toText()
        return
      case 'Backspace':
      case 'Delete':
        if (mod || event.altKey) return
        event.preventDefault()
        return remove(targets)
      case 'Enter':
        if (mod || event.altKey || event.shiftKey || targets.length !== 1) return
        event.preventDefault()
        return startEdit(targets[0] as number)
      default:
    }
    if (mod && !event.altKey && !event.shiftKey) {
      const key = event.key.toLowerCase()
      if (key === 'c' || key === 'x') {
        const plain = copyOf(targets.map(itemOf) as T[])
        const cut = () => key === 'x' && remove(targets)
        onClipboard(key === 'c' ? 'copy' : 'cut', data => {
          data?.setData('text/plain', plain)
          cut()
        }, () => {
          navigator.clipboard?.writeText(plain).then(cut, () => {})
        })
      } else if (key === 'v') {
        onClipboard('paste', data => {
          const items = parse((data?.getData('text/plain') ?? '').trim())
          if (!items.length) return
          splice(targets, items)
          toText()
        })
      } else if (key === 'a') selectAll(event)
      return
    }
    // A letter typed with a token selected goes to the text, as in any field.
    if (event.key.length === 1 && !event.altKey) {
      setSelection(null)
      input.current?.focus()
    }
  }

  const onTokenFocus = (tokenId: number) => {
    setFocusedToken(tokenId)
    // Reached some other way (a screen reader's cursor, a click, a menu giving focus back): it alone, unless it is in the selection.
    if (!selected.includes(tokenId)) selectSpan(tokenId)
  }

  /*
   * DRAGGING. A token pressed and carried moves: within the field, or to another sharing its drag type. Pressed on the
   * field's own ground and carried across tokens, the pointer selects them instead.
   */

  const source = useDragSource<TokenDrag<T>>({ type: dragType ?? TOKEN_DRAG, disabled: disabled || dragType === null })

  /*
   * A drop's take runs once this field has redrawn with what it took: the source, redrawn too, writes with the app's
   * state after this field's write, so an app keeping both in one object loses neither.
   */
  const pendingTake = useRef<(() => void) | null>(null)
  const [, redraw] = useState(0)
  useEffect(() => {
    const run = pendingTake.current
    pendingTake.current = null
    run?.()
  })

  const carried = (tokenId: number): TokenDrag<T> => {
    const carriedIds = selected.includes(tokenId) ? selected : [tokenId]
    return { items: carriedIds.map(itemOf) as T[], ids: carriedIds, field: id, take: () => without(carriedIds) }
  }

  /** What is carried, put before the token `target` (by id, where it is now), or at the end. */
  const dropAt = (drag: Drag<TokenDrag<T>>, target: number | null) => {
    const { items, ids: carriedIds, field } = drag.payload
    const all = pairs()
    const found = all.findIndex(pair => pair[1] === target)
    const at = found < 0 ? all.length : found
    setSelection(null)
    if (field !== id) {
      if (accept && !accept(items)) return setNotice("Can't add that here.")
      all.splice(at, 0, ...items.map(item => [item, fresh()] as const))
      change(all)
      pendingTake.current = drag.payload.take
      redraw(n => n + 1)
      return
    }
    // Within the field: the carried tokens still here move, by id.
    const moving = all.filter(pair => carriedIds.includes(pair[1]))
    if (!moving.length) return
    const rest = all.filter(pair => !moving.includes(pair))
    rest.splice(at - all.slice(0, at).filter(pair => moving.includes(pair)).length, 0, ...moving)
    change(rest)
  }

  const { dropProps } = useDropTarget<TokenDrag<T>>({
    accepts: dragType ?? TOKEN_DRAG,
    onDrop: drag => dropAt(drag, null),
    disabled: disabled || dragType === null,
  })

  const onBoxPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const target = event.target as Element
    if (disabled || event.button !== 0 || (target !== event.currentTarget && !target.classList.contains('desk-token-list'))) return
    // A press on the field's ground is a press on its text, as in any field.
    event.preventDefault()
    input.current?.focus()
    const { clientX: x, clientY: y } = event
    let anchor: number | null = null
    const move = (moved: PointerEvent) => {
      if (anchor === null && !dragged(moved.clientX - x, moved.clientY - y)) return
      const under = document.elementFromPoint(moved.clientX, moved.clientY)?.closest<HTMLElement>('[data-token-id]')
      if (!under || !box.current?.contains(under)) return
      const at = Number(under.dataset.tokenId)
      anchor ??= at
      selectSpan(anchor, at)
    }
    const end = () => {
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerup', end)
      document.removeEventListener('pointercancel', end)
    }
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', end)
    document.addEventListener('pointercancel', end)
  }

  /*
   * DRAWING.
   */

  const problems = value.map(item => validate?.(item) ?? null)
  const anyProblem = problems.some(Boolean)
  const focusedItem = focusedToken !== null ? itemOf(focusedToken) : undefined
  const focusedFull = focusedItem !== undefined && fullText(focusedItem) !== format(focusedItem) ? fullText(focusedItem) : null
  const combobox = (owner: Owner) => {
    const expanded = !!shownList && sameOwner(shownList.owner, owner)
    return {
      role: 'combobox' as const,
      'aria-autocomplete': 'list' as const,
      'aria-expanded': expanded,
      'aria-controls': shownList ? listId : undefined,
      'aria-activedescendant': expanded && active >= 0 ? optionId(active) : undefined,
      autoComplete: 'off',
      spellCheck: false,
    }
  }

  return (
    <div ref={wrap} className="desk-field desk-token-field-wrap" data-invalid={anyProblem || undefined} onBlur={checkLeft} onFocus={stayed} onPointerDownCapture={acted} onKeyDownCapture={acted}>
      <label id={labelId} htmlFor={inputId} className="desk-label" data-hidden={labelHidden || undefined}>
        {label}
      </label>
      <div className="desk-popup-anchor">
        <div
          ref={box}
          role="group"
          aria-labelledby={labelId}
          aria-disabled={disabled || undefined}
          className="desk-token-field"
          data-disabled={disabled || undefined}
          {...dropProps}
          onPointerDown={onBoxPointerDown}
        >
          <ul className="desk-token-list" role="list" aria-labelledby={labelId}>
            {value.map((item, index) => {
              const tokenId = ids[index] as number
              const tokenLabel = format(item)
              if (editing?.id === tokenId) {
                return (
                  <li key={tokenId} className="desk-chip desk-token" data-editing>
                    <input
                      ref={editInput}
                      className="desk-token-edit"
                      dir="auto"
                      aria-label={`Edit ${tokenLabel}`}
                      value={editing.text}
                      size={Math.max(4, editing.text.length)}
                      {...combobox({ edit: tokenId })}
                      onChange={event => onEditChange(event.target.value)}
                      onKeyDown={event => onEntryKeyDown(event, 'edit')}
                      onFocus={() => (editFocused.current = tokenId)}
                      // A window switch blurs the edit but leaves it the active element: not leaving, so the edit stays open.
                      onBlur={event => event.currentTarget !== document.activeElement && endEdit()}
                    />
                  </li>
                )
              }
              const full = fullText(item)
              return (
                <Token<T>
                  key={tokenId}
                  tokenId={tokenId}
                  label={tokenLabel}
                  full={full !== tokenLabel ? full : null}
                  fullId={`${id}-full-${tokenId}`}
                  problem={problems[index] ?? null}
                  problemId={`${id}-problem-${tokenId}`}
                  selected={selected.includes(tokenId)}
                  tint={selected.includes(tokenId) || problems[index] || focusedToken === tokenId ? undefined : tokenTint?.(item)}
                  disabled={disabled}
                  menu={tokenMenu ? () => tokenMenu(item, { remove: () => without([tokenId]), replace: items => void (indexOf(tokenId) >= 0 && splice([tokenId], items)) }) : null}
                  dragType={dragType}
                  dragProps={dragType === null ? null : source.dragProps(carried(tokenId), <span className="desk-chip desk-token">{selected.includes(tokenId) && selectedCount > 1 ? `${selectedCount} items` : tokenLabel}</span>)}
                  onDrop={drag => dropAt(drag, tokenId)}
                  onKeyDown={event => onTokenKeyDown(event, tokenId)}
                  onFocus={() => onTokenFocus(tokenId)}
                  onMenu={onMenu}
                  onBlur={() => setFocusedToken(current => (current === tokenId ? null : current))}
                  onClick={event => !disabled && select(tokenId, event.shiftKey)}
                  onDoubleClick={() => startEdit(tokenId)}
                  onRemove={() => remove([tokenId])}
                />
              )
            })}
          </ul>
          <input
            ref={input}
            id={inputId}
            className="desk-token-input"
            // Only once there is text: empty, `auto` is left to right whatever the page, the placeholder's included.
            dir={text ? 'auto' : undefined}
            value={text}
            placeholder={value.length ? undefined : placeholder}
            disabled={disabled}
            aria-describedby={help ? helpId : undefined}
            {...combobox('main')}
            onChange={event => onMainChange(event.target.value)}
            onKeyDown={event => onEntryKeyDown(event, 'main')}
            onPaste={onMainPaste}
            onFocus={() => setFocusedToken(null)}
            onBlur={closeList}
          />
        </div>
        {shownList && createPortal(
          <ul
            ref={suggestions}
            id={listId}
            role="listbox"
            aria-labelledby={labelId}
            className="desk-popup-list desk-token-suggestions"
            data-desk-surface=""
            // A press anywhere in the list, padding included, keeps the focus in the text: choosing is no blur, which would
            // make a token of the text first.
            onMouseDown={event => event.preventDefault()}
          >
            {shownList.items.map((item, index) => {
              const shown = format(item)
              const full = fullText(item)
              const detail = suggestionDetail?.(item) ?? (full !== shown ? full : '')
              const mark = (words: string) => (markMatch ? marked(words, shownList.forText) : words)
              return (
                <li
                  key={index}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === active}
                  className="desk-popup-option desk-token-suggestion"
                  data-active={index === active || undefined}
                  onClick={() => choose(item)}
                >
                  {suggestionIcon && (
                    <span className="desk-token-suggestion-icon" aria-hidden="true">
                      {suggestionIcon(item)}
                    </span>
                  )}
                  <span className="desk-popup-text">
                    <span className="desk-popup-label" dir="auto">{mark(shown)}</span>
                    {detail && <span className="desk-help" dir="auto">{mark(detail)}</span>}
                  </span>
                </li>
              )
            })}
          </ul>,
          document.body,
        )}
      </div>
      {anyProblem && (
        <ul className="desk-token-problems">
          {value.map((item, index) =>
            problems[index] ? (
              <li key={ids[index]} id={`${id}-problem-${ids[index]}`} className="desk-error">
                {format(item)}: {problems[index]}
              </li>
            ) : null,
          )}
        </ul>
      )}
      {(focusedFull ?? help) && (
        <span id={focusedFull ? undefined : helpId} className="desk-help">
          {focusedFull ?? help}
        </span>
      )}
      <span className="desk-token-status" aria-live="polite">
        {selectedCount > 1 ? `${selectedCount} selected` : notice}
      </span>
    </div>
  )
}

/**
 * `words` with the first case-insensitive occurrence of the typed text (trimmed) marked: plain text cut in three, never
 * HTML. The mark is drawn, not read (role none): the option's name is its words alone.
 */
function marked(words: string, typed: string): ReactNode {
  const query = typed.trim().toLowerCase()
  if (!query) return words
  for (let at = 0; at + query.length <= words.length; at++) {
    const end = at + query.length
    if (words.slice(at, end).toLowerCase() !== query) continue
    return (
      <>
        {words.slice(0, at)}
        <mark className="desk-token-match" role="none">{words.slice(at, end)}</mark>
        {words.slice(end)}
      </>
    )
  }
  return words
}

interface TokenProps<T> {
  readonly tokenId: number
  readonly label: string
  readonly full: string | null
  readonly fullId: string
  readonly problem: string | null
  readonly problemId: string
  readonly selected: boolean
  readonly tint: string | undefined
  readonly disabled: boolean
  readonly menu: (() => readonly MenuItem[]) | null
  readonly dragType: string | null
  readonly dragProps: DraggableResult['dragProps'] | null
  readonly onDrop: (drag: Drag<TokenDrag<T>>) => void
  readonly onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void
  readonly onFocus: () => void
  readonly onBlur: () => void
  readonly onMenu: (open: boolean) => void
  readonly onClick: (event: ReactMouseEvent<HTMLElement>) => void
  readonly onDoubleClick: () => void
  readonly onRemove: () => void
}

/** One token: its label, a Remove button, its menu, and a place to drop another token before it. */
function Token<T>({ tokenId, label, full, fullId, problem, problemId, selected, tint, disabled, menu, dragType, dragProps, onDrop, onKeyDown, onFocus, onBlur, onMenu, onClick, onDoubleClick, onRemove }: TokenProps<T>) {
  const context = useContextMenu({ label: `Actions for ${label}`, items: menu ?? NO_ITEMS, disabled: !menu || disabled })
  // Dropped on, a token takes what is carried before it.
  const { dropProps } = useDropTarget<TokenDrag<T>>({ accepts: dragType ?? TOKEN_DRAG, onDrop, disabled: disabled || dragType === null })
  useLayoutEffect(() => {
    if (!context.open) return
    onMenu(true)
    return () => onMenu(false)
  }, [context.open, onMenu])
  return (
    <li
      data-token-id={tokenId}
      tabIndex={-1}
      aria-label={label}
      aria-describedby={[full && fullId, problem && problemId].filter(Boolean).join(' ') || undefined}
      title={full ?? undefined}
      className={['desk-chip', 'desk-token', selected && 'desk-accent-filled'].filter(Boolean).join(' ')}
      data-selected={selected || undefined}
      data-invalid={problem ? true : undefined}
      // The item's colour, read by the tint's rule alone (controls.css): the token keeps the app's accent.
      data-tint={tint ? true : undefined}
      style={tint ? ({ '--desk-tint': tint } as CSSProperties) : undefined}
      {...dropProps}
      data-desk-draggable={disabled ? undefined : dragProps?.['data-desk-draggable']}
      data-desk-context-menu={menu && !disabled ? true : undefined}
      onContextMenu={context.target.onContextMenu}
      onPointerDown={event => {
        context.target.onPointerDown(event)
        if (!disabled) dragProps?.onPointerDown(event)
      }}
      onKeyDown={event => {
        context.target.onKeyDown(event)
        onKeyDown(event)
      }}
      onFocus={onFocus}
      onBlur={onBlur}
      // A press doesn't focus the token by itself: the click selects it (with Shift, from the one selected), then focuses it.
      onMouseDown={event => event.preventDefault()}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
    >
      {/* Not the colour alone: a bad token carries a mark, and its reason is under the field and in its description. */}
      {problem && <span className="desk-token-mark" aria-hidden="true">!</span>}
      <span className="desk-token-label" dir="auto">{label}</span>
      {full && <span id={fullId} hidden>{full}</span>}
      {!disabled && (
        <button
          type="button"
          tabIndex={-1}
          className="desk-chip-remove desk-token-remove"
          aria-label={`Remove ${label}`}
          // The × is a button, not a handle: pressing it never starts a drag or selects the token.
          onPointerDown={event => event.stopPropagation()}
          onDoubleClick={event => event.stopPropagation()}
          onClick={event => {
            event.stopPropagation()
            onRemove()
          }}
        >
          <span aria-hidden="true">×</span>
        </button>
      )}
      {context.menu}
    </li>
  )
}
