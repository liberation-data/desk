import { createRoot } from 'react-dom/client'
import '../../../src/css/tokens.css'
import '../../../src/css/windows.css'
import '../../../src/css/controls.css'
import '../../../src/css/menus.css'
import '../../../src/css/conversation.css'
import '../../../src/css/looks.css'
import { applyThemeBasics } from '../../../src/core/index.js'
import { Button, Pane, PaneHeader, Sidebar, Toolbar } from '../../../src/react/index.js'

// Scratch page for desk#391's shots (untracked; not committed).
const q = new URLSearchParams(location.search)
applyThemeBasics({ mode: (q.get('mode') ?? 'light') as 'light' | 'dark', look: (q.get('look') ?? 'mac') as 'mac' })
if (q.get('accent')) document.documentElement.style.setProperty('--desk-accent', q.get('accent'))

const card = { background: 'var(--desk-surface)', border: '1px solid var(--desk-rule)', borderRadius: 10, boxShadow: 'var(--desk-shadow-raised)', padding: 16 }

function Page() {
  return (
    <div className="desk-window" data-focused="" style={{ position: 'relative', width: 980, height: 600, display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 12, border: '1px solid var(--desk-rule)', background: 'var(--desk-surface)', color: 'var(--desk-ink)', fontFamily: 'var(--desk-font)' }}>
      <div className="desk-titlebar"><span style={{ flex: 1, textAlign: 'center', fontWeight: 600, fontSize: 13 }}>Mail</span></div>
      <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '200px 300px 1fr' }}>
        <Sidebar label="Mailboxes" value="inbox" onChange={() => {}} sections={[{ id: 'm', label: 'Mailboxes', items: [{ id: 'inbox', label: 'Inbox', badge: 12 }, { id: 'sent', label: 'Sent' }, { id: 'drafts', label: 'Drafts', badge: 2 }, { id: 'archive', label: 'Archive' }] }]} />
        <div style={{ borderInline: '1px solid var(--desk-rule)', overflow: 'hidden' }}>
          <Pane header={<Toolbar><Button intent="default">New message</Button><Button>Filter</Button></Toolbar>}>
            {['Halden Supply', 'Northwind', 'Ledger clerk', 'Aster & Co'].map((who, i) => (
              <div key={who} style={{ padding: '8px 12px', borderBottom: '1px solid var(--desk-rule)', background: i === 1 ? 'color-mix(in srgb, var(--desk-accent) 18%, transparent)' : undefined }}>
                <div style={{ fontWeight: 600 }}>{who}</div>
                <div style={{ color: 'var(--desk-muted)', fontSize: 13 }}>Two invoices are overdue; the older one is from March.</div>
              </div>
            ))}
          </Pane>
        </div>
        <Pane recessed padded header={<PaneHeader title="Invoices overdue" actions={<><Button>Reply</Button><Button intent="quiet">Archive</Button></>} />}>
          <div style={card}><strong>Halden Supply</strong><p style={{ margin: '6px 0 0', color: 'var(--desk-muted)', fontSize: 13 }}>Yesterday at 09:12</p><p style={{ margin: '8px 0 0' }}>The March invoice is still open. Could you confirm the payment date?</p></div>
          <div style={card}><strong>You</strong><p style={{ margin: '6px 0 0', color: 'var(--desk-muted)', fontSize: 13 }}>Today at 08:40</p><p style={{ margin: '8px 0 0' }}>Paid this morning; the remittance is attached.</p></div>
          <div className="desk-menu" role="menu" style={{ position: 'static', width: 220 }}>
            <div className="desk-menu-item" role="menuitem">Reply</div>
            <div className="desk-menu-item" role="menuitem" data-active="">Reply all</div>
            <div className="desk-menu-item" role="menuitem">Forward</div>
          </div>
        </Pane>
      </div>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<div style={{ padding: 20, background: 'var(--desk-ground)' }}><Page /></div>)
