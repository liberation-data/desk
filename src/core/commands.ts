import { focusedId, onDesk } from './desk.js'
import type { Desk } from './desk.js'

/*
 * The responder chain, built from the DOM rather than beside it.
 *
 * A command that names no target — Copy, Close, text typed into the desk's input
 * bar — is dispatched as an event from the start of the chain and bubbles up
 * through ancestors: focused element → its window → the stage → the document.
 * The first element with a handler for that command decides. Menus ask the same
 * chain whether a command can be performed before they draw an item enabled.
 *
 * Deciding is AppKit's rule: the first responder that implements a command is
 * its target, and its answer stands. A disabled handler stops the command rather
 * than letting it fall through to something further up the chain.
 */

export type CommandId = string

/** Marks a window's element, so the chain can start at the key window. */
export const WINDOW_ATTRIBUTE = 'data-desk-window'
/** Marks the stage, the desk-level responder. */
export const STAGE_ATTRIBUTE = 'data-desk-stage'

const PERFORM = 'desk:perform'
const QUERY = 'desk:can-perform'
/** The event `announcePerform` sends: what holds the focus listens for it. */
export const WILL_PERFORM = 'desk:will-perform'

interface PerformDetail {
  readonly command: CommandId
  readonly args: unknown
  handled: boolean
}

interface QueryDetail {
  readonly command: CommandId
  enabled: boolean | undefined
}

export type CommandHandler<Args = unknown> = (args: Args) => void

export interface CommandOptions {
  /** Whether the handler can act right now. Asked before performing and when a menu opens. Default: always. */
  readonly enabled?: () => boolean
  /**
   * The command acts on the form's values (Send, Save, Submit): before the handler runs, what holds the focus is told
   * to finish what is typed (`announcePerform`), so a field being typed in commits its text first. Leave it off for a
   * command that doesn't read the form (Undo, formatting, navigation), or half-typed text would be committed by it.
   */
  readonly endsEditing?: boolean
}

/**
 * Makes `element` a responder for `command`. Returns a function that removes it.
 * Attach to `document` for an app-level responder.
 */
export function addCommandHandler<Args = unknown>(
  element: EventTarget,
  command: CommandId,
  handler: CommandHandler<Args>,
  options: CommandOptions = {},
): () => void {
  const enabled = options.enabled ?? (() => true)

  const onPerform = (event: Event) => {
    const detail = (event as CustomEvent<PerformDetail>).detail
    if (detail.command !== command) return
    event.stopPropagation()
    if (!enabled()) return
    if (options.endsEditing) {
      const at = event.target as Node
      announcePerform({ document: at.ownerDocument ?? (at as Document) })
      // What was typed is now in the form, and may be what the command is closed by (a bad recipient blocks Send):
      // refused then, it was not handled.
      if (!enabled()) return
    }
    detail.handled = true
    handler(detail.args as Args)
  }

  const onQuery = (event: Event) => {
    const detail = (event as CustomEvent<QueryDetail>).detail
    if (detail.command !== command) return
    event.stopPropagation()
    detail.enabled = enabled()
  }

  element.addEventListener(PERFORM, onPerform)
  element.addEventListener(QUERY, onQuery)
  return () => {
    element.removeEventListener(PERFORM, onPerform)
    element.removeEventListener(QUERY, onQuery)
  }
}

// The barriers over each element they cover. The one last in the page is on top, as it is drawn: not the last added,
// since a sheet's barrier is added again whenever its effect runs again, with a sheet already over it.
const barriersOver = new WeakMap<EventTarget, Node[]>()

/** Whether a command barrier covers `element`: a window under its own sheet (desk#526). */
export const isCovered = (element: EventTarget | null): boolean => element !== null && (barriersOver.get(element)?.length ?? 0) > 0

// Told when a barrier covers something or stops covering it: nothing else redraws a host's menu bar then.
const coverListeners = new Set<() => void>()
/** Calls `listener` whenever a command barrier starts or stops covering an element. Returns a function that stops it. */
export function onCoverChange(listener: () => void): () => void {
  coverListeners.add(listener)
  return () => void coverListeners.delete(listener)
}
const coverChanged = () => coverListeners.forEach(listener => listener())

/** What a command barrier covers, and where a command that starts there, in none of its barriers, starts instead. */
export interface CoveredByBarrier {
  readonly element: EventTarget
  readonly from: () => EventTarget | null
}

/**
 * Stops the chain at `element`: a command that comes up through it unanswered goes on from `beyond()` instead, past
 * what lies between, and one of `closed` stops there, as a disabled responder would. Given what it `covers`, a command
 * that starts there outside it (the focus on the covered window itself, or nowhere, or in a popover drawn in the body)
 * starts at the topmost barrier's `covers.from()` instead, inside that barrier. A window's sheet does this, so the
 * window behind it, which the sheet covers, can't act from the keyboard or a menu, while the app's commands still can
 * (desk#526).
 * Returns a function that removes it.
 */
export function addCommandBarrier(
  element: Node,
  beyond: () => EventTarget | null,
  closed: readonly CommandId[] = [],
  covers?: CoveredByBarrier,
): () => void {
  const pass = (event: Event) => {
    const detail = (event as CustomEvent<PerformDetail | QueryDetail>).detail
    event.stopPropagation()
    if (closed.includes(detail.command)) {
      if ('enabled' in detail) detail.enabled = false
      return
    }
    // The same detail, so what answers further up is what the command's sender hears.
    beyond()?.dispatchEvent(new CustomEvent(event.type, { detail, bubbles: true, composed: true }))
  }
  if (covers) {
    barriersOver.set(covers.element, [...(barriersOver.get(covers.element) ?? []), element])
    coverChanged()
  }
  // Caught as it comes down, so even a command sent at the covered element itself never reaches its own handlers.
  const enter = (event: Event) => {
    const over = covers ? (barriersOver.get(covers.element) ?? []) : []
    const top = over.reduce((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? b : a))
    if (top !== element || over.some(barrier => barrier.contains(event.target as Node))) return
    event.stopImmediatePropagation()
    const detail = (event as CustomEvent).detail
    ;(covers?.from() ?? element).dispatchEvent(new CustomEvent(event.type, { detail, bubbles: true, composed: true }))
  }
  element.addEventListener(PERFORM, pass)
  element.addEventListener(QUERY, pass)
  covers?.element.addEventListener(PERFORM, enter, true)
  covers?.element.addEventListener(QUERY, enter, true)
  return () => {
    element.removeEventListener(PERFORM, pass)
    element.removeEventListener(QUERY, pass)
    if (!covers) return
    covers.element.removeEventListener(PERFORM, enter, true)
    covers.element.removeEventListener(QUERY, enter, true)
    const left = (barriersOver.get(covers.element) ?? []).filter(barrier => barrier !== element)
    if (left.length) barriersOver.set(covers.element, left)
    else barriersOver.delete(covers.element)
    coverChanged()
  }
}

/**
 * Says, at the focused element, that an action that reads the form is about to run: the field being typed in finishes
 * what is typed, so Send from a menu (which never takes the focus) or a shortcut acts on what the person sees. AppKit's
 * `endEditing`. A handler or menu action marked `endsEditing` calls it; call it yourself before such an action run
 * some other way. It bubbles, so only what holds the focus and its ancestors hear it.
 */
export function announcePerform(options: ChainOptions = {}): void {
  const doc = options.document ?? globalThis.document
  doc?.activeElement?.dispatchEvent(new CustomEvent(WILL_PERFORM, { bubbles: true, composed: true }))
}

/** Where a command starts along the chain, when not at the focused element. */
export interface ChainOptions {
  /** Start here instead of at the focused element. */
  readonly from?: Element | null
  /** The page the chain is in, when it is not this one's: a test's own document, or a frame's. */
  readonly document?: Document
}

// Each desk's drawn stage, so its chain starts in its own windows when a desk is drawn inside another's (desk#357): the
// element once it is mounted, and before that the value of its STAGE_ATTRIBUTE, found in the page, so a Sheet open
// from the first render, whose effects run before the stage's ref is attached, finds it too.
const stages = new WeakMap<Desk, { readonly key: string; element?: Element | undefined }>()

/**
 * Marks the stage whose STAGE_ATTRIBUTE is [key] as where [desk] is drawn, until the returned function is called; the
 * stage's element is given once mounted, and taken back leaves the key, as StrictMode's second layout effects need.
 * `Desktop` does this.
 */
export function setDeskStage(desk: Desk, key: string, element?: Element): () => void {
  const marked = stages.get(desk)
  if (element && marked?.key === key) {
    marked.element = element
    return () => {
      if (marked.element === element) marked.element = undefined
    }
  }
  const drawn = { key, element }
  stages.set(desk, drawn)
  return () => {
    if (stages.get(desk) === drawn) stages.delete(desk)
  }
}

// Where [desk] is drawn in [doc], if it is.
const stageIn = (desk: Desk | null, doc: Document): Element | null => {
  const drawn = desk && stages.get(desk)
  if (!drawn) return null
  if (drawn.element) return doc.contains(drawn.element) ? drawn.element : null
  return [...doc.querySelectorAll(`[${STAGE_ATTRIBUTE}]`)].find(el => el.getAttribute(STAGE_ATTRIBUTE) === drawn.key) ?? null
}

/** [desk]'s window of this id in [doc]: on its own stage when it is drawn, else the first in the page. */
export const deskWindow = (desk: Desk | null, id: string, doc: Document = globalThis.document): Element | null =>
  windowElement(stageIn(desk, doc) ?? doc, id)

/** Where a command starts: focus inside the key window, else the key window, else the stage, else the document. */
export function chainStart(desk: Desk | null, options: ChainOptions = {}): EventTarget {
  if (options.from) return options.from
  const doc = options.document ?? globalThis.document
  const stage = stageIn(desk, doc)
  const key = desk ? focusedId(desk.getState()) : null
  const window = key ? windowElement(stage ?? doc, key) : null
  const active = doc.activeElement
  if (window && active && window.contains(active)) return active
  return window ?? stage ?? doc.querySelector(`[${STAGE_ATTRIBUTE}]`) ?? doc
}

/**
 * A window's element by its id, compared as text: an id can hold quotes or brackets a selector would trip on. Given a
 * stage, only that stage's own windows: not one of a desk drawn inside one of them, which can share an id (desk#357).
 */
export const windowElement = (root: ParentNode, id: string): Element | null =>
  [...root.querySelectorAll(`[${WINDOW_ATTRIBUTE}]`)].find(
    el =>
      el.getAttribute(WINDOW_ATTRIBUTE) === id &&
      !((root as Element).hasAttribute?.(STAGE_ATTRIBUTE) && el.parentElement?.closest(`[${STAGE_ATTRIBUTE}]`) !== root),
  ) ?? null

/** Sends a command along the chain. Returns whether anything handled it. */
export function perform<Args = unknown>(desk: Desk | null, command: CommandId, args?: Args, options: ChainOptions = {}): boolean {
  const detail: PerformDetail = { command, args, handled: false }
  chainStart(desk, options).dispatchEvent(new CustomEvent(PERFORM, { detail, bubbles: true, composed: true }))
  return detail.handled
}

/** Asks the chain whether a command would be handled right now. */
export function canPerform(desk: Desk | null, command: CommandId, options: ChainOptions = {}): boolean {
  const detail: QueryDetail = { command, enabled: undefined }
  chainStart(desk, options).dispatchEvent(new CustomEvent(QUERY, { detail, bubbles: true, composed: true }))
  return detail.enabled ?? false
}

/** The commands the desk itself answers, at the stage. */
export const DeskCommands = {
  closeWindow: 'desk.window.close',
  /** Fills the key window, or frees it: the green control. */
  zoomWindow: 'desk.window.zoom',
  /** Takes the key window off the desk, still open and still loaded: the amber control. */
  minimizeWindow: 'desk.window.minimize',
  /** Answered by a mounted Desktop, which knows the space windows are laid out in. */
  arrange: 'desk.window.arrange',
  /**
   * Moves or resizes the key window from the keyboard, answered by a mounted Desktop: the arrow keys step it (with
   * Shift, further), Return keeps it and Escape puts it back. For someone who can't drag.
   */
  moveWindow: 'desk.window.move',
  /** As `moveWindow`, the arrow keys pulling its bottom-right corner. Desk binds no keys to these four: the app's menu does. */
  resizeWindow: 'desk.window.resize',
  /** Gives the key window the left or the right half of the desk, as dragging it to that edge does. */
  snapWindowLeft: 'desk.window.snap.left',
  snapWindowRight: 'desk.window.snap.right',
  nextWindow: 'desk.window.next',
  previousWindow: 'desk.window.previous',
} as const

/**
 * Answers `DeskCommands` at the stage, for the key window: close, zoom, minimize, and cycling through the windows
 * on the desk. Arrange is left to a mounted Desktop, which knows the space. Returns a function that removes them.
 */
export function addDeskCommands(stage: EventTarget, desk: Desk): () => void {
  const key = () => focusedId(desk.getState())
  // Only the windows on the desk: cycling through a minimized one would drag it back out by the way.
  const cycle = (step: 1 | -1) => {
    const windows = onDesk(desk.getState())
    if (!windows.length) return
    const current = windows.findIndex(w => w.id === key())
    const next = windows[(current + step + windows.length) % windows.length]
    if (next) desk.focus(next.id)
  }
  const removers = [
    addCommandHandler(stage, DeskCommands.closeWindow, () => { const id = key(); if (id) desk.close(id) }, { enabled: () => key() !== null }),
    addCommandHandler(stage, DeskCommands.zoomWindow, () => { const id = key(); if (id) desk.toggleMode(id) }, { enabled: () => key() !== null }),
    addCommandHandler(stage, DeskCommands.minimizeWindow, () => { const id = key(); if (id) desk.minimize(id) }, { enabled: () => key() !== null }),
    addCommandHandler(stage, DeskCommands.nextWindow, () => cycle(1), { enabled: () => onDesk(desk.getState()).length > 1 }),
    addCommandHandler(stage, DeskCommands.previousWindow, () => cycle(-1), { enabled: () => onDesk(desk.getState()).length > 1 }),
  ]
  return () => removers.forEach(remove => remove())
}
