// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canPerform, createDesk, DeskCommands, focusedId, isHostWindow, isMinimized, perform, syncWithLocation } from '../../src/core/index.js'
import type { Desk, HostWindow, HostWindowState, LayoutStore, Look } from '../../src/core/index.js'
import { Alert, Desktop, DeskProvider, MenuBar, menuAction, Pane } from '../../src/react/index.js'
import type { Menu, MenuHost } from '../../src/react/index.js'
import { HostContext } from '../../src/react/hosted.js'
import { parse } from '../stylesheet.js'

/*
 * An app in a host window that draws no frame (#303): the menu bar is the frame, carrying the host window's
 * controls, and the app's main window may be bare, with no frame of its own inside it.
 */

afterEach(cleanup)

const MENUS: Menu[] = [{ id: 'mail', label: 'Mail', items: [menuAction('Compose', () => {})] }]

function hostWindow(initial: Partial<HostWindowState> = {}) {
  let state: HostWindowState = { focused: true, zoomed: false, fullScreen: false, ...initial }
  const listeners = new Set<(s: HostWindowState) => void>()
  const frame = {
    minimize: vi.fn(),
    zoom: vi.fn(),
    close: vi.fn(),
    state: () => state,
    onState: vi.fn((listener: (s: HostWindowState) => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    }),
  } satisfies HostWindow
  const set = (next: Partial<HostWindowState>) =>
    act(() => {
      state = { ...state, ...next }
      listeners.forEach(l => l(state))
    })
  return { frame, set, listeners }
}

function mountBar(frame: HostWindow | undefined, look: Look = 'gnome', host?: MenuHost) {
  const desk = createDesk()
  return render(
    <DeskProvider desk={desk} look={look}>
      <MenuBar menus={MENUS} status={[{ id: 'status', label: 'Status', items: [] }]} trailing="9:41" {...(frame ? { frame } : {})} {...(host ? { host } : {})} />
    </DeskProvider>,
  )
}

const controls = () => document.querySelector<HTMLElement>('.desk-menubar-window')
const names = () => [...(controls()?.querySelectorAll('button') ?? [])].map(b => b.getAttribute('aria-label'))

describe('isHostWindow', () => {
  it('takes what has every function, and nothing short of it', () => {
    expect(isHostWindow(hostWindow().frame)).toBe(true)
    expect(isHostWindow({ minimize() {}, zoom() {}, close() {}, state() {} })).toBe(false)
    expect(isHostWindow(null)).toBe(false)
    expect(isHostWindow('window')).toBe(false)
  })
})

describe('a menu bar that is the host window’s frame', () => {
  it.each([
    ['mac', ['Close', 'Minimize', 'Zoom']],
    ['gnome', ['Minimize', 'Maximize', 'Close']],
    ['windows', ['Minimize', 'Maximize', 'Close']],
  ] as const)('ends with the window’s controls in the %s look’s order', (look, order) => {
    mountBar(hostWindow().frame, look)
    expect(names()).toEqual(order)
    const bar = document.querySelector('.desk-menubar')!
    expect(bar.lastElementChild).toBe(controls())
  })

  it('acts on the host window', () => {
    const { frame } = hostWindow()
    mountBar(frame)
    const group = within(screen.getByRole('group', { name: 'Window' }))
    fireEvent.click(group.getByRole('button', { name: 'Minimize' }))
    fireEvent.click(group.getByRole('button', { name: 'Maximize' }))
    fireEvent.click(group.getByRole('button', { name: 'Close' }))
    expect(frame.minimize).toHaveBeenCalledTimes(1)
    expect(frame.zoom).toHaveBeenCalledTimes(1)
    expect(frame.close).toHaveBeenCalledTimes(1)
  })

  it('offers Restore while the window is maximized, and Zoom either way on a Mac', () => {
    mountBar(hostWindow({ zoomed: true }).frame, 'windows')
    expect(names()).toEqual(['Minimize', 'Restore', 'Close'])
    cleanup()
    mountBar(hostWindow({ zoomed: true }).frame, 'mac')
    expect(names()).toEqual(['Close', 'Minimize', 'Zoom'])
  })

  it('follows the window as it changes: zoomed, unfocused, full screen', () => {
    const { frame, set } = hostWindow()
    mountBar(frame)
    expect(controls()?.hasAttribute('data-focused')).toBe(true)
    set({ zoomed: true })
    expect(names()).toEqual(['Minimize', 'Restore', 'Close'])
    set({ focused: false })
    expect(controls()?.hasAttribute('data-focused')).toBe(false)
    // The system draws no controls in full screen, and nor does the bar.
    set({ fullScreen: true })
    expect(controls()).toBeNull()
    set({ fullScreen: false })
    expect(names()).toEqual(['Minimize', 'Restore', 'Close'])
  })

  it('stops listening when it goes', () => {
    const { frame, listeners } = hostWindow()
    const { unmount } = mountBar(frame)
    expect(listeners.size).toBe(1)
    unmount()
    expect(listeners.size).toBe(0)
  })

  it('keeps the controls out of the menubar, which holds only the menus, and drags the window by the bar', () => {
    mountBar(hostWindow().frame)
    const menubar = screen.getByRole('menubar')
    expect(within(menubar).queryByRole('button', { name: 'Close' })).toBeNull()
    expect(within(menubar).getByRole('menuitem', { name: 'Mail' })).toBeTruthy()
    const bar = document.querySelector('.desk-menubar')!
    expect(bar.hasAttribute('data-frame')).toBe(true)
    expect(bar.contains(menubar)).toBe(true)
    // The drag is the stylesheet's: the bar drags, and what is pressed or typed in does not.
    const css = readFileSync('src/css/menus.css', 'utf8')
    expect(css).toMatch(/\.desk-menubar\[data-frame\] \{[^}]*app-region: drag/)
    const shared = readFileSync('src/css/tokens.css', 'utf8')
    const noDrag = shared.slice(shared.indexOf(':is(.desk-menubar[data-frame]'), shared.indexOf('no-drag'))
    for (const part of ['button', '[role="menu"]', '.desk-menubar-search', '.desk-menubar-trailing', '.desk-menubar-window']) expect(noDrag).toContain(part)
  })

  it('reaches the controls by Tab after the menus', () => {
    mountBar(hostWindow().frame)
    const tabbable = [...document.querySelectorAll<HTMLElement>('button')].filter(b => b.tabIndex >= 0)
    expect(tabbable.map(b => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Mail', 'Minimize', 'Maximize', 'Close'])
  })

  it('moves to a new frame: reads its state, stops listening to the old', () => {
    const a = hostWindow()
    const b = hostWindow({ zoomed: true })
    const tree = (frame: HostWindow) => (
      <DeskProvider desk={createDesk()} look="gnome">
        <MenuBar menus={MENUS} frame={frame} />
      </DeskProvider>
    )
    const { rerender } = render(tree(a.frame))
    expect(names()).toEqual(['Minimize', 'Maximize', 'Close'])
    rerender(tree(b.frame))
    expect(names()).toEqual(['Minimize', 'Restore', 'Close'])
    expect(a.listeners.size).toBe(0)
    expect(b.listeners.size).toBe(1)
  })

  it('draws nothing when hosted, whatever frame it is given', () => {
    const { frame } = hostWindow()
    render(
      <DeskProvider desk={createDesk()}>
        <HostContext.Provider value={{ client: null }}>
          <MenuBar menus={MENUS} frame={frame} />
        </HostContext.Provider>
      </DeskProvider>,
    )
    expect(document.querySelector('.desk-menubar')).toBeNull()
    expect(controls()).toBeNull()
  })

  it('draws no controls without a frame', () => {
    mountBar(undefined)
    expect(controls()).toBeNull()
    expect(document.querySelector('.desk-menubar')?.getAttribute('role')).toBe('menubar')
    expect(document.querySelector('[data-frame]')).toBeNull()
  })

  it('draws nothing, controls included, when the menus go to a host’s menu bar', () => {
    const { frame } = hostWindow()
    const host: MenuHost = { publish: () => {}, onSelect: () => () => {} }
    mountBar(frame, 'gnome', host)
    expect(controls()).toBeNull()
    expect(document.querySelector('.desk-menubar')).toBeNull()
    expect(frame.onState).not.toHaveBeenCalled()
  })
})

describe('a bare window', () => {
  function mountDesk(layout: 'desktop' | 'fullscreen' = 'desktop'): Desk {
    const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    render(
      <DeskProvider desk={desk} look="gnome">
        <Desktop layout={layout} title={id => (id === 'inbox' ? 'Inbox' : 'New Message')} bare={id => id === 'inbox'} renderWindow={id => <p>{id}</p>} />
      </DeskProvider>,
    )
    act(() => {
      desk.open('inbox')
      desk.open('compose', { frame: { x: 100, y: 100, width: 500, height: 400 } })
    })
    return desk
  }
  const shown = (id: string) => document.querySelector<HTMLElement>(`[data-desk-window="${id}"]`)!

  it('has no title bar, edges or corners, and is named by its title', () => {
    mountDesk()
    const inbox = shown('inbox')
    expect(inbox.hasAttribute('data-bare')).toBe(true)
    expect(inbox.querySelector('.desk-titlebar, .desk-edge, .desk-grip')).toBeNull()
    expect(screen.getByRole('region', { name: 'Inbox' })).toBe(inbox)
    // The others keep their frames, and float over it.
    const compose = shown('compose')
    expect(compose.hasAttribute('data-bare')).toBe(false)
    expect(compose.querySelector('.desk-titlebar')).toBeTruthy()
    expect(compose.dataset.mode).toBe('floating')
  })

  it('fills the stage whatever its frame says', () => {
    const desk = mountDesk()
    act(() => desk.float('inbox', { x: 50, y: 60, width: 300, height: 200 }))
    expect(shown('inbox').style.left).toBe('')
    expect(shown('inbox').style.width).toBe('')
    expect(shown('inbox').dataset.mode).toBe('filled')
    const css = readFileSync('src/css/windows.css', 'utf8')
    const rule = css.slice(css.indexOf('.desk-window[data-bare] {'), css.indexOf('}', css.indexOf('.desk-window[data-bare] {')))
    for (const part of ['inset: 0', 'border: 0', 'border-radius: 0', 'box-shadow: none']) expect(rule).toContain(part)
  })

  it('takes a name of its own when its title is not text', () => {
    const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    render(
      <DeskProvider desk={desk}>
        <Desktop title={() => <b>Inbox</b>} bare={() => true} renderWindow={id => <p>{id}</p>} />
      </DeskProvider>,
    )
    act(() => desk.open('inbox'))
    expect(screen.getByRole('region', { name: 'Main window' })).toBeTruthy()
  })

  it('is not moved, resized, snapped, zoomed or minimized by command, and answers others', () => {
    const desk = mountDesk()
    act(() => desk.focus('inbox'))
    expect(focusedId(desk.getState())).toBe('inbox')
    for (const command of [DeskCommands.minimizeWindow, DeskCommands.moveWindow, DeskCommands.resizeWindow, DeskCommands.snapWindowLeft, DeskCommands.snapWindowRight, DeskCommands.zoomWindow]) {
      expect(canPerform(desk, command), command).toBe(false)
    }
    const before = desk.getState().windows.find(w => w.id === 'inbox')
    act(() => void perform(desk, DeskCommands.zoomWindow))
    act(() => void perform(desk, DeskCommands.snapWindowLeft))
    expect(desk.getState().windows.find(w => w.id === 'inbox')).toEqual(before)
    // Minimized, the ground would go, with no title bar or dock to bring it back.
    act(() => void perform(desk, DeskCommands.minimizeWindow))
    expect(isMinimized(desk.getState(), 'inbox')).toBe(false)
    // Its window's own commands still reach it.
    expect(canPerform(desk, DeskCommands.closeWindow)).toBe(true)
    // The window over it is moved and zoomed as ever.
    act(() => desk.focus('compose'))
    expect(canPerform(desk, DeskCommands.zoomWindow)).toBe(true)
    expect(canPerform(desk, DeskCommands.moveWindow)).toBe(true)
  })

  it('draws no note, (i) or actions it is given: it has no title bar to hold them', () => {
    const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    render(
      <DeskProvider desk={desk}>
        <Desktop title={() => 'Inbox'} note={() => 'a note'} info={() => 'about'} actions={() => <button>Act</button>} bare={() => true} renderWindow={id => <p>{id}</p>} />
      </DeskProvider>,
    )
    act(() => desk.open('inbox'))
    const inbox = shown('inbox')
    expect(inbox.textContent).toBe('inbox')
    expect(inbox.querySelector('.desk-window-note, .desk-window-info, button')).toBeNull()
  })

  it('comes forward when pressed, as any window does', () => {
    const desk = mountDesk()
    expect(focusedId(desk.getState())).toBe('compose')
    fireEvent.pointerDown(shown('inbox').querySelector('p')!)
    expect(focusedId(desk.getState())).toBe('inbox')
  })

  it('is left out of Arrange, which lays out the windows over it', () => {
    const desk = mountDesk()
    act(() => desk.open('draft', { frame: { x: 200, y: 200, width: 400, height: 300 } }))
    const inboxBefore = desk.getState().windows.find(w => w.id === 'inbox')
    act(() => void perform(desk, DeskCommands.arrange))
    expect(desk.getState().windows.find(w => w.id === 'inbox')).toEqual(inboxBefore)
    // The two windows over it share the desk.
    const modes = desk.getState().windows.filter(w => w.id !== 'inbox').map(w => w.mode)
    expect(modes).toEqual(['floating', 'floating'])
    // Nothing over it, nothing to arrange.
    act(() => {
      desk.close('draft')
      desk.close('compose')
    })
    expect(canPerform(desk, DeskCommands.arrange)).toBe(false)
  })

  it('is one window at a time, without a title bar, in the fullscreen layout', () => {
    const desk = mountDesk('fullscreen')
    act(() => desk.focus('inbox'))
    expect(shown('inbox').dataset.mode).toBe('fullscreen')
    expect(shown('inbox').querySelector('.desk-titlebar')).toBeNull()
    expect(shown('compose').hasAttribute('data-hidden')).toBe(true)
  })
})

/** The selectors of what does not drag, as tokens.css has them: everywhere, and under a stage's strip alone. */
const noDragSelector = () =>
  parse([{ part: 'tokens', css: readFileSync('src/css/tokens.css', 'utf8') }]).filter(rule => rule.decls.get('app-region') === 'no-drag').flatMap(rule => rule.selectors).join(', ')

describe('a bare window under a Mac’s own window controls (#310)', () => {
  const tree = (desk: Desk, frame?: HostWindow) => (
    <DeskProvider desk={desk} look="mac">
      <Desktop title={id => id} bare={id => id === 'inbox'} renderWindow={id => <p>{id}</p>} {...(frame ? { frame } : {})} />
    </DeskProvider>
  )
  const open = () => {
    const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    desk.open('inbox')
    return desk
  }
  const stage = () => document.querySelector<HTMLElement>('.desk-stage')!
  const strip = () => document.querySelector('.desk-host-strip')

  it('changes nothing without a frame', () => {
    render(tree(open()))
    expect(stage().hasAttribute('data-host-frame')).toBe(false)
    expect(strip()).toBeNull()
  })

  it('drags the window by a strip before everything else in the stage, unseen by a screen reader, and draws no controls', () => {
    render(tree(open(), hostWindow().frame))
    expect(stage().hasAttribute('data-host-frame')).toBe(true)
    expect(stage().firstElementChild).toBe(strip())
    expect(strip()!.getAttribute('aria-hidden')).toBe('true')
    expect(document.querySelector('.desk-controls')).toBeNull()
  })

  it('gives the room back in full screen, and takes it again after', () => {
    const { frame, set } = hostWindow()
    render(tree(open(), frame))
    set({ fullScreen: true })
    expect(stage().hasAttribute('data-host-frame')).toBe(false)
    expect(strip()).toBeNull()
    set({ fullScreen: false })
    expect(stage().firstElementChild).toBe(strip())
  })

  it('follows a frame given later, and stops listening when it goes', () => {
    const desk = open()
    const { frame, listeners } = hostWindow()
    const { rerender } = render(tree(desk))
    rerender(tree(desk, frame))
    expect(strip()).not.toBeNull()
    rerender(tree(desk))
    expect(strip()).toBeNull()
    expect(listeners.size).toBe(0)
  })

  it('drags by a bare window and what only scrolls in it, and keeps the clicks of what is pressed and of what is over it', () => {
    const desk = open()
    desk.open('compose')
    const content = (id: string) =>
      id === 'inbox' ? (
        <Pane label="Messages">
          <button>Reply</button>
          <label>Unread</label>
          <i data-desk-draggable="" />
        </Pane>
      ) : null
    const at = (frame?: HostWindow) => (
      <DeskProvider desk={desk} look="mac">
        <Desktop title={id => id} bare={id => id === 'inbox'} renderWindow={content} {...(frame ? { frame } : {})} />
        <Alert open title="Delete?" confirmLabel="Delete" onConfirm={() => {}} onCancel={() => {}} />
      </DeskProvider>
    )
    const { rerender } = render(at(hostWindow().frame))
    const kept = (selector: string) => document.querySelector(selector)!.matches(noDragSelector())
    // Focusable by code and by the keyboard, each covers the strip whole: no-drag, it would leave nothing to drag by.
    expect(kept('[data-desk-window="inbox"]')).toBe(false)
    expect(kept('.desk-pane-body')).toBe(false)
    const pressed = ['.desk-pane-body button', '.desk-pane-body label', '[data-desk-draggable]', '[data-desk-window="compose"]', '[role="alertdialog"]']
    for (const part of pressed) expect(kept(part), part).toBe(true)
    rerender(at())
    for (const part of pressed) expect(kept(part), part).toBe(false)
    expect(readFileSync('src/css/windows.css', 'utf8')).toMatch(/\.desk-host-strip \{[^}]*app-region: drag/)
  })

  it('leaves a menu bar that is the frame dragging by its labels and text, as ever', () => {
    render(
      <DeskProvider desk={createDesk()} look="gnome">
        <MenuBar menus={MENUS} leading={<><label>Work</label><button>Go</button></>} frame={hostWindow().frame} />
      </DeskProvider>,
    )
    const kept = (selector: string) => document.querySelector(`.desk-menubar ${selector}`)!.matches(noDragSelector())
    expect(kept('label')).toBe(false)
    expect(kept('button')).toBe(true)
  })

  it('gives a bare window the room, and puts the windows over it below', () => {
    const style = document.createElement('style')
    style.textContent = ['tokens', 'windows'].map(part => readFileSync(`src/css/${part}.css`, 'utf8')).join('\n')
    // An app's own, one class on its stage, ahead of Desk's: still the app's that counts.
    const own = document.createElement('style')
    own.textContent = '.mine[data-host-frame] { --desk-host-bar-height: 52px; }'
    document.head.append(own, style)
    try {
      const desk = open()
      desk.open('compose')
      const { frame, set } = hostWindow()
      render(
        <DeskProvider desk={desk} look="mac">
          <Desktop className="mine" title={id => id} bare={id => id === 'inbox'} renderWindow={id => <p>{id}</p>} frame={frame} />
        </DeskProvider>,
      )
      const height = (selector: string) => getComputedStyle(document.querySelector(selector)!).getPropertyValue('--desk-host-bar-height')
      expect(height('[data-desk-window="inbox"] p')).toBe('52px')
      expect(height('[data-desk-window="compose"] p')).toBe('0px')
      // Where a window starts, read from the rules, as jsdom lays nothing out: a framed one, filled or placed, below the
      // room, and the bare one, which is filled too, at the stage's top.
      const rules = parse([{ part: 'windows', css: readFileSync('src/css/windows.css', 'utf8') }])
      const said = (id: string, name: string) =>
        rules.filter(rule => !rule.at.length && rule.decls.has(name) && document.querySelector(`[data-desk-window="${id}"]`)!.matches(rule.selectors.join(', '))).map(rule => rule.decls.get(name))
      expect(said('compose', 'inset')).toEqual(['var(--desk-host-bar-height) 0 var(--desk-inset-bottom) 0'])
      expect(said('compose', 'top')).toEqual(['calc(var(--desk-padding) + var(--desk-host-bar-height))'])
      expect(new Set(said('inbox', 'inset'))).toEqual(new Set(['0 0 var(--desk-inset-bottom) 0']))
      expect(rules.find(rule => rule.selectors.includes('.desk-stage'))!.decls.get('padding-top')).toContain('var(--desk-host-bar-height)')
      set({ fullScreen: true })
      expect(height('[data-desk-window="inbox"] p')).toBe('0px')
    } finally {
      own.remove()
      style.remove()
    }
  })

  describe('a window placed by Desk', () => {
    // jsdom lays nothing out: the stage is 1000 by 700, and the strip 36 tall while it is there.
    beforeEach(() => {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000)
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(700)
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
        return this.matches('.desk-host-strip') ? 36 : 0
      })
    })
    afterEach(() => vi.restoreAllMocks())

    const mounted = (frame?: HostWindow, layouts?: LayoutStore) => {
      const desk = createDesk(layouts ? { layouts } : {})
      desk.open('inbox')
      render(tree(desk, frame))
      return desk
    }
    const frameOf = (desk: Desk, id: string) => {
      const window = desk.getState().windows.find(w => w.id === id)
      return window?.mode === 'floating' ? window.frame : null
    }

    it('is freed, cascaded and centred below the controls’ row, and where it always was without a frame', () => {
      for (const [frame, top] of [[undefined, 0], [hostWindow().frame, 36]] as const) {
        const desk = mounted(frame)
        act(() => {
          desk.open('a')
          desk.toggleMode('a')
          desk.open('b', { mode: 'floating' })
          desk.open('c', { size: { width: 400, height: 2000 } })
        })
        expect(frameOf(desk, 'a')).toMatchObject({ x: 16, y: top + 16 })
        expect(frameOf(desk, 'b')).toMatchObject({ x: 48, y: top + 44 })
        expect(frameOf(desk, 'c')).toMatchObject({ y: top + 16, height: 700 - top - 32 })
        cleanup()
      }
    })

    it('opens below it where it was left above, and so does a second of its kind', () => {
      const desk = mounted(hostWindow().frame, { load: () => ({ mode: 'floating', frame: { x: 12, y: 12, width: 480, height: 676 } }), save: () => {} })
      act(() => {
        desk.open('note')
        desk.open('note#2')
      })
      expect(frameOf(desk, 'note')).toEqual({ x: 12, y: 36, width: 480, height: 664 })
      expect(frameOf(desk, 'note#2')!.y).toBeGreaterThanOrEqual(36)
    })

    it('comes down from under the controls as full screen ends, and goes back with it', () => {
      const { frame, set } = hostWindow({ fullScreen: true })
      const desk = mounted(frame)
      const placed = { x: 12, y: 12, width: 480, height: 400 }
      act(() => desk.open('compose', { frame: placed }))
      set({ fullScreen: false })
      act(() => void desk.fitToStage())
      expect(frameOf(desk, 'compose')).toEqual({ ...placed, y: 36 })
      set({ fullScreen: true })
      act(() => void desk.fitToStage())
      expect(frameOf(desk, 'compose')).toEqual(placed)
    })

    it('comes back from the address bar below it, and one left up there by hand stays', () => {
      const desk = mounted(hostWindow().frame)
      const env = {
        location: { hash: '' },
        history: { pushState: (_: unknown, __: string, url: string) => void (env.location.hash = url), replaceState: (_: unknown, __: string, url: string) => void (env.location.hash = url) },
        pop: () => {},
        addEventListener: (_: 'popstate', listener: () => void) => void (env.pop = listener),
        removeEventListener: () => {},
      }
      // The app's own size, which says nothing of the controls.
      const stop = syncWithLocation(desk, () => ({ width: 1000, height: 700 }), { isKnown: () => true }, env)
      const byHand = { x: 300, y: 5, width: 400, height: 300 }
      act(() => desk.open('a', { frame: byHand }))
      env.location.hash = '#w=inbox,a~,b~&f=b'
      act(() => env.pop())
      expect(frameOf(desk, 'a')).toEqual(byHand)
      expect(frameOf(desk, 'b')).toMatchObject({ x: 16, y: 52 })
      // The next entry's window is not put exactly over that one.
      env.location.hash = '#w=inbox,a~,b~,c~&f=c'
      act(() => env.pop())
      expect(frameOf(desk, 'b')).toMatchObject({ x: 16, y: 52 })
      expect(frameOf(desk, 'c')).not.toEqual(frameOf(desk, 'b'))
      stop()
    })

    it('leaves a restored frame off the desk’s top alone where there are no controls', () => {
      const desk = mounted()
      const frame = { x: 10, y: -5, width: 400, height: 300 }
      act(() => desk.restore({ windows: [{ id: 'a', mode: 'floating', frame }], stack: ['a'] }, { place: true }))
      expect(frameOf(desk, 'a')).toEqual(frame)
    })

    it('opens from a link below it, though the app had it free already', () => {
      const desk = mounted(hostWindow().frame)
      act(() => desk.open('a', { mode: 'floating' }))
      const env = {
        location: { hash: '#w=inbox,a~&f=a' },
        history: { pushState: () => {}, replaceState: () => {} },
        addEventListener: () => {},
        removeEventListener: () => {},
      }
      act(() => syncWithLocation(desk, () => ({ width: 1000, height: 700 }), { isKnown: () => true }, env)())
      expect(frameOf(desk, 'a')!.y).toBeGreaterThanOrEqual(36)
    })

    it('leaves the row to the controls in a corner of widgets too', () => {
      const rules = parse([{ part: 'windows', css: readFileSync('src/css/windows.css', 'utf8') }])
      expect(rules.find(rule => rule.selectors.includes('.desk-widgets'))!.decls.get('inset')).toBe('var(--desk-host-bar-height) 0 0')
    })
  })
})
