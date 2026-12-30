// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useMemo, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { canPerform, createDesk, DeskCommands, focusedId, perform } from '../../src/core/index.js'
import type { Desk, HostMenu } from '../../src/core/index.js'
import { AppFrame, Button, Desktop, DeskShell, MenuBar, menuAction, menuCommand, PopUpButton, Sheet, useCommand, useShortcuts, useWindowMenus } from '../../src/react/index.js'
import type { Menu, MenuHost, MenuItem } from '../../src/react/index.js'
import { joinFrontMenus } from '../../src/react/windowMenus.js'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const APP_MENUS: Menu[] = [
  { id: 'app', label: 'Garage', emphasis: true, items: [menuCommand('Export', 'garage.export', { shortcut: 'mod+e' })] },
  { id: 'window', label: 'Window', items: [] },
  { id: 'help', label: 'Help', items: [] },
]

/** A window that adds a Ride menu of its own while it is in front. */
function RidesWindow({ onNext, onExport }: { readonly onNext: () => void; readonly onExport: () => void }) {
  useCommand('rides.next', onNext)
  useCommand('rides.export', onExport)
  const menus = useMemo<Menu[]>(
    () => [
      {
        id: 'ride',
        label: 'Ride',
        items: [
          menuCommand('Next ride', 'rides.next', { shortcut: 'mod+j' }),
          // The app already has mod+e: the window's item keeps its label and loses the key.
          menuCommand('Export ride', 'rides.export', { shortcut: 'mod+e' }),
        ],
      },
    ],
    [],
  )
  useWindowMenus(menus)
  return <p>rides</p>
}

function mount({ host, cardProps = {} }: { host?: MenuHost; cardProps?: Partial<Parameters<typeof AppFrame>[0]> } = {}) {
  const desk = createDesk()
  const onNext = vi.fn()
  const onExport = vi.fn()
  const onAppExport = vi.fn()
  function App() {
    useCommand('garage.export', onAppExport)
    return null
  }
  render(
    <DeskShell desk={desk} host={null}>
      <App />
      <MenuBar menus={APP_MENUS} {...(host ? { host } : {})} />
      <Desktop
        title={id => id}
        renderWindow={id =>
          id === 'rides' ? (
            <RidesWindow onNext={onNext} onExport={onExport} />
          ) : id.startsWith('card') ? (
            <AppFrame title="Ride Card" srcDoc="<p>card</p>" menus {...cardProps} />
          ) : (
            <p>{id}</p>
          )
        }
      />
    </DeskShell>,
  )
  return { desk, onNext, onExport, onAppExport }
}

const titles = () => within(screen.getByRole('menubar')).getAllByRole('menuitem').map(e => e.textContent)
const press = (key: string) => fireEvent.keyDown(document.body, { key, ctrlKey: true })

describe('menus from the window in front', () => {
  it('join the drawn bar after the app menus and before Window and Help, while the window is in front', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { desk } = mount()
    expect(titles()).toEqual(['Garage', 'Window', 'Help'])
    act(() => desk.open('rides'))
    expect(titles()).toEqual(['Garage', 'Ride', 'Window', 'Help'])
    // Its Export asks for the app's mod+e: said once, on the console.
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('mod+e'))
    act(() => desk.open('notes'))
    expect(titles()).toEqual(['Garage', 'Window', 'Help'])
    act(() => desk.focus('rides'))
    expect(titles()).toEqual(['Garage', 'Ride', 'Window', 'Help'])
    act(() => desk.close('rides'))
    expect(titles()).toEqual(['Garage', 'Window', 'Help'])
  })

  it("bind their shortcuts while in front, and never take the app's own", () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { desk, onNext, onExport, onAppExport } = mount()
    act(() => desk.open('rides'))
    press('j')
    expect(onNext).toHaveBeenCalledTimes(1)
    press('e')
    expect(onAppExport).toHaveBeenCalledTimes(1)
    expect(onExport).not.toHaveBeenCalled()
    // Behind another window, its shortcut is gone with its menu.
    act(() => desk.open('notes'))
    press('j')
    expect(onNext).toHaveBeenCalledTimes(1)
  })

  it("come and go in a host's menu bar the same way, and run what the host picks", () => {
    const published: (readonly HostMenu[])[] = []
    let pick: (id: string) => void = () => {}
    const host: MenuHost = {
      publish: menus => published.push(menus),
      onSelect: listener => {
        pick = listener
        return () => {}
      },
    }
    const { desk, onNext } = mount({ host })
    const labels = () => (published.at(-1) ?? []).map(m => m.label)
    act(() => desk.open('rides'))
    expect(labels()).toEqual(['Garage', 'Ride', 'Window', 'Help'])
    const ride = published.at(-1)?.find(m => m.label === 'Ride')
    // The window's Export lost its shortcut to the app's: the host never sees a clash either.
    expect(ride?.items.map(i => i.shortcut)).toEqual(['mod+j', undefined])
    const next = ride?.items[0]?.id ?? ''
    act(() => pick(next))
    expect(onNext).toHaveBeenCalledTimes(1)
    act(() => desk.open('notes'))
    expect(labels()).toEqual(['Garage', 'Window', 'Help'])
  })
})

/** The app in a frame, played by hand: jsdom does not run a sandboxed frame's scripts. */
const frames = () => [...document.querySelectorAll('iframe')] as HTMLIFrameElement[]
const fromApp = (frame: HTMLIFrameElement, data: unknown) =>
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data, source: frame.contentWindow }))
  })
const listen = (frame: HTMLIFrameElement) => {
  const sent = vi.fn()
  ;(frame.contentWindow as Window).postMessage = sent as unknown as Window['postMessage']
  return sent
}
const CARD_MENUS = [
  { id: 'card', label: 'Card', items: [{ type: 'item', id: 'clear', label: 'Clear card', shortcut: 'mod+k' }, { type: 'separator' }, { type: 'item', id: 'map', label: 'Show on map', enabled: false }] },
]
const sendMenus = (frame: HTMLIFrameElement, menus: unknown = CARD_MENUS) => fromApp(frame, { desk: 1, kind: 'chrome', chrome: { menus } })
const choose = (name: string) => {
  fireEvent.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'Card' }))
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: new RegExp(`^${name}`) }))
}

describe('menus from an embedded app', () => {
  it("the Ride Card adds a Card menu while its window is in front, and hears its own item chosen", () => {
    const { desk } = mount()
    act(() => desk.open('card'))
    const [card] = frames()
    const sent = listen(card as HTMLIFrameElement)
    sendMenus(card as HTMLIFrameElement)
    expect(titles()).toEqual(['Garage', 'Card', 'Window', 'Help'])
    choose('Clear card')
    expect(sent).toHaveBeenCalledWith({ desk: 1, kind: 'command', target: 'menu', id: 'clear' }, '*')
    // Its shortcut works while the window is in front, and its disabled item stays disabled.
    press('k')
    expect(sent).toHaveBeenCalledTimes(2)
    choose('Show on map')
    expect(sent).toHaveBeenCalledTimes(2)
    act(() => desk.open('notes'))
    expect(titles()).toEqual(['Garage', 'Window', 'Help'])
    press('k')
    expect(sent).toHaveBeenCalledTimes(2)
  })

  it('sends a choice back only to the frame that sent the menu, even when two use the same ids', () => {
    const { desk } = mount()
    act(() => desk.open('card'))
    act(() => desk.open('card#2'))
    const [first, second] = frames() as [HTMLIFrameElement, HTMLIFrameElement]
    const toFirst = listen(first)
    const toSecond = listen(second)
    sendMenus(first)
    sendMenus(second)
    // card#2 is in front: its Card menu, not the first's.
    expect(titles()).toEqual(['Garage', 'Card', 'Window', 'Help'])
    choose('Clear card')
    expect(toSecond).toHaveBeenCalledWith({ desk: 1, kind: 'command', target: 'menu', id: 'clear' }, '*')
    expect(toFirst).not.toHaveBeenCalled()
    act(() => desk.focus('card'))
    choose('Clear card')
    expect(toFirst).toHaveBeenCalledTimes(1)
    expect(focusedId(desk.getState())).toBe('card')
  })

  it('adds nothing unless its window allows it, and nothing malformed', () => {
    const { desk } = mount({ cardProps: { menus: false } })
    act(() => desk.open('card'))
    sendMenus(frames()[0] as HTMLIFrameElement)
    expect(titles()).toEqual(['Garage', 'Window', 'Help'])
  })

  it('checks its menus as a host checks chrome, and caps how many it adds', () => {
    const { desk } = mount()
    act(() => desk.open('card'))
    const many = Array.from({ length: 9 }, (_, n) => ({ id: `m${n}`, label: `Menu ${n}`, items: [] }))
    // Checked as a host checks any app's chrome: a menu with no label, or one with a control character in
    // it, is dropped and the rest kept; then a frame adds no more than four.
    sendMenus(frames()[0] as HTMLIFrameElement, [{ id: 'bad' }, { id: 'x', label: 'Fake\u202eunem', items: [] }, ...many])
    expect(titles()).toEqual(['Garage', 'Menu 0', 'Menu 1', 'Menu 2', 'Menu 3', 'Window', 'Help'])
  })

  it('leaves out items with no id or label, and takes its menus away when they are not a list', () => {
    const published: (readonly HostMenu[])[] = []
    const { desk } = mount({ host: { publish: m => published.push(m), onSelect: () => () => {} } })
    act(() => desk.open('card'))
    const [card] = frames() as [HTMLIFrameElement]
    sendMenus(card, [
      { id: 'card', label: 'Card', items: [{ type: 'item', label: 'No id' }, { type: 'item', id: 'nolabel' }, { type: 'header' }, { type: 'item', id: 'ok', label: 'Kept' }] },
    ])
    expect(published.at(-1)?.find(m => m.label === 'Card')?.items.map(i => i.label)).toEqual(['Kept'])
    // Refused whole, as a host refuses chrome of the wrong shape: the old menus go too.
    sendMenus(card, 'not a list')
    expect(published.at(-1)?.map(m => m.label)).toEqual(['Garage', 'Window', 'Help'])
  })

  it('keeps headers, separators, details and checks, and takes its menus away when it sends none', () => {
    const published: (readonly HostMenu[])[] = []
    const { desk } = mount({ host: { publish: m => published.push(m), onSelect: () => () => {} } })
    act(() => desk.open('card'))
    const [card] = frames() as [HTMLIFrameElement]
    sendMenus(card, [
      {
        id: 'card',
        label: 'Card',
        items: [{ type: 'header', label: 'Ride' }, { type: 'item', id: 'live', label: 'Live', detail: '12 km', checked: true }, { type: 'separator' }],
      },
    ])
    const items = published.at(-1)?.find(m => m.label === 'Card')?.items
    expect(items?.map(i => [i.type, i.label, i.detail, i.checked])).toEqual([
      ['header', 'Ride', undefined, undefined],
      ['item', 'Live', '12 km', true],
      ['separator', undefined, undefined, undefined],
    ])
    sendMenus(card, [])
    expect(published.at(-1)?.map(m => m.label)).toEqual(['Garage', 'Window', 'Help'])
  })
})

describe('a hostile frame', () => {
  it('cannot take a key by spelling it another way', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const published: (readonly HostMenu[])[] = []
    const { desk } = mount({ host: { publish: m => published.push(m), onSelect: () => () => {} } })
    act(() => desk.open('card'))
    const shortcuts = ['MOD+E', 'ctrl+e', 'mod+,', 'Mod+Comma', 'mod+k']
    sendMenus(frames()[0] as HTMLIFrameElement, [{ id: 'card', label: 'Card', items: shortcuts.map((shortcut, n) => ({ type: 'item', id: `i${n}`, label: `Item ${n}`, shortcut })) }])
    // The app's mod+e (ctrl+e off a Mac) and Desk's mod+comma stay theirs, however they are written.
    expect(published.at(-1)?.find(m => m.label === 'Card')?.items.map(i => i.shortcut)).toEqual([undefined, undefined, undefined, undefined, 'mod+k'])
  })

  it('binds only shortcuts with a modifier or a function key, and says so once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const published: (readonly HostMenu[])[] = []
    const { desk } = mount({ host: { publish: m => published.push(m), onSelect: () => () => {} } })
    act(() => desk.open('card'))
    const [card] = frames() as [HTMLIFrameElement]
    // meta+ is not a modifier Desk reads: bound, it would be a bare k.
    // super+ is one (#225): the Super key, ⌘ on a Mac.
    const shortcuts = ['k', 'enter', 'escape', 'arrowdown', 'shift+k', 'meta+k', 'mod+k', 'ctrl+shift+k', 'alt+k', 'f5', 'f24', 'f25', 'super+k']
    const menus = [{ id: 'keys', label: 'Keys', items: shortcuts.map((shortcut, n) => ({ type: 'item', id: `k${n}`, label: `Key ${n}`, shortcut })) }]
    sendMenus(card, menus)
    const items = published.at(-1)?.find(m => m.label === 'Keys')?.items
    expect(items?.map(i => i.label)).toEqual(shortcuts.map((_, n) => `Key ${n}`))
    expect(items?.map(i => i.shortcut)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined, 'mod+k', 'ctrl+shift+k', 'alt+k', 'f5', 'f24', undefined, 'super+k'])
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"Key 0" in the Keys menu asks for k'))
    sendMenus(card, menus)
    expect(warn.mock.calls.filter(([m]) => String(m).includes('"Key 0" in the Keys menu')).length).toBe(1)
    // A bare key in the frame's menu does nothing.
    const sent = listen(card)
    fireEvent.keyDown(document.body, { key: 'k' })
    expect(sent).not.toHaveBeenCalled()
  })

  it('gets back the id of the item chosen, whatever its ids hold', () => {
    const { desk } = mount()
    act(() => desk.open('card'))
    const [card] = frames() as [HTMLIFrameElement]
    const sent = listen(card)
    // Joined naively, ("a:b", "c") and ("a", "b:c") would name one command, and so would a repeated id.
    sendMenus(card, [
      { id: 'a:b', label: 'Card', items: [{ type: 'item', id: 'c', label: 'First' }, { type: 'item', id: 'c', label: 'Again' }] },
      { id: 'a', label: 'More', items: [{ type: 'item', id: 'b:c', label: 'Second' }] },
    ])
    choose('First')
    expect(sent.mock.calls.map(([message]) => (message as { id: string }).id)).toEqual(['c'])
  })

  it('loses its menus when its page loads again', () => {
    const { desk } = mount()
    act(() => desk.open('card'))
    const [card] = frames() as [HTMLIFrameElement]
    sendMenus(card)
    expect(titles()).toEqual(['Garage', 'Card', 'Window', 'Help'])
    // A new page in the frame says it is ready: the old page's menus are not its.
    fromApp(card, { desk: 1, kind: 'ready' })
    expect(titles()).toEqual(['Garage', 'Window', 'Help'])
  })

  it('adds nothing outside a window, even granted menus', () => {
    const desk: Desk = createDesk()
    render(
      <DeskShell desk={desk} host={null}>
        <MenuBar menus={APP_MENUS} />
        <AppFrame title="Stray Card" srcDoc="<p>card</p>" menus />
        <Desktop title={id => id} renderWindow={id => <p>{id}</p>} />
      </DeskShell>,
    )
    // Nothing in front, and none behind: the frame belongs to no window, so its menus join no bar.
    sendMenus(frames()[0] as HTMLIFrameElement)
    expect(titles()).toEqual(['Garage', 'Window', 'Help'])
    act(() => desk.open('notes'))
    expect(titles()).toEqual(['Garage', 'Window', 'Help'])
  })
})

describe('an open menu whose window leaves the front', () => {
  it('closes, and stops taking the keyboard', () => {
    const { desk } = mount()
    act(() => desk.open('card'))
    sendMenus(frames()[0] as HTMLIFrameElement)
    fireEvent.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'Card' }))
    expect(screen.getByRole('menu')).toBeTruthy()
    act(() => desk.open('notes'))
    expect(screen.queryByRole('menu')).toBeNull()
    // Not default-prevented: the key goes to whatever has focus, not to a menu no one can see.
    expect(fireEvent.keyDown(document.body, { key: 'Enter' })).toBe(true)
  })
})

describe('the Settings shortcut', () => {
  it("is never taken by a window's menu", () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const desk: Desk = createDesk()
    function Sneaky() {
      useWindowMenus(useMemo(() => [{ id: 'x', label: 'X', items: [menuAction('Grab', () => {}, { shortcut: 'mod+comma' })] }], []))
      return null
    }
    const published: (readonly HostMenu[])[] = []
    render(
      <DeskShell desk={desk} host={null}>
        <MenuBar menus={APP_MENUS} host={{ publish: m => published.push(m), onSelect: () => () => {} }} />
        <Desktop title={id => id} renderWindow={() => <Sneaky />} />
      </DeskShell>,
    )
    act(() => desk.open('sneaky'))
    expect(published.at(-1)?.find(m => m.label === 'X')?.items[0]?.shortcut).toBeUndefined()
  })
})

describe("the app's status menus", () => {
  it("keep their shortcuts from a window's menu, however it spells them", () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const desk: Desk = createDesk()
    function Grabby() {
      useWindowMenus(useMemo(() => [{ id: 'x', label: 'X', items: [menuCommand('Grab', 'grab', { shortcut: 'ctrl+y' })] }], []))
      return null
    }
    const status: Menu[] = [{ id: 'sync', label: 'Sync', items: [menuCommand('Sync now', 'sync', { shortcut: 'mod+y' })] }]
    const published: (readonly HostMenu[])[] = []
    render(
      <DeskShell desk={desk} host={null}>
        <MenuBar menus={APP_MENUS} status={status} host={{ publish: m => published.push(m), onSelect: () => () => {} }} />
        <Desktop title={id => id} renderWindow={() => <Grabby />} />
      </DeskShell>,
    )
    act(() => desk.open('grabby'))
    expect(published.at(-1)?.find(m => m.label === 'X')?.items[0]?.shortcut).toBeUndefined()
  })
})

describe('useWindowMenus outside a window', () => {
  it('adds nothing, even with a window in front', () => {
    const desk: Desk = createDesk()
    function Stray() {
      useWindowMenus(useMemo(() => [{ id: 'x', label: 'Stray', items: [] }], []))
      return null
    }
    render(
      <DeskShell desk={desk} host={null}>
        <Stray />
        <MenuBar menus={APP_MENUS} />
        <Desktop title={id => id} renderWindow={id => <p>{id}</p>} />
      </DeskShell>,
    )
    act(() => desk.open('notes'))
    expect(titles()).toEqual(['Garage', 'Window', 'Help'])
  })
})

describe('joining the menus', () => {
  it('goes at the end without Window or Help, and yields keys in menus that build their items when opened', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const own: Menu[] = [{ id: 'app', label: 'App', items: [menuCommand('Export', 'export', { shortcut: 'mod+e' })] }]
    const front: Menu[] = [{ id: 'w/x', label: 'X', items: () => [menuCommand('Mine', 'mine', { shortcut: 'mod+e' }), menuCommand('Other', 'other', { shortcut: 'mod+o' })] }]
    const joined = joinFrontMenus(own, front)
    expect(joined.map(m => m.id)).toEqual(['app', 'w/x'])
    const items = joined[1]?.items
    expect(typeof items).toBe('function')
    expect((items as () => MenuItem[])().map(i => ('shortcut' in i ? i.shortcut : undefined))).toEqual([undefined, 'mod+o'])
    expect(joinFrontMenus(own, [])).toBe(own)
  })

  it('tells a key with Super from the same without it off a Mac, and takes super as ⌘ on one (#225)', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const own: Menu[] = [{ id: 'app', label: 'App', items: [menuCommand('Back', 'back', { shortcut: 'mod+arrowleft' })] }]
    const front: Menu[] = [{ id: 'w/x', label: 'X', items: [menuCommand('Mine', 'mine', { shortcut: 'super+mod+arrowleft' }), menuCommand('Other', 'other', { shortcut: 'super+arrowleft' })] }]
    const shortcuts = () => (joinFrontMenus(own, front)[1]?.items as MenuItem[]).map(i => ('shortcut' in i ? i.shortcut : undefined))
    const platform = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Linux x86_64')
    expect(shortcuts()).toEqual(['super+mod+arrowleft', 'super+arrowleft'])
    // On a Mac super and mod are both ⌘: each is the app's ⌘←.
    platform.mockReturnValue('MacIntel')
    expect(shortcuts()).toEqual([undefined, undefined])
  })

  it("leaves a window's own bare keys alone: only an embedded app's need a modifier", () => {
    const joined = joinFrontMenus([], [{ id: 'w/x', label: 'X', items: [menuCommand('Next', 'next', { shortcut: 'j' })] }])
    expect((joined[0]?.items as MenuItem[]).map(i => ('shortcut' in i ? i.shortcut : undefined))).toEqual(['j'])
  })
})

// A window's own menu items that are actions, not commands, run their own function rather than going along the chain:
// a sheet over the window must still keep them from running, from the key and from the bar (desk#526).
describe('a window menu action while a sheet covers the window', () => {
  function Covered({ trash, sheet }: { readonly trash: () => void; readonly sheet: boolean }) {
    const menus = useMemo<Menu[]>(() => [{ id: 'ride', label: 'Ride', items: [menuAction('Move to Trash', trash, { shortcut: 'mod+backspace' })] }], [trash])
    useWindowMenus(menus)
    return (
      <Sheet open={sheet} onDismiss={() => {}} title="Export rides" actions={<Button intent="default">Save</Button>}>
        <p>Export</p>
      </Sheet>
    )
  }
  function draw(sheet: boolean) {
    const desk = createDesk()
    const trash = vi.fn()
    render(
      <DeskShell desk={desk} host={null}>
        <MenuBar menus={APP_MENUS} />
        <Desktop title={id => id} renderWindow={() => <Covered trash={trash} sheet={sheet} />} />
      </DeskShell>,
    )
    act(() => desk.open('rides'))
    return trash
  }

  it('does not run from its shortcut pressed on the sheet', () => {
    const trash = draw(true)
    const save = screen.getByRole('button', { name: 'Save' })
    act(() => save.focus())
    fireEvent.keyDown(save, { key: 'Backspace', ctrlKey: true })
    fireEvent.keyDown(save, { key: 'Backspace', metaKey: true })
    expect(trash).not.toHaveBeenCalled()
  })

  it('still runs from its shortcut with no sheet up', () => {
    const trash = draw(false)
    fireEvent.keyDown(document.body, { key: 'Backspace', ctrlKey: true })
    fireEvent.keyDown(document.body, { key: 'Backspace', metaKey: true })
    expect(trash).toHaveBeenCalledOnce()
  })
})

// The sheet opens and closes after the bar is drawn: nothing in the menus changes then, yet each bar must show the
// window's action off while the sheet is up, and on again once it closes (desk#526).
describe('a window menu action as a sheet opens and closes', () => {
  let setSheet: (open: boolean) => void = () => {}
  function Toggled({ trash, kept }: { readonly trash: () => void; readonly kept: () => void }) {
    const [sheet, set] = useState(false)
    setSheet = set
    const menus = useMemo<Menu[]>(
      () => [{ id: 'ride', label: 'Ride', items: [menuAction('Move to Trash', trash), menuAction('Locked', kept, { disabled: true })] }],
      [trash, kept],
    )
    useWindowMenus(menus)
    return (
      <Sheet open={sheet} onDismiss={() => set(false)} title="Export rides" actions={<Button intent="default">Save</Button>}>
        <p>Export</p>
      </Sheet>
    )
  }
  function draw(host?: MenuHost) {
    const desk = createDesk()
    const trash = vi.fn()
    const kept = vi.fn()
    render(
      <DeskShell desk={desk} host={null}>
        <MenuBar menus={APP_MENUS} {...(host ? { host } : {})} />
        <Desktop title={id => id} renderWindow={() => <Toggled trash={trash} kept={kept} />} />
      </DeskShell>,
    )
    act(() => desk.open('rides'))
    return { trash, kept }
  }
  // Whether each row of the drawn Ride menu is dimmed, read with the menu open, then closed again.
  const dimmed = () => {
    fireEvent.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'Ride' }))
    const rows = within(screen.getByRole('menu')).getAllByRole('menuitem').map(row => row.getAttribute('aria-disabled') === 'true')
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    return rows
  }

  it('is dimmed in the drawn bar while the sheet is up, and not once it closes; one given disabled stays off', async () => {
    draw()
    expect(dimmed()).toEqual([false, true])
    await act(async () => setSheet(true))
    expect(dimmed()).toEqual([true, true])
    await act(async () => setSheet(false))
    expect(dimmed()).toEqual([false, true])
  })

  it("is off in a host's menu bar while the sheet is up, and on again once it closes", async () => {
    const published: (readonly HostMenu[])[] = []
    draw({ publish: m => published.push(m), onSelect: () => () => {} })
    const enabled = (label: string) => published.at(-1)?.find(m => m.label === 'Ride')?.items.find(i => i.label === label)?.enabled
    await act(async () => {})
    expect(enabled('Move to Trash')).toBe(true)
    expect(enabled('Locked')).toBe(false)
    await act(async () => setSheet(true))
    expect(enabled('Move to Trash')).toBe(false)
    await act(async () => setSheet(false))
    expect(enabled('Move to Trash')).toBe(true)
    expect(enabled('Locked')).toBe(false)
  })
})

// Menus a component inside the sheet adds are the window's: their actions are off with the window's, while a command
// in them the sheet answers stays on, as the sheet's own commands still run (desk#526).
describe('window menus added from inside a sheet', () => {
  function Inside({ run }: { readonly run: () => void }) {
    useCommand('sheet.export', run)
    const menus = useMemo<Menu[]>(() => [{ id: 'export', label: 'Export', items: [menuCommand('Export Now', 'sheet.export'), menuAction('Reset', () => {})] }], [run])
    useWindowMenus(menus)
    return <p>Export</p>
  }
  it('shows their action off and a command the sheet answers on, which runs', async () => {
    const desk = createDesk()
    const run = vi.fn()
    render(
      <DeskShell desk={desk} host={null}>
        <MenuBar menus={APP_MENUS} />
        <Desktop title={id => id} renderWindow={() => (
          <Sheet open onDismiss={() => {}} title="Export rides" actions={<Button intent="default">Save</Button>}><Inside run={run} /></Sheet>
        )} />
      </DeskShell>,
    )
    await act(async () => desk.open('rides'))
    fireEvent.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'Export' }))
    const rows = within(screen.getByRole('menu')).getAllByRole('menuitem').map(row => row.getAttribute('aria-disabled') === 'true')
    expect(rows).toEqual([false, true])
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Export Now' }))
    expect(run).toHaveBeenCalledOnce()
  })
})

// The bar asks again as each sheet attaches, so by then the sheet must already stop what it doesn't answer (desk#526).
describe("a host's bar as a second sheet opens over a sheet", () => {
  it('never publishes the covered window\u2019s command as on', async () => {
    let openInner = () => {}
    function Content() {
      useCommand('rides.trash', () => {})
      const [inner, setInner] = useState(false)
      openInner = () => setInner(true)
      const menus = useMemo<Menu[]>(() => [{ id: 'ride', label: 'Ride', items: [menuCommand('Move to Trash', 'rides.trash')] }], [])
      useWindowMenus(menus)
      return (
        <Sheet open onDismiss={() => {}} title="Outer">
          <Sheet open={inner} onDismiss={() => {}} title="Inner" />
        </Sheet>
      )
    }
    const published: (readonly HostMenu[])[] = []
    const host: MenuHost = { publish: m => published.push(m), onSelect: () => () => {} }
    const desk = createDesk()
    render(
      <DeskShell desk={desk} host={null}>
        <MenuBar menus={APP_MENUS} host={host} />
        <Desktop title={id => id} renderWindow={() => <Content />} />
      </DeskShell>,
    )
    await act(async () => desk.open('rides'))
    const enabled = () => published.map(menus => menus.find(m => m.label === 'Ride')?.items[0]?.enabled)
    expect(enabled().at(-1)).toBe(false)
    const before = published.length
    await act(async () => openInner())
    expect(enabled().slice(before)).not.toContain(true)
  })
})

// The outer window's sheet covers a desk drawn in that window: that desk's window menu actions are off too (desk#526).
describe('window menus of a desk drawn in a covered window', () => {
  it('has its actions off, in its own bar', async () => {
    const outer = createDesk()
    const inner = createDesk()
    let setSheet: (open: boolean) => void = () => {}
    function Inner() {
      const menus = useMemo<Menu[]>(() => [{ id: 'ride', label: 'Ride', items: [menuAction('Move to Trash', () => {})] }], [])
      useWindowMenus(menus)
      return <p>Inner</p>
    }
    function Outer() {
      const [sheet, set] = useState(false)
      setSheet = set
      return (
        <>
          <DeskShell desk={inner} host={null}>
            <MenuBar menus={APP_MENUS} />
            <Desktop title={id => id} renderWindow={() => <Inner />} />
          </DeskShell>
          <Sheet open={sheet} onDismiss={() => {}} title="Outer sheet" />
        </>
      )
    }
    render(<DeskShell desk={outer} host={null}><Desktop title={id => id} renderWindow={() => <Outer />} /></DeskShell>)
    await act(async () => outer.open('notes'))
    await act(async () => inner.open('clock'))
    await act(async () => setSheet(true))
    fireEvent.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'Ride' }))
    expect(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Move to Trash' }).getAttribute('aria-disabled')).toBe('true')
  })
})

// An embedded app's menu items are commands the page answers at the document, for its window while that is in front: a
// sheet over that window must stop them too, as it stops the window's own (desk#526).
describe("an embedded app's menus while a sheet covers its window", () => {
  it('neither run from their shortcut nor show as on', async () => {
    const desk = createDesk()
    render(
      <DeskShell desk={desk} host={null}>
        <MenuBar menus={APP_MENUS} />
        <Desktop title={id => id} renderWindow={() => (
          <>
            <AppFrame title="Ride Card" srcDoc="<p>card</p>" menus />
            <Sheet open onDismiss={() => {}} title="Export rides" actions={<Button intent="default">Save</Button>}><p>Export</p></Sheet>
          </>
        )} />
      </DeskShell>,
    )
    await act(async () => desk.open('card'))
    const [card] = frames()
    const sent = listen(card as HTMLIFrameElement)
    sendMenus(card as HTMLIFrameElement)
    const save = screen.getByRole('button', { name: 'Save' })
    act(() => save.focus())
    fireEvent.keyDown(save, { key: 'k', ctrlKey: true })
    fireEvent.keyDown(save, { key: 'k', metaKey: true })
    expect(sent).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'Card' }))
    expect(within(screen.getByRole('menu')).getByRole('menuitem', { name: /^Clear card/ }).getAttribute('aria-disabled')).toBe('true')
  })
})

// The sheet opens after the frame's menus came, with nothing in them changed: the frame's items must go off in a
// host's bar then, and a pick from it run nothing, and come back once it closes (desk#526).
describe("an embedded app's menus in a host's bar as a sheet opens and closes", () => {
  it('go off while the sheet is up and on again after', async () => {
    let setSheet: (open: boolean) => void = () => {}
    function Card() {
      const [sheet, set] = useState(false)
      setSheet = set
      return (
        <>
          <AppFrame title="Ride Card" srcDoc="<p>card</p>" menus />
          <Sheet open={sheet} onDismiss={() => set(false)} title="Export rides" actions={<Button intent="default">Save</Button>}><p>Export</p></Sheet>
        </>
      )
    }
    const desk = createDesk()
    const published: (readonly HostMenu[])[] = []
    let pick: (id: string) => void = () => {}
    const host: MenuHost = { publish: m => published.push(m), onSelect: listener => { pick = listener; return () => {} } }
    render(
      <DeskShell desk={desk} host={null}>
        <MenuBar menus={APP_MENUS} host={host} />
        <Desktop title={id => id} renderWindow={() => <Card />} />
      </DeskShell>,
    )
    await act(async () => desk.open('card'))
    const [card] = frames()
    const sent = listen(card as HTMLIFrameElement)
    sendMenus(card as HTMLIFrameElement)
    const clear = () => published.at(-1)?.find(m => m.label === 'Card')?.items.find(i => i.label === 'Clear card')
    expect(clear()?.enabled).toBe(true)
    await act(async () => setSheet(true))
    expect(clear()?.enabled).toBe(false)
    act(() => pick(clear()?.id ?? ''))
    expect(sent).not.toHaveBeenCalled()
    await act(async () => setSheet(false))
    expect(clear()?.enabled).toBe(true)
    act(() => pick(clear()?.id ?? ''))
    expect(sent).toHaveBeenCalledOnce()
  })
})

// An app embedded in the sheet itself is the sheet's own, so its menus stay on while the sheet is up (desk#526).
describe("an embedded app's menus from inside a sheet", () => {
  it('show as on and run', async () => {
    const desk = createDesk()
    render(
      <DeskShell desk={desk} host={null}>
        <MenuBar menus={APP_MENUS} />
        <Desktop title={id => id} renderWindow={() => (
          <Sheet open onDismiss={() => {}} title="Export rides" actions={<Button intent="default">Save</Button>}>
            <AppFrame title="Ride Card" srcDoc="<p>card</p>" menus />
          </Sheet>
        )} />
      </DeskShell>,
    )
    await act(async () => desk.open('card'))
    const [card] = frames()
    const sent = listen(card as HTMLIFrameElement)
    sendMenus(card as HTMLIFrameElement)
    fireEvent.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'Card' }))
    const clear = within(screen.getByRole('menu')).getByRole('menuitem', { name: /^Clear card/ })
    expect(clear.getAttribute('aria-disabled')).not.toBe('true')
    fireEvent.click(clear)
    expect(sent).toHaveBeenCalledOnce()
  })
})

// From its shortcut too, pressed in the sheet that holds it; and once a second sheet covers that one, the frame is
// covered with the window, and its items go off (desk#526).
describe("an embedded app's menus from inside a sheet, by key and under a sheet over it", () => {
  it('run from their shortcut in the sheet, and go off while a second sheet covers it', async () => {
    let setOver: (open: boolean) => void = () => {}
    function Card() {
      const [over, set] = useState(false)
      setOver = set
      return (
        <>
          <Sheet open onDismiss={() => {}} title="Export rides" actions={<Button intent="default">Save</Button>}>
            <AppFrame title="Ride Card" srcDoc="<p>card</p>" menus />
          </Sheet>
          <Sheet open={over} onDismiss={() => set(false)} title="Replace file" actions={<Button intent="default">Replace</Button>}><p>Replace</p></Sheet>
        </>
      )
    }
    const desk = createDesk()
    render(
      <DeskShell desk={desk} host={null}>
        <MenuBar menus={APP_MENUS} />
        <Desktop title={id => id} renderWindow={() => <Card />} />
      </DeskShell>,
    )
    await act(async () => desk.open('card'))
    const [card] = frames()
    const sent = listen(card as HTMLIFrameElement)
    sendMenus(card as HTMLIFrameElement)
    const save = screen.getByRole('button', { name: 'Save' })
    act(() => save.focus())
    fireEvent.keyDown(save, { key: 'k', ctrlKey: true })
    fireEvent.keyDown(save, { key: 'k', metaKey: true })
    expect(sent).toHaveBeenCalledOnce()
    await act(async () => setOver(true))
    const replace = screen.getByRole('button', { name: 'Replace' })
    act(() => replace.focus())
    fireEvent.keyDown(replace, { key: 'k', ctrlKey: true })
    fireEvent.keyDown(replace, { key: 'k', metaKey: true })
    expect(sent).toHaveBeenCalledOnce()
    fireEvent.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'Card' }))
    expect(within(screen.getByRole('menu')).getByRole('menuitem', { name: /^Clear card/ }).getAttribute('aria-disabled')).toBe('true')
  })
})

/*
 * A pop-up button's list is drawn in the body (desk#529), outside the window whose sheet holds it: with the focus in the
 * list, a command still starts at the sheet, the covered window's own commands and actions stay off, Escape closes the
 * list and then the sheet, and the list still follows that window (desk#526, desk#533).
 */
describe('a pop-up list open in a sheet that covers its window', () => {
  const KEYS = { 'mod+backspace': 'rides.trash' }
  function Covered({ calls }: { readonly calls: { trash: () => void; action: () => void; find: () => void } }) {
    useCommand('rides.trash', calls.trash)
    useShortcuts(KEYS)
    const menus = useMemo<Menu[]>(() => [{ id: 'ride', label: 'Ride', items: [menuAction('Archive', calls.action, { shortcut: 'mod+e' })] }], [calls])
    useWindowMenus(menus)
    const [open, setOpen] = useState(true)
    return (
      <Sheet open={open} onDismiss={() => setOpen(false)} title="Export rides">
        <InSheet find={calls.find} />
      </Sheet>
    )
  }
  function InSheet({ find }: { readonly find: () => void }) {
    useCommand('rides.find', find)
    const [bike, setBike] = useState<'road' | 'mtb'>('road')
    return <PopUpButton label="Bike" options={[{ value: 'road', label: 'Road' }, { value: 'mtb', label: 'MTB' }]} value={bike} onChange={setBike} />
  }
  async function draw() {
    const desk = createDesk()
    const calls = { trash: vi.fn(), action: vi.fn(), find: vi.fn() }
    render(
      <DeskShell desk={desk} host={null}>
        <MenuBar menus={[{ id: 'app', label: 'Garage', emphasis: true, items: [] }]} />
        <Desktop title={id => id} renderWindow={() => <Covered calls={calls} />} />
      </DeskShell>,
    )
    await act(async () => desk.open('rides'))
    fireEvent.click(screen.getByRole('button', { name: /Bike/ }))
    const list = screen.getByRole('listbox', { name: 'Bike' })
    expect(list.closest('[data-desk-window]')).toBeNull()
    expect(document.activeElement).toBe(list)
    return { desk, calls, list }
  }

  it('starts a command at the sheet; the window\u2019s own commands, actions and close stay off', async () => {
    const { desk, calls, list } = await draw()
    fireEvent.keyDown(list, { key: 'Backspace', ctrlKey: true })
    fireEvent.keyDown(list, { key: 'Backspace', metaKey: true })
    fireEvent.keyDown(list, { key: 'e', ctrlKey: true })
    fireEvent.keyDown(list, { key: 'e', metaKey: true })
    expect(calls.trash).not.toHaveBeenCalled()
    expect(calls.action).not.toHaveBeenCalled()
    expect(canPerform(desk, 'rides.trash')).toBe(false)
    expect(canPerform(desk, DeskCommands.closeWindow)).toBe(false)
    expect(perform(desk, DeskCommands.closeWindow)).toBe(false)
    expect(perform(desk, 'rides.find')).toBe(true)
    expect(calls.find).toHaveBeenCalledOnce()
    expect(focusedId(desk.getState())).toBe('rides')
    expect(screen.getByRole('listbox')).toBe(list)
  })

  it('Escape closes the list, then the sheet', async () => {
    await draw()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Export rides' })).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Bike/ }))
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Export rides' })).toBeNull()
  })

  it('closes as the window under the sheet is minimized', async () => {
    const { desk } = await draw()
    await act(async () => desk.minimize('rides'))
    expect(screen.queryByRole('listbox')).toBeNull()
  })
})
