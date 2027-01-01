import { createRoot } from 'react-dom/client'
import '../../../src/css/tokens.css'
import '../../../src/css/windows.css'
import '../../../src/css/controls.css'
import '../../../src/css/overlays.css'
import '../../../src/css/setup.css'
import { Button, Sheet, Split, Wizard } from '../../../src/react/index.js'

/*
 * A TEST PAGE FOR A SPLIT AT A FOLD (desk#613), for scripts/split-fold-check.mjs. One Split fills the page, after a
 * column `offset` px wide (a sidebar before it, so it doesn't start at the viewport's edge), and one `after` px wide
 * after it (so the split can end before a hinge). It is in a window's frame, as Desk draws one: `window.moveFrame(px)`
 * moves that frame along, as a window dragged in the desktop layout moves, with no resize.
 *   ?fold | ?fixed            the props of the same names; &gap=<px>
 *   &at=end &orientation=vertical &dir=rtl
 *   &left=<px>&width=<px> | &top=<px>&height=<px>    the fold tokens, set on the root as a host sets them
 * `window.setFold({ '--desk-fold-left': '500px', … })` sets (or, given null, removes) tokens after it draws.
 *   &in=sheet | &in=wizard    the Split, 400 × 240px, in an open Sheet (it slides in) or a Wizard's step (it slides in
 *                             too) instead, with no frame, column or tokens: a check sets them once the entrance ends
 *   &toolbar=<n>              a row of n Buttons (their hover a transition) above the Split
 */
const params = new URLSearchParams(location.search)
const root = document.documentElement
root.dir = params.get('dir') ?? 'ltr'
declare global {
  interface Window {
    setFold(tokens: Record<string, string | null>): void
    moveFrame(by: number): void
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
const after = Number(params.get('after') ?? 0)
window.moveFrame = by => {
  const frame = document.querySelector<HTMLElement>('[data-desk-window]')!
  frame.style.translate = params.get('orientation') === 'vertical' ? `0 ${by}px` : `${by}px 0`
}

const inside = params.get('in')
const toolbar = Number(params.get('toolbar') ?? 0)
const split = (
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
)
const sized = <div style={{ width: 400, height: 240, display: 'flex', flexDirection: 'column' }}>{split}</div>

createRoot(document.getElementById('root')!).render(
  inside === 'sheet' ? (
    <Sheet open onDismiss={() => {}} title="Sheet">{sized}</Sheet>
  ) : inside === 'wizard' ? (
    <Wizard steps={[{ id: 'one', name: 'One', title: 'Step', body: sized }]} index={0} onIndexChange={() => {}} onFinish={() => {}} />
  ) : (
    <>
      {toolbar > 0 && (
        <div id="toolbar" style={{ display: 'flex' }}>
          {Array.from({ length: toolbar }, (_, i) => <Button key={i}>Button {i + 1}</Button>)}
        </div>
      )}
      <div style={{ display: 'flex', flexDirection: params.get('orientation') === 'vertical' ? 'column' : 'row', height: '100vh' }}>
        {offset > 0 && <div id="before" style={{ flex: `0 0 ${offset}px` }} />}
        <div data-desk-window="w" style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
          {split}
        </div>
        {after > 0 && <div id="after" style={{ flex: `0 0 ${after}px` }} />}
      </div>
    </>
  ),
)
