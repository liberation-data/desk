// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createElement, useEffect, useRef, useState } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDesk, DeskCommands, WILL_PERFORM } from '../../src/core/index.js'
import type { Desk } from '../../src/core/index.js'
import {
  Desktop,
  DeskProvider,
  MenuBar,
  menuAction,
  menuCommand,
  menuHeader,
  menuSeparator,
  PopUpButton,
  Sheet,
  useCommand,
  useDeskState,
  windowMenuItems,
} from '../../src/react/index.js'
import type { HostMenu, Menu, MenuBarHandle, MenuHost } from '../../src/react/index.js'
import { DrawnMenuBar } from '../../src/react/MenuBar.js'
import { parse } from '../stylesheet.js'

afterEach(cleanup)

function Rides() {
  const [exported, setExported] = useState(0)
  useCommand('rides.export', () => setExported(n => n + 1))
  return <p>{`exported ${exported}`}</p>
}

function Notes() {
  const field = useRef<HTMLTextAreaElement>(null)
  const [log, setLog] = useState('nothing')
  useCommand('edit.clear', () => setLog('cleared field'), { at: field })
  useCommand('edit.clear', () => setLog('cleared window'))
  return (
    <>
      <textarea ref={field} aria-label="Note" />
      <p>{log}</p>
    </>
  )
}

function Bar({ onAbout, desk, shortcuts }: { readonly onAbout: () => void; readonly desk: Desk; readonly shortcuts?: boolean }) {
  useDeskState()
  const menus: Menu[] = [
    { id: 'app', label: 'Garage', items: [menuAction('About Garage', onAbout), menuSeparator(), menuAction('Disabled thing', () => {}, { disabled: true })] },
    {
      id: 'ride',
      label: 'Ride',
      items: [menuHeader('Rides'), menuCommand('Export rides', 'rides.export', { shortcut: 'mod+e' }), menuCommand('Clear', 'edit.clear')],
    },
    {
      id: 'window',
      label: 'Window',
      items: () => [
        menuCommand('Arrange', DeskCommands.arrange),
        menuCommand('Next window', DeskCommands.nextWindow, { shortcut: 'alt+]' }),
        menuSeparator(),
        ...windowMenuItems(desk.getState(), desk.focus, id => id.toUpperCase()),
      ],
    },
  ]
  const status: Menu[] = [{ id: 'service', label: 'Service, 2 due', title: <span>Service 2</span>, items: [menuAction('Chain', () => desk.open('service'))] }]
  return <MenuBar menus={menus} status={status} leading={<b>Garage</b>} trailing={<span>Sun 14 Sep</span>} {...(shortcuts === undefined ? {} : { shortcuts })} />
}

function mount(shortcuts?: boolean) {
  const desk = createDesk()
  const onAbout = vi.fn()
  render(
    <DeskProvider desk={desk}>
      <Bar desk={desk} onAbout={onAbout} {...(shortcuts === undefined ? {} : { shortcuts })} />
      <Desktop title={id => id} renderWindow={id => (id === 'notes' ? <Notes /> : <Rides />)} />
    </DeskProvider>,
  )
  return { desk, onAbout }
}

const title = (name: string) => within(screen.getByRole('menubar')).getByRole('menuitem', { name })
const menu = () => screen.getByRole('menu')
const item = (name: string | RegExp) => {
  const found = [
    ...within(menu()).queryAllByRole('menuitem', { name }),
    ...within(menu()).queryAllByRole('menuitemcheckbox', { name }),
  ]
  if (found.length !== 1) throw new Error(`Expected one menu item named ${String(name)}, found ${found.length}`)
  return found[0] as HTMLElement
}
const key = (k: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key: k, ...init })

describe('MenuBar', () => {
  it('opens a menu on click and runs an action', () => {
    const { onAbout } = mount()
    fireEvent.click(title('Garage'))
    expect(title('Garage').getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(item('About Garage'))
    expect(onAbout).toHaveBeenCalledOnce()
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('shows unavailable commands disabled, and does nothing when they are chosen', () => {
    const { desk } = mount()
    fireEvent.click(title('Ride'))
    expect(item(/Export rides/).getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(item(/Export rides/))
    expect(screen.getByRole('menu')).toBeTruthy()
    fireEvent.click(title('Ride'))
    act(() => desk.open('rides'))
    fireEvent.click(title('Ride'))
    expect(item(/Export rides/).getAttribute('aria-disabled')).toBeNull()
  })

  it('sends a command to the key window', () => {
    const { desk } = mount()
    act(() => desk.open('rides'))
    fireEvent.click(title('Ride'))
    fireEvent.click(item(/Export rides/))
    expect(screen.getByText('exported 1')).toBeTruthy()
  })

  it('reaches the element that had focus, because opening a menu does not take it', () => {
    const { desk } = mount()
    act(() => desk.open('notes'))
    act(() => screen.getByRole('textbox', { name: 'Note' }).focus())
    fireEvent.click(title('Ride'))
    fireEvent.click(item('Clear'))
    expect(screen.getByText('cleared field')).toBeTruthy()
  })

  it('shows and binds shortcuts', () => {
    const { desk } = mount()
    act(() => desk.open('rides'))
    fireEvent.click(title('Ride'))
    expect(item(/Export rides/).textContent).toMatch(/E/)
    fireEvent.click(title('Ride'))
    fireEvent.keyDown(document.body, { key: 'e', metaKey: true, ctrlKey: false })
    fireEvent.keyDown(document.body, { key: 'e', ctrlKey: true, metaKey: false })
    expect(screen.getByText('exported 1')).toBeTruthy()
  })

  it("runs a command item with its args from its shortcut, as when it is chosen (#160)", () => {
    const got: unknown[] = []
    function Zoom() {
      useCommand<number>('zoom', a => void got.push(a))
      return <MenuBar menus={[{ id: 'view', label: 'View', items: [menuCommand('200%', 'zoom', { args: 2, shortcut: 'ctrl+2' })] }]} />
    }
    render(
      <DeskProvider desk={createDesk()}>
        <Zoom />
      </DeskProvider>,
    )
    fireEvent.click(title('View'))
    fireEvent.click(item(/200%/))
    fireEvent.keyDown(document.body, { key: '2', ctrlKey: true })
    expect(got).toEqual([2, 2])
  })

  it('runs falsy args from the shortcut of an item built by a function, and of a status menu', () => {
    const got: unknown[] = []
    function Zoom() {
      useCommand<unknown>('zoom', a => void got.push(a))
      return (
        <MenuBar
          menus={[{ id: 'view', label: 'View', items: () => [menuCommand('Reset', 'zoom', { args: 0, shortcut: 'ctrl+0' })] }]}
          status={[{ id: 'st', label: 'St', items: [menuCommand('Off', 'zoom', { args: false, shortcut: 'ctrl+9' })] }]}
        />
      )
    }
    render(
      <DeskProvider desk={createDesk()}>
        <Zoom />
      </DeskProvider>,
    )
    fireEvent.keyDown(document.body, { key: '0', ctrlKey: true })
    fireEvent.keyDown(document.body, { key: '9', ctrlKey: true })
    expect(got).toEqual([0, false])
  })

  it('shows shortcuts but binds none with shortcuts={false}, and the item still runs from the menu', () => {
    const { desk } = mount(false)
    act(() => desk.open('rides'))
    fireEvent.keyDown(document.body, { key: 'e', metaKey: true })
    fireEvent.keyDown(document.body, { key: 'e', ctrlKey: true })
    expect(screen.getByText('exported 0')).toBeTruthy()
    fireEvent.click(title('Ride'))
    expect(item(/Export rides/).textContent).toMatch(/E/)
    fireEvent.click(item(/Export rides/))
    expect(screen.getByText('exported 1')).toBeTruthy()
  })

  it('binds shortcuts in a menu that builds its items when opened, before it is ever opened', () => {
    const { desk } = mount()
    act(() => {
      desk.open('rides')
      desk.open('notes')
    })
    act(() => void fireEvent.keyDown(document.body, { key: ']', code: 'BracketRight', altKey: true }))
    expect(desk.getState().stack.at(-1)).toBe('rides')
  })

  it('lists open windows with the key window checked', () => {
    const { desk } = mount()
    act(() => {
      desk.open('rides')
      desk.open('notes')
    })
    fireEvent.click(title('Window'))
    expect(item('NOTES').getAttribute('aria-checked')).toBe('true')
    expect(item('RIDES').getAttribute('aria-checked')).toBe('false')
    fireEvent.click(item('RIDES'))
    fireEvent.click(title('Window'))
    expect(item('RIDES').getAttribute('aria-checked')).toBe('true')
  })

  it('switches menus when the pointer moves to another title while one is open', () => {
    mount()
    fireEvent.click(title('Garage'))
    fireEvent.pointerEnter(title('Window'))
    expect(within(menu()).getByRole('menuitem', { name: 'Arrange' })).toBeTruthy()
  })

  it('opens the title a finger taps while another menu is open, rather than closing both', () => {
    mount()
    fireEvent.click(title('Garage'))
    // A tap enters the title just before it clicks it: the switch is the click's, not the entering's.
    fireEvent.pointerEnter(title('Window'), { pointerType: 'touch' })
    fireEvent.click(title('Window'))
    expect(title('Window').getAttribute('aria-expanded')).toBe('true')
    expect(within(menu()).getByRole('menuitem', { name: 'Arrange' })).toBeTruthy()
  })

  it('lights the row under the pointer and lets it go as the pointer leaves, but keeps a row the keyboard chose', () => {
    mount()
    fireEvent.click(title('Garage'))
    fireEvent.pointerMove(item('About Garage'))
    expect(menu().getAttribute('aria-activedescendant')).toBe(item('About Garage').id)
    fireEvent.pointerLeave(item('About Garage'))
    expect(menu().hasAttribute('aria-activedescendant')).toBe(false)
    fireEvent.click(title('Garage'))

    act(() => title('Garage').focus())
    key('ArrowDown')
    const chosen = menu().getAttribute('aria-activedescendant')!
    fireEvent.pointerLeave(document.getElementById(chosen)!)
    expect(menu().getAttribute('aria-activedescendant')).toBe(chosen)
  })

  it('closes when the pointer goes down outside', () => {
    mount()
    fireEvent.click(title('Garage'))
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('closes when the window loses focus, so it takes no keys meant for wherever focus comes back to', () => {
    mount()
    fireEvent.click(title('Garage'))
    act(() => {
      window.dispatchEvent(new Event('blur'))
    })
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('works from the keyboard: open, move past separators and disabled items, choose', () => {
    const { onAbout } = mount()
    act(() => title('Garage').focus())
    key('ArrowDown')
    const active = () => document.getElementById(menu().getAttribute('aria-activedescendant') ?? '')?.textContent
    expect(active()).toContain('About Garage')
    key('ArrowDown') // skips the separator and the disabled item, wraps to itself
    expect(active()).toContain('About Garage')
    key('Enter')
    expect(onAbout).toHaveBeenCalledOnce()
  })

  it('scrolls a row the keyboard reaches into view, and leaves a row the pointer rests on where it is', () => {
    // A long menu stops at a height and scrolls, so a row moved to by the keyboard can be below the fold.
    const reveal = vi.fn()
    Element.prototype.scrollIntoView = reveal
    try {
      const { desk } = mount()
      act(() => { desk.open('rides'); desk.open('notes') })
      act(() => title('Window').focus())
      key('ArrowDown')
      key('ArrowDown')
      const active = document.getElementById(menu().getAttribute('aria-activedescendant') ?? '')
      expect(active?.textContent).toContain('Next window')
      expect(reveal).toHaveBeenLastCalledWith({ block: 'nearest' })
      expect(reveal.mock.contexts.at(-1)).toBe(active)

      reveal.mockClear()
      fireEvent.pointerMove(item('Arrange'))
      expect(reveal).not.toHaveBeenCalled()
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
    }
  })

  // desk#355: an action's shortcut was shown but not bound, so a key the menu showed did nothing.
  it('runs an action from the shortcut it shows, while it is enabled, and leaves a bare one to a field', () => {
    const minimize = vi.fn()
    const mark = vi.fn()
    const later = vi.fn()
    function Actions({ off }: { readonly off: boolean }) {
      return (
        <>
          <MenuBar
            menus={[
              {
                id: 'window',
                label: 'Window',
                items: [menuAction('Minimize', minimize, { shortcut: 'mod+m' }), menuAction('Mark', mark, { shortcut: 'u' }), menuAction('Later', later, { shortcut: 'mod+l', disabled: off })],
              },
            ]}
          />
          <input aria-label="Search" />
        </>
      )
    }
    const desk = createDesk()
    const { rerender } = render(
      <DeskProvider desk={desk}>
        <Actions off />
      </DeskProvider>,
    )
    expect(fireEvent.keyDown(document.body, { key: 'm', ctrlKey: true })).toBe(false)
    expect(minimize).toHaveBeenCalledOnce()
    // A held key repeats it, as a command's does and as a Mac's menus do (held ⌘Z keeps undoing).
    fireEvent.keyDown(document.body, { key: 'm', ctrlKey: true, repeat: true })
    expect(minimize).toHaveBeenCalledTimes(2)
    minimize.mockClear()
    fireEvent.keyDown(document.body, { key: 'l', ctrlKey: true })
    expect(later).not.toHaveBeenCalled()
    rerender(
      <DeskProvider desk={desk}>
        <Actions off={false} />
      </DeskProvider>,
    )
    fireEvent.keyDown(document.body, { key: 'l', ctrlKey: true })
    expect(later).toHaveBeenCalledOnce()
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Search' }), { key: 'u' })
    expect(mark).not.toHaveBeenCalled()
    fireEvent.keyDown(document.body, { key: 'u' })
    expect(mark).toHaveBeenCalledOnce()
  })

  // desk#461: a field being typed in finishes its text only before what reads the form, chosen or by its shortcut.
  describe('endsEditing', () => {
    it('an action chosen from one menu runs that menu’s, not another’s with the same label', () => {
      const heard: string[] = []
      render(
        <DeskProvider desk={createDesk()}>
          <MenuBar
            menus={[
              { id: 'edit', label: 'Edit', items: [menuAction('Delete', () => heard.push('edit'))] },
              { id: 'message', label: 'Message', items: [menuAction('Delete', () => heard.push('message'), { endsEditing: true })] },
            ]}
          />
          <input aria-label="To" />
        </DeskProvider>,
      )
      screen.getByRole('textbox', { name: 'To' }).focus()
      fireEvent.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'Message' }))
      fireEvent.click(screen.getByRole('menuitem', { name: /^Delete/ }))
      expect(heard).toEqual(['message'])
    })

    function Form({ heard, host }: { readonly heard: string[]; readonly host?: MenuHost }) {
      useCommand('doc.save', () => heard.push('save'), { at: 'app', endsEditing: true })
      useCommand('doc.undo', () => heard.push('undo'), { at: 'app' })
      const to = useRef<HTMLInputElement>(null)
      useEffect(() => {
        const at = to.current
        const listen = () => heard.push('announced')
        at?.addEventListener(WILL_PERFORM, listen)
        return () => at?.removeEventListener(WILL_PERFORM, listen)
      }, [heard])
      return (
        <>
          <MenuBar
            {...(host ? { host } : {})}
            menus={[
              {
                id: 'file',
                label: 'File',
                items: [
                  menuAction('Send', () => heard.push('send'), { shortcut: 'mod+enter', endsEditing: true }),
                  menuAction('Bold', () => heard.push('bold'), { shortcut: 'mod+b' }),
                  menuCommand('Save', 'doc.save', { shortcut: 'mod+s' }),
                  menuCommand('Undo', 'doc.undo', { shortcut: 'mod+z' }),
                ],
              },
            ]}
          />
          <input aria-label="To" ref={to} />
        </>
      )
    }
    const field = () => screen.getByRole('textbox', { name: 'To' })

    it('chosen from the bar: before Send and a command whose handler is marked, not before Bold or Undo', () => {
      const heard: string[] = []
      render(<DeskProvider desk={createDesk()}><Form heard={heard} /></DeskProvider>)
      field().focus()
      for (const name of ['Send', 'Bold', 'Save', 'Undo']) {
        fireEvent.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'File' }))
        fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(`^${name}`) }))
      }
      expect(heard).toEqual(['announced', 'send', 'bold', 'announced', 'save', 'undo'])
      expect(document.activeElement).toBe(field())
    })

    it('by its shortcut, typed in the field: the same', () => {
      const heard: string[] = []
      render(<DeskProvider desk={createDesk()}><Form heard={heard} /></DeskProvider>)
      field().focus()
      for (const key of ['Enter', 'b', 's', 'z']) fireEvent.keyDown(field(), { key, ctrlKey: true })
      expect(heard).toEqual(['announced', 'send', 'bold', 'announced', 'save', 'undo'])
    })

    it('chosen in a host’s menu bar: the same', () => {
      const heard: string[] = []
      let choose: ((id: string) => void) | null = null
      let published: readonly HostMenu[] = []
      const host: MenuHost = { publish: menus => void (published = menus), onSelect: l => ((choose = l), () => {}) }
      render(<DeskProvider desk={createDesk()}><Form heard={heard} host={host} /></DeskProvider>)
      field().focus()
      for (const label of ['Send', 'Bold', 'Save', 'Undo']) {
        const id = published.flatMap(m => m.items).find(i => i.label === label)?.id
        act(() => choose?.(id ?? ''))
      }
      expect(heard).toEqual(['announced', 'send', 'bold', 'announced', 'save', 'undo'])
    })
  })

  it('gives a key a command and an action share to the command while it can run, and binds actions in a menu built when opened', () => {
    const action = vi.fn()
    let off = false
    let can = true
    function Both({ shortcuts = true }: { readonly shortcuts?: boolean }) {
      useCommand('rides.export', () => action('command'), { enabled: () => can })
      const items = () => [menuCommand('Export', 'rides.export', { shortcut: 'mod+e' }), menuAction('Send', () => action('action'), { shortcut: 'mod+e' }), menuAction('Mark', () => action('mark'), { shortcut: 'mod+u', disabled: () => off })]
      return <MenuBar shortcuts={shortcuts} menus={[{ id: 'file', label: 'File', items }]} />
    }
    const desk = createDesk()
    const { rerender } = render(
      <DeskProvider desk={desk}>
        <Both />
      </DeskProvider>,
    )
    fireEvent.keyDown(document.body, { key: 'e', ctrlKey: true })
    can = false
    fireEvent.keyDown(document.body, { key: 'e', ctrlKey: true })
    fireEvent.keyDown(document.body, { key: 'u', ctrlKey: true })
    off = true
    fireEvent.keyDown(document.body, { key: 'u', ctrlKey: true })
    off = false
    fireEvent.keyDown(document.body, { key: 'u', ctrlKey: true, isComposing: true })
    expect(action.mock.calls.flat()).toEqual(['command', 'action', 'mark'])
    rerender(
      <DeskProvider desk={desk}>
        <Both shortcuts={false} />
      </DeskProvider>,
    )
    fireEvent.keyDown(document.body, { key: 'u', ctrlKey: true })
    expect(action).toHaveBeenCalledTimes(3)
  })

  it('sends a command chosen from the keyboard back to where focus was before the bar, and gives it focus back', () => {
    const { desk } = mount()
    act(() => desk.open('notes'))
    const field = screen.getByRole('textbox', { name: 'Note' })
    act(() => field.focus())
    act(() => title('Ride').focus())
    key('ArrowUp') // opens at the last item: Clear
    key('Enter')
    expect(screen.getByText('cleared field')).toBeTruthy()
    expect(document.activeElement).toBe(field)
  })

  // desk#344: with the keyboard on a title, items were enabled as the window answered, not as where it had been.
  it('opened from the keyboard, enables an item as the place focus came from would answer it', () => {
    function Draft() {
      const field = useRef<HTMLTextAreaElement>(null)
      useCommand('edit.bold', () => {}, { at: field })
      useCommand('edit.italic', () => {}, { at: field })
      return <textarea ref={field} aria-label="Draft" />
    }
    const desk = createDesk()
    render(
      <DeskProvider desk={desk}>
        <MenuBar
          menus={[
            { id: 'format', label: 'Format', items: [menuCommand('Bold', 'edit.bold')] },
            { id: 'style', label: 'Style', items: [menuCommand('Italic', 'edit.italic')] },
          ]}
        />
        <Desktop title={id => id} renderWindow={() => <Draft />} />
      </DeskProvider>,
    )
    act(() => desk.open('draft'))
    act(() => screen.getByRole('textbox', { name: 'Draft' }).focus())
    act(() => title('Format').focus())
    key('ArrowDown')
    expect(item('Bold').getAttribute('aria-disabled')).not.toBe('true')
    // Moving to the next menu from the keyboard still asks from there.
    key('ArrowRight')
    expect(item('Italic').getAttribute('aria-disabled')).not.toBe('true')
    key('ArrowLeft')
    // Opened with the pointer, a choice runs from where the focus is, the title: the item asks from there too.
    key('Escape')
    fireEvent.click(title('Format'))
    expect(item('Bold').getAttribute('aria-disabled')).toBe('true')
  })

  it('still sends a command back to where focus was after the window lost the focus and got it back', () => {
    const { desk } = mount()
    act(() => desk.open('notes'))
    const field = screen.getByRole('textbox', { name: 'Note' })
    act(() => field.focus())
    act(() => title('Ride').focus())
    // Another window takes the focus and gives it back: the title has it again, from nowhere on the page.
    fireEvent.blur(title('Ride'), { relatedTarget: null })
    fireEvent.blur(window)
    fireEvent.focus(window)
    fireEvent.focus(title('Ride'), { relatedTarget: null })
    key('ArrowUp')
    key('Enter')
    expect(screen.getByText('cleared field')).toBeTruthy()
    expect(document.activeElement).toBe(field)
  })

  it('goes to the first and last item with Home and End, and closes on Tab', () => {
    const { desk } = mount()
    act(() => {
      desk.open('a')
      desk.open('b')
    })
    act(() => title('Window').focus())
    key('ArrowDown')
    const active = () => document.getElementById(menu().getAttribute('aria-activedescendant') ?? '')?.textContent
    key('End')
    expect(active()).toContain('B')
    key('Home')
    expect(active()).toContain('Arrange')
    key('Tab')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('moves between menus with arrow keys, and Escape returns focus to the title', () => {
    mount()
    act(() => title('Garage').focus())
    key('ArrowDown')
    key('ArrowRight')
    expect(title('Ride').getAttribute('aria-expanded')).toBe('true')
    key('Escape')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(title('Ride'))
  })

  it('closes on Escape while a window has a sheet up, and leaves the sheet: the menu is in front of it', () => {
    const desk = createDesk()
    desk.open('rides')
    const onDismiss = vi.fn()
    render(
      <DeskProvider desk={desk}>
        <MenuBar menus={[{ id: 'app', label: 'Garage', items: [menuAction('About Garage', () => {})] }]} />
        <Desktop title={id => id} renderWindow={() => <Sheet open onDismiss={onDismiss} title="Export rides" />} />
      </DeskProvider>,
    )
    fireEvent.click(title('Garage'))
    key('Escape')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('jumps to an item by its first letter', () => {
    const { desk } = mount()
    act(() => {
      desk.open('a')
      desk.open('b')
    })
    act(() => title('Window').focus())
    key('ArrowDown')
    key('n')
    expect(document.getElementById(menu().getAttribute('aria-activedescendant') ?? '')?.textContent).toContain('Next window')
  })

  it('is one tab stop with arrow keys between titles, status menus included', () => {
    mount()
    const titles = within(screen.getByRole('menubar')).getAllByRole('menuitem')
    expect(titles.filter(t => t.tabIndex === 0)).toHaveLength(1)
    act(() => title('Window').focus())
    key('ArrowRight')
    expect(document.activeElement).toBe(title('Service, 2 due'))
    key('ArrowRight')
    expect(document.activeElement).toBe(title('Garage'))
  })

  // HIG §9: the titles lie along the line, so Left and Right follow it (desk#603): in right to left the next menu is to the left.
  const mountIn = (dirs: readonly ('ltr' | 'rtl')[]) => {
    const desk = createDesk()
    const bar = <DeskProvider desk={desk}><Bar desk={desk} onAbout={() => {}} /></DeskProvider>
    render(dirs.reduceRight((inner, dir) => <div dir={dir}>{inner}</div>, bar))
  }

  it('moves to the next title on Left where the bar reads right to left; Home and End stay first and last', () => {
    mountIn(['rtl'])
    act(() => title('Garage').focus())
    key('ArrowLeft')
    expect(document.activeElement).toBe(title('Ride'))
    key('ArrowRight')
    expect(document.activeElement).toBe(title('Garage'))
    key('ArrowRight')
    expect(document.activeElement).toBe(title('Service, 2 due'))
    key('Home')
    expect(document.activeElement).toBe(title('Garage'))
    key('End')
    expect(document.activeElement).toBe(title('Service, 2 due'))
  })

  it('opens the next menu on Left from an open menu where the bar reads right to left; Up and Down stay in it', () => {
    mountIn(['rtl'])
    act(() => title('Garage').focus())
    key('ArrowDown')
    key('ArrowLeft')
    expect(title('Ride').getAttribute('aria-expanded')).toBe('true')
    key('ArrowDown')
    expect(title('Ride').getAttribute('aria-expanded')).toBe('true')
    key('ArrowRight')
    expect(title('Garage').getAttribute('aria-expanded')).toBe('true')
  })

  it('reads the direction as the key is pressed, for a menu opened by a click in a bar turned right to left since it drew', () => {
    mountIn(['ltr'])
    document.querySelector('[dir]')!.setAttribute('dir', 'rtl')
    fireEvent.click(title('Garage'))
    key('ArrowLeft')
    expect(title('Ride').getAttribute('aria-expanded')).toBe('true')
  })

  it('reads the direction at the bar, so a left-to-right one in a right-to-left page moves on with Right', () => {
    mountIn(['rtl', 'ltr'])
    act(() => title('Garage').focus())
    key('ArrowRight')
    expect(document.activeElement).toBe(title('Ride'))
    key('ArrowLeft')
    expect(document.activeElement).toBe(title('Garage'))
    key('ArrowDown')
    key('ArrowRight')
    expect(title('Ride').getAttribute('aria-expanded')).toBe('true')
  })

  it('opens a status menu from its trailing edge, so one at the end of the bar stays on screen', () => {
    mount()
    const slot = (name: string) => title(name).closest('.desk-menubar-slot')!
    expect(slot('Service, 2 due').getAttribute('data-align')).toBe('end')
    expect(slot('Window').hasAttribute('data-align')).toBe(false)
    const css = readFileSync('src/css/menus.css', 'utf8')
    expect(css).toMatch(/\.desk-menubar-slot\[data-align="end"\] \.desk-menu \{\s*inset-inline-start: auto;\s*inset-inline-end: 0;/)
  })

  it('keeps one tab stop when the menu that had it leaves the bar', () => {
    // A window in front adds its menus; arrow to the last title, and when that window goes the bar is shorter.
    const desk = createDesk()
    const extra: Menu = { id: 'ride', label: 'Ride', items: [menuAction('Go', () => {})] }
    const view = (menus: Menu[]) => (
      <DeskProvider desk={desk}>
        <MenuBar menus={menus} />
      </DeskProvider>
    )
    const app: Menu = { id: 'app', label: 'Garage', items: [menuAction('About', () => {})] }
    const { rerender } = render(view([app, extra]))
    act(() => title('Garage').focus())
    key('End')
    expect(document.activeElement).toBe(title('Ride'))
    rerender(view([app]))
    expect(title('Garage').tabIndex).toBe(0)
  })

  it('keeps the full text of a detail on hover, since a long one is cut to fit the row', () => {
    const reason = 'failing since 28 Sep 10:14, 3 times — ForsetiClient[transactionId=45117] could not acquire EXCLUSIVE NODE(756)'
    render(
      <DeskProvider desk={createDesk()}>
        <MenuBar menus={[{ id: 'jobs', label: 'Jobs', items: [menuAction('Ingesting a book', () => {}, { detail: reason })] }]} />
      </DeskProvider>,
    )
    fireEvent.click(title('Jobs'))
    expect(within(menu()).getByText(reason).getAttribute('title')).toBe(reason)
  })

  it('goes back where it came from on Escape from a title, as it does after a choice', () => {
    const { desk } = mount()
    act(() => desk.open('notes'))
    const field = screen.getByRole('textbox', { name: 'Note' })
    act(() => field.focus())
    act(() => title('Ride').focus())
    key('ArrowDown')
    key('Escape')
    expect(document.activeElement).toBe(title('Ride'))
    key('Escape')
    expect(document.activeElement).toBe(field)
  })

  it('draws a menu’s icon and badge from Desk’s icons, named by its label; a title of its own wins', () => {
    render(
      <DeskProvider desk={createDesk()}>
        <MenuBar
          menus={[]}
          status={[
            { id: 'alerts', label: 'Alerts, 120 waiting', icon: 'bell', badge: '99+', items: [] },
            { id: 'new', label: 'Something new', badge: '', items: [] },
            { id: 'own', label: 'Service', icon: 'gear', title: <span>Own title</span>, items: [] },
          ]}
        />
      </DeskProvider>,
    )
    const alerts = title('Alerts, 120 waiting')
    expect(alerts.querySelector('svg path')?.getAttribute('d')).toBeTruthy()
    expect(alerts.querySelector('.desk-menubar-badge')?.textContent).toBe('99+')
    expect(alerts.textContent).toBe('99+')
    // An empty badge is a dot, with the label as the title.
    expect(title('Something new').querySelector('.desk-menubar-badge')?.textContent).toBe('')
    expect(title('Something new').textContent).toBe('Something new')
    expect(title('Service').textContent).toBe('Own title')
    expect(title('Service').querySelector('svg')).toBeNull()
  })

  it('shows a status menu’s meaning by its icon or its word, never by its colour alone: on GNOME’s bar its words are all ink (desk#409)', () => {
    // Every status menu the API draws itself, without a title of the app's own: an icon, a badge or neither.
    const status: Menu[] = []
    for (const icon of [undefined, 'bell', 'mic-off'] as const)
      for (const badge of [undefined, '', '3']) {
        const id = `s${status.length}`
        status.push({ id, label: `Status ${id}`, ...(icon ? { icon } : {}), ...(badge === undefined ? {} : { badge }), items: [] })
      }
    render(
      <DeskProvider desk={createDesk()}>
        <MenuBar menus={[]} status={status} />
      </DeskProvider>,
    )
    for (const menu of status) {
      const face = title(menu.label)
      const icon = face.querySelector('svg path')?.getAttribute('d')
      // Its word is its label, drawn; or its icon, named by the label. A badge beside either is never all it shows.
      const word = [...face.childNodes].filter(node => !(node instanceof Element && node.classList.contains('desk-menubar-badge'))).map(node => node.textContent).join('')
      expect(Boolean(icon) || word === menu.label, menu.id).toBe(true)
      if (!menu.icon) expect(word, menu.id).toBe(menu.label)
      expect(face.getAttribute('aria-label') ?? face.textContent, menu.id).toBe(menu.label)
    }
  })

  /** GNOME's bar's rules for words, read from looks.css: its children's ink, and what a surface of its own inside it takes back. */
  const barRules = () => {
    const looks = parse([{ part: 'looks', css: readFileSync('src/css/looks.css', 'utf8') }]).filter(rule => rule.at.length === 0)
    return {
      restore: looks.find(rule => rule.decls.get('--desk-word-ink') === 'initial')!,
      children: looks.find(rule => rule.decls.get('--desk-word-ink') === 'var(--desk-ink)')!,
      bar: looks.find(rule => rule.opened.join() === '[data-look="gnome"] .desk-menubar' && rule.decls.has('--desk-shell-ok'))!,
    }
  }

  it('marks every panel of Desk’s own that opens from the bar as a surface of its own: its open menu, and a popup list in `trailing`, drawn in the body as from the shell (desk#409, desk#529)', () => {
    render(
      <div data-look="gnome">
        <DeskProvider desk={createDesk()}>
          <MenuBar
            menus={[{ id: 'file', label: 'File', items: [menuAction('New', () => {})] }]}
            status={[{ id: 'sync', label: 'Sync', icon: 'bell', items: [menuAction('Sync now', () => {})] }]}
            trailing={<PopUpButton label="Account" value="a" onChange={() => {}} options={[{ value: 'a', label: 'Work' }, { value: 'b', label: 'Home' }]} />}
          />
        </DeskProvider>
      </div>,
    )
    const bar = screen.getByRole('menubar').closest('.desk-menubar')!
    const opened: Element[] = []
    for (const title of ['File', 'Sync']) {
      fireEvent.click(screen.getByRole('menuitem', { name: title }))
      opened.push(...bar.querySelectorAll('.desk-menu'))
      fireEvent.click(screen.getByRole('menuitem', { name: title }))
    }
    // The menus are drawn inside the bar, so it is the bar's rules that reach them.
    expect(opened.map(el => el.className)).toEqual(['desk-menu', 'desk-menu'])
    for (const el of opened) expect(el.hasAttribute('data-desk-surface'), el.className).toBe(true)
    // And the bar itself, and its own words, are not one.
    expect(bar.querySelectorAll('[data-desk-surface]')).toHaveLength(0)
    // A popup list is drawn in the body, as a popover is (desk#529): still a surface of its own, and marked as opened from
    // the shell, so it takes GNOME's dark set there, as the bar's own menus have it.
    fireEvent.click(within(bar as HTMLElement).getByRole('button', { name: /Account/ }))
    const list = screen.getByRole('listbox', { name: 'Account' })
    expect(bar.contains(list)).toBe(false)
    expect(list.hasAttribute('data-desk-surface')).toBe(true)
    expect(list.hasAttribute('data-desk-shell')).toBe(true)
  })

  it('marks a menu opened from the keyboard, and one that gave way for room or a status menu that did, as a surface of its own too (desk#409)', () => {
    const handle = { current: null as MenuBarHandle | null }
    const { container } = render(
      <div data-look="gnome">
        <DeskProvider desk={createDesk()}>
          <DrawnMenuBar
            menus={[{ id: 'file', label: 'File', items: [menuAction('New', () => {})] }]}
            yielding={[{ id: 'app', label: 'Ride', items: [menuAction('Go', () => {})] }]}
            yieldingStatus={[{ id: 'other', label: 'Other', icon: 'bell', items: [menuAction('Look', () => {})] }]}
            handle={handle}
          />
        </DeskProvider>
      </div>,
    )
    for (const id of ['file', 'app', 'other']) {
      act(() => handle.current!.open(id))
      const open = [...container.querySelectorAll('.desk-menubar .desk-menu')]
      expect(open, id).toHaveLength(1)
      expect(open[0]!.getAttribute('data-desk-surface'), id).toBe('')
      fireEvent.keyDown(open[0]!, { key: 'Escape' })
    }
    // Every open menu was closed again, its mark with it.
    expect(container.querySelectorAll('[data-desk-surface]')).toHaveLength(0)
  })

  it('gives an element marked data-desk-surface inside GNOME’s bar, at any depth, the dark set’s states and link back; an unmarked one keeps the bar’s ink (desk#409)', () => {
    const { restore, children, bar: own } = barRules()
    const surfaces = restore.opened.join(', ')
    const words = ['--desk-ok', '--desk-warn', '--desk-bad', '--desk-info']
    // What it takes back is what the bar keeps of the dark set's for it, and the link worked out without the bar's ink.
    expect(Object.fromEntries(restore.decls)).toEqual({ '--desk-word-ink': 'initial', ...Object.fromEntries(words.map(name => [name, `var(${name.replace('--desk-', '--desk-shell-')})`])) })
    for (const name of words) expect(own.decls.get(name.replace('--desk-', '--desk-shell-')), name).toBe(`var(${name})`)
    for (const name of [...words, '--desk-word-ink']) expect(children.decls.get(name), name).toBe('var(--desk-ink)')
    const { container } = render(
      <div data-look="gnome">
        <DeskProvider desk={createDesk()}>
          <MenuBar
            menus={[]}
            trailing={[
              <span key="m"><div data-desk-surface="" data-panel="marked"><span data-panel="inside" /></div></span>,
              <span key="u"><div data-panel="unmarked"><div role="dialog" data-panel="role" /></div></span>,
              <dialog key="d" open data-panel="dialog" />,
              <div key="p" popover="manual" data-panel="popover" />,
              <span key="w" data-panel="word" />,
            ]}
          />
        </DeskProvider>
      </div>,
    )
    const panels = Object.fromEntries([...container.querySelectorAll('[data-panel]')].map(el => [el.getAttribute('data-panel'), el.matches(surfaces)]))
    // A role is no mark: a panel says it is a surface, and one that doesn't keeps the ink, which is safe (lightLayers.test.ts).
    expect(panels).toEqual({ marked: true, inside: false, unmarked: false, role: false, dialog: true, popover: true, word: false })
    for (const name of ['unmarked', 'role', 'word']) expect(container.querySelector(`[data-panel="${name}"]`)!.closest(children.opened.join(', ')), name).not.toBeNull()
    // What is inside a marked surface inherits what it took back.
    expect(container.querySelector('[data-panel="inside"]')!.closest(surfaces)?.getAttribute('data-panel')).toBe('marked')
    expect(screen.getByRole('menubar').matches(surfaces)).toBe(false)
    // As jsdom cascades it (custom properties inherited, left unresolved).
    const style = document.head.appendChild(document.createElement('style'))
    style.textContent = readFileSync('src/css/looks.css', 'utf8')
    try {
      const got = (panel: string, names: string[]) => {
        const computed = getComputedStyle(container.querySelector(`[data-panel="${panel}"]`)!)
        return names.map(name => computed.getPropertyValue(name).trim())
      }
      const back = words.map(name => `var(${name.replace('--desk-', '--desk-shell-')})`)
      const ink = Array(5).fill('var(--desk-ink)')
      // `initial` is the guaranteed-invalid value, which jsdom shows as nothing: the link's var() then takes its fallback.
      for (const panel of ['marked', 'dialog']) expect(got(panel, ['--desk-word-ink', ...words]), panel).toEqual(['', ...back])
      for (const panel of ['unmarked', 'role', 'word']) expect(got(panel, ['--desk-word-ink', ...words]), panel).toEqual(ink)
      // Inside a marked one, its states inherit what it took back (jsdom inherits `initial` wrongly, so the link is the browser's to show).
      expect(got('inside', words)).toEqual(back)
    } finally {
      style.remove()
    }
  })

  it('renders leading and trailing content', () => {
    mount()
    expect(within(screen.getByRole('menubar')).getByText('Sun 14 Sep')).toBeTruthy()
  })
})

// Short of room, the trailing text gives way and the menus keep their width; on a phone's width the bar and its
// titles draw closer. jsdom lays nothing out, so the stylesheet is read.
describe('the menu bar on a narrow screen', () => {
  const css = readFileSync('src/css/menus.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const looks = readFileSync('src/css/looks.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const rules = (text: string, selector: string) =>
    [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, list]) => list!.split(',').map(s => s.trim()).includes(selector)).map(([, , body]) => body!)

  it('lets the trailing text shrink to an ellipsis on one line, and not the menus', () => {
    expect(rules(css, '.desk-menubar-trailing').join('')).toMatch(/min-width: 0;/)
    expect(rules(css, '.desk-menubar-trailing > *').join('')).toMatch(/min-width: 0;[\s\S]*overflow: hidden;[\s\S]*text-overflow: ellipsis;/)
    expect(rules(css, '.desk-menubar-slot').join('')).toMatch(/flex: none;/)
  })

  it('never clips the trailing area nor sets its wrapping, and keeps a control there whole, so what it opens is drawn whole', () => {
    // The area itself: no overflow or white-space rule at any width. An account menu's dropdown, absolutely
    // placed below its button inside the area, would be cut off, and the note in it held to one line.
    const area = rules(css, '.desk-menubar-trailing').join('')
    expect(area).not.toMatch(/overflow|white-space/)
    // Text gives way on one line…
    expect(rules(css, '.desk-menubar-trailing > *').join('')).toMatch(/white-space: nowrap;/)
    // …and a control, or anything holding one, keeps its size, draws outside itself and wraps as its own.
    const controls = css.match(/\.desk-menubar-trailing > :is\(([^)]*)\),\s*\.desk-menubar-trailing > :has\(([^)]*)\)\s*\{([^}]*)\}/)
    expect(controls).not.toBeNull()
    // No bare [role]: a clock with role="timer" is text, and still gives way.
    for (const list of [controls![1]!, controls![2]!]) expect(list.split(',').map(x => x.trim())).toEqual(['button', 'a', 'input', 'select', 'textarea', '[tabindex]', '[popover]', 'summary'])
    expect(controls![3]).toMatch(/flex: none;[\s\S]*min-width: auto;[\s\S]*overflow: visible;[\s\S]*white-space: normal;/)
    // It comes after the rule that lets text give way, so it wins.
    expect(css.indexOf('.desk-menubar-trailing > :is(')).toBeGreaterThan(css.indexOf('.desk-menubar-trailing > * {'))
  })

  it('puts bare trailing text in an element, so it can give way too', () => {
    render(<DeskProvider desk={createDesk()}><MenuBar menus={[]} trailing="Sun 14 Sep" /></DeskProvider>)
    expect(screen.getByText('Sun 14 Sep').tagName).toBe('SPAN')
    expect(screen.getByText('Sun 14 Sep').parentElement!.className).toBe('desk-menubar-trailing')
  })

  it('wraps a bare 0 too, and keeps the keys and order of a list', () => {
    const { container, unmount } = render(<DeskProvider desk={createDesk()}><MenuBar menus={[]} trailing={0} /></DeskProvider>)
    expect(container.querySelector('.desk-menubar-trailing')!.innerHTML).toBe('<span>0</span>')
    unmount()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<DeskProvider desk={createDesk()}><MenuBar menus={[]} trailing={[<b key="a">3 new</b>, null, 'Sun 14 Sep']} /></DeskProvider>)
    expect(screen.getByText('3 new').parentElement!.innerHTML).toBe('<b>3 new</b><span>Sun 14 Sep</span>')
    expect(error).not.toHaveBeenCalled()
    error.mockRestore()
  })

  it('closes up the bar under 480px, after its own rules, and no look puts the padding back', () => {
    const narrow = css.indexOf('@media (max-width: 480px)')
    expect(narrow).toBeGreaterThan(css.indexOf('.desk-menubar {'))
    expect(narrow).toBeGreaterThan(css.indexOf('.desk-menubar-title {'))
    expect(css.slice(narrow)).toMatch(/\.desk-menubar \{\s*padding: 0 4px;\s*gap: 0;[\s\S]*\.desk-menubar-title \{\s*padding: 0 6px;/)
    for (const selector of ['.desk-menubar', '.desk-menubar-title'])
      for (const body of rules(looks, `[data-look="gnome"] ${selector}`).concat(rules(looks, `[data-look="windows"] ${selector}`)))
        expect(body).not.toMatch(/(^|[\s;])(padding|gap):/)
  })
})

describe('the menu bar on a server', () => {
  it('renders, menus and all, with nothing in front', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const html = renderToString(
      createElement(DeskProvider, {
        desk: createDesk(),
        children: createElement(MenuBar, { menus: [{ id: 'file', label: 'File', items: [menuAction('Export', () => {})] }] }),
      }),
    )
    expect(html).toContain('File')
    expect(errors).not.toHaveBeenCalled()
  })
})

describe('opening a menu from code (#182)', () => {
  function Bar({ onPick }: { readonly onPick: (source: string) => void }) {
    const bar = useRef<MenuBarHandle>(null)
    const menus: Menu[] = [{ id: 'file', label: 'File', items: [menuAction('New', () => {})] }]
    const status: Menu[] = [{ id: 'source', label: 'Local', items: [menuAction('Local', () => onPick('local')), menuAction('Cloud', () => onPick('cloud'))] }]
    return (
      <>
        <button type="button" onClick={() => bar.current?.open('source')}>Source widget</button>
        <button type="button" onClick={() => bar.current?.open('nowhere')}>Lost widget</button>
        <button type="button" onClick={() => bar.current?.open('file')}>File widget</button>
        <MenuBar menus={menus} status={status} handle={bar} />
      </>
    )
  }
  // The status menu's title, ahead of its item of the same name.
  const source = () => within(screen.getByRole('menubar')).getAllByRole('menuitem', { name: 'Local' })[0]!
  const mount = (props: { onPick?: (source: string) => void } = {}) => {
    const desk = createDesk()
    render(<DeskProvider desk={desk}><Bar onPick={props.onPick ?? (() => {})} /></DeskProvider>)
  }

  it('opens a status menu ready for the keys, and gives the focus back to what opened it once chosen', () => {
    const onPick = vi.fn()
    mount({ onPick })
    const widget = screen.getByRole('button', { name: 'Source widget' })
    widget.focus()
    fireEvent.click(widget)
    const menu = screen.getByRole('menu')
    expect(within(menu).getByRole('menuitem', { name: 'Local' })).toBeTruthy()
    const title = screen.getByRole('menuitem', { name: 'Local', expanded: true })
    expect(document.activeElement).toBe(title)
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' })
    expect(onPick).toHaveBeenCalledWith('cloud')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(widget)
  })

  it('does nothing for a menu it does not have', () => {
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Lost widget' }))
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('goes back to what opened it on Escape, as from a click on its title, and says the bar is done with', () => {
    const onClose = vi.fn()
    const bar = { current: null as MenuBarHandle | null }
    render(
      <DeskProvider desk={createDesk()}>
        <button type="button">Source widget</button>
        <DrawnMenuBar menus={[]} status={[{ id: 'source', label: 'Local', items: [menuAction('Cloud', () => {})] }]} handle={bar} onClose={onClose} />
      </DeskProvider>,
    )
    const widget = screen.getByRole('button', { name: 'Source widget' })
    act(() => widget.focus())
    act(() => bar.current!.open('source'))
    expect(screen.getByRole('menu')).toBeTruthy()
    key('Escape')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(widget)
    expect(onClose).toHaveBeenCalledExactlyOnceWith('escape')
  })

  it('goes back to what opened it when its open title is clicked', () => {
    mount()
    const widget = screen.getByRole('button', { name: 'Source widget' })
    widget.focus()
    fireEvent.click(widget)
    fireEvent.click(source())
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(widget)
  })

  it('closes on a click away, saying so once', () => {
    const onClose = vi.fn()
    const bar = { current: null as MenuBarHandle | null }
    render(
      <DeskProvider desk={createDesk()}>
        <p>Elsewhere</p>
        <DrawnMenuBar menus={[{ id: 'file', label: 'File', items: [menuAction('New', () => {})] }]} handle={bar} onClose={onClose} />
      </DeskProvider>,
    )
    act(() => bar.current!.open('file'))
    fireEvent.pointerDown(screen.getByText('Elsewhere'))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onClose).toHaveBeenCalledExactlyOnceWith('away')
  })

  it('switches from a menu already open, and gives the focus back once chosen', () => {
    const onPick = vi.fn()
    mount({ onPick })
    const widget = screen.getByRole('button', { name: 'Source widget' })
    widget.focus()
    fireEvent.click(title('File'))
    expect(within(menu()).getByRole('menuitem', { name: 'New' })).toBeTruthy()
    // The widget's click: the menu open closes on its pointerdown, then the widget opens its own.
    fireEvent.pointerDown(widget)
    fireEvent.click(widget)
    expect(source().getAttribute('aria-expanded')).toBe('true')
    expect(title('File').getAttribute('aria-expanded')).toBe('false')
    key('Enter')
    expect(onPick).toHaveBeenCalledWith('local')
    expect(document.activeElement).toBe(widget)
  })

  it('opens a menu as well as a status menu, and twice is as once', () => {
    mount()
    const widget = screen.getByRole('button', { name: 'Source widget' })
    widget.focus()
    fireEvent.click(widget)
    fireEvent.click(widget)
    expect(screen.getAllByRole('menu')).toHaveLength(1)
    key('Escape')
    expect(document.activeElement).toBe(widget)
    fireEvent.click(screen.getByRole('button', { name: 'File widget' }))
    expect(title('File').getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(title('File'))
  })

  it('opens a menu that gave way for room, hanging from the bar', () => {
    const bar = { current: null as MenuBarHandle | null }
    render(
      <DeskProvider desk={createDesk()}>
        <DrawnMenuBar menus={[]} yielding={[{ id: 'app', label: 'Ride', items: [menuAction('Go', () => {})] }]} handle={bar} />
      </DeskProvider>,
    )
    act(() => bar.current!.open('app'))
    expect(document.activeElement).toBe(title('Ride'))
    // Hung from the bar, not from its hidden row.
    expect(menu().style.getPropertyValue('inset-inline-start')).not.toBe('')
  })

  // desk#605: hung from its title's start, the side the line reads from, measured along the line from the bar's start.
  for (const [dir, start] of [['ltr', '300px'], ['rtl', '620px']] as const) {
    it(`hangs a menu that gave way from its title's start where the bar reads ${dir === 'rtl' ? 'right to left' : 'left to right'}`, () => {
      const bar = { current: null as MenuBarHandle | null }
      // The bar at 100–1100, in a framed window, not from the page's edge; the title at 400–480 in it.
      const box = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        const [left, right] = this.getAttribute('role') === 'menubar' ? [100, 1100] : this.classList.contains('desk-menubar-title') ? [400, 480] : [0, 0]
        return { left, right, width: right - left, x: left, top: 0, bottom: 22, height: 22, y: 0, toJSON: () => ({}) } as DOMRect
      })
      try {
        render(
          <div dir={dir}>
            <DeskProvider desk={createDesk()}>
              <DrawnMenuBar menus={[]} yielding={[{ id: 'app', label: 'Ride', items: [menuAction('Go', () => {})] }]} handle={bar} />
            </DeskProvider>
          </div>,
        )
        act(() => bar.current!.open('app'))
        expect(menu().style.getPropertyValue('inset-inline-start')).toBe(start)
        expect(menu().style.left).toBe('')
      } finally {
        box.mockRestore()
      }
    })
  }

  it('does nothing while inert', () => {
    const bar = { current: null as MenuBarHandle | null }
    render(
      <DeskProvider desk={createDesk()}>
        <DrawnMenuBar menus={[{ id: 'file', label: 'File', items: [] }]} handle={bar} inert />
      </DeskProvider>,
    )
    act(() => bar.current!.open('file'))
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('closes when its menu leaves the bar, saying so', () => {
    const onClose = vi.fn()
    const bar = { current: null as MenuBarHandle | null }
    const view = (menus: Menu[]) => (
      <DeskProvider desk={createDesk()}>
        <DrawnMenuBar menus={menus} handle={bar} onClose={onClose} />
      </DeskProvider>
    )
    const file: Menu = { id: 'file', label: 'File', items: [menuAction('New', () => {})] }
    const ride: Menu = { id: 'ride', label: 'Ride', items: [menuAction('Go', () => {})] }
    const { rerender } = render(view([file, ride]))
    act(() => bar.current!.open('ride'))
    rerender(view([file]))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onClose).toHaveBeenCalledExactlyOnceWith('away')
  })

  it('goes back to what opened it on Escape after the arrows moved to another menu', () => {
    mount()
    const widget = screen.getByRole('button', { name: 'Source widget' })
    widget.focus()
    fireEvent.click(widget)
    key('ArrowRight')
    expect(title('File').getAttribute('aria-expanded')).toBe('true')
    key('Escape')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(widget)
  })

  it('stays in the bar on Escape once focus() takes the person there', () => {
    const onClose = vi.fn()
    const bar = { current: null as MenuBarHandle | null }
    render(
      <DeskProvider desk={createDesk()}>
        <button type="button">Widget</button>
        <DrawnMenuBar menus={[{ id: 'file', label: 'File', items: [menuAction('New', () => {})] }, { id: 'ride', label: 'Ride', items: [menuAction('Go', () => {})] }]} handle={bar} onClose={onClose} />
      </DeskProvider>,
    )
    act(() => screen.getByRole('button', { name: 'Widget' }).focus())
    act(() => bar.current!.open('ride'))
    act(() => bar.current!.focus())
    key('Escape')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getByRole('menubar').contains(document.activeElement)).toBe(true)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('leaves a later keyboard visit to the bar as it was: Escape from its menu goes back to the title', () => {
    mount()
    const widget = screen.getByRole('button', { name: 'Source widget' })
    widget.focus()
    fireEvent.click(widget)
    key('Escape')
    act(() => title('File').focus())
    key('ArrowDown')
    expect(menu()).toBeTruthy()
    key('Escape')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(title('File'))
  })

  it('closes on Escape, saying so once, when what opened it has gone', () => {
    const onClose = vi.fn()
    const bar = { current: null as MenuBarHandle | null }
    const view = (widget: boolean) => (
      <DeskProvider desk={createDesk()}>
        {widget && <button type="button">Widget</button>}
        <DrawnMenuBar menus={[{ id: 'file', label: 'File', items: [menuAction('New', () => {})] }]} handle={bar} onClose={onClose} />
      </DeskProvider>
    )
    const { rerender } = render(view(true))
    act(() => screen.getByRole('button', { name: 'Widget' }).focus())
    act(() => bar.current!.open('file'))
    rerender(view(false))
    key('Escape')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(document.body)
    expect(onClose).toHaveBeenCalledExactlyOnceWith('escape')
  })

  it('gives the focus up on Escape when nothing had it, not to what had it before', () => {
    const bar = { current: null as MenuBarHandle | null }
    render(
      <DeskProvider desk={createDesk()}>
        <button type="button">Widget</button>
        <DrawnMenuBar menus={[{ id: 'file', label: 'File', items: [menuAction('New', () => {})] }]} handle={bar} />
      </DeskProvider>,
    )
    const widget = screen.getByRole('button', { name: 'Widget' })
    act(() => widget.focus())
    act(() => bar.current!.open('file'))
    key('Escape')
    expect(document.activeElement).toBe(widget)
    act(() => widget.blur())
    act(() => bar.current!.open('file'))
    key('Escape')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(document.body)
  })

  it('keeps what opened the menu open() showed when open() is called again, as by a shortcut', () => {
    const bar = { current: null as MenuBarHandle | null }
    render(
      <DeskProvider desk={createDesk()}>
        <button type="button">Widget</button>
        <DrawnMenuBar menus={[{ id: 'file', label: 'File', items: [menuAction('New', () => {})] }, { id: 'ride', label: 'Ride', items: [menuAction('Go', () => {})] }]} handle={bar} />
      </DeskProvider>,
    )
    const widget = screen.getByRole('button', { name: 'Widget' })
    act(() => widget.focus())
    act(() => bar.current!.open('file'))
    key('Escape')
    act(() => widget.blur())
    act(() => bar.current!.open('file'))
    act(() => bar.current!.open('ride'))
    expect(title('Ride').getAttribute('aria-expanded')).toBe('true')
    key('Escape')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(document.body)
  })

  it('goes back to where the keyboard came from on Escape when the bar already had the focus', () => {
    const bar = { current: null as MenuBarHandle | null }
    render(
      <DeskProvider desk={createDesk()}>
        <button type="button">Widget</button>
        <DrawnMenuBar menus={[{ id: 'file', label: 'File', items: [menuAction('New', () => {})] }, { id: 'ride', label: 'Ride', items: [menuAction('Go', () => {})] }]} handle={bar} />
      </DeskProvider>,
    )
    const widget = screen.getByRole('button', { name: 'Widget' })
    act(() => widget.focus())
    act(() => title('File').focus())
    act(() => bar.current!.open('ride'))
    key('Escape')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(widget)
  })

  // One entry, open() from a widget outside the bar, against the exits the other tests leave out.
  const opened = (onClose: (reason: string) => void) => {
    const bar = { current: null as MenuBarHandle | null }
    render(
      <DeskProvider desk={createDesk()}>
        <button type="button">Widget</button>
        <DrawnMenuBar menus={[{ id: 'file', label: 'File', items: [menuAction('New', () => {})] }]} handle={bar} onClose={onClose} />
      </DeskProvider>,
    )
    const widget = screen.getByRole('button', { name: 'Widget' })
    act(() => widget.focus())
    act(() => bar.current!.open('file'))
    return widget
  }

  it('goes back to what opened it on a click on an item, saying so once', () => {
    const onClose = vi.fn()
    const widget = opened(onClose)
    fireEvent.click(within(menu()).getByRole('menuitem', { name: 'New' }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(widget)
    expect(onClose).toHaveBeenCalledExactlyOnceWith('choice')
  })

  it('closes on Tab, saying so once, and a later keyboard visit stays in the bar on Escape', () => {
    const onClose = vi.fn()
    opened(onClose)
    key('Tab')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onClose).toHaveBeenCalledExactlyOnceWith('away')
    act(() => title('File').focus())
    key('ArrowDown')
    key('Escape')
    expect(document.activeElement).toBe(title('File'))
  })

  it('closes when the window loses the focus, saying so once', () => {
    const onClose = vi.fn()
    opened(onClose)
    act(() => {
      window.dispatchEvent(new Event('blur'))
    })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onClose).toHaveBeenCalledExactlyOnceWith('away')
  })

  it('closes when the bar turns inert, saying so once', () => {
    const onClose = vi.fn()
    const bar = { current: null as MenuBarHandle | null }
    const view = (inert: boolean) => (
      <DeskProvider desk={createDesk()}>
        <DrawnMenuBar menus={[{ id: 'file', label: 'File', items: [menuAction('New', () => {})] }]} handle={bar} onClose={onClose} inert={inert} />
      </DeskProvider>
    )
    const { rerender } = render(view(false))
    act(() => bar.current!.open('file'))
    rerender(view(true))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onClose).toHaveBeenCalledExactlyOnceWith('away')
  })

  it('goes back to a widget in the bar that opened it, on Escape and on a choice', () => {
    const bar = { current: null as MenuBarHandle | null }
    render(
      <DeskProvider desk={createDesk()}>
        <button type="button">Before</button>
        <DrawnMenuBar
          menus={[]}
          status={[{ id: 'source', label: 'Local', items: [menuAction('Cloud', () => {})] }]}
          trailing={<button type="button" onClick={() => bar.current?.open('source')}>Source widget</button>}
          handle={bar}
        />
      </DeskProvider>,
    )
    act(() => screen.getByRole('button', { name: 'Before' }).focus())
    const widget = screen.getByRole('button', { name: 'Source widget' })
    act(() => widget.focus())
    fireEvent.click(widget)
    key('Escape')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(widget)
    fireEvent.click(widget)
    key('Enter')
    expect(document.activeElement).toBe(widget)
  })

  it('goes back to what opened it on Escape when a chosen item opened another menu', () => {
    const onClose = vi.fn()
    const bar = { current: null as MenuBarHandle | null }
    render(
      <DeskProvider desk={createDesk()}>
        <button type="button">Widget</button>
        <DrawnMenuBar
          menus={[{ id: 'file', label: 'File', items: [menuAction('Choose source', () => bar.current!.open('ride'))] }, { id: 'ride', label: 'Ride', items: [menuAction('Go', () => {})] }]}
          handle={bar}
          onClose={onClose}
        />
      </DeskProvider>,
    )
    const widget = screen.getByRole('button', { name: 'Widget' })
    act(() => widget.focus())
    act(() => bar.current!.open('file'))
    key('Enter')
    expect(title('Ride').getAttribute('aria-expanded')).toBe('true')
    key('Escape')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(widget)
    expect(onClose).toHaveBeenCalledExactlyOnceWith('escape')
  })

  it('leaves the handle unset where a host draws the bar', () => {
    const bar = { current: null as MenuBarHandle | null }
    const host: MenuHost = { publish: () => {}, onSelect: () => () => {} }
    render(<DeskProvider desk={createDesk()}><MenuBar menus={[{ id: 'file', label: 'File', items: [] }]} handle={bar} host={host} /></DeskProvider>)
    expect(bar.current).toBeNull()
  })
})

describe('a menu opened from code, every way in and out (#182)', () => {
  // Where the focus is when open() is called, and what it should come back to.
  type Entry = 'outside' | 'nothing' | 'in the bar' | 'on a title'
  // How the session ends, and what onClose says: ending back at the opener, or 'away' as ever.
  type Exit = 'choice by key' | 'choice by click' | 'Escape' | 'a chained open, then Escape'
  const entries: Entry[] = ['outside', 'nothing', 'in the bar', 'on a title']
  const exits: Exit[] = ['choice by key', 'choice by click', 'Escape', 'a chained open, then Escape']

  function Harness({ onClose }: { readonly onClose: (reason: string) => void }) {
    const bar = useRef<MenuBarHandle>(null)
    const menus: Menu[] = [
      { id: 'file', label: 'File', items: [menuAction('New', () => {}), menuAction('Source…', () => bar.current?.open('source'))] },
    ]
    const status: Menu[] = [{ id: 'source', label: 'Local', items: [menuAction('Local', () => {}), menuAction('Cloud', () => {})] }]
    return (
      <>
        <button type="button">Before</button>
        <button type="button" onClick={() => bar.current?.open('source')}>Widget</button>
        <MenuBar menus={menus} status={status} trailing={<button type="button" onClick={() => bar.current?.open('source')}>In bar</button>} handle={bar} {...({ onClose } as object)} />
        <button type="button" data-testid="open-file" onClick={() => bar.current?.open('file')} />
      </>
    )
  }

  const enter = (entry: Entry): Element | null => {
    const before = screen.getByRole('button', { name: 'Before' })
    if (entry === 'outside') {
      const widget = screen.getByRole('button', { name: 'Widget' })
      widget.focus()
      fireEvent.click(widget)
      return widget
    }
    if (entry === 'nothing') {
      before.focus()
      before.blur()
      act(() => void screen.getByRole('button', { name: 'Widget' }).click())
      return document.body
    }
    if (entry === 'in the bar') {
      const inBar = screen.getByRole('button', { name: 'In bar' })
      inBar.focus()
      fireEvent.click(inBar)
      return inBar
    }
    // On a title, the keyboard having come from Before: back to Before.
    before.focus()
    act(() => screen.getByRole('menuitem', { name: 'File' }).focus())
    act(() => void screen.getByRole('button', { name: 'Widget' }).click())
    return before
  }

  const leave = (exit: Exit) => {
    const keys = () => document.activeElement!
    if (exit === 'choice by key') {
      fireEvent.keyDown(keys(), { key: 'ArrowDown' })
      fireEvent.keyDown(keys(), { key: 'Enter' })
    } else if (exit === 'choice by click') {
      fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Cloud' }))
    } else {
      fireEvent.keyDown(keys(), { key: 'Escape' })
    }
  }

  for (const entry of entries)
    for (const exit of exits)
      it(`from ${entry}, ended by ${exit}: back to the opener, said once`, () => {
        const onClose = vi.fn()
        render(<DeskProvider desk={createDesk()}><Harness onClose={onClose} /></DeskProvider>)
        let opener: Element | null
        if (exit === 'a chained open, then Escape') {
          // The focus as `enter` leaves it, but File opened, then Source… chosen there, which opens the status menu.
          if (entry === 'outside') screen.getByRole('button', { name: 'Widget' }).focus()
          else if (entry === 'in the bar') screen.getByRole('button', { name: 'In bar' }).focus()
          else if (entry === 'nothing') (document.activeElement as HTMLElement | null)?.blur()
          else {
            screen.getByRole('button', { name: 'Before' }).focus()
            act(() => screen.getByRole('menuitem', { name: 'File' }).focus())
          }
          opener = entry === 'on a title' ? screen.getByRole('button', { name: 'Before' }) : document.activeElement
          act(() => void screen.getByTestId('open-file').click())
          fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Source…' }))
          expect(screen.getByRole('menu')).toBeTruthy()
          leave('Escape')
        } else {
          opener = enter(entry)
          expect(screen.getByRole('menu')).toBeTruthy()
          leave(exit)
        }
        expect(screen.queryByRole('menu')).toBeNull()
        expect(document.activeElement).toBe(opener)
        expect(onClose).toHaveBeenCalledOnce()
        expect(onClose).toHaveBeenCalledWith(exit.startsWith('choice') ? 'choice' : 'escape')
      })

  it.each(['click away', 'Tab', 'window blur'] as const)('from outside, ended by %s: away, said once, and the next keyboard visit is as ever', how => {
    const onClose = vi.fn()
    render(<DeskProvider desk={createDesk()}><Harness onClose={onClose} /></DeskProvider>)
    enter('outside')
    if (how === 'click away') fireEvent.pointerDown(screen.getByRole('button', { name: 'Before' }))
    else if (how === 'Tab') fireEvent.keyDown(document.activeElement!, { key: 'Tab' })
    else act(() => void window.dispatchEvent(new Event('blur')))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onClose).toHaveBeenCalledWith('away')
    expect(onClose).toHaveBeenCalledOnce()
    // A later visit by keyboard: Escape from its menu goes to the title, not to the old opener.
    const file = screen.getByRole('menuitem', { name: 'File' })
    act(() => file.focus())
    fireEvent.keyDown(file, { key: 'ArrowDown' })
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(document.activeElement).toBe(file)
  })

  it.each(['keyboard', 'pointer'] as const)('opened by %s, a chosen item that opens a menu goes back where the choice would have, said once', via => {
    const onClose = vi.fn()
    render(<DeskProvider desk={createDesk()}><Harness onClose={onClose} /></DeskProvider>)
    const widget = screen.getByRole('button', { name: 'Widget' })
    act(() => widget.focus())
    const file = screen.getByRole('menuitem', { name: 'File' })
    if (via === 'keyboard') {
      act(() => file.focus())
      fireEvent.keyDown(file, { key: 'ArrowDown' })
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
      fireEvent.keyDown(document.activeElement!, { key: 'Enter' })
    } else {
      fireEvent.click(file)
      fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Source…' }))
    }
    expect(screen.getByRole('menuitem', { name: 'Local', expanded: true })).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(widget)
    expect(onClose).toHaveBeenCalledExactlyOnceWith('escape')
  })
})

// A word typed quickly finds its item, as in a PopUpButton and an IconView (typeahead.ts); the same letter again,
// or one after a pause, moves on to the next item it starts. What was typed is the open menu's own (desk#480).
describe('typing a word in a menu (#480)', () => {
  const menus: Menu[] = [
    { id: 'file', label: 'File', items: [menuAction('New', () => {}), menuAction('Save', () => {}), menuAction('Save As…', () => {}), menuAction('Select All', () => {}), menuAction('Share', () => {})] },
    { id: 'edit', label: 'Edit', items: [menuAction('Copy', () => {}), menuAction('Empty Trash', () => {}), menuAction('Select Line', () => {})] },
    { id: 'view', label: 'View', items: [menuAction('Dock', () => {}), menuAction('Sidebar', () => {}, { disabled: true }), menuSeparator(), menuAction('Status Bar', () => {})] },
  ]
  const mountWords = () =>
    render(
      <DeskProvider desk={createDesk()}>
        <MenuBar menus={menus} />
      </DeskProvider>,
    )
  const active = () => document.getElementById(menu().getAttribute('aria-activedescendant') ?? '')?.textContent ?? ''
  const pause = () => act(() => void vi.advanceTimersByTime(1000))
  const quick = () => act(() => void vi.advanceTimersByTime(100))

  it('finds a word typed quickly, and the next item a letter starts after a pause', () => {
    vi.useFakeTimers()
    try {
      mountWords()
      act(() => title('File').focus())
      key('ArrowDown')
      expect(active()).toContain('New')
      key('s')
      expect(active()).toContain('Save')
      quick()
      key('a')
      // "sa": Save still, the first item it starts.
      expect(active()).toMatch(/^Save/)
      pause()
      key('s')
      quick()
      key('h')
      expect(active()).toContain('Share')
      pause()
      // A pause, then "s": the next item "s" starts, wrapping, as before.
      key('s')
      expect(active()).toContain('Save')
      pause()
      key('s')
      expect(active()).toContain('Save As…')
    } finally {
      vi.useRealTimers()
    }
  })

  it('finds a word in a status menu, and keeps a miss as part of the word', () => {
    vi.useFakeTimers()
    try {
      const status: Menu[] = [{ id: 'service', label: 'Service', items: [menuAction('Pump', () => {}), menuAction('Chain', () => {}), menuAction('Check tyres', () => {})] }]
      render(
        <DeskProvider desk={createDesk()}>
          <MenuBar menus={menus} status={status} />
        </DeskProvider>,
      )
      act(() => title('Service').focus())
      key('ArrowDown')
      for (const k of 'che') {
        key(k)
        quick()
      }
      expect(active()).toContain('Check tyres')
      pause()
      key('x')
      quick()
      // "xp" starts nothing, though "p" alone would find Pump.
      key('p')
      expect(active()).toContain('Check tyres')
    } finally {
      vi.useRealTimers()
    }
  })

  it('passes over a disabled item, and a letter with Ctrl, Alt or ⌘ held is no typing', () => {
    vi.useFakeTimers()
    try {
      mountWords()
      act(() => title('View').focus())
      key('ArrowDown')
      key('s')
      expect(active()).toContain('Status Bar')
      pause()
      for (const mod of ['ctrlKey', 'altKey', 'metaKey']) key('d', { [mod]: true })
      expect(active()).toContain('Status Bar')
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps what was typed to the menu it was typed in: switching menus, or opening one again, starts afresh', () => {
    vi.useFakeTimers()
    try {
      mountWords()
      act(() => title('File').focus())
      key('ArrowDown')
      key('s')
      expect(active()).toContain('Save')
      quick()
      key('ArrowRight')
      expect(title('Edit').getAttribute('aria-expanded')).toBe('true')
      quick()
      // "e" alone in Edit: Empty Trash, not the "se" of Select Line.
      key('e')
      expect(active()).toContain('Empty Trash')
      quick()
      key('ArrowLeft')
      quick()
      // Back in File, "e" starts nothing: "se" would have found Select All.
      key('e')
      expect(active()).toContain('New')
      quick()
      key('Escape')
      key('ArrowDown')
      quick()
      key('h')
      expect(active()).toContain('New')
    } finally {
      vi.useRealTimers()
    }
  })
})
