// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { useRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { assistList, readAssistFields, setAssistField, undoAssistField } from '../../src/assist/index.js'
import { connectHost, DESK_PROTOCOL, registerAssistField } from '../../src/core/index.js'
import type { AssistField, AssistRefusal, AssistValue, HostToApp } from '../../src/core/index.js'
import { PopUpButton, SegmentedControl, Toggle } from '../../src/react/index.js'
import { useAssistField } from '../../src/react/assistField.js'
import { laidOut } from '../laidOut.js'

/*
 * PROPERTIES EVERY SHAPE OF FIELD KEEPS, over a fixture per shape: what a host's assistant can learn never depends on
 * what a field holds, a set never presses, every gate holds for every shape, and one widget's bug costs it alone.
 */

laidOut()
const stops: (() => void)[] = []
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  cleanup()
  document.body.innerHTML = ''
  document.documentElement.removeAttribute('data-assist')
})

/** A field's shape in a page, mounted holding a prior state; `value` is what the assistant sets it to. */
interface Fixture {
  readonly shape: string
  /** The states it may hold before the set, the empty one or none among them. */
  readonly priors: readonly string[]
  mount(prior: string, into: HTMLElement): void
  /** The name it lists under. */
  readonly name: string
  readonly value: AssistValue
  /** The elements a gate is read on: the control, a group's members, a widget's element. */
  targets(): Element[]
  /** Inputs, which can be made a password. */
  readonly input: boolean
}

const html = (into: HTMLElement, markup: string) => {
  into.innerHTML = markup
}
const $ = (selector: string) => document.querySelector(selector)!

function Toggled({ prior }: { prior: string }) {
  const [on, setOn] = useState(prior === 'on')
  return <Toggle label="Sounds" checked={on} onChange={setOn} />
}
function Segmented({ prior }: { prior: string }) {
  const [units, setUnits] = useState(prior)
  return <SegmentedControl label="Units" value={units} onChange={setUnits} options={[{ value: 'metric', label: 'Metric' }, { value: 'imperial', label: 'Imperial' }]} />
}
function PopUp({ prior }: { prior: string }) {
  const [gears, setGears] = useState(prior)
  return <PopUpButton label="Gears" value={gears} onChange={setGears} options={[{ value: '1x', label: 'One by' }, { value: '2x', label: 'Two by' }]} />
}
const react = (into: HTMLElement, node: React.ReactNode) => {
  act(() => {
    render(<>{node}</>, { container: into })
  })
}

const FIXTURES: readonly Fixture[] = [
  { shape: 'text', priors: ['', 'Ada', 'Grace'], name: 'Name', value: 'Lin', input: true, mount: (p, into) => html(into, `<label>Name <input id="x" value="${p}"></label>`), targets: () => [$('#x')] },
  { shape: 'search', priors: ['', 'gravel'], name: 'Find', value: 'road', input: true, mount: (p, into) => html(into, `<input id="x" type="search" aria-label="Find" value="${p}">`), targets: () => [$('#x')] },
  { shape: 'email', priors: ['', 'ada@example.com'], name: 'Email', value: 'lin@example.com', input: true, mount: (p, into) => html(into, `<label>Email <input id="x" type="email" value="${p}"></label>`), targets: () => [$('#x')] },
  { shape: 'text area', priors: ['', 'Notes'], name: 'Notes', value: 'More', input: false, mount: (p, into) => html(into, `<label>Notes <textarea id="x">${p}</textarea></label>`), targets: () => [$('#x')] },
  { shape: 'number', priors: ['', '7', '120'], name: 'Pressure', value: 42, input: true, mount: (p, into) => html(into, `<label>Pressure <input id="x" type="number" min="0" max="200" value="${p}"></label>`), targets: () => [$('#x')] },
  { shape: 'range', priors: ['0', '50', '100'], name: 'Volume', value: 30, input: true, mount: (p, into) => html(into, `<label>Volume <input id="x" type="range" value="${p}"></label>`), targets: () => [$('#x')] },
  { shape: 'date', priors: ['', '2026-12-19'], name: 'When', value: '2027-01-02', input: true, mount: (p, into) => html(into, `<label>When <input id="x" type="date" value="${p}"></label>`), targets: () => [$('#x')] },
  { shape: 'time', priors: ['', '09:30'], name: 'At', value: '10:15', input: true, mount: (p, into) => html(into, `<label>At <input id="x" type="time" value="${p}"></label>`), targets: () => [$('#x')] },
  {
    shape: 'select', priors: ['none', 'road', 'gravel'], name: 'Tyre', value: 'gravel', input: false,
    mount: (p, into) => {
      html(into, `<label>Tyre <select id="x"><option value="road">Road</option><option value="gravel">Gravel</option></select></label>`)
      ;($('#x') as HTMLSelectElement).selectedIndex = p === 'none' ? -1 : p === 'road' ? 0 : 1
    },
    targets: () => [$('#x')],
  },
  { shape: 'checkbox', priors: ['', 'checked'], name: 'Mudguards', value: true, input: true, mount: (p, into) => html(into, `<label><input id="x" type="checkbox" ${p}> Mudguards</label>`), targets: () => [$('#x')] },
  {
    shape: 'radio group', priors: ['none', 'disc', 'rim'], name: 'Brakes', value: 'rim', input: true,
    mount: (p, into) => html(into, `<fieldset><legend>Brakes</legend>${['disc', 'rim'].map(v => `<label><input type="radio" name="b" value="${v}" ${p === v ? 'checked' : ''}> ${v}</label>`).join('')}</fieldset>`),
    targets: () => [...document.querySelectorAll('input[type=radio]')],
  },
  {
    shape: 'custom', priors: ['1', '3'], name: 'Assist level', value: 5, input: false,
    mount: (p, into) => {
      html(into, `<div id="x"></div>`)
      let level = Number(p)
      stops.push(registerAssistField({ name: 'Assist level', kind: 'range', min: 0, max: 5, element: $('#x'), get: () => level, set: v => void (level = v as number) }))
    },
    targets: () => [$('#x')],
  },
  { shape: 'Toggle', priors: ['off', 'on'], name: 'Sounds', value: true, input: false, mount: (p, into) => react(into, <Toggled prior={p} />), targets: () => [$('[role=switch]')] },
  { shape: 'SegmentedControl', priors: ['metric', 'imperial'], name: 'Units', value: 'imperial', input: false, mount: (p, into) => react(into, <Segmented prior={p} />), targets: () => [$('[role=radiogroup]')] },
  { shape: 'PopUpButton', priors: ['1x', '2x'], name: 'Gears', value: '2x', input: false, mount: (p, into) => react(into, <PopUp prior={p} />), targets: () => [$('button')] },
]

/** Mounts `fixture` holding `prior`, in a form with a submit and a reset button of its own; the form's element. */
function mount(fixture: Fixture, prior: string): HTMLFormElement {
  cleanup()
  for (const stop of stops.splice(0)) stop()
  document.body.innerHTML = `<input id="elsewhere" aria-label="Elsewhere"><form id="form"><div id="at"></div><button>Go</button><button type="reset">Clear</button></form>`
  fixture.mount(prior, $('#at') as HTMLElement)
  return $('#form') as HTMLFormElement
}

const listed = () => readAssistFields().fields
const fieldOf = (name: string): AssistField | undefined => listed().find(f => f.name === name)
const set = (id: string, value: AssistValue) => {
  let out: AssistRefusal | null = 'failed'
  act(() => {
    out = setAssistField(id, value)
  })
  return out
}
const undo = (id: string) => {
  let out: AssistRefusal | null = 'failed'
  act(() => {
    out = undoAssistField(id)
  })
  return out
}
/** What the page's controls hold: values, checks, choices, ARIA states and the words shown. */
const state = () =>
  JSON.stringify([
    [...document.querySelectorAll<HTMLInputElement>('input, select, textarea')].map(e => (e.type === 'checkbox' || e.type === 'radio' ? e.checked : e.value)),
    [...document.querySelectorAll('[aria-checked]')].map(e => e.getAttribute('aria-checked')),
    document.body.textContent,
  ])
/** What the assistant sees of a field, its id and shared value aside. */
const seen = ({ id, value, ...rest }: AssistField) => rest

describe('assistant field properties: value independence', () => {
  for (const fixture of FIXTURES) {
    it(`${fixture.shape}: the list and set-then-undo are the same whatever it held`, () => {
      const runs = fixture.priors.map(prior => {
        mount(fixture, prior)
        const field = fieldOf(fixture.name)
        expect(field, `${fixture.shape} listed holding ${prior}`).toBeDefined()
        const list = listed().map(seen)
        ;($('#elsewhere') as HTMLInputElement).focus()
        const outcomes = [set(field!.id, fixture.value), undo(field!.id), undo(field!.id)]
        expect(document.activeElement, `${fixture.shape}: focus stays where the person left it`).toBe($('#elsewhere'))
        return { list, outcomes }
      })
      for (const run of runs.slice(1)) expect(run, fixture.shape).toEqual(runs[0])
    })
  }
})

describe('assistant field properties: no press', () => {
  for (const fixture of FIXTURES) {
    it(`${fixture.shape}: neither a set nor an undo submits or resets its form`, () => {
      for (const prior of fixture.priors) {
        const form = mount(fixture, prior)
        const pressed: string[] = []
        form.addEventListener('submit', e => (pressed.push('submit'), e.preventDefault()))
        form.addEventListener('reset', () => pressed.push('reset'))
        const id = fieldOf(fixture.name)!.id
        set(id, fixture.value)
        undo(id)
        expect(pressed, `${fixture.shape} holding ${prior}`).toEqual([])
      }
    })
  }
})

describe('assistant field properties: every gate, for every shape', () => {
  const GATES: readonly { readonly gate: string; readonly refusal: AssistRefusal; readonly only?: (f: Fixture) => boolean; apply(f: Fixture): void }[] = [
    {
      gate: 'an off region, written " OFF "', refusal: 'excluded',
      apply: () => $('#at').setAttribute('data-assist', ' OFF '),
    },
    { gate: 'the whole app off, written " OFF "', refusal: 'off', apply: () => document.documentElement.setAttribute('data-assist', ' OFF ') },
    {
      gate: 'a password', refusal: 'excluded', only: f => f.input,
      apply: f => f.targets().forEach(t => t.setAttribute('type', 'password')),
    },
    { gate: 'a card number among other tokens', refusal: 'excluded', apply: f => f.targets().forEach(t => t.setAttribute('autocomplete', 'section-x cc-number')) },
    { gate: 'a hidden region', refusal: 'hidden', apply: () => $('#at').setAttribute('hidden', '') },
    { gate: 'an inert region', refusal: 'hidden', apply: () => $('#at').setAttribute('inert', '') },
    { gate: 'aria-hidden written "TRUE"', refusal: 'hidden', apply: () => $('#at').setAttribute('aria-hidden', 'TRUE') },
    { gate: 'no size', refusal: 'hidden', apply: f => f.targets().forEach(t => t.setAttribute('data-zero', '')) },
    { gate: 'aria-disabled written "True"', refusal: 'disabled', apply: f => f.targets().forEach(t => t.setAttribute('aria-disabled', 'True')) },
  ]
  for (const fixture of FIXTURES) {
    for (const gate of GATES.filter(g => !g.only || g.only(fixture))) {
      it(`${fixture.shape}, behind ${gate.gate}: never listed, every set and undo refused, nothing changed`, () => {
        mount(fixture, fixture.priors[0]!)
        const id = fieldOf(fixture.name)!.id
        gate.apply(fixture)
        const before = state()
        expect(listed().map(f => f.name)).not.toContain(fixture.name)
        expect(readAssistFields().unlabelled).toEqual([])
        const refusal = set(id, fixture.value)
        // A radio made a password is no radio, and its group is gone with it.
        expect([gate.refusal, 'no such field']).toContain(refusal)
        expect([gate.refusal, 'no such field']).toContain(undo(id))
        expect(state()).toBe(before)
      })
    }
  }

  it('nothing behind a gate is set: its value as it was, and a widget never called', () => {
    let calls = 0
    document.body.innerHTML = `<div id="zone"><label>Name <input id="n" value="kept"></label><div id="w"></div></div>`
    stops.push(registerAssistField({ name: 'Widget', kind: 'text', element: $('#w'), set: () => void calls++ }))
    const ids = listed().map(f => f.id)
    for (const apply of [
      () => $('#zone').setAttribute('data-assist', ' OFF '),
      () => document.documentElement.setAttribute('data-assist', ' OFF '),
      () => ['#n', '#w'].forEach(s => $(s).setAttribute('autocomplete', 'section-x cc-number')),
    ]) {
      apply()
      for (const id of ids) expect(set(id, 'x')).not.toBeNull()
      $('#zone').removeAttribute('data-assist')
      document.documentElement.removeAttribute('data-assist')
      ;['#n', '#w'].forEach(s => $(s).removeAttribute('autocomplete'))
    }
    expect([($('#n') as HTMLInputElement).value, calls]).toEqual(['kept', 0])
  })
})

describe('assistant field properties: a hostile custom set', () => {
  /** The app's answer to a set, as its host gets it. */
  const answer = async (id: string) => {
    let listener: (message: HostToApp) => void = () => {}
    const sent: unknown[] = []
    const client = connectHost({ version: DESK_PROTOCOL, send: m => sent.push(m), onMessage: l => ((listener = l), () => {}) })
    sent.length = 0
    listener({ desk: DESK_PROTOCOL, kind: 'assist', id: 9, verb: 'set', field: id, value: 'a' })
    await new Promise(resolve => setTimeout(resolve, 0))
    await new Promise(resolve => setTimeout(resolve, 0))
    client.close()
    return sent.filter(m => (m as { kind: string }).kind.startsWith('assist'))
  }

  for (const [what, returned, ok] of [
    ['a string', () => 'not a valid value', true],
    ['some other string', () => 'x'.repeat(50), true],
    ['a promise', () => Promise.resolve('failed'), true],
    ['an object', () => ({ toJSON: () => { throw new Error('no') } }), true],
    ['a throw', () => { throw new Error('widget bug') }, false],
  ] as const) {
    it(`a widget whose set returns ${what} answers ${ok ? 'ok' : 'failed'}, JSON-clean`, async () => {
      document.body.innerHTML = `<form><div id="w"></div></form>`
      const form = $('form') as HTMLFormElement
      const pressed: string[] = []
      form.addEventListener('submit', e => (pressed.push('submit'), e.preventDefault()))
      form.addEventListener('reset', () => pressed.push('reset'))
      stops.push(registerAssistField({
        name: 'Note', kind: 'text', element: $('#w'),
        set: () => {
          form.requestSubmit()
          form.reset()
          return (returned as () => unknown)()
        },
      }))
      const sent = await answer(fieldOf('Note')!.id)
      expect(sent).toEqual([ok ? { desk: DESK_PROTOCOL, kind: 'assist-result', id: 9, ok: true } : { desk: DESK_PROTOCOL, kind: 'assist-result', id: 9, ok: false, reason: 'failed' }])
      expect(JSON.parse(JSON.stringify(sent))).toEqual(sent)
      expect(pressed).toEqual([])
    })
  }
})

describe('assistant field properties: isolation', () => {
  it('a widget that throws as it is described costs it alone: the others are listed', () => {
    document.body.innerHTML = `<label>Name <input></label><div id="a"></div><div id="b"></div><div id="c"></div><label><input type="checkbox"> Bell</label>`
    const fail = (): never => {
      throw new Error('widget bug')
    }
    stops.push(
      registerAssistField({ name: 'Options throw', kind: 'choice', element: $('#a'), get options(): never { return fail() }, set: () => {} }),
      registerAssistField({ get name(): string { return fail() }, kind: 'text', element: $('#b'), set: () => {} }),
      registerAssistField({ name: 'Disabled throws', kind: 'text', element: $('#c'), disabled: fail, set: () => {} }),
    )
    expect(listed().map(f => f.name)).toEqual(['Name', 'Bell'])
  })
})

describe('assistant field properties: a widget the app draws later', () => {
  /** Set then undo straight after, with no render between, as a host that doesn't wait for each answer gets them. */
  const unflushed = (id: string, value: AssistValue) => [setAssistField(id, value), undoAssistField(id)]

  for (const fixture of FIXTURES.filter(f => ['Toggle', 'SegmentedControl', 'PopUpButton'].includes(f.shape))) {
    it(`${fixture.shape}: set then undo before React draws answers alike, and puts back what it held`, async () => {
      const runs: unknown[] = []
      for (const prior of fixture.priors) {
        mount(fixture, prior)
        const before = state()
        runs.push(unflushed(fieldOf(fixture.name)!.id, fixture.value))
        await act(async () => {})
        if (fixture.shape !== 'PopUpButton') expect(state(), `${fixture.shape} holding ${prior}`).toBe(before)
      }
      for (const run of runs.slice(1)) expect(run, fixture.shape).toEqual(runs[0])
    })
  }

  it("a registered field's undo answers alike whatever its get gives: long text, or none at all", () => {
    document.body.innerHTML = `<div id="w"></div>`
    let held: unknown = ''
    stops.push(registerAssistField({ name: 'Notes', kind: 'text', element: $('#w'), get: () => held as AssistValue, set: v => void (held = v) }))
    const outcomes = ['', 'short', 'x'.repeat(20_000), null, undefined].map(prior => {
      held = prior
      const id = fieldOf('Notes')!.id
      const out = [setAssistField(id, 'new'), undoAssistField(id)]
      expect(held).toBe(prior)
      return out
    })
    for (const out of outcomes) expect(out).toEqual([null, null])
  })
})

describe('assistant field properties: names a widget gives itself', () => {
  it('a pop-up button with no label is unlabelled, never named by the choice it shows', () => {
    const into = document.createElement('div')
    document.body.append(into)
    react(into, <PopUpButton label="" value="2x" onChange={() => {}} options={[{ value: '1x', label: 'One by' }, { value: '2x', label: 'Two by' }]} />)
    expect(readAssistFields().fields).toEqual([])
    expect(readAssistFields().unlabelled).toHaveLength(1)
  })
})

describe('assistant field properties: shadow roots', () => {
  it('never lists or sets a registered field drawn in a shadow root, where the gate cannot see its ancestors', () => {
    for (const around of ['data-assist="off"', 'inert', 'aria-hidden="true"', '']) {
      document.body.innerHTML = `<div ${around}><div id="host"></div></div>`
      const inside = document.createElement('div')
      $('#host').attachShadow({ mode: 'open' }).append(inside)
      let calls = 0
      const stop = registerAssistField({ name: 'Shadowed', kind: 'text', element: inside, set: () => void calls++ })
      expect(listed()).toEqual([])
      stop()
      expect(calls).toBe(0)
    }
  })

  it('a spec whose element throws as it is read costs it alone', () => {
    document.body.innerHTML = `<label>Name <input></label>`
    stops.push(registerAssistField({ name: 'Broken', kind: 'text', get element(): Element { throw new Error('widget bug') }, set: () => {} }))
    expect(listed().map(f => f.name)).toEqual(['Name'])
  })
})

describe('assistant field properties: React-controlled native fields, set then undo before React draws', () => {
  function Native({ prior }: { prior: string }) {
    const [text, setText] = useState(prior)
    const [on, setOn] = useState(prior !== '')
    const [tyre, setTyre] = useState(prior === '' ? 'road' : 'gravel')
    return (
      <>
        <label>Name <input value={text} onChange={e => setText(e.target.value)} /></label>
        <label><input type="checkbox" checked={on} onChange={e => setOn(e.target.checked)} /> Bell</label>
        <label>Tyre <select value={tyre} onChange={e => setTyre(e.target.value)}><option value="road">Road</option><option value="gravel">Gravel</option></select></label>
      </>
    )
  }
  it('answers alike, and puts back what each held', async () => {
    const runs: unknown[] = []
    for (const prior of ['', 'Ada']) {
      cleanup()
      document.body.innerHTML = '<div id="at"></div>'
      react($('#at') as HTMLElement, <Native prior={prior} />)
      const before = state()
      const run: unknown[] = []
      for (const [name, value] of [['Name', 'Lin'], ['Bell', true], ['Tyre', 'gravel']] as const) {
        const id = fieldOf(name)!.id
        run.push(setAssistField(id, value), undoAssistField(id))
      }
      await act(async () => {})
      expect(state(), `holding ${prior}`).toBe(before)
      runs.push(run)
    }
    expect(runs[1]).toEqual(runs[0])
  })
})

describe('assistant field properties: names never carry another field\'s value', () => {
  it("a label holding a pop-up button, an editor or a meter names its field by the label's own words", () => {
    const into = document.createElement('div')
    document.body.append(into)
    react(into, (
      <>
        <label>Weight <input type="number" /> <PopUpButton label="Unit" value="kg" onChange={() => {}} options={[{ value: 'kg', label: 'Kilograms' }]} /></label>
        <div id="lab">Note <div contentEditable suppressContentEditableWarning>secret text</div> <meter value={0.7}>70%</meter> <span role="slider" aria-valuenow={4}>4</span></div>
        <input aria-labelledby="lab" />
      </>
    ))
    // The pop-up's own label is the app's words; its choice, the editor's text and the meter's reading are not.
    expect(listed().map(f => f.name)).toEqual(['Weight Unit', 'Unit', 'Note'])
  })
})

describe('assistant field properties: modal dialogs', () => {
  it('with several modal dialogs open, which is on top the page does not say: nothing is reachable', () => {
    document.body.innerHTML = `<label>Behind <input></label><dialog id="b" open><label>B <input></label></dialog><dialog id="a" open><label>A <input></label></dialog>`
    const all = document.querySelectorAll.bind(document)
    const spy = (modal: string) => ((selector: string) => (selector === 'dialog:modal' ? all(modal) : all(selector))) as typeof document.querySelectorAll
    vi.spyOn(document, 'querySelectorAll').mockImplementation(spy('#a'))
    expect(listed().map(f => f.name)).toEqual(['A'])
    vi.spyOn(document, 'querySelectorAll').mockImplementation(spy('#a, #b'))
    expect(listed()).toEqual([])
  })
})

describe('assistant field properties: widgets that keep their own form of a value', () => {
  it('a widget that trims what it is set to answers set then undo alike, and is put back', () => {
    document.body.innerHTML = `<div id="w"></div>`
    let held = ''
    stops.push(registerAssistField({ name: 'Code', kind: 'text', element: $('#w'), get: () => held, set: v => void (held = (v as string).trim()) }))
    const outcomes = ['x', 'y', ''].map(prior => {
      held = prior
      const id = fieldOf('Code')!.id
      const out = [setAssistField(id, 'x '), undoAssistField(id)]
      expect(held).toBe(prior)
      return out
    })
    for (const out of outcomes) expect(out).toEqual([null, null])
  })

  it('a spec whose element is no element costs it alone', () => {
    document.body.innerHTML = `<label>Name <input></label>`
    const fake = { getRootNode: () => document } as unknown as Element
    const throws = { getRootNode: () => { throw new Error('no') } } as unknown as Element
    stops.push(
      registerAssistField({ name: 'Fake', kind: 'text', element: fake, set: () => {} }),
      registerAssistField({ name: 'Throws', kind: 'text', element: throws, set: () => {} }),
    )
    expect(listed().map(f => f.name)).toEqual(['Name'])
  })
})

describe('assistant field properties: a widget the app draws later that keeps its own form', () => {
  function Trimmed({ prior }: { prior: string }) {
    const [text, setText] = useState(prior)
    const box = useRef<HTMLDivElement>(null)
    useAssistField(box, { name: 'Code', kind: 'text' }, { get: () => text, set: v => setText(String(v).trim()) })
    return <div ref={box}>{text}</div>
  }
  it('answers set then undo alike whatever it held, and puts it back', async () => {
    const outcomes: unknown[] = []
    for (const prior of ['a', 'b', '']) {
      cleanup()
      document.body.innerHTML = '<div id="at"></div>'
      react($('#at') as HTMLElement, <Trimmed prior={prior} />)
      const id = fieldOf('Code')!.id
      const set = setAssistField(id, ' a ')
      // The app draws it, and Desk reads back what it drew.
      await act(async () => {})
      await new Promise(resolve => setTimeout(resolve, 0))
      let undone: unknown
      act(() => {
        undone = undoAssistField(id)
      })
      outcomes.push([set, undone])
      expect($('#at').textContent).toBe(prior)
    }
    for (const out of outcomes) expect(out).toEqual([null, null])
  })
})

describe('assistant field properties: a disabled fieldset', () => {
  it('disables a registered widget inside it, but for its first legend', () => {
    const into = document.createElement('div')
    document.body.append(into)
    react(into, (
      <>
        <fieldset disabled><legend><Toggled prior="off" /></legend><Segmented prior="metric" /></fieldset>
      </>
    ))
    expect(listed().map(f => f.name)).toEqual(['Sounds'])
  })
})

describe('assistant field properties: apps that draw a change later, or drop an option', () => {
  function Later({ prior }: { prior: string }) {
    const [text, setText] = useState(prior)
    const [on, setOn] = useState(prior === 'Grace')
    const [tyre, setTyre] = useState(prior === 'Grace' ? 'road' : '')
    return (
      <>
        <label>Name <input value={text} onChange={e => { const v = e.target.value; setTimeout(() => setText(v), 0) }} /></label>
        <label><input type="checkbox" checked={on} onChange={e => { const v = e.target.checked; setTimeout(() => setOn(v), 0) }} /> Bell</label>
        <label>Tyre <select value={tyre} onChange={e => setTyre(e.target.value)}>
          {tyre === '' && <option value="" disabled>Choose…</option>}
          <option value="road">Road</option><option value="gravel">Gravel</option>
        </select></label>
      </>
    )
  }
  it('set, drawn, then undo puts back what each held, or refuses and leaves it', async () => {
    for (const prior of ['Ada', 'Grace']) {
      cleanup()
      document.body.innerHTML = '<div id="at"></div>'
      react($('#at') as HTMLElement, <Later prior={prior} />)
      for (const [name, value] of [['Name', 'Grace'], ['Bell', true], ['Tyre', 'road']] as const) {
        const id = fieldOf(name)!.id
        const read = () => {
          const el = document.querySelectorAll('input, select')[['Name', 'Bell', 'Tyre'].indexOf(name)] as HTMLInputElement
          return el.type === 'checkbox' ? el.checked : el.value
        }
        const before = read()
        expect(setAssistField(id, value)).toBeNull()
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)) })
        const drawn = read()
        let undone: unknown
        act(() => { undone = undoAssistField(id) })
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)) })
        // An app that draws a native field's change only after a timer of its own may be refused: never a wrong write.
        expect([null, 'changed since']).toContain(undone)
        expect(read()).toEqual(undone === null ? before : drawn)
      }
    }
  })
})

describe('assistant field properties: names never read text under a value-bearing element', () => {
  const SECRET = 'SECRET-7731'
  /** Where a value is shown, holding `inner` (the sentinel, nested `depth` deep, the innermost with id `t`). */
  const CONTAINERS: readonly [string, (inner: string) => string][] = [
    ['an output', inner => `<output>${inner}</output>`],
    ['a meter', inner => `<meter value="0.5">${inner}</meter>`],
    ['a progress', inner => `<progress value="5" max="10">${inner}</progress>`],
    ['an editable region', inner => `<div contenteditable="true">${inner}</div>`],
    ['a slider', inner => `<div role="slider" aria-valuenow="3">${inner}</div>`],
    ['a textbox', inner => `<div role="TEXTBOX">${inner}</div>`],
    ['a combobox', inner => `<div role="combobox">${inner}</div>`],
    ['a span with aria-valuetext', inner => `<span aria-valuetext="42%">${inner}</span>`],
    ['a span with aria-valuenow', inner => `<span aria-valuenow="42">${inner}</span>`],
    ['a registered widget', inner => `<div id="registered">${inner}</div>`],
  ]
  const nest = (depth: number) => {
    let inner = `<span id="t">${SECRET}</span>`
    for (let d = 0; d < depth; d++) inner = `<span>${inner}</span>`
    return inner
  }
  /** Ways a field's name reaches text: the label around the value, or an id inside it. */
  const SOURCES: readonly [string, (shown: string) => string][] = [
    ['a wrapping label', shown => `<label>Name ${shown} <input id="f"></label>`],
    ['a label for it', shown => `<label for="f">Name ${shown}</label><input id="f">`],
    ['aria-labelledby the row', shown => `<div id="row">Name ${shown}</div><input id="f" aria-labelledby="row">`],
    ['aria-labelledby an id inside the value', shown => `${shown}<input id="f" aria-labelledby="t">`],
    ['a legend', shown => `<fieldset><legend>Name ${shown}</legend><input type="radio" name="r" value="a" aria-label="A"></fieldset>`],
  ]
  for (const [source, sourced] of SOURCES) {
    for (const [container, contain] of CONTAINERS) {
      for (const depth of [0, 1, 2]) {
        it(`${source}, through ${container}, ${depth} deep`, () => {
          document.body.innerHTML = sourced(contain(nest(depth)))
          const widget = document.getElementById('registered')
          if (widget) stops.push(registerAssistField({ name: 'Widget', kind: 'text', element: widget, set: () => {} }))
          const reading = readAssistFields()
          expect(JSON.stringify(reading.fields)).not.toContain(SECRET)
          // Named by the label's own words, or unlabelled when the value was all it had.
          for (const f of reading.fields.filter(f => f.name !== 'Widget')) expect(f.name).toBe('Name')
        })
      }
    }
  }

  it('never reads a value the HIG says to give aria-valuetext into a name', () => {
    document.body.innerHTML = '<label>Volume <span aria-valuetext="42%">42%</span><input type="text"></label>'
    expect(readAssistFields().fields.map(f => f.name)).toEqual(['Volume'])
  })

  it("a field labelled by a pop-up button's value is unlabelled", () => {
    const into = document.createElement('div')
    document.body.append(into)
    react(into, <PopUp prior="2x" />)
    const valueId = $('button').getAttribute('aria-labelledby')!.split(' ').find(id => id.endsWith('-value'))!
    into.insertAdjacentHTML('beforeend', `<input id="f" aria-labelledby="${valueId}">`)
    expect(listed().map(f => f.name)).toEqual(['Gears'])
    expect(readAssistFields().unlabelled).toEqual([$('#f')])
  })

  it("every Desk control keeps its name whatever it holds", () => {
    const names = FIXTURES.map(fixture =>
      fixture.priors.map(prior => {
        mount(fixture, prior)
        return listed().map(f => f.name)
      }),
    )
    for (const [i, perPrior] of names.entries()) for (const run of perPrior) expect(run, FIXTURES[i]!.shape).toEqual(perPrior[0])
  })
})

describe('assistant field properties: undo only to the field that was set', () => {
  it('an element reused for another record has nothing to undo, and is left as it is', () => {
    document.body.innerHTML = `<label><span id="l">Subject of A</span> <input id="f" value="A's subject"></label>`
    const id = fieldOf('Subject of A')!.id
    expect(setAssistField(id, 'New subject')).toBeNull()
    // The app reuses the element for record B.
    $('#l').textContent = 'Subject of B'
    ;($('#f') as HTMLInputElement).value = "B's subject"
    expect(undoAssistField(id)).toBe('nothing to undo')
    expect(($('#f') as HTMLInputElement).value).toBe("B's subject")
  })

  it('a field retyped since has nothing to undo, whatever it held', () => {
    for (const prior of ['hello', '42']) {
      document.body.innerHTML = `<label>F <input id="f" value="${prior}"></label>`
      const id = fieldOf('F')!.id
      expect(setAssistField(id, '7')).toBeNull()
      $('#f').setAttribute('type', 'number')
      expect(undoAssistField(id)).toBe('nothing to undo')
      expect(($('#f') as HTMLInputElement).value).toBe('7')
    }
  })
})

describe('assistant field properties: names never read an off region or a shown state', () => {
  it("never names a field by text in a data-assist=\"off\" region, by label or by aria-labelledby", () => {
    document.body.innerHTML = `
      <div data-assist=" OFF "><p id="s">Secret diagnosis</p></div><input aria-labelledby="s">
      <label>Patient <span data-assist="off">Jane Roe</span> <input></label>`
    const reading = readAssistFields()
    expect(reading.fields.map(f => f.name)).toEqual(['Patient'])
    expect(reading.unlabelled).toHaveLength(1)
  })

  it("never names a field by an ARIA switch's, checkbox's, radio's or option's words, which show its state", () => {
    document.body.innerHTML = ['switch', 'checkbox', 'radio', 'menuitemcheckbox', 'option', 'treeitem']
      .map(role => `<label>Wi-Fi <span role="${role}" aria-checked="true">On</span> <input></label>`).join('')
    expect(listed().map(f => f.name)).toEqual(Array(6).fill('Wi-Fi'))
  })

  it('a registered field whose kind changed since the set has nothing to undo', () => {
    document.body.innerHTML = `<div id="w"></div>`
    const given: unknown[] = []
    const stop = registerAssistField({ name: 'Value', kind: 'text', element: $('#w'), get: () => 'hello', set: v => void given.push(v) })
    const id = fieldOf('Value')!.id
    expect(setAssistField(id, 'x')).toBeNull()
    stop()
    stops.push(registerAssistField({ name: 'Value', kind: 'toggle', element: $('#w'), get: () => false, set: v => void given.push(v) }))
    expect(fieldOf('Value')!.id).toBe(id)
    expect(undoAssistField(id)).toBe('nothing to undo')
    expect(given).toEqual(['x'])
  })
})

describe('assistant field properties: roles as a browser reads them', () => {
  it('takes any of a list of roles, padded or in capitals, as the widget it is', () => {
    // A browser takes the first role it knows, so one after an unknown token counts too.
    document.body.innerHTML = ['slider presentation', ' textbox', 'GRIDCELL', 'tab none', 'x-chip textbox', 'x-chip Switch']
      .map((role, i) => `<label for="x${i}">Level <span role="${role}">SECRET${i}</span></label><input id="x${i}">`).join('')
    expect(listed().map(f => f.name)).toEqual(Array(6).fill('Level'))
  })
})

describe("assistant field properties: what a registered field lists, the host's check keeps", () => {
  it('lists bounds only for a number and a known format only for text, so no field is dropped by the host', async () => {
    const { checkAssistList } = await import('../../src/host/index.js')
    document.body.innerHTML = `<div id="a"></div><div id="b"></div><div id="c"></div><div id="d"></div>`
    stops.push(
      registerAssistField({ name: 'Bright', kind: 'toggle', element: $('#a'), min: 0, max: 1, step: 1, format: 'email', set: () => {} }),
      registerAssistField({ name: 'Mode', kind: 'choice', element: $('#b'), options: [{ value: 'a', label: 'A' }], min: 0, format: 'url', set: () => {} }),
      registerAssistField({ name: 'Mail', kind: 'text', element: $('#c'), format: 'email', min: 3, set: () => {} }),
      registerAssistField({ name: 'Count', kind: 'text', element: $('#d'), format: 'number' as never, set: () => {} }),
    )
    const checked = checkAssistList(assistList())
    expect(checked?.dropped).toBe(0)
    expect(checked?.fields.map(({ id, ...f }) => f)).toEqual([
      { name: 'Bright', kind: 'toggle' },
      { name: 'Mode', kind: 'choice', options: [{ value: 'a', label: 'A' }] },
      { name: 'Mail', kind: 'text', format: 'email' },
      { name: 'Count', kind: 'text' },
    ])
  })
})
