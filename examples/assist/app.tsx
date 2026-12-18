import { useEffect, useState } from 'react'
import { readAssistFields, setAssistField, undoAssistField, watchAssistFields } from '../../src/core/assistFields.js'
import type { AssistReading } from '../../src/core/assistFields.js'
import type { AssistField } from '../../src/core/index.js'
import { Button, Checkbox, PopUpButton, RadioGroup, SegmentedControl, Slider, Table, TextField, Toggle } from '../../src/react/index.js'
import '../../src/css/tokens.css'
import '../../src/css/controls.css'
import './assist.css'

/*
 * WHAT A HOST'S ASSISTANT SEES OF A PAGE (core/assist.ts), beside the page itself: the fields it lists, and the
 * controls it leaves out for having no name, so a developer sees what is drivable and what needs a label. The panel
 * plays the assistant: choose a field, give it a value, and set it, as the host would, then undo it. The panel is in a
 * `data-assist="off"` region, so it never lists itself.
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
    </section>
  )
}

export function App() {
  return (
    <main className="assist-example">
      <RideForm />
      <AssistantPanel />
    </main>
  )
}
