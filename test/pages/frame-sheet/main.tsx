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
 * own script focus its field, told through the bus, so no press in the frame starts it. The app keeps what it hears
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

function Card() {
  const [open, setOpen] = useState(false)
  const bus = useBus()
  useEffect(() => {
    ;(window as unknown as { openSheet: (ms?: number) => void }).openSheet = ms => (ms ? setTimeout(() => setOpen(true), ms) : setOpen(true))
    ;(window as unknown as { closeSheet: () => void }).closeSheet = () => setOpen(false)
    // The app's own script taking the focus, with no press of its own: told to, through the bus.
    ;(window as unknown as { steal: () => void }).steal = () => bus.publish('test.steal', null)
  }, [bus])
  return (
    <div style={{ display: 'grid', gridTemplateRows: 'auto 1fr', height: '100%' }}>
      <div>
        <input aria-label="Host field" />
        <Button onClick={() => setOpen(true)}>Open sheet</Button>
      </div>
      <AppFrame title="Card app" srcDoc={APP} listens={['test.steal']} />
      <Sheet open={open} onDismiss={() => setOpen(false)} title="Export" actions={<><Button onClick={() => setOpen(false)}>Cancel</Button><Button intent="default" onClick={() => setOpen(false)}>Save</Button></>}>
        <input aria-label="Sheet field" />
      </Sheet>
    </div>
  )
}

function Page() {
  useEffect(() => desk.open('card'), [])
  return (
    <DeskShell desk={desk} host={null}>
      <div style={{ position: 'fixed', inset: 0, display: 'grid' }}>
        <Desktop title={() => 'Card'} renderWindow={() => <Card />} />
      </div>
    </DeskShell>
  )
}

createRoot(document.getElementById('root')!).render(<Page />)
