// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ASSIST_HIGHLIGHT, ASSIST_HIGHLIGHT_MS, ASSIST_SETTLE_MS, assistList, MAX_ASSIST_OPTIONS, readAssistFields, registerAssistField, setAssistField, undoAssistField, watchAssistFields } from '../../src/core/index.js'
import type { AssistField } from '../../src/core/index.js'
import { laidOut } from '../laidOut.js'

laidOut()
afterEach(() => {
  document.body.innerHTML = ''
  document.documentElement.removeAttribute('data-assist')
  vi.useRealTimers()
})

const page = (html: string) => {
  document.body.innerHTML = html
}
const fields = () => readAssistFields().fields
const field = (name: string): AssistField => {
  const found = fields().find(f => f.name === name)
  if (!found) throw new Error(`No field named ${name}: ${fields().map(f => f.name).join(', ')}`)
  return found
}
const el = <T extends Element = HTMLInputElement>(selector: string) => document.querySelector(selector) as unknown as T

describe('assistant fields: what is listed', () => {
  it('lists each kind of control by its accessible name, with its options and bounds', () => {
    page(`
      <label for="a">Rider name</label><input id="a">
      <label>Notes <textarea></textarea></label>
      <input type="search" aria-label="Find rides">
      <input type="email" aria-label="Email">
      <input type="date" aria-label="Ride date">
      <label>Pressure <input type="number" min="20" max="120" step="5"></label>
      <label>Volume <input type="range"></label>
      <label><input type="checkbox"> Mudguards</label>
      <label>Tyre <select><option value="road">Road</option><option value="gravel" disabled>Gravel</option><option value="mtb">Mountain</option></select></label>
      <label>Bags <select multiple><option>Frame</option><option>Saddle</option></select></label>
      <fieldset><legend>Brakes</legend>
        <label><input type="radio" name="brakes" value="disc"> Disc</label>
        <label><input type="radio" name="brakes" value="rim"> Rim</label>
      </fieldset>
      <div role="radiogroup" aria-label="Units">
        <button role="radio" aria-checked="true" data-value="metric">Metric</button>
        <button role="radio" aria-checked="false" data-value="imperial">Imperial</button>
      </div>
      <button role="switch" aria-checked="false" aria-label="Sounds"></button>
      <input type="file" aria-label="Photo"><input type="submit" value="Save">
    `)
    expect(fields().map(({ id, ...f }) => f)).toEqual([
      { name: 'Rider name', kind: 'text' },
      { name: 'Notes', kind: 'text', format: 'multiline' },
      { name: 'Find rides', kind: 'search' },
      { name: 'Email', kind: 'text', format: 'email' },
      { name: 'Ride date', kind: 'text', format: 'date' },
      { name: 'Pressure', kind: 'number', min: 20, max: 120, step: 5 },
      { name: 'Volume', kind: 'range', min: 0, max: 100 },
      { name: 'Mudguards', kind: 'toggle' },
      { name: 'Tyre', kind: 'choice', options: [{ value: 'road', label: 'Road' }, { value: 'mtb', label: 'Mountain' }] },
      { name: 'Bags', kind: 'choice', options: [{ value: 'Frame', label: 'Frame' }, { value: 'Saddle', label: 'Saddle' }], multiple: true },
      { name: 'Brakes', kind: 'choice', options: [{ value: 'disc', label: 'Disc' }, { value: 'rim', label: 'Rim' }] },
      { name: 'Units', kind: 'choice', options: [{ value: 'metric', label: 'Metric' }, { value: 'imperial', label: 'Imperial' }] },
      { name: 'Sounds', kind: 'toggle' },
    ])
    expect(fields().every(f => /^[\w-]+$/.test(f.id))).toBe(true)
  })

  it('names a control as a screen reader does, and as the app says with data-assist-name', () => {
    page(`
      <span id="l1">Front</span><span id="l2">wheel</span><input id="a" aria-labelledby="l1 l2" aria-label="ignored">
      <input id="b" aria-label="  Rear\n wheel ">
      <label>Saddle <span aria-hidden="true">*</span><input id="c"><span hidden>secret</span></label>
      <input id="d" title="Bell">
      <input id="e" aria-label="Old name" data-assist-name="New name">
      <input id="f" data-assist-name="Named only for the assistant">
    `)
    expect(fields().map(f => f.name)).toEqual(['Front wheel', 'Rear wheel', 'Saddle', 'Bell', 'New name', 'Named only for the assistant'])
  })

  it("never names a control by what an output in its label shows, so a name can't carry a slider's position", () => {
    page(`<label>Volume <input type="range" value="70"><output>70%</output></label>`)
    expect(fields().map(f => f.name)).toEqual(['Volume'])
  })

  it('counts a control with no accessible name apart, never listing it: a placeholder is not a name', () => {
    page(`<input placeholder="Search rides"><select><option>A</option></select><label>Named <input></label>`)
    const reading = readAssistFields()
    expect(reading.fields.map(f => f.name)).toEqual(['Named'])
    expect(reading.unlabelled.map(e => e.localName)).toEqual(['input', 'select'])
    expect(assistList()).toEqual({ fields: reading.fields, unlabelled: 2 })
    expect(setAssistField('f-nope', 'x')).toBe('no such field')
  })

  it('names a radio group by its fieldset only when it holds that group alone, so two groups never share an id', () => {
    page(`<fieldset><legend>Ride</legend>
      <label><input type="radio" name="speed" value="slow"> Slow</label><label><input type="radio" name="speed" value="fast"> Fast</label>
      <label><input type="radio" name="bike" value="road"> Road</label><label><input type="radio" name="bike" value="gravel"> Gravel</label>
    </fieldset>`)
    const reading = readAssistFields()
    expect(reading.fields).toEqual([])
    expect(reading.unlabelled).toHaveLength(2)
  })

  it('keeps an id for a control while it lives, and never reuses one', () => {
    page(`<label>A <input id="a"></label><label>B <input id="b"></label>`)
    const [a, b] = fields()
    el('#a').closest('label')!.remove()
    expect(fields()).toEqual([b])
    page(`<label>A <input id="a"></label>`)
    expect(fields()[0]!.id).not.toBe(a!.id)
    expect(setAssistField(a!.id, 'x')).toBe('no such field')
  })

  it('leaves out what is hidden, inert, disabled or read-only, and lists it again once it is not', () => {
    page(`
      <label>Hidden <input hidden></label>
      <div hidden><label>In hidden <input></label></div>
      <div style="display: none"><label>Display none <input></label></div>
      <label>Invisible <input style="visibility: hidden"></label>
      <div aria-hidden="true"><label>Aria hidden <input></label></div>
      <div inert><label>Inert <input></label></div>
      <label>Zero <input data-zero></label>
      <label>Disabled <input disabled></label>
      <fieldset disabled><legend>Set</legend><label>In disabled set <input></label></fieldset>
      <label>Read only <input readonly></label>
      <label>Aria disabled <input aria-disabled="true"></label>
      <button role="switch" aria-checked="false" aria-label="Off switch" disabled></button>
      <label>Shown <input id="shown"></label>
    `)
    expect(fields().map(f => f.name)).toEqual(['Shown'])
    expect(readAssistFields().unlabelled).toEqual([])
    const shown = field('Shown').id
    el('#shown').disabled = true
    expect(setAssistField(shown, 'x')).toBe('disabled')
    el('#shown').disabled = false
    el('#shown').hidden = true
    expect(setAssistField(shown, 'x')).toBe('hidden')
    el('#shown').hidden = false
    expect(fields().map(f => f.id)).toEqual([shown])
  })
})

describe('assistant fields: a modal dialog', () => {
  it('lists only what is in a modal dialog open on top, as the rest of the page is out of reach', () => {
    page(`<label>Behind <input id="b" value="kept"></label><dialog id="d" open><label>In front <input></label></dialog>`)
    const behind = field('Behind').id
    // jsdom has no showModal: the browser's :modal is stood in for.
    const all = document.querySelectorAll.bind(document)
    vi.spyOn(document, 'querySelectorAll').mockImplementation(((selector: string) => (selector === 'dialog:modal' ? all('#d') : all(selector))) as typeof document.querySelectorAll)
    expect(fields().map(f => f.name)).toEqual(['In front'])
    expect(setAssistField(behind, 'x')).toBe('hidden')
    expect(el('#b').value).toBe('kept')
  })
})

describe('assistant fields: what is never listed nor set, whatever the app says', () => {
  const SECRETS = [
    ['a password', `<input type="password" value="hunter2">`],
    ['a password, typed in capitals', `<input type="PASSWORD" value="hunter2">`],
    ['a hidden input', `<input type="hidden" value="hunter2">`],
    ['a card number', `<input autocomplete="cc-number" value="hunter2">`],
    ['a card expiry among other tokens', `<input autocomplete="section-pay billing cc-exp" value="hunter2">`],
    ['a card type, as a select', `<select autocomplete="cc-type"><option value="hunter2">Visa</option></select>`],
    ['a one-time code', `<input autocomplete="one-time-code" value="hunter2">`],
    ['a current password shown as text', `<input type="text" autocomplete="current-password" value="hunter2">`],
    ['a new password', `<input autocomplete="new-password" value="hunter2">`],
    ['a field in an off region', `<div data-assist="off"><div><input value="hunter2"></div></div>`],
    ['a checkbox in an off region', `<div data-assist="off"><input type="checkbox" checked value="hunter2"></div>`],
    ['a radio among a group in an off region', `<fieldset data-assist="off"><legend>L</legend><input type="radio" name="r" value="hunter2" checked></fieldset>`],
    ['a radio with a secret among others', `<fieldset><legend>L</legend><input type="radio" name="r" value="a"><input type="radio" name="r" value="hunter2" autocomplete="cc-type"></fieldset>`],
    ['a field in an off region, written in capitals', `<div data-assist="OFF"><input value="hunter2"></div>`],
    ['a field in an off region, written with spaces', `<div data-assist=" off "><input value="hunter2"></div>`],
    ['a switch in an off region', `<div data-assist="off"><button role="switch" aria-checked="true" value="hunter2"></button></div>`],
  ] as const

  for (const [what, control] of SECRETS) {
    it(`${what}: not with a label, data-assist-name, data-assist-value or data-assist="on"`, () => {
      // Every way an app might try to bring it back, at once.
      // Added last, so the region's own data-assist="off" comes first and is the one the page keeps.
      const opted = control.replace(/<(input|select|button|fieldset)([^>]*)>/, '<$1$2 aria-label="Secret" data-assist-name="Secret" data-assist-value data-assist="on">')
      page(`<label>Secret ${opted}</label><label>Other <input value="other"></label>`)
      const reading = readAssistFields()
      expect(reading.fields.map(f => f.name)).toEqual(['Other'])
      expect(reading.unlabelled).toEqual([])
      expect(JSON.stringify(assistList())).not.toMatch(/hunter2|Secret/)
    })
  }

  it('refuses a set to a field that has since become a secret, and changes nothing', () => {
    for (const make of [
      (i: HTMLInputElement) => (i.type = 'password'),
      (i: HTMLInputElement) => (i.autocomplete = 'one-time-code'),
      (i: HTMLInputElement) => i.setAttribute('autocomplete', 'cc-csc'),
      (i: HTMLInputElement) => i.closest('div')!.setAttribute('data-assist', 'off'),
    ]) {
      page(`<div><label>Field <input id="f" value="kept"></label></div>`)
      const id = field('Field').id
      make(el('#f'))
      expect(fields()).toEqual([])
      expect(setAssistField(id, 'changed')).toBe('excluded')
      expect(undoAssistField(id)).toBe('excluded')
      expect(el('#f').value).toBe('kept')
    }
  })

  it('never lists a custom field drawn in an off region or over a password, whatever its spec says', () => {
    page(`<div data-assist="off"><span id="w"></span></div><input id="p" type="password">`)
    const set = vi.fn()
    const stops = [
      registerAssistField({ name: 'Custom', kind: 'text', element: el('#w'), shareValue: true, get: () => 'hunter2', set }),
      registerAssistField({ name: 'Custom', kind: 'text', element: el('#p'), shareValue: true, get: () => 'hunter2', set }),
    ]
    expect(fields()).toEqual([])
    stops.forEach(stop => stop())
    expect(set).not.toHaveBeenCalled()
  })

  it('lists nothing and sets nothing while the whole app is off', () => {
    page(`<label>Field <input id="f" value="kept"></label>`)
    const id = field('Field').id
    document.documentElement.setAttribute('data-assist', 'off')
    expect(assistList()).toEqual({ fields: [], unlabelled: 0, off: true })
    expect(setAssistField(id, 'x')).toBe('off')
    expect(el('#f').value).toBe('kept')
  })

  it('takes off on the root as a word, as in a region, so a custom field drawn nowhere is off too', () => {
    const set = vi.fn()
    const stop = registerAssistField({ name: 'Level', kind: 'number', set })
    try {
      const id = field('Level').id
      document.documentElement.setAttribute('data-assist', 'OFF strict')
      expect(assistList()).toEqual({ fields: [], unlabelled: 0, off: true })
      expect(setAssistField(id, 1)).toBe('off')
    } finally {
      stop()
    }
    expect(set).not.toHaveBeenCalled()
  })
})

describe('assistant fields: values stay in the app unless it shares them', () => {
  const CONTROLS = `
    <label>Text <input id="t" value="my text" EXTRA></label>
    <label>Tyre <select id="s" EXTRA><option value="road">Road</option><option value="mtb" selected>Mountain</option></select></label>
    <label>Bags <select id="m" multiple EXTRA><option selected>Frame</option><option>Saddle</option></select></label>
    <label><input id="c" type="checkbox" checked EXTRA> Mudguards</label>
    <button role="switch" aria-checked="true" aria-label="Sounds" EXTRA></button>
    <label>Volume <input id="r" type="range" value="70" EXTRA></label>
    <label>Pressure <input id="n" type="number" value="65" EXTRA></label>
    <fieldset EXTRA><legend>Brakes</legend><input type="radio" name="b" value="disc" checked aria-label="Disc"><input type="radio" name="b" value="rim" aria-label="Rim"></fieldset>
    <div role="radiogroup" aria-label="Units" EXTRA><button role="radio" aria-checked="true" data-value="metric">Metric</button></div>
  `

  it("sends no text, no choice made, no checkbox's or switch's state and no slider's position", () => {
    page(CONTROLS.replaceAll('EXTRA', ''))
    const list = assistList()
    expect(list.fields).toHaveLength(9)
    expect(list.fields.some(f => 'value' in f)).toBe(false)
    expect(JSON.stringify(list)).not.toMatch(/my text/)
  })

  it('shares what a field holds when the app opts it in with data-assist-value', () => {
    page(CONTROLS.replaceAll('EXTRA', 'data-assist-value'))
    expect(Object.fromEntries(fields().map(f => [f.name, f.value]))).toEqual({
      Text: 'my text', Tyre: 'mtb', Bags: ['Frame'], Mudguards: true, Sounds: true, Volume: 70, Pressure: 65, Brakes: 'disc', Units: 'metric',
    })
  })
})

describe('assistant fields: setting one, as a person would', () => {
  it('sets a text field through its native setter, then input and change, leaving focus where it was', () => {
    page(`<label>Name <input id="n"></label><label>Other <input id="o"></label>`)
    el('#o').focus()
    const heard: string[] = []
    el('#n').addEventListener('input', e => heard.push(`${e.type}:${(e.target as HTMLInputElement).value}`))
    el('#n').addEventListener('change', e => heard.push(`${e.type}:${(e.target as HTMLInputElement).value}`))
    // An own setter on the instance, as React's value tracker puts there: the native one beneath it is the one used.
    let tracked = ''
    Object.defineProperty(el('#n'), 'value', {
      configurable: true,
      get: () => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.get!.call(el('#n')),
      set: (v: string) => {
        tracked = v
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el('#n'), v)
      },
    })
    expect(setAssistField(field('Name').id, 'Ada')).toBeNull()
    expect(el('#n').value).toBe('Ada')
    expect(tracked).toBe('')
    expect(heard).toEqual(['input:Ada', 'change:Ada'])
    expect(document.activeElement).toBe(el('#o'))
  })

  it('highlights the control set, or its group, for a moment', () => {
    vi.useFakeTimers()
    page(`<label>Name <input id="n"></label><fieldset id="g"><legend>Brakes</legend><input type="radio" name="b" value="disc" aria-label="Disc"></fieldset>`)
    setAssistField(field('Name').id, 'Ada')
    setAssistField(field('Brakes').id, 'disc')
    expect(el('#n').hasAttribute(ASSIST_HIGHLIGHT)).toBe(true)
    expect(el('#g').hasAttribute(ASSIST_HIGHLIGHT)).toBe(true)
    vi.advanceTimersByTime(ASSIST_HIGHLIGHT_MS)
    expect(document.querySelector(`[${ASSIST_HIGHLIGHT}]`)).toBeNull()
  })

  it('sets a choice, a checkbox, a switch, a radio, a number and a range by their own means', () => {
    page(`
      <label>Tyre <select id="s"><option value="road">Road</option><option value="mtb">Mountain</option></select></label>
      <label>Bags <select id="m" multiple><option>Frame</option><option>Saddle</option><option>Bar</option></select></label>
      <label><input id="c" type="checkbox"> Mudguards</label>
      <button id="w" role="switch" aria-checked="false" aria-label="Sounds"></button>
      <fieldset><legend>Brakes</legend><input id="disc" type="radio" name="b" value="disc" aria-label="Disc"><input id="rim" type="radio" name="b" value="rim" aria-label="Rim"></fieldset>
      <div role="radiogroup" aria-label="Units"><button id="metric" role="radio" aria-checked="true" data-value="metric">Metric</button><button id="imperial" role="radio" aria-checked="false" data-value="imperial">Imperial</button></div>
      <label>Pressure <input id="n" type="number"></label>
      <label>Volume <input id="r" type="range" min="0" max="10"></label>
    `)
    const clicks: string[] = []
    document.addEventListener('click', e => clicks.push((e.target as Element).id))
    const changes: string[] = []
    document.addEventListener('change', e => changes.push((e.target as Element).id))
    // The ARIA widgets turn when clicked, as an app's own handler does it.
    el('#w').addEventListener('click', () => el('#w').setAttribute('aria-checked', String(el('#w').getAttribute('aria-checked') !== 'true')))
    for (const r of ['#metric', '#imperial']) el(r).addEventListener('click', e => document.querySelectorAll('[role=radio]').forEach(o => o.setAttribute('aria-checked', String(o === e.currentTarget))))

    expect(setAssistField(field('Tyre').id, 'mtb')).toBeNull()
    expect(setAssistField(field('Bags').id, ['Frame', 'Bar'])).toBeNull()
    expect(setAssistField(field('Mudguards').id, true)).toBeNull()
    expect(setAssistField(field('Mudguards').id, true)).toBeNull()
    expect(setAssistField(field('Sounds').id, true)).toBeNull()
    expect(setAssistField(field('Brakes').id, 'rim')).toBeNull()
    expect(setAssistField(field('Units').id, 'imperial')).toBeNull()
    expect(setAssistField(field('Pressure').id, 42.5)).toBeNull()
    expect(setAssistField(field('Volume').id, 7)).toBeNull()

    expect(el<HTMLSelectElement>('#s').value).toBe('mtb')
    expect([...el<HTMLSelectElement>('#m').selectedOptions].map(o => o.value)).toEqual(['Frame', 'Bar'])
    expect(el('#c').checked).toBe(true)
    expect(el('#w').getAttribute('aria-checked')).toBe('true')
    expect(el('#rim').checked).toBe(true)
    expect(el('#imperial').getAttribute('aria-checked')).toBe('true')
    expect(el('#n').value).toBe('42.5')
    expect(el('#r').value).toBe('7')
    // A checkbox already as asked is not clicked again; nothing but the controls themselves is clicked.
    expect(clicks).toEqual(['c', 'w', 'rim', 'imperial'])
    expect(changes).toEqual(['s', 'm', 'c', 'rim', 'n', 'r'])
  })

  it('refuses a value a field does not take, and changes nothing', () => {
    page(`
      <label>Name <input id="t" maxlength="3" value="Ada"></label>
      <label>Tyre <select id="s"><option value="road">Road</option><option value="mtb" disabled>Mountain</option></select></label>
      <label>Pressure <input id="n" type="number" min="20" max="120" value="60"></label>
      <label>Volume <input id="r" type="range" value="50"></label>
      <label><input id="c" type="checkbox"> Mudguards</label>
      <label>When <input id="d" type="date" value="2026-12-19"></label>
      <label>Colour <input id="k" type="color" value="#112233"></label>
      <label>Bags <select id="m" multiple><option>Frame</option></select></label>
    `)
    const refusals = [
      setAssistField(field('Name').id, 'Grace'),
      setAssistField(field('Name').id, 3),
      setAssistField(field('Tyre').id, 'mtb'),
      setAssistField(field('Tyre').id, 'unicycle'),
      setAssistField(field('Tyre').id, ['road']),
      setAssistField(field('Pressure').id, 121),
      setAssistField(field('Pressure').id, '80'),
      setAssistField(field('Volume').id, -1),
      setAssistField(field('Mudguards').id, 'yes'),
      setAssistField(field('When').id, 'tomorrow'),
      setAssistField(field('Colour').id, 'blue'),
      setAssistField(field('Bags').id, 'Frame'),
      setAssistField(field('Bags').id, ['Frame', 'Pannier']),
    ]
    expect(refusals).toEqual(['too long', 'not a valid value', 'not an option', 'not an option', 'not a valid value', 'out of range', 'not a valid value', 'out of range', 'not a valid value', 'not a valid value', 'not a valid value', 'not a valid value', 'not an option'])
    expect([el('#t').value, el<HTMLSelectElement>('#s').value, el('#n').value, el('#r').value, el('#c').checked, el('#d').value, el('#k').value]).toEqual(['Ada', 'road', '60', '50', false, '2026-12-19', '#112233'])
    expect(setAssistField(field('When').id, '2027-01-02')).toBeNull()
    expect(el('#d').value).toBe('2027-01-02')
  })

  it('takes a date and time the browser writes in its own form, and still refuses one it empties', () => {
    page(`<label>When <input id="w" type="datetime-local" value="2026-12-19T09:00"></label>`)
    expect(setAssistField(field('When').id, '2026-12-19T10:00:00')).toBeNull()
    expect(el('#w').value).toBe('2026-12-19T10:00')
    expect(setAssistField(field('When').id, 'tomorrow')).toBe('not a valid value')
    expect(el('#w').value).toBe('2026-12-19T10:00')
  })

  it('chooses the enabled option of a value, never a disabled one of the same value before it', () => {
    page(`<label>Tyre <select id="s"><option value="road">Road</option><option value="mtb" disabled>Old mountain</option><option value="mtb">Mountain</option></select></label>`)
    expect(setAssistField(field('Tyre').id, 'mtb')).toBeNull()
    expect(el<HTMLSelectElement>('#s').selectedIndex).toBe(2)
  })

  it('sets a choice of several among its enabled options alone, leaving a disabled one as it was', () => {
    page(`<label>Bags <select id="m" multiple><option selected disabled>Lock</option><option>Frame</option><optgroup disabled><option selected>Rack</option></optgroup></select></label>`)
    expect(setAssistField(field('Bags').id, ['Frame'])).toBeNull()
    expect([...el<HTMLSelectElement>('#m').selectedOptions].map(o => o.value)).toEqual(['Lock', 'Frame', 'Rack'])
  })

  it('never submits a form, even through an ARIA switch or radio drawn as a submit button', () => {
    page(`
      <form>
        <button id="w" role="switch" aria-checked="false" aria-label="Sounds"></button>
        <div role="radiogroup" aria-label="Units"><button id="metric" role="radio" aria-checked="true" data-value="metric">Metric</button><button id="imperial" role="radio" aria-checked="false" data-value="imperial">Imperial</button></div>
      </form>
    `)
    const submits = vi.fn()
    el('form').addEventListener('submit', e => (submits(), e.preventDefault()))
    el('#w').addEventListener('click', () => el('#w').setAttribute('aria-checked', 'true'))
    el('#imperial').addEventListener('click', () => el('#imperial').setAttribute('aria-checked', 'true'))
    expect(setAssistField(field('Sounds').id, true)).toBeNull()
    expect(setAssistField(field('Units').id, 'imperial')).toBeNull()
    expect([el('#w').getAttribute('aria-checked'), el('#imperial').getAttribute('aria-checked')]).toEqual(['true', 'true'])
    expect(submits).not.toHaveBeenCalled()
    // The person's own click still submits, as the app drew it.
    el('#w').click()
    expect(submits).toHaveBeenCalledTimes(1)
  })

  it('never resets a form through an ARIA switch drawn as a reset button', () => {
    page(`<form><label>Name <input id="n" value="Ada"></label><button id="w" type="reset" role="switch" aria-checked="false" aria-label="Sounds"></button></form>`)
    el('#w').addEventListener('click', () => el('#w').setAttribute('aria-checked', 'true'))
    el('#n').value = 'Grace'
    expect(setAssistField(field('Sounds').id, true)).toBeNull()
    expect([el('#w').getAttribute('aria-checked'), el('#n').value]).toEqual(['true', 'Grace'])
  })
})

describe('assistant fields: undo', () => {
  it('puts back what the last set changed, once, and not over the person’s own change since', () => {
    page(`<label>Name <input id="n" value="Ada"></label><label><input id="c" type="checkbox"> Mudguards</label><label>Tyre <select id="s"><option>Road</option><option>Gravel</option></select></label>`)
    const name = field('Name').id
    expect(undoAssistField(name)).toBe('nothing to undo')
    setAssistField(name, 'Grace')
    const heard: string[] = []
    el('#n').addEventListener('input', () => heard.push(el('#n').value))
    expect(undoAssistField(name)).toBeNull()
    expect(el('#n').value).toBe('Ada')
    expect(heard).toEqual(['Ada'])
    expect(undoAssistField(name)).toBe('nothing to undo')

    setAssistField(name, 'Grace')
    el('#n').value = 'Grace Hopper'
    expect(undoAssistField(name)).toBe('changed since')
    expect(el('#n').value).toBe('Grace Hopper')

    const guards = field('Mudguards').id
    setAssistField(guards, true)
    expect(undoAssistField(guards)).toBeNull()
    expect(el('#c').checked).toBe(false)

    const tyre = field('Tyre').id
    setAssistField(tyre, 'Gravel')
    expect(undoAssistField(tyre)).toBeNull()
    expect(el<HTMLSelectElement>('#s').value).toBe('Road')
  })

  it('undoes a set that changed nothing alike, so set then undo never tells what a field held', () => {
    page(`<label>Name <input id="n" value="Ada"></label><label><input id="c" type="checkbox" checked> Mudguards</label><label><input id="o" type="checkbox"> Bell</label>`)
    for (const [name, value] of [['Name', 'Ada'], ['Mudguards', true], ['Bell', true]] as const) {
      expect(setAssistField(field(name).id, value)).toBeNull()
      expect(undoAssistField(field(name).id), name).toBeNull()
    }
    expect([el('#n').value, el('#c').checked, el('#o').checked]).toEqual(['Ada', true, false])
  })

  it('undoes a set to an empty number alike, so set then undo never tells whether it held one', () => {
    page(`<label>Empty <input id="e" type="number" data-assist-value></label><label>Full <input id="f" type="number" value="7"></label>`)
    expect('value' in field('Empty')).toBe(false)
    for (const name of ['Empty', 'Full']) {
      expect(setAssistField(field(name).id, 3)).toBeNull()
      expect(undoAssistField(field(name).id), name).toBeNull()
    }
    expect([el('#e').value, el('#f').value]).toEqual(['', '7'])
  })

  it('has nothing to undo for a choice that had none made', () => {
    page(`<fieldset><legend>Brakes</legend><input type="radio" name="b" value="disc" aria-label="Disc"></fieldset>`)
    setAssistField(field('Brakes').id, 'disc')
    expect(undoAssistField(field('Brakes').id)).toBe('nothing to undo')
  })
})

describe('assistant fields: custom widgets', () => {
  it('lists and sets a widget the app registers, sharing its value only when it says so', () => {
    page(`<div id="dial"></div>`)
    let level = 3
    const stop = registerAssistField({ name: 'Assist level', kind: 'range', min: 0, max: 5, step: 1, element: el('#dial'), get: () => level, set: v => void (level = v as number) })
    expect(fields()).toEqual([{ id: expect.any(String), name: 'Assist level', kind: 'range', min: 0, max: 5, step: 1 }])
    const id = field('Assist level').id
    expect(setAssistField(id, 9)).toBe('out of range')
    expect(setAssistField(id, 5)).toBeNull()
    expect(level).toBe(5)
    expect(el('#dial').hasAttribute(ASSIST_HIGHLIGHT)).toBe(true)
    expect(undoAssistField(id)).toBeNull()
    expect(level).toBe(3)
    stop()
    expect(fields()).toEqual([])
    expect(setAssistField(id, 1)).toBe('no such field')
  })

  it('takes a refusal from the widget, and its options, disabled state and shared value', () => {
    let on = false
    const stop = registerAssistField({ name: 'Mode', kind: 'choice', options: [{ value: 'eco', label: 'Eco' }, { value: 'boost', label: 'Boost' }], shareValue: true, get: () => 'eco', disabled: () => on, set: v => (v === 'boost' ? 'failed' : undefined) })
    expect(field('Mode')).toMatchObject({ options: [{ value: 'eco', label: 'Eco' }, { value: 'boost', label: 'Boost' }], value: 'eco' })
    const id = field('Mode').id
    expect(setAssistField(id, 'boost')).toBe('failed')
    expect(setAssistField(id, 'turbo')).toBe('not an option')
    on = true
    expect(setAssistField(id, 'eco')).toBe('disabled')
    stop()
  })

  it('takes only a refusal as one: other text from the widget is failed, a promise or a value done', () => {
    let said: unknown
    const stop = registerAssistField({ name: 'Note', kind: 'text', set: () => said as undefined })
    const id = field('Note').id
    said = 'x'.repeat(100)
    expect(setAssistField(id, 'a')).toBe('failed')
    said = Promise.resolve()
    expect(setAssistField(id, 'a')).toBeNull()
    said = 42
    expect(setAssistField(id, 'a')).toBeNull()
    said = 'too long'
    expect(setAssistField(id, 'a')).toBe('too long')
    stop()
  })
})

describe('assistant fields: a widget that throws', () => {
  it('leaves out a widget whose disabled throws, and shares nothing from one whose get throws, listing the rest', () => {
    page(`<label>Name <input></label>`)
    const fail = () => {
      throw new Error('widget bug')
    }
    const stops = [
      registerAssistField({ name: 'Broken', kind: 'text', disabled: fail, set: () => {} }),
      registerAssistField({ name: 'Unread', kind: 'text', shareValue: true, get: fail, set: () => {} }),
    ]
    expect(fields().map(({ id, ...f }) => f)).toEqual([{ name: 'Name', kind: 'text' }, { name: 'Unread', kind: 'text' }])
    stops.forEach(stop => stop())
  })
})

describe('assistant fields: the live list', () => {
  const settle = () => new Promise(resolve => setTimeout(resolve, ASSIST_SETTLE_MS + 50))

  it('says once when the fields change, after they settle, and not for a change that lists nothing new', async () => {
    page(`<label>Name <input id="n"></label>`)
    const changed = vi.fn()
    const stop = watchAssistFields(document, changed)
    const add = document.createElement('label')
    add.innerHTML = 'Bell <input type="checkbox">'
    document.body.append(add)
    el('#n').setAttribute('aria-label', 'Rider')
    await settle()
    expect(changed).toHaveBeenCalledTimes(1)
    // Typing into a field that keeps its value to itself changes nothing the host sees.
    el('#n').value = 'typed'
    el('#n').dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    expect(changed).toHaveBeenCalledTimes(1)
    el('#n').disabled = true
    await settle()
    expect(changed).toHaveBeenCalledTimes(2)
    const unregister = registerAssistField({ name: 'Dial', kind: 'text', set: () => {} })
    await settle()
    expect(changed).toHaveBeenCalledTimes(3)
    stop()
    unregister()
    await settle()
    expect(changed).toHaveBeenCalledTimes(3)
  })

  it('says when a shared value changes', async () => {
    page(`<label>Filter <input id="f" data-assist-value></label>`)
    const changed = vi.fn()
    const stop = watchAssistFields(document, changed)
    el('#f').value = 'gravel'
    el('#f').dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    expect(changed).toHaveBeenCalledTimes(1)
    stop()
  })
})

describe('assistant fields: bounds', () => {
  it('lists at most MAX_ASSIST_OPTIONS options, says there are more, and still sets any', () => {
    const options = Array.from({ length: MAX_ASSIST_OPTIONS + 5 }, (_, i) => `<option value="v${i}">Option ${i}</option>`).join('')
    page(`<label>Many <select id="s">${options}</select></label><label>Long <input></label>`)
    expect(field('Many').options).toHaveLength(MAX_ASSIST_OPTIONS)
    expect(field('Many').more).toBe(true)
    expect(setAssistField(field('Many').id, `v${MAX_ASSIST_OPTIONS + 2}`)).toBeNull()
    el('input').setAttribute('aria-label', `Long ${'x'.repeat(500)}\u202e`)
    expect(field(`Long ${'x'.repeat(195)}`).name).toHaveLength(200)
  })
})
