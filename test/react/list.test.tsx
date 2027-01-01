// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Button, Checkbox, Disclosure, InfoTip, List, ListFact, ListRow, PopUpButton, SegmentedControl, TextField, Toggle, TokenField } from '../../src/react/index.js'
import { inMedia, parse, winner } from '../stylesheet.js'

/*
 * An inset-grouped list for touch layouts (desk#616): rounded cards on the recess, rows split by hairlines, a quiet
 * caption above and a note below, a chevron on a row that opens something, and a fact (a quiet label over its words).
 *
 * The keyboard follows the HIG's lists (§9 Keyboard: Tab moves between groups, the arrow keys within one, "a list"
 * named among them): a List is one tab stop, and Up, Down, Home and End move between what is only pressed in it, the
 * rows that open something and the buttons, links, switches and checkboxes in a row's trailing slot, as Sidebar's
 * `focusOnly` does on a phone. A row that opens something is a real button or link, so Return (and Space on a button) opens it.
 */

afterEach(cleanup)

const Wifi = () => {
  const [on, setOn] = useState(true)
  return <Toggle checked={on} onChange={setOn} />
}

function Settings({ onOpen = () => {} }: { readonly onOpen?: (what: string) => void }) {
  return (
    <List caption="Connections" footer="Turning Wi-Fi off keeps the rides you saved.">
      <ListRow title="Wi-Fi" leading={<svg data-testid="icon" />} trailing={<Wifi />} />
      <ListRow title="Account" subtitle="alex@example.com" detail="Signed in" onOpen={() => onOpen('account')} />
      <ListFact label="Version" value="0.97.0" />
      <ListRow title="Old bike" onOpen={() => onOpen('old')} disabled />
      <ListRow title="Help" href="#help" />
    </List>
  )
}

const rows = () => screen.getByRole('list')
const button = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) })
const stops = () => [...rows().querySelectorAll<HTMLElement>('button, a')].filter(el => el.tabIndex === 0 && !(el as HTMLButtonElement).disabled)

describe('a List', () => {
  it('is a list of items, named by its caption and described by its note', () => {
    render(<Settings />)
    const list = screen.getByRole('list', { name: 'Connections' })
    expect(list.tagName).toBe('UL')
    expect(screen.getAllByRole('listitem')).toHaveLength(5)
    const note = document.getElementById(list.getAttribute('aria-describedby')!)
    expect(note?.textContent).toBe('Turning Wi-Fi off keeps the rides you saved.')
  })

  it('takes its name from `label` when it has no caption, and draws no caption or note it isn’t given', () => {
    const { container } = render(
      <List label="Bikes">
        <ListRow title="Road" />
      </List>,
    )
    expect(screen.getByRole('list', { name: 'Bikes' })).toBeTruthy()
    expect(container.querySelector('.desk-list-caption')).toBeNull()
    expect(container.querySelector('.desk-list-footer')).toBeNull()
    expect(screen.getByRole('list').hasAttribute('aria-describedby')).toBe(false)
  })

  it('is an inset card by default, and edge to edge with inset={false}', () => {
    const { container, rerender } = render(<List label="Bikes"><ListRow title="Road" /></List>)
    expect(container.querySelector('.desk-list')!.hasAttribute('data-inset')).toBe(true)
    rerender(<List label="Bikes" inset={false}><ListRow title="Road" /></List>)
    expect(container.querySelector('.desk-list')!.hasAttribute('data-inset')).toBe(false)
  })
})

describe('a ListRow', () => {
  it('that opens something is one button, named by its title, with a chevron that is a picture only', () => {
    const onOpen = vi.fn()
    render(<Settings onOpen={onOpen} />)
    const account = button('Account')
    expect(account.closest('li')).not.toBeNull()
    const chevron = account.querySelector('.desk-list-chevron')
    expect(chevron?.getAttribute('aria-hidden')).toBe('true')
    fireEvent.click(account)
    expect(onOpen).toHaveBeenCalledWith('account')
  })

  it('with an href is a link, with a chevron too', () => {
    render(<Settings />)
    const help = screen.getByRole('link', { name: 'Help' })
    expect(help.getAttribute('href')).toBe('#help')
    expect(help.querySelector('.desk-list-chevron')).not.toBeNull()
  })

  it('with an href and onOpen leaves a click with a modifier to the browser, and routes a plain one', () => {
    const onOpen = vi.fn()
    render(<List label="Help"><ListRow title="Help" href="/help" onOpen={onOpen} /></List>)
    const help = screen.getByRole('link', { name: 'Help' })
    for (const key of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey']) expect(fireEvent.click(help, { [key]: true }), key).toBe(true)
    expect(onOpen).not.toHaveBeenCalled()
    // A plain click is the router's: onOpen, and the page isn't loaded as well.
    expect(fireEvent.click(help)).toBe(false)
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('that holds a control and opens nothing is not itself a button: the control is, named by the row’s title', () => {
    render(<Settings />)
    const item = screen.getByText('Wi-Fi').closest('li')!
    expect(item.querySelectorAll('button')).toHaveLength(1)
    expect(item.querySelector('.desk-list-chevron')).toBeNull()
    expect(screen.getByRole('switch', { name: 'Wi-Fi' })).toBeTruthy()
  })

  it('leaves a control that has a name of its own named so', () => {
    render(
      <List label="Sound">
        <ListRow title="Sounds" trailing={<Toggle checked onChange={() => {}} aria-label="Play sounds" />} />
      </List>,
    )
    expect(screen.getByRole('switch', { name: 'Play sounds' })).toBeTruthy()
  })

  it.each([
    ['a title', <button type="button" title="Remove"><svg /></button>, 'button', 'Remove'],
    ['a picture’s alt text', <button type="button"><img src="x.png" alt="Delete" /></button>, 'button', 'Delete'],
    ['a value', <input type="button" value="Reset" />, 'button', 'Reset'],
  ])('leaves a control named by %s named so', (_, trailing, role, name) => {
    render(<List label="Ride"><ListRow title="Bikes" trailing={trailing} /></List>)
    expect(screen.getByRole(role, { name })).toBeTruthy()
  })

  it.each([
    ['its own aria-labelledby', <><span id="own">Play sounds</span><Toggle checked onChange={() => {}} /></>, 'switch', 'Play sounds'],
    ['a TextField’s label, not doubled', <TextField label="Name" labelHidden value="Alex" onChange={() => {}} />, 'textbox', 'Name'],
    ['a Toggle’s own label, not doubled', <Toggle checked onChange={() => {}} label="Play sounds" />, 'switch', 'Play sounds'],
    ['a pop-up button’s label and value', <PopUpButton label="Units" labelHidden value="km" onChange={() => {}} options={[{ value: 'km', label: 'km' }]} />, 'button', 'Units km'],
    ['its words, a button’s that isn’t a switch', <Button>Sign out</Button>, 'button', 'Sign out'],
  ])('leaves a control named by %s', (what, trailing, role, name) => {
    render(<List label="Ride"><ListRow title="Sounds" trailing={trailing} /></List>)
    if (what.includes('aria-labelledby')) act(() => screen.getByRole(role).setAttribute('aria-labelledby', 'own'))
    expect(screen.getByRole(role, { name })).toBeTruthy()
  })

  it('names a Checkbox, and a checkbox of the app’s own with no id, by the row’s title alone, not its subtitle', () => {
    render(
      <List label="Ride">
        <ListRow title="Share rides" subtitle="With your club" trailing={<Checkbox checked onChange={() => {}} />} />
        <ListRow title="Autopause" trailing={<input type="checkbox" />} />
      </List>,
    )
    expect(screen.getByRole('checkbox', { name: 'Share rides' })).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'Autopause' })).toBeTruthy()
  })

  it('passes a press on the row’s words, its subtitle or its padding to its switch or checkbox, once; a press on the control is the control’s', async () => {
    const user = userEvent.setup()
    render(
      <List label="Ride">
        <ListRow title="Wi-Fi" subtitle="Home" leading={<svg data-testid="icon" />} trailing={<Wifi />} />
        <ListRow title="Autopause" trailing={<input type="checkbox" />} />
      </List>,
    )
    const wifi = screen.getByRole('switch', { name: 'Wi-Fi' })
    for (const [where, on] of [[screen.getByText('Wi-Fi'), 'false'], [screen.getByText('Home'), 'true'], [screen.getByTestId('icon'), 'false'], [wifi, 'true'], [wifi.closest('.desk-list-row')!, 'false']] as const) {
      await user.click(where)
      expect(wifi.getAttribute('aria-checked'), where.className || where.tagName).toBe(on)
    }
    const box = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Autopause' })
    await user.click(screen.getByText('Autopause'))
    expect(box.checked).toBe(true)
  })

  it('flips nothing on a click that ends a drag selecting the row’s subtitle, nor a disabled switch, nor for a link in its subtitle', async () => {
    const user = userEvent.setup()
    const followed = vi.fn((event: Event) => event.preventDefault())
    const sync = vi.fn()
    render(
      <List label="Ride">
        <ListRow title="Wi-Fi" subtitle={<>Home, <a href="#networks" onClick={e => followed(e.nativeEvent)}>other networks</a></>} trailing={<Wifi />} />
        <ListRow title="Sync rides" subtitle="Needs an account" trailing={<Toggle checked={false} onChange={sync} disabled />} />
      </List>,
    )
    const wifi = screen.getByRole('switch', { name: 'Wi-Fi' })
    // The click a browser sends at the end of a drag, with its selection made (a drag on the title is the label's, which
    // the browsers already leave alone: scripts/list-check.mjs).
    const home = screen.getByText(/^Home/)
    getSelection()!.selectAllChildren(home)
    act(() => void home.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })))
    expect(wifi.getAttribute('aria-checked')).toBe('true')
    getSelection()!.removeAllRanges()
    await user.click(screen.getByText('other networks'))
    expect(followed).toHaveBeenCalledOnce()
    expect(wifi.getAttribute('aria-checked')).toBe('true')
    await user.click(screen.getByText('Needs an account'))
    await user.click(screen.getByText('Sync rides'))
    expect(sync).not.toHaveBeenCalled()
  })

  it('leaves a press on the words of a row whose control isn’t a switch or checkbox alone: a pop-up doesn’t open, a button isn’t pressed', async () => {
    const user = userEvent.setup()
    const signOut = vi.fn()
    render(
      <List label="Ride">
        <ListRow title="Units" trailing={<PopUpButton label="Units" labelHidden value="km" onChange={() => {}} options={[{ value: 'km', label: 'km' }, { value: 'mi', label: 'mi' }]} />} />
        <ListRow title="Account" subtitle="alex@example.com" trailing={<Button onClick={signOut}>Sign out</Button>} />
      </List>,
    )
    await user.click(screen.getAllByText('Units').find(el => el.closest('.desk-list-text'))!)
    expect(screen.getByRole('button', { name: /^Units/ }).getAttribute('aria-expanded')).not.toBe('true')
    expect(screen.queryByRole('listbox')).toBeNull()
    await user.click(screen.getByText('Account'))
    await user.click(screen.getByText('alex@example.com'))
    expect(signOut).not.toHaveBeenCalled()
  })

  it('flips nothing for a click in what a trailing control draws elsewhere: a pop-up’s list, a sheet', async () => {
    const user = userEvent.setup()
    const pick = vi.fn()
    render(
      <List label="Ride">
        <ListRow title="Autopause" trailing={<>
          <Wifi />
          <PopUpButton label="Units" labelHidden value="km" onChange={pick} options={[{ value: 'km', label: 'km' }, { value: 'mi', label: 'mi' }]} />
          {createPortal(<p>In a sheet</p>, document.body)}
        </>} />
      </List>,
    )
    const autopause = screen.getByRole('switch', { name: 'Autopause' })
    await user.click(screen.getByText('In a sheet'))
    expect(autopause.getAttribute('aria-checked')).toBe('true')
    await user.click(screen.getByRole('button', { name: /^Units/ }))
    await user.click(screen.getByRole('option', { name: 'mi' }))
    expect(pick).toHaveBeenCalledWith('mi')
    expect(autopause.getAttribute('aria-checked')).toBe('true')
  })

  it('names a radio of the app’s own by the row’s title, and a press on the words picks it', async () => {
    const user = userEvent.setup()
    render(<List label="Ride"><ListRow title="Kilometres" subtitle="Metric" trailing={<input type="radio" />} /></List>)
    const radio = screen.getByRole<HTMLInputElement>('radio', { name: 'Kilometres' })
    await user.click(screen.getByText('Metric'))
    expect(radio.checked).toBe(true)
  })

  it('names a select by the row’s title: its options are not its name', () => {
    render(<List label="Ride"><ListRow title="Units" trailing={<select><option>km</option></select>} /></List>)
    expect(screen.getByRole('combobox', { name: 'Units' })).toBeTruthy()
  })

  it('names a control drawn after the row, as one that waits for its setting is', async () => {
    let ready = () => {}
    const Late = () => {
      const [on, setOn] = useState<boolean>()
      ready = () => setOn(true)
      return on === undefined ? null : <Toggle checked={on} onChange={setOn} />
    }
    render(<List label="Ride"><ListRow title="Sync rides" trailing={<Late />} /></List>)
    await act(async () => ready())
    expect(screen.getByRole('switch', { name: 'Sync rides' })).toBeTruthy()
  })

  it('draws its leading picture as seen, not read: the title names the row', () => {
    render(<Settings />)
    expect(screen.getByTestId('icon').closest('.desk-list-leading')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('says its subtitle and detail with its title', () => {
    render(<Settings />)
    expect(button('Account').textContent).toContain('alex@example.com')
    expect(button('Account').textContent).toContain('Signed in')
  })

  it('marks the row that is showing as current, and a disabled row as disabled', () => {
    render(
      <List label="Bikes">
        <ListRow title="Road" onOpen={() => {}} selected />
        <ListRow title="Gravel" onOpen={() => {}} disabled />
        <ListRow title="Track" href="/track" disabled />
      </List>,
    )
    expect(button('Road').getAttribute('aria-current')).toBe('true')
    expect((button('Gravel') as HTMLButtonElement).disabled).toBe(true)
    const track = screen.getByText('Track').closest('a')!
    expect(track.hasAttribute('href')).toBe(false)
    expect(track.getAttribute('aria-disabled')).toBe('true')
  })
})

describe('a ListFact', () => {
  it('is a label over its words, and nothing in it can be pressed', () => {
    render(<Settings />)
    const fact = screen.getByText('0.97.0').closest('li')!
    expect(fact.querySelector('button, a, input, [tabindex]')).toBeNull()
    expect(fact.textContent).toBe('Version0.97.0')
    expect(fact.querySelector('.desk-list-fact-label')?.textContent).toBe('Version')
  })
})

describe('a List’s keyboard (HIG.md §9: one tab stop, the arrows within)', () => {
  it('is one tab stop, at the first thing that can be pressed', () => {
    render(<Settings />)
    expect(stops()).toEqual([screen.getByRole('switch', { name: 'Wi-Fi' })])
  })

  it('moves with Up and Down between the rows that open something and the controls, past facts and disabled rows, round the ends', async () => {
    const user = userEvent.setup()
    render(<Settings />)
    await user.tab()
    const wifi = screen.getByRole('switch', { name: 'Wi-Fi' })
    expect(document.activeElement).toBe(wifi)
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(button('Account'))
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Help' }))
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(wifi)
    await user.keyboard('{ArrowUp}')
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Help' }))
    await user.keyboard('{Home}')
    expect(document.activeElement).toBe(wifi)
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Help' }))
  })

  it('keeps the tab stop where the focus was left, by the keys or a press', async () => {
    const user = userEvent.setup()
    render(
      <>
        <Settings />
        <button type="button">After</button>
      </>,
    )
    await user.tab()
    await user.keyboard('{ArrowDown}')
    expect(stops()).toEqual([button('Account')])
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'After' }))
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(button('Account'))
    act(() => screen.getByRole('link', { name: 'Help' }).focus())
    expect(stops()).toEqual([screen.getByRole('link', { name: 'Help' })])
  })

  it('opens a row with Return, as the button it is', async () => {
    const user = userEvent.setup()
    const onOpen = vi.fn()
    render(<Settings onOpen={onOpen} />)
    await user.tab()
    await user.keyboard('{ArrowDown}{Enter}')
    expect(onOpen).toHaveBeenCalledWith('account')
  })

  it('leaves an arrow with a modifier held, and the keys of a field in a row, alone', async () => {
    const user = userEvent.setup()
    render(
      <List label="Rider">
        <ListRow title="Name" trailing={<TextField label="Name" labelHidden value="Alex" onChange={() => {}} />} />
        <ListRow title="Account" onOpen={() => {}} />
      </List>,
    )
    const field = screen.getByRole('textbox', { name: 'Name' })
    field.focus()
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(field)
    button('Account').focus()
    await user.keyboard('{Alt>}{ArrowUp}{/Alt}')
    expect(document.activeElement).toBe(button('Account'))
  })

  it('keeps one tab stop as rows come and go', () => {
    const { rerender } = render(
      <List label="Bikes">
        <ListRow title="Road" onOpen={() => {}} />
        <ListRow title="Gravel" onOpen={() => {}} />
      </List>,
    )
    expect(stops()).toEqual([button('Road')])
    rerender(
      <List label="Bikes">
        <ListRow title="Track" onOpen={() => {}} />
        <ListRow title="Gravel" onOpen={() => {}} />
      </List>,
    )
    expect(stops()).toHaveLength(1)
  })

  it('takes a row disabled while it is the tab stop out of the tab order, a link too', async () => {
    const bikes = (disabled: boolean) => (
      <List label="Bikes">
        <ListRow title="Road" onOpen={() => {}} />
        <ListRow title="Track" href="/track" disabled={disabled} />
      </List>
    )
    const { rerender } = render(bikes(false))
    act(() => screen.getByRole('link', { name: 'Track' }).focus())
    rerender(bikes(true))
    // The list hears of it from its MutationObserver, before the next paint.
    await act(async () => {})
    const track = screen.getByText('Track').closest('a')!
    expect(track.hasAttribute('tabindex')).toBe(false)
    expect(button('Road').tabIndex).toBe(0)
  })

  it('leaves a control that uses the arrows itself a tab stop of its own, so the rows past it can still be reached', async () => {
    const user = userEvent.setup()
    render(
      <>
        <List label="Rider">
          <ListRow title="Name" trailing={<TextField label="Name" labelHidden value="Alex" onChange={() => {}} />} />
          <ListRow title="Account" onOpen={() => {}} />
        </List>
        <button type="button">After</button>
      </>,
    )
    await user.click(screen.getByRole('textbox', { name: 'Name' }))
    await user.tab()
    expect(document.activeElement).toBe(button('Account'))
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'After' }))
  })

  it('leaves a segmented control its own tab stop, at its choice, and its own arrows', async () => {
    const user = userEvent.setup()
    const Units = () => {
      const [unit, setUnit] = useState<'km' | 'mi' | 'nm'>('mi')
      return <SegmentedControl label="Units" value={unit} onChange={setUnit} options={[{ value: 'km', label: 'km' }, { value: 'mi', label: 'mi' }, { value: 'nm', label: 'nm' }]} />
    }
    render(
      <List label="Ride">
        <ListRow title="Wi-Fi" trailing={<Wifi />} />
        <ListRow title="Units" trailing={<Units />} />
      </List>,
    )
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('switch', { name: 'Wi-Fi' }))
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'mi' }))
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'nm' }))
    expect(screen.getByRole('radio', { name: 'nm' }).getAttribute('aria-checked')).toBe('true')
  })

  it('keeps two Lists’ tab stops apart', async () => {
    const user = userEvent.setup()
    render(
      <>
        <List label="One"><ListRow title="A" onOpen={() => {}} /><ListRow title="B" onOpen={() => {}} /></List>
        <List label="Two"><ListRow title="C" onOpen={() => {}} /><ListRow title="D" onOpen={() => {}} /></List>
      </>,
    )
    await user.tab()
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(button('B'))
    await user.tab()
    expect(document.activeElement).toBe(button('C'))
    await user.keyboard('{ArrowDown}{ArrowDown}')
    expect(document.activeElement).toBe(button('C'))
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(button('B'))
  })

  it('leaves a pop-up button, which opens on Up and Down, its own tab stop, so the arrows pass it by', async () => {
    const user = userEvent.setup()
    render(
      <List label="Ride">
        <ListRow title="Units" trailing={<PopUpButton label="Units" labelHidden value="km" onChange={() => {}} options={[{ value: 'km', label: 'km' }]} />} />
        <ListRow title="Account" onOpen={() => {}} />
        <ListRow title="Help" onOpen={() => {}} />
      </List>,
    )
    const units = screen.getByRole('button', { name: /^Units/ })
    expect(units.hasAttribute('tabindex')).toBe(false)
    await user.tab()
    expect(document.activeElement).toBe(units)
    await user.tab()
    expect(document.activeElement).toBe(button('Account'))
    await user.keyboard('{ArrowDown}{ArrowDown}')
    expect(document.activeElement).toBe(button('Account'))
  })

  it('is one tab stop when it was drawn hidden and shown later, as a tab’s panel is', () => {
    const bikes = (hidden: boolean) => (
      <div hidden={hidden}>
        <List label="Bikes">
          <ListRow title="Road" onOpen={() => {}} />
          <ListRow title="Gravel" onOpen={() => {}} />
        </List>
      </div>
    )
    const { rerender } = render(bikes(true))
    rerender(bikes(false))
    expect(stops()).toEqual([button('Road')])
  })

  it('is first entered at the row that is showing, and follows it until the keys or a press move', async () => {
    const bikes = (chosen: string) => (
      <List label="Bikes">
        {['Road', 'Gravel', 'Track'].map(name => <ListRow key={name} title={name} selected={name === chosen} onOpen={() => {}} />)}
      </List>
    )
    const { rerender } = render(bikes('Gravel'))
    expect(stops()).toEqual([button('Gravel')])
    rerender(bikes('Track'))
    await act(async () => {})
    expect(stops()).toEqual([button('Track')])
    act(() => button('Road').focus())
    rerender(bikes('Gravel'))
    await act(async () => {})
    expect(stops()).toEqual([button('Road')])
  })

  describe('moves only between what is pressed, and leaves every other control its own tab stop and keys', () => {
    // An app's own controls the list has never heard of: a custom spin button, and a focusable with no role at all.
    const Spin = () => {
      const [n, setN] = useState(3)
      return (
        <div tabIndex={0} role="spinbutton" aria-label="Gears" aria-valuenow={n}
          onKeyDown={event => event.key === 'ArrowUp' ? setN(n + 1) : event.key === 'ArrowDown' ? setN(n - 1) : undefined}>{n}</div>
      )
    }
    const ride = (trailing: ReactNode) => (
      <>
        <List label="Ride">
          <ListRow title="Account" onOpen={() => {}} />
          <ListRow title="Custom" trailing={trailing} />
          <ListRow title="Help" onOpen={() => {}} />
        </List>
        <button type="button">After</button>
      </>
    )

    it.each([
      ['a custom spin button', <Spin />, () => screen.getByRole('spinbutton')],
      ['a focusable with no role', <div tabIndex={0} data-testid="plain">Canvas</div>, () => screen.getByTestId('plain')],
    ])('%s keeps its own stop, and its arrows; the list’s arrows pass it by', async (_, trailing, custom) => {
      const user = userEvent.setup()
      render(ride(trailing))
      expect(custom().getAttribute('tabindex')).toBe('0')
      await user.tab()
      expect(document.activeElement).toBe(button('Account'))
      await user.keyboard('{ArrowDown}')
      expect(document.activeElement).toBe(button('Help'))
      await user.tab({ shift: true })
      expect(document.activeElement).toBe(custom())
      await user.keyboard('{ArrowUp}')
      expect(document.activeElement).toBe(custom())
      if (custom().getAttribute('role') === 'spinbutton') expect(custom().getAttribute('aria-valuenow')).toBe('4')
      await user.tab()
      expect(document.activeElement).toBe(button('Help'))
    })

    it.each([
      ['a disclosure’s button (aria-expanded)', <Disclosure label="More" open={false} onOpenChange={() => {}}>Body</Disclosure>, () => screen.getByRole('button', { name: 'More' })],
      ['an info tip (a pop-up)', <InfoTip label="About gears">Gears</InfoTip>, () => screen.getByRole('button', { name: 'About gears' })],
      ['a button in a toolbar', <div role="toolbar" aria-label="Tools"><button type="button" tabIndex={0}>Cut</button><button type="button" tabIndex={-1}>Copy</button></div>, () => screen.getByRole('button', { name: 'Cut' })],
    ])('%s keeps its own stop', async (_, trailing, own) => {
      const user = userEvent.setup()
      render(ride(trailing))
      await user.tab()
      await user.keyboard('{ArrowDown}')
      expect(document.activeElement).toBe(button('Help'))
      await user.tab({ shift: true })
      expect(document.activeElement).toBe(own())
    })

    it.each([
      ['a plain button', <Button>Reset</Button>, () => screen.getByRole('button', { name: 'Reset' })],
      ['a link', <a href="/terms">Terms</a>, () => screen.getByRole('link', { name: 'Terms' })],
      ['a checkbox', <Checkbox checked onChange={() => {}} aria-label="Share" />, () => screen.getByRole('checkbox', { name: 'Share' })],
      ['a switch of the app’s own', <div role="switch" aria-checked="true" aria-label="Lights" tabIndex={0} />, () => screen.getByRole('switch', { name: 'Lights' })],
    ])('%s is one of its stops', async (_, trailing, pressed) => {
      const user = userEvent.setup()
      render(ride(trailing))
      await user.tab()
      await user.keyboard('{ArrowDown}')
      expect(document.activeElement).toBe(pressed())
      expect([button('Account'), pressed(), button('Help')].map(el => el.tabIndex)).toEqual([-1, 0, -1])
      await user.keyboard('{ArrowDown}')
      expect(document.activeElement).toBe(button('Help'))
    })

    it('leaves a token field’s tokens and their × out of its stops, and out of the tab order', async () => {
      const user = userEvent.setup()
      render(ride(<TokenField<string> label="Tags" labelHidden value={['road', 'gravel']} onChange={() => {}} parse={text => [text]} format={s => s} />))
      const tokens = [...document.querySelectorAll<HTMLElement>('.desk-token, .desk-token-remove')]
      expect(tokens).toHaveLength(4)
      for (const token of tokens) expect(token.getAttribute('tabindex')).toBe('-1')
      await user.tab()
      expect(document.activeElement).toBe(button('Account'))
      await user.keyboard('{ArrowDown}')
      expect(document.activeElement).toBe(button('Help'))
      await user.tab({ shift: true })
      expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Tags' }))
    })
  })

  it('keeps one tab stop in each of two Lists, one nested in a row of the other', () => {
    render(
      <List label="Outer">
        <ListRow title="Holder" trailing={<List label="Inner"><ListRow title="C" onOpen={() => {}} /><ListRow title="D" onOpen={() => {}} /></List>} />
        <ListRow title="A" onOpen={() => {}} />
      </List>,
    )
    expect([button('A'), button('C'), button('D')].map(el => el.tabIndex)).toEqual([0, 0, -1])
  })
})

describe('a List’s drawing (controls.css)', () => {
  const rules = parse([{ part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') }])
  const own = rules.filter(rule => rule.selectors.some(selector => selector.includes('.desk-list')))
  const plain = own.filter(rule => rule.at.length === 0 && !rule.selectors.some(selector => selector.includes(':dir(')))
  const drawn = (element: Element, name: string) => winner(plain, element, name)?.decls.get(name)

  it('is drawn by rules of its own', () => {
    expect(own.length).toBeGreaterThan(5)
  })

  it('draws every row a finger tall, whatever the pointer, a fact too: it grows with its text, never cut', () => {
    render(<Settings />)
    for (const row of document.querySelectorAll('.desk-list-row')) {
      expect(drawn(row, 'min-block-size'), row.textContent!).toBe('44px')
      expect(drawn(row, 'height')).toBeUndefined()
      expect(drawn(row, 'block-size')).toBeUndefined()
    }
  })

  it('stands an inset list on the surface, a card with the window’s corner and an edge that shows in dark too', () => {
    render(<Settings />)
    const card = document.querySelector('.desk-list-rows')!
    expect(drawn(card, 'background')).toBe('var(--desk-surface)')
    expect(drawn(card, 'border-radius')).toBe('var(--desk-radius)')
    expect(drawn(card, 'border')).toBe('1px solid color-mix(in srgb, var(--desk-ink) var(--desk-window-edge-ink), var(--desk-rule))')
  })

  it('splits rows with a hairline in the rule, from the text on, not under the leading picture', () => {
    render(<Settings />)
    const [first, second] = document.querySelectorAll('.desk-list-main')
    expect(drawn(first!, 'border-block-start')).toBeUndefined()
    expect(drawn(second!, 'border-block-start')).toBe('1px solid var(--desk-rule)')
  })

  it('names no side of the page: logical properties only, so it reads right to left too', () => {
    const physical = /^(margin|padding|border)-(left|right|top|bottom)|^(left|right|top|bottom|width|height)$/
    for (const rule of own) {
      for (const [name, value] of rule.decls) {
        expect(name, rule.selectors.join(', ')).not.toMatch(physical)
        // But the words that take their own direction (dir="auto"), which align as their row does, the rule Desk's labels
        // share for it: left, and right where the row reads right to left (text-align: match-parent, which Chrome doesn't take).
        const natural = rule.selectors.includes('.desk-list-text > [dir]') || rule.selectors.some(selector => selector.includes('.desk-list-text > [dir])'))
        if ((name === 'text-align' && !natural) || name === 'float') expect(value, rule.selectors.join(', ')).not.toMatch(/left|right/)
      }
    }
  })

  it('turns the chevron to the line’s end, so it points left in right to left', () => {
    const rtl = own.filter(rule => rule.selectors.some(selector => selector.includes('.desk-list-chevron:dir(rtl)')))
    expect(rtl.some(rule => rule.decls.has('transform'))).toBe(true)
  })

  it('shows hover only under a fine pointer, and a press in the ink mix Desk uses', () => {
    const hover = own.filter(rule => rule.selectors.some(selector => selector.includes(':hover')))
    expect(hover.length).toBeGreaterThan(0)
    for (const rule of hover) expect(inMedia(rule, 'hover: hover') && inMedia(rule, 'pointer: fine'), rule.selectors.join()).toBe(true)
    const pressed = own.filter(rule => rule.selectors.some(selector => selector.includes(':active')) && rule.at.length === 0)
    expect(pressed.map(rule => rule.decls.get('background'))).toContain('color-mix(in srgb, var(--desk-ink) 8%, var(--desk-surface))')
  })

  it('keeps the selected row marked under the pointer: its hover is not drawn over the selection', () => {
    render(<List label="Places"><ListRow title="Inbox" onOpen={() => {}} selected /></List>)
    const row = document.querySelector('.desk-list-row')!
    // A fine pointer's hover, outside forced colours, read as though the row were hovered.
    const hovered = own
      .filter(rule => !inMedia(rule, 'forced-colors: active') && rule.at.every(at => at.includes('hover: hover')))
      .map(rule => ({ ...rule, selectors: rule.selectors.map(selector => selector.replaceAll(':hover', '')) }))
    expect(winner(hovered, row, 'background')?.selectors).toContain('.desk-list-row[data-selected]')
  })

  it('rings the focused row in the focus ring', () => {
    const ring = own.find(rule => rule.selectors.includes('.desk-list-row:focus-visible') && rule.at.length === 0)
    expect(ring?.decls.get('outline')).toBe('2px solid var(--desk-focus-ring)')
  })

  it('keeps the card’s edge and its hairlines in CanvasText under forced colours, and a disabled row GrayText', () => {
    const forced = own.filter(rule => inMedia(rule, 'forced-colors: active'))
    const at = (selector: string, name: string) => forced.find(rule => rule.selectors.includes(selector))?.decls.get(name)
    expect(at('.desk-list[data-inset] .desk-list-rows', 'border-color')).toBe('CanvasText')
    expect(at('.desk-list-item + .desk-list-item .desk-list-main', 'border-color')).toBe('CanvasText')
    expect(at('.desk-list-row[data-disabled]', 'color')).toBe('GrayText')
  })

  it('dims a disabled row with GrayText alone under forced colours, not faded as well', () => {
    const forced = own.filter(rule => inMedia(rule, 'forced-colors: active'))
    for (const part of ['leading', 'title', 'chevron']) {
      expect(forced.find(rule => rule.selectors.includes(`.desk-list-row[data-disabled] .desk-list-${part}`))?.decls.get('opacity'), part).toBe('1')
    }
  })

  it('moves nothing: only colour fades, at the feedback duration', () => {
    for (const rule of own) {
      const transition = rule.decls.get('transition')
      if (transition) expect(transition, rule.selectors.join()).toMatch(/^(background-color|color) var\(--desk-duration-feedback\)/)
      expect(rule.decls.has('animation')).toBe(false)
    }
  })

  it('lets a fact’s words be selected', () => {
    const value = own.filter(rule => rule.selectors.includes('.desk-list-fact-value')).flatMap(rule => [...rule.decls])
    expect(new Map(value).get('user-select')).toBe('text')
  })
})
