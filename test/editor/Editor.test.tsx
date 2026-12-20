// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { canPerform, createDesk, perform } from '../../src/core/index.js'
import { DeskProvider } from '../../src/react/index.js'
import { Editor, EditorCommands, quoteMore } from '../../src/editor/index.js'
import type { EditorHandle } from '../../src/editor/index.js'
import { TextSelection } from 'prosemirror-state'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

// jsdom has no layout: ProseMirror measures ranges to scroll the caret into view.
const none = () => Object.assign([], { item: () => null }) as unknown as DOMRectList
Range.prototype.getClientRects ??= none
Range.prototype.getBoundingClientRect ??= () => new DOMRect()
Element.prototype.getClientRects ??= none

/** From the focused element, as a menu's command does when the editor is in a window with focus. */
const here = () => ({ from: document.activeElement! })

function mount(props: Partial<Parameters<typeof Editor>[0]> = {}) {
  const desk = createDesk()
  const ref = createRef<EditorHandle>()
  const changes: string[] = []
  render(
    <DeskProvider desk={desk}>
      <button type="button">Elsewhere</button>
      <Editor ref={ref} label="Message" onChange={e => changes.push(e.text())} {...props} />
    </DeskProvider>,
  )
  return { desk, editor: ref.current!, changes, field: screen.getByRole('textbox', { name: 'Message' }) }
}

describe('<Editor>', () => {
  it('is a named, multi-line text box', () => {
    const { field } = mount()
    expect(field.getAttribute('aria-multiline')).toBe('true')
    expect(field.getAttribute('contenteditable')).toBe('true')
  })

  it('starts with what it is given, as HTML or text, and gives it back both ways', () => {
    const { editor } = mount({ initial: { html: '<p>Hi <b>Sam</b></p><blockquote><p>old</p></blockquote>' } })
    expect(editor.html()).toBe('<p>Hi <strong>Sam</strong></p><blockquote><p>old</p></blockquote>')
    expect(editor.text()).toBe('Hi Sam\n\n> old')
  })

  it('tells onChange of each change, and replaces its text with setContent', () => {
    const { editor, changes } = mount({ initial: { text: 'a' } })
    act(() => void editor.run(quoteMore))
    expect(changes).toEqual(['> a'])
    act(() => editor.setContent({ text: 'fresh' }))
    expect(editor.text()).toBe('fresh')
    expect(editor.isEmpty()).toBe(false)
  })

  it('shows its placeholder only while empty', () => {
    const { editor, field } = mount({ placeholder: 'Write your message' })
    expect(field.querySelector('[data-placeholder="Write your message"]')).toBeTruthy()
    act(() => editor.setContent({ text: 'x' }))
    expect(field.querySelector('[data-placeholder]')).toBeNull()
  })

  it('answers its commands only while it has focus', () => {
    const { desk, field } = mount({ initial: { text: 'a' } })
    act(() => screen.getByRole('button', { name: 'Elsewhere' }).focus())
    expect(canPerform(desk, EditorCommands.quoteMore, here())).toBe(false)
    act(() => field.focus())
    expect(canPerform(desk, EditorCommands.quoteMore, here())).toBe(true)
    act(() => void perform(desk, EditorCommands.quoteMore, undefined, here()))
    expect(field.querySelector('blockquote')).toBeTruthy()
  })

  it('strikes through with EditorCommands.strikethrough, answered while it has focus', () => {
    const { desk, editor, field } = mount({ initial: { text: 'a' } })
    expect(canPerform(desk, EditorCommands.strikethrough, here())).toBe(false)
    act(() => field.focus())
    act(() => editor.view.dispatch(editor.view.state.tr.setSelection(TextSelection.create(editor.view.state.doc, 1, 2))))
    expect(canPerform(desk, EditorCommands.strikethrough, here())).toBe(true)
    act(() => void perform(desk, EditorCommands.strikethrough, undefined, here()))
    expect(editor.html()).toBe('<p><s>a</s></p>')
  })

  it('shows its label above it, or keeps it for assistive technology only, and choosing it puts the caret in', () => {
    const { field } = mount()
    const label = screen.getByText('Message')
    expect(label.className).toBe('desk-label')
    expect(label.hasAttribute('data-hidden')).toBe(false)
    act(() => label.click())
    expect(document.activeElement).toBe(field)
    cleanup()
    mount({ labelHidden: true })
    expect(screen.getByText('Message').hasAttribute('data-hidden')).toBe(true)
  })

  it('tells assistive technology it is read-only, and when that changes', () => {
    const desk = createDesk()
    const { rerender } = render(
      <DeskProvider desk={desk}>
        <Editor label="Message" editable={false} />
      </DeskProvider>,
    )
    const field = screen.getByRole('textbox', { name: 'Message' })
    expect(field.getAttribute('aria-readonly')).toBe('true')
    rerender(
      <DeskProvider desk={desk}>
        <Editor label="Message" editable />
      </DeskProvider>,
    )
    expect(field.hasAttribute('aria-readonly')).toBe(false)
  })

  it('takes no commands when read-only', () => {
    const { desk, field } = mount({ initial: { text: 'a' }, editable: false })
    expect(field.getAttribute('contenteditable')).toBe('false')
    act(() => field.focus())
    expect(canPerform(desk, EditorCommands.bold, here())).toBe(false)
  })

  it('follows editable as it changes, its commands with it', () => {
    const desk = createDesk()
    const view = (editable: boolean) => (
      <DeskProvider desk={desk}>
        <Editor label="Message" initial={{ text: 'a' }} editable={editable} />
      </DeskProvider>
    )
    const { rerender } = render(view(false))
    const field = screen.getByRole('textbox', { name: 'Message' })
    act(() => field.focus())
    expect(canPerform(desk, EditorCommands.bold, here())).toBe(false)
    rerender(view(true))
    expect(field.getAttribute('contenteditable')).toBe('true')
    expect(canPerform(desk, EditorCommands.quoteMore, here())).toBe(true)
    rerender(view(false))
    expect(field.getAttribute('contenteditable')).toBe('false')
  })

  it('pastes the clipboard as a quote', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { readText: () => Promise.resolve('Theirs') } })
    const { desk, editor, field } = mount()
    act(() => field.focus())
    await act(async () => {
      perform(desk, EditorCommands.pasteAsQuotation, undefined, here())
      await Promise.resolve()
    })
    expect(editor.text()).toContain('> Theirs')
  })

  it('pastes the clipboard as plain text with Paste and Match Style, its quote lines still a quote', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { readText: () => Promise.resolve('Plain\n\n> theirs') } })
    // jsdom has no ClipboardEvent, which ProseMirror's pasteText makes; a browser has.
    vi.stubGlobal('ClipboardEvent', class extends Event { readonly clipboardData = null })
    const { desk, editor, field } = mount()
    act(() => field.focus())
    await act(async () => {
      perform(desk, EditorCommands.pasteAndMatchStyle, undefined, here())
      await Promise.resolve()
    })
    expect(editor.html()).toBe('<p>Plain</p><blockquote><p>theirs</p></blockquote>')
  })

  it('pastes nothing when the clipboard has no text', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { readText: () => Promise.reject(new Error('denied')) } })
    const { desk, editor, field } = mount({ initial: { text: 'mine' } })
    act(() => field.focus())
    await act(async () => {
      perform(desk, EditorCommands.pasteAsQuotation, undefined, here())
      await Promise.resolve()
    })
    expect(editor.text()).toBe('mine')
  })
})
