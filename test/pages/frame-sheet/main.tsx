import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../../src/css/tokens.css'
import '../../../src/css/windows.css'
import '../../../src/css/controls.css'
import '../../../src/css/overlays.css'
import '../../../src/css/looks.css'
import '../../../src/css/apps.css'
import { createDesk } from '../../../src/core/index.js'
import { AppFrame, Button, Desktop, DeskShell, Sheet, useBus, withAppBridge } from '../../../src/react/index.js'

/*
 * A TEST PAGE FOR AN APPFRAME UNDER A SHEET (desk#527), for scripts/frame-sheet-check.mjs: one window holding a host
 * field, an embedded app with a field of its own, and a Sheet over the window. `window.openSheet(ms)` opens it now, or
 * after `ms` as a timer would, wherever the focus is then; `window.closeSheet()` closes it. `window.steal()` has the app's
 * own script focus its field, told through the bus, so no press in the frame starts it. `openSheet(ms, 'desk')` opens a
 * desk-level sheet in its place, drawn outside every window. The app keeps what it hears
 * (keys, and clicks) on its `window.keys`, for the check to read.
 */
const APP = withAppBridge(`<!doctype html><html><head></head><body>
<input id="field" aria-label="App field">
<button id="act">App button</button>
<script>window.keys = []; addEventListener('keydown', e => window.keys.push(e.key), true);
addEventListener('click', e => window.keys.push('click:' + (e.target.id || e.target.tagName)), true);
desk.on('test.steal', () => document.getElementById('field').focus());</script>
</body></html>`)

const desk = createDesk()
type Level = 'window' | 'desk'
const page = window as unknown as {
  openSheet: (ms?: number, level?: Level) => void
  closeSheet: () => void
  steal: () => void
}

/** The sheet, with a field and two buttons: the window's, or the desk's when drawn outside every window. */
function TestSheet({ open, onClose }: { readonly open: boolean; readonly onClose: () => void }) {
  return (
    <Sheet open={open} onDismiss={onClose} title="Export" actions={<><Button onClick={onClose}>Cancel</Button><Button intent="default" onClick={onClose}>Save</Button></>}>
      <input aria-label="Sheet field" />
    </Sheet>
  )
}

function Card({ open, onClose }: { readonly open: boolean; readonly onClose: () => void }) {
  const bus = useBus()
  // The app's own script taking the focus, with no press of its own: told to, through the bus.
  useEffect(() => void (page.steal = () => bus.publish('test.steal', null)), [bus])
  return (
    <div style={{ display: 'grid', gridTemplateRows: 'auto 1fr', height: '100%' }}>
      <input aria-label="Host field" />
      <AppFrame title="Card app" srcDoc={APP} listens={['test.steal']} />
      <TestSheet open={open} onClose={onClose} />
    </div>
  )
}

function Page() {
  const [open, setOpen] = useState<Level | null>(null)
  useEffect(() => {
    desk.open('card')
    page.openSheet = (ms, level = 'window') => (ms ? setTimeout(() => setOpen(level), ms) : setOpen(level))
    page.closeSheet = () => setOpen(null)
  }, [])
  const close = () => setOpen(null)
  return (
    <DeskShell desk={desk} host={null}>
      <div style={{ position: 'fixed', inset: 0, display: 'grid' }}>
        <Desktop title={() => 'Card'} renderWindow={() => <Card open={open === 'window'} onClose={close} />} />
      </div>
      <TestSheet open={open === 'desk'} onClose={close} />
    </DeskShell>
  )
}

createRoot(document.getElementById('root')!).render(<Page />)
