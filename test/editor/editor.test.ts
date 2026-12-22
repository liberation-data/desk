// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { Slice } from 'prosemirror-model'
import { EditorState, TextSelection } from 'prosemirror-state'
import type { Transaction } from 'prosemirror-state'
import type { Command } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import { fromHTML, fromPlainText, toPlainText } from '../../src/editor/convert.js'
import { undo } from 'prosemirror-history'
import { editorState, insertQuotation, mountEditor, quoteLess, quoteMore, splitQuote, struckRuns, toggleBold, toggleList, toggleStrikethrough } from '../../src/editor/editor.js'
import type { EditorHandle } from '../../src/editor/editor.js'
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

  /** Types text a character at a time, as the keyboard does, so the input rules see it. */
  function type(view: EditorView, text: string): void {
    for (const ch of text) {
      const { from, to } = view.state.selection
      const handled = view.someProp('handleTextInput', f => f(view, from, to, ch, () => view.state.tr.insertText(ch, from, to)))
      if (!handled) view.dispatch(view.state.tr.insertText(ch, from, to))
    }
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

  // desk#365: a copy of later items of a numbered list numbers them from where they are in it, not from its start.
  describe('copying items of a numbered list', () => {
    /** Copies from the start of the text `from` to the end of the text `to`, as HTML and as plain text. */
    function copy(html: string, from: string, to: string, backward = false) {
      const element = document.createElement('div')
      document.body.append(element)
      const editor = mountEditor(element, { label: 'Message', content: { html } })
      const { view } = editor
      const find = (word: string, end: boolean) => {
        let at = -1
        view.state.doc.descendants((node, p) => {
          if (at < 0 && node.isText && node.text === word) at = p + (end ? word.length : 0)
        })
        expect(at).toBeGreaterThan(-1)
        return at
      }
      const [anchor, head] = backward ? [find(to, true), find(from, false)] : [find(from, false), find(to, true)]
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, anchor, head)))
      const { dom, text } = view.serializeForClipboard(view.state.selection.content())
      const out = { html: dom.innerHTML, text }
      editor.destroy()
      element.remove()
      return out
    }

    it('numbers items 2 and 3 from 2, in the plain text and the HTML', () => {
      const { html, text } = copy('<ol><li><p>a</p></li><li><p>b</p></li><li><p>c</p></li></ol>', 'b', 'c')
      expect(text).toBe('2. b\n3. c')
      expect(html).toMatch(/<ol start="2"/)
    })

    it('numbers from where they are in a list that starts at 5', () => {
      const { html, text } = copy('<ol start="5"><li><p>a</p></li><li><p>b</p></li><li><p>c</p></li></ol>', 'b', 'c')
      expect(text).toBe('6. b\n7. c')
      expect(html).toMatch(/<ol start="6"/)
    })

    it('numbers each list from its own first item copied, nested ones too', () => {
      const nested = '<ol><li><p>a</p></li><li><p>b</p><ol start="3"><li><p>x</p></li><li><p>y</p></li></ol></li><li><p>c</p></li></ol>'
      const { html } = copy(nested, 'y', 'c')
      // The outer list from its second item, the inner one from its second, which is 4.
      expect(html).toMatch(/<ol start="2"[^>]*>.*<ol start="4"/)
    })

    it('numbers a list inside a quote or a bullet item, and a selection made backwards', () => {
      const quoted = '<blockquote><ol><li><p>a</p></li><li><p>b</p></li><li><p>c</p></li></ol></blockquote>'
      expect(copy(quoted, 'b', 'c').html).toMatch(/<ol start="2"/)
      expect(copy(quoted, 'a', 'b', true).html).not.toMatch(/start=/)
      const inBullet = '<ul><li><p>p</p><ol><li><p>a</p></li><li><p>b</p></li><li><p>c</p></li></ol></li></ul>'
      expect(copy(inBullet, 'b', 'c', true).text).toBe('- 2. b\n  3. c')
    })

    it('leaves the numbers of a copy from the first item, and of a list copied whole, as they are', () => {
      expect(copy('<ol start="5"><li><p>a</p></li><li><p>b</p></li></ol>', 'a', 'b').text).toBe('5. a\n6. b')
      const whole = copy('<p>p</p><ol start="5"><li><p>a</p></li><li><p>b</p></li></ol><p>q</p>', 'p', 'q')
      expect(whole.text).toContain('5. a\n6. b')
      expect(whole.html).toMatch(/<ol start="5"/)
    })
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
    type(typed.editor.view, 'is ~~Monday~~ Tuesday')
    expect(typed.editor.html()).toBe('<p>is <s>Monday</s> Tuesday</p>')
    type(typed.editor.view, ' ~~~ and ~~ x~~')
    expect(typed.editor.html()).toBe('<p>is <s>Monday</s> Tuesday ~~~ and ~~ x~~</p>')
    typed.done()
  })

  it('keeps the marks of typed ~~text~~ (bold after plain text stays bold), and strikes no line break', () => {
    const { editor, done } = mounted('x')
    const { view } = editor
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)))
    type(view, ' ')
    editor.run(toggleBold)
    type(view, '~~a~~')
    expect(editor.html()).toBe('<p>x <strong><s>a</s></strong></p>')
    editor.setContent({ text: '~~a\nb~' })
    view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)))
    type(view, '~')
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

describe('VoiceOver’s words around struck text (desk#369)', () => {
  /** Mounts HTML with navigator.platform set as the device would report it. */
  function mountedOn(platform: string, html: string, onChange?: (editor: EditorHandle) => void) {
    const before = Object.getOwnPropertyDescriptor(window.navigator, 'platform')
    Object.defineProperty(window.navigator, 'platform', { value: platform, configurable: true })
    const element = document.createElement('div')
    document.body.append(element)
    const editor = mountEditor(element, { label: 'Message', content: { html }, ...(onChange ? { onChange } : {}) })
    const done = () => {
      editor.destroy()
      element.remove()
      if (before) Object.defineProperty(window.navigator, 'platform', before)
      else delete (window.navigator as { platform?: string }).platform
    }
    return { editor, done }
  }
  const ends = (editor: EditorHandle) => ({
    start: [...editor.view.dom.querySelectorAll('.desk-struck-start')].map(el => el.textContent),
    end: [...editor.view.dom.querySelectorAll('.desk-struck-end')].map(el => el.textContent),
  })

  it('finds each run once, with bold inside it one run, and a line break ending one', () => {
    const runs = (html: string) =>
      struckRuns(fromHTML(html)).map(({ first, last }) => [first.from, last.to])
    expect(runs('<p>a <s>b <strong>c</strong> d</s> e</p>')).toEqual([[3, 8]])
    expect(runs('<p><s>x</s> y <s>z</s></p>')).toEqual([[1, 2], [5, 6]])
    expect(runs('<p><s>one</s><br><s>two</s></p>')).toEqual([[1, 4], [5, 8]])
    expect(runs('<ul><li><p><s>item</s></p></li></ul><blockquote><p>q <s>w</s></p></blockquote>')).toEqual([[3, 7], [14, 15]])
    expect(runs('<p><s>a <a href="https://x.test">b</a> c</s></p>')).toEqual([[1, 6]])
    expect(runs('<p><s>x</s></p><p><s>y</s></p>')).toEqual([[1, 2], [4, 5]])
    expect(runs('<p>plain</p>')).toEqual([])
  })

  it('on a Mac, marks the first and last text of each run, and only those', () => {
    const { editor, done } = mountedOn('MacIntel', '<p>a <s>b <strong>c</strong> d</s> e <s>f</s></p>')
    expect(ends(editor)).toEqual({ start: ['b ', 'f'], end: [' d', 'f'] })
    // Typing keeps them on the run's ends.
    editor.run((state, dispatch) => (dispatch?.(state.tr.insertText('X', 1)), true))
    expect(ends(editor)).toEqual({ start: ['b ', 'f'], end: [' d', 'f'] })
    // A move of the caret alone, which changes no text, keeps them.
    editor.run((state, dispatch) => (dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, 3))), true))
    expect(ends(editor)).toEqual({ start: ['b ', 'f'], end: [' d', 'f'] })
    editor.run((state, dispatch) => (dispatch?.(state.tr.removeMark(1, state.doc.content.size, schema.marks.strike)), true))
    expect(ends(editor)).toEqual({ start: [], end: [] })
    // A new document keeps them too.
    editor.setContent({ html: '<p><s>g</s> h</p>' })
    expect(ends(editor)).toEqual({ start: ['g'], end: ['g'] })
    done()
  })

  it('during an input method’s composition only moves the marks, and finds them again after it', () => {
    const { editor, done } = mountedOn('MacIntel', '<p><s>g</s> h</p>')
    const composing = (tr: Transaction) => tr.setMeta('composition', 1)
    // Text composed into the run leaves its marks where they were; a run struck mid-composition waits for the next change.
    editor.run((state, dispatch) => (dispatch?.(composing(state.tr.insertText('に', 1))), true))
    expect(ends(editor)).toEqual({ start: ['g'], end: ['g'] })
    editor.run((state, dispatch) => (dispatch?.(composing(state.tr.addMark(4, 6, schema.marks.strike.create()))), true))
    expect(ends(editor)).toEqual({ start: ['g'], end: ['g'] })
    editor.run((state, dispatch) => (dispatch?.(state.tr.insertText('!', state.doc.content.size - 1)), true))
    expect(ends(editor)).toEqual({ start: ['にg', 'h!'], end: ['にg', 'h!'] })
    done()
  })

  it('finds the marks again when a composition ends, though nothing else changes', async () => {
    const { editor, done } = mountedOn('MacIntel', '<p><s>g</s> h</p>')
    editor.run((state, dispatch) => (dispatch?.(state.tr.insertText('に', 2).setMeta('composition', 1)), true))
    expect(ends(editor)).toEqual({ start: ['g'], end: ['g'] })
    editor.view.dom.dispatchEvent(new CompositionEvent('compositionend'))
    await new Promise(resolve => setTimeout(resolve))
    expect(ends(editor)).toEqual({ start: ['gに'], end: ['gに'] })
    done()
  })

  it('finding them again after a composition is no change: no onChange, nothing to undo, and a new document meanwhile is kept', async () => {
    let changes = 0
    const { editor, done } = mountedOn('MacIntel', '<p><s>g</s> h</p>', () => changes++)
    editor.run((state, dispatch) => (dispatch?.(state.tr.insertText('に', 2).setMeta('composition', 1)), true))
    expect(changes).toBe(1)
    editor.view.dom.dispatchEvent(new CompositionEvent('compositionend'))
    await new Promise(resolve => setTimeout(resolve))
    expect(changes).toBe(1)
    expect(editor.run(undo)).toBe(true)
    expect(editor.text()).toBe('~~g~~ h')
    expect(editor.run(undo)).toBe(false)
    editor.view.dom.dispatchEvent(new CompositionEvent('compositionend'))
    editor.setContent({ html: '<p>a <s>b</s></p>' })
    await new Promise(resolve => setTimeout(resolve))
    expect(changes).toBe(2)
    expect(editor.html()).toBe('<p>a <s>b</s></p>')
    expect(ends(editor)).toEqual({ start: ['b'], end: ['b'] })
    done()
  })

  it('leaves the marks alone if the next composition has begun by then', async () => {
    const { editor, done } = mountedOn('MacIntel', '<p><s>g</s> h</p>')
    editor.run((state, dispatch) => (dispatch?.(state.tr.insertText('に', 2).setMeta('composition', 1)), true))
    editor.view.dom.dispatchEvent(new CompositionEvent('compositionend'))
    editor.view.dom.dispatchEvent(new CompositionEvent('compositionstart'))
    await new Promise(resolve => setTimeout(resolve))
    expect(editor.view.composing).toBe(true)
    expect(ends(editor)).toEqual({ start: ['g'], end: ['g'] })
    done()
  })

  it('adds nothing on Linux or Windows, where the reader says it already', () => {
    for (const platform of ['Linux x86_64', 'Win32']) {
      const { editor, done } = mountedOn(platform, '<p>a <s>b</s> c</p>')
      expect(ends(editor)).toEqual({ start: [], end: [] })
      done()
    }
  })

  it('is never in the text: the DOM’s text, html(), text() and a copy are the same as without it', () => {
    const html = '<p>a <s>b <strong>c</strong> d</s> e</p><ul><li><p><s>item</s></p></li></ul>'
    const read = (platform: string) => {
      const { editor, done } = mountedOn(platform, html)
      const { view } = editor
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, view.state.doc.content.size - 3)))
      const copy = view.serializeForClipboard(view.state.selection.content())
      const out = { dom: view.dom.textContent, html: editor.html(), text: editor.text(), copied: copy.text, copiedHTML: copy.dom.innerHTML }
      done()
      return out
    }
    const mac = read('MacIntel')
    expect(mac).toEqual(read('Linux x86_64'))
    expect(mac.html).not.toMatch(/desk-struck|strikethrough/)
    expect(mac.copiedHTML).not.toMatch(/desk-struck|strikethrough/)
  })

  it('keeps the caret and a selection where they were: positions in the marked text map as in plain text', () => {
    const { editor, done } = mountedOn('MacIntel', '<p>a <s>bcd</s> e</p>')
    const { view } = editor
    const marked = view.dom.querySelector('.desk-struck-start')!.firstChild!
    expect(view.posAtDOM(marked, 0)).toBe(3)
    expect(view.posAtDOM(marked, 3)).toBe(6)
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 4)))
    expect(view.domAtPos(view.state.selection.from).node.textContent).toBe('bcd')
    done()
  })
})
