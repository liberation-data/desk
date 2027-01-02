import { createRoot } from 'react-dom/client'
import '../../../src/css/tokens.css'
import '../../../src/css/controls.css'
import '../../../src/css/windows.css'
import '../../../src/css/looks.css'
import { applyThemeBasics } from '../../../src/core/index.js'
import type { Look } from '../../../src/core/index.js'
import { Avatar } from '../../../src/react/index.js'
import type { AvatarKind, AvatarSize, AvatarTone } from '../../../src/react/index.js'

/*
 * A TEST PAGE FOR THE AVATAR (desk#614): the widest initials there are (two wide Latin capitals, one with an accent over
 * it, a Han character, an Arabic pair), as a person's circle and an agent's square, at each size, in a hue and in the
 * neutral tone, and in a hue on a suggestion reached, filled with the accent. `?look=mac|gnome|windows` wears that look,
 * `&scale=1.5` sets the text size and `&touch=1` asks for the touch ramp. scripts/avatar-check.mjs measures it.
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
/** A hue's fill, and the neutral tone's, whose edge is drawn inside the shape and leaves the letters less room. */
const TONES: readonly (AvatarTone | undefined)[] = [undefined, 'neutral']

createRoot(document.getElementById('root')!).render(
  <div style={{ padding: 32, display: 'grid', gap: 32, background: '#fff' }}>
    {TONES.map(tone =>
      KINDS.map(kind =>
        SIZES.map(size => (
          <div key={`${tone}-${kind}-${size}`} style={{ display: 'flex', gap: 32 }}>
            {NAMES.map(name => (
              <Avatar key={name} name={name} kind={kind} size={size} {...(tone ? { tone } : {})} />
            ))}
          </div>
        )),
      ),
    )}
    {/* On a TokenField suggestion reached, filled with the accent: each avatar takes an edge there, inside its shape. */}
    {KINDS.map(kind =>
      SIZES.map(size => (
        <div key={`active-${kind}-${size}`} className="desk-popup-option desk-token-suggestion" data-active style={{ display: 'flex', gap: 32 }}>
          {NAMES.map(name => (
            <Avatar key={name} name={name} kind={kind} size={size} />
          ))}
        </div>
      )),
    )}
  </div>,
)
