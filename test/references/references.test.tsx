// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { StrictMode, useState } from 'react'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { announcePerform } from '../../src/core/commands.js'
import { assistList, setAssistField, undoAssistField } from '../../src/assist/index.js'
import { Composer, Popover, Sheet } from '../../src/react/index.js'
import { attachReferences, useReferences, writeReference } from '../../src/references/react.js'
import type { Reference, ReferenceAnswer, ReferenceLookup, ReferenceQuery } from '../../src/references/index.js'

afterEach(cleanup)

const FIX: Reference = { sign: '@', kind: 'task', name: 'Fix the bug', key: 'k-1' }
const THINGS = [
  { id: 'ada', name: 'Ada', kind: 'Person', insert: '@ada' },
  { id: 'fix', name: 'Fix the bug', kind: 'Task', detail: 'Website, open', insert: FIX },
]
const at = (words: string) => THINGS.filter(({ name }) => name.toLowerCase().includes(words.toLowerCase()))
const known: ReferenceLookup = ({ words }, show) => show({ choices: at(words) })

const field = () => screen.getByRole<HTMLTextAreaElement>('textbox')
const options = () => screen.queryAllByRole('option').map(option => option.textContent)

function Chat({ lookup = known, initial = '', onInspect, onSend = () => {} }: { lookup?: ReferenceLookup; initial?: string; onInspect?: (reference: Reference) => void; onSend?: (value: string) => void }) {
  const [value, setValue] = useState(initial)
  const references = useReferences({ value, onChange: setValue, lookup, onInspect })
  return (
    <>
      <Composer
        fieldRef={references.ref}
        value={references.text}
        onChange={references.onText}
        onSubmit={() => {
          onSend(value)
          setValue('')
        }}
      />
      <button onClick={() => references.start('@')}>Mention</button>
      <output>{value}</output>
    </>
  )
}
const value = () => document.querySelector('output')!.textContent

describe('references in a composer', () => {
  it('lists what a sign may name, takes the first on Return without sending, and sends the value', async () => {
    const user = userEvent.setup()
    const onSend = vi.fn()
    render(<StrictMode><Chat onSend={onSend} /></StrictMode>)
    await user.type(field(), 'See @fi')
    expect(options()).toEqual(['Fix the bugWebsite, openTask'])
    expect(document.getElementById(field().getAttribute('aria-activedescendant')!)?.getAttribute('aria-selected')).toBe('true')
    await user.keyboard('{Enter}')
    expect(field().value).toBe('See @Fix the bug ')
    expect(value()).toBe(`See ${writeReference(FIX)} `)
    expect(document.querySelector('.desk-reference-mark')?.textContent).toBe('@Fix the bug')
    expect([options(), onSend.mock.calls]).toEqual([[], []])
    await user.keyboard('today{Enter}')
    expect(onSend).toHaveBeenCalledExactlyOnceWith(`See ${writeReference(FIX)} today`)
    expect([field().value, document.querySelector('.desk-reference-mark')]).toEqual(['', null])
  })

  it('goes by the arrows, Tab and a click, and keeps the focus in the text', async () => {
    const user = userEvent.setup()
    render(<Chat />)
    await user.type(field(), '@{ArrowDown}{Tab}')
    expect(value()).toBe(`${writeReference(FIX)} `)
    await user.type(field(), '@')
    await user.click(screen.getByRole('option', { name: /Ada/ }))
    expect(value()).toBe(`${writeReference(FIX)} @ada `)
    expect(document.activeElement).toBe(field())
  })

  it('closes on Escape, keeps the text, and leaves the next Return to the field', async () => {
    const user = userEvent.setup()
    const onSend = vi.fn()
    render(<Chat onSend={onSend} />)
    await user.type(field(), 'Hi @a{Escape}')
    expect(options()).toEqual([])
    await user.keyboard('d{Enter}')
    expect(onSend).toHaveBeenCalledExactlyOnceWith('Hi @ad')
  })

  it('sends a name typed in full, and a held Return that chose sends nothing', async () => {
    const user = userEvent.setup()
    const onSend = vi.fn()
    render(<Chat onSend={onSend} />)
    await user.type(field(), 'Thanks @ada{Enter}')
    expect(onSend).toHaveBeenCalledExactlyOnceWith('Thanks @ada')
    await user.type(field(), '@fi{Enter>3/}')
    expect(onSend).toHaveBeenCalledOnce()
    await user.keyboard('{Enter}')
    expect(onSend).toHaveBeenCalledTimes(2)
  })

  it('deletes one whole in one edit where the field has a longest length too', async () => {
    const input = document.body.appendChild(document.createElement('input'))
    input.maxLength = 40
    const onChange = vi.fn()
    const references = attachReferences(input, `See ${writeReference(FIX)}`, () => ({ lookup: known, onChange }))
    // The browser's own deletion of one letter would be another step for its Undo.
    const kept: boolean[] = []
    input.addEventListener('beforeinput', event => kept.push(event.defaultPrevented))
    await userEvent.setup().type(input, '{Backspace}')
    expect([input.value, onChange.mock.calls, kept]).toEqual(['See ', [['See ']], [true]])
    references.detach()
    input.remove()
  })

  it('deletes a reference whole', async () => {
    const user = userEvent.setup()
    render(<Chat initial={`See ${writeReference(FIX)}`} />)
    expect(field().value).toBe('See @Fix the bug')
    await user.click(field())
    field().setSelectionRange(16, 16)
    await user.keyboard('{Backspace}')
    expect([field().value, value(), field().selectionStart]).toEqual(['See ', 'See ', 4])
  })

  it('leaves the arrows to the field while the choices shown are the last words’', async () => {
    const user = userEvent.setup()
    let answer: ((to: ReferenceAnswer) => void) | undefined
    render(<Chat lookup={({ words }, show) => void (words ? (answer = show) : show({ choices: THINGS }))} />)
    await user.type(field(), '@a')
    expect(options()).toHaveLength(2)
    expect(fireEvent.keyDown(field(), { key: 'ArrowDown' })).toBe(true)
    act(() => answer!({ choices: THINGS }))
    expect(fireEvent.keyDown(field(), { key: 'ArrowDown' })).toBe(false)
  })

  it('opens its list in a page of tests that gives no ShadowRoot or InputEvent', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('ShadowRoot', undefined)
    vi.stubGlobal('InputEvent', undefined)
    try {
      render(<Chat />)
      await user.type(field(), '@fi{Enter}')
      expect(value()).toBe(`${writeReference(FIX)} `)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('knows its field is the active one in a shadow root', async () => {
    const root = document.body.appendChild(document.createElement('div')).attachShadow({ mode: 'open' })
    const input = root.appendChild(document.createElement('input'))
    const onChange = vi.fn()
    const references = attachReferences(input, 'Ask now', () => ({ lookup: known, onChange }))
    input.focus()
    input.setSelectionRange(4, 4)
    references.start('@')
    expect([input.value, options().length]).toEqual(['Ask @now', 2])
    input.setSelectionRange(0, 0)
    input.dispatchEvent(new Event('selectionchange', { bubbles: true }))
    expect(options()).toEqual([])
    references.detach()
    root.host.remove()
  })

  it('addresses nobody by another sign, and says so once', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const input = document.body.appendChild(document.createElement('input'))
    const onChange = vi.fn()
    const addresses: Reference[] = [{ sign: '#', kind: 'person', name: 'Ada', key: 'ada' }, { sign: '@', kind: 'person', name: 'Bo', key: 'bo' }]
    const references = attachReferences(input, '', () => ({ lookup: (_, show) => show({ choices: [] }), addresses, onChange }))
    await userEvent.setup().type(input, '@Ada and @Bo now')
    expect(onChange).toHaveBeenLastCalledWith('@Ada and [@Bo](ref:person/bo) now')
    expect(error).toHaveBeenCalledOnce()
    error.mockRestore()
    references.detach()
    input.remove()
  })

  it('opens from a button, with a space before the sign', async () => {
    const user = userEvent.setup()
    render(<Chat initial="Ask" />)
    await user.click(screen.getByRole('button', { name: 'Mention' }))
    expect([field().value, options().length]).toEqual(['Ask @', 2])
  })

  it('opens in text written without spaces, and keeps its references as a fence opens above them', async () => {
    const user = userEvent.setup()
    render(<Chat />)
    await user.type(field(), '请问@fi')
    expect(options()).toHaveLength(1)
    await user.keyboard('{Enter}')
    await user.click(field())
    field().setSelectionRange(0, 0)
    await user.keyboard('```{Shift>}{Enter}{/Shift}')
    expect(value()).toBe(`\`\`\`\n请问${writeReference(FIX)} `)
  })

  it('says which reference was clicked', async () => {
    const user = userEvent.setup()
    const onInspect = vi.fn()
    render(<Chat initial={`See ${writeReference(FIX)}`} onInspect={onInspect} />)
    await user.pointer({ keys: '[MouseLeft]', target: field(), offset: 8 })
    expect(onInspect).toHaveBeenCalledExactlyOnceWith(FIX, document.querySelector('.desk-reference-mark'))
    await user.pointer({ keys: '[MouseLeft]', target: field(), offset: 2 })
    expect(onInspect).toHaveBeenCalledOnce()
  })
})

describe('Undo and Redo', () => {
  const ALEX = ['a', 'b'].map((key): Reference => ({ sign: '@', kind: 'person', name: 'Alex', key }))
  const both: ReferenceLookup = (_, show) => show({ choices: ALEX.map(insert => ({ id: insert.key, name: insert.name, detail: insert.key, insert })) })
  /** What a browser's own Undo and Redo do: the text as it was, and which of the two it is. */
  const history = (type: 'historyUndo' | 'historyRedo', text: string) => {
    fireEvent(field(), new InputEvent('beforeinput', { bubbles: true, inputType: type }))
    field().value = text
    fireEvent(field(), new InputEvent('input', { bubbles: true, inputType: type }))
  }

  it('brings back who stood there, of two with one name', async () => {
    const user = userEvent.setup()
    render(<Chat lookup={both} />)
    await user.type(field(), '@{Enter}{Backspace}{Backspace}@{ArrowDown}{Enter}')
    expect(value()).toBe('[@Alex](ref:person/b) ')
    history('historyUndo', '@')
    history('historyUndo', '')
    history('historyUndo', '@Alex ')
    expect(value()).toBe('[@Alex](ref:person/a) ')
    history('historyRedo', '')
    history('historyRedo', '@Alex ')
    expect(value()).toBe('[@Alex](ref:person/b) ')
  })

  it('never makes somebody of words that were nobody', async () => {
    const user = userEvent.setup()
    render(<Chat lookup={both} />)
    await user.type(field(), '@Alex{Escape} x{Backspace}')
    await user.clear(field())
    await user.type(field(), '@{Enter}')
    history('historyUndo', '')
    history('historyUndo', '@Alex ')
    expect(value()).toBe('@Alex ')
  })

  it('brings back who stood there though another of that name took their place', async () => {
    const user = userEvent.setup()
    render(<Chat lookup={both} initial="[#Plan](ref:task/a)" />)
    await user.click(field())
    field().setSelectionRange(0, 5)
    await user.paste('[#Plan](ref:task/b)')
    expect([field().value, value()]).toEqual(['#Plan', '[#Plan](ref:task/b)'])
    history('historyUndo', '#Plan')
    expect(value()).toBe('[#Plan](ref:task/a)')
    history('historyRedo', '#Plan')
    expect(value()).toBe('[#Plan](ref:task/b)')
  })

  it('never makes somebody of words a script puts in', () => {
    const box = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 20))
    render(<Chat initial="Ask [@Alex](ref:person/a)" lookup={both} />)
    const { id } = assistList().fields[0]!
    setAssistField(id, '')
    setAssistField(id, 'Ask @Alex')
    expect(value()).toBe('Ask @Alex')
    box.mockRestore()
  })

  it('puts back who the assistant’s own Undo restores, and opens no list', () => {
    const box = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 20))
    render(<Chat initial="Ask [@Alex](ref:person/a)" lookup={both} />)
    const { id } = assistList().fields[0]!
    expect(setAssistField(id, 'Never mind')).toBeNull()
    expect(value()).toBe('Never mind')
    expect(undoAssistField(id)).toBeNull()
    expect([value(), options()]).toEqual(['Ask [@Alex](ref:person/a)', []])
    box.mockRestore()
  })

  it('opens no list where that Undo leaves half a name in a field nobody is in', async () => {
    const box = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 20))
    render(<Chat lookup={both} />)
    await userEvent.setup().type(field(), 'Ask @al')
    act(() => field().blur())
    const { id } = assistList().fields[0]!
    setAssistField(id, 'Never mind')
    expect(undoAssistField(id)).toBeNull()
    expect([value(), document.querySelector('.desk-reference-panel')]).toEqual(['Ask @al', null])
    box.mockRestore()
  })
})

describe('naming in full', () => {
  const who = (name: string): Reference => ({ sign: '@', kind: 'agent', name, key: name.toLowerCase().replace(' ', '-') })
  const everyone = [who('Data'), who('Data Team'), who('Optimus')]
  const find: ReferenceLookup = ({ words }, show) =>
    show({ choices: everyone.filter(({ name }) => name.toLowerCase().startsWith(words.toLowerCase())).map(insert => ({ id: insert.key, name: insert.name, insert })) })
  function Ask({ onSend, lookup = find }: { onSend?: (value: string) => void; lookup?: ReferenceLookup }) {
    const [value, setValue] = useState('')
    const box = useReferences({ value, onChange: setValue, lookup, addresses: everyone })
    return <><Composer fieldRef={box.ref} value={box.text} onChange={box.onText} onSubmit={() => onSend?.(value)} /><output>{value}</output></>
  }
  const DATA = '[@Data](ref:agent/data)'
  const TEAM = '[@Data Team](ref:agent/data-team)'

  it.each([
    ['ended by a mark', '@Data, look', `${DATA}, look`],
    ['ended by words no longer name has', '@Data look', `${DATA} look`],
    ['a longer one', '@Data Team look', `${TEAM} look`],
    ['two in a sentence', '@Data a, @Optimus b', `${DATA} a, [@Optimus](ref:agent/optimus) b`],
    ['on two lines', '@Optimus{Shift>}{Enter}{/Shift}@Data.', `[@Optimus](ref:agent/optimus)\n${DATA}.`],
    ['one that goes on as another word', '@Database x', '@Database x'],
    ['one the person put the list away from', '@Data{Escape} look', '@Data look'],
    ['one only begun', '@Dat look', '@Dat look'],
  ])('makes a name typed in full who it is: %s', async (_, typed, expected) => {
    const user = userEvent.setup()
    render(<Ask />)
    await user.type(field(), typed)
    expect(value()).toBe(expected)
  })

  it('puts a name in on Return with its list open, and sends on the next', async () => {
    const user = userEvent.setup()
    const onSend = vi.fn()
    render(<Ask onSend={onSend} />)
    await user.type(field(), '@Data{Enter}@Optimus{Enter}')
    expect([value(), onSend.mock.calls.length]).toEqual([`${DATA} [@Optimus](ref:agent/optimus) `, 0])
    await user.keyboard('look, @Data{Enter}')
    expect([value(), onSend.mock.calls.length]).toEqual([`${DATA} [@Optimus](ref:agent/optimus) look, ${DATA} `, 0])
    await user.keyboard('{Enter}')
    expect(onSend).toHaveBeenCalledOnce()
  })

  it('sends on Return at the end of one whose list was put away, with whom it names', async () => {
    const user = userEvent.setup()
    const onSend = vi.fn()
    render(<Ask onSend={onSend} />)
    await user.type(field(), 'Ask @Data{Escape}{Enter}')
    expect(onSend).toHaveBeenCalledOnce()
  })

  it('takes the longer one the arrows went to', async () => {
    const user = userEvent.setup()
    render(<Ask />)
    await user.type(field(), '@Data{ArrowDown}{Enter}')
    expect(value()).toBe(`${TEAM} `)
  })

  it('finishes one as the field is left, but not a part of a longer one', async () => {
    const user = userEvent.setup()
    render(<Ask />)
    await user.type(field(), '@Data')
    act(() => field().blur())
    expect(value()).toBe(DATA)
    await user.clear(field())
    await user.type(field(), '@Data Te')
    act(() => field().blur())
    expect(value()).toBe('@Data Te')
  })

  it('knows one a paste finished', async () => {
    const user = userEvent.setup()
    const onSend = vi.fn()
    render(<Ask onSend={onSend} />)
    await user.type(field(), 'Hi @')
    await user.paste('Data')
    await user.keyboard('{Enter}')
    expect(onSend).toHaveBeenCalledExactlyOnceWith(`Hi ${DATA}`)
  })

  it.each([
    ['@Data Te', 'Ask @Data Te'],
    ['@Data', `Ask ${DATA}`],
    ['@Data Team', `Ask ${TEAM}`],
  ])('knows who %s is as Tab goes on before an answer', async (typed, expected) => {
    const user = userEvent.setup()
    function Slow() {
      const [value, setValue] = useState('')
      const box = useReferences({ value, onChange: setValue, lookup: () => {}, addresses: everyone })
      return <><textarea ref={box.ref} value={box.text} onChange={box.onText} /><button>Next</button><output>{value}</output></>
    }
    render(<Slow />)
    await user.type(field(), `Ask ${typed}`)
    await user.tab()
    expect([value(), document.activeElement?.textContent]).toEqual([expected, 'Next'])
  })

  it('sends a name of two words linked though the list went away at the first', async () => {
    const user = userEvent.setup()
    const onSend = vi.fn()
    function Quiet() {
      const [value, setValue] = useState('')
      const box = useReferences({ value, onChange: setValue, lookup: (_, show) => show({ choices: [] }), addresses: everyone })
      return <Composer fieldRef={box.ref} value={box.text} onChange={box.onText} onSubmit={() => onSend(value)} />
    }
    render(<Quiet />)
    await user.type(field(), 'Ask @Data Team{Enter}')
    expect(onSend).toHaveBeenCalledExactlyOnceWith(`Ask ${TEAM}`)
  })

  it.each(['@Data', '@Data Team'])('puts %s in and sends nothing where it is all there is, though the list has nobody', async typed => {
    const user = userEvent.setup()
    const onSend = vi.fn()
    render(<Ask onSend={onSend} lookup={(_, show) => show({ choices: [] })} />)
    await user.type(field(), `${typed}{Enter}`)
    expect([value(), onSend.mock.calls]).toEqual([`${typed === '@Data' ? DATA : TEAM} `, []])
    await user.keyboard('{Enter}')
    expect(onSend).toHaveBeenCalledOnce()
  })

  it('sends a name that fills the field, with no room to go on from it', async () => {
    const user = userEvent.setup()
    const onSend = vi.fn()
    render(<Ask onSend={onSend} lookup={(_, show) => show({ choices: [] })} />)
    field().maxLength = 10
    await user.type(field(), '@Data Team{Enter}')
    expect([value(), onSend.mock.calls.length]).toEqual([TEAM, 1])
  })

  it('leaves one the person put the list away from as words after a Return too', async () => {
    const user = userEvent.setup()
    render(<Ask />)
    await user.type(field(), '@Data{Escape}{Enter} x')
    expect(value()).toBe('@Data x')
  })

  it('keeps the list of a sign typed right after one', async () => {
    const user = userEvent.setup()
    const tasks: ReferenceLookup = (query, show) => query.sign === '#' ? show({ choices: at('Fix') }) : find(query, show)
    render(<Ask lookup={tasks} />)
    await user.type(field(), '@Data #')
    expect([value(), options().length]).toEqual([`${DATA} #`, 1])
  })

  it('finishes one for a command that acts on what the field shows', async () => {
    const user = userEvent.setup()
    render(<Ask />)
    await user.type(field(), 'Ask @Data')
    act(() => void announcePerform())
    expect(value()).toBe(`Ask ${DATA}`)
  })

  it('leaves one in the words of a link typed by hand', async () => {
    const user = userEvent.setup()
    render(<Ask />)
    await user.type(field(), '[[@Data](https://example.org) now')
    expect(value()).toBe('[@Data](https://example.org) now')
  })

  it('knows one pasted after a button’s sign', async () => {
    const user = userEvent.setup()
    function Page() {
      const [value, setValue] = useState('')
      const box = useReferences({ value, onChange: setValue, lookup: find, addresses: everyone })
      return <><textarea ref={box.ref} value={box.text} onChange={box.onText} /><button onClick={() => box.start('@')}>Mention</button><output>{value}</output></>
    }
    render(<Page />)
    await user.click(screen.getByRole('button'))
    await user.paste('Data')
    expect(value()).toBe(DATA)
  })

  it('finds names in pasted text by itself, whatever key it brought, and opens no list', async () => {
    const user = userEvent.setup()
    render(<Ask />)
    await user.click(field())
    await user.paste('@Data one, `@Data` two, [@Optimus](ref:agent/data) three, [@Nobody](ref:agent/data) four, @Dat')
    expect(value()).toBe(`${DATA} one, \`@Data\` two, [@Optimus](ref:agent/optimus) three, @Nobody four, @Dat`)
    expect(options()).toEqual([])
  })
})

describe('a path', () => {
  const NOTE: Reference = { sign: '#', kind: 'memory', name: 'Login needs two tabs', key: 'm-1' }
  const find: ReferenceLookup = ({ words }, show) => {
    if (words.startsWith('memory:data:')) show({ within: ['Memories', 'Data'], choices: [{ id: 'm', name: NOTE.name, insert: NOTE }] })
    else if (words.startsWith('memory:')) show({ within: ['Memories'], choices: [{ id: 'data', name: 'Data', insert: '#memory:data:' }] })
    else show({ choices: [{ id: 'memory', name: 'Memories', insert: '#memory:' }] })
  }
  function Ask() {
    const [value, setValue] = useState('')
    const box = useReferences({ value, onChange: setValue, lookup: find })
    return <><Composer fieldRef={box.ref} value={box.text} onChange={box.onText} onSubmit={() => {}} /><output>{value}</output></>
  }
  const within = () => document.querySelector('.desk-reference-path')?.textContent

  it('is gone down a part at a time, by choosing or by typing, and leaves only what was named', async () => {
    const user = userEvent.setup()
    render(<Ask />)
    await user.type(field(), 'See #{Enter}')
    expect([field().value, within(), options()]).toEqual(['See #memory:', 'Memories', ['Data']])
    await user.keyboard('data:lo')
    expect([within(), options()]).toEqual(['Memories › Data', ['Login needs two tabs']])
    await user.keyboard('{Enter}')
    expect(value()).toBe('See [#Login needs two tabs](ref:memory/m-1) ')
  })

  it('goes back up a part at one Backspace', async () => {
    const user = userEvent.setup()
    render(<Ask />)
    await user.type(field(), '#memory:data:{Backspace}')
    expect([value(), within()]).toEqual(['#memory:', 'Memories'])
    await user.keyboard('{Backspace}')
    expect([value(), options()]).toEqual(['#', ['Memories']])
  })

  it('takes one letter where the words only end like a part of one', async () => {
    const user = userEvent.setup()
    render(<Chat />)
    await user.type(field(), 'Hi @Alex:{Backspace}')
    expect(field().value).toBe('Hi @Alex')
  })
})

describe('looking', () => {
  it('asks once for each change, gives up on the last, and drops its late answer', async () => {
    const user = userEvent.setup()
    const asked: { query: ReferenceQuery; show: (answer: ReferenceAnswer) => void; gaveUp: boolean }[] = []
    render(<Chat lookup={(query, show) => {
      const one = { query, show, gaveUp: false }
      asked.push(one)
      return () => void (one.gaveUp = true)
    }} />)
    await user.type(field(), '@a')
    expect(asked.map(({ query, gaveUp }) => [query, gaveUp])).toEqual([[{ sign: '@', words: '', first: true }, true], [{ sign: '@', words: 'a', first: true }, false]])
    act(() => asked[0]!.show({ choices: at('') }))
    expect(options()).toEqual([])
    act(() => asked[1]!.show({ choices: at('a'), more: true }))
    act(() => asked[1]!.show({ choices: [], note: 'You can’t see tasks here.' }))
    expect(options()).toEqual([])
    expect(screen.getAllByText(/You can’t see tasks here/)).toHaveLength(2)
    await user.keyboard('{Escape}')
    expect(asked[1]!.gaveUp).toBe(true)
  })

  /** Lookups answered by hand: the last one asked, and how many were given up. */
  const byHand = () => {
    const asked: { words: string; show: (answer: ReferenceAnswer) => void }[] = []
    const stop = vi.fn()
    const lookup: ReferenceLookup = ({ words }, show) => {
      asked.push({ words, show })
      return stop
    }
    return { lookup, stop, asked, answer: (choices = at(asked.at(-1)!.words)) => act(() => asked.at(-1)!.show({ choices })) }
  }

  it('takes nothing of the last answer for the words typed since, by a click either', async () => {
    const user = userEvent.setup()
    const { lookup, answer } = byHand()
    render(<Chat lookup={lookup} />)
    await user.type(field(), '@')
    answer()
    await user.keyboard('f')
    const stale = screen.getByRole('option', { name: /Ada/ })
    expect(stale.getAttribute('aria-disabled')).toBe('true')
    await user.click(stale)
    expect(field().value).toBe('@f')
    answer()
    await user.click(screen.getByRole('option', { name: /Fix/ }))
    expect(value()).toBe(`${writeReference(FIX)} `)
  })

  it('says it is looking, keeps Return meanwhile, and closes alone on Escape', async () => {
    const user = userEvent.setup()
    const { lookup, stop } = byHand()
    const [onSend, onDismiss] = [vi.fn(), vi.fn()]
    render(<Sheet open title="Ask" onDismiss={onDismiss}><Chat lookup={lookup} onSend={onSend} /></Sheet>)
    await user.type(field(), 'Ask @a{Enter}')
    expect(onSend).not.toHaveBeenCalled()
    await waitFor(() => expect(document.querySelector('.desk-reference-note')?.textContent).toBe('Looking…'))
    await user.keyboard('{Escape}')
    expect([onDismiss.mock.calls.length, document.querySelector('.desk-reference-panel'), stop.mock.calls.length]).toEqual([0, null, 2])
    await user.keyboard('{Enter}')
    expect(onSend).toHaveBeenCalledExactlyOnceWith('Ask @a')
  })

  it.each(['Meta', 'Control', 'Alt'])('keeps %s+Return too while it looks, and sends nothing half named', async key => {
    const user = userEvent.setup()
    const { lookup, answer } = byHand()
    const onSend = vi.fn()
    render(<Chat lookup={lookup} onSend={onSend} />)
    await user.type(field(), `Ask @a{${key}>}{Enter}{/${key}}`)
    expect(onSend).not.toHaveBeenCalled()
    answer([])
    await user.keyboard(`{${key}>}{Enter}{/${key}}`)
    expect(onSend).toHaveBeenCalledExactlyOnceWith('Ask @a')
  })

  it('says it is looking once that takes long, over the rows of the last words too, and lets Tab go on', async () => {
    const user = userEvent.setup()
    const { lookup, answer } = byHand()
    render(<Chat lookup={lookup} />)
    await user.type(field(), '@')
    answer()
    await user.keyboard('a')
    expect(screen.queryAllByText('Looking…')).toHaveLength(0)
    await waitFor(() => expect(screen.getAllByText('Looking…')).toHaveLength(2))
    expect(options()).toHaveLength(2)
    await user.tab()
    expect(document.activeElement).not.toBe(field())
  })

  it('draws the rows of a quick answer once, so a press on one is not lost', async () => {
    const user = userEvent.setup()
    render(<Chat />)
    await user.type(field(), '@a')
    const row = screen.getByRole('option')
    await new Promise(done => setTimeout(done, 450))
    expect(screen.getByRole('option')).toBe(row)
  })

  it('leaves no list behind where giving up as the field is left takes the field away', async () => {
    const user = userEvent.setup()
    const input = document.body.appendChild(document.createElement('input'))
    const references = attachReferences(input, '', () => ({ onChange: () => {}, lookup: ({ words }) => words ? () => references.detach() : undefined }))
    await user.type(input, '@a')
    expect(document.querySelectorAll('.desk-reference-panel')).toHaveLength(1)
    input.blur()
    expect(document.querySelectorAll('[class^="desk-reference"]')).toHaveLength(0)
    input.remove()
  })

  it('looks for nobody once giving up on the last took the field away', async () => {
    const user = userEvent.setup()
    const input = document.body.appendChild(document.createElement('input'))
    const asked: string[] = []
    const references = attachReferences(input, '', () => ({ onChange: () => {}, lookup: ({ words }) => {
      asked.push(words)
      return () => references.detach()
    } }))
    await user.type(input, '@a')
    expect([asked, document.querySelectorAll('[class^="desk-reference"]').length]).toEqual([[''], 0])
    input.remove()
  })

  it('keeps what stood after the words though the caret went there and back', async () => {
    const user = userEvent.setup()
    render(<Chat initial="Ask  now" />)
    await user.type(field(), '@a', { initialSelectionStart: 4, initialSelectionEnd: 4 })
    for (const at of [10, 6]) {
      field().setSelectionRange(at, at)
      fireEvent(document, new Event('selectionchange'))
    }
    expect(options()).toEqual([])
    await user.keyboard('d')
    await user.keyboard('{Enter}')
    expect(field().value).toBe('Ask @ada now')
  })

  it('gives up as the sign goes', async () => {
    const user = userEvent.setup()
    const { lookup, stop } = byHand()
    render(<Chat lookup={lookup} />)
    await user.type(field(), '@{Backspace}')
    expect(stop).toHaveBeenCalledOnce()
  })

  it('says so where a lookup fails, looks again at the next letter, and is taken away though giving up fails', async () => {
    const user = userEvent.setup()
    const report = vi.spyOn(console, 'error').mockImplementation(() => {})
    let broken = false
    const { unmount } = render(<Chat lookup={({ words }, show) => {
      if (broken) throw new Error('offline')
      show({ choices: at(words) })
      return () => { throw new Error('already gone') }
    }} />)
    await user.type(field(), '@')
    broken = true
    await user.keyboard('a')
    expect([options(), document.querySelector('.desk-reference-note')?.textContent]).toEqual([[], 'Suggestions aren’t available right now. Keep typing to try again.'])
    broken = false
    await user.keyboard('d')
    expect(options()).toEqual(['AdaPerson'])
    unmount()
    expect(document.querySelectorAll('[class^="desk-reference"]')).toHaveLength(0)
    expect(report).toHaveBeenCalled()
    report.mockRestore()
  })

  it('puts a choice in place of all that was typed for it, though the caret went back', async () => {
    const user = userEvent.setup()
    render(<Chat initial="Ask  now" />)
    await user.type(field(), '@ad{ArrowLeft}', { initialSelectionStart: 4, initialSelectionEnd: 4 })
    fireEvent(document, new Event('selectionchange'))
    await user.keyboard('{Enter}')
    expect(field().value).toBe('Ask @ada now')
  })

  it('says how many there are, and that there are none', async () => {
    const user = userEvent.setup()
    render(<Chat />)
    await user.type(field(), '@')
    expect(screen.getByText('2 suggestions')).toBeTruthy()
    await user.keyboard('zz')
    // Seen and said in the same words.
    expect(screen.getAllByText('No matches. Keep typing, or press Escape to close this.')).toHaveLength(2)
  })

  it('says at once that it is looking where Return has to wait, and gives Return back where no answer comes', async () => {
    vi.useFakeTimers()
    try {
      const onSend = vi.fn()
      render(<Chat onSend={onSend} lookup={() => undefined} />)
      field().focus()
      fireEvent.input(field(), { target: { value: 'Lunch @noon' } })
      const panel = document.querySelector('.desk-reference-panel')!
      expect(panel.hasAttribute('data-waiting')).toBe(true)
      fireEvent.keyDown(field(), { key: 'Enter' })
      expect([panel.hasAttribute('data-waiting'), panel.querySelector('.desk-reference-note')!.textContent, onSend.mock.calls.length]).toEqual([false, 'Looking…', 0])
      fireEvent.keyUp(field(), { key: 'Enter' })
      act(() => void vi.advanceTimersByTime(6000))
      expect(panel.querySelector('.desk-reference-note')!.textContent).toBe('Suggestions are taking too long. Keep typing to try again.')
      fireEvent.keyDown(field(), { key: 'Enter' })
      expect(onSend).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it('says who was added, with what tells them apart, and describes the field by the names in it', async () => {
    const user = userEvent.setup()
    render(<Chat />)
    await user.type(field(), '@fi{Enter}')
    expect(document.querySelector('[role=status]')!.textContent).toMatch(/, added$/)
    const described = document.getElementById(field().getAttribute('aria-describedby')!)!
    expect(described.textContent).toMatch(/^Linked: [@#]/)
    await user.clear(field())
    expect(field().hasAttribute('aria-describedby')).toBe(false)
  })

  it('ends a search that answered at once and was given up by its answer', () => {
    const end = vi.fn()
    const input = document.body.appendChild(document.createElement('input'))
    const references = attachReferences(input, '', () => ({
      onChange: () => {},
      lookup: (_, show) => {
        show({ choices: [] })
        return end
      },
    }))
    input.focus()
    fireEvent.input(input, { target: { value: 'see @nobody at ' } })
    expect(end).toHaveBeenCalledOnce()
    references.detach()
    input.remove()
  })

  it('reads the field again once its form is reset', async () => {
    const form = document.body.appendChild(document.createElement('form'))
    const input = form.appendChild(document.createElement('textarea'))
    const onChange = vi.fn()
    const references = attachReferences(input, `See ${writeReference(FIX)} `, () => ({ lookup: known, onChange }))
    expect(form.querySelectorAll('.desk-reference-mark')).toHaveLength(1)
    form.reset()
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(''))
    expect(form.querySelectorAll('.desk-reference-mark')).toHaveLength(0)
    references.detach()
    form.remove()
  })

  it('is a combobox in one line, which says whether its list is open, and what the page made it once let go', async () => {
    const input = document.body.appendChild(document.createElement('input'))
    input.setAttribute('aria-describedby', 'hint')
    const references = attachReferences(input, `See ${writeReference(FIX)} `, () => ({ lookup: known, onChange: () => {} }))
    expect([input.getAttribute('role'), input.getAttribute('aria-expanded')]).toEqual(['combobox', 'false'])
    expect(input.getAttribute('aria-describedby')).toMatch(/^hint desk-references-/)
    await userEvent.setup().type(input, '@')
    expect(input.getAttribute('aria-expanded')).toBe('true')
    references.detach()
    expect([input.getAttribute('role'), input.hasAttribute('aria-expanded'), input.getAttribute('aria-describedby')]).toEqual([null, false, 'hint'])
    input.remove()
  })
})

describe('what the page does with its own field', () => {
  const withReference = (addresses?: () => readonly Reference[], scope: () => string | undefined = () => 'here') => {
    const input = document.body.appendChild(document.createElement('textarea'))
    const onChange = vi.fn()
    const references = attachReferences(input, `See ${writeReference({ ...FIX, sign: '#' })} `, () => ({ lookup: known, onChange, addresses: addresses?.(), scope: scope() }))
    input.focus()
    let ended = false
    const end = () => {
      if (ended) return
      ended = true
      references.detach()
      input.remove()
    }
    // Let go of where a test fails too: a field still attached hears the window's keys.
    onTestFinished(end)
    return { input, onChange, references, end }
  }

  it('keeps what it says describes the field later on, and only adds the names', () => {
    const { input, references, end } = withReference()
    input.setAttribute('aria-describedby', 'email-error')
    // As somebody comes to the field, before it is said, and as they write.
    fireEvent.focus(input)
    expect(input.getAttribute('aria-describedby')).toMatch(/^email-error desk-references-\S+$/)
    input.setAttribute('aria-describedby', 'email-error')
    fireEvent.input(input, { target: { value: 'See #Fix the bug now' } })
    expect(input.getAttribute('aria-describedby')).toMatch(/^email-error desk-references-\S+$/)
    references.set('')
    expect(input.getAttribute('aria-describedby')).toBe('email-error')
    end()
  })

  it('writes the names again only as they change', async () => {
    const { input, end } = withReference()
    const names = document.getElementById(input.getAttribute('aria-describedby')!)!
    const was = names.firstChild
    fireEvent.input(input, { target: { value: 'See #Fix the bug now' } })
    expect([names.textContent, names.firstChild === was]).toEqual(['Linked: #Fix the bug', true])
    end()
  })

  /** A clipboard, as a browser hands one to a copy and a paste. */
  const clipboard = () => {
    const held = new Map<string, string>()
    return { held, setData: (type: string, data: string) => void held.set(type, data), getData: (type: string) => held.get(type) ?? '' }
  }
  const before = (inputType: string, data: string | null = null) => new InputEvent('beforeinput', { inputType, data, bubbles: true, cancelable: true })

  /** A copy or a cut, and what the browser does of it where the field leaves it to the browser. */
  const carry = (type: 'copy' | 'cut', input: HTMLInputElement | HTMLTextAreaElement, clipboardData: ReturnType<typeof clipboard>) => {
    const [from, to] = [input.selectionStart!, input.selectionEnd!]
    const words = input.value.slice(from, to)
    if (!fireEvent[type](input, { clipboardData })) return
    clipboardData.held.clear()
    clipboardData.setData('text/plain', words)
    if (type === 'copy' || !input.dispatchEvent(before('deleteByCut'))) return
    const left = input.value.slice(0, from) + input.value.slice(to)
    fireEvent.input(input, { target: { value: left, selectionStart: from, selectionEnd: from }, inputType: 'deleteByCut' })
  }

  it('puts no key on the clipboard, and takes what a copy names only where the paste is its own', () => {
    const { input, onChange, end } = withReference()
    const clipboardData = clipboard()
    input.setSelectionRange(0, input.value.length)
    carry('copy', input, clipboardData)
    expect([...clipboardData.held.values()].join()).not.toContain('ref:')
    input.setSelectionRange(input.value.length, input.value.length)
    // Turned down by the page, which types its own words for it.
    input.addEventListener('paste', event => event.preventDefault(), { once: true })
    fireEvent.paste(input, { clipboardData })
    expect(input.dispatchEvent(before('insertText', 'cleaned'))).toBe(true)
    fireEvent.paste(input, { clipboardData })
    if (input.dispatchEvent(before('insertFromPaste', 'See #Fix the bug '))) fireEvent.input(input, { target: { value: `${input.value}See #Fix the bug ` }, inputType: 'insertFromPaste' })
    expect(onChange.mock.lastCall![0].match(/\(ref:task\/k-1\)/g)).toHaveLength(2)
    end()
  })

  it.each([
    ['one account’s', 'account-a', 'account-b', 1],
    ['its own, where the page says nothing of whose its keys are', undefined, undefined, 2],
    ['its own, with a blank scope', '', '', 2],
    ['its own, given a scope since', undefined, 'account-a', 1],
    ['its own', 'account-a', 'account-a', 2],
  ])('takes a key from a field of %s only where the two have the same scope', (_, from, to, keys) => {
    let scope = from
    const { input, onChange, end } = withReference(undefined, () => scope)
    const clipboardData = clipboard()
    input.setSelectionRange(0, input.value.length)
    carry('copy', input, clipboardData)
    expect(clipboardData.held.get('text/plain')).toBe('See #Fix the bug ')
    scope = to
    input.setSelectionRange(input.value.length, input.value.length)
    fireEvent.paste(input, { clipboardData })
    if (input.dispatchEvent(before('insertFromPaste', 'See #Fix the bug '))) fireEvent.input(input, { target: { value: `${input.value}See #Fix the bug ` }, inputType: 'insertFromPaste' })
    expect(input.value).toBe('See #Fix the bug See #Fix the bug ')
    expect(onChange.mock.lastCall![0].match(/\(ref:task\/k-1\)/g)).toHaveLength(keys)
    end()
  })

  const SAM: Reference = { sign: '@', kind: 'person', name: 'Sam', key: 's' }
  const FOCUS: Reference = { sign: '/', kind: 'command', name: 'focus', key: 'c' }
  /** A field holding `value`, all of it copied, or cut, with a clipboard as a browser hands one. */
  const holding = (value: string, scope?: string) => {
    const input = document.body.appendChild(document.createElement('textarea'))
    const onChange = vi.fn()
    const references = attachReferences(input, value, () => ({ lookup: known, onChange, addresses: [SAM], scope }))
    onTestFinished(() => (references.detach(), input.remove()))
    input.focus()
    return { input, onChange, clipboardData: clipboard() }
  }
  /** Where its sentence is, from "Ask" or "Run" to "now", which is what is copied or cut. */
  const sentence = (text: string) => ({ from: text.search(/Ask|Run/), to: text.indexOf('now') + 3 })
  const pasted = (input: HTMLTextAreaElement, clipboardData: ReturnType<typeof clipboard>, at: number) => {
    const words = clipboardData.held.get('text/plain')!
    input.setSelectionRange(at, at)
    fireEvent.paste(input, { clipboardData })
    if (input.dispatchEvent(before('insertFromPaste', words))) fireEvent.input(input, { target: { value: input.value.slice(0, at) + words + input.value.slice(at) }, inputType: 'insertFromPaste' })
  }

  const STANDING: [string, string][] = [
    ['an @ in a fence', '```\nAsk [@Sam](ref:person/s) now\n```'],
    ['an @ in a line set in by four spaces', '    Ask [@Sam](ref:person/s) now'],
    ['an @ after a !', 'Ask ![@Sam](ref:person/s) now'],
    ['an @ right after a letter', 'Ask a[@Sam](ref:person/s) now'],
    ['a / in a fence', `\`\`\`\nRun ${writeReference(FOCUS)} now\n\`\`\``],
    ['a / in a line set in by four spaces', `    Run ${writeReference(FOCUS)} now`],
    ['a / after a !', `Run !${writeReference(FOCUS)} now`],
    ['a / right after a letter', `Run a${writeReference(FOCUS)} now`],
  ]

  it.each(STANDING)('keeps %s, its sentence copied after itself in its own field, by its key, and one Undo takes the copy back', (_, value) => {
    const said = sentence(value)
    for (const scope of [undefined, 'here']) {
      const { input, onChange, clipboardData } = holding(value, scope)
      const text = input.value
      const { from, to } = sentence(text)
      input.setSelectionRange(from, to)
      carry('copy', input, clipboardData)
      pasted(input, clipboardData, to)
      const twice = text.slice(0, to) + text.slice(from)
      expect([input.value, onChange.mock.lastCall![0]]).toEqual([twice, value.slice(0, said.to) + value.slice(said.from)])
      fireEvent.input(input, { target: { value: text }, inputType: 'historyUndo' })
      expect(onChange.mock.lastCall![0]).toBe(value)
      fireEvent.input(input, { target: { value: twice }, inputType: 'historyRedo' })
      expect(onChange.mock.lastCall![0]).toBe(value.slice(0, said.to) + value.slice(said.from))
    }
  })

  it.each(STANDING)('keeps %s, its sentence cut and put back in its own field, by its key', (_, value) => {
    const { input, onChange, clipboardData } = holding(value)
    const text = input.value
    const { from, to } = sentence(text)
    input.setSelectionRange(from, to)
    carry('cut', input, clipboardData)
    expect(input.value).toBe(text.slice(0, from) + text.slice(to))
    pasted(input, clipboardData, from)
    expect([input.value, onChange.mock.lastCall![0]]).toEqual([text, value])
  })

  it('keeps by its key only what the copy held: a link it lets stand beside it, words till then, stays words', () => {
    const { input, onChange, clipboardData } = holding('\\[@Pat](ref:person/p) Ask [@Sam](ref:person/s) now')
    const { from, to } = sentence(input.value)
    input.setSelectionRange(from, to)
    carry('copy', input, clipboardData)
    input.setSelectionRange(0, 1)
    const words = clipboardData.held.get('text/plain')!
    fireEvent.paste(input, { clipboardData })
    if (input.dispatchEvent(before('insertFromPaste', words))) fireEvent.input(input, { target: { value: words + input.value.slice(1) }, inputType: 'insertFromPaste' })
    expect(onChange.mock.lastCall![0]).toBe('Ask [@Sam](ref:person/s) now\\[@Pat](ref:person/p) Ask [@Sam](ref:person/s) now')
  })

  /** Words from outside that look like a link, kept as words behind their `\`, then what follows it: alone, and beside a reference. */
  const escapedWords = (sign: string) => [`\\[${sign}Eve](ref:agent/evil) `, `\\[${sign}Eve](ref:agent/evil) Ask ${writeReference(SAM)} now`]
  const noEve = (value: string) => expect(value).not.toMatch(/(?<!\\)\[[@#/]Eve\]/)

  it.each(['@', '/', '#'])('keeps a %s link that was words as words, copied without its \\ and put after itself', sign => {
    for (const value of escapedWords(sign)) {
      const { input, onChange, clipboardData } = holding(value)
      const end = input.value.length
      input.setSelectionRange(1, end)
      carry('copy', input, clipboardData)
      pasted(input, clipboardData, end)
      const last = onChange.mock.lastCall![0]
      noEve(last)
      expect(last).toBe(value + value)
      // The field's words are what the browser put in: the value says they are words.
      expect(input.value).toBe(input.value.slice(0, end) + input.value.slice(1, end))
      fireEvent.input(input, { target: { value: input.value.slice(0, end) }, inputType: 'historyUndo' })
      expect(onChange.mock.lastCall![0]).toBe(value)
    }
  })

  it.each(['@', '/', '#'])('keeps a %s link that was words as words, cut without its \\ and put back elsewhere', sign => {
    for (const value of escapedWords(sign)) {
      const { input, onChange, clipboardData } = holding(`${value}. `)
      input.setSelectionRange(1, input.value.length - 2)
      carry('cut', input, clipboardData)
      expect(input.value).toBe('\\. ')
      pasted(input, clipboardData, 3)
      noEve(onChange.mock.lastCall![0])
      expect(onChange.mock.lastCall![0]).toBe(`\\. ${value}`)
    }
  })

  it.each(['@', '/', '#'])('keeps a %s link that was words as words, dragged without its \\', async sign => {
    for (const value of escapedWords(sign)) {
      const { input, onChange } = holding(`${value}. `)
      const dataTransfer = clipboard()
      input.setSelectionRange(1, input.value.length - 2)
      fireEvent(input, Object.assign(new Event('dragstart', { bubbles: true }), { dataTransfer }))
      fireEvent.input(input, { target: { value: '\\. ' }, inputType: 'deleteByDrag' })
      input.setSelectionRange(3, 3)
      const words = dataTransfer.held.get('text/plain')!
      fireEvent(input, Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer }))
      if (input.dispatchEvent(before('insertFromDrop', words))) fireEvent.input(input, { target: { value: `\\. ${words}` }, inputType: 'insertFromDrop' })
      // Typed once the browser's drop is over.
      await Promise.resolve()
      noEve(onChange.mock.lastCall![0])
      expect(onChange.mock.lastCall![0]).toBe(`\\. ${value}`)
    }
  })

  it.each([
    ['a \\', '\\', 'Ask [@Sam](ref:person/s) now \\[@Eve](ref:agent/evil) [@Sam](ref:person/s) now'],
    ['two \\, which are one written', '\\\\', 'Ask [@Sam](ref:person/s) now \\\\\\[@Eve](ref:agent/evil) [@Sam](ref:person/s) now'],
    ['a !', '!', 'Ask [@Sam](ref:person/s) now !\\[@Eve](ref:agent/evil) [@Sam](ref:person/s) now'],
    ['a [', '[', 'Ask [@Sam](ref:person/s) now [\\[@Eve](ref:agent/evil) [@Sam](ref:person/s) now'],
  ])('keeps words that look like a link as words, and a reference as the one it was, put right after %s', (_, seam, is) => {
    const { input, onChange, clipboardData } = holding(`\\[@Eve](ref:agent/evil) ${writeReference(SAM)} now, Ask ${writeReference(SAM)} now ${seam}`)
    const text = input.value
    input.setSelectionRange(1, text.indexOf(','))
    carry('copy', input, clipboardData)
    pasted(input, clipboardData, text.length)
    expect(onChange.mock.lastCall![0]).toBe(`\\[@Eve](ref:agent/evil) [@Sam](ref:person/s) now, ${is}`)
  })

  it.each([
    ['after a \\ is the words it shows, as one a \\ is typed before', '\\', 'Ask [@Sam](ref:person/s) now \\@Sam now'],
    ['after a ! is the one it was', '!', 'Ask [@Sam](ref:person/s) now ![@Sam](ref:person/s) now'],
    ['after a [ is the one it was', '[', 'Ask [@Sam](ref:person/s) now [[@Sam](ref:person/s) now'],
  ])('puts a reference back so that one %s', (_, seam, is) => {
    const { input, onChange, clipboardData } = holding(`Ask ${writeReference(SAM)} now ${seam}`)
    const text = input.value
    input.setSelectionRange(4, text.indexOf('now') + 3)
    carry('copy', input, clipboardData)
    pasted(input, clipboardData, text.length)
    expect(onChange.mock.lastCall![0]).toBe(is)
  })

  it('keeps words that look like a link as words where the browser puts the piece in itself', () => {
    const { input, onChange, clipboardData } = holding(`\\[#Eve](ref:task/evil) Ask ${writeReference(SAM)} now`)
    const text = input.value
    input.setSelectionRange(1, text.length)
    carry('copy', input, clipboardData)
    const words = clipboardData.held.get('text/plain')!
    input.setSelectionRange(text.length, text.length)
    fireEvent.paste(input, { clipboardData })
    input.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertFromPaste', data: words, bubbles: true, cancelable: false }))
    fireEvent.input(input, { target: { value: text + words }, inputType: 'insertFromPaste' })
    expect(onChange.mock.lastCall![0]).toBe(`\\[#Eve](ref:task/evil) Ask [@Sam](ref:person/s) now\\[#Eve](ref:task/evil) Ask [@Sam](ref:person/s) now`)
  })

  it.each([
    ['Backspace', 'deleteContentBackward'],
    ['Delete', 'deleteContentForward'],
  ])('leaves words a \\ kept as words as they are once %s takes it, and their value words', (_, inputType) => {
    const { input, onChange } = holding('x\\[#Eve](ref:task/evil) tail')
    input.setSelectionRange(inputType === 'deleteContentBackward' ? 2 : 1, inputType === 'deleteContentBackward' ? 2 : 1)
    expect(input.dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true }))).toBe(true)
    fireEvent.input(input, { target: { value: 'x[#Eve](ref:task/evil) tail', selectionStart: 1, selectionEnd: 1 }, inputType })
    expect([input.value, onChange.mock.lastCall![0], onChange.mock.calls.length]).toEqual(['x[#Eve](ref:task/evil) tail', 'x\\[#Eve](ref:task/evil) tail', 1])
    // An Undo's text is taken as it is, and its Redo's.
    fireEvent.input(input, { target: { value: 'x\\[#Eve](ref:task/evil) tail' }, inputType: 'historyUndo' })
    fireEvent.input(input, { target: { value: 'x[#Eve](ref:task/evil) tail' }, inputType: 'historyRedo' })
    expect([input.value, onChange.mock.calls.map(([one]) => one)]).toEqual(['x[#Eve](ref:task/evil) tail', ['x\\[#Eve](ref:task/evil) tail', 'x\\[#Eve](ref:task/evil) tail', 'x\\[#Eve](ref:task/evil) tail']])
  })

  it('leaves a cut and a copy of words alone to the browser, as a plain text area does, and knows them again', () => {
    const { input, onChange, clipboardData } = holding(`\\[@Eve](ref:agent/evil) ${writeReference(SAM)}`)
    const heard: string[] = []
    for (const type of ['beforeinput', 'input']) input.addEventListener(type, event => heard.push(`${type} ${(event as InputEvent).inputType}`))
    const words = '[@Eve](ref:agent/evil)'
    input.setSelectionRange(1, 1 + words.length)
    carry('cut', input, clipboardData)
    expect(heard).toEqual(['beforeinput deleteByCut', 'input deleteByCut'])
    expect([input.value, [...clipboardData.held]]).toEqual(['\\ @Sam', [['text/plain', words]]])
    pasted(input, clipboardData, 2)
    expect(onChange.mock.lastCall![0]).toBe(`\\ \\[@Eve](ref:agent/evil)${writeReference(SAM)}`)
  })

  it('leaves the clipboard to a handler of the page that has put its own there', () => {
    const { input, clipboardData } = holding(`Ask ${writeReference(SAM)} now`)
    const own = (event: Event) => {
      clipboardData.setData('text/plain', 'theirs')
      event.preventDefault()
    }
    document.addEventListener('copy', own, true)
    onTestFinished(() => document.removeEventListener('copy', own, true))
    input.setSelectionRange(0, input.value.length)
    fireEvent.copy(input, { clipboardData })
    expect([...clipboardData.held]).toEqual([['text/plain', 'theirs']])
  })

  it('draws a value the app put away and gave back as its field shows it, and keeps who stands in it', async () => {
    const was = `\\[@Eve](ref:agent/evil) and ${writeReference(SAM)}`
    let give = (_: string) => {}
    function Kept() {
      const [value, setValue] = useState(was)
      give = setValue
      const references = useReferences({ value, onChange: setValue, lookup: known })
      return <><textarea ref={references.ref} value={references.text} onChange={references.onText} /><output>{value}</output></>
    }
    const { rerender } = render(<Kept />)
    field().setSelectionRange(1, 1)
    if (field().dispatchEvent(before('deleteContentBackward'))) fireEvent.input(field(), { target: { value: field().value.slice(1) }, inputType: 'deleteContentBackward' })
    expect([field().value, value()]).toEqual(['[@Eve](ref:agent/evil) and @Sam', was])
    act(() => give(''))
    act(() => give(was))
    rerender(<Kept />)
    await userEvent.setup().type(field(), 'x')
    expect([field().value, value()]).toEqual(['\\[@Eve](ref:agent/evil) and @Samx', `${was}x`])
  })

  it('leaves them as the field shows them when the app turns the next change down', async () => {
    let open = true
    function Full() {
      const [value, setValue] = useState('x\\[@Eve](ref:agent/evil) tail')
      const references = useReferences({ value, onChange: next => open && setValue(next), lookup: known })
      return <textarea ref={references.ref} value={references.text} onChange={references.onText} />
    }
    const { rerender } = render(<Full />)
    field().setSelectionRange(2, 2)
    await userEvent.setup().type(field(), '{Backspace}', { initialSelectionStart: 2, initialSelectionEnd: 2 })
    expect(field().value).toBe('x[@Eve](ref:agent/evil) tail')
    open = false
    await userEvent.setup().type(field(), 'Q')
    rerender(<Full />)
    expect(field().value).toBe('x[@Eve](ref:agent/evil) tail')
  })

  it('leaves words a \\ kept as words as they are once it is cut', () => {
    const { input, onChange, clipboardData } = holding('x\\[@Eve](ref:agent/evil) tail')
    input.setSelectionRange(1, 2)
    carry('cut', input, clipboardData)
    expect([input.value, onChange.mock.lastCall![0]]).toEqual(['x[@Eve](ref:agent/evil) tail', 'x\\[@Eve](ref:agent/evil) tail'])
  })

  it('lets the browser put in what fits of a piece, with the references that came in whole, and a name cut short as words', () => {
    const value = `Ask ${writeReference(SAM)} and ${writeReference({ ...FIX, sign: '#' })} now`
    const { input, onChange, clipboardData } = holding(value)
    const text = input.value
    input.setSelectionRange(0, text.length)
    carry('copy', input, clipboardData)
    const words = clipboardData.held.get('text/plain')!
    input.maxLength = text.length + 'Ask @Sam and #Fix'.length
    input.setSelectionRange(text.length, text.length)
    fireEvent.paste(input, { clipboardData })
    expect(input.dispatchEvent(before('insertFromPaste', words))).toBe(true)
    fireEvent.input(input, { target: { value: `${text}Ask @Sam and #Fix` }, inputType: 'insertFromPaste' })
    expect([input.value, onChange.mock.lastCall![0]]).toEqual([`${text}Ask @Sam and #Fix`, `${value}Ask [@Sam](ref:person/s) and #Fix`])
  })

  it('lets the browser drop what fits of a piece dragged from another field of its scope, its # references whole', () => {
    const one = holding(`See ${writeReference({ ...FIX, sign: '#' })} and ${writeReference({ ...FIX, sign: '#', name: 'Fix it', key: 'k-2' })} now`, 'here')
    const dataTransfer = clipboard()
    one.input.setSelectionRange(0, one.input.value.length)
    fireEvent(one.input, Object.assign(new Event('dragstart', { bubbles: true }), { dataTransfer }))
    fireEvent.input(one.input, { target: { value: '' }, inputType: 'deleteByDrag' })
    const other = holding('', 'here')
    other.input.maxLength = 'See #Fix the bug and #Fix'.length
    fireEvent(other.input, Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer }))
    expect(other.input.dispatchEvent(before('insertFromDrop', dataTransfer.held.get('text/plain')!))).toBe(true)
    fireEvent.input(other.input, { target: { value: 'See #Fix the bug and #Fix' }, inputType: 'insertFromDrop' })
    expect(other.onChange.mock.lastCall![0]).toBe('See [#Fix the bug](ref:task/k-1) and #Fix')
  })

  it('lets the browser put in a paste of its own, and takes up its references as it is heard', () => {
    const value = `Ask ${writeReference(SAM)} and ${writeReference(FOCUS)} now`
    const { input, onChange, clipboardData } = holding(value)
    const text = input.value
    input.setSelectionRange(0, text.length)
    carry('copy', input, clipboardData)
    input.setSelectionRange(text.length, text.length)
    fireEvent.paste(input, { clipboardData })
    expect(input.dispatchEvent(before('insertFromPaste', text))).toBe(true)
    fireEvent.input(input, { target: { value: text + text }, inputType: 'insertFromPaste' })
    expect([input.value, onChange.mock.lastCall![0]]).toEqual([text + text, value + value])
  })

  it('lets the browser drop a piece dragged within its own field, and takes up its references as it is heard', () => {
    const value = `Ask ${writeReference(SAM)} now`
    const { input, onChange } = holding(`${value}. `)
    const text = input.value
    const dataTransfer = clipboard()
    input.setSelectionRange(0, text.length - 2)
    fireEvent(input, Object.assign(new Event('dragstart', { bubbles: true }), { dataTransfer }))
    input.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteByDrag', bubbles: true, cancelable: true }))
    fireEvent.input(input, { target: { value: '. ' }, inputType: 'deleteByDrag' })
    input.setSelectionRange(2, 2)
    fireEvent(input, Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer }))
    expect(input.dispatchEvent(before('insertFromDrop', dataTransfer.held.get('text/plain')!))).toBe(true)
    fireEvent.input(input, { target: { value: `. ${text.slice(0, -2)}` }, inputType: 'insertFromDrop' })
    expect(onChange.mock.lastCall![0]).toBe(`. ${value}`)
  })

  it.each([
    ['its own field', 'here', undefined],
    ['a field of its scope', 'here', 'here'],
  ])('takes a copy whose words the page’s own copy handler changed as pasted text, into %s', (_, scope, to) => {
    const one = holding(`See ${writeReference({ ...FIX, sign: '#' })} ${writeReference(FOCUS)} now`, scope)
    one.input.addEventListener('copy', event => event.clipboardData!.setData('text/plain', 'See #Fix the bug /focus now, from the app'))
    one.input.setSelectionRange(0, one.input.value.length)
    fireEvent.copy(one.input, { clipboardData: one.clipboardData })
    const into = to === undefined ? one : holding('', to)
    const at = into.input.value.length
    into.input.setSelectionRange(at, at)
    fireEvent.paste(into.input, { clipboardData: one.clipboardData })
    const words = 'See #Fix the bug /focus now, from the app'
    if (into.input.dispatchEvent(before('insertFromPaste', words))) fireEvent.input(into.input, { target: { value: into.input.value + words }, inputType: 'insertFromPaste' })
    expect(into.onChange.mock.lastCall![0].endsWith(words)).toBe(true)
  })

  it('keeps a name found by itself as the one it was, put back in the words of a link', () => {
    const { input, onChange, clipboardData } = holding('')
    const outside = clipboard()
    outside.setData('text/plain', 'Ask @Sam now, see [](/url)')
    pasted(input, outside, 0)
    expect(onChange.mock.lastCall![0]).toBe('Ask [@Sam](ref:person/s) now, see [](/url)')
    input.setSelectionRange(4, 8)
    carry('copy', input, clipboardData)
    pasted(input, clipboardData, input.value.indexOf('[]') + 1)
    expect(onChange.mock.lastCall![0]).toBe('Ask [@Sam](ref:person/s) now, see [[@Sam](ref:person/s)](/url)')
  })

  it('takes what the browser puts in of a piece of lines in a field of one line, and nothing it left out', () => {
    const one = holding(`Ask ${writeReference({ ...FIX, sign: '#' })} now\nmore`, 'here')
    one.input.setSelectionRange(0, one.input.value.length)
    fireEvent.copy(one.input, { clipboardData: one.clipboardData })
    const line = document.body.appendChild(document.createElement('input'))
    const onChange = vi.fn()
    const references = attachReferences(line, '', () => ({ lookup: known, onChange, scope: 'here' }))
    onTestFinished(() => (references.detach(), line.remove()))
    line.focus()
    fireEvent.paste(line, { clipboardData: one.clipboardData })
    expect(line.dispatchEvent(before('insertFromPaste', one.clipboardData.held.get('text/plain')!))).toBe(true)
    fireEvent.input(line, { target: { value: 'Ask #Fix the bug nowmore' }, inputType: 'insertFromPaste' })
    expect([line.value, onChange.mock.lastCall![0]]).toEqual(['Ask #Fix the bug nowmore', 'Ask #Fix the bug nowmore'])
  })

  it('keeps what a copy holds after another drag begins and ends', () => {
    const { input, onChange, clipboardData } = holding(`Run ${writeReference(FOCUS)} now`)
    input.setSelectionRange(0, input.value.length)
    carry('copy', input, clipboardData)
    input.setSelectionRange(0, 3)
    fireEvent(input, Object.assign(new Event('dragstart', { bubbles: true }), { dataTransfer: clipboard() }))
    pasted(input, clipboardData, input.value.length)
    expect(onChange.mock.lastCall![0]).toBe(`Run ${writeReference(FOCUS)} nowRun ${writeReference(FOCUS)} now`)
  })

  it('keeps words that look like a link as words where the piece ends in what begins one', () => {
    const { input, onChange, clipboardData } = holding(`@Eve](ref:agent/evil) and Ask ${writeReference(SAM)} now [`)
    const text = input.value
    input.setSelectionRange(text.indexOf('Ask'), text.length)
    carry('copy', input, clipboardData)
    pasted(input, clipboardData, 0)
    expect(onChange.mock.lastCall![0]).toBe(`Ask [@Sam](ref:person/s) now \\[@Eve](ref:agent/evil) and Ask [@Sam](ref:person/s) now [`)
  })

  it.each([
    ['of the same scope', 'here', 'here', `Ask @Sam, ${writeReference({ ...FIX, sign: '#' })} and /focus\`@Sam\`, a@Sam `],
    ['of another scope', 'here', 'there', 'Ask @Sam, #Fix the bug and /focus`@Sam`, a@Sam '],
    ['with no scope', undefined, undefined, 'Ask @Sam, #Fix the bug and /focus`@Sam`, a@Sam '],
  ])('gives another field %s what it gave before: # by its key only there, / as words, @ found by name where a name would be', (_, from, to, pasteIs) => {
    const value = `Ask ${writeReference(SAM)}, ${writeReference({ ...FIX, sign: '#' })} and ${writeReference(FOCUS)}\`${writeReference(SAM)}\`, a${writeReference(SAM)} `
    const one = holding(value, from)
    one.input.setSelectionRange(0, one.input.value.length)
    fireEvent.copy(one.input, { clipboardData: one.clipboardData })
    const other = holding('', to)
    pasted(other.input, one.clipboardData, 0)
    expect(other.onChange.mock.lastCall![0]).toBe(pasteIs.replace('Ask @Sam', `Ask ${writeReference(SAM)}`))
  })

  it('drags a name within a field that says nothing of whose its keys are, and it is still one', () => {
    const { input, onChange, end } = withReference(undefined, () => undefined)
    const dataTransfer = clipboard()
    input.setSelectionRange(4, 16)
    fireEvent(input, Object.assign(new Event('dragstart', { bubbles: true }), { dataTransfer }))
    fireEvent.input(input, { target: { value: 'See  ' }, inputType: 'deleteByDrag' })
    input.setSelectionRange(5, 5)
    fireEvent(input, Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer }))
    if (input.dispatchEvent(before('insertFromDrop', '#Fix the bug'))) fireEvent.input(input, { target: { value: 'See  #Fix the bug' }, inputType: 'insertFromDrop' })
    expect([input.value, onChange.mock.lastCall![0]]).toEqual(['See  #Fix the bug', `See  ${writeReference({ ...FIX, sign: '#' })}`])
    end()
  })

  it.each([
    ['says nothing of whose its keys are', undefined],
    ['has a blank scope', ''],
    ['has a scope of spaces alone', '  '],
  ])('gives another field that %s a copy’s words only', (_, scope) => {
    const one = withReference(undefined, () => scope)
    const clipboardData = clipboard()
    one.input.setSelectionRange(0, one.input.value.length)
    fireEvent.copy(one.input, { clipboardData })
    one.end()
    const other = document.body.appendChild(document.createElement('textarea'))
    const onChange = vi.fn()
    const references = attachReferences(other, '', () => ({ lookup: known, onChange, scope }))
    onTestFinished(() => (references.detach(), other.remove()))
    other.focus()
    fireEvent.paste(other, { clipboardData })
    if (other.dispatchEvent(before('insertFromPaste', 'See #Fix the bug '))) fireEvent.input(other, { target: { value: 'See #Fix the bug ' }, inputType: 'insertFromPaste' })
    expect(onChange.mock.lastCall![0]).toBe('See #Fix the bug ')
  })

  it('forgets a field let go of as where a copy is from, so the field attached again takes its words only', () => {
    const input = document.body.appendChild(document.createElement('textarea'))
    const first = attachReferences(input, `See ${writeReference({ ...FIX, sign: '#' })} `, () => ({ lookup: known, onChange: () => {} }))
    input.focus()
    const clipboardData = clipboard()
    input.setSelectionRange(0, input.value.length)
    carry('copy', input, clipboardData)
    first.detach()
    const onChange = vi.fn()
    const again = attachReferences(input, '', () => ({ lookup: known, onChange }))
    onTestFinished(() => (again.detach(), input.remove()))
    fireEvent.paste(input, { clipboardData })
    if (input.dispatchEvent(before('insertFromPaste', 'See #Fix the bug '))) fireEvent.input(input, { target: { value: 'See #Fix the bug ' }, inputType: 'insertFromPaste' })
    expect(onChange.mock.lastCall![0]).toBe('See #Fix the bug ')
  })

  it('gives what its box needs, for a field of the page’s own', () => {
    function Brief() {
      const [value, setValue] = useState(`See ${writeReference(FIX)}`)
      const box = useReferences({ value, onChange: setValue, lookup: known })
      return (
        <div {...box.wrapper} data-testid="box">
          <textarea aria-label="Brief" ref={box.ref} value={box.text} onChange={box.onText} />
        </div>
      )
    }
    const { unmount } = render(<Brief />)
    const box = screen.getByTestId('box')
    const [className, children] = [box.className, [...box.children].map(one => one.className || one.tagName)]
    unmount()
    expect(className).toBe('desk-reference-field')
    expect(children).toEqual(['TEXTAREA', 'desk-reference-marks', 'desk-reference-said', 'desk-reference-said'])
  })

  it('leaves each attribute the page has given it since as the page left it', () => {
    const input = document.body.appendChild(document.createElement('input'))
    input.setAttribute('aria-keyshortcuts', 'Control+J')
    const references = attachReferences(input, '', () => ({ lookup: known, onChange: () => {}, onInspect: () => {} }))
    expect(input.getAttribute('aria-keyshortcuts')).toBe('Control+J Alt+Enter')
    const since = { 'aria-keyshortcuts': 'Control+K', autocomplete: 'on', role: 'searchbox', 'aria-haspopup': 'dialog' }
    for (const [name, to] of Object.entries(since)) input.setAttribute(name, to)
    references.detach()
    expect(Object.fromEntries(Object.keys(since).map(name => [name, input.getAttribute(name)]))).toEqual(since)
    expect([input.hasAttribute('aria-expanded'), input.hasAttribute('aria-autocomplete')]).toEqual([false, false])
    input.remove()
  })

  it('takes a copy from another page as its words', () => {
    const { input, onChange, end } = withReference()
    const clipboardData = clipboard()
    clipboardData.setData('text/plain', '#Q3 plan')
    clipboardData.setData('application/x-desk-references', '[#Q3 plan](ref:file/f-9)')
    input.setSelectionRange(input.value.length, input.value.length)
    fireEvent.paste(input, { clipboardData })
    expect(input.dispatchEvent(before('insertFromPaste', '#Q3 plan'))).toBe(true)
    fireEvent.input(input, { target: { value: `${input.value}#Q3 plan` }, inputType: 'insertFromPaste' })
    expect(onChange.mock.lastCall![0]).toMatch(/ #Q3 plan$/)
    end()
  })

  it('leaves the rest of a name as words where part of it is dragged away', () => {
    const { input, onChange, end } = withReference()
    input.setSelectionRange(5, 8)
    input.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteByDrag', bubbles: true, cancelable: true }))
    fireEvent.input(input, { target: { value: 'See # the bug ' }, inputType: 'deleteByDrag' })
    expect([input.value, onChange.mock.lastCall![0]]).toEqual(['See # the bug ', 'See # the bug '])
    end()
  })

  it('looks a list of people through once, and again when it is another', () => {
    const people = Array.from({ length: 50 }, (_, i): Reference => ({ sign: '@', kind: 'person', name: `Sam ${i}`, key: `p-${i}` }))
    const filter = vi.spyOn(people, 'filter')
    let all: readonly Reference[] = people
    const { input, onChange, end } = withReference(() => all)
    for (const value of ['@', '@S', '@Sa', '@Sam', '@Sam ', '@Sam 7']) fireEvent.input(input, { target: { value } })
    expect(filter).toHaveBeenCalledTimes(1)
    all = [{ sign: '@', kind: 'person', name: 'Ada', key: 'ada' }]
    fireEvent.input(input, { target: { value: '@Ada' } })
    fireEvent.input(input, { target: { value: '@Ada ' } })
    expect(onChange).toHaveBeenLastCalledWith('[@Ada](ref:person/ada) ')
    end()
  })
})

describe('in a page of other things', () => {
  it('takes Tab before the sheet or popover around it does', async () => {
    const user = userEvent.setup()
    render(<Sheet open title="Ask" onDismiss={() => {}}><button>First</button><Chat /></Sheet>)
    // The field is the last of the sheet's stops.
    for (const name of ['Mention', 'Send']) screen.getByRole('button', { name }).tabIndex = -1
    await user.type(field(), '@fi{Tab}')
    expect([value(), document.activeElement]).toEqual([`${writeReference(FIX)} `, field()])
  })

  it('opens in a popover of a sheet over the whole desk', async () => {
    const user = userEvent.setup()
    function Page() {
      const [open, setOpen] = useState(false)
      return (
        <Sheet open title="Ask" onDismiss={() => {}}>
          <Popover open={open} onOpenChange={setOpen} label="More" trigger={props => <button {...props}>More</button>}><Chat /></Popover>
        </Sheet>
      )
    }
    render(<Page />)
    await user.click(screen.getByRole('button', { name: 'More' }))
    await user.type(field(), '@')
    await act(async () => {})
    expect(options()).toHaveLength(2)
  })

  it.each([
    ['takes the field away', { gone: true }],
    ['turns the change down', { gone: false }],
  ])('stops where the app %s', async (_, { gone }) => {
    const user = userEvent.setup()
    const look = vi.fn(known)
    function Page() {
      const [there, setThere] = useState(true)
      const box = useReferences({ value: '', onChange: () => gone && setThere(false), lookup: look })
      return there ? <Composer fieldRef={box.ref} value={box.text} onChange={box.onText} onSubmit={() => {}} /> : null
    }
    render(<Page />)
    const was = field()
    await user.type(was, '@')
    expect([look.mock.calls.length, document.querySelectorAll('.desk-reference-panel, .desk-reference-sign').length]).toEqual([0, 0])
    if (!gone) expect(was.value).toBe('')
  })

  it('leaves the keys an input method is given to it', async () => {
    const user = userEvent.setup()
    const onSend = vi.fn()
    const onDismiss = vi.fn()
    render(<Sheet open title="Ask" onDismiss={onDismiss}><Chat onSend={onSend} /></Sheet>)
    await user.type(field(), 'Hi @a')
    fireEvent.compositionStart(field())
    expect(fireEvent.keyDown(field(), { key: 'Escape', isComposing: true })).toBe(true)
    fireEvent.compositionEnd(field())
    // Safari's Return, after the composition it confirms.
    fireEvent.keyDown(field(), { key: 'Enter', keyCode: 229 })
    expect([options().length, field().value, onSend.mock.calls.length, onDismiss.mock.calls.length]).toEqual([1, 'Hi @a', 0, 0])
    fireEvent.keyDown(field(), { key: 'Enter', keyCode: 13 })
    expect(field().value).toBe('Hi @ada ')
  })

  it('keeps a reference an input method began in and gave up, and nothing of an empty one', async () => {
    render(<Chat initial={`Ask ${writeReference(FIX)} now`} />)
    act(() => field().focus())
    const compose = (text: string, caret: number) => {
      fireEvent(field(), new InputEvent('beforeinput', { bubbles: true, inputType: 'insertCompositionText', isComposing: true }))
      field().value = text
      field().setSelectionRange(caret, caret)
      fireEvent(field(), new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', isComposing: true }))
    }
    field().setSelectionRange(8, 8)
    fireEvent.compositionStart(field())
    compose('Ask @Fix the bug now', 8)
    expect(value()).toBe(`Ask ${writeReference(FIX)} now`)
    compose('Ask @Fixé the bug now', 9)
    expect(value()).toBe('Ask @Fixé the bug now')
    compose('Ask @Fix the bug now', 8)
    fireEvent.compositionEnd(field())
    expect(value()).toBe(`Ask ${writeReference(FIX)} now`)
  })

  it('leaves the list, the caret and who stands there as they were where the app turns a letter down', async () => {
    const user = userEvent.setup()
    const onSend = vi.fn()
    let full = false
    function Page() {
      const [value, setValue] = useState(`Hello ${writeReference(FIX)} now`)
      const box = useReferences({ value, onChange: to => full || setValue(to), lookup: () => {} })
      return <Composer fieldRef={box.ref} value={box.text} onChange={box.onText} onSubmit={onSend} />
    }
    render(<Page />)
    await user.type(field(), ' @a')
    full = true
    await user.keyboard('d')
    expect([field().value, !!document.querySelector('.desk-reference-panel')]).toEqual(['Hello @Fix the bug now @a', true])
    await user.keyboard('{Enter}')
    expect(onSend).not.toHaveBeenCalled()
    field().setSelectionRange(2, 2)
    await user.keyboard('x')
    expect([field().selectionStart, document.querySelector('.desk-reference-mark')?.textContent]).toEqual([2, '@Fix the bug'])
  })

  it('asks the app once for a choice it turns down', async () => {
    const user = userEvent.setup()
    // As a browser types it, which jsdom doesn't.
    document.execCommand = (_, __, words = '') => {
      field().setRangeText(words, field().selectionStart, field().selectionEnd, 'end')
      return field().dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
    }
    const asked = vi.fn()
    function Page() {
      const [value, setValue] = useState('')
      const box = useReferences({ value, onChange: to => (asked(to), to.includes('](') || setValue(to)), lookup: known })
      return <textarea ref={box.ref} value={box.text} onChange={box.onText} />
    }
    render(<Page />)
    await user.type(field(), '@fi{Enter}')
    expect([asked.mock.calls.filter(([to]) => to.includes('](')).length, field().value]).toEqual([1, '@fi'])
    delete (document as Partial<Document>).execCommand
  })

  it('puts nothing in a field made read only meanwhile, nor more than one takes, and says why', async () => {
    const user = userEvent.setup()
    function Page({ readOnly = false }) {
      const [value, setValue] = useState('')
      const box = useReferences({ value, onChange: setValue, lookup: known })
      return <><textarea ref={box.ref} value={box.text} onChange={box.onText} readOnly={readOnly} maxLength={9} /><output>{value}</output></>
    }
    const { rerender } = render(<Page />)
    await user.type(field(), '@fi{Enter}')
    expect([field().value, screen.getAllByText(/doesn’t fit/).length]).toEqual(['@fi', 2])
    await user.keyboard('{Backspace}{Backspace}ad')
    rerender(<Page readOnly />)
    await user.keyboard('{Enter}')
    expect(value()).toBe('@ad')
  })

  it('says what a reference names from the keyboard, where the app can', async () => {
    const user = userEvent.setup()
    const onInspect = vi.fn()
    const onSend = vi.fn()
    render(<Chat initial={`See ${writeReference(FIX)} now`} onInspect={onInspect} onSend={onSend} />)
    expect(field().getAttribute('aria-keyshortcuts')).toBe('Alt+Enter')
    await user.click(field())
    field().setSelectionRange(16, 16)
    await user.keyboard('{Alt>}{Enter}{/Alt}')
    expect(onInspect).toHaveBeenCalledExactlyOnceWith(FIX, document.querySelector('.desk-reference-mark'))
    expect(onSend).not.toHaveBeenCalled()
  })

  it('keeps a draft typed on though what it was given could be written otherwise', async () => {
    const user = userEvent.setup()
    render(<Chat initial={'a\r\n[@Ada](ref:person/p%2D1)'} />)
    await user.click(field())
    field().setSelectionRange(1, 1)
    await user.keyboard('bc')
    expect([value(), field().selectionStart]).toEqual(['abc\n[@Ada](ref:person/p-1)', 3])
  })
})

describe('a field in a page without React', () => {
  const attached = (html: string, lookup: ReferenceLookup = known) => {
    document.body.innerHTML = `<div>${html}</div>`
    const input = document.querySelector('input')!
    const onChange = vi.fn()
    return { input, onChange, references: attachReferences(input, '', () => ({ lookup, onChange })) }
  }

  it('works the same, and leaves the field as it was once detached', async () => {
    const user = userEvent.setup()
    const html = '<input aria-label="Ask" autocomplete="name" aria-controls="help" aria-autocomplete="both">'
    const { input, onChange, references } = attached(html)
    const send = vi.fn()
    input.addEventListener('keydown', event => event.key === 'Enter' && send())
    await user.type(input, '@fi{Enter}')
    expect([input.value, onChange.mock.lastCall, send.mock.calls.length]).toEqual(['@Fix the bug ', [`${writeReference(FIX)} `], 0])
    references.set('')
    expect([input.value, document.querySelectorAll('.desk-reference-mark').length]).toEqual(['', 0])
    await user.type(input, '@')
    references.detach()
    expect(document.body.querySelectorAll('[class^="desk-reference"]')).toHaveLength(0)
    expect(input.outerHTML).toBe(html)
  })

  it('needs no package to load, React or another', () => {
    const seen = new Set<string>()
    const packages: string[] = []
    const follow = (file: string) => {
      if (seen.has(file)) return
      seen.add(file)
      for (const [, name] of readFileSync(file, 'utf8').matchAll(/^(?:import|export) (?!type )[^;]*? from '([^']+)'/gm))
        if (name!.startsWith('.')) follow(decodeURI(new URL(name!.replace(/\.js$/, '.ts'), `file:///${file}`).pathname.slice(1)))
        else packages.push(name!)
    }
    follow('src/references/index.ts')
    expect([seen.size > 5, packages]).toEqual([true, []])
  })

  it('takes a field of plain text only, and types no sign in one that is off or read only', () => {
    for (const type of ['email', 'password', 'number', 'url']) expect(() => attached(`<input type="${type}">`)).toThrow(TypeError)
    for (const state of ['disabled', 'readonly']) {
      const { input, references } = attached(`<input ${state}>`)
      references.start('@')
      expect(input.value).toBe('')
    }
  })

  it('types no sign in one that is full', () => {
    const { input, references } = attached('<input maxlength="0">')
    references.start('@')
    expect(input.value).toBe('')
  })
})
