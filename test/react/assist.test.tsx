// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { readAssistFields, setAssistField, undoAssistField } from '../../src/core/index.js'
import type { AssistValue } from '../../src/core/index.js'
import { Checkbox, ChoiceGroup, DeskProvider, PopUpButton, RadioGroup, SearchPalette, SegmentedControl, Slider, TextField, Toggle } from '../../src/react/index.js'
import { laidOut } from '../laidOut.js'

laidOut()
afterEach(cleanup)

/** Every Desk control, each holding its value in React state and showing it, as an app's form does. */
function Form() {
  const [name, setName] = useState('Ada')
  const [guards, setGuards] = useState(false)
  const [sounds, setSounds] = useState(false)
  const [units, setUnits] = useState<'metric' | 'imperial'>('metric')
  const [brakes, setBrakes] = useState<'disc' | 'rim'>('disc')
  const [tyre, setTyre] = useState<'road' | 'gravel'>('road')
  const [pressure, setPressure] = useState(60)
  const [frame, setFrame] = useState('steel')
  const [secret, setSecret] = useState('hunter2')
  const [gears, setGears] = useState<'1x' | '2x'>('1x')
  return (
    <>
      <TextField label="Rider name" value={name} onChange={e => setName(e.target.value)} />
      <TextField label="Password" type="password" value={secret} onChange={e => setSecret(e.target.value)} />
      <Checkbox label="Mudguards" checked={guards} onChange={setGuards} />
      <Toggle label="Sounds" checked={sounds} onChange={setSounds} />
      <SegmentedControl label="Units" value={units} onChange={setUnits} options={[{ value: 'metric', label: 'Metric' }, { value: 'imperial', label: 'Imperial' }]} />
      <RadioGroup label="Brakes" value={brakes} onChange={setBrakes} options={[{ value: 'disc', label: 'Disc' }, { value: 'rim', label: 'Rim' }]} />
      <ChoiceGroup label="Tyre" value={tyre} onChange={setTyre} options={[{ value: 'road', label: 'Road' }, { value: 'gravel', label: 'Gravel' }]} />
      <Slider label="Pressure" value={pressure} onChange={setPressure} min={20} max={120} />
      <label>Frame <select value={frame} onChange={e => setFrame(e.target.value)}><option value="steel">Steel</option><option value="carbon">Carbon</option></select></label>
      <PopUpButton label="Gears" value={gears} onChange={setGears} options={[{ value: '1x', label: 'One by' }, { value: '2x', label: 'Two by' }]} />
      <output data-testid="state">{JSON.stringify({ name, guards, sounds, units, brakes, tyre, pressure, frame, secret, gears })}</output>
    </>
  )
}

const state = () => JSON.parse(screen.getByTestId('state').textContent ?? '{}') as Record<string, unknown>
const idOf = (name: string) => {
  const field = readAssistFields().fields.find(f => f.name === name)
  if (!field) throw new Error(`No field ${name}: ${readAssistFields().fields.map(f => f.name).join(', ')}`)
  return field.id
}
const set = (name: string, value: AssistValue) => {
  let refusal: string | null = 'not run'
  act(() => {
    refusal = setAssistField(idOf(name), value)
  })
  return refusal
}

describe("assistant fields in Desk's own controls, React-controlled", () => {
  it('finds every Desk control by its label, and leaves the password out', () => {
    render(<Form />)
    expect(readAssistFields().fields.map(f => [f.name, f.kind])).toEqual([
      ['Rider name', 'text'], ['Mudguards', 'toggle'], ['Sounds', 'toggle'], ['Units', 'choice'], ['Brakes', 'choice'], ['Tyre', 'choice'], ['Pressure', 'range'], ['Frame', 'choice'], ['Gears', 'choice'],
    ])
    expect(readAssistFields().fields.at(-1)?.options).toEqual([{ value: '1x', label: 'One by' }, { value: '2x', label: 'Two by' }])
    expect(readAssistFields().unlabelled).toEqual([])
  })

  it('sets each so React sees the edit, as typing or a click would', () => {
    render(<Form />)
    for (const [name, value] of [['Rider name', 'Grace'], ['Mudguards', true], ['Sounds', true], ['Units', 'imperial'], ['Brakes', 'rim'], ['Tyre', 'gravel'], ['Pressure', 90], ['Frame', 'carbon'], ['Gears', '2x']] as const) {
      expect(set(name, value), name).toBeNull()
    }
    expect(state()).toEqual({ name: 'Grace', guards: true, sounds: true, units: 'imperial', brakes: 'rim', tyre: 'gravel', pressure: 90, frame: 'carbon', secret: 'hunter2', gears: '2x' })
  })

  it('undoes a set through React too', () => {
    render(<Form />)
    const gears = idOf('Gears')
    set('Rider name', 'Grace')
    set('Sounds', true)
    set('Gears', '2x')
    // The pop-up registers again as it redraws, and keeps its id.
    expect(idOf('Gears')).toBe(gears)
    act(() => {
      expect(undoAssistField(idOf('Rider name'))).toBeNull()
      expect(undoAssistField(idOf('Sounds'))).toBeNull()
      expect(undoAssistField(gears)).toBeNull()
    })
    expect(state()).toMatchObject({ name: 'Ada', sounds: false, gears: '1x' })
  })

  it("sets a pop-up button whose onChange returns something, never taking that for a refusal", () => {
    const chosen: string[] = []
    render(<PopUpButton label="Gears" value="1x" onChange={v => (chosen.push(v), v)} options={[{ value: '1x', label: 'One by' }, { value: '2x', label: 'Two by' }]} />)
    expect(set('Gears', '2x')).toBeNull()
    expect(chosen).toEqual(['2x'])
  })

  it("sets the search palette's field, which searches as typing does", async () => {
    const asked: string[] = []
    render(
      <DeskProvider>
        <SearchPalette open onOpenChange={() => {}} label="Search rides" search={q => (asked.push(q), [])} />
      </DeskProvider>,
    )
    expect(readAssistFields().fields).toEqual([{ id: expect.any(String), name: 'Search rides', kind: 'search' }])
    expect(set('Search rides', 'gravel')).toBeNull()
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 250))
    })
    expect(asked).toContain('gravel')
  })
})
