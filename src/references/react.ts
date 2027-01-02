import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { attachReferences } from './attach.js'
import type { ReferenceHandle, ReferenceInput, ReferenceOptions } from './attach.js'
import { plainText } from './text.js'
import type { ReferenceSign } from './text.js'

/*
 * @liberation-data/desk/references/react: `useReferences`, and all of `@liberation-data/desk/references` with it. An entry of
 * its own, so a page without React can load that one.
 */
export * from './index.js'

export interface UseReferencesOptions extends ReferenceOptions {
  /** The text, with each reference written out. */
  readonly value: string
}

/** What a text field is given to have references: `<Composer fieldRef={field.ref} value={field.text} onChange={field.onText} … />`. */
export interface ReferenceField<F extends ReferenceInput> {
  readonly ref: (field: F | null) => (() => void) | undefined
  /** The text as a person sees it, for the field's own `value`. */
  readonly text: string
  /** For the field's own `onChange`, which React asks for beside `value`. What was typed arrives at `onChange` above, as a value. */
  readonly onText: () => void
  /** Types a sign at the caret, as a button for it does, and opens its list. For a handler: React can't draw it at once from an effect. */
  readonly start: (sign: ReferenceSign) => void
  /** For the box the field stands in alone, where its marks are laid: `<div {...field.wrapper}>`. A `Composer` has its own. */
  readonly wrapper: { readonly className: string }
}

const wrapper = { className: 'desk-reference-field' } as const

const heard = () => {}

/** References in a text field a component draws: see `attachReferences`. The app keeps the value, as it does any field's. */
export function useReferences<F extends ReferenceInput = ReferenceInput>(options: UseReferencesOptions): ReferenceField<F> {
  const latest = useRef(options)
  latest.current = options
  const handle = useRef<ReferenceHandle | null>(null)
  /**
   * The field's text for the value it last had: words that read as a link are as the person left them, and `\[` in the
   * value. Drawn with the change, as a value that stays the same draws nothing, and React would put back the text it drew.
   */
  const [shown, show] = useState({ value: '', text: '' })
  const ref = useCallback((field: F | null) => {
    if (!field) return undefined
    const drawn = (value: string, text = field.value) => show(was => (was.value === value && was.text === text ? was : { value, text }))
    const attached = attachReferences(field, latest.current.value, () => ({
      ...latest.current,
      // Drawn at once: Return can finish a name and send it, and the app's own key handler comes next, with this value.
      onChange: changed => {
        flushSync(() => {
          drawn(changed)
          latest.current.onChange(changed)
        })
        // An app that turns the change down may draw nothing, and has the field back as it was too.
        handle.current?.set(latest.current.value)
        flushSync(() => drawn(latest.current.value))
      },
    }))
    handle.current = attached
    return () => {
      attached.detach()
      handle.current = null
    }
  }, [])
  const { value } = options
  // Only for the value it last had: one the app puts there is read anew, the same one again too.
  if (value !== shown.value) show({ value, text: plainText(value) })
  useLayoutEffect(() => handle.current?.set(value), [value])
  const start = useCallback((sign: ReferenceSign) => handle.current?.start(sign), [])
  return { ref, text: shown.text, onText: heard, start, wrapper }
}
