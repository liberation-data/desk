import { createRoot } from 'react-dom/client'
import { createDesk, setTextScale } from '../../src/core/index.js'
import type { Look } from '../../src/core/look.js'
import { Button, Desktop, DeskProvider, useWindowProgress } from '../../src/react/index.js'
import '../../src/css/tokens.css'
import '../../src/css/windows.css'
import '../../src/css/controls.css'
import '../../src/css/overlays.css'
import '../../src/css/looks.css'

/*
 * One window filling a stage of a given width, its title bar as full as it gets: for scripts/titlebar-check.mjs.
 *   ?look=gnome&w=300&count=1&actions=1&info=1&note=1&scale=1.5
 */
const query = new URLSearchParams(location.search)
const on = (key: string) => query.get(key) !== '0'
const look = (query.get('look') ?? 'mac') as Look
const width = Number(query.get('w') ?? 300)
setTextScale(Number(query.get('scale') ?? 1))

const desk = createDesk()
desk.open('rides')

function Body() {
  useWindowProgress(on('count') ? { value: 3, max: 12, label: 'Steps done' } : null)
  return <p>A ride log.</p>
}

createRoot(document.getElementById('root')!).render(
  <DeskProvider desk={desk} look={look}>
    <div style={{ position: 'relative', width, height: 320 }}>
      <Desktop
        layout="desktop"
        title={() => 'Rides'}
        note={() => (on('note') ? 'GET /api/v1/rides?week=48' : null)}
        info={() => (on('info') ? 'Rides logged this week.' : null)}
        actions={() => (on('actions') ? <Button>Refresh</Button> : null)}
        renderWindow={() => <Body />}
      />
    </div>
  </DeskProvider>,
)
