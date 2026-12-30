import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../../src/css/tokens.css'
import '../../../src/css/controls.css'
import '../../../src/css/looks.css'
import { applyThemeBasics } from '../../../src/core/index.js'
import type { Look } from '../../../src/core/index.js'
import { Sidebar } from '../../../src/react/index.js'
import type { SidebarSection } from '../../../src/react/index.js'

/*
 * A TEST PAGE FOR THE SIDEBAR: Liberation Mail's mailboxes, one section per account, each folding under its heading
 * (desk#513), the second folded with its unread count beside it. `?look=mac|gnome|windows&mode=light|dark` wears that
 * look; `&chosen=<item>` chooses an item, so one in the folded section shows the heading holding it.
 */
const params = new URLSearchParams(location.search)
applyThemeBasics({ mode: params.get('mode') === 'dark' ? 'dark' : 'light', look: (params.get('look') ?? 'mac') as Look })

const mailbox = (account: string, id: string, label: string, badge?: number) => ({ id: `${account}-${id}`, label, badge })

function Page() {
  const [value, setValue] = useState(params.get('chosen') ?? 'work-inbox')
  const [homeFolded, setHomeFolded] = useState(true)
  const sections: SidebarSection[] = [
    { id: 'work', label: 'ada@work.example', asWritten: true, collapsible: true, items: [mailbox('work', 'inbox', 'Inbox', 12), mailbox('work', 'drafts', 'Drafts'), mailbox('work', 'sent', 'Sent'), mailbox('work', 'archive', 'Archive')] },
    { id: 'home', label: 'ada@home.example', asWritten: true, collapsible: true, collapsed: homeFolded, onCollapsedChange: setHomeFolded, summary: <span role="img" aria-label="3 unread">3</span>, items: [mailbox('home', 'inbox', 'Inbox', 3), mailbox('home', 'sent', 'Sent')] },
    { id: 'lists', label: 'Smart mailboxes', collapsible: true, items: [mailbox('lists', 'flagged', 'Flagged'), mailbox('lists', 'today', 'Today')] },
  ]
  return (
    <div style={{ display: 'flex', height: '100vh', background: 'var(--desk-surface)', color: 'var(--desk-ink)', fontFamily: 'var(--desk-font)' }}>
      <div style={{ width: 240, display: 'grid' }}>
        <Sidebar label="Mailboxes" sections={sections} value={value} onChange={setValue} />
      </div>
      <main style={{ flex: 1, padding: 'var(--desk-space-4)' }}>{value}</main>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Page />)
