import { useState } from 'react'
import type { ReactNode } from 'react'
import { TabBar } from '../../../../src/react/index.js'
import type { TabBarItem } from '../../../../src/react/index.js'
import { FlagIcon, GearIcon, InboxIcon, OutboxIcon } from '../icons.js'
import type { CatalogEntry } from '../types.js'

/*
 * A tab bar is fixed to the screen. Here each stands in a frame of its own, a phone's screen in small: the frame's
 * transform makes it the box the bar is fixed to. The page is wide, so each example says bar or rail with `rail`.
 */
function Screen({ children, height = 150 }: { readonly children: ReactNode; readonly height?: number }) {
  return (
    <div style={{ position: 'relative', transform: 'translateZ(0)', overflow: 'hidden', width: 360, maxWidth: '100%', height, borderRadius: 12, border: '1px solid var(--desk-rule)', background: 'linear-gradient(160deg, var(--desk-surface), var(--desk-recess))' }}>
      {children}
    </div>
  )
}

const MAIL: readonly TabBarItem[] = [
  { id: 'inbox', label: 'Inbox', icon: <InboxIcon />, badge: 3 },
  { id: 'flagged', label: 'Flagged', icon: <FlagIcon /> },
  { id: 'outbox', label: 'Outbox', icon: <OutboxIcon />, badge: 120, badgeLabel: '120 waiting to send' },
  { id: 'settings', label: 'Settings', icon: <GearIcon /> },
]

function Places({ items = MAIL, rail = false, height }: { readonly items?: readonly TabBarItem[]; readonly rail?: boolean; readonly height?: number }) {
  const [place, setPlace] = useState(items[0]!.id)
  return (
    <Screen {...(height === undefined ? {} : { height })}>
      <TabBar label="Mail" items={items} value={place} onChange={setPlace} rail={rail} />
    </Screen>
  )
}

const LONG: readonly TabBarItem[] = [
  { id: 'inbox', label: 'Inbox for every account', icon: <InboxIcon />, badge: 3 },
  { id: 'flagged', label: 'Flagged conversations', icon: <FlagIcon /> },
  { id: 'outbox', label: 'Outbox, waiting to send', icon: <OutboxIcon /> },
  { id: 'settings', label: 'Settings and accounts', icon: <GearIcon /> },
]

const ARABIC: readonly TabBarItem[] = [
  { id: 'inbox', label: 'الوارد', icon: <InboxIcon />, badge: 3 },
  { id: 'flagged', label: 'المميزة', icon: <FlagIcon /> },
  { id: 'outbox', label: 'الصادر', icon: <OutboxIcon />, badge: 120 },
  { id: 'settings', label: 'الإعدادات', icon: <GearIcon /> },
]

const entry: CatalogEntry = {
  name: 'TabBar',
  summary: 'A phone app’s two to five main places, at the bottom clear of the home bar, and a rail at the side when the window is wide.',
  wide: true,
  states: {
    rest: {
      note: 'A count is read after the name: “Outbox, 120 waiting to send”. Past 99 it shows 99+.',
      examples: [
        { caption: 'On a phone: a bar at the bottom', view: () => <Places /> },
        { caption: 'On a phone on its side, an open fold or a tablet: a rail at the inline start (a desktop window uses a Sidebar)', view: () => <Places rail height={330} /> },
      ],
    },
    empty: { none: 'A tab bar always has its places: an app with none to switch between has no tab bar.' },
    disabled: { none: 'A place is never disabled: an app’s main place is always there to go to, and says in its own screen why it is empty.' },
    loading: { none: 'A tab bar has no loading state. A place that is loading says so in its own screen.' },
    error: { none: 'A tab bar has no error of its own. A place that failed says so in its own screen, and a badge may count what failed.' },
    'long-text': {
      note: 'On the bar a label keeps to one line, cut with an ellipsis; the rail wraps it to two.',
      examples: [
        { caption: 'Long names on the bar', view: () => <Places items={LONG} /> },
        { caption: 'Long names in the rail', view: () => <Places items={LONG} rail height={420} /> },
      ],
    },
    rtl: {
      examples: [
        { caption: 'The bar, right to left', view: () => <div dir="rtl"><Places items={ARABIC} /></div> },
        { caption: 'The rail on the right', view: () => <div dir="rtl"><Places items={ARABIC} rail height={330} /></div> },
      ],
    },
    focus: {
      note: 'Press Tab to reach the current place. The arrows move between the places, and Return or Space goes there.',
      examples: [{ caption: 'One tab stop', view: () => <Places /> }],
    },
  },
  hig: [
    { section: 'Selection', anchor: 'selection', rule: 'A phone app’s two to five main places, each a whole screen, are a tab bar: not tabs, not a sidebar, not the dock.' },
    { section: 'Materials', anchor: 'materials', rule: 'Words on glass are ink, held to 4.5:1 over whatever is under it; less transparency makes it opaque.' },
    { section: 'Arrangement on touch devices', anchor: 'arrangement-on-touch-devices', rule: 'Nothing a person reads or presses sits under a notch, a camera or a home bar.' },
    { section: 'Keyboard', anchor: 'keyboard', rule: 'Tab moves between groups; the arrow keys move within one, Left and Right swapped in right to left.' },
  ],
  doDont: [
    {
      why: 'Past five places the labels are cut and the targets shrink: a long list of places is a Sidebar.',
      do: { caption: 'Four main places', view: () => <Places /> },
      dont: {
        caption: 'Seven places in one bar',
        view: () => (
          <Places
            items={['Inbox', 'Flagged', 'Outbox', 'Drafts', 'Sent', 'Junk', 'Archive'].map((label, i) => ({
              id: label.toLowerCase(),
              label,
              icon: [<InboxIcon key="i" />, <FlagIcon key="f" />, <OutboxIcon key="o" />][i % 3],
            }))}
          />
        ),
      },
    },
  ],
}

export default entry
