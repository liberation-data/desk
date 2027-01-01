import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../../src/css/tokens.css'
import '../../../src/css/controls.css'
import '../../../src/css/looks.css'
import '../../../src/css/windows.css'
import '../../../src/css/overlays.css'
import { applyThemeBasics } from '../../../src/core/index.js'
import type { Look } from '../../../src/core/index.js'
import { TabBar } from '../../../src/react/index.js'
import { deskIcon } from '../../../src/react/icons.js'
import type { TabBarItem, TabBarLayout } from '../../../src/react/index.js'

/*
 * A TEST PAGE FOR THE TAB BAR (desk#617): a mail app's four places over a busy list that scrolls under the bar, keeping
 * its last row clear of it by --desk-tab-bar-room (and of the rail by --desk-tab-bar-room-start).
 * `?look=mac|gnome|windows&mode=light|dark` wears that look; `&layout=rail|bar|auto` forces the rail or the bar (auto, the default, follows the width); `&dir=rtl` reads
 * right to left; `&scale=1.5` is the text size; `&ramp=touch` the phone's type ramp; `&long=1` gives the places long names;
 * `&hide=1` puts the bar in a view kept hidden; `&five=1` adds a fifth place, the most it takes; `&scroll=pane` has the
 * list scroll in a Pane's body filling the screen, as in a Desk window, not the page; `&windows=1` puts the list and the
 * bar in a Desk window (#own) on a stage beside a second window with no bar (#other), with a toast fixed to the screen
 * outside both, as Desk portals it. Each row is a tab stop, so Tab walks the list under the bar.
 */
const params = new URLSearchParams(location.search)
applyThemeBasics({ mode: params.get('mode') === 'dark' ? 'dark' : 'light', look: (params.get('look') ?? 'mac') as Look })
const root = document.documentElement
document.body.style.background = 'var(--desk-surface)'
if (params.get('dir') === 'rtl') root.dir = 'rtl'
if (params.get('ramp') === 'touch') root.dataset.typeRamp = 'touch'
if (params.get('scale')) root.style.setProperty('--desk-text-scale', params.get('scale')!)
const layout = (params.get('layout') ?? undefined) as TabBarLayout | undefined
const long = params.get('long') === '1'
const hide = params.get('hide') === '1'
const pane = params.get('scroll') === 'pane'
const windows = params.get('windows') === '1'

// The page's own icons, in Desk's stroke (HIG §2 Icons); Settings is Desk's gear.
const stroke = (d: string) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
)
const PLACES: TabBarItem[] = [
  { id: 'inbox', label: long ? 'Inbox for every account' : 'Inbox', icon: stroke('M3 13h5l1.5 3h5l1.5-3h5M5 5h14l2 8v6H3v-6z'), count: 3, countLabel: n => `${n} unread` },
  { id: 'flagged', label: long ? 'Flagged conversations' : 'Flagged', icon: stroke('M5 21V4h11l-2 4 2 4H5') },
  { id: 'outbox', label: long ? 'Outbox, waiting to send' : 'Outbox', icon: stroke('M12 15V3M7 8l5-5 5 5M4 14v6h16v-6'), count: 120, countLabel: n => `${n} waiting to send` },
  { id: 'settings', label: long ? 'Settings and accounts' : 'Settings', icon: deskIcon('gear') },
]

if (params.get('five') === '1') PLACES.push({ id: 'drafts', label: long ? 'Drafts not yet sent' : 'Drafts', icon: stroke('M4 20h4l11-11-4-4L4 16z') })

const HUES = [12, 48, 96, 160, 210, 265, 320]
const rows = Array.from({ length: 30 }, (_, i) => ({
  from: ['alex@example.com', 'sam@example.com', 'robin@example.org', 'jo@example.net'][i % 4]!,
  subject: ['Ride on Saturday', 'Chain and cassette', 'Route for the loop', 'Club dinner', 'Photos from the climb'][i % 5]!,
  hue: HUES[i % HUES.length]!,
}))

function Page() {
  const [place, setPlace] = useState('inbox')
  const content = (
    <main
      id="content"
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'var(--desk-tab-bar-room)',
        paddingInlineStart: 'var(--desk-tab-bar-room-start)',
      }}
    >
      <h1 style={{ margin: 0, padding: '8px 16px', fontSize: 'var(--desk-text-hero)' }}>{PLACES.find(p => p.id === place)?.label}</h1>
      <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
        {rows.map((row, i) => (
          <li
            key={i}
            className="row"
            tabIndex={0}
            style={{
              display: 'flex',
              gap: 12,
              alignItems: 'center',
              padding: '12px 16px',
              // Busy content under the glass: a strong colour every row, and black and white bands.
              background: i % 3 === 0 ? `hsl(${row.hue} 85% 50%)` : i % 3 === 1 ? (i % 2 ? '#000' : '#fff') : 'var(--desk-surface)',
              color: i % 3 === 0 ? '#000' : i % 3 === 1 ? (i % 2 ? '#fff' : '#000') : 'var(--desk-ink)',
            }}
          >
            <span style={{ width: 40, height: 40, borderRadius: 20, flex: 'none', background: `linear-gradient(135deg, hsl(${row.hue} 90% 55%), hsl(${row.hue + 120} 90% 35%))` }} />
            <span>
              <strong>{row.from}</strong>
              <br />
              {row.subject}
            </span>
          </li>
        ))}
      </ul>
    </main>
  )
  const bar = (
    <div hidden={hide}>
      <TabBar label="Mail" items={PLACES} value={place} onChange={setPlace} {...(layout === undefined ? {} : { layout })} />
    </div>
  )
  if (windows)
    return (
      <>
        <div className="desk-stage" style={{ height: '100dvh' }}>
          <div className="desk-window" id="own" style={{ position: 'relative', inset: 'auto', height: 'calc(100dvh - 32px)' }}>
            <div className="desk-pane-body" style={{ height: '100%', overflow: 'auto' }}>{content}</div>
            {bar}
          </div>
          <div className="desk-window" id="other" style={{ position: 'relative', inset: 'auto', minHeight: 320 }}>
            <div className="desk-body" style={{ overflow: 'auto', flex: 1 }} />
          </div>
        </div>
        <div className="desk-toasts">
          <div style={{ padding: 12, background: 'var(--desk-surface)', color: 'var(--desk-ink)' }}>Saved</div>
        </div>
      </>
    )
  return (
    <div style={{ background: 'var(--desk-surface)', color: 'var(--desk-ink)', fontFamily: 'var(--desk-font)', minHeight: '100vh' }}>
      {pane ? <div className="desk-pane-body" style={{ height: '100dvh' }}>{content}</div> : content}
      {bar}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Page />)
