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

/*
 * A window's sheets, as AppKit's window-modal sheet: while one is up it is where the window's chain starts, and what it
 * doesn't answer goes on past the window, to the app (desk#526). So the window's own commands stop, from the keyboard
 * and from a menu, while the app's and the sheet's still run. Kept per window, in the order they opened: the last is on
 * top.
 */
interface AttachedSheet {
  readonly id: string
  panel: Element | null
  token: object
}
const sheetsOn = new WeakMap<Element, AttachedSheet[]>()
const sheetListeners = new Set<() => void>()
const sheetsChanged = () => sheetListeners.forEach(listener => listener())

/** Calls `listener` whenever a sheet is attached to a window, or to the body (a desk-level one), or taken off. Returns a function that stops it. */
export function subscribeSheets(listener: () => void): () => void {
  sheetListeners.add(listener)
  return () => void sheetListeners.delete(listener)
}

/**
 * Attaches the sheet `sheetId`, drawn as `panel`, to `window`, on top of any already there. Returns a function that
 * takes it off. Taken off and attached again at once, as StrictMode and an effect run again do, it keeps its place.
 */
export function attachSheet(window: Element, sheetId: string, panel: Element): () => void {
  const stack = sheetsOn.get(window) ?? []
  const token = {}
  const kept = stack.find(sheet => sheet.id === sheetId)
  if (kept) Object.assign(kept, { panel, token })
  else stack.push({ id: sheetId, panel, token })
  sheetsOn.set(window, stack)
  sheetsChanged()
  return () => {
    const sheet = stack.find(sheet => sheet.token === token)
    if (!sheet) return
    // Its place is held until the work now running is done, for an attach again that comes straight after.
    sheet.panel = null
    sheetsChanged()
    queueMicrotask(() => {
      const left = stack.filter(sheet => sheet.panel)
      stack.splice(0, stack.length, ...left)
      if (!left.length && sheetsOn.get(window) === stack) sheetsOn.delete(window)
    })
  }
}

const topSheet = (window: Element) => sheetsOn.get(window)?.findLast(sheet => sheet.panel)?.panel ?? null

// The top sheet attached to `window`, unless `element` is in it: what covers `element` there.
const sheetOver = (window: Element, element: Element | null) => {
  const top = topSheet(window)
  return top && !top.contains(element) ? top : null
}

/** Whether a sheet is attached to `window`. */
export const isCovered = (window: Element | null): boolean => window !== null && topSheet(window) !== null

/**
 * Where a command that starts at `element` starts instead, as a sheet covers it: the top sheet of the outermost
 * window at or above it that one covers, unless it is in that sheet already (a desk drawn inside a covered window is
 * covered too). Null when nothing covers it.
 */
export function attachedSheet(element: Element | null): Element | null {
  let found: Element | null = null
  for (let at = element?.closest?.(`[${WINDOW_ATTRIBUTE}]`); at; at = at.parentElement?.closest(`[${WINDOW_ATTRIBUTE}]`)) found = sheetOver(at, element) ?? found
  return found
}

/**
 * The top desk-level sheet, one drawn outside every window and modal to the whole page, unless `element` is in it. It
 * is attached to the body, which is no window: attachedSheet, isCovered and the chain never see it, while what floats
 * beside a window's control closes under it (closeUnderSheet, desk#538).
 */
export const deskSheetOver = (element: Element | null): Element | null => element && sheetOver(element.ownerDocument.body, element)

/** The sheet that covers `element`: a desk-level one first, as it covers a window's sheet too. Null when none does. */
export const sheetCovering = (element: Element | null): Element | null => deskSheetOver(element) ?? attachedSheet(element)

/** Whether `desk`'s key window, on `stage`, is there and no sheet covers it: what the desk does to it waits till then. */
export const keyWindowFree = (desk: Desk, stage: ParentNode): boolean => {
  const id = focusedId(desk.getState())
  return id !== null && !isCovered(windowElement(stage, id))
}

/**
 * Stops the chain at `element`: a command that comes up through it unanswered goes on from `beyond()` instead, past
 * what lies between. A window's sheet does this at its scrim, so what the sheet doesn't answer goes to the app, not to
 * the window it covers (desk#526). Returns a function that removes it.
 */
export function addCommandBarrier(element: EventTarget, beyond: () => EventTarget | null): () => void {
  const pass = (event: Event) => {
    event.stopPropagation()
    // The same detail, so what answers further up is what the command's sender hears.
    beyond()?.dispatchEvent(new CustomEvent(event.type, { detail: (event as CustomEvent).detail, bubbles: true, composed: true }))
  }
  element.addEventListener(PERFORM, pass)
  element.addEventListener(QUERY, pass)
  return () => {
    element.removeEventListener(PERFORM, pass)
    element.removeEventListener(QUERY, pass)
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

/**
 * Where a command starts: focus inside the key window, else the key window, else the stage, else the document; and
 * when a sheet covers that, the sheet.
 */
export function chainStart(desk: Desk | null, options: ChainOptions = {}): EventTarget {
  const start = options.from ?? keyStart(desk, options)
  // In a window a sheet covers, and not in that sheet: the sheet is where it starts (desk#526).
  return attachedSheet(start as Element) ?? start
}

const keyStart = (desk: Desk | null, options: ChainOptions): EventTarget => {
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
  // Nor while a sheet covers it (desk#526): a command sent from the stage itself reaches here without passing the sheet.
  const free = { enabled: () => keyWindowFree(desk, stage as ParentNode) }
  // Only the windows on the desk: cycling through a minimized one would drag it back out by the way.
  const cycle = (step: 1 | -1) => {
    const windows = onDesk(desk.getState())
    if (!windows.length) return
    const current = windows.findIndex(w => w.id === key())
    const next = windows[(current + step + windows.length) % windows.length]
    if (next) desk.focus(next.id)
  }
  const removers = [
    addCommandHandler(stage, DeskCommands.closeWindow, () => { const id = key(); if (id) desk.close(id) }, free),
    addCommandHandler(stage, DeskCommands.zoomWindow, () => { const id = key(); if (id) desk.toggleMode(id) }, free),
    addCommandHandler(stage, DeskCommands.minimizeWindow, () => { const id = key(); if (id) desk.minimize(id) }, free),
    addCommandHandler(stage, DeskCommands.nextWindow, () => cycle(1), { enabled: () => onDesk(desk.getState()).length > 1 }),
    addCommandHandler(stage, DeskCommands.previousWindow, () => cycle(-1), { enabled: () => onDesk(desk.getState()).length > 1 }),
  ]
  return () => removers.forEach(remove => remove())
}
