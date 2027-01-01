import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../../src/css/tokens.css'
import '../../../src/css/controls.css'
import '../../../src/css/windows.css'
import '../../../src/css/looks.css'
import { applyThemeBasics } from '../../../src/core/index.js'
import type { Look } from '../../../src/core/index.js'
import { List, ListFact, ListRow, Pane, PaneHeader, Toggle } from '../../../src/react/index.js'

/*
 * A TEST PAGE FOR THE INSET-GROUPED LIST (desk#616): a phone's settings screen in a recessed Pane. `?look=mac|gnome|windows`
 * and `&mode=light|dark` wear that look, `&rtl=1` reads it right to left, `&scale=1.5` sets the text size, `&touch=1`
 * asks for the touch ramp, and `&inset=0` draws the lists edge to edge. scripts/list-check.mjs measures it.
 */
const params = new URLSearchParams(location.search)
applyThemeBasics({ mode: params.get('mode') === 'dark' ? 'dark' : 'light', look: (params.get('look') ?? 'mac') as Look })
const root = document.documentElement
if (params.get('rtl') === '1') root.dir = 'rtl'
if (params.get('touch') === '1') root.dataset.typeRamp = 'touch'
if (params.get('scale')) root.style.setProperty('--desk-text-scale', params.get('scale')!)
const inset = params.get('inset') !== '0'

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' } as const
const Icon = () => <svg viewBox="0 0 24 24" {...stroke}><circle cx="12" cy="12" r="8" /></svg>

function Switch({ initial = false }: { readonly initial?: boolean }) {
  const [on, setOn] = useState(initial)
  return <Toggle checked={on} onChange={setOn} />
}

createRoot(document.getElementById('root')!).render(
  <div style={{ height: '100vh', background: 'var(--desk-surface)', color: 'var(--desk-ink)', fontFamily: 'var(--desk-font)', fontSize: 'var(--desk-text-body)' }}>
    <Pane recessed header={<PaneHeader large title="Settings" />}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--desk-space-5)', paddingBlock: 'var(--desk-space-2) var(--desk-space-5)' }}>
        <List caption="Connections" footer="Turning Wi-Fi off keeps the rides you saved on this phone." inset={inset}>
          <ListRow title="Wi-Fi" leading={<Icon />} trailing={<Switch initial />} />
          <ListRow title="Bluetooth" subtitle="Heart-rate strap and lights" leading={<Icon />} trailing={<Switch />} />
          <ListRow title="Account" subtitle="alex@example.com" leading={<Icon />} detail="Signed in" onOpen={() => {}} />
          <ListRow title="Help" leading={<Icon />} href="#help" />
        </List>
        <List caption="About this phone" inset={inset}>
          <ListFact label="Name" value="Alex’s phone" />
          <ListFact label="Version" value="0.97.0" />
        </List>
      </div>
    </Pane>
  </div>,
)
