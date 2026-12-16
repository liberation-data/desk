// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { Slice } from 'prosemirror-model'
import { EditorState, TextSelection } from 'prosemirror-state'
import type { Command } from 'prosemirror-state'
import { fromPlainText, toPlainText } from '../../src/editor/convert.js'
import { editorState, insertQuotation, quoteLess, quoteMore, splitQuote, toggleBold, toggleList } from '../../src/editor/editor.js'
import { schema } from '../../src/editor/schema.js'

/** A state from plain text, with the caret where the `|` was. */
function at(text: string): EditorState {
  const marked = fromPlainText(text)
  let pos = -1
  marked.descendants((node, p) => {
    if (pos < 0 && node.isText && node.text!.includes('|')) pos = p + node.text!.indexOf('|')
  })
  const doc = marked.type.schema.node('doc', null, marked.content).replace(pos, pos + 1, Slice.empty)
  const state = editorState(doc)
  return state.apply(state.tr.setSelection(TextSelection.create(doc, pos)))
}

function run(state: EditorState, command: Command): EditorState {
  let next = state
  const handled = command(state, tr => (next = state.apply(tr)))
  expect(handled).toBe(true)
  return next
}

const text = (state: EditorState) => toPlainText(state.doc)

describe('Return in a quote', () => {
  it('splits the quote around a new unquoted line, caret on it', () => {
    const next = run(at('> one two|three\n> four'), splitQuote)
    expect(text(next)).toBe('> one two\n\n\n\n> three\n> four')
    expect(next.selection.$from.parent.type.name).toBe('paragraph')
    expect(next.selection.$from.node(1).type.name).toBe('paragraph')
  })

  it('drops the spaces that would start the second half', () => {
    expect(text(run(at('> Are you in| for Saturday?'), splitQuote))).toBe('> Are you in\n\n\n\n> for Saturday?')
  })

  it('leaves no empty quote behind at the quote’s end or start', () => {
    expect(text(run(at('> one|'), splitQuote))).toBe('> one\n\n')
    expect(text(run(at('> |one'), splitQuote))).toBe('\n\n> one')
  })

  it('splits every level of a nested quote', () => {
    expect(text(run(at('> a\n>> b|c'), splitQuote))).toBe('> a\n>\n>> b\n\n\n\n>> c')
  })

  it('takes out a selection first, then splits where it was', () => {
    const state = at('> |one two three')
    // "two " selected: the quote splits between "one " and "three".
    const selected = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 6, 10)))
    expect(text(run(selected, splitQuote))).toBe('> one \n\n\n\n> three')
  })

  it('leaves Return outside a quote, and in a list inside one, to the others', () => {
    expect(splitQuote(at('plain|'), undefined)).toBe(false)
    expect(splitQuote(at('> - item|'), undefined)).toBe(false)
  })
})

describe('quote level', () => {
  it('goes up and back down', () => {
    const quoted = run(at('a|'), quoteMore)
    expect(text(quoted)).toBe('> a')
    expect(text(run(quoted, quoteLess))).toBe('a')
  })

  it('has nothing to lower outside a quote', () => {
    expect(quoteLess(at('a|'), undefined)).toBe(false)
  })
})

describe('Paste as Quotation', () => {
  it('puts the text in a quote where the caret is, its own quotes deeper', () => {
    const next = run(at('Mine|'), insertQuotation('Theirs\n> older'))
    expect(text(next)).toBe('Mine\n\n> Theirs\n>\n>> older')
  })

  it('does nothing with blank text', () => {
    expect(insertQuotation('  \n')(at('a|'), undefined)).toBe(false)
  })
})

describe('lists and marks', () => {
  it('makes a list and takes it away again', () => {
    const listed = run(at('a|'), toggleList(schema.nodes.bullet_list))
    expect(text(listed)).toBe('- a')
    expect(text(run(listed, toggleList(schema.nodes.bullet_list)))).toBe('a')
  })

  it('bolds the selection', () => {
    const state = at('ab|')
    const all = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, 3)))
    const bold = run(all, toggleBold)
    expect(bold.doc.firstChild!.firstChild!.marks.map(m => m.type.name)).toEqual(['strong'])
  })
})
