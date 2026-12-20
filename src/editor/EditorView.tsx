import { forwardRef, useLayoutEffect, useRef } from 'react'
import type { ForwardedRef } from 'react'
import type { Command } from 'prosemirror-state'
import { undo, redo } from 'prosemirror-history'
import { useCommand } from '../react/commands.js'
import { insertQuotation, mountEditor, quoteLess, quoteMore, toggleBold, toggleItalic, toggleList, toggleStrikethrough } from './editor.js'
import type { EditorContent, EditorHandle } from './editor.js'
import { schema } from './schema.js'

/*
 * A RICH TEXT FIELD for writing more than a line: a message, a note, a comment. Paragraphs, quotes, lists, bold,
 * italic and links; nothing else gets in (schema.ts), pasted or not. It reads and gives back HTML and plain text.
 *
 * IT ANSWERS DESK COMMANDS WHILE IT HAS FOCUS, so an app's Format menu drives it the way its keys do: the app puts
 * `menuCommand('Bold', EditorCommands.bold, { shortcut: 'mod+b' })` in its menu, and the item is enabled only when
 * an editor can take it. The keys work without a menu.
 *
 * Uncontrolled, as a text area with a default value is: give it `initial`, read it through the ref (`html()`,
 * `text()`) or `onChange`. Replace its text with `setContent`.
 */

/** The commands an editor answers while it has focus. Bind them in the app's menus. */
export const EditorCommands = {
  bold: 'desk.text.bold',
  italic: 'desk.text.italic',
  /** Format ▸ Strikethrough (⇧⌘X, as Google Docs, Gmail and Slack have it). */
  strikethrough: 'desk.text.strikethrough',
  /** Format ▸ Quote Level ▸ Increase (⌘' in Apple Mail). */
  quoteMore: 'desk.text.quote.more',
  /** Format ▸ Quote Level ▸ Decrease (⌥⌘'). */
  quoteLess: 'desk.text.quote.less',
  bulletList: 'desk.text.list.bullets',
  numberedList: 'desk.text.list.numbers',
  /** Edit ▸ Paste as Quotation (⇧⌘V in Apple Mail): the clipboard's text, quoted. */
  pasteAsQuotation: 'desk.text.pasteAsQuotation',
  /** Edit ▸ Paste and Match Style (⌥⇧⌘V): the clipboard's text alone, its bold, links and colours left behind. */
  pasteAndMatchStyle: 'desk.text.pasteAndMatchStyle',
  undo: 'desk.text.undo',
  redo: 'desk.text.redo',
} as const

export interface EditorProps {
  /** Its label, shown above it as a text field's is: "Message". A placeholder is an example, never the label. */
  readonly label: string
  /**
   * Keep the label for assistive technology, hide it on screen: for a body that is plainly what its window is for,
   * as a message's body is in a compose window.
   */
  readonly labelHidden?: boolean
  readonly placeholder?: string
  /** The text it starts with, as HTML or plain text. Read once, as a text area's default value is. */
  readonly initial?: EditorContent
  /** After each change to the text. */
  readonly onChange?: (editor: EditorHandle) => void
  /** Read-only when false. Default true. */
  readonly editable?: boolean
  readonly autoFocus?: boolean
  /** No edge or ground of its own: it fills a space that has them, as a message's body fills a compose window. */
  readonly bare?: boolean
  readonly className?: string
}

function assign<T>(ref: ForwardedRef<T>, value: T | null) {
  if (typeof ref === 'function') ref(value)
  else if (ref) ref.current = value
}

export const Editor = forwardRef<EditorHandle, EditorProps>(function Editor(
  { label, labelHidden, placeholder, initial, onChange, editable = true, autoFocus, bare, className },
  ref,
) {
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorHandle | null>(null)
  // The latest callback, without remounting the editor when it changes.
  const changed = useRef(onChange)
  changed.current = onChange

  useLayoutEffect(() => {
    const handle = mountEditor(host.current!, { label, placeholder, content: initial, editable, onChange: e => changed.current?.(e) })
    editor.current = handle
    assign(ref, handle)
    if (autoFocus) handle.focus()
    return () => {
      assign(ref, null)
      editor.current = null
      handle.destroy()
    }
    // Mounted once: label, placeholder, initial and editable are read as it starts, as a text area's default is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useLayoutEffect(() => {
    editor.current?.setEditable(editable)
  }, [editable])

  const can = (command: Command) => () => Boolean(editor.current && editable && command(editor.current.view.state))
  const on = (id: string, command: Command) =>
    // eslint-disable-next-line react-hooks/rules-of-hooks
    useCommand(id, () => void editor.current?.run(command), { at: host, enabled: can(command) })
  on(EditorCommands.bold, toggleBold)
  on(EditorCommands.italic, toggleItalic)
  on(EditorCommands.strikethrough, toggleStrikethrough)
  on(EditorCommands.quoteMore, quoteMore)
  on(EditorCommands.quoteLess, quoteLess)
  on(EditorCommands.bulletList, toggleList(schema.nodes.bullet_list))
  on(EditorCommands.numberedList, toggleList(schema.nodes.ordered_list))
  on(EditorCommands.undo, undo)
  on(EditorCommands.redo, redo)
  // The two pastes that read the clipboard's text themselves: a page may only, when someone asked through a menu.
  const pasteText = (put: (handle: EditorHandle, text: string) => void) => async () => {
    const text = await navigator.clipboard.readText().catch(() => '')
    const handle = editor.current
    if (handle && text.trim()) {
      handle.focus()
      put(handle, text)
    }
  }
  const canPaste = { at: host, enabled: () => Boolean(editor.current && editable) }
  useCommand(EditorCommands.pasteAsQuotation, pasteText((handle, text) => handle.run(insertQuotation(text))), canPaste)
  // As pasted plain text: its "> " lines and lists still read as written (the editor's clipboardTextParser).
  useCommand(EditorCommands.pasteAndMatchStyle, pasteText((handle, text) => handle.view.pasteText(text)), canPaste)

  // A field: its label above, 4 px apart, as TextField's. Choosing the label puts the caret in the editor.
  return (
    <div className="desk-field desk-editor-field">
      <span className="desk-label" data-hidden={labelHidden || undefined} onClick={() => editor.current?.focus()}>
        {label}
      </span>
      <div ref={host} className={className ? `desk-editor ${className}` : 'desk-editor'} data-bare={bare || undefined} />
    </div>
  )
})
