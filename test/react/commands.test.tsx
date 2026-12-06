// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useRef, useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { createDesk, DeskCommands } from '../../src/core/index.js'
import type { Desk } from '../../src/core/index.js'
import { Desktop, DeskProvider, useCanPerform, useCommand, usePerform, useShortcuts, useWindowId } from '../../src/react/index.js'

afterEach(cleanup)

function Counter() {
  const id = useWindowId()
  const [count, setCount] = useState(0)
  useCommand('increment', () => setCount(c => c + 1))
  return <p>{`${id}: ${count}`}</p>
}

function Editor() {
  const field = useRef<HTMLTextAreaElement>(null)
  const [log, setLog] = useState('')
  useCommand('copy', () => setLog('copied from field'), { at: field })
  useCommand('copy', () => setLog('copied from window'))
  return (
    <>
      <textarea ref={field} aria-label="Editor" />
      <p>{log || 'nothing copied'}</p>
    </>
  )
}

const KEYMAP = { 'mod+i': 'increment' }

function MenuProbe() {
  const perform = usePerform()
  const can = useCanPerform()
  useShortcuts(KEYMAP, { apple: true })
  const [enabled, setEnabled] = useState<boolean | null>(null)
  return (
    <>
      <button type="button" onClick={() => perform('increment')}>Increment</button>
      <button type="button" onClick={() => perform('copy')}>Copy</button>
      <button type="button" onClick={() => setEnabled(can(DeskCommands.closeWindow))}>Check close</button>
      <output>{enabled === null ? 'unchecked' : String(enabled)}</output>
    </>
  )
}

function mount(): Desk {
  const desk = createDesk()
  render(
    <DeskProvider desk={desk}>
      <MenuProbe />
      <Desktop title={id => id} renderWindow={id => (id === 'editor' ? <Editor /> : <Counter />)} />
    </DeskProvider>,
  )
  return desk
}

describe('useCommand', () => {
  it('answers in the key window, whichever that is', () => {
    const desk = mount()
    act(() => {
      desk.open('left')
      desk.open('right')
    })
    fireEvent.click(screen.getByRole('button', { name: 'Increment' }))
    expect(screen.getByText('right: 1')).toBeTruthy()
    expect(screen.getByText('left: 0')).toBeTruthy()
    act(() => desk.focus('left'))
    fireEvent.click(screen.getByRole('button', { name: 'Increment' }))
    expect(screen.getByText('left: 1')).toBeTruthy()
  })

  it('prefers a responder on the focused element over its window', () => {
    const desk = mount()
    act(() => desk.open('editor'))
    const copy = screen.getByRole('button', { name: 'Copy' })
    fireEvent.click(copy)
    expect(screen.getByText('copied from window')).toBeTruthy()
    // fireEvent.click does not move focus, so the textarea stays the start of the chain.
    act(() => screen.getByRole('textbox', { name: 'Editor' }).focus())
    fireEvent.click(copy)
    expect(screen.getByText('copied from field')).toBeTruthy()
  })

  it('answers a keyboard shortcut', () => {
    const desk = mount()
    act(() => desk.open('solo'))
    fireEvent.keyDown(document.body, { key: 'i', metaKey: true })
    expect(screen.getByText('solo: 1')).toBeTruthy()
  })

  it('answers shortcuts only where it was told to listen', () => {
    const desk = createDesk()
    const panel = document.createElement('div')
    document.body.append(panel)
    function Scoped() {
      useShortcuts(KEYMAP, { target: panel, apple: true })
      return null
    }
    render(
      <DeskProvider desk={desk}>
        <Scoped />
        <Desktop title={id => id} renderWindow={() => <Counter />} />
      </DeskProvider>,
    )
    act(() => desk.open('solo'))
    fireEvent.keyDown(document.body, { key: 'i', metaKey: true })
    expect(screen.getByText('solo: 0')).toBeTruthy()
    fireEvent.keyDown(panel, { key: 'i', metaKey: true })
    expect(screen.getByText('solo: 1')).toBeTruthy()
    panel.remove()
  })

  it('answers at the top of the chain from inside a window when told to, whichever window is key', () => {
    const desk = createDesk()
    let perform: ReturnType<typeof usePerform> = () => false
    function Probe() {
      perform = usePerform()
      return null
    }
    function Exporter() {
      const [count, setCount] = useState(0)
      useCommand('export', () => setCount(c => c + 1), { at: 'app' })
      return <p>{`exported ${count}`}</p>
    }
    render(
      <DeskProvider desk={desk}>
        <Probe />
        <Desktop title={id => id} renderWindow={id => (id === 'exporter' ? <Exporter /> : <Counter />)} />
      </DeskProvider>,
    )
    act(() => {
      desk.open('exporter')
      desk.open('other')
    })
    // The key window is the other one: a handler on its own window would never be reached.
    let handled = false
    act(() => void (handled = perform('export')))
    expect(handled).toBe(true)
    expect(screen.getByText('exported 1')).toBeTruthy()
  })
})

describe('Desktop', () => {
  it('answers desk commands, so a menu can ask before drawing an item', () => {
    const desk = mount()
    fireEvent.click(screen.getByRole('button', { name: 'Check close' }))
    expect(screen.getByText('false')).toBeTruthy()
    act(() => desk.open('a'))
    fireEvent.click(screen.getByRole('button', { name: 'Check close' }))
    expect(screen.getByText('true')).toBeTruthy()
  })

  it('moves keyboard focus into a window when it becomes key', () => {
    const desk = mount()
    act(() => {
      desk.open('a')
      desk.open('b')
    })
    act(() => desk.focus('a'))
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'a' }))
  })
})

describe('when a responder can act', () => {
  function Draft({ dirty }: { readonly dirty: { current: boolean } }) {
    const [saved, setSaved] = useState(0)
    useCommand('save', () => setSaved(n => n + 1), { enabled: () => dirty.current })
    useCommand('print', () => setSaved(-1), { enabled: false })
    return <p>{`saved ${saved}`}</p>
  }

  function AppLevel() {
    const [printed, setPrinted] = useState(false)
    // Outside any window, it answers at the top of the chain.
    useCommand('print', () => setPrinted(true))
    useCommand('help', () => setPrinted(true))
    return <p>{printed ? 'printed by the app' : 'nothing printed'}</p>
  }

  it('asks the handler when the command arrives, and stops the chain at one that cannot act', () => {
    const desk = createDesk()
    const dirty = { current: false }
    let perform: ReturnType<typeof usePerform> = () => false
    let can: ReturnType<typeof useCanPerform> = () => false
    const send = (command: string) => {
      let handled = false
      act(() => void (handled = perform(command)))
      return handled
    }
    function Probe() {
      perform = usePerform()
      can = useCanPerform()
      return null
    }
    render(
      <DeskProvider desk={desk}>
        <Probe />
        <AppLevel />
        <Desktop title={id => id} renderWindow={() => <Draft dirty={dirty} />} />
      </DeskProvider>,
    )
    act(() => desk.open('draft'))
    expect(can('save')).toBe(false)
    expect(send('save')).toBe(false)
    dirty.current = true
    expect(can('save')).toBe(true)
    expect(send('save')).toBe(true)
    expect(screen.getByText('saved 1')).toBeTruthy()
    // The window's Print is turned off, so the app's, further along the chain, is not reached either.
    expect(send('print')).toBe(false)
    expect(screen.getByText('nothing printed')).toBeTruthy()
    expect(send('help')).toBe(true)
    expect(screen.getByText('printed by the app')).toBeTruthy()
  })
})
