import { useState } from 'react'
import type { ReactNode } from 'react'
import { Toggle } from '../../../src/react/index.js'

/*
 * What the List, ListRow and ListFact pages share (desk#616): the recess their cards stand on, as a phone's screen is, and
 * a switch that switches. Here rather than in components/, where every file is a page.
 */

/** The recess, as under a phone's settings, with room above and below the card. */
export const OnRecess = ({ children }: { readonly children: ReactNode }) => (
  <div className="desk-recessed" style={{ inlineSize: '100%', paddingBlock: 'var(--desk-space-3)' }}>{children}</div>
)

/** A Toggle holding its own value, named by the row it is in. */
export function Switch({ initial = false, disabled }: { readonly initial?: boolean; readonly disabled?: boolean }) {
  const [on, setOn] = useState(initial)
  return <Toggle checked={on} onChange={setOn} disabled={disabled ?? false} />
}
