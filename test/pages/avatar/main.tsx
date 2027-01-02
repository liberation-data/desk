import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import '../../../src/css/tokens.css'
import '../../../src/css/controls.css'
import '../../../src/css/windows.css'
import '../../../src/css/looks.css'
import '../../../src/css/menus.css'
import '../../../src/css/search.css'
import '../../../src/css/references.css'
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

/*
 * `?forced=1`: an avatar on each row a forced palette fills in the highlight, in a control such a row puts back in the
 * palette, a selected token on one, and off such a row, for the check's
 * forced-colours run: on a highlighted row its letters must show on the highlight, not a blank disc (desk#614).
 */
const ROWS: Record<string, (avatars: ReactNode) => ReactNode> = {
  list: a => <div className="desk-list-row" data-selected=""><span className="desk-list-leading">{a}</span></div>,
  table: a => <table className="desk-table"><tbody><tr data-selected=""><td>{a}</td></tr></tbody></table>,
  'chip in a table': a => <table className="desk-table"><tbody><tr data-selected=""><td><span className="desk-chip">{a}</span></td></tr></tbody></table>,
  'selected token in a table': a => <table className="desk-table"><tbody><tr data-selected=""><td><span className="desk-chip desk-token" data-selected="">{a}</span></td></tr></tbody></table>,
  'button in a list': a => <div className="desk-list-row" data-selected=""><button type="button">{a}</button></div>,
  'button in a table': a => <table className="desk-table"><tbody><tr data-selected=""><td><button type="button">{a}</button></td></tr></tbody></table>,
  'segmented control in a table': a => <table className="desk-table"><tbody><tr data-selected=""><td><div className="desk-segmented"><button type="button">{a}</button></div></td></tr></tbody></table>,
  'chip in a list': a => <div className="desk-list-row" data-selected=""><span className="desk-chip">{a}</span></div>,
  'selected token in a list': a => <div className="desk-list-row" data-selected=""><span className="desk-chip desk-token" data-selected="">{a}</span></div>,
  'search row': a => <div className="desk-search-row" data-active=""><span className="desk-search-icon">{a}</span></div>,
  'reference option': a => <div className="desk-reference-option" data-active="">{a}</div>,
  'disabled list row': a => <div className="desk-list-row" data-disabled=""><span className="desk-list-leading">{a}</span></div>,
  'button off a row': a => <button type="button">{a}</button>,
  'menu item': a => <div className="desk-menu" style={{ position: 'static', animation: 'none' }}><div className="desk-menu-item" data-active="">{a}</div></div>,
  sidebar: a => <button type="button" className="desk-sidebar-item" data-current="">{a}</button>,
  outline: a => <div className="desk-outline-row" data-current="">{a}</div>,
  'pop-up option': a => <div className="desk-popup-option" data-active="">{a}</div>,
  token: a => <span className="desk-chip desk-token" data-selected="">{a}</span>,
  'tab bar': a => <button type="button" className="desk-tab-bar-item" aria-current="page">{a}</button>,
  'off a row': a => <div>{a}</div>,
}
const FORCED_TONES: readonly (AvatarTone | undefined)[] = [undefined, 'neutral', 'accent', 'ok']

createRoot(document.getElementById('root')!).render(params.get('forced') === '1' ? (
  <div style={{ padding: 32, display: 'grid', gap: 24 }}>
    {Object.entries(ROWS).map(([where, row]) => (
      <div key={where} data-where={where}>
        {row(<span style={{ display: 'inline-flex', gap: 16, padding: 8 }}>{FORCED_TONES.map(tone => <Avatar key={tone ?? 'hue'} name="Wren Mills" size="large" {...(tone ? { tone } : {})} />)}</span>)}
      </div>
    ))}
  </div>
) : (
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
  </div>
))
