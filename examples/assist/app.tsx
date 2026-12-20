import { useEffect, useState } from 'react'
import { readAssistFields, runAssistQuery, setAssistField, undoAssistField, watchAssistFields } from '../../src/assist/index.js'
import type { AssistQueryAnswer, AssistReading } from '../../src/assist/index.js'
import { registerAssistQuery } from '../../src/core/index.js'
import type { AssistField } from '../../src/core/index.js'
import { Button, Checkbox, PopUpButton, RadioGroup, SegmentedControl, Slider, Table, TextField, Toggle } from '../../src/react/index.js'
import '../../src/css/tokens.css'
import '../../src/css/controls.css'
import './assist.css'

/*
 * WHAT A HOST'S ASSISTANT SEES OF A PAGE (core/assist.ts), beside the page itself: the fields it lists, and the
 * controls it leaves out for having no name, so a developer sees what is drivable and what needs a label. The panel
 * plays the assistant: choose a field, give it a value, and set it, as the host would, then undo it. It also asks the
 * app's one query (desk#371), a search of its ride log, as the host's assistant would instead of reading the log off
 * the page. The panel is in a `data-assist="off"` region, so it never lists itself.
 */

/** A ride's details, as an app's form would hold them: some drivable, some never. */
function RideForm() {
  const [name, setName] = useState('Dandenongs loop')
  const [bike, setBike] = useState<'road' | 'gravel'>('road')
  const [units, setUnits] = useState<'km' | 'mi'>('km')
  const [effort, setEffort] = useState<'easy' | 'hard'>('easy')
  const [pressure, setPressure] = useState(60)
  const [lights, setLights] = useState(false)
  const [share, setShare] = useState(false)
  const [filter, setFilter] = useState('')
  return (
    <section className="assist-example-form" aria-labelledby="ride-title">
      <h1 id="ride-title">Ride details</h1>
      <TextField label="Ride name" value={name} onChange={e => setName(e.target.value)} />
      <PopUpButton label="Bike" value={bike} onChange={setBike} options={[{ value: 'road', label: 'Road bike' }, { value: 'gravel', label: 'Gravel bike' }]} />
      <SegmentedControl label="Units" value={units} onChange={setUnits} options={[{ value: 'km', label: 'Kilometres' }, { value: 'mi', label: 'Miles' }]} />
      <RadioGroup label="Effort" value={effort} onChange={setEffort} options={[{ value: 'easy', label: 'Easy' }, { value: 'hard', label: 'Hard' }]} />
      <Slider label="Tyre pressure" value={pressure} onChange={setPressure} min={20} max={120} format={v => `${v} psi`} />
      <Checkbox label="Lights fitted" checked={lights} onChange={setLights} />
      <Toggle label="Share with club" checked={share} onChange={setShare} />
      <TextField label="Filter rides" type="search" value={filter} onChange={e => setFilter(e.target.value)} data-assist-value help="Shares its value: it is a filter, not the person's data." />
      <TextField label="Club password" type="password" autoComplete="current-password" defaultValue="hunter2" help="Never listed: a password." />
      <TextField label="Card number" autoComplete="cc-number" inputMode="numeric" help="Never listed: a card number." />
      <div className="assist-example-off" data-assist="off">
        <TextField label="Private notes" help="Never listed: inside data-assist=&quot;off&quot;." />
      </div>
      <input className="desk-input" placeholder="Unlabelled" />
    </section>
  )
}

/** The ride log the app keeps: newest first, how long ago in minutes. */
const RIDE_LOG = [
  { level: 'info', text: 'Dandenongs loop saved', minutesAgo: 5 },
  { level: 'warn', text: 'Tyre pressure below 40 psi', minutesAgo: 12 },
  { level: 'error', text: 'Club sync failed', minutesAgo: 30 },
  { level: 'warn', text: 'Lights battery low', minutesAgo: 95 },
  { level: 'info', text: 'Route shared with club', minutesAgo: 600 },
  { level: 'error', text: 'GPS track had gaps', minutesAgo: 3000 },
]

/**
 * The app's log search, registered while the app is shown: the host's assistant asks it ("any warnings in the last
 * hour?") and gets the matching lines back, not the whole log. It reads and changes nothing else.
 */
function useRideLogQuery() {
  useEffect(
    () =>
      registerAssistQuery({
        name: 'search',
        description: 'Ride log lines matching a level, text and time range, newest first',
        params: {
          level: { kind: 'choice', options: ['error', 'warn', 'info'] },
          text: { kind: 'string', max: 200 },
          since: { kind: 'duration', max: 'P7D' },
          limit: { kind: 'number', min: 1, max: 50, integer: true },
        },
        run: args => {
          const text = typeof args.text === 'string' ? args.text.toLowerCase() : null
          const lines = RIDE_LOG.filter(
            line =>
              (args.level === undefined || line.level === args.level) &&
              (text === null || line.text.toLowerCase().includes(text)) &&
              (typeof args.since !== 'number' || line.minutesAgo * 60 <= args.since),
          )
          const limit = typeof args.limit === 'number' ? args.limit : 20
          return { lines: lines.slice(0, limit), more: lines.length > limit }
        },
      }),
    [],
  )
}

/** Asks the app's log search as the host's assistant would, and shows what came back: the app's data, or why not. */
function QueryTry() {
  const [level, setLevel] = useState<'any' | 'error' | 'warn' | 'info'>('any')
  const [text, setText] = useState('')
  const [since, setSince] = useState('PT1H')
  const [answer, setAnswer] = useState<AssistQueryAnswer | null>(null)
  const run = async () => {
    const args = { ...(level !== 'any' ? { level } : {}), ...(text ? { text } : {}), ...(since ? { since } : {}) }
    setAnswer(await runAssistQuery('search', args, { maxBytes: 1024 }))
  }
  const said = (a: AssistQueryAnswer): string => {
    if (!a.ok) return `Refused: ${a.reason}${a.param ? ` (${a.param})` : ''}.`
    const count = (a.result as { lines: unknown[] }).lines.length
    return `${count === 1 ? '1 line' : `${count} lines`}${a.cut ? `, ${a.cut.left} left out to fit` : ''}.`
  }
  return (
    <>
      <h3>Ask a query as the assistant would</h3>
      <p>The app answers “search” from its own ride log, so the assistant gets the answer, not the page.</p>
      <div className="assist-example-try">
        <PopUpButton
          label="Level"
          value={level}
          onChange={setLevel}
          options={[{ value: 'any', label: 'Any' }, { value: 'error', label: 'Error' }, { value: 'warn', label: 'Warning' }, { value: 'info', label: 'Info' }]}
        />
        <TextField label="Text" value={text} onChange={e => setText(e.target.value)} />
        <PopUpButton
          label="Since"
          value={since}
          onChange={setSince}
          options={[{ value: 'PT1H', label: 'Last hour' }, { value: 'P1D', label: 'Last day' }, { value: 'P7D', label: 'Last week' }]}
        />
        <Button onClick={() => void run()}>Run query</Button>
      </div>
      <p role="status">{answer ? said(answer) : 'Not run yet.'}</p>
      {answer?.ok && <pre className="assist-example-result">{JSON.stringify(answer.result, null, 2)}</pre>}
    </>
  )
}

/** The assistant's view of the page, kept current as it changes. */
function useReading(): AssistReading {
  const [reading, setReading] = useState<AssistReading>(() => readAssistFields())
  useEffect(() => {
    setReading(readAssistFields())
    return watchAssistFields(document, () => setReading(readAssistFields()))
  }, [])
  return reading
}

const describeField = (field: AssistField): string => {
  if (field.options) return field.options.map(o => o.label).join(', ') + (field.more ? ', …' : '')
  if (field.min !== undefined || field.max !== undefined) return `${field.min ?? '−∞'} to ${field.max ?? '∞'}`
  return field.format ?? ''
}

/** What the assistant sees, and a way to set a field as it would. */
function AssistantPanel() {
  const reading = useReading()
  const [chosen, setChosen] = useState<string | null>(null)
  const [value, setValue] = useState('')
  const [status, setStatus] = useState('')
  const field = reading.fields.find(f => f.id === chosen) ?? null
  // What the person typed, as the field takes it: a number, on or off, or text.
  const parsed = () =>
    field?.kind === 'number' || field?.kind === 'range' ? Number(value) : field?.kind === 'toggle' ? value.trim().toLowerCase() === 'on' : value
  const report = (what: string, refusal: string | null) => setStatus(refusal ? `${what} refused: ${refusal}.` : `${what} done.`)
  return (
    <section className="assist-example-seen" aria-labelledby="seen-title" data-assist="off">
      <h2 id="seen-title">What an assistant sees</h2>
      <Table
        label="Fields"
        rows={reading.fields}
        rowId={f => f.id}
        columns={[
          { key: 'name', header: 'Name', render: f => f.name },
          { key: 'kind', header: 'Kind', render: f => f.kind },
          { key: 'takes', header: 'Takes', render: describeField },
          { key: 'value', header: 'Shared value', render: f => (f.value === undefined ? '—' : f.value === '' ? 'Empty' : String(f.value)) },
        ]}
        selected={chosen}
        onSelect={id => setChosen(id)}
        empty="No fields: label your controls."
      />
      <h3>Left out for having no name: {reading.unlabelled.length}</h3>
      {reading.unlabelled.length > 0 && (
        <ul>
          {reading.unlabelled.map((el, i) => (
            <li key={i}>
              {/^[aeiou]/.test(el.localName) ? 'An' : 'A'} {el.localName}
              {el.getAttribute('placeholder') ? ` with the placeholder “${el.getAttribute('placeholder')}”, which is not a label` : ''}
            </li>
          ))}
        </ul>
      )}
      <h3>Set a field as the assistant would</h3>
      <div className="assist-example-try">
        <TextField
          label={field ? `Value for ${field.name}` : 'Value'}
          value={value}
          onChange={e => setValue(e.target.value)}
          help={field?.kind === 'toggle' ? 'On or off.' : field?.options ? 'One of the option values.' : undefined}
        />
        <Button disabled={!field} onClick={() => field && report('Set', setAssistField(field.id, parsed()))}>Set field</Button>
        <Button disabled={!field} onClick={() => field && report('Undo', undoAssistField(field.id))}>Undo</Button>
      </div>
      <p role="status">{field ? status || 'Choose a row, then set it.' : 'Choose a field in the table first.'}</p>
      <QueryTry />
    </section>
  )
}

export function App() {
  useRideLogQuery()
  return (
    <main className="assist-example">
      <RideForm />
      <AssistantPanel />
    </main>
  )
}
