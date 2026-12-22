import { baseKeymap, chainCommands, toggleMark } from 'prosemirror-commands'
import { history, redo, undo } from 'prosemirror-history'
import { InputRule, inputRules, wrappingInputRule } from 'prosemirror-inputrules'
import { keymap } from 'prosemirror-keymap'
import { Fragment, NodeRange, Slice } from 'prosemirror-model'
import type { Node as PMNode, NodeType, ResolvedPos } from 'prosemirror-model'
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list'
import { EditorState, Plugin, TextSelection } from 'prosemirror-state'
import type { Command } from 'prosemirror-state'
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view'
import { isApplePlatform } from '../core/shortcuts.js'
import { fromHTML, fromPlainText, isEmptyDoc, readablePastedHTML, toHTML, toPlainText } from './convert.js'
import { schema } from './schema.js'

/*
 * THE EDITOR WITHOUT REACT: its state, its keys, and a view on an element. `<Editor>` (EditorView.tsx) mounts one of
 * these; a page without React can call `mountEditor` itself.
 *
 * KEYS ARE THE ONES MAC APPS USE: ⌘B and ⌘I, ⇧⌘X to strike through (Google Docs', Gmail's and Slack's), ⌘Z and ⇧⌘Z, ⌘' and ⌥⌘' for a quote's level as Apple Mail has them,
 * Tab and ⇧Tab to indent a list item (and only in a list: elsewhere Tab moves focus on, as a text field's does),
 * ⇧Return for a line break. Typing "> ", "- " or "1. " at the start of a line starts a quote or a list, and
 * ~~text~~ strikes the text through, as Markdown writes it.
 *
 * RETURN INSIDE A QUOTE SPLITS IT, as Apple Mail's does: the quote above, a new unquoted line, the rest of the
 * quote below. That is how a reply is written between the lines it answers.
 */

/** Ways an editor's text comes in: as HTML (a message being replied to) or as plain text. */
export type EditorContent = { readonly html: string } | { readonly text: string }

export const docOf = (content: EditorContent | undefined): PMNode =>
  !content ? fromPlainText('') : 'html' in content ? fromHTML(content.html) : fromPlainText(content.text)

/** The innermost quote's depth at a position, or the outermost one's; 0 when it isn't in a quote. */
function quoteDepth($pos: EditorState['selection']['$from'], outermost: boolean): number {
  let found = 0
  for (let d = $pos.depth; d > 0; d--) {
    if ($pos.node(d).type === schema.nodes.blockquote) {
      found = d
      if (!outermost) return d
    }
  }
  return found
}

/** A cut quote, less the empty line left at the cut: `null` if nothing is left in it. */
function trimmed(node: PMNode, atEnd: boolean): PMNode | null {
  if (node.isTextblock) return node.content.size ? node : null
  const children: PMNode[] = []
  node.forEach(child => children.push(child))
  const i = atEnd ? children.length - 1 : 0
  const edge = children[i] ? trimmed(children[i], atEnd) : null
  if (edge) children[i] = edge
  else children.splice(i, 1)
  return children.length ? node.copy(Fragment.from(children)) : null
}

/** Return inside a quote: the quote splits around a new unquoted line. Not in a list, where Return makes an item. */
export const splitQuote: Command = (state, dispatch) => {
  let tr = state.tr
  if (!state.selection.empty) tr = tr.deleteSelection()
  const $from = tr.selection.$from
  const depth = quoteDepth($from, true)
  if (!depth || !$from.parent.isTextblock) return false
  for (let d = $from.depth; d > depth; d--) if ($from.node(d).type === schema.nodes.list_item) return false
  if (!dispatch) return true
  const quote = $from.node(depth)
  const start = $from.before(depth)
  const at = $from.pos - (start + 1)
  // The spaces after the caret would start the quote's second half: they go, as Apple Mail drops them.
  const spaces = /^[ \t]*/.exec($from.parent.textBetween($from.parentOffset, $from.parent.content.size, '\n', '\n'))![0].length
  const before = trimmed(quote.cut(0, at), true)
  const after = trimmed(quote.cut(at + spaces), false)
  const line = schema.node('paragraph')
  tr.replaceWith(start, $from.after(depth), [...(before ? [before] : []), line, ...(after ? [after] : [])])
  tr.setSelection(TextSelection.create(tr.doc, start + (before?.nodeSize ?? 0) + 1))
  dispatch(tr.scrollIntoView())
  return true
}

/**
 * One quote level more: the selected blocks go inside a quote. Where they can't (a list item's first paragraph),
 * the nearest block around them that can: in a list, the whole list.
 */
export const quoteMore: Command = (state, dispatch) => {
  const { $from, $to } = state.selection
  const inner = $from.blockRange($to)
  if (!inner) return false
  const quote = schema.nodes.blockquote
  for (let depth = inner.depth; depth >= 0; depth--) {
    const range = new NodeRange($from, $to, depth)
    const blocks: PMNode[] = []
    for (let i = range.startIndex; i < range.endIndex; i++) blocks.push(range.parent.child(i))
    if (!range.parent.canReplaceWith(range.startIndex, range.endIndex, quote) || !quote.validContent(Fragment.from(blocks))) continue
    if (dispatch) dispatch(state.tr.wrap(range, [{ type: quote }]).scrollIntoView())
    return true
  }
  return false
}

/** One quote level less: the selected blocks come out of the innermost quote around them. */
export const quoteLess: Command = (state, dispatch) => {
  const { $from, $to } = state.selection
  const range = $from.blockRange($to, node => node.type === schema.nodes.blockquote)
  if (!range) return false
  if (dispatch) dispatch(state.tr.lift(range, range.depth - 1).scrollIntoView())
  return true
}

const inList = (state: EditorState, type: NodeType): boolean => {
  const { $from } = state.selection
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type === type) return true
  return false
}

/** A list of this kind, or, already in one, back to paragraphs. */
export const toggleList =
  (type: NodeType): Command =>
  (state, dispatch, view) =>
    inList(state, type) ? liftListItem(schema.nodes.list_item)(state, dispatch, view) : wrapInList(type)(state, dispatch, view)

export const toggleBold: Command = toggleMark(schema.marks.strong)
export const toggleItalic: Command = toggleMark(schema.marks.em)
export const toggleStrikethrough: Command = toggleMark(schema.marks.strike)

/**
 * "~~text~~" typed: the text struck through, the tildes gone. Not "~~~", not with a space just inside, and not across
 * a line break (\ufffc, as the rule reads one).
 */
const strikeTyped = new InputRule(/(?:^|[^~])(~~(?!\s)[^~\ufffc]*[^~\s\ufffc]~~)$/, (state, match, start, end) => {
  const from = start + match[0].length - match[1]!.length
  // The text keeps its own marks (bold, a link) and gains the strike; the tildes go, the last one never typed. What is
  // typed next isn't struck.
  return state.tr
    .addMark(from + 2, end - 1, schema.marks.strike.create())
    .delete(end - 1, end)
    .delete(from, from + 2)
    .removeStoredMark(schema.marks.strike)
})

/** Text as a quote where the selection is: Paste as Quotation. Its own "> " lines quote further in. */
export const insertQuotation =
  (text: string): Command =>
  (state, dispatch) => {
    if (!text.trim()) return false
    if (dispatch) dispatch(state.tr.replaceSelectionWith(schema.node('blockquote', null, fromPlainText(text).content)).scrollIntoView())
    return true
  }

/** "> " starts a quote, "- " "* " "• " a bulleted list, "1. " a numbered one, at the start of a line. */
const typing = inputRules({
  rules: [
    strikeTyped,
    wrappingInputRule(/^\s*>\s$/, schema.nodes.blockquote),
    wrappingInputRule(/^\s*([-*•])\s$/, schema.nodes.bullet_list),
    wrappingInputRule(
      /^(\d{1,3})[.)]\s$/,
      schema.nodes.ordered_list,
      match => ({ order: Number(match[1]) }),
      (match, node) => node.childCount + (node.attrs.order as number) === Number(match[1]),
    ),
  ],
})

const keys = keymap({
  'Mod-z': undo,
  'Shift-Mod-z': redo,
  'Mod-y': redo,
  'Mod-b': toggleBold,
  'Mod-i': toggleItalic,
  'Shift-Mod-x': toggleStrikethrough,
  "Mod-'": quoteMore,
  "Mod-Alt-'": quoteLess,
  'Shift-Enter': (state, dispatch) => {
    if (dispatch) dispatch(state.tr.replaceSelectionWith(schema.node('hard_break')).scrollIntoView())
    return true
  },
  Enter: chainCommands(splitListItem(schema.nodes.list_item), splitQuote),
  // Only in a list: elsewhere these return false, and Tab moves focus on. In a list Tab stays, though the item can
  // go no deeper (the first one), so it doesn't land on the next control, as a Send button may be.
  Tab: (state, dispatch) => sinkListItem(schema.nodes.list_item)(state, dispatch) || inList(state, schema.nodes.list_item),
  'Shift-Tab': liftListItem(schema.nodes.list_item),
})

/** The words shown in an empty editor. */
const placeholder = (text: string) =>
  new Plugin({
    props: {
      decorations: state =>
        text && isEmptyDoc(state.doc)
          ? DecorationSet.create(state.doc, [Decoration.node(0, state.doc.firstChild!.nodeSize, { class: 'desk-editor-placeholder', 'data-placeholder': text })])
          : null,
    },
  })

/** Where a text node sits in the document, from before its first character to after its last. */
interface TextSpan {
  readonly from: number
  readonly to: number
}

/**
 * Each struck run in the document, as the first and last text nodes it spans: a run is struck text nodes side by side in
 * one text block, so bold or a link inside it, which splits the `<s>` ProseMirror draws, is still one run. Anything else
 * between them (a line break) ends it, so each line's run is read as its own.
 */
export function struckRuns(doc: PMNode): Array<{ readonly first: TextSpan; readonly last: TextSpan }> {
  const runs: Array<{ first: TextSpan; last: TextSpan }> = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    let run: { first: TextSpan; last: TextSpan } | null = null
    node.forEach((child, offset) => {
      const at = { from: pos + 1 + offset, to: pos + 1 + offset + child.nodeSize }
      if (child.isText && schema.marks.strike.isInSet(child.marks)) {
        if (run) run.last = at
        else runs.push((run = { first: at, last: at }))
      } else run = null
    })
    return false
  })
  return runs
}

const struckDecorations = (doc: PMNode): DecorationSet =>
  DecorationSet.create(
    doc,
    struckRuns(doc).flatMap(({ first, last }) => [
      Decoration.inline(first.from, first.to, { class: 'desk-struck-start' }),
      Decoration.inline(last.from, last.to, { class: 'desk-struck-end' }),
    ]),
  )

/**
 * VOICEOVER IS TOLD WHERE STRUCK TEXT STARTS AND ENDS (desk#369). Browsers expose `<s>` as a deletion, which Orca says
 * ("deletion start", "deletion end") and VoiceOver doesn't: it reads struck text as plain text. So on Apple platforms,
 * where VoiceOver is the reader, each struck run's first and last text nodes get a class, and editor.css gives them
 * "strikethrough" and "end strikethrough" as generated content's alternative text: nothing shown, nothing in the
 * DOM's text, so the caret, a selection and a copy never pass through it, and as a decoration it is never in `html()`
 * or `text()`. Elsewhere, where Orca already says it, nothing is added, so it isn't said twice.
 */
const struckWords: Plugin<DecorationSet> = new Plugin<DecorationSet>({
  state: {
    init: (_, state) => struckDecorations(state.doc),
    // During an input method's composition the marks are only mapped, not found again: an inline decoration that
    // changes under the text being composed can break the composition. Its end, or the next change, finds them again.
    apply: (tr, set) => {
      if (tr.getMeta(struckWords)) return struckDecorations(tr.doc)
      if (!tr.docChanged) return set
      return tr.getMeta('composition') !== undefined ? set.map(tr.mapping, tr.doc) : struckDecorations(tr.doc)
    },
  },
  props: {
    decorations: (state): DecorationSet | null => struckWords.getState(state) ?? null,
    handleDOMEvents: {
      // Nothing need follow a composition, so its end asks for the runs to be found: in a later task, after ProseMirror
      // has read what it left in the DOM, and not if the next composition has begun by then.
      compositionend: view => {
        setTimeout(() => {
          if (!view.isDestroyed && !view.composing) view.dispatch(view.state.tr.setMeta(struckWords, true))
        })
        return false
      },
    },
  },
})

/**
 * A state with the editor's keys, typing shortcuts, history and placeholder, and on Apple platforms VoiceOver's words
 * around struck text (read from the platform when the state is made): for a view of one's own, or a test.
 */
export const editorState = (doc: PMNode, opts: { readonly placeholder?: string | undefined } = {}): EditorState =>
  EditorState.create({
    doc,
    plugins: [typing, keys, keymap(baseKeymap), history(), placeholder(opts.placeholder ?? ''), ...(isApplePlatform() ? [struckWords] : [])],
  })

export interface MountOptions {
  readonly content?: EditorContent | undefined
  /** Its accessible name: "Message". Required, as a text field's label is. */
  readonly label: string
  readonly placeholder?: string | undefined
  /** Called after each change to the text. */
  readonly onChange?: (editor: EditorHandle) => void
  readonly editable?: boolean
}

/** An editor, to read, fill and drive. */
export interface EditorHandle {
  readonly view: EditorView
  /** The text as HTML: p, blockquote, ul, ol, li, br, strong, em, s and a. */
  html(): string
  /** The text as plain text, with "> " quotes, "- " lists and ~~struck~~ text. */
  text(): string
  isEmpty(): boolean
  /** Replaces everything, as a new start: Undo doesn't go back past it. */
  setContent(content: EditorContent): void
  /** Runs a command on the editor (`quoteMore`, `toggleBold`…), as its key would. */
  run(command: Command): boolean
  /** Read-only when false: no typing, no commands, and assistive technology is told it is read-only. */
  setEditable(editable: boolean): void
  focus(): void
  destroy(): void
}

/**
 * The open left edge's numbered lists numbered from the first item copied, not from where the list starts (desk#365):
 * a copy is the selection's content, parents and all, so a list cut from item 2 still says it starts at 1. Each list
 * on the edge, nested ones too, numbers from its own first copied item; one copied whole is left as it is.
 */
function renumbered(content: Fragment, $from: ResolvedPos, depth: number, open: number): Fragment {
  const first = content.firstChild
  if (!first || depth > open) return content
  const inner = renumbered(first.content, $from, depth + 1, open)
  const attrs = first.type === schema.nodes.ordered_list ? { ...first.attrs, order: (first.attrs.order as number) + $from.index(depth) } : first.attrs
  return content.replaceChild(0, first.type.create(attrs, inner, first.marks))
}

/** Puts an editor in `element`. The caller removes it with `destroy()`. */
export function mountEditor(element: HTMLElement, opts: MountOptions): EditorHandle {
  let handle: EditorHandle
  let pastedText: Slice | null = null
  let editable = opts.editable ?? true
  const view = new EditorView(element, {
    state: editorState(docOf(opts.content), { placeholder: opts.placeholder }),
    editable: () => editable,
    // Read again on every update, so a change to `editable` reaches aria-readonly.
    attributes: () => ({
      role: 'textbox',
      'aria-multiline': 'true',
      'aria-label': opts.label,
      ...(editable ? {} : { 'aria-readonly': 'true' }),
      class: 'desk-editor-text',
      spellcheck: 'true',
    }),
    // HTML pasted says what it said, as a draft opened from it does: a table's cells apart, 10⁶ not 106 (convert.ts).
    transformPastedHTML: readablePastedHTML,
    // Plain text pasted reads as its writer laid it out: "> " lines a quote, "- " lines a list.
    // A paragraph at either end joins the line it's pasted into; a quote or a list stays whole.
    clipboardTextParser: text => {
      const { content } = fromPlainText(text)
      const open = (node: PMNode | null) => (node?.type === schema.nodes.paragraph ? 1 : 0)
      return (pastedText = new Slice(content, open(content.firstChild), open(content.lastChild)))
    },
    // A copy (or drag) of later items of a numbered list numbers them from where they are in it, in its HTML and its
    // plain text alike (desk#365). Only the selection's own content is renumbered: its parents are what $from walks.
    transformCopied: (slice, view) => {
      const { selection } = view.state
      return slice.eq(selection.content()) ? new Slice(renumbered(slice.content, selection.$from, 1, slice.openStart), slice.openStart, slice.openEnd) : slice
    },
    // Copied as plain text, it is the plain text the editor sends (toPlainText): struck text as ~~text~~, a quote's
    // lines with "> ". Words copied from inside one paragraph are its text alone, without the quote or list around it.
    // A link is its text alone, as a browser copies it: its address would go into the text pasted back.
    clipboardTextSerializer: slice => {
      let node = schema.topNodeType.create(null, slice.content)
      for (let depth = Math.min(slice.openStart, slice.openEnd); depth > 0 && node.childCount === 1 && !node.isTextblock; depth--)
        node = node.firstChild!
      const doc = node.isTextblock ? schema.topNodeType.create(null, schema.nodes.paragraph.create(null, node.content)) : schema.topNodeType.create(null, slice.content)
      return toPlainText(EditorState.create({ doc }).tr.removeMark(0, doc.content.size, schema.marks.link).doc)
    },
    // ProseMirror opens a parsed slice all the way down, which would pour a pasted quote or list into the line:
    // the text's slice goes in as made above. It is parsed and transformed in one call, so this is that slice.
    transformPasted: slice => {
      const made = pastedText
      pastedText = null
      return made ?? slice
    },
    dispatchTransaction(tr) {
      view.updateState(view.state.apply(tr))
      if (tr.docChanged) opts.onChange?.(handle)
    },
  })
  handle = {
    view,
    html: () => toHTML(view.state.doc),
    text: () => toPlainText(view.state.doc),
    isEmpty: () => isEmptyDoc(view.state.doc),
    setContent: content => view.updateState(editorState(docOf(content), { placeholder: opts.placeholder })),
    run: command => command(view.state, view.dispatch, view),
    setEditable: next => {
      editable = next
      view.setProps({})
    },
    focus: () => view.focus(),
    destroy: () => view.destroy(),
  }
  return handle
}
