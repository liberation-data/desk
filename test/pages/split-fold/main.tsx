import { createRoot } from 'react-dom/client'
import '../../../src/css/tokens.css'
import '../../../src/css/windows.css'
import { Split } from '../../../src/react/index.js'

/*
 * A TEST PAGE FOR A SPLIT AT A FOLD (desk#613), for scripts/split-fold-check.mjs. One Split fills the page, after a
 * column `offset` px wide (a sidebar before it, so it doesn't start at the viewport's edge).
 *   ?fold | ?fixed            the props of the same names; &gap=<px>
 *   &at=end &orientation=vertical &dir=rtl
 *   &left=<px>&width=<px> | &top=<px>&height=<px>    the fold tokens, set on the root as a host sets them
 * `window.setFold({ '--desk-fold-left': '500px', … })` sets (or, given null, removes) tokens after it draws.
 */
const params = new URLSearchParams(location.search)
const root = document.documentElement
root.dir = params.get('dir') ?? 'ltr'
declare global {
  interface Window {
    setFold(tokens: Record<string, string | null>): void
  }
}
window.setFold = tokens => {
  for (const [name, value] of Object.entries(tokens)) value === null ? root.style.removeProperty(name) : root.style.setProperty(name, value)
}
for (const side of ['left', 'width', 'top', 'height']) {
  const value = params.get(side)
  if (value !== null) root.style.setProperty(`--desk-fold-${side}`, `${value}px`)
}
const gap = params.get('gap')
const offset = Number(params.get('offset') ?? 0)

createRoot(document.getElementById('root')!).render(
  <div style={{ display: 'flex', flexDirection: params.get('orientation') === 'vertical' ? 'column' : 'row', height: '100vh' }}>
    {offset > 0 && <div id="before" style={{ flex: `0 0 ${offset}px` }} />}
    <div style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
      <Split
        side={<div id="side" style={{ flex: 1 }}>side</div>}
        fold={params.has('fold')}
        fixed={params.has('fixed')}
        {...(gap === null ? {} : { gap: Number(gap) })}
        at={params.get('at') === 'end' ? 'end' : 'start'}
        orientation={params.get('orientation') === 'vertical' ? 'vertical' : 'horizontal'}
      >
        <div id="main" style={{ flex: 1 }}>main</div>
      </Split>
    </div>
  </div>,
)
