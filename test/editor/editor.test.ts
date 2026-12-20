// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { Slice } from 'prosemirror-model'
import { EditorState, TextSelection } from 'prosemirror-state'
import type { Command } from 'prosemirror-state'
import { fromPlainText, toPlainText } from '../../src/editor/convert.js'
import { undo } from 'prosemirror-history'
import { editorState, insertQuotation, mountEditor, quoteLess, quoteMore, splitQuote, toggleBold, toggleList, toggleStrikethrough } from '../../src/editor/editor.js'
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

  it('quotes the whole list from inside it, as an item can’t start with a quote', () => {
    const quoted = run(at('- a|\n- b'), quoteMore)
    expect(text(quoted)).toBe('> - a\n> - b')
    expect(text(run(quoted, quoteLess))).toBe('- a\n- b')
  })

  it('quotes a list item’s later paragraph inside the item', () => {
    const state = editorState(schema.node('doc', null, [schema.node('bullet_list', null, [schema.node('list_item', null, [schema.node('paragraph', null, schema.text('a')), schema.node('paragraph', null, schema.text('b'))])])]))
    const inB = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 6)))
    expect(run(inB, quoteMore).doc.toString()).toBe('doc(bullet_list(list_item(paragraph("a"), blockquote(paragraph("b")))))')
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

  it('strikes the selection through, and back', () => {
    const state = at('ab|')
    const all = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, 3)))
    const struck = run(all, toggleStrikethrough)
    expect(struck.doc.firstChild!.firstChild!.marks.map(m => m.type.name)).toEqual(['strike'])
    expect(run(struck, toggleStrikethrough).doc.firstChild!.firstChild!.marks).toEqual([])
  })
})

describe('mountEditor', () => {
  // jsdom has no layout, nor ClipboardEvent: ProseMirror measures ranges to scroll the caret into view.
  const none = () => Object.assign([], { item: () => null }) as unknown as DOMRectList
  Range.prototype.getClientRects ??= none
  Range.prototype.getBoundingClientRect ??= () => new DOMRect()
  Element.prototype.getClientRects ??= none

  function mounted(content: string) {
    const element = document.createElement('div')
    document.body.append(element)
    const editor = mountEditor(element, { label: 'Message', content: { text: content } })
    return { editor, done: () => (editor.destroy(), element.remove()) }
  }

  /** Pastes plain text with the caret after `offset` characters of the first line. */
  function paste(content: string, offset: number, text: string): string {
    const { editor, done } = mounted(content)
    const { view } = editor
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(0))))
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, view.state.selection.from + offset)))
    view.pasteText(text, new Event('paste') as ClipboardEvent)
    const html = editor.html()
    done()
    return html
  }

  it('pastes plain text’s quotes and lists whole, its paragraphs at either end joining the line', () => {
    expect(paste('ab', 1, '> q\n\nz')).toBe('<p>a</p><blockquote><p>q</p></blockquote><p>zb</p>')
    expect(paste('ab', 1, '- one\n- two')).toBe('<p>a</p><ul><li><p>one</p></li><li><p>two</p></li></ul><p>b</p>')
    expect(paste('ab', 1, 'x\n\ny')).toBe('<p>ax</p><p>yb</p>')
  })

  it('pastes HTML’s table cells apart and its raised numbers raised, and its own copy back as an open slice', () => {
    const { editor, done } = mounted('ab\n\ncd')
    const { view } = editor
    const event = () => new Event('paste') as ClipboardEvent
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)))
    // The editor's own copy of "b" and "c", across the paragraphs: it marks the slice open at both ends.
    const copied = view.serializeForClipboard(view.state.doc.slice(2, 6)).dom.innerHTML
    expect(copied).toContain('data-pm-slice')
    view.pasteHTML(`<meta charset="utf-8">${copied}`, event())
    expect(editor.html()).toBe('<p>ab</p><p>cb</p><p>cd</p>')
    view.pasteHTML('<meta charset="utf-8"><table><tr><td>10</td><td>20</td></tr></table><p>x<sup>2</sup></p>', event())
    expect(editor.html()).toBe('<p>ab</p><p>c10 20</p><p>x²b</p><p>cd</p>')
    done()
  })

  // desk#359: ⇧⌘X (Ctrl+Shift+X off a Mac) and typed ~~text~~ strike through.
  it('strikes the selection with Shift and Mod and X, and strikes typed ~~text~~, its tildes gone', () => {
    const { editor, done } = mounted('ab')
    const { view } = editor
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 3)))
    const key = new KeyboardEvent('keydown', { key: 'X', keyCode: 88, ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })
    view.dom.dispatchEvent(key)
    expect(key.defaultPrevented).toBe(true)
    expect(editor.html()).toBe('<p><s>ab</s></p>')
    done()
    const typed = mounted('')
    const type = (text: string) => {
      for (const ch of text) {
        const { from, to } = typed.editor.view.state.selection
        const handled = typed.editor.view.someProp('handleTextInput', f => f(typed.editor.view, from, to, ch, () => typed.editor.view.state.tr.insertText(ch, from, to)))
        if (!handled) typed.editor.view.dispatch(typed.editor.view.state.tr.insertText(ch, from, to))
      }
    }
    type('is ~~Monday~~ Tuesday')
    expect(typed.editor.html()).toBe('<p>is <s>Monday</s> Tuesday</p>')
    type(' ~~~ and ~~ x~~')
    expect(typed.editor.html()).toBe('<p>is <s>Monday</s> Tuesday ~~~ and ~~ x~~</p>')
    typed.done()
  })

  it('keeps the marks of typed ~~text~~ (bold after plain text stays bold), and strikes no line break', () => {
    const { editor, done } = mounted('x')
    const { view } = editor
    const type = (text: string) => {
      for (const ch of text) {
        const { from, to } = view.state.selection
        const handled = view.someProp('handleTextInput', f => f(view, from, to, ch, () => view.state.tr.insertText(ch, from, to)))
        if (!handled) view.dispatch(view.state.tr.insertText(ch, from, to))
      }
    }
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)))
    type(' ')
    editor.run(toggleBold)
    type('~~a~~')
    expect(editor.html()).toBe('<p>x <strong><s>a</s></strong></p>')
    editor.setContent({ text: '~~a\nb~' })
    view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)))
    type('~')
    expect(editor.html()).toBe('<p>~~a<br>b~~</p>')
    done()
  })

  it('pastes ~~text~~ and <del> struck, and copies struck text as ~~text~~ in its plain text', () => {
    expect(paste('ab', 1, 'is ~~Monday~~')).toBe('<p>ais <s>Monday</s>b</p>')
    const { editor, done } = mounted('ab')
    const { view } = editor
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)))
    view.pasteHTML('<meta charset="utf-8"><p>x<del>y</del></p>', new Event('paste') as ClipboardEvent)
    expect(editor.html()).toBe('<p>ax<s>y</s>b</p>')
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 5)))
    expect(view.serializeForClipboard(view.state.selection.content()).text).toBe('ax~~y~~b')
    editor.setContent({ html: '<blockquote><p>one <s>two</s></p><p>three</p></blockquote>' })
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 5, 8)))
    expect(view.serializeForClipboard(view.state.selection.content()).text).toBe(' ~~tw~~')
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2, 13)))
    expect(view.serializeForClipboard(view.state.selection.content()).text).toBe('> one ~~two~~\n>\n> th')
    done()
  })

  // A copy's plain text is what ProseMirror's was but for struck text, quotes, lists and line breaks: a link's
  // address isn't added (a browser's copy hasn't it, and Paste and Match Style would put it in the text).
  it('copies a link as its text alone, and items and line breaks as the plain text has them', () => {
    const { editor, done } = mounted('')
    const { view } = editor
    const copy = (html: string, from: number, to: number) => {
      editor.setContent({ html })
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)))
      return view.serializeForClipboard(view.state.selection.content()).text
    }
    expect(copy('<p>see <a href="https://x.org/">the docs</a> now</p>', 6, 9)).toBe('he ')
    expect(copy('<p>see <a href="https://x.org/">the <s>docs</s></a> now</p>', 1, 17)).toBe('see the ~~docs~~ now')
    expect(copy('<ul><li><p>alpha</p></li><li><p>beta</p></li></ul>', 4, 7)).toBe('lph')
    expect(copy('<ul><li><p>alpha</p></li><li><p>beta</p></li></ul>', 4, 13)).toBe('- lpha\n- b')
    expect(copy('<blockquote><p>quoted</p></blockquote><p>after</p>', 3, 13)).toBe('> uoted\n\naf')
    expect(copy('<p>a<br>b</p>', 1, 4)).toBe('a\nb')
    expect(copy('<p>one</p><p>two</p>', 2, 7)).toBe('ne\n\nt')
    done()
  })

  it('keeps Tab in a list, though its item can go no deeper: focus doesn’t jump to the next control', () => {
    const tab = (content: string) => {
      const { editor, done } = mounted(content)
      const { view } = editor
      view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(0))))
      const event = new KeyboardEvent('keydown', { key: 'Tab', keyCode: 9, bubbles: true, cancelable: true })
      view.dom.dispatchEvent(event)
      done()
      return event.defaultPrevented
    }
    expect(tab('- first\n- second')).toBe(true)
    expect(tab('plain')).toBe(false)
  })

  it('starts again at setContent: Undo goes no further back', () => {
    const { editor, done } = mounted('one')
    editor.run((state, dispatch) => (dispatch?.(state.tr.insertText('X', 1)), true))
    editor.setContent({ text: 'fresh' })
    expect(editor.run(undo)).toBe(false)
    expect(editor.text()).toBe('fresh')
    done()
  })
})
