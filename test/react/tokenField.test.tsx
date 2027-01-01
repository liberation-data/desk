// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { readdirSync, readFileSync } from 'node:fs'
import { StrictMode, useRef, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDesk } from '../../src/core/index.js'
import { perform } from '../../src/core/commands.js'
import { DeskProvider, Desktop, DragProvider, MenuBar, menuAction, menuCommand, Popover, Sheet, TokenField, useCommand, useContextMenu, useDeskState } from '../../src/react/index.js'
import { reconcileIds } from '../../src/react/tokenField.js'
import type { TokenFieldProps, TokenMenuContext } from '../../src/react/index.js'
import { beats, inMedia, parse as parseCss, winner } from '../stylesheet.js'

/*
 * TokenField (desk#461). Every rule in the issue has a test here, and the hard one, that what is committed is exactly
 * what the person chose, has one per path a suggestion could sneak in by.
 */

afterEach(cleanup)

interface Person {
  readonly name: string
  readonly address: string
}

const ADA: Person = { name: 'Ada', address: 'ada@example.org' }
const ALAN: Person = { name: 'Alan', address: 'alan@example.org' }
const GRACE: Person = { name: 'Grace', address: 'grace@example.org' }
const PEOPLE = [ADA, ALAN, GRACE]

/** `Name <address>` or a bare address, comma, semicolon or line separated: as Mail would parse. */
const parse = (text: string): Person[] =>
  text
    .split(/[,;\n]/)
    .map(part => part.trim())
    .filter(Boolean)
    .map(part => {
      const known = PEOPLE.find(person => fullText(person) === part)
      if (known) return known
      const named = /^(.*)<(.+)>$/.exec(part)
      return named ? { name: named[1]!.trim(), address: named[2]!.trim() } : { name: '', address: part }
    })
const format = (person: Person) => person.name || person.address
const fullText = (person: Person) => (person.name ? `${person.name} <${person.address}>` : person.address)
const validate = (person: Person) => (person.address.includes('@') ? null : 'Add the part after the @.')
const suggest = (text: string) => PEOPLE.filter(person => fullText(person).toLowerCase().includes(text.toLowerCase()))

type Props = Partial<TokenFieldProps<Person>>

/** No suggestions. */
const NONE = () => []

function Harness({ initial = [], onChange, ...props }: Props & { readonly initial?: Person[] }) {
  const [value, setValue] = useState<Person[]>(initial)
  return (
    <>
      <button type="button">Before</button>
      <TokenField<Person>
        label="To"
        value={value}
        onChange={items => {
          onChange?.(items)
          setValue(items)
        }}
        parse={parse}
        format={format}
        fullText={fullText}
        validate={validate}
        suggest={suggest}
        {...props}
      />
      <button type="button">After</button>
      <output data-testid="value">{value.map(fullText).join(' | ')}</output>
    </>
  )
}

const mount = (props: Props & { readonly initial?: Person[] } = {}) => {
  const changed = vi.fn()
  render(<Harness onChange={changed} {...props} />)
  return { changed, user: userEvent.setup() }
}

const field = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'To' })
const value = () => screen.getByTestId('value').textContent
const tokens = () => within(screen.getByRole('list', { name: 'To' })).queryAllByRole('listitem')
const token = (name: string) => within(screen.getByRole('list', { name: 'To' })).getByRole('listitem', { name })
const options = () => screen.queryAllByRole('option')
const highlighted = () => options().filter(option => option.getAttribute('aria-selected') === 'true')

/** Types `text`, sees the list open with nothing highlighted, then highlights its `downs`th suggestion from the keyboard. */
const highlight = async (user: ReturnType<typeof userEvent.setup>, text: string, downs = 1) => {
  await user.keyboard(text)
  expect(screen.getByRole('listbox')).toBeTruthy()
  expect(highlighted()).toHaveLength(0)
  await user.keyboard('{ArrowDown}'.repeat(downs))
  expect(highlighted()).toHaveLength(1)
}

describe('TokenField: making tokens', () => {
  it('makes a token of the typed text on Return, and keeps the focus in the field', async () => {
    const { user } = mount({ suggest: NONE })
    await user.click(field())
    await user.keyboard('ada@example.org{Enter}')
    expect(value()).toBe('ada@example.org')
    expect(field()).toHaveProperty('value', '')
    expect(document.activeElement).toBe(field())
  })

  it('takes a typed comma or semicolon as a separator, which never shows', async () => {
    const { user } = mount({ suggest: NONE })
    await user.click(field())
    await user.keyboard('a@x.org,b@x.org;c')
    expect(value()).toBe('a@x.org | b@x.org')
    expect(field()).toHaveProperty('value', 'c')
  })

  it('makes a token of the text when the field loses focus', async () => {
    const { user } = mount({ suggest: NONE })
    await user.click(field())
    await user.keyboard('ada@example.org')
    await user.click(screen.getByRole('button', { name: 'After' }))
    expect(value()).toBe('ada@example.org')
  })

  it('makes a token of text left by way of a token, once the focus leaves the field; never while it stays on the tokens', async () => {
    const { user } = mount({ suggest: NONE, initial: [ADA, ALAN] })
    await user.click(field())
    await user.keyboard('bob@x.org{Home}{ArrowLeft}{ArrowLeft}')
    expect(document.activeElement).toBe(token('Ada'))
    expect(value()).toBe(`${fullText(ADA)} | ${fullText(ALAN)}`)
    await user.click(screen.getByRole('button', { name: 'After' }))
    expect(value()).toBe(`${fullText(ADA)} | ${fullText(ALAN)} | bob@x.org`)
    expect(field().value).toBe('')
  })

  it('makes several tokens of pasted text with several items, and pastes one item as text to go on typing', async () => {
    const { user } = mount({ suggest: NONE })
    await user.click(field())
    await user.paste('Ada <ada@example.org>, alan@example.org')
    expect(value()).toBe('Ada <ada@example.org> | alan@example.org')
    await user.paste('grace@exa')
    expect(field()).toHaveProperty('value', 'grace@exa')
    expect(tokens()).toHaveLength(2)
  })

  it('keeps blank text as nothing, and never drops text that parses to nothing', async () => {
    const { user } = mount({ suggest: NONE, parse: text => (text === 'nothing' ? [] : parse(text)) })
    await user.click(field())
    await user.keyboard('   {Enter}nothing{Enter}')
    expect(tokens()).toHaveLength(0)
    expect(field()).toHaveProperty('value', '   nothing')
  })
})

describe('TokenField: what is committed is exactly what the person chose', () => {
  it('opens the list with nothing highlighted', async () => {
    const { user } = mount()
    await user.click(field())
    await user.keyboard('a')
    expect(screen.getByRole('listbox')).toBeTruthy()
    expect(options().length).toBeGreaterThan(0)
    expect(highlighted()).toHaveLength(0)
    expect(field().getAttribute('aria-activedescendant')).toBeNull()
    expect(field().getAttribute('aria-expanded')).toBe('true')
  })

  it('moves the highlight with the arrows, and commits nothing for them', async () => {
    const { user, changed } = mount()
    await user.click(field())
    await highlight(user, 'a', 2)
    await user.keyboard('{ArrowUp}')
    expect(changed).not.toHaveBeenCalled()
    expect(highlighted()).toHaveLength(1)
    expect(field().getAttribute('aria-activedescendant')).toBe(highlighted()[0]!.id)
    // Up from the first goes back to nothing highlighted.
    await user.keyboard('{ArrowUp}')
    expect(highlighted()).toHaveLength(0)
    expect(field().getAttribute('aria-activedescendant')).toBeNull()
  })

  it('arrows, then a separator: the text as typed, never the suggestion', async () => {
    const { user } = mount()
    await user.click(field())
    await highlight(user, 'ad')
    await user.keyboard(',')
    expect(value()).toBe('ad')
  })

  it('arrows, then leaving the field: the text as typed, never the suggestion', async () => {
    const { user } = mount()
    await user.click(field())
    await highlight(user, 'ad')
    await user.click(screen.getByRole('button', { name: 'After' }))
    expect(value()).toBe('ad')
  })

  it('hover, then Return: the text as typed; hovering never highlights', async () => {
    const { user } = mount()
    await user.click(field())
    await user.keyboard('ad')
    await user.hover(screen.getByRole('option', { name: /Ada/ }))
    expect(highlighted()).toHaveLength(0)
    await user.keyboard('{Enter}')
    expect(value()).toBe('ad')
  })

  it('a highlight, then more typing, then Return: the new text as typed, never the earlier highlight', async () => {
    const { user } = mount()
    await user.click(field())
    await highlight(user, 'a')
    expect(highlighted()).toHaveLength(1)
    await user.keyboard('d')
    expect(highlighted()).toHaveLength(0)
    await user.keyboard('{Enter}')
    expect(value()).toBe('ad')
  })

  it('Return with a keyboard highlight takes that suggestion, and keeps the focus in the field', async () => {
    const { user } = mount()
    await user.click(field())
    await highlight(user, 'a', 2)
    await user.keyboard('{Enter}')
    expect(value()).toBe(fullText(ALAN))
    expect(field()).toHaveProperty('value', '')
    expect(document.activeElement).toBe(field())
  })

  it('Tab with no highlight makes a token of the typed text, and focus moves on', async () => {
    const { user } = mount()
    await user.click(field())
    await user.keyboard('ad')
    await user.tab()
    expect(value()).toBe('ad')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'After' }))
  })

  it('Tab with a highlight takes that suggestion, and focus moves on', async () => {
    const { user } = mount()
    await user.click(field())
    await highlight(user, 'a')
    await user.tab()
    expect(value()).toBe(fullText(ADA))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'After' }))
  })

  it('Shift+Tab with a highlight takes that suggestion, and focus moves back', async () => {
    const { user } = mount()
    await user.click(field())
    await highlight(user, 'a')
    await user.tab({ shift: true })
    expect(value()).toBe(fullText(ADA))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Before' }))
  })

  it('a click takes the clicked suggestion', async () => {
    const { user } = mount()
    await user.click(field())
    await user.keyboard('a')
    await user.click(screen.getByRole('option', { name: /Grace/ }))
    expect(value()).toBe(fullText(GRACE))
    expect(document.activeElement).toBe(field())
  })

  it('never completes the typed text inline', async () => {
    const { user } = mount()
    await user.click(field())
    await highlight(user, 'ad')
    expect(field()).toHaveProperty('value', 'ad')
    expect([field().selectionStart, field().selectionEnd]).toEqual([2, 2])
    expect(field().getAttribute('aria-autocomplete')).toBe('list')
  })

  it('drops an async answer for older text: a later keystroke wins', async () => {
    const answers: Record<string, (people: Person[]) => void> = {}
    const { user } = mount({ suggest: text => new Promise<Person[]>(resolve => (answers[text] = resolve)) })
    await user.click(field())
    await user.keyboard('a')
    await user.keyboard('l')
    await act(async () => answers.al!([ALAN]))
    await act(async () => answers.a!([ADA, ALAN, GRACE]))
    expect(options().map(option => option.textContent)).toEqual([`Alan${fullText(ALAN)}`])
  })
})

describe('TokenField: Escape', () => {
  it('closes the list and keeps the text, committing nothing', async () => {
    const { user, changed } = mount()
    await user.click(field())
    await highlight(user, 'a')
    expect(screen.getByRole('listbox')).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(field()).toHaveProperty('value', 'a')
    expect(changed).not.toHaveBeenCalled()
  })

  it('is not swallowed when the list is already closed', async () => {
    const { user } = mount()
    const heard = vi.fn()
    const listen = (event: KeyboardEvent) => event.key === 'Escape' && heard(event.defaultPrevented)
    document.addEventListener('keydown', listen)
    try {
      await user.click(field())
      await user.keyboard('a')
      expect(screen.getByRole('listbox')).toBeTruthy()
      await user.keyboard('{Escape}')
      expect(heard).not.toHaveBeenCalled()
      expect(screen.queryByRole('listbox')).toBeNull()
      await user.keyboard('{Escape}')
      expect(heard).toHaveBeenCalledWith(false)
    } finally {
      document.removeEventListener('keydown', listen)
    }
  })

  it('then leaving the field keeps the text as typed', async () => {
    const { user } = mount()
    await user.click(field())
    await highlight(user, 'ad')
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'After' }))
    expect(value()).toBe('ad')
  })
})

describe('TokenField: validation', () => {
  it('keeps a bad item as a token, in the bad colour, with its reason in its description and under the field', async () => {
    const { user } = mount({ suggest: NONE })
    await user.click(field())
    await user.keyboard('ada{Enter}')
    expect(value()).toBe('ada')
    const bad = token('ada')
    expect(bad.hasAttribute('data-invalid')).toBe(true)
    const described = (bad.getAttribute('aria-describedby') ?? '').split(' ').map(id => document.getElementById(id)?.textContent)
    expect(described).toContain('ada: Add the part after the @.')
    expect(screen.getByText('ada: Add the part after the @.').className).toContain('desk-error')
    expect(bad.querySelector('.desk-token-mark')?.textContent).toBe('!')
  })
})

describe('TokenField: tokens', () => {
  it('shows the label, and the full value on hover and in its description on focus', async () => {
    const { user } = mount({ initial: [ADA] })
    const ada = token('Ada')
    expect(ada.getAttribute('title')).toBe(fullText(ADA))
    const described = (ada.getAttribute('aria-describedby') ?? '').split(' ').map(id => document.getElementById(id)?.textContent)
    expect(described).toContain(fullText(ADA))
    await user.click(ada)
    expect(document.activeElement).toBe(ada)
    expect(screen.getByText(fullText(ADA), { selector: '.desk-help' })).toBeTruthy()
  })

  it('selects the token before the caret on Backspace at the start, and removes it on a second', async () => {
    const { user } = mount({ initial: [ADA, ALAN] })
    await user.click(field())
    await user.keyboard('{Backspace}')
    expect(document.activeElement).toBe(token('Alan'))
    expect(token('Alan').hasAttribute('data-selected')).toBe(true)
    expect(tokens()).toHaveLength(2)
    await user.keyboard('{Backspace}')
    expect(value()).toBe(fullText(ADA))
    expect(document.activeElement).toBe(field())
  })

  it('leaves Backspace to the text when the caret is not at its start', async () => {
    const { user } = mount({ initial: [ADA], suggest: NONE })
    await user.click(field())
    await user.keyboard('ab{Backspace}')
    expect(field()).toHaveProperty('value', 'a')
    expect(document.activeElement).toBe(field())
  })

  it('removes a selected token with Delete, whole', async () => {
    const { user } = mount({ initial: [ADA, ALAN] })
    await user.click(token('Ada'))
    await user.keyboard('{Delete}')
    expect(value()).toBe(fullText(ALAN))
  })

  it('moves between tokens and the text with the arrows; Shift extends the selection, and Delete removes it', async () => {
    const { user } = mount({ initial: [ADA, ALAN, GRACE] })
    await user.click(field())
    await user.keyboard('{ArrowLeft}')
    expect(document.activeElement).toBe(token('Grace'))
    await user.keyboard('{ArrowLeft}')
    expect(document.activeElement).toBe(token('Alan'))
    expect(token('Grace').hasAttribute('data-selected')).toBe(false)
    await user.keyboard('{ArrowRight}{ArrowRight}')
    expect(document.activeElement).toBe(field())
    await user.keyboard('{ArrowLeft}{Shift>}{ArrowLeft}{/Shift}')
    expect(tokens().map(t => t.hasAttribute('data-selected'))).toEqual([false, true, true])
    expect(screen.getByText('2 selected')).toBeTruthy()
    await user.keyboard('{Delete}')
    expect(value()).toBe(fullText(ADA))
  })

  // The tokens lie along the line before the text (desk#601): in right to left they are to its right.
  it('in right to left, Right goes from the text to the last token and on back, and Left forward and on to the text', async () => {
    const user = userEvent.setup()
    render(<div dir="rtl"><Harness initial={[ADA, ALAN, GRACE]} /></div>)
    await user.click(field())
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(token('Grace'))
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(token('Alan'))
    await user.keyboard('{Home}')
    expect(document.activeElement).toBe(token('Ada'))
    // Home and End are the first token and the text, in either direction.
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(field())
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(token('Grace'))
    await user.keyboard('{ArrowLeft}')
    expect(document.activeElement).toBe(field())
    await user.keyboard('{ArrowRight}{Shift>}{ArrowRight}{/Shift}')
    expect(tokens().map(t => t.hasAttribute('data-selected'))).toEqual([false, true, true])
  })

  it('reads the direction in the field, so a left-to-right one in a right-to-left page steps back with Left', async () => {
    const user = userEvent.setup()
    render(<div dir="rtl"><div dir="ltr"><Harness initial={[ADA, ALAN]} /></div></div>)
    await user.click(field())
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(field())
    await user.keyboard('{ArrowLeft}')
    expect(document.activeElement).toBe(token('Alan'))
    await user.keyboard('{ArrowLeft}')
    expect(document.activeElement).toBe(token('Ada'))
    await user.keyboard('{ArrowRight}{ArrowRight}')
    expect(document.activeElement).toBe(field())
  })

  // Typed text takes its own direction (`dir="auto"`): at its start, the arrow that would move the caret is never taken.
  it('from typed text, goes by the direction of the text, not the page', async () => {
    const user = userEvent.setup()
    render(<div dir="rtl"><Harness initial={[ADA, ALAN]} /></div>)
    await user.click(field())
    await user.keyboard('bo{Home}{ArrowRight}')
    expect(document.activeElement).toBe(field())
    await user.keyboard('{Home}{ArrowLeft}')
    expect(document.activeElement).toBe(token('Alan'))
  })

  it('selects several with Shift+click', async () => {
    const { user } = mount({ initial: [ADA, ALAN, GRACE] })
    await user.click(token('Ada'))
    await user.keyboard('{Shift>}')
    await user.click(token('Alan'))
    await user.keyboard('{/Shift}')
    expect(tokens().map(t => t.hasAttribute('data-selected'))).toEqual([true, true, false])
  })

  it('turns a token back into text on a double-click, and back into a token at the same place when done', async () => {
    const { user } = mount({ initial: [ADA, ALAN, GRACE], suggest: NONE })
    await user.dblClick(token('Alan'))
    const editor = screen.getByRole('combobox', { name: 'Edit Alan' })
    expect(document.activeElement).toBe(editor)
    expect(editor).toHaveProperty('value', fullText(ALAN))
    // The full value is in the text now: the line under the field that showed it for the focused token is gone.
    expect(screen.queryByText(fullText(ALAN), { selector: '.desk-help' })).toBeNull()
    await user.clear(editor)
    await user.keyboard('Al <alan@example.org>{Enter}')
    expect(value()).toBe([fullText(ADA), 'Al <alan@example.org>', fullText(GRACE)].join(' | '))
    expect(document.activeElement).toBe(field())
  })

  it('turns a selected token back into text on Return; leaving the edit finishes it', async () => {
    const { user } = mount({ initial: [ADA, ALAN], suggest: NONE })
    await user.click(token('Ada'))
    await user.keyboard('{Enter}')
    const editor = screen.getByRole('combobox', { name: 'Edit Ada' })
    await user.clear(editor)
    await user.keyboard('ada@example.org')
    await user.click(screen.getByRole('button', { name: 'After' }))
    expect(value()).toBe(['ada@example.org', fullText(ALAN)].join(' | '))
  })

  it('takes a suggestion in a token being edited only as it would in the text', async () => {
    const { user } = mount({ initial: [ADA, ALAN] })
    await user.dblClick(token('Ada'))
    await user.clear(screen.getByRole('combobox', { name: 'Edit Ada' }))
    await highlight(user, 'gr')
    await user.keyboard(',')
    expect(value()).toBe(['gr', fullText(ALAN)].join(' | '))
    await user.dblClick(token('gr'))
    await user.clear(screen.getByRole('combobox', { name: 'Edit gr' }))
    await highlight(user, 'gr')
    await user.tab()
    expect(value()).toBe([fullText(GRACE), fullText(ALAN)].join(' | '))
  })

  it('removes a token with its Remove button, named for it', async () => {
    const { user } = mount({ initial: [ADA, ALAN] })
    await user.click(screen.getByRole('button', { name: 'Remove Ada' }))
    expect(value()).toBe(fullText(ALAN))
  })

  describe('the clipboard', () => {
    const clipboard = (type: 'copy' | 'cut' | 'paste', text = '') => {
      const data = new Map<string, string>([['text/plain', text]])
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'clipboardData', { value: { setData: (kind: string, v: string) => data.set(kind, v), getData: (kind: string) => data.get(kind) ?? '' } })
      act(() => void document.activeElement!.dispatchEvent(event))
      return { data, event }
    }

    it('copies the selected tokens as the app’s plain text', async () => {
      const copyText = vi.fn((items: readonly Person[]) => items.map(fullText).join(', '))
      const { user } = mount({ initial: [ADA, ALAN, GRACE], copyText })
      await user.click(token('Ada'))
      await user.keyboard('{Shift>}{ArrowRight}{/Shift}')
      fireEvent.keyDown(document.activeElement!, { key: 'c', ctrlKey: true })
      const { data, event } = clipboard('copy')
      expect(event.defaultPrevented).toBe(true)
      expect(data.get('text/plain')).toBe(`${fullText(ADA)}, ${fullText(ALAN)}`)
      expect(copyText).toHaveBeenCalledWith([ADA, ALAN])
      expect(tokens()).toHaveLength(3)
    })

    it('cuts them: copied, then removed', async () => {
      const { user } = mount({ initial: [ADA, ALAN] })
      await user.click(token('Alan'))
      fireEvent.keyDown(document.activeElement!, { key: 'x', ctrlKey: true })
      const { data } = clipboard('cut')
      expect(data.get('text/plain')).toBe(fullText(ALAN))
      expect(value()).toBe(fullText(ADA))
    })

    it('pastes over the selected tokens, parsed', async () => {
      const { user } = mount({ initial: [ADA, ALAN] })
      await user.click(token('Ada'))
      fireEvent.keyDown(document.activeElement!, { key: 'v', metaKey: true })
      clipboard('paste', 'grace@example.org, b@x.org')
      expect(value()).toBe(['grace@example.org', 'b@x.org', fullText(ALAN)].join(' | '))
    })
  })

  describe('the token menu', () => {
    const menu = (removed: (person: Person) => void) => (person: Person) => [menuAction('Copy address', () => {}), menuAction('Remove', () => removed(person))]

    it.each([
      ['Shift+F10', { key: 'F10', shiftKey: true }],
      ['the Menu key', { key: 'ContextMenu' }],
    ])('opens on %s with the app’s actions, and gives focus back', async (_, key) => {
      const removed = vi.fn()
      const { user } = mount({ initial: [ADA], tokenMenu: menu(removed) })
      await user.click(token('Ada'))
      fireEvent.keyDown(token('Ada'), key)
      const opened = screen.getByRole('menu', { name: 'Actions for Ada' })
      expect(within(opened).getAllByRole('menuitem').map(item => item.textContent)).toEqual(['Copy address', 'Remove'])
      await user.click(within(opened).getByRole('menuitem', { name: 'Remove' }))
      expect(removed).toHaveBeenCalledWith(ADA)
      expect(document.activeElement).toBe(token('Ada'))
    })

    it('opens on a right-click', () => {
      mount({ initial: [ADA], tokenMenu: menu(() => {}) })
      fireEvent.contextMenu(token('Ada'))
      expect(screen.getByRole('menu', { name: 'Actions for Ada' })).toBeTruthy()
    })
  })
})

describe('TokenField: dragging', () => {
  beforeEach(() => {
    Element.prototype.setPointerCapture = () => {}
  })
  const pointAt = (element: Element | null) => {
    document.elementFromPoint = () => element
  }
  const move = (x: number, y: number) =>
    act(() => void document.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, bubbles: true, cancelable: true })))
  const release = (x: number, y: number) => act(() => void document.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: y, bubbles: true })))

  function Fields({ accept, onTo, onCc }: { readonly accept?: (items: readonly Person[]) => boolean; readonly onTo?: () => void; readonly onCc?: () => void }) {
    const [to, setTo] = useState<Person[]>([ADA, ALAN])
    const [cc, setCc] = useState<Person[]>([GRACE])
    const props = { parse, format, fullText, ...(accept && { accept }) }
    return (
      <DragProvider>
        <TokenField<Person> label="To" value={to} onChange={items => (onTo?.(), setTo(items))} {...props} />
        <TokenField<Person> label="Cc" value={cc} onChange={items => (onCc?.(), setCc(items))} {...props} />
        <output data-testid="to">{to.map(format).join(' | ')}</output>
        <output data-testid="cc">{cc.map(format).join(' | ')}</output>
      </DragProvider>
    )
  }

  const group = (name: string) => screen.getByRole('group', { name })
  const tokenIn = (field: string, name: string) => within(screen.getByRole('list', { name: field })).getByRole('listitem', { name })

  it('moves a token to another field that shares its drag type: the source gives it up', () => {
    render(<Fields />)
    fireEvent.pointerDown(tokenIn('To', 'Ada'), { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    pointAt(group('Cc'))
    move(200, 200)
    release(200, 200)
    expect(screen.getByTestId('to').textContent).toBe('Alan')
    expect(screen.getByTestId('cc').textContent).toBe('Grace | Ada')
  })

  it('leaves both fields as they were when the field dropped on refuses the drop (accept), and says so', () => {
    const onTo = vi.fn()
    const onCc = vi.fn()
    render(<Fields accept={() => false} onTo={onTo} onCc={onCc} />)
    fireEvent.pointerDown(tokenIn('To', 'Ada'), { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    pointAt(group('Cc'))
    move(200, 200)
    release(200, 200)
    expect(screen.getByTestId('to').textContent).toBe('Ada | Alan')
    expect(screen.getByTestId('cc').textContent).toBe('Grace')
    expect(onTo).not.toHaveBeenCalled()
    expect(onCc).not.toHaveBeenCalled()
    expect(group('Cc').closest('.desk-token-field-wrap')!.querySelector('.desk-token-status')!.textContent).toBe("Can't add that here.")
  })

  it('asks accept about exactly the items carried', () => {
    const accept = vi.fn(() => true)
    render(<Fields accept={accept} />)
    fireEvent.pointerDown(tokenIn('To', 'Alan'), { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    pointAt(group('Cc'))
    move(200, 200)
    release(200, 200)
    expect(accept).toHaveBeenCalledTimes(1)
    expect(accept).toHaveBeenCalledWith([ALAN])
    expect(screen.getByTestId('to').textContent).toBe('Ada')
    expect(screen.getByTestId('cc').textContent).toBe('Grace | Alan')
  })

  it('moves a token between fields an app keeps in one state object, each writing its own key from that draw', () => {
    function Compose() {
      const [msg, setMsg] = useState({ to: [ADA, ALAN], cc: [GRACE] })
      return (
        <DragProvider>
          <TokenField<Person> label="To" value={msg.to} onChange={to => setMsg({ ...msg, to })} parse={parse} format={format} fullText={fullText} />
          <TokenField<Person> label="Cc" value={msg.cc} onChange={cc => setMsg({ ...msg, cc })} parse={parse} format={format} fullText={fullText} />
          <output data-testid="to">{msg.to.map(format).join(' | ')}</output>
          <output data-testid="cc">{msg.cc.map(format).join(' | ')}</output>
        </DragProvider>
      )
    }
    render(<Compose />)
    fireEvent.pointerDown(tokenIn('To', 'Ada'), { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    pointAt(group('Cc'))
    move(200, 200)
    release(200, 200)
    expect(screen.getByTestId('to').textContent).toBe('Alan')
    expect(screen.getByTestId('cc').textContent).toBe('Grace | Ada')
  })

  it('does not ask accept about a reorder within the field', () => {
    const accept = vi.fn(() => false)
    render(<Fields accept={accept} />)
    fireEvent.pointerDown(tokenIn('To', 'Alan'), { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    pointAt(tokenIn('To', 'Ada'))
    move(200, 200)
    release(200, 200)
    expect(accept).not.toHaveBeenCalled()
    expect(screen.getByTestId('to').textContent).toBe('Alan | Ada')
  })

  describe('a target that rewrites or answers later: the token still leaves the source', () => {
    const same = (s: string) => s
    const tagsIn = (name: string) => within(screen.getByRole('list', { name })).getAllByRole('listitem')
    let tick: () => void = () => {}
    let answer: () => void = () => {}
    function Tags2({ rewrite, later = false }: { readonly rewrite?: (items: string[]) => string[]; readonly later?: boolean }) {
      const [a, setA] = useState(['zeta', 'beta'])
      const [b, setB] = useState<string[]>(later ? ['alpha'] : ['alpha', 'gamma'])
      const [n, setN] = useState(0)
      tick = () => setN(x => x + 1)
      const props = { parse: parseTags, format: same }
      return (
        <DragProvider>
          <TokenField<string> label="A" value={a} onChange={setA} {...props} />
          {/* Later: a value derived each draw (filtered), and an answer that comes after a save. */}
          <TokenField<string> label="B" value={later ? b.filter(Boolean) : b} onChange={items => (later ? void (answer = () => setB(items)) : setB(rewrite!(items)))} {...props} />
          <output data-testid="a">{a.join('|')}</output>
          <output data-testid="b">{b.join('|')}</output>
          <output>{n}</output>
        </DragProvider>
      )
    }
    const dragFirstOfA = (onto: () => Element) => {
      fireEvent.pointerDown(tagsIn('A')[0]!, { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
      pointAt(onto())
      move(200, 200)
      release(200, 200)
    }

    it('a tags field that keeps its tags sorted', () => {
      render(<Tags2 rewrite={items => [...items].sort()} />)
      dragFirstOfA(() => tagsIn('B')[0]!)
      expect(screen.getByTestId('b').textContent).toBe('alpha|gamma|zeta')
      expect(screen.getByTestId('a').textContent).toBe('beta')
    })

    it('a field that changes the case of what it is given', () => {
      render(<Tags2 rewrite={items => items.map(s => s.toUpperCase())} />)
      dragFirstOfA(() => tagsIn('B')[0]!)
      expect(screen.getByTestId('b').textContent).toBe('ZETA|ALPHA|GAMMA')
      expect(screen.getByTestId('a').textContent).toBe('beta')
    })

    it('a field whose value is derived each draw and whose answer comes after a re-render', () => {
      render(<Tags2 later />)
      dragFirstOfA(() => group('B'))
      act(() => tick())
      act(() => answer())
      expect(screen.getByTestId('b').textContent).toBe('alpha|zeta')
      expect(screen.getByTestId('a').textContent).toBe('beta')
    })
  })

  it('puts a token dropped on another before it', () => {
    render(<Fields />)
    fireEvent.pointerDown(tokenIn('To', 'Alan'), { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    pointAt(tokenIn('Cc', 'Grace'))
    move(200, 200)
    release(200, 200)
    expect(screen.getByTestId('cc').textContent).toBe('Alan | Grace')
    expect(screen.getByTestId('to').textContent).toBe('Ada')
  })

  it('reorders within one field', () => {
    render(<Fields />)
    fireEvent.pointerDown(tokenIn('To', 'Alan'), { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    pointAt(tokenIn('To', 'Ada'))
    move(200, 200)
    release(200, 200)
    expect(screen.getByTestId('to').textContent).toBe('Alan | Ada')
  })

  it('works without a provider above it, within the field', () => {
    mount({ initial: [ADA, ALAN] })
    fireEvent.pointerDown(token('Alan'), { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    pointAt(token('Ada'))
    move(200, 200)
    release(200, 200)
    expect(value()).toBe([fullText(ALAN), fullText(ADA)].join(' | '))
  })

  it('selects the tokens a press on the field’s ground is carried across', () => {
    mount({ initial: [ADA, ALAN, GRACE] })
    fireEvent.pointerDown(screen.getByRole('group', { name: 'To' }), { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    pointAt(token('Ada'))
    move(20, 10)
    pointAt(token('Alan'))
    move(60, 10)
    release(60, 10)
    expect(tokens().map(t => t.hasAttribute('data-selected'))).toEqual([true, true, false])
    expect(document.activeElement).toBe(token('Alan'))
  })

  it('carries none with dragType null', () => {
    mount({ initial: [ADA, ALAN], dragType: null })
    expect(token('Ada').hasAttribute('data-desk-draggable')).toBe(false)
  })
})

describe('TokenField: accessibility', () => {
  it('is a group named by its label, its tokens a list, its text a combobox whose popup is a listbox', async () => {
    const { user } = mount({ initial: [ADA] })
    expect(screen.getByRole('group', { name: 'To' })).toBeTruthy()
    expect(tokens()).toHaveLength(1)
    expect(within(token('Ada')).getByRole('button', { name: 'Remove Ada' })).toBeTruthy()
    expect(field().getAttribute('aria-expanded')).toBe('false')
    expect(field().getAttribute('aria-controls')).toBeNull()
    await user.click(field())
    await user.keyboard('gr')
    expect(field().getAttribute('aria-controls')).toBe(screen.getByRole('listbox').id)
  })

  it('takes nothing when disabled: no Remove, no text', () => {
    mount({ initial: [ADA], disabled: true })
    expect(field()).toHaveProperty('disabled', true)
    expect(screen.queryByRole('button', { name: 'Remove Ada' })).toBeNull()
    expect(screen.getByRole('group', { name: 'To' }).getAttribute('aria-disabled')).toBe('true')
  })

  it('scrolls only once its tokens are past its height, so a token’s focus ring is not cut by a scroller', async () => {
    const { user } = mount({ initial: [ADA], suggest: NONE })
    const group = screen.getByRole('group', { name: 'To' })
    expect(group.hasAttribute('data-overflow')).toBe(false)
    Object.defineProperty(group, 'clientHeight', { configurable: true, value: 110 })
    Object.defineProperty(group, 'scrollHeight', { configurable: true, value: 168 })
    await user.click(field())
    await user.keyboard('a@x.org{Enter}')
    expect(group.hasAttribute('data-overflow')).toBe(true)
  })

  it('checks again as the field changes size, with no token added: a window narrowing wraps them', () => {
    let resized = () => {}
    vi.stubGlobal('ResizeObserver', class {
      constructor(report: () => void) { resized = report }
      observe() {}
      disconnect() {}
    })
    try {
      mount({ initial: [ADA], suggest: NONE })
      const group = screen.getByRole('group', { name: 'To' })
      Object.defineProperty(group, 'clientHeight', { configurable: true, value: 110 })
      Object.defineProperty(group, 'scrollHeight', { configurable: true, value: 168 })
      expect(group.hasAttribute('data-overflow')).toBe(false)
      resized()
      expect(group.hasAttribute('data-overflow')).toBe(true)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('shows the placeholder only while the field holds nothing', async () => {
    const { user } = mount({ placeholder: 'name@example.org', suggest: NONE })
    expect(field().getAttribute('placeholder')).toBe('name@example.org')
    await user.click(field())
    await user.keyboard('a@x.org{Enter}')
    expect(field().getAttribute('placeholder')).toBeNull()
  })
})

describe('TokenField: its look', () => {
  const rules = parseCss([{ part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') }])
  const find = (selector: string, media?: string) => rules.filter(rule => rule.opened.includes(selector) && (media ? inMedia(rule, media) : rule.at.length === 0))
  const decl = (selector: string, name: string, media?: string) => find(selector, media).map(rule => rule.decls.get(name)).find(Boolean)

  it('rings a focused token in the focus ring’s colour', () => {
    expect(decl('.desk-token:focus-visible', 'outline')).toBe('2px solid var(--desk-focus-ring)')
  })

  it('wraps its tokens, and grows to a limit, then scrolls', () => {
    expect(decl('.desk-token-field', 'flex-wrap')).toBe('wrap')
    expect(decl('.desk-token-field', 'max-height')).toBeTruthy()
    expect(decl('.desk-token-field[data-overflow]', 'overflow-y')).toBe('auto')
    expect(decl('.desk-token-field', 'overflow-y')).toBeUndefined()
  })

  it('draws a bad token in the bad colour, and a dashed edge in forced colours', () => {
    expect(decl('.desk-token[data-invalid]:not([data-selected])', 'color')).toBe('var(--desk-bad)')
    expect(decl('.desk-token[data-invalid]', 'border-style', 'forced-colors')).toBe('dashed')
  })

  it('fills a selected token with Highlight in forced colours, out of the palette', () => {
    expect(decl('.desk-token[data-selected]', 'background', 'forced-colors')).toBe('Highlight')
    expect(decl('.desk-token[data-selected]', 'forced-color-adjust', 'forced-colors')).toBe('none')
  })

  it('makes a token and the text a finger tall on a coarse pointer, and keeps the chip’s 44px ×', () => {
    expect(decl('.desk-token', 'min-height', 'pointer: coarse')).toBe('max(44px, var(--desk-control-height-small))')
    expect(find('.desk-chip-remove::after', 'pointer: coarse').length).toBeGreaterThan(0)
  })

  it('shows hover on a suggestion apart from the keyboard’s highlight', () => {
    expect(decl('.desk-token-suggestion:hover:not([data-active])', 'background')).toMatch(/var\(--desk-ink\)/)
  })
})

/*
 * A token tinted with its item's colour (desk#488): the colour set on the token as --desk-tint, a pale fill worked out
 * from it (its contrast is measured in lightLayers.test.ts), the token's accent still the app's. Never on a bad,
 * selected or focused token.
 */
describe('TokenField: tokenTint', () => {
  const rules = parseCss([{ part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') }])
  const TINTS: Record<string, string> = { 'ada@example.org': '#e11d48', 'alan@example.org': '#ffd60a' }
  const tokenTint = (person: Person) => TINTS[person.address]
  const tintOf = (element: Element) => (element as HTMLElement).style.getPropertyValue('--desk-tint')
  const accentOf = (element: Element) => (element as HTMLElement).style.getPropertyValue('--desk-accent')

  it('sets the item’s colour on its token as its tint, leaves its accent the app’s, and marks it tinted', () => {
    mount({ initial: [ADA, ALAN], tokenTint })
    expect(tintOf(token('Ada'))).toBe('#e11d48')
    expect(tintOf(token('Alan'))).toBe('#ffd60a')
    expect(tokens().map(accentOf)).toEqual(['', ''])
    expect(tokens().map(t => t.hasAttribute('data-tint'))).toEqual([true, true])
  })

  it('leaves a token as it is today when tokenTint gives undefined, or isn’t given', () => {
    mount({ initial: [ADA, GRACE], tokenTint })
    const grace = token('Grace')
    expect(grace.hasAttribute('style')).toBe(false)
    expect(grace.hasAttribute('data-tint')).toBe(false)
    cleanup()
    mount({ initial: [ADA] })
    expect(token('Ada').hasAttribute('style')).toBe(false)
    expect(token('Ada').hasAttribute('data-tint')).toBe(false)
  })

  it('never tints a bad token, so the bad colour and its mark stay apart', async () => {
    const { user } = mount({ suggest: NONE, tokenTint: () => '#2f7ff0' })
    await user.click(field())
    await user.keyboard('ada{Enter}')
    const bad = token('ada')
    expect(bad.hasAttribute('data-invalid')).toBe(true)
    expect(tintOf(bad)).toBe('')
    expect(bad.hasAttribute('data-tint')).toBe(false)
  })

  it('drops the tint from a selected and a focused token, so the selected fill and the focus ring are Desk’s own', async () => {
    const { user } = mount({ initial: [ADA, ALAN], tokenTint })
    await user.click(token('Ada'))
    const ada = token('Ada')
    expect(ada.hasAttribute('data-selected')).toBe(true)
    expect(document.activeElement).toBe(ada)
    expect(tintOf(ada)).toBe('')
    expect(ada.hasAttribute('data-tint')).toBe(false)
    expect(tintOf(token('Alan'))).toBe('#ffd60a')
    // A letter typed goes to the text, the selection gone and the focus with it: tinted again.
    await user.keyboard('x')
    expect(document.activeElement).toBe(field())
    expect(tintOf(token('Ada'))).toBe('#e11d48')
  })

  it('gives the tint a fill only: the selected fill beats it, and the focus ring and the bad colour are left alone', () => {
    const tint = rules.filter(rule => rule.opened.includes('.desk-token[data-tint]') && rule.at.length === 0)
    expect(tint.length).toBeGreaterThan(0)
    for (const rule of tint) expect([...rule.decls.keys()]).toEqual(['background-image'])
    const li = document.createElement('li')
    li.className = 'desk-chip desk-token desk-accent-filled'
    li.setAttribute('data-tint', '')
    expect(winner(rules, li, 'background-image')?.opened).toContain('.desk-token[data-tint]')
    // The selected fill is a later `background`, which resets the tint's layer.
    li.setAttribute('data-selected', '')
    const selectedFill = winner(rules, li, 'background')!
    expect(selectedFill.opened).toContain('.desk-token[data-selected]')
    expect(selectedFill.order).toBeGreaterThan(tint[0]!.order)
  })

  // A colour the browser can't read ('not-a-colour', '' or 'none'), or a browser without relative colour, makes the mix
  // invalid where it is used, which drops the whole declaration: the tint is a layer over the chip's own surface, so that
  // surface stays, not a see-through token.
  it('leaves a token the chip’s own surface when its colour can’t be read, the tint a layer over it', () => {
    const li = document.createElement('li')
    li.className = 'desk-chip desk-token'
    li.setAttribute('data-tint', '')
    expect(winner(rules.filter(rule => rule.at.length === 0), li, 'background')?.decls.get('background')).toBe('var(--desk-surface)')
    const layer = winner(rules, li, 'background-image')?.decls.get('background-image') ?? ''
    expect(layer).toMatch(/^linear-gradient\(color-mix\(in srgb, oklch\(from var\(--desk-tint\) .+\) \d+%, var\(--desk-surface\)\) 0 0\)$/)
  })

  it('leaves a token untinted when tokenTint gives an empty string', () => {
    mount({ initial: [ADA], tokenTint: () => '' })
    expect(token('Ada').hasAttribute('style')).toBe(false)
    expect(token('Ada').hasAttribute('data-tint')).toBe(false)
  })

  // The tint is read by its own rule alone: everything else on a tinted token that reads the accent (its drop bar, its
  // drag light, its ring, and any rule added later) has the app's, as the token leaves --desk-accent alone (desk#488).
  it('reads the tint in its own rule alone, so the rest of a tinted token keeps the app’s accent', () => {
    const all = parseCss(readdirSync('src/css', { recursive: true }).filter(file => file.endsWith('.css')).map(file => ({ part: file, css: readFileSync(`src/css/${file}`, 'utf8') })))
    expect(all.filter(rule => [...rule.decls.values()].some(decl => decl.includes('--desk-tint'))).map(rule => rule.selectors.join(', '))).toEqual(['.desk-token[data-tint]'])
  })

  // A drop bar is a mark (HIG §2), the app's accent.
  it('draws a tinted token’s drop bar in the app’s mark, not the item’s colour', () => {
    const bars = rules.filter(rule => rule.opened.some(s => s.startsWith('.desk-token[data-desk-drop][data-over]')) && rule.at.length === 0)
    expect(bars).toHaveLength(2)
    for (const rule of bars) expect(rule.decls.get('box-shadow')).toMatch(/^-?3px 0 0 0 var\(--desk-accent-mark\)$/)
  })

  // And the tint it lights up in under a drag: a drop target's (apps.css), from the token's accent, which is the app's;
  // its `background` comes after the tint's layer, so resets it.
  it('lights a tinted token up under a drag in the app’s accent, as any drop target, not the item’s colour', () => {
    const apps = parseCss([{ part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') }, { part: 'apps', css: readFileSync('src/css/apps.css', 'utf8') }])
      .filter(rule => rule.at.length === 0)
    const li = document.createElement('li')
    li.className = 'desk-chip desk-token'
    for (const name of ['data-tint', 'data-desk-drop', 'data-over']) li.setAttribute(name, '')
    const light = winner(apps, li, 'background')!
    expect(light.opened).toEqual(['[data-desk-drop][data-over]'])
    expect(light.decls.get('background')).toBe('color-mix(in srgb, var(--desk-accent) 12%, transparent)')
    const layer = winner(apps, li, 'background-image')!
    expect(layer.opened).toContain('.desk-token[data-tint]')
    expect(beats({ selector: '[data-desk-drop][data-over]', order: light.order }, { selector: '.desk-token[data-tint]', order: layer.order })).toBe(true)
  })

  it('drops the tint under forced colours, as other fills do', () => {
    expect(rules.filter(rule => rule.opened.includes('.desk-token[data-tint]') && inMedia(rule, 'forced-colors')).map(rule => rule.decls.get('background'))).toEqual(['Canvas'])
  })
})

/*
 * Review findings (desk#462): equal items, focus when a focused token goes, a list reopened for other text, and a Tab
 * that took a suggestion but moved no focus.
 */

const parseTags = (text: string) => text.split(/[,;\n]/).map(s => s.trim()).filter(Boolean)
const same = (s: string) => s
const TAGS = ['red', 'green', 'blue']
const suggestTags = (text: string) => TAGS.filter(t => t.includes(text))

describe('TokenField: equal items', () => {
  beforeEach(() => {
    Element.prototype.setPointerCapture = () => {}
  })
  const move = (x: number, y: number) =>
    act(() => void document.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, bubbles: true, cancelable: true })))
  const release = (x: number, y: number) => act(() => void document.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: y, bubbles: true })))

  function Fields() {
    const [a, setA] = useState(['x', 'y', 'x'])
    const [b, setB] = useState<string[]>([])
    const props = { parse: parseTags, format: same }
    return (
      <DragProvider>
        <TokenField<string> label="A" value={a} onChange={setA} {...props} />
        <TokenField<string> label="B" value={b} onChange={setB} {...props} />
        <output data-testid="a">{a.join('|')}</output>
        <output data-testid="b">{b.join('|')}</output>
      </DragProvider>
    )
  }
  const tokensIn = (name: string) => within(screen.getByRole('list', { name })).getAllByRole('listitem')

  it('dragging one of two equal tokens to another field takes only that one', () => {
    render(<Fields />)
    fireEvent.pointerDown(tokensIn('A')[0]!, { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    document.elementFromPoint = () => screen.getByRole('group', { name: 'B' })
    move(200, 200)
    release(200, 200)
    expect(screen.getByTestId('b').textContent).toBe('x')
    expect(screen.getByTestId('a').textContent).toBe('y|x')
  })

  it('reordering one of two equal tokens within a field keeps both', () => {
    render(<Fields />)
    fireEvent.pointerDown(tokensIn('A')[2]!, { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    document.elementFromPoint = () => tokensIn('A')[1]!
    move(200, 200)
    release(200, 200)
    expect(screen.getByTestId('a').textContent).toBe('x|x|y')
  })

  it('a drop that takes the focused token leaves the focus on the one before it', () => {
    render(<Fields />)
    act(() => tokensIn('A')[2]!.focus())
    fireEvent.pointerDown(tokensIn('A')[2]!, { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    document.elementFromPoint = () => screen.getByRole('group', { name: 'B' })
    move(200, 200)
    release(200, 200)
    expect(screen.getByTestId('a').textContent).toBe('x|y')
    expect(document.activeElement).toBe(tokensIn('A')[1])
  })
})

describe('TokenField: focus when a token goes', () => {
  function Menu({ initial }: { readonly initial: string[] }) {
    const [v, setV] = useState(initial)
    return (
      <TokenField<string>
        label="Tags"
        value={v}
        onChange={setV}
        parse={parseTags}
        format={same}
        tokenMenu={item => [menuAction('Remove', () => setV(current => current.filter(x => x !== item)))]}
      />
    )
  }
  const tagToken = (name: string) => within(screen.getByRole('list', { name: 'Tags' })).getByRole('listitem', { name })
  const removeByMenu = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
    await user.click(tagToken(name))
    fireEvent.keyDown(tagToken(name), { key: 'F10', shiftKey: true })
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Remove' }))
  }

  it('removing the only token from its menu leaves the focus in the field, not on <body>', async () => {
    const user = userEvent.setup()
    render(<Menu initial={['red']} />)
    await removeByMenu(user, 'red')
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Tags' }))
  })

  it('removing the last token from its menu moves the focus to the one before it', async () => {
    const user = userEvent.setup()
    render(<Menu initial={['red', 'green']} />)
    await removeByMenu(user, 'green')
    expect(document.activeElement).toBe(tagToken('red'))
  })

  it('removing a token from its menu leaves the focus on the one now in its place', async () => {
    const user = userEvent.setup()
    render(<Menu initial={['red', 'green']} />)
    await removeByMenu(user, 'red')
    expect(document.activeElement).toBe(tagToken('green'))
  })

  it('removing a focused token with Delete or Backspace leaves the focus in the text', async () => {
    const { user } = mount({ initial: [ADA, ALAN] })
    await user.click(token('Alan'))
    await user.keyboard('{Delete}')
    expect(document.activeElement).toBe(field())
    await user.click(token('Ada'))
    await user.keyboard('{Backspace}')
    expect(value()).toBe('')
    expect(document.activeElement).toBe(field())
  })
})

describe('TokenField: a list reopened by the arrows is for the text there', () => {
  function One() {
    const [v, setV] = useState(['red', 'blue'])
    return <TokenField<string> label="Tags" value={v} onChange={setV} parse={parseTags} format={same} suggest={suggestTags} />
  }
  it('↓ in a token being edited never reopens the list made for the main text: it asks for the text being edited', async () => {
    const user = userEvent.setup()
    render(<One />)
    await user.click(screen.getByRole('combobox', { name: 'Tags' }))
    await user.keyboard('gre')
    expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['green'])
    await user.dblClick(within(screen.getByRole('list', { name: 'Tags' })).getByRole('listitem', { name: 'red' }))
    expect(screen.queryByRole('listbox')).toBeNull()
    await user.keyboard('{ArrowDown}')
    expect(screen.queryAllByRole('option').map(o => o.textContent)).toEqual(['red'])
  })

  it('↓ after an answer Escape dropped asks again, never reopening the list for older text', async () => {
    const answers: Record<string, (people: Person[]) => void> = {}
    const { user } = mount({ suggest: text => new Promise<Person[]>(resolve => (answers[text] = resolve)) })
    await user.click(field())
    await user.keyboard('a')
    await act(async () => answers.a!([ADA, ALAN, GRACE]))
    await user.keyboard('l')
    await user.keyboard('{Escape}')
    const dropped = answers.al!
    await act(async () => dropped([ALAN]))
    expect(screen.queryByRole('listbox')).toBeNull()
    await user.keyboard('{ArrowDown}')
    expect(screen.queryByRole('listbox')).toBeNull()
    await act(async () => answers.al!([ALAN]))
    expect(options().map(option => option.textContent)).toEqual([`Alan${fullText(ALAN)}`])
    expect(highlighted()).toHaveLength(0)
  })
})

describe('TokenField: a Tab that moved no focus', () => {
  it.each([
    ['↑ to no highlight', '{ArrowUp}'],
    ['Escape', '{Escape}'],
  ])('then %s, then leaving: the text as typed, never the suggestion Tab saw', async (_, keys) => {
    const { user } = mount({ initial: [ADA, ALAN] })
    await user.dblClick(token('Ada'))
    await user.clear(screen.getByRole('combobox', { name: 'Edit Ada' }))
    await highlight(user, 'gr')
    // A focus trap with one stop: Tab moves the focus nowhere.
    const hold = (event: KeyboardEvent) => event.key === 'Tab' && event.preventDefault()
    document.addEventListener('keydown', hold)
    try {
      await user.keyboard('{Tab}')
    } finally {
      document.removeEventListener('keydown', hold)
    }
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Edit Ada' }))
    await user.keyboard(keys)
    await user.click(screen.getByRole('button', { name: 'After' }))
    expect(value()).toBe(['gr', fullText(ALAN)].join(' | '))
  })
})

const WORDS = ['apple', 'avocado', 'banana', 'cherry', 'date']
const suggestWords = (text: string) => WORDS.filter(w => w.startsWith(text))

describe('TokenField: state follows its token, not its place', () => {
  beforeEach(() => {
    Element.prototype.setPointerCapture = () => {}
  })
  const move = (x: number, y: number) =>
    act(() => void document.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, bubbles: true, cancelable: true })))
  const release = (x: number, y: number) => act(() => void document.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: y, bubbles: true })))

  function IdFields({ initial }: { readonly initial: string[] }) {
    const [a, setA] = useState(initial)
    const [b, setB] = useState<string[]>([])
    const props = { parse: parseTags, format: same, suggest: suggestWords }
    return (
      <DragProvider>
        <TokenField<string> label="A" value={a} onChange={setA} {...props} />
        <TokenField<string> label="B" value={b} onChange={setB} {...props} />
        <output data-testid="a">{a.join('|')}</output>
        <output data-testid="b">{b.join('|')}</output>
      </DragProvider>
    )
  }
  const tokenIn = (field: string, name: string) => within(screen.getByRole('list', { name: field })).getByRole('listitem', { name })
  const dragOut = (name: string) => {
    fireEvent.pointerDown(tokenIn('A', name), { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    document.elementFromPoint = () => screen.getByRole('group', { name: 'B' })
    move(200, 200)
    release(200, 200)
  }

  it('a token dragged out from before the selected one leaves the selection on the same item', async () => {
    const user = userEvent.setup()
    render(<IdFields initial={['p', 'q', 'r', 's']} />)
    await user.click(tokenIn('A', 'r'))
    expect(tokenIn('A', 'r').hasAttribute('data-selected')).toBe(true)
    dragOut('p')
    expect(screen.getByTestId('a').textContent).toBe('q|r|s')
    // Fails: the selection (and the focus) moved onto 's', which the person never chose; Delete would now remove it.
    expect(tokenIn('A', 's').hasAttribute('data-selected')).toBe(false)
    expect(tokenIn('A', 'r').hasAttribute('data-selected')).toBe(true)
  })

  it('a token dragged out from before the one being edited keeps the edit, and a later suggestion click replaces nothing', async () => {
    const user = userEvent.setup()
    render(<IdFields initial={['p', 'q', 'r']} />)
    await user.dblClick(tokenIn('A', 'q'))
    const editor = screen.getByRole('combobox', { name: 'Edit q' })
    await user.clear(editor)
    await user.keyboard('q2')
    // A press on another token doesn't take the focus from the edit (its mousedown is prevented), so it can be dragged.
    dragOut('p')
    expect(screen.getByTestId('b').textContent).toBe('p')
    // Fails: the editor is gone (editing.at no longer matches), its typed text lost, `editing` stuck non-null.
    const stillEditing = screen.queryByRole('combobox', { name: 'Edit q' })
    // Then: type in the main text and click a suggestion.
    await user.click(screen.getByRole('combobox', { name: 'A' }))
    await user.keyboard('ban')
    await user.click(screen.getByRole('option', { name: 'banana' }))
    // Fails: the click went through finishEdit and replaced 'q' with 'banana' instead of adding it.
    expect(screen.getByTestId('a').textContent).toMatch(/q/)
    expect(stillEditing).not.toBeNull()
  })
})


describe('reconcileIds', () => {
  const counter = (start: number) => {
    let next = start
    return () => ++next
  }
  const a = { n: 'a' }
  const b = { n: 'b' }
  const c = { n: 'c' }
  const copy = <T extends object>(item: T): T => ({ ...item })

  it('keeps the ids of equal items, each at its own place', () => {
    expect(reconcileIds(['x', 'y', 'x'], { items: ['x', 'y', 'x'], ids: [1, 2, 3] }, counter(3))).toEqual([1, 2, 3])
  })

  it('follows the same objects when they are reordered', () => {
    expect(reconcileIds([c, a, b], { items: [a, b, c], ids: [1, 2, 3] }, counter(3))).toEqual([3, 1, 2])
  })

  it('takes an equal item at the same place first, then the first one free', () => {
    expect(reconcileIds(['y', 'x', 'x'], { items: ['x', 'y', 'x'], ids: [1, 2, 3] }, counter(3))).toEqual([2, 1, 3])
  })

  it('drops the ids of items gone', () => {
    expect(reconcileIds([a, c], { items: [a, b, c], ids: [1, 2, 3] }, counter(3))).toEqual([1, 3])
  })

  it('matches items the app made anew by their place', () => {
    expect(reconcileIds([a, b, c].map(copy), { items: [a, b, c], ids: [1, 2, 3] }, counter(3))).toEqual([1, 2, 3])
  })

  it('matches one made anew in place only where no other item took that place’s id, else gives a new id', () => {
    const d = { n: 'd' }
    expect(reconcileIds([a, copy(b), d, c], { items: [a, b, c], ids: [1, 2, 3] }, counter(3))).toEqual([1, 2, 4, 3])
  })

  it('matches an app’s normalised copy of what the field proposed against that proposal', () => {
    // The field proposed [c, a] with ids [3, 1]; the app gave back copies.
    expect(reconcileIds([copy(c), copy(a)], { items: [c, a], ids: [3, 1] }, counter(3))).toEqual([3, 1])
  })

  it('follows items made anew and reordered by `itemKey`', () => {
    const key = (item: { n: string }) => item.n
    expect(reconcileIds([copy(c), copy(a), copy(b)], { items: [a, b, c], ids: [1, 2, 3] }, counter(3), key)).toEqual([3, 1, 2])
  })

  it('gives a new id to an item `itemKey` doesn’t match, even in another’s place: a different key is a different item', () => {
    const key = (item: { n: string }) => item.n
    const renamed = { n: 'b2' }
    expect(reconcileIds([copy(a), renamed, copy(c), { n: 'e' }], { items: [a, b, c], ids: [1, 2, 3] }, counter(3), key)).toEqual([1, 4, 3, 5])
  })

  it('makes new ids for a first value', () => {
    expect(reconcileIds(['x', 'y'], { items: [], ids: [] }, counter(0))).toEqual([1, 2])
  })

  /** The quadratic matching this replaced (desk#470), kept as the reference the linear one must agree with. */
  function quadratic<T>(next: readonly T[], prev: { items: readonly T[]; ids: readonly number[] }, fresh: () => number, itemKey?: (item: T) => string | number): number[] {
    const ids: (number | undefined)[] = []
    const used = new Set<number>()
    const match = (same: (old: T, item: T) => boolean, anywhere = true) =>
      next.forEach((item, i) => {
        if (ids[i] !== undefined) return
        const at = i < prev.items.length && !used.has(i) && same(prev.items[i] as T, item) ? i : anywhere ? prev.items.findIndex((old, j) => !used.has(j) && same(old, item)) : -1
        if (at < 0) return
        used.add(at)
        ids[i] = prev.ids[at]
      })
    match(Object.is)
    if (itemKey) match((old, item) => Object.is(itemKey(old), itemKey(item)))
    else match(() => true, false)
    return next.map((_, i) => ids[i] ?? fresh())
  }

  it('matches as the quadratic way did, for any lists: duplicates, NaN, 0 and -0, with a key and without (desk#470)', () => {
    let seed = 470
    const random = (n: number) => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0), Math.floor((seed / 2 ** 32) * n))
    const objects = [a, b, c, copy(a), copy(b)]
    const values: unknown[] = ['x', 'y', 'x', 0, -0, NaN, 1, ...objects]
    const keyOf = (item: unknown) => (typeof item === 'object' && item ? (item as { n: string }).n : String(item))
    for (let run = 0; run < 2000; run++) {
      const prevItems = Array.from({ length: random(8) }, () => values[random(values.length)])
      const next = Array.from({ length: random(8) }, () => (random(3) ? prevItems[random(prevItems.length || 1)] : values[random(values.length)]) ?? 'z')
      const prev = { items: prevItems, ids: prevItems.map((_, i) => i + 1) }
      for (const key of [undefined, keyOf]) {
        expect(reconcileIds(next, prev, counter(100), key), JSON.stringify({ prevItems, next, key: !!key })).toEqual(quadratic(next, prev, counter(100), key))
      }
    }
  })

  it('settles a pasted list of 20,000 in linear time, by identity and by key (desk#470)', () => {
    const items = Array.from({ length: 20_000 }, (_, i) => ({ n: `person${i}@example.com` }))
    const prev = { items, ids: items.map((_, i) => i + 1) }
    const start = performance.now()
    // Reversed: no token at its own place, so each is found among the rest.
    const byIdentity = reconcileIds([...items].reverse(), prev, counter(0))
    const byKey = reconcileIds(items.map(copy).reverse(), prev, counter(0), item => item.n)
    // And many of the same, none at its own place: two keys with 10,000 places each, taken in turn.
    const was = Array.from({ length: 20_000 }, (_, i) => (i % 2 ? 'y@example.com' : 'x@example.com'))
    const now = was.map(address => (address === 'x@example.com' ? 'y@example.com' : 'x@example.com'))
    const byPlaces = reconcileIds(now, { items: was, ids: was.map((_, i) => i + 1) }, counter(0))
    const took = performance.now() - start
    expect(byIdentity[0]).toBe(20_000)
    expect(byKey[19_999]).toBe(1)
    expect(byPlaces.slice(0, 4)).toEqual([2, 1, 4, 3])
    // All three take about 30 ms; the quadratic way took seconds, and scanning a key's places from its first each time
    // (no cursor) over half a second for the last alone.
    expect(took).toBeLessThan(250)
  })
})

describe('TokenField: ids through changes from outside', () => {
  let outside: { readonly set: (change: (people: Person[]) => Person[]) => void; readonly tick: () => void }
  function App({ initial, recreate = false, ...props }: Props & { readonly initial: Person[]; readonly recreate?: boolean }) {
    const [people, setPeople] = useState(initial)
    const [, setTick] = useState(0)
    outside = { set: change => act(() => setPeople(change)), tick: () => act(() => setTick(t => t + 1)) }
    // An app that makes its items anew each time it draws.
    const shown = recreate ? people.map(person => ({ ...person })) : people
    return (
      <>
        <TokenField<Person> label="To" value={shown} onChange={setPeople} parse={parse} format={format} fullText={fullText} validate={validate} suggest={suggest} {...props} />
        <button type="button">After</button>
        <output data-testid="value">{people.map(fullText).join(' | ')}</output>
      </>
    )
  }
  const selected = () => tokens().map(t => t.hasAttribute('data-selected'))
  const rotate = ([first, ...rest]: Person[]) => [...rest, first!]

  it('selects one of two equal items, not the other', async () => {
    const user = userEvent.setup()
    render(<TokenField<string> label="To" value={['x', 'y', 'x']} onChange={() => {}} parse={parseTags} format={same} />)
    await user.click(tokens()[2]!)
    expect(selected()).toEqual([false, false, true])
    expect(document.activeElement).toBe(tokens()[2])
  })

  it('edits the second of two equal items in its place', async () => {
    const user = userEvent.setup()
    function Tags() {
      const [v, setV] = useState(['x', 'y', 'x'])
      return (
        <>
          <TokenField<string> label="To" value={v} onChange={setV} parse={parseTags} format={same} />
          <output data-testid="value">{v.join('|')}</output>
        </>
      )
    }
    render(<Tags />)
    await user.dblClick(tokens()[2]!)
    await user.keyboard('{Control>}a{/Control}z{Enter}')
    expect(value()).toBe('x|y|z')
  })

  it('keeps the selection, the focus and an edit while the app makes its items anew each time it draws', async () => {
    const user = userEvent.setup()
    render(<App initial={[ADA, ALAN, GRACE]} recreate suggest={NONE} />)
    await user.click(token('Alan'))
    outside.tick()
    expect(selected()).toEqual([false, true, false])
    expect(document.activeElement).toBe(token('Alan'))
    await user.dblClick(token('Grace'))
    const editor = screen.getByRole('combobox', { name: 'Edit Grace' })
    await user.clear(editor)
    await user.keyboard('g@x.org')
    outside.tick()
    expect(screen.getByRole('combobox', { name: 'Edit Grace' })).toHaveProperty('value', 'g@x.org')
    await user.keyboard('{Enter}')
    expect(value()).toBe([fullText(ADA), fullText(ALAN), 'g@x.org'].join(' | '))
  })

  it('keeps an edit, its text and its focus as its token moves, and puts it back where the token is now', async () => {
    const user = userEvent.setup()
    render(<App initial={[ADA, ALAN, GRACE]} suggest={NONE} />)
    await user.dblClick(token('Alan'))
    await user.clear(screen.getByRole('combobox', { name: 'Edit Alan' }))
    await user.keyboard('al@x.org')
    outside.set(rotate)
    const editor = screen.getByRole('combobox', { name: 'Edit Alan' })
    expect(editor).toHaveProperty('value', 'al@x.org')
    expect(document.activeElement).toBe(editor)
    await user.keyboard('{Enter}')
    expect(value()).toBe(['al@x.org', fullText(GRACE), fullText(ADA)].join(' | '))
  })

  it('keeps the selection on its items as they move, made anew and matched by itemKey; Delete removes those', async () => {
    const user = userEvent.setup()
    render(<App initial={[ADA, ALAN, GRACE]} recreate itemKey={person => person.address} />)
    await user.click(token('Ada'))
    await user.keyboard('{Shift>}')
    await user.click(token('Alan'))
    await user.keyboard('{/Shift}')
    outside.set(rotate)
    // Alan, Grace, Ada: the two selected are no longer side by side.
    expect(selected()).toEqual([true, false, true])
    expect(screen.getByText('2 selected')).toBeTruthy()
    act(() => token('Alan').focus())
    await user.keyboard('{Delete}')
    expect(value()).toBe(fullText(GRACE))
  })

  it('keeps an edit when a token after it is dragged out, and puts it back in place', async () => {
    Element.prototype.setPointerCapture = () => {}
    const user = userEvent.setup()
    function Two() {
      const [a, setA] = useState(['p', 'q', 'r'])
      const [b, setB] = useState<string[]>([])
      return (
        <DragProvider>
          <TokenField<string> label="A" value={a} onChange={setA} parse={parseTags} format={same} />
          <TokenField<string> label="B" value={b} onChange={setB} parse={parseTags} format={same} />
          <output data-testid="a">{a.join('|')}</output>
          <output data-testid="b">{b.join('|')}</output>
        </DragProvider>
      )
    }
    render(<Two />)
    const inA = (name: string) => within(screen.getByRole('list', { name: 'A' })).getByRole('listitem', { name })
    await user.dblClick(inA('q'))
    await user.keyboard('{Control>}a{/Control}q2')
    fireEvent.pointerDown(inA('r'), { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    document.elementFromPoint = () => screen.getByRole('group', { name: 'B' })
    act(() => void document.dispatchEvent(new PointerEvent('pointermove', { clientX: 200, clientY: 200, bubbles: true, cancelable: true })))
    act(() => void document.dispatchEvent(new PointerEvent('pointerup', { clientX: 200, clientY: 200, bubbles: true })))
    expect(screen.getByTestId('b').textContent).toBe('r')
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Edit q' }))
    await user.keyboard('{Enter}')
    expect(screen.getByTestId('a').textContent).toBe('p|q2')
  })

  it('passes the focus of a token removed from outside to the one now in its place', async () => {
    const user = userEvent.setup()
    render(<App initial={[ADA, ALAN, GRACE]} />)
    await user.click(token('Alan'))
    outside.set(people => people.filter(person => person !== ALAN))
    expect(document.activeElement).toBe(token('Grace'))
  })

  it('ends an edit whose token is removed from outside: nothing put back, its text left in the field uncommitted', async () => {
    const user = userEvent.setup()
    const changed = vi.fn()
    render(<App initial={[ADA, ALAN, GRACE]} suggest={NONE} onChange={changed} />)
    await user.dblClick(token('Alan'))
    await user.clear(screen.getByRole('combobox', { name: 'Edit Alan' }))
    await user.keyboard('zed')
    outside.set(people => people.filter(person => person !== ALAN))
    expect(screen.queryByRole('combobox', { name: /^Edit/ })).toBeNull()
    expect(value()).toBe([fullText(ADA), fullText(GRACE)].join(' | '))
    expect(field()).toHaveProperty('value', 'zed')
    expect(document.activeElement).toBe(field())
    // The caret at the end, to go on typing.
    expect(field().selectionStart).toBe(3)
    expect(changed).not.toHaveBeenCalled()
  })

  describe('the clipboard, late', () => {
    const clipboard = (type: 'cut' | 'paste', text = '') => {
      const data = new Map<string, string>([['text/plain', text]])
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'clipboardData', { value: { setData: (kind: string, v: string) => data.set(kind, v), getData: (kind: string) => data.get(kind) ?? '' } })
      act(() => void document.dispatchEvent(event))
      return data
    }

    it('cuts the tokens selected at the key, even if they moved before the cut landed', async () => {
      const user = userEvent.setup()
      render(<App initial={[ADA, ALAN, GRACE]} />)
      await user.click(token('Ada'))
      fireEvent.keyDown(document.activeElement!, { key: 'x', ctrlKey: true })
      outside.set(rotate)
      expect(clipboard('cut').get('text/plain')).toBe(fullText(ADA))
      expect(value()).toBe([fullText(ALAN), fullText(GRACE)].join(' | '))
    })

    it('pastes over the tokens selected at the key, even if others went before the paste landed', async () => {
      const user = userEvent.setup()
      render(<App initial={[ADA, ALAN, GRACE]} />)
      await user.click(token('Alan'))
      fireEvent.keyDown(document.activeElement!, { key: 'v', ctrlKey: true })
      outside.set(people => people.filter(person => person !== ADA))
      clipboard('paste', 'b@x.org')
      expect(value()).toBe(['b@x.org', fullText(GRACE)].join(' | '))
    })
  })

  it('a suggestion clicked after its edit is gone commits nothing', async () => {
    const user = userEvent.setup()
    const changed = vi.fn()
    render(<App initial={[ADA, ALAN]} onChange={changed} />)
    await user.dblClick(token('Alan'))
    await user.clear(screen.getByRole('combobox', { name: 'Edit Alan' }))
    await user.keyboard('gr')
    const option = screen.getByRole('option', { name: /Grace/ })
    outside.set(people => people.filter(person => person !== ALAN))
    expect(screen.queryByRole('listbox')).toBeNull()
    fireEvent.click(option)
    expect(value()).toBe(fullText(ADA))
    expect(changed).not.toHaveBeenCalled()
  })

  it('an answer that comes after its edit is gone opens no list', async () => {
    const answers: Record<string, (people: Person[]) => void> = {}
    const user = userEvent.setup()
    render(<App initial={[ADA, ALAN]} suggest={text => new Promise<Person[]>(resolve => (answers[text] = resolve))} />)
    await user.dblClick(token('Alan'))
    await user.clear(screen.getByRole('combobox', { name: 'Edit Alan' }))
    await user.keyboard('gr')
    outside.set(people => people.filter(person => person !== ALAN))
    await act(async () => answers.gr!([GRACE]))
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(value()).toBe(fullText(ADA))
  })
})

describe('TokenField: a token’s menu acts on that token', () => {
  function Tags() {
    const [v, setV] = useState(['x', 'y', 'x'])
    return (
      <>
        <TokenField<string>
          label="Tags"
          value={v}
          onChange={setV}
          parse={parseTags}
          format={same}
          tokenMenu={(_, token) => [menuAction('Remove', token.remove), menuAction('Make it z', () => token.replace(['z']))]}
        />
        <output data-testid="value">{v.join('|')}</output>
      </>
    )
  }
  const tagTokens = () => within(screen.getByRole('list', { name: 'Tags' })).getAllByRole('listitem')
  const choose = async (user: ReturnType<typeof userEvent.setup>, at: number, action: string) => {
    await user.click(tagTokens()[at]!)
    fireEvent.keyDown(tagTokens()[at]!, { key: 'F10', shiftKey: true })
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: action }))
  }

  it('Remove on the second of two equal items removes that one', async () => {
    const user = userEvent.setup()
    render(<Tags />)
    await choose(user, 2, 'Remove')
    expect(screen.getByTestId('value').textContent).toBe('x|y')
  })

  it('replace on the first of two equal items replaces that one', async () => {
    const user = userEvent.setup()
    render(<Tags />)
    await choose(user, 0, 'Make it z')
    expect(screen.getByTestId('value').textContent).toBe('z|y|x')
  })
})

describe('TokenField: late and stale answers (review)', () => {
  const parseQ = (text: string) => parseTags(text).filter(s => s !== '???')
  let outside: { set: (f: (v: string[]) => string[]) => void; tick: () => void }
  function Tags({ initial, menu, suggest }: { initial: string[]; menu?: (ctx: TokenMenuContext<string>) => void; suggest?: (text: string) => string[] }) {
    const [v, setV] = useState(initial)
    const [, setTick] = useState(0)
    outside = { set: f => act(() => setV(f)), tick: () => act(() => setTick(t => t + 1)) }
    return (
      <>
        <TokenField<string>
          label="To"
          value={v}
          onChange={setV}
          parse={parseQ}
          format={same}
          {...(suggest && { suggest })}
          {...(menu && { tokenMenu: (_: string, ctx: TokenMenuContext<string>) => { menu(ctx); return [menuAction('Noop', () => {})] } })}
        />
        <button type="button">After</button>
        <output data-testid="value">{v.join('|')}</output>
      </>
    )
  }

  interface O { readonly n: string }
  let setObjs: (f: (v: O[]) => O[]) => void
  function Objs({ refuseFirst = false, keyed = false, later = false }: { refuseFirst?: boolean; keyed?: boolean; later?: boolean }) {
    const [v, setV] = useState<O[]>([{ n: 'a' }, { n: 'b' }])
    const [refused, setRefused] = useState(!refuseFirst)
    setObjs = f => act(() => setV(f))
    return (
      <>
        <TokenField<O>
          label="To"
          value={v}
          onChange={items => {
            if (!refused) return setRefused(true)
            if (later) void Promise.resolve().then(() => setV(items.map(o => ({ ...o }))))
            else setV(items)
          }}
          parse={t => parseTags(t).map(n => ({ n }))}
          format={o => o.n}
          {...(keyed && { itemKey: (o: O) => o.n })}
        />
        <output data-testid="value">{v.map(o => o.n).join('|')}</output>
      </>
    )
  }

  it('a late TokenMenuContext.replace, after its token is gone, adds nothing', async () => {
    const user = userEvent.setup()
    let ctx: TokenMenuContext<string> | null = null
    render(<Tags initial={['x', 'y']} menu={c => (ctx = c)} />)
    await user.click(tokens()[1]!)
    fireEvent.keyDown(tokens()[1]!, { key: 'F10', shiftKey: true })
    await user.keyboard('{Escape}')
    outside.set(v => v.filter(t => t !== 'y'))
    act(() => ctx!.replace(['z']))
    expect(value()).toBe('x')
  })

  it('an ignored proposal is not what a later outside change is matched against', async () => {
    const user = userEvent.setup()
    render(<Objs refuseFirst />)
    // The app refuses the removal of a: the field's proposal [b] is left behind.
    await user.click(screen.getByRole('button', { name: 'Remove a' }))
    expect(value()).toBe('a|b')
    await user.dblClick(tokens()[1]!)
    await user.keyboard('{Control>}a{/Control}b2')
    // The app rebuilds its items (a refetch): the same content, new objects, the same order.
    setObjs(v => v.map(o => ({ ...o })))
    await user.keyboard('{Enter}')
    expect(value()).toBe('a|b2')
  })

  it('an ignored proposal, then an outside rebuild with nothing done in the field since: each token keeps its id', () => {
    render(<Objs refuseFirst />)
    const before = tokens().map(t => t.getAttribute('data-token-id'))
    // A click with no press first: nothing the field counts as the person acting. The app refuses the removal of a.
    fireEvent.click(screen.getByRole('button', { name: 'Remove a' }))
    expect(value()).toBe('a|b')
    setObjs(v => v.map(o => ({ ...o })))
    expect(tokens().map(t => t.getAttribute('data-token-id'))).toEqual(before)
  })

  it('a refused move, then a refetch of the old order: the focus stays on the token the person focused', async () => {
    Element.prototype.setPointerCapture = () => {}
    const user = userEvent.setup()
    render(<Objs refuseFirst />)
    await user.click(tokens()[1]!)
    // b dragged before a; the app refuses the move, leaving the field's proposal [b, a] unanswered.
    fireEvent.pointerDown(tokens()[1]!, { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    document.elementFromPoint = () => tokens()[0]!
    act(() => void document.dispatchEvent(new PointerEvent('pointermove', { clientX: 200, clientY: 200, bubbles: true, cancelable: true })))
    act(() => void document.dispatchEvent(new PointerEvent('pointerup', { clientX: 200, clientY: 200, bubbles: true })))
    expect(value()).toBe('a|b')
    expect(document.activeElement?.getAttribute('aria-label')).toBe('b')
    setObjs(v => v.map(o => ({ ...o })))
    expect(document.activeElement?.getAttribute('aria-label')).toBe('b')
    await user.keyboard('{Delete}')
    expect(value()).toBe('a')
  })

  it('an answer that comes later, made anew in the proposed order, keeps the proposal’s ids: its keys match', async () => {
    const user = userEvent.setup()
    render(<Objs later />)
    const b = tokens()[1]!.getAttribute('data-token-id')
    await user.click(screen.getByRole('button', { name: 'Remove a' }))
    await act(async () => {})
    expect(value()).toBe('b')
    expect(tokens()[0]!.getAttribute('data-token-id')).toBe(b)
  })

  it('an edit whose text parses to nothing ends on blur, its token kept unchanged, and the main text’s list works', async () => {
    const user = userEvent.setup()
    render(<Tags initial={['x', 'y']} suggest={suggestWords} />)
    await user.dblClick(tokens()[1]!)
    await user.keyboard('{Control>}a{/Control}???')
    await user.click(screen.getByRole('button', { name: 'After' }))
    expect(screen.queryByRole('combobox', { name: 'Edit y' })).toBeNull()
    expect(value()).toBe('x|y')
    await user.click(field())
    await user.keyboard('ba')
    expect(screen.getByRole('option', { name: 'banana' })).toBeTruthy()
  })

  it('an edit whose token is removed while the text holds something: the text kept as it was, the edit’s dropped and announced', async () => {
    const user = userEvent.setup()
    render(<Tags initial={['x', 'y']} />)
    await user.click(field())
    await user.keyboard('c')
    await user.dblClick(tokens()[1]!)
    await user.keyboard('{Control>}a{/Control}zz')
    outside.set(v => v.filter(t => t !== 'y'))
    expect(field()).toHaveProperty('value', 'c')
    expect(screen.getByText('The item being edited was removed elsewhere.')).toBeTruthy()
    await user.keyboard('q')
    expect(field()).toHaveProperty('value', 'cq')
    expect(value()).toBe('x')
  })

  it('a re-render does not pull focus back into an edit after the person clicked away to the page', async () => {
    const user = userEvent.setup()
    render(<Tags initial={['x', 'y']} />)
    await user.dblClick(tokens()[1]!)
    await user.keyboard('{Control>}a{/Control}???')
    act(() => (document.activeElement as HTMLElement).blur())
    expect(document.activeElement).toBe(document.body)
    outside.tick()
    expect(document.activeElement).toBe(document.body)
  })

  it('with itemKey, a different item put in an edited token’s place does not inherit the edit', async () => {
    const user = userEvent.setup()
    render(<Objs keyed />)
    await user.dblClick(tokens()[1]!)
    await user.keyboard('{Control>}a{/Control}b2')
    // Another window replaces b with c (a different key) in the same place.
    setObjs(v => [v[0]!, { n: 'c' }])
    // b's edit ended; c is not being edited, and the edit's text waits in the field's text, uncommitted.
    expect(screen.queryByRole('combobox', { name: /^Edit/ })).toBeNull()
    expect(value()).toBe('a|c')
    expect(field()).toHaveProperty('value', 'b2')
  })

  const status = () => document.querySelector('.desk-token-status')!.textContent

  it('the dropped-edit notice is not said again, stale, after a multi-selection ends', async () => {
    const user = userEvent.setup()
    render(<Tags initial={['w', 'x', 'y']} />)
    await user.click(field())
    await user.keyboard('c')
    await user.dblClick(tokens()[2]!)
    await user.keyboard('{Control>}a{/Control}zz')
    outside.set(v => v.filter(t => t !== 'y'))
    expect(status()).toBe('The item being edited was removed elsewhere.')
    await user.click(tokens()[0]!)
    await user.keyboard('{Shift>}{ArrowRight}{/Shift}')
    expect(status()).toBe('2 selected')
    await user.keyboard('{ArrowLeft}')
    expect(tokens().filter(t => t.hasAttribute('data-selected'))).toHaveLength(1)
    expect(status()).toBe('')
  })

  it('the dropped-edit notice, said twice, is announced both times', async () => {
    const user = userEvent.setup()
    render(<Tags initial={['x', 'y', 'z']} />)
    await user.click(field())
    await user.keyboard('c')
    for (const round of [1, 2]) {
      await user.dblClick(tokens().at(-1)!)
      // Said, then cleared: the live region changes again for the same notice.
      expect(status()).toBe('')
      await user.keyboard('{Control>}a{/Control}zz')
      outside.set(v => v.slice(0, -1))
      expect(status(), `round ${round}`).toBe('The item being edited was removed elsewhere.')
    }
  })
})

describe('TokenField: an answer that comes later', () => {
  const tokensIn = (name: string) => within(screen.getByRole('list', { name })).queryAllByRole('listitem')
  function AsyncFields({ async: isAsync }: { readonly async: boolean }) {
    const [a, setA] = useState(['x', 'y', 'x'])
    const [b, setB] = useState<string[]>([])
    const later = (set: (v: string[]) => void) => (items: readonly string[]) =>
      isAsync ? void Promise.resolve().then(() => set([...items])) : set([...items])
    return (
      <DragProvider>
        <TokenField<string> label="A" value={a} onChange={later(setA)} parse={parseTags} format={same} />
        <TokenField<string> label="B" value={b} onChange={later(setB)} parse={parseTags} format={same} />
        <output data-testid="a">{a.join('|')}</output>
      </DragProvider>
    )
  }

  it.each([false, true])('a focused equal token dragged out passes the focus to the one now in its place (async onChange: %s)', async isAsync => {
    Element.prototype.setPointerCapture = () => {}
    render(<StrictMode><AsyncFields async={isAsync} /></StrictMode>)
    act(() => tokensIn('A')[0]!.focus())
    fireEvent.pointerDown(tokensIn('A')[0]!, { button: 0, clientX: 10, clientY: 10, pointerId: 1 })
    document.elementFromPoint = () => screen.getByRole('group', { name: 'B' })
    act(() => void document.dispatchEvent(new PointerEvent('pointermove', { clientX: 200, clientY: 200, bubbles: true, cancelable: true })))
    act(() => void document.dispatchEvent(new PointerEvent('pointerup', { clientX: 200, clientY: 200, bubbles: true })))
    await act(async () => {})
    expect(screen.getByTestId('a').textContent).toBe('y|x')
    expect(document.activeElement).toBe(tokensIn('A')[0])
  })
})

describe('TokenField: leaving the field, decided once focus settles (pass 8)', () => {
  const split = (t: string) => t.split(/[,;\n]/).map(s => s.trim()).filter(Boolean)
  const same = (s: string) => s
  const changes = vi.fn()
  beforeEach(() => changes.mockClear())
  function H({ initial, suggest }: { initial: string[]; suggest?: (t: string) => string[] }) {
    const [v, setV] = useState(initial)
    return (
      <>
        <TokenField<string>
          label="To"
          value={v}
          onChange={next => {
            changes(next)
            setV(next)
          }}
          parse={split}
          format={same}
          {...(suggest && { suggest })}
          tokenMenu={(_: string, t: TokenMenuContext<string>) => [menuAction('Remove', t.remove), menuAction('Nothing', () => {})]}
        />
        <button type="button">After</button>
        <output data-testid="value">{v.join(' | ')}</output>
      </>
    )
  }
  const settle = () => act(async () => void (await new Promise(resolve => setTimeout(resolve, 0))))
  const openMenu = (name: string) => fireEvent.keyDown(token(name), { key: 'F10', shiftKey: true })

  it('a field disabled while it holds text commits nothing when its text loses the focus', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<TokenField<string> label="To" value={['a']} onChange={changes} parse={split} format={same} />)
    await user.click(field())
    await user.keyboard('bob')
    rerender(<TokenField<string> label="To" value={['a']} onChange={changes} parse={split} format={same} disabled />)
    fireEvent.blur(field())
    act(() => (document.activeElement as HTMLElement | null)?.blur())
    await settle()
    expect(changes).not.toHaveBeenCalled()
  })

  it('switching windows mid-edit is not leaving: the edit stays open, with the focus in it', async () => {
    const user = userEvent.setup()
    render(<H initial={['a', 'b']} />)
    await user.dblClick(token('a'))
    const edit = screen.getByRole<HTMLInputElement>('combobox', { name: 'Edit a' })
    await user.keyboard('{Control>}a{/Control}zed@exa')
    // The window loses focus: the edit is blurred but stays the document's active element.
    fireEvent.blur(edit)
    await settle()
    expect(document.activeElement).toBe(edit)
    expect(changes).not.toHaveBeenCalled()
    expect(value()).toBe('a | b')
  })

  it('a press in the suggestion list, off any option, neither commits the text nor drops the focus', async () => {
    const user = userEvent.setup()
    render(<H initial={[]} suggest={t => ['carol', 'carla'].filter(s => s.startsWith(t))} />)
    await user.click(field())
    await user.keyboard('car')
    await settle()
    await user.pointer({ keys: '[MouseLeft]', target: screen.getByRole('listbox') })
    await settle()
    expect(document.activeElement).toBe(field())
    expect(changes).not.toHaveBeenCalled()
  })

  it('switching to another window is not leaving the field: half-typed text stays text', async () => {
    const user = userEvent.setup()
    render(<H initial={['a']} />)
    await user.click(field())
    await user.keyboard('bob@exa')
    // The window loses focus: the input is blurred but stays the document's active element.
    fireEvent.blur(field())
    await settle()
    expect(document.activeElement).toBe(field())
    expect(changes).not.toHaveBeenCalled()
    expect(value()).toBe('a')
  })

  it('opening a token menu is not leaving the field: typed text stays text', async () => {
    const user = userEvent.setup()
    render(<H initial={['a', 'b']} />)
    await user.click(field())
    await user.keyboard('bob{Home}{ArrowLeft}')
    expect(document.activeElement).toBe(token('b'))
    openMenu('b')
    await settle()
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(value()).toBe('a | b')
    expect(field().value).toBe('bob')
  })

  it('leaving the field from a token edit makes a token of the field text too', async () => {
    const user = userEvent.setup()
    render(<H initial={['a', 'b']} />)
    await user.click(field())
    await user.keyboard('bob')
    await user.dblClick(token('a'))
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Edit a')
    await user.click(screen.getByRole('button', { name: 'After' }))
    expect(value()).toBe('a | b | bob')
  })

  it('menu Remove keeps focus in the field', async () => {
    const user = userEvent.setup()
    render(<H initial={['a', 'b']} />)
    await user.click(token('a'))
    openMenu('a')
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Remove' }))
    expect(value()).toBe('b')
    expect(document.activeElement).not.toBe(document.body)
  })

  it('closing the token menu with Escape gives the focus back to the token and commits nothing', async () => {
    const user = userEvent.setup()
    render(<H initial={['a', 'b']} />)
    await user.click(field())
    await user.keyboard('bob{Home}{ArrowLeft}')
    openMenu('b')
    await settle()
    await user.keyboard('{Escape}')
    await settle()
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(token('b'))
    expect(changes).not.toHaveBeenCalled()
    expect(field().value).toBe('bob')
  })

  it('a menu action chosen, then leaving, commits the typed text once', async () => {
    const user = userEvent.setup()
    render(<H initial={['a', 'b']} />)
    await user.click(field())
    await user.keyboard('bob{Home}{ArrowLeft}')
    openMenu('b')
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Nothing' }))
    await settle()
    expect(changes).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'After' }))
    await settle()
    expect(changes).toHaveBeenCalledTimes(1)
    expect(value()).toBe('a | b | bob')
  })

  it('a right-click on a token with text typed commits nothing', async () => {
    const user = userEvent.setup()
    render(<H initial={['a', 'b']} />)
    await user.click(field())
    await user.keyboard('bob')
    await user.pointer({ keys: '[MouseRight]', target: token('a') })
    await settle()
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(changes).not.toHaveBeenCalled()
    expect(field().value).toBe('bob')
  })

  it('leaving by a click away while the token menu is open commits the typed text once', async () => {
    const user = userEvent.setup()
    render(<H initial={['a', 'b']} />)
    await user.click(field())
    await user.keyboard('bob{Home}{ArrowLeft}')
    openMenu('b')
    await settle()
    await user.click(screen.getByRole('button', { name: 'After' }))
    await settle()
    expect(screen.queryByRole('menu')).toBeNull()
    expect(changes).toHaveBeenCalledTimes(1)
    expect(value()).toBe('a | b | bob')
  })

  it('focus moving token → text → token never commits', async () => {
    const user = userEvent.setup()
    render(<H initial={['a', 'b']} />)
    await user.click(field())
    await user.keyboard('bob{Home}{ArrowLeft}')
    expect(document.activeElement).toBe(token('b'))
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(field())
    await user.keyboard('{Home}{ArrowLeft}')
    expect(document.activeElement).toBe(token('b'))
    await settle()
    expect(changes).not.toHaveBeenCalled()
    expect(field().value).toBe('bob')
  })

  it('leaving with an edit open and text typed: the edit finishes first, then the text becomes a token, none lost', async () => {
    const user = userEvent.setup()
    render(<H initial={['a', 'b']} />)
    await user.click(field())
    await user.keyboard('bob')
    await user.dblClick(token('a'))
    await user.keyboard('{Control>}a{/Control}z')
    await user.click(screen.getByRole('button', { name: 'After' }))
    await settle()
    expect(changes.mock.calls.map(call => call[0].join(' | '))).toEqual(['z | b', 'z | b | bob'])
    expect(value()).toBe('z | b | bob')
  })

  it('Tab out with a suggestion highlighted commits it once, and nothing else', async () => {
    const user = userEvent.setup()
    render(<H initial={[]} suggest={t => ['carol', 'carla'].filter(s => s.startsWith(t))} />)
    await user.click(field())
    await user.keyboard('car')
    await settle()
    await user.keyboard('{ArrowDown}{ArrowDown}{Tab}')
    await settle()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'After' }))
    expect(changes).toHaveBeenCalledTimes(1)
    expect(value()).toBe('carla')
  })
})

describe('TokenField: a command that acts on the form acts on what the field shows', () => {
  it('Send enabled by the typed text (onTextChange) sends the address typed into an empty To, by shortcut or command', async () => {
    const sends: string[][] = []
    const splitE = (t: string) => t.split(/[,;]/).map(s => s.trim()).filter(Boolean)
    function App() {
      const [to, setTo] = useState<string[]>([])
      const [typed, setTyped] = useState('')
      const can = to.length > 0 || typed.trim() !== ''
      useCommand('mail.send', () => sends.push(to), { at: 'app', endsEditing: true, enabled: can })
      return (
        <>
          <MenuBar menus={[{ id: 'm', label: 'Message', items: [menuAction('Send', () => sends.push(to), { endsEditing: true, shortcut: 'mod+enter', disabled: !can })] }]} />
          <TokenField<string> label="To" value={to} onChange={setTo} onTextChange={setTyped} parse={splitE} format={s => s} />
        </>
      )
    }
    const desk = createDesk()
    render(<DeskProvider desk={desk}><App /></DeskProvider>)
    const user = userEvent.setup()
    const field = screen.getByRole<HTMLInputElement>('combobox', { name: 'To' })
    await user.click(field)
    await user.keyboard('ada@x.org{Control>}{Enter}{/Control}')
    await user.keyboard('bo@x.org')
    act(() => void perform(desk, 'mail.send'))
    expect(sends).toEqual([['ada@x.org'], ['ada@x.org', 'bo@x.org']])
    expect(field.value).toBe('')
  })

  it('onTextChange hears the typed text, and the empty text once it becomes a token', async () => {
    const heard: string[] = []
    render(<TokenField<string> label="To" value={[]} onChange={() => {}} onTextChange={t => heard.push(t)} parse={t => [t]} format={s => s} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('combobox', { name: 'To' }))
    await user.keyboard('ab{Enter}')
    expect(heard).toEqual(['a', 'ab', ''])
  })

  it('a context menu Send marked endsEditing, chosen with text typed, sends the address typed', async () => {
    const sends: string[][] = []
    const splitC = (t: string) => t.split(/[,;]/).map(s => s.trim()).filter(Boolean)
    function Composer() {
      const [to, setTo] = useState<string[]>(['ada@x.org'])
      const { target, menu } = useContextMenu({ label: 'Message', items: () => [menuAction('Send', () => sends.push(to), { endsEditing: true })] })
      return (
        <div tabIndex={-1} aria-label="Composer" {...target}>
          <TokenField<string> label="To" value={to} onChange={setTo} parse={splitC} format={s => s} />
          {menu}
        </div>
      )
    }
    render(<DeskProvider desk={createDesk()}><Composer /></DeskProvider>)
    const user = userEvent.setup()
    const input = screen.getByRole('combobox', { name: 'To' })
    await user.click(input)
    await user.keyboard('bob@x.org')
    fireEvent.contextMenu(input, { clientX: 5, clientY: 5 })
    await act(async () => void (await new Promise(resolve => setTimeout(resolve, 5))))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Send' }))
    expect(sends).toEqual([['ada@x.org', 'bob@x.org']])
  })

  it('perform reports a command the re-check refused as not handled, as a first refusal is', async () => {
    const ran: string[] = []
    let result: boolean | undefined
    const splitR = (t: string) => t.split(/[,;]/).map(s => s.trim()).filter(Boolean)
    function App() {
      const [to, setTo] = useState<string[]>([])
      useCommand('mail.send', () => ran.push('sent'), { at: 'app', endsEditing: true, enabled: !to.includes('bad') })
      return <TokenField<string> label="To" value={to} onChange={setTo} parse={splitR} format={s => s} />
    }
    const desk = createDesk()
    render(<DeskProvider desk={desk}><App /></DeskProvider>)
    const user = userEvent.setup()
    await user.click(screen.getByRole('combobox', { name: 'To' }))
    await user.keyboard('bad')
    act(() => void (result = perform(desk, 'mail.send')))
    expect(ran).toEqual([])
    expect(result).toBe(false)
  })

  // The app decides what a bad token blocks (Mail: Send): asked again once the typed text is in the form.
  const isBad = (to: string[]) => to.some(a => !a.includes('@'))
  const splitG = (t: string) => t.split(/[,;]/).map(s => s.trim()).filter(Boolean)
  const checkAt = (s: string) => (s.includes('@') ? null : 'Not an address')

  it('a marked menu action closed once the typed text becomes a bad token does not run', async () => {
    const sends: string[][] = []
    function App() {
      const [to, setTo] = useState<string[]>(['ada@x.org'])
      return (
        <>
          <MenuBar menus={[{ id: 'm', label: 'Message', items: [menuAction('Send', () => sends.push(to), { endsEditing: true, shortcut: 'mod+enter', disabled: isBad(to) })] }]} />
          <TokenField<string> label="To" value={to} onChange={setTo} parse={splitG} format={s => s} validate={checkAt} />
        </>
      )
    }
    render(<DeskProvider desk={createDesk()}><App /></DeskProvider>)
    const user = userEvent.setup()
    await user.click(screen.getByRole('combobox', { name: 'To' }))
    await user.keyboard('bob{Control>}{Enter}{/Control}')
    expect(sends).toEqual([])
  })

  it('a command marked endsEditing, not enabled once the typed text becomes a bad token, does not run', async () => {
    const sends: string[][] = []
    function App() {
      const [to, setTo] = useState<string[]>(['ada@x.org'])
      useCommand('mail.send', () => sends.push(to), { at: 'app', endsEditing: true, enabled: !isBad(to) })
      return (
        <>
          <MenuBar menus={[{ id: 'm', label: 'Message', items: [menuCommand('Send', 'mail.send', { shortcut: 'mod+enter' })] }]} />
          <TokenField<string> label="To" value={to} onChange={setTo} parse={splitG} format={s => s} validate={checkAt} />
        </>
      )
    }
    render(<DeskProvider desk={createDesk()}><App /></DeskProvider>)
    const user = userEvent.setup()
    await user.click(screen.getByRole('combobox', { name: 'To' }))
    await user.keyboard('bob{Control>}{Enter}{/Control}')
    expect(sends).toEqual([])
  })

  const splitP = (t: string) => t.split(/[,;]/).map(s => s.trim()).filter(Boolean)
  function Made({ sent, items }: { readonly sent: (to: string[]) => void; readonly items: 'function' | 'ticking' }) {
    const [to, setTo] = useState<string[]>([])
    const [n, setN] = useState(0)
    ticks = () => setN(x => x + 1)
    const send = () => [menuAction('Send', () => sent(to), { endsEditing: true, shortcut: 'mod+enter' })]
    return (
      <>
        <MenuBar menus={[{ id: 'message', label: 'Message', items: items === 'function' ? send : send() }]} />
        <TokenField<string> label="To" value={to} onChange={setTo} parse={splitP} format={s => s} />
        <span>{n} new</span>
      </>
    )
  }
  let ticks: () => void = () => {}
  const typeTo = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('combobox', { name: 'To' }))
    await user.keyboard('ada@x.org')
  }
  const chooseSend = async (user: ReturnType<typeof userEvent.setup>, between: () => void = () => {}) => {
    await user.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'Message' }))
    act(between)
    await user.click(screen.getByRole('menuitem', { name: /^Send/ }))
  }

  it('a marked action in a menu whose items is a function sends the address typed, clicked or by its shortcut', async () => {
    const sends: string[][] = []
    render(<DeskProvider desk={createDesk()}><Made items="function" sent={t => sends.push(t)} /></DeskProvider>)
    const user = userEvent.setup()
    await typeTo(user)
    await chooseSend(user)
    await user.click(screen.getByRole('combobox', { name: 'To' }))
    await user.keyboard('bo@x.org{Control>}{Enter}{/Control}')
    expect(sends).toEqual([['ada@x.org'], ['ada@x.org', 'bo@x.org']])
  })

  it('a marked action chosen after the app redrew with its menu open sends the address typed', async () => {
    const sends: string[][] = []
    render(<DeskProvider desk={createDesk()}><Made items="ticking" sent={t => sends.push(t)} /></DeskProvider>)
    const user = userEvent.setup()
    await typeTo(user)
    await chooseSend(user, () => ticks())
    expect(sends).toEqual([['ada@x.org']])
  })

  it('a marked menu action written as a plain closure over state sends the address typed: clicked or by its shortcut', async () => {
    const split2 = (t: string) => t.split(/[,;]/).map(s => s.trim()).filter(Boolean)
    function Plain({ sent }: { readonly sent: (to: string[]) => void }) {
      const [to, setTo] = useState<string[]>([])
      return (
        <>
          <MenuBar menus={[{ id: 'message', label: 'Message', items: [menuAction('Send', () => sent(to), { endsEditing: true, shortcut: 'mod+enter' })] }]} />
          <TokenField<string> label="To" value={to} onChange={setTo} parse={split2} format={s => s} />
        </>
      )
    }
    const sends: string[][] = []
    render(<DeskProvider desk={createDesk()}><Plain sent={t => sends.push(t)} /></DeskProvider>)
    const user = userEvent.setup()
    const field = screen.getByRole<HTMLInputElement>('combobox', { name: 'To' })
    await user.click(field)
    await user.keyboard('ada@x.org')
    await user.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'Message' }))
    await user.click(screen.getByRole('menuitem', { name: /^Send/ }))
    await user.click(field)
    await user.keyboard('bo@x.org{Control>}{Enter}{/Control}')
    expect(sends).toEqual([['ada@x.org'], ['ada@x.org', 'bo@x.org']])
  })

  const split = (t: string) => t.split(/[,;]/).map(s => s.trim()).filter(Boolean)
  // Send reads the form, so the app marks it endsEditing; Undo and Bold don't.
  function Mail({ sent, marked = true, suggest }: { readonly sent: (to: string[]) => void; readonly marked?: boolean; readonly suggest?: (t: string) => string[] }) {
    const [to, setTo] = useState<string[]>([])
    const [cc, setCc] = useState<string[]>([])
    const latest = useRef(to)
    latest.current = to
    useCommand('mail.send', () => sent(to), { at: 'app', endsEditing: marked })
    useCommand('edit.undo', () => {}, { at: 'app' })
    return (
      <>
        <MenuBar
          menus={[
            { id: 'edit', label: 'Edit', items: [menuCommand('Undo', 'edit.undo', { shortcut: 'mod+z' }), menuAction('Bold', () => {}, { shortcut: 'mod+b' })] },
            { id: 'message', label: 'Message', items: [menuAction('Send', () => sent(latest.current), { shortcut: 'mod+enter', endsEditing: marked })] },
          ]}
        />
        <TokenField<string> label="To" value={to} onChange={setTo} parse={split} format={s => s} {...(suggest ? { suggest } : {})} />
        <TokenField<string> label="Cc" value={cc} onChange={setCc} parse={split} format={s => s} />
      </>
    )
  }
  const draw = (sent: (to: string[]) => void, props: { marked?: boolean; suggest?: (t: string) => string[] } = {}) =>
    render(<DeskProvider desk={createDesk()}><Mail sent={sent} {...props} /></DeskProvider>)
  const to = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'To' })

  it('choosing Send from the menu bar, which never takes the focus, sends the address typed in To', async () => {
    let sentTo: string[] | null = null
    draw(t => (sentTo = t))
    const user = userEvent.setup()
    await user.click(to())
    await user.keyboard('ada@x.org')
    await user.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'Message' }))
    await user.click(screen.getByRole('menuitem', { name: /^Send/ }))
    expect(document.activeElement).toBe(to())
    expect(sentTo).toEqual(['ada@x.org'])
    expect(to().value).toBe('')
  })

  it('a command performed with an address typed acts on it, its handler seeing the new value', async () => {
    let sentTo: string[] | null = null
    draw(t => (sentTo = t))
    const user = userEvent.setup()
    await user.click(to())
    await user.keyboard('ada@x.org')
    act(() => void perform(null, 'mail.send'))
    expect(sentTo).toEqual(['ada@x.org'])
  })

  it('Send by its shortcut sends the address typed, as choosing it does', async () => {
    let sentTo: string[] | null = null
    draw(t => (sentTo = t))
    const user = userEvent.setup()
    await user.click(to())
    await user.keyboard('ada@x.org')
    await user.keyboard('{Control>}{Enter}{/Control}')
    expect(sentTo).toEqual(['ada@x.org'])
    expect(to().value).toBe('')
  })

  it('a Send the app has not marked leaves the text as text', async () => {
    let sentTo: string[] | null = null
    draw(t => (sentTo = t), { marked: false })
    const user = userEvent.setup()
    await user.click(to())
    await user.keyboard('ada@x.org')
    await user.keyboard('{Control>}{Enter}{/Control}')
    act(() => void perform(null, 'mail.send'))
    expect(sentTo).toEqual([])
    expect(to().value).toBe('ada@x.org')
  })

  it('Undo and Bold, which don’t read the form, leave half-typed text as text', async () => {
    const sent = vi.fn()
    draw(sent)
    const user = userEvent.setup()
    await user.click(to())
    await user.keyboard('jor')
    await user.keyboard('{Control>}z{/Control}')
    await user.keyboard('{Control>}b{/Control}')
    expect(to().value).toBe('jor')
    expect(screen.queryByText('jor')).toBeNull()
    expect(sent).not.toHaveBeenCalled()
  })

  it('Send takes the text as typed, never the suggestion the keyboard has highlighted', async () => {
    let sentTo: string[] | null = null
    draw(t => (sentTo = t), { suggest: t => ['carol', 'carla'].filter(s => s.startsWith(t)) })
    const user = userEvent.setup()
    await user.click(to())
    await user.keyboard('car')
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 50))
    })
    await user.keyboard('{ArrowDown}')
    expect(to().getAttribute('aria-activedescendant')).toBeTruthy()
    act(() => void perform(null, 'mail.send'))
    expect(sentTo).toEqual(['car'])
  })

  it('Send during a token’s edit puts the edit back and keeps the focus in the field, not on the page', async () => {
    let sentTo: string[] | null = null
    function Edited() {
      const [value, setValue] = useState<string[]>(['ada@x.org', 'bob@x.org'])
      useCommand('mail.send', () => (sentTo = value), { at: 'app', endsEditing: true })
      return <TokenField<string> label="To" value={value} onChange={setValue} parse={split} format={s => s} />
    }
    render(<DeskProvider desk={createDesk()}><Edited /></DeskProvider>)
    const user = userEvent.setup()
    await user.dblClick(screen.getByText('ada@x.org'))
    await user.keyboard('{Control>}a{/Control}carol@x.org')
    act(() => void perform(null, 'mail.send'))
    expect(sentTo).toEqual(['carol@x.org', 'bob@x.org'])
    expect(document.activeElement).toBe(to())
  })

  it('Return that confirms an input method’s composition (Safari: keyCode 229) makes no token', async () => {
    const onChange = vi.fn()
    render(<TokenField<string> label="To" value={[]} onChange={onChange} parse={split} format={s => s} />)
    const user = userEvent.setup()
    await user.click(to())
    await user.keyboard('山田')
    fireEvent.keyDown(to(), { key: 'Enter', keyCode: 229 })
    expect(onChange).not.toHaveBeenCalled()
    expect(to().value).toBe('山田')
  })
})

/*
 * What a suggestion shows (desk#465): a second line of the app's, a picture, the typed letters marked, and the list's
 * count said aloud. All optional: a field that gives none draws its suggestions as before.
 */
describe('TokenField: what a suggestion shows', () => {
  it('Down asking again for text with no suggestions says "No suggestions" again', async () => {
    const people = ['Ada', 'Alan', 'Grace']
    render(<TokenField<string> label="To" value={[]} onChange={() => {}} parse={t => [t]} format={s => s} suggest={t => people.filter(p => p.toLowerCase().includes(t.toLowerCase()))} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('combobox', { name: 'To' }))
    await user.keyboard('z')
    await act(async () => {})
    const region = document.querySelector('.desk-token-status')!
    expect(region.textContent).toBe('No suggestions')
    const said: string[] = []
    const heard = new MutationObserver(() => said.push(region.textContent ?? ''))
    heard.observe(region, { childList: true, characterData: true, subtree: true })
    await user.keyboard('{ArrowDown}')
    await act(async () => {})
    heard.disconnect()
    expect(said).toContain('No suggestions')
  })

  it('says the count again when the list reopens after focus left without a press or key inside the field', async () => {
    const people = ['Ada', 'Alan', 'Grace']
    render(<TokenField<string> label="To" value={[]} onChange={() => {}} parse={t => [t]} format={s => s} suggest={t => people.filter(p => p.toLowerCase().includes(t.toLowerCase()))} />)
    const user = userEvent.setup()
    const input = screen.getByRole('combobox', { name: 'To' })
    await user.click(input)
    await user.keyboard('a')
    await act(async () => {})
    const region = document.querySelector('.desk-token-status')!
    expect(region.textContent).toBe('3 suggestions')
    // The window loses focus and gets it back: no press or key inside the field.
    fireEvent.blur(input)
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(region.textContent).toBe('')
    fireEvent.focus(input)
    const said: string[] = []
    const heard = new MutationObserver(() => said.push(region.textContent ?? ''))
    heard.observe(region, { childList: true, characterData: true, subtree: true })
    await user.keyboard('{ArrowDown}')
    await act(async () => {})
    heard.disconnect()
    expect(screen.getByRole('listbox')).toBeTruthy()
    expect(said).toContain('3 suggestions')
  })

  const MUM: Person = { name: 'Robin Sample', address: 'robin@example.org' }
  const found = (person: Person) => (person === MUM ? 'Mum (Robin Sample)' : undefined)
  const initials = (person: Person) => <span className="avatar">{person.name.split(' ').map(part => part[0]).join('')}</span>
  const detailOf = (option: HTMLElement) => option.querySelector('.desk-help')?.textContent ?? null

  it('draws the app’s second line, read with the label as the option’s name', async () => {
    const { user } = mount({ suggest: () => [MUM], suggestionDetail: found })
    await user.click(field())
    await user.keyboard('mu')
    const option = screen.getByRole('option')
    expect(detailOf(option)).toBe('Mum (Robin Sample)')
    expect(option.textContent).toBe('Robin SampleMum (Robin Sample)')
  })

  it('an undefined detail keeps fullText as the second line; an empty one draws none', async () => {
    const { user } = mount({ suggestionDetail: person => (person === ADA ? '' : undefined) })
    await user.click(field())
    await user.keyboard('a')
    const [ada, alan] = options()
    expect(ada!.querySelector('.desk-help')).toBeNull()
    expect(ada!.textContent).toBe('Ada')
    expect(detailOf(alan!)).toBe(fullText(ALAN))
  })

  it('draws the app’s picture before the label, hidden from assistive technology, out of the option’s name', async () => {
    const { user } = mount({ suggest: () => [MUM], suggestionIcon: initials, suggestionDetail: person => person.address })
    await user.click(field())
    await user.keyboard('ro')
    const option = screen.getByRole('option')
    const icon = option.querySelector('.desk-token-suggestion-icon')!
    expect(icon.getAttribute('aria-hidden')).toBe('true')
    expect(icon.textContent).toBe('RS')
    expect(option.firstElementChild).toBe(icon)
    expect(screen.getByRole('option', { name: 'Robin Samplerobin@example.org' })).toBe(option)
  })

  it('without the new props, draws a suggestion as before: no picture, no mark, fullText under the label', async () => {
    const { user } = mount()
    await user.click(field())
    await user.keyboard('ad')
    const option = screen.getByRole('option')
    expect(option.querySelector('.desk-token-suggestion-icon, mark')).toBeNull()
    expect(detailOf(option)).toBe(fullText(ADA))
  })

  it('marks the typed letters, of another case, in the label and the second line', async () => {
    const { user } = mount({ markMatch: true, suggest: () => [MUM], suggestionDetail: found })
    await user.click(field())
    await user.keyboard(' SAM ')
    const marks = [...screen.getByRole('option').querySelectorAll('mark')]
    expect(marks.map(mark => mark.textContent)).toEqual(['Sam', 'Sam'])
    // The label cut in three, its words whole: the name is the same as unmarked.
    expect(screen.getByRole('option').querySelector('.desk-popup-label')!.textContent).toBe('Robin Sample')
    // Drawn, not read.
    expect(marks.every(mark => mark.getAttribute('role') === 'none')).toBe(true)
    expect(screen.getByRole('option', { name: 'Robin SampleMum (Robin Sample)' })).toBeTruthy()
  })

  it('marks only the first match in each line', async () => {
    const { user } = mount({ markMatch: true, suggest: () => [{ name: 'Anna Anna', address: 'a@x.org' }], suggestionDetail: () => '' })
    await user.click(field())
    await user.keyboard('an')
    const label = screen.getByRole('option').querySelector('.desk-popup-label')!
    expect(label.querySelectorAll('mark')).toHaveLength(1)
    expect(label.innerHTML).toBe('<mark class="desk-token-match" role="none">An</mark>na Anna')
  })

  it('marks nothing when the typed text is not in the words', async () => {
    const { user } = mount({ markMatch: true, suggest: () => [MUM], suggestionDetail: found })
    await user.click(field())
    await user.keyboard('zq')
    expect(screen.getByRole('option').querySelector('mark')).toBeNull()
    expect(screen.getByRole('option').textContent).toBe('Robin SampleMum (Robin Sample)')
  })

  it('marks text that looks like markup as text, never as HTML', async () => {
    const { user } = mount({ markMatch: true, suggest: () => [{ name: '<b>Bo</b>', address: 'bo@x.org' }], suggestionDetail: () => '' })
    await user.click(field())
    await user.keyboard('<b>')
    const label = screen.getByRole('option').querySelector('.desk-popup-label')!
    expect(label.querySelector('b')).toBeNull()
    expect(label.querySelector('mark')!.textContent).toBe('<b>')
    expect(label.textContent).toBe('<b>Bo</b>')
  })

  it('says the count once per change, politely, and never moves the focus', async () => {
    const { user } = mount()
    const region = document.querySelector('.desk-token-status')!
    expect(region.getAttribute('aria-live')).toBe('polite')
    const said: string[] = []
    const heard = new MutationObserver(() => region.textContent && said.push(region.textContent))
    heard.observe(region, { childList: true, characterData: true, subtree: true })
    try {
      await user.click(field())
      // a: all three. al: Alan alone. ala: still one, said nothing. alax: none.
      await user.keyboard('a')
      await user.keyboard('l')
      await user.keyboard('a')
      await user.keyboard('x')
      await act(async () => {})
      expect(said).toEqual(['3 suggestions', '1 suggestion', 'No suggestions'])
      expect(document.activeElement).toBe(field())
      // Typing on with still none says nothing more.
      await user.keyboard('y')
      await act(async () => {})
      expect(said).toHaveLength(3)
    } finally {
      heard.disconnect()
    }
  })

  it('says the count again when the list opens anew, but not for text cleared to nothing', async () => {
    const { user } = mount()
    const status = () => document.querySelector('.desk-token-status')!.textContent
    await user.click(field())
    await user.keyboard('al')
    expect(status()).toBe('1 suggestion')
    await user.keyboard('{Escape}')
    await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('listbox')).toBeTruthy()
    expect(status()).toBe('1 suggestion')
    await user.keyboard('{Backspace}{Backspace}')
    await act(async () => {})
    expect(status()).toBe('')
  })

  it('says nothing for a field with no suggestions', async () => {
    render(<TokenField<string> label="To" value={[]} onChange={() => {}} parse={text => [text]} format={same} />)
    const user = userEvent.setup()
    await user.click(field())
    await user.keyboard('al')
    await act(async () => {})
    expect(document.querySelector('.desk-token-status')!.textContent).toBe('')
  })

  describe('its look', () => {
    const rules = parseCss([{ part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') }])
    const find = (selector: string, media?: string) => rules.filter(rule => rule.opened.includes(selector) && (media ? inMedia(rule, media) : rule.at.length === 0))
    const decl = (selector: string, name: string, media?: string) => find(selector, media).map(rule => rule.decls.get(name)).find(Boolean)

    it('sizes the picture and its gap on the spacing scale, the picture times the text size as its words are (desk#614)', () => {
      expect(decl('.desk-token-suggestion-icon', 'width')).toBe('calc(var(--desk-space-5) * var(--desk-text-scale))')
      expect(decl('.desk-token-suggestion-icon', 'height')).toBe('calc(var(--desk-space-5) * var(--desk-text-scale))')
      expect(decl('.desk-token-suggestion:has(> .desk-token-suggestion-icon)', 'gap')).toBe('var(--desk-space-2)')
    })

    it('makes a suggestion a finger tall on a coarse pointer', () => {
      expect(decl('.desk-token-suggestion', 'min-height', 'pointer: coarse')).toBe('44px')
    })

    it('marks the match in bold, in the row’s own ink, with no wash; underlined in forced colours', () => {
      expect(decl('.desk-token-match', 'font-weight')).toBe('700')
      expect(decl('.desk-token-match', 'color')).toBe('inherit')
      expect(decl('.desk-token-match', 'background')).toBe('none')
      expect(decl('.desk-token-match', 'text-decoration', 'forced-colors')).toBe('underline')
    })

    // A <mark> is forced to the palette's MarkText, which a dark contrast theme draws black on its black list
    // (desk#534): a plain row's match takes the palette's text colour, and a highlighted row's its HighlightText.
    it('draws the match in the palette’s text colour under forced colours, never its MarkText', () => {
      expect(decl('.desk-token-match', 'color', 'forced-colors')).toBe('CanvasText')
      expect(find('.desk-popup-option[data-active] *', 'forced-colors').some(rule => rule.decls.get('color') === 'HighlightText')).toBe(true)
    })
  })
})

/*
 * In a sheet or a popover, the suggestions are drawn in the body, beside the field, not inside the sheet's body or the
 * popover's panel, which scroll and so cut the list off (desk#529). jsdom can't measure the clipping; where the list is
 * drawn is its cause.
 */
describe('TokenField in a Sheet or a Popover (desk#529)', () => {
  function InSheet({ onDismiss = () => {} }: { readonly onDismiss?: () => void }) {
    return (
      <Sheet open title="New message" onDismiss={onDismiss}>
        <Harness />
      </Sheet>
    )
  }

  function InPopover({ onOpenChange = () => {} }: { readonly onOpenChange?: (open: boolean) => void }) {
    const [open, setOpen] = useState(true)
    return (
      <Popover open={open} onOpenChange={next => { onOpenChange(next); setOpen(next) }} label="Share" trigger={props => <button type="button" {...props}>Share</button>}>
        <Harness />
      </Popover>
    )
  }

  it('draws its suggestions outside the sheet’s scrolling body', async () => {
    const user = userEvent.setup()
    render(<InSheet />)
    await user.click(field())
    await user.keyboard('a')
    const list = screen.getByRole('listbox')
    expect(list.closest('.desk-sheet-body')).toBeNull()
    expect(list.closest('.desk-sheet')).toBeNull()
  })

  it('draws its suggestions outside the popover’s panel', async () => {
    const user = userEvent.setup()
    render(<InPopover />)
    await user.click(field())
    await user.keyboard('a')
    const list = screen.getByRole('listbox')
    expect(list.closest('.desk-popover')).toBeNull()
  })

  it('in a popover, a click on a suggestion takes it, keeps the focus in the field, and leaves the popover open', async () => {
    const user = userEvent.setup()
    const changed = vi.fn()
    render(<InPopover onOpenChange={changed} />)
    await user.click(field())
    await user.keyboard('gra')
    await user.click(screen.getByRole('option', { name: /Grace/ }))
    expect(value()).toBe(fullText(GRACE))
    expect(document.activeElement).toBe(field())
    expect(changed).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Share' })).toBeTruthy()
  })

  it('in a popover, Escape closes the suggestions alone, then the popover', async () => {
    const user = userEvent.setup()
    const changed = vi.fn()
    render(<InPopover onOpenChange={changed} />)
    await user.click(field())
    await user.keyboard('a')
    expect(screen.getByRole('listbox')).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(changed).not.toHaveBeenCalled()
    await user.keyboard('{Escape}')
    expect(changed).toHaveBeenCalledWith(false)
  })

  it('in a desk-level sheet, the list is not inert, and the arrows and Return take a suggestion with the focus kept in the field', async () => {
    const user = userEvent.setup()
    render(<InSheet />)
    await user.click(field())
    await user.keyboard('a')
    expect(screen.getByRole('listbox').closest('[inert]')).toBeNull()
    await user.keyboard('{ArrowDown}{Enter}')
    expect(value()).toBe(fullText(ADA))
    expect(document.activeElement).toBe(field())
  })

  it('is at least as wide as the field, and placed again as its suggestions change', async () => {
    const user = userEvent.setup()
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const box = this.matches('.desk-token-field') ? { left: 20, right: 260, top: 10, bottom: 42 } : { left: 0, right: 0, top: 0, bottom: 0 }
      return { ...box, width: box.right - box.left, height: box.bottom - box.top, x: box.left, y: box.top, toJSON: () => ({}) } as DOMRect
    })
    try {
      render(<InSheet />)
      await user.click(field())
      await user.keyboard('a')
      const list = screen.getByRole('listbox')
      expect([list.style.minWidth, list.style.left, list.style.top]).toEqual(['240px', '20px', '46px'])
      list.style.top = ''
      await user.keyboard('l')
      expect(screen.getByRole('listbox').style.top).toBe('46px')
    } finally {
      spy.mockRestore()
    }
  })
})

/* Its suggestions are the topmost layer in a sheet too: Escape closes them alone; a second Escape closes the sheet (desk#532). */
describe('TokenField: Escape in a Sheet (desk#532)', () => {
  function Form() {
    const [open, setOpen] = useState(true)
    return (
      <Sheet open={open} title="New message" onDismiss={() => setOpen(false)}>
        <Harness />
      </Sheet>
    )
  }

  it('closes only the suggestions; the sheet and the typed text stay, and a second Escape closes the sheet', async () => {
    const user = userEvent.setup()
    render(<Form />)
    await user.click(field())
    await user.keyboard('a')
    expect(screen.getByRole('listbox')).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(screen.getByRole('dialog', { name: 'New message' })).toBeTruthy()
    expect(field()).toHaveProperty('value', 'a')
    expect(document.activeElement).toBe(field())
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'New message' })).toBeNull()
  })
})

describe('TokenField in a window that is minimized (desk#529)', () => {
  // Its window reads the desk, so it renders again in the commit that minimizes it or moves the focus.
  function Reading() {
    useDeskState()
    return <Harness />
  }
  for (const how of ['minimized', 'behind another'] as const) {
    it(`closes its suggestions in a window that reads the desk, ${how}`, async () => {
      const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
      render(
        <DeskProvider desk={desk}>
          <Desktop title={id => id} renderWindow={id => (id === 'mail' ? <Reading /> : <p>Notes</p>)} />
        </DeskProvider>,
      )
      act(() => {
        // Minimized alone: another window would take the focus, and the field's blur would close the list by itself.
        if (how === 'behind another') desk.open('notes')
        desk.open('mail')
      })
      const user = userEvent.setup()
      await user.click(field())
      await highlight(user, 'a')
      await act(async () => (how === 'minimized' ? desk.minimize('mail') : desk.focus('notes')))
      expect(screen.queryByRole('listbox')).toBeNull()
    })
  }

  it('closes its suggestions, which take nothing, and keeps the text: restored, the field is as it was left', async () => {
    const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    render(
      <DeskProvider desk={desk}>
        <Desktop title={id => id} renderWindow={() => <Harness />} />
      </DeskProvider>,
    )
    act(() => desk.open('mail'))
    const user = userEvent.setup()
    await user.click(field())
    await highlight(user, 'a')
    await act(async () => desk.minimize('mail'))
    expect(screen.queryByRole('listbox')).toBeNull()
    await act(async () => desk.focus('mail'))
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(value()).toBe('')
    expect(field()).toHaveProperty('value', 'a')
  })
})
