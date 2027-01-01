import { createRoot } from 'react-dom/client'
import '../../../src/css/tokens.css'
import '../../../src/css/controls.css'
import '../../../src/css/windows.css'
import '../../../src/css/looks.css'
import { applyThemeBasics } from '../../../src/core/index.js'
import type { Look } from '../../../src/core/index.js'
import { Avatar } from '../../../src/react/index.js'
import type { AvatarKind, AvatarSize } from '../../../src/react/index.js'

/*
 * A TEST PAGE FOR THE AVATAR (desk#614): the widest initials there are (two wide Latin capitals, one with an accent over
 * it, a Han character, an Arabic pair), as a person's circle and an agent's square, at each size. `?look=mac|gnome|windows`
 * wears that look, `&scale=1.5` sets the text size and `&touch=1` asks for the touch ramp. scripts/avatar-check.mjs
 * measures it.
 */
const params = new URLSearchParams(location.search)
applyThemeBasics({ mode: 'light', look: (params.get('look') ?? 'mac') as Look })
const root = document.documentElement
if (params.get('touch') === '1') root.dataset.typeRamp = 'touch'
if (params.get('scale')) root.style.setProperty('--desk-text-scale', params.get('scale')!)

/** Names whose initials are the widest: "WM", "MW", "ŴŴ", "山", and an Arabic pair. */
const NAMES = ['Wren Mills', 'Mika Ward', 'Ŵyn Ŵolf', '山田 花子', 'سامي مراد']
const SIZES: readonly AvatarSize[] = ['small', 'regular', 'large']
const KINDS: readonly AvatarKind[] = ['person', 'agent']

createRoot(document.getElementById('root')!).render(
  <div style={{ padding: 32, display: 'grid', gap: 32, background: '#fff' }}>
    {KINDS.map(kind =>
      SIZES.map(size => (
        <div key={`${kind}-${size}`} style={{ display: 'flex', gap: 32 }}>
          {NAMES.map(name => (
            <Avatar key={name} name={name} kind={kind} size={size} />
          ))}
        </div>
      )),
    )}
  </div>,
)
