import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { registerAssistField } from '../core/assist.js'
import type { AssistFieldSpec, AssistValue } from '../core/assist.js'

/** What a widget says of itself as a field, beside its element: read afresh only when it changes. */
type Described = Pick<AssistFieldSpec, 'name' | 'kind' | 'options' | 'min' | 'max' | 'step'>

/** What a widget does as a field, read from its latest props at each call. */
interface Acts {
  readonly set: (value: AssistValue) => void
  /** What it holds; given, the field is undoable. Never null. */
  readonly get?: () => AssistValue
  readonly disabled?: () => boolean
}

/**
 * Registers a Desk widget that is no native form control (a switch, a segmented control, a pop-up button) as a field
 * for a host's assistant (core/assist.ts), on `element`, while it is drawn. Registered again only when its element or
 * description changes, so its id holds while it lives however often it draws; what it does follows its latest props.
 */
export function useAssistField(element: RefObject<Element | null>, described: Described, acts: Acts): void {
  const latest = useRef(acts)
  latest.current = acts
  const said = JSON.stringify(described)
  const undoable = acts.get !== undefined
  const registered = useRef<{ readonly el: Element; readonly said: string; readonly undoable: boolean; readonly stop: () => void } | null>(null)
  useEffect(() => {
    const el = element.current
    const was = registered.current
    if (was && was.el === el && was.said === said && was.undoable === undoable) return
    was?.stop()
    registered.current = el
      ? {
          el, said, undoable,
          stop: registerAssistField({
            ...(JSON.parse(said) as Described),
            element: el,
            set: value => latest.current.set(value),
            disabled: () => latest.current.disabled?.() ?? false,
            ...(undoable ? { get: () => latest.current.get!() } : {}),
          }),
        }
      : null
  })
  useEffect(() => () => {
    registered.current?.stop()
    registered.current = null
  }, [])
}
