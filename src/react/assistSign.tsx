import { useEffect, useSyncExternalStore } from 'react'
import type { RefObject } from 'react'
import { assistSign, assistSignText, drawAssistSignIn, stopAssistSign, watchAssistSign } from '../core/assistSign.js'
import type { AssistSign } from '../core/assistSign.js'

/*
 * The assistant's sign in a Desk window's own title bar (core/assistSign.ts, desk#372): while the host's assistant is
 * driving this app and the control it last touched is in this window, the window wears the assisted border and its
 * bar says who is using it, with a Stop button. A bare window doesn't draw it: the page frame does.
 */

/** The sign this window draws now, or null: registers the window as one that draws it while `draws`. */
export function useAssistSign(element: RefObject<HTMLElement | null>, draws: boolean): AssistSign | null {
  const sign = useSyncExternalStore(watchAssistSign, assistSign, () => null)
  useEffect(() => {
    const el = element.current
    if (!draws || !el) return
    return drawAssistSignIn(el)
  }, [draws, element])
  return sign?.window && sign.window === element.current ? sign : null
}

/** The label and Stop, in the title bar. */
export function AssistSignLabel({ sign }: { readonly sign: AssistSign }) {
  return (
    <span className="desk-assist-sign">
      <span className="desk-assist-sign-text">{assistSignText(sign)}</span>
      <button type="button" className="desk-assist-sign-stop" aria-label={`Stop ${sign.name}`} onClick={stopAssistSign}>
        Stop
      </button>
    </span>
  )
}
