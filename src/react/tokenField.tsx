import { useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import type {
  ClipboardEvent as ReactClipboardEvent,
  FocusEvent as ReactFocusEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from 'react'
import { useContextMenu } from './contextMenu.js'
import { useDragSource, useDropTarget } from './dnd.js'
import type { DraggableResult } from './dnd.js'
import { DragContext, DragProvider, dragged } from './dragContext.js'
import type { Drag } from './dragContext.js'
import { useLayer } from './layers.js'
import type { MenuItem } from './MenuBar.js'

/*
 * A FIELD OF TOKENS: each item typed (an address, a person, a tag) becomes one block, as in a mail app's To and Cc,
 * so nobody has to know that commas separate items. See HIG.md §6, Token fields.
 *
 * WHAT IS COMMITTED IS EXACTLY WHAT THE PERSON CHOSE. A suggestion is taken only by an explicit choice: Return or Tab
 * while the keyboard has it highlighted, or a click on it. The list opens with nothing highlighted; the arrows only move
 * the highlight; the highlight clears whenever the typed text changes, so one from earlier text is never taken for new
 * text; the pointer hovering an option only shows it, and never sets what Return or Tab would take. A separator, leaving
 * the field, or Escape and then leaving, keeps the text as typed. Nothing is ever completed inline. (A well-known mail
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
 * dropped on inserts `items` and calls `take`, which removes them from the field they came from. An app's own drop
 * target that takes tokens does the same.
 */
export interface TokenDrag<T> {
  readonly items: readonly T[]
  /** Where each of `items` is in the field they come from: of two equal items, only the one carried goes. */
  readonly at: readonly number[]
  /** The field they come from, an opaque id: a field dropped on itself moves them instead. */
  readonly field: string
  /** Removes the items from the field they came from. */
  readonly take: () => void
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
  /** A token's menu: right-click, a long press, the Menu key or Shift+F10. */
  readonly tokenMenu?: (item: T) => readonly MenuItem[]
  /** Plain text for the clipboard when tokens are copied or cut. Default: each `fullText`, joined with ", ". */
  readonly copyText?: (items: readonly T[]) => string
  /** An example of what goes here, shown while the field holds nothing. Never the label. */
  readonly placeholder?: string
  readonly disabled?: boolean
  readonly help?: ReactNode
  /**
   * The drag type tokens carry (`TokenDrag` is the payload). Fields that share it pass tokens to each other: give
   * To, Cc and Bcc the same one, and fields of another kind of item another. `null` turns dragging off.
   */
  readonly dragType?: string | null
}

/** A token field, with a place for drags of its own if nothing above it provides one. */
export function TokenField<T>(props: TokenFieldProps<T>) {
  // Tokens drag between fields under one DragProvider (a DeskProvider is one); alone, a field still drags within itself.
  return useContext(DragContext) ? <Field {...props} /> : <DragProvider><Field {...props} /></DragProvider>
}

/** The keys that type a separator. A typed separator never shows: it makes a token. */
const SEPARATOR_KEYS = new Set([',', ';'])
const SEPARATOR = /[,;]/

interface Range {
  readonly anchor: number
  readonly focus: number
}

interface Editing<T> {
  readonly at: number
  readonly item: T
  readonly text: string
}

/** Where focus goes once the field has drawn: a token, the text (its caret at the start), or the token being edited. */
type FocusTarget = number | 'input' | 'edit'

const NO_ITEMS = (): readonly MenuItem[] => []

/** Where `items` are in `current`: each at its `at` if still there, else the first equal one not already counted. */
function positionsOf<T>(current: readonly T[], items: readonly T[], at: readonly number[]): Set<number> {
  const found = new Set<number>()
  items.forEach((item, k) => {
    const was = at[k] ?? -1
    const where = Object.is(current[was], item) && !found.has(was) ? was : current.findIndex((other, i) => Object.is(other, item) && !found.has(i))
    if (where >= 0) found.add(where)
  })
  return found
}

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
  tokenMenu,
  copyText,
  placeholder,
  disabled = false,
  help,
  dragType = TOKEN_DRAG,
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

  // The latest of what handlers read, so two of them in one event (a Tab's keydown, then its blur) never act twice on
  // text or an item already committed.
  const latest = useRef({ value, onChange })
  latest.current = { value, onChange }
  const [text, setTextState] = useState('')
  const textRef = useRef('')
  const setText = (next: string) => {
    textRef.current = next
    setTextState(next)
  }
  const [editing, setEditingState] = useState<Editing<T> | null>(null)
  const editingRef = useRef<Editing<T> | null>(null)
  const setEditing = (next: Editing<T> | null) => {
    editingRef.current = next
    setEditingState(next)
  }
  // A suggestion Tab took in the token being edited: its blur, which Tab causes, commits it. Any change of the highlight,
  // the list closing among them, forgets it, so a Tab that moved no focus can't have a later blur take it.
  const tabTook = useRef<{ item: T } | null>(null)

  const [selection, setSelection] = useState<Range | null>(null)
  const [focusedToken, setFocusedToken] = useState<number | null>(null)
  const pendingFocus = useRef<FocusTarget | null>(null)

  const [suggestions, setSuggestions] = useState<readonly T[]>([])
  const [open, setOpen] = useState(false)
  // The keyboard's highlight in the list, -1 for none. Only the arrows set it; the pointer never does.
  const [active, setActiveState] = useState(-1)
  const setActive = (next: number) => {
    tabTook.current = null
    setActiveState(next)
  }
  const asked = useRef(0)
  // The text `suggestions` was made for: the arrows reopen the list only for that text.
  const suggestedFor = useRef<string | null>(null)

  // A selection past the end (the value shrank under it) is no selection.
  const range = selection && Math.max(selection.anchor, selection.focus) < value.length ? selection : null
  const low = range ? Math.min(range.anchor, range.focus) : -1
  const high = range ? Math.max(range.anchor, range.focus) : -1
  const selectedCount = range ? high - low + 1 : 0

  useLayoutEffect(() => {
    const want = pendingFocus.current
    if (want === null) return
    pendingFocus.current = null
    if (want === 'input') {
      input.current?.focus()
      input.current?.setSelectionRange(0, 0)
    } else if (want === 'edit') {
      editInput.current?.focus()
      editInput.current?.select()
    } else {
      box.current?.querySelector<HTMLElement>(`[data-token="${want}"]`)?.focus()
    }
  })

  /*
   * A focused token gone (its menu removed it, a drop took it) would leave the focus on nothing: it goes to the token now
   * in its place, else the one before, else the text. Never taken back from somewhere else it went.
   */
  useLayoutEffect(() => {
    if (focusedToken === null || (document.activeElement && document.activeElement !== document.body)) return
    const at = (index: number) => box.current?.querySelector<HTMLElement>(`[data-token="${index}"]`)
    const next = at(focusedToken) ?? at(focusedToken - 1) ?? input.current
    setFocusedToken(null)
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
  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !box.current) return
    const observer = new ResizeObserver(fit)
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [])

  // The text stays in view as tokens fill the field past its height.
  useLayoutEffect(() => {
    if (box.current && document.activeElement === input.current) box.current.scrollTop = box.current.scrollHeight
  }, [value.length])

  // The keyboard's highlight kept in view in a long list.
  useLayoutEffect(() => {
    if (active >= 0) document.getElementById(optionId(active))?.scrollIntoView?.({ block: 'nearest' })
  }, [active])

  /*
   * THE LIST.
   */

  const closeList = () => {
    // Anything still on its way is for text that is gone.
    asked.current++
    setOpen(false)
    setActive(-1)
  }

  // A layer, as every popup is: Escape closes the list and keeps the text; with the list closed, Escape goes on.
  useLayer(listId, open && suggestions.length > 0, closeList)

  const ask = (typed: string) => {
    const asking = ++asked.current
    setActive(-1)
    if (!suggest || !typed.trim()) {
      setOpen(false)
      setSuggestions([])
      suggestedFor.current = null
      return
    }
    Promise.resolve(suggest(typed)).then(
      found => {
        // A later keystroke wins: an answer for older text is dropped.
        if (asking !== asked.current) return
        setSuggestions(found)
        suggestedFor.current = typed
        setActive(-1)
        setOpen(found.length > 0)
      },
      () => {},
    )
  }

  /*
   * MAKING TOKENS.
   */

  const append = (items: readonly T[]) => latest.current.onChange([...latest.current.value, ...items])

  /** The typed text as tokens: whether it made any. Blank text, or text that parses to nothing, stays as it is. */
  const commitTyped = (): boolean => {
    const typed = textRef.current.trim()
    if (!typed) return false
    const items = parse(typed)
    if (!items.length) return false
    setText('')
    closeList()
    append(items)
    return true
  }

  const take = (item: T) => {
    setText('')
    closeList()
    append([item])
  }

  const startEdit = (at: number) => {
    const item = value[at]
    if (disabled || item === undefined) return
    setSelection(null)
    setFocusedToken(null)
    closeList()
    // The list was for other text.
    setSuggestions([])
    suggestedFor.current = null
    setEditing({ at, item, text: fullText(item) })
    pendingFocus.current = 'edit'
  }

  /** Puts the token being edited back: as `items`, or as its text parsed. Whether it finished: text that parses to nothing stays being edited. */
  const finishEdit = (items: readonly T[] | null): boolean => {
    const now = editingRef.current
    if (!now) return true
    const typed = now.text.trim()
    const replacement = items ?? (typed ? parse(typed) : [])
    if (!items && typed && !replacement.length) return false
    const { value: current, onChange: change } = latest.current
    // At the same place: by where it was, or where it is now if something moved it meanwhile.
    const at = current[now.at] === now.item ? now.at : current.indexOf(now.item)
    setEditing(null)
    closeList()
    change(at < 0 ? [...current, ...replacement] : [...current.slice(0, at), ...replacement, ...current.slice(at + 1)])
    return true
  }

  /*
   * THE TEXT.
   */

  const onEntryKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>, entry: 'main' | 'edit') => {
    if (event.nativeEvent.isComposing) return
    const modified = event.altKey || event.ctrlKey || event.metaKey
    const typed = entry === 'main' ? textRef.current : (editingRef.current?.text ?? '')
    const highlighted = open && active >= 0 ? suggestions[active] : undefined
    const field = event.currentTarget
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        if (modified) return
        if (!open) {
          // The list again, still with nothing highlighted: the one made for this text, else asked for anew.
          if (!suggest || !typed.trim()) return
          event.preventDefault()
          if (suggestedFor.current === typed && suggestions.length) {
            setOpen(true)
            setActive(-1)
          } else ask(typed)
          return
        }
        event.preventDefault()
        const last = suggestions.length - 1
        // Up from the first goes back to the text as typed: nothing highlighted.
        setActive(event.key === 'ArrowDown' ? Math.min(active + 1, last) : active < 0 ? last : active - 1)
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
          take(highlighted)
        } else if (commitTyped()) event.preventDefault()
        return
      }
      case 'Tab': {
        // Never held: Tab commits and focus moves on, as Tab does anywhere. Only Return keeps focus here.
        if (modified) return
        if (entry === 'edit') {
          tabTook.current = highlighted !== undefined ? { item: highlighted } : null
          return
        }
        if (highlighted !== undefined) take(highlighted)
        else commitTyped()
        return
      }
      case 'Backspace':
      case 'ArrowLeft': {
        // At the very start of the text, the token before it is next: selected, never half removed.
        if (entry !== 'main' || modified || !value.length) return
        if (field.selectionStart !== 0 || field.selectionEnd !== 0) return
        if (event.key === 'Backspace' && event.shiftKey) return
        event.preventDefault()
        closeList()
        setSelection({ anchor: value.length - 1, focus: value.length - 1 })
        pendingFocus.current = value.length - 1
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
    if (entry === 'main' && (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'a' && !typed && value.length) {
      event.preventDefault()
      setSelection({ anchor: 0, focus: value.length - 1 })
      pendingFocus.current = value.length - 1
    }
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
        ask(rest)
        if (items.length) append(items)
        return
      }
    }
    setText(next)
    ask(next)
  }

  const onEditChange = (next: string) => {
    const now = editingRef.current
    if (!now) return
    tabTook.current = null
    setEditing({ ...now, text: next })
    ask(next)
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
    if (items.length) {
      setText('')
      closeList()
      append(items)
    } else {
      setText(whole)
      ask(whole)
    }
  }

  // Leaving the field makes a token of the text as typed. Focus moving to a token keeps it as text.
  const onMainBlur = (event: ReactFocusEvent<HTMLInputElement>) => {
    closeList()
    if (!wrap.current?.contains(event.relatedTarget as Node | null)) commitTyped()
  }

  const onEditBlur = () => {
    const took = tabTook.current
    tabTook.current = null
    finishEdit(took ? [took.item] : null)
  }

  /*
   * THE TOKENS.
   */

  const select = (at: number, extend: boolean) => {
    setSelection(extend && range ? { anchor: range.anchor, focus: at } : { anchor: at, focus: at })
    pendingFocus.current = at
  }

  const removeRange = (from: number, to: number) => {
    const current = latest.current.value
    latest.current.onChange([...current.slice(0, from), ...current.slice(to + 1)])
    setSelection(null)
    pendingFocus.current = 'input'
  }

  const copyOf = (items: readonly T[]) => (copyText ? copyText(items) : items.map(fullText).join(', '))

  const onTokenKeyDown = (event: ReactKeyboardEvent<HTMLElement>, index: number) => {
    if (event.defaultPrevented || disabled) return
    const mod = event.ctrlKey || event.metaKey
    const last = value.length - 1
    const at = range?.focus ?? index
    const from = range ? low : index
    const to = range ? high : index
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowRight': {
        // With ⌘, Ctrl or Alt an arrow is the browser's or the host's, not a step between tokens (HIG.md §9).
        if (mod || event.altKey) return
        event.preventDefault()
        if (event.key === 'ArrowLeft') return select(Math.max(0, at - 1), event.shiftKey)
        if (at >= last && !event.shiftKey) {
          setSelection(null)
          pendingFocus.current = 'input'
          return
        }
        return select(Math.min(last, at + 1), event.shiftKey)
      }
      case 'Home':
        event.preventDefault()
        return select(0, event.shiftKey)
      case 'End':
        event.preventDefault()
        if (event.shiftKey) return select(last, true)
        setSelection(null)
        pendingFocus.current = 'input'
        return
      case 'Backspace':
      case 'Delete':
        if (mod || event.altKey) return
        event.preventDefault()
        return removeRange(from, to)
      case 'Enter':
        if (mod || event.altKey || event.shiftKey || from !== to) return
        event.preventDefault()
        return startEdit(from)
      default:
    }
    if (mod && !event.altKey && !event.shiftKey) {
      const key = event.key.toLowerCase()
      const items = value.slice(from, to + 1)
      if (key === 'c' || key === 'x') {
        const plain = copyOf(items)
        const cut = () => key === 'x' && removeRange(from, to)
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
          const current = latest.current.value
          latest.current.onChange([...current.slice(0, from), ...items, ...current.slice(to + 1)])
          setSelection(null)
          pendingFocus.current = 'input'
        })
      } else if (key === 'a') {
        event.preventDefault()
        setSelection({ anchor: 0, focus: last })
        pendingFocus.current = last
      }
      return
    }
    // A letter typed with a token selected goes to the text, as in any field.
    if (event.key.length === 1 && !event.altKey) {
      setSelection(null)
      input.current?.focus()
    }
  }

  const onTokenFocus = (index: number) => {
    setFocusedToken(index)
    // Reached some other way (a screen reader's cursor, a click, a menu giving focus back): it alone, unless it is in the selection.
    if (!range || index < low || index > high) setSelection({ anchor: index, focus: index })
  }

  const onTokenClick = (event: ReactMouseEvent<HTMLElement>, index: number) => {
    if (disabled) return
    select(index, event.shiftKey)
  }

  // Focus leaving the field takes the selection with it.
  const onWrapBlur = (event: ReactFocusEvent<HTMLDivElement>) => {
    if (!wrap.current?.contains(event.relatedTarget as Node | null)) {
      setSelection(null)
      setFocusedToken(null)
    }
  }

  /*
   * DRAGGING. A token pressed and carried moves: within the field, or to another sharing its drag type. Pressed on the
   * field's own ground and carried across tokens, the pointer selects them instead.
   */

  const source = useDragSource<TokenDrag<T>>({ type: dragType ?? TOKEN_DRAG, disabled: disabled || dragType === null })

  const carried = (index: number): TokenDrag<T> => {
    const [from, to] = range && index >= low && index <= high ? [low, high] : [index, index]
    const items = value.slice(from, to + 1)
    const at = items.map((_, k) => from + k)
    return {
      items,
      at,
      field: id,
      take: () => {
        const current = latest.current.value
        const gone = positionsOf(current, items, at)
        latest.current.onChange(current.filter((_, i) => !gone.has(i)))
      },
    }
  }

  const dropAt = (drag: Drag<TokenDrag<T>>, at: number) => {
    const { items, field } = drag.payload
    const current = latest.current.value
    setSelection(null)
    if (field === id) {
      const gone = positionsOf(current, items, drag.payload.at)
      const rest = current.filter((_, i) => !gone.has(i))
      const before = at - [...gone].filter(i => i < at).length
      latest.current.onChange([...rest.slice(0, before), ...items, ...rest.slice(before)])
      return
    }
    latest.current.onChange([...current.slice(0, at), ...items, ...current.slice(at)])
    drag.payload.take()
  }

  const { dropProps } = useDropTarget<TokenDrag<T>>({
    accepts: dragType ?? TOKEN_DRAG,
    onDrop: drag => dropAt(drag, latest.current.value.length),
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
      const under = document.elementFromPoint(moved.clientX, moved.clientY)?.closest<HTMLElement>('[data-token]')
      if (!under || !box.current?.contains(under)) return
      const at = Number(under.dataset.token)
      anchor ??= at
      setSelection({ anchor, focus: at })
      pendingFocus.current = at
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
  const focusedItem = focusedToken !== null ? value[focusedToken] : undefined
  const focusedFull = focusedItem !== undefined && fullText(focusedItem) !== format(focusedItem) ? fullText(focusedItem) : null
  const listOpen = open && suggestions.length > 0
  const combobox = (entry: 'main' | 'edit') => ({
    role: 'combobox' as const,
    'aria-autocomplete': 'list' as const,
    'aria-expanded': listOpen && (entry === 'edit') === (editing !== null),
    'aria-controls': listOpen ? listId : undefined,
    'aria-activedescendant': listOpen && active >= 0 && (entry === 'edit') === (editing !== null) ? optionId(active) : undefined,
    autoComplete: 'off',
    spellCheck: false,
  })

  return (
    <div ref={wrap} className="desk-field desk-token-field-wrap" data-invalid={anyProblem || undefined} onBlur={onWrapBlur}>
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
              const tokenLabel = format(item)
              if (editing && editing.at === index && editing.item === item) {
                return (
                  <li key={index} className="desk-chip desk-token" data-editing>
                    <input
                      ref={editInput}
                      className="desk-token-edit"
                      aria-label={`Edit ${tokenLabel}`}
                      value={editing.text}
                      size={Math.max(4, editing.text.length)}
                      {...combobox('edit')}
                      onChange={event => onEditChange(event.target.value)}
                      onKeyDown={event => onEntryKeyDown(event, 'edit')}
                      onBlur={onEditBlur}
                    />
                  </li>
                )
              }
              const full = fullText(item)
              const problem = problems[index] ?? null
              return (
                <Token<T>
                  key={index}
                  index={index}
                  label={tokenLabel}
                  full={full !== tokenLabel ? full : null}
                  fullId={`${id}-full-${index}`}
                  problem={problem}
                  problemId={`${id}-problem-${index}`}
                  selected={index >= low && index <= high}
                  disabled={disabled}
                  menu={tokenMenu ? () => tokenMenu(item) : null}
                  dragType={dragType}
                  dragProps={dragType === null ? null : source.dragProps(carried(index), selectedPreview(range, low, high, index, value, format))}
                  onDrop={drag => dropAt(drag, index)}
                  onKeyDown={event => onTokenKeyDown(event, index)}
                  onFocus={() => onTokenFocus(index)}
                  onBlur={() => setFocusedToken(current => (current === index ? null : current))}
                  onClick={event => onTokenClick(event, index)}
                  onDoubleClick={() => startEdit(index)}
                  onRemove={() => removeRange(index, index)}
                />
              )
            })}
          </ul>
          <input
            ref={input}
            id={inputId}
            className="desk-token-input"
            value={text}
            placeholder={value.length ? undefined : placeholder}
            disabled={disabled}
            aria-describedby={help ? helpId : undefined}
            {...combobox('main')}
            onChange={event => onMainChange(event.target.value)}
            onKeyDown={event => onEntryKeyDown(event, 'main')}
            onPaste={onMainPaste}
            onFocus={() => setFocusedToken(null)}
            onBlur={onMainBlur}
          />
        </div>
        {listOpen && (
          <ul id={listId} role="listbox" aria-labelledby={labelId} className="desk-popup-list desk-token-suggestions" data-desk-surface="">
            {suggestions.map((item, index) => {
              const shown = format(item)
              const full = fullText(item)
              return (
                <li
                  key={index}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === active}
                  className="desk-popup-option desk-token-suggestion"
                  data-active={index === active || undefined}
                  // Keeps the focus in the text, so choosing is no blur (which would make a token of the text first).
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => {
                    if (editingRef.current) {
                      if (finishEdit([item])) pendingFocus.current = 'input'
                    } else take(item)
                  }}
                >
                  <span className="desk-popup-text">
                    <span className="desk-popup-label">{shown}</span>
                    {full !== shown && <span className="desk-help">{full}</span>}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      {anyProblem && (
        <ul className="desk-token-problems">
          {value.map((item, index) =>
            problems[index] ? (
              <li key={index} id={`${id}-problem-${index}`} className="desk-error">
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
        {selectedCount > 1 ? `${selectedCount} selected` : ''}
      </span>
    </div>
  )
}

/** What follows the pointer: the token's label, or how many are carried. */
function selectedPreview<T>(range: Range | null, low: number, high: number, index: number, value: readonly T[], format: (item: T) => string) {
  const several = range && index >= low && index <= high && high > low
  return <span className="desk-chip desk-token">{several ? `${high - low + 1} items` : format(value[index] as T)}</span>
}

interface TokenProps<T> {
  readonly index: number
  readonly label: string
  readonly full: string | null
  readonly fullId: string
  readonly problem: string | null
  readonly problemId: string
  readonly selected: boolean
  readonly disabled: boolean
  readonly menu: (() => readonly MenuItem[]) | null
  readonly dragType: string | null
  readonly dragProps: DraggableResult['dragProps'] | null
  readonly onDrop: (drag: Drag<TokenDrag<T>>) => void
  readonly onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void
  readonly onFocus: () => void
  readonly onBlur: () => void
  readonly onClick: (event: ReactMouseEvent<HTMLElement>) => void
  readonly onDoubleClick: () => void
  readonly onRemove: () => void
}

/** One token: its label, a Remove button, its menu, and a place to drop another token before it. */
function Token<T>({ index, label, full, fullId, problem, problemId, selected, disabled, menu, dragType, dragProps, onDrop, onKeyDown, onFocus, onBlur, onClick, onDoubleClick, onRemove }: TokenProps<T>) {
  const context = useContextMenu({ label: `Actions for ${label}`, items: menu ?? NO_ITEMS, disabled: !menu || disabled })
  // Dropped on, a token takes what is carried before it.
  const { dropProps } = useDropTarget<TokenDrag<T>>({ accepts: dragType ?? TOKEN_DRAG, onDrop, disabled: disabled || dragType === null })
  return (
    <li
      data-token={index}
      tabIndex={-1}
      aria-label={label}
      aria-describedby={[full && fullId, problem && problemId].filter(Boolean).join(' ') || undefined}
      title={full ?? undefined}
      className={['desk-chip', 'desk-token', selected && 'desk-accent-filled'].filter(Boolean).join(' ')}
      data-selected={selected || undefined}
      data-invalid={problem ? true : undefined}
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
      <span className="desk-token-label">{label}</span>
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
