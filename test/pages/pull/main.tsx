import { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../../src/css/tokens.css'
import '../../../src/css/controls.css'
import '../../../src/css/windows.css'
import '../../../src/css/looks.css'
import { applyThemeBasics } from '../../../src/core/index.js'
import type { Look } from '../../../src/core/index.js'
import { Button, Pane, PaneHeader, usePull } from '../../../src/react/index.js'

/*
 * A TEST PAGE FOR PULL TO REFRESH (desk#580): a Pane, a recessed Pane, and a list that scrolls itself, each checking for
 * mail for `&ms=` once pulled. `?look=mac|gnome|windows&mode=light|dark` wears that look. The count in each header is how
 * many times it was refreshed, by a pull or by its Check button, which draws nothing in the list.
 */
const params = new URLSearchParams(location.search)
applyThemeBasics({ mode: params.get('mode') === 'dark' ? 'dark' : 'light', look: (params.get('look') ?? 'mac') as Look })

const MAIL = ['Alex Chen', 'Sam Lee', 'Priya Nair', 'Jo Park', 'Lena Vogt', 'Tom Reed', 'Mia Rossi', 'Ola Berg', 'Kim Tran', 'Noa Levi', 'Eva Blom', 'Max Hill']
const rows = [...MAIL, ...MAIL.map(name => `${name} (last week)`)].map(name => (
  <li key={name} style={{ padding: 'var(--desk-space-3) var(--desk-space-4)', borderBottom: '1px solid var(--desk-rule)' }}>
    <strong>{name}</strong>
    <div className="desk-text-muted">The notes from Thursday are in the folder.</div>
  </li>
))

function useCheck() {
  const [busy, setBusy] = useState(false)
  const [times, setTimes] = useState(0)
  const check = () => {
    setBusy(true)
    setTimes(n => n + 1)
    setTimeout(() => setBusy(false), Number(params.get('ms') ?? 1500))
  }
  const header = (title: string) => <PaneHeader title={`${title}: ${times}`} actions={<Button onClick={check} disabled={busy}>Check</Button>} />
  return { header, pull: { label: 'Checking for new mail', busy, onPull: check } }
}

const today = <div style={{ position: 'sticky', top: 0, zIndex: 1, padding: 'var(--desk-space-1) var(--desk-space-4)', background: 'var(--desk-band)' }}>Today</div>

function InPane({ title, recessed = false }: { readonly title: string; readonly recessed?: boolean }) {
  const { header, pull } = useCheck()
  return (
    <Pane label={title} recessed={recessed} pull={pull} header={header(title)} footer={<p className="desk-text-caption" style={{ margin: 0, padding: 'var(--desk-space-2) var(--desk-space-4)', borderTop: '1px solid var(--desk-rule)' }}>24 messages</p>}>
      {!recessed && today}
      <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>{rows}</ul>
    </Pane>
  )
}

function OwnList() {
  const { header, pull } = useCheck()
  const list = useRef<HTMLUListElement>(null)
  const mark = usePull(list, pull)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {header('Own list')}
      {mark}
      <ul ref={list} aria-label="Own list" tabIndex={0} style={{ flex: 1, minHeight: 0, overflow: 'auto', margin: 0, padding: 0, listStyle: 'none' }}>{rows}</ul>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gridTemplateRows: 'minmax(0, 1fr)', gap: 'var(--desk-space-4)', height: '100vh', background: 'var(--desk-surface)', color: 'var(--desk-ink)', fontFamily: 'var(--desk-font)', fontSize: 'var(--desk-text-body)' }}>
    <InPane title="Pane" />
    <InPane title="Recessed" recessed />
    <OwnList />
  </div>,
)
