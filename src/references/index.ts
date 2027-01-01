/*
 * @liberation-data/desk/references: naming things in a text field. Type `@` or `/`, choose from a list, and the text holds
 * a reference: the name for the person, and which one it is for the app.
 *
 * Its own entry, so an app whose fields name nothing loads none of it. `attachReferences` works on any <textarea> or
 * <input>, with no React in the page; `useReferences`, in `@liberation-data/desk/references/react`, is the same for a
 * component. Its style sheet is separate too, and not in desk.css: import `@liberation-data/desk/css/references.css` beside
 * it.
 */
export { attachReferences } from './attach.js'
export type { ReferenceHandle, ReferenceInput, ReferenceLookup, ReferenceOptions, ReferenceQuery } from './attach.js'
export type { ReferenceAnswer, ReferenceChoice } from './list.js'
export { plainText, referencesIn, writeReference } from './text.js'
export type { PlacedReference, Reference, ReferenceSign } from './text.js'
