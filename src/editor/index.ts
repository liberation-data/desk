/*
 * @liberation-data/desk/editor: a rich text editor on ProseMirror, for writing mail, notes and comments.
 *
 * Its own entry, so an app that doesn't edit rich text loads none of it: the ProseMirror packages are optional peer
 * dependencies, installed by the apps that import this. Its style sheet is separate too, and not in desk.css:
 * import `@liberation-data/desk/css/editor.css` beside it.
 */
export { Editor, EditorCommands } from './EditorView.js'
export type { EditorProps } from './EditorView.js'
export {
  editorState,
  insertQuotation,
  mountEditor,
  quoteLess,
  quoteMore,
  splitQuote,
  toggleBold,
  toggleItalic,
  toggleStrikethrough,
  toggleList,
} from './editor.js'
export type { EditorContent, EditorHandle, MountOptions } from './editor.js'
export { fromHTML, fromPlainText, isEmptyDoc, toHTML, toPlainText } from './convert.js'
export { parsePlain, quote } from './plain.js'
export type { Block } from './plain.js'
export { safeHref, schema } from './schema.js'
