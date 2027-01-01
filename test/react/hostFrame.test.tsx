// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canPerform, createDesk, DeskCommands, focusedId, isHostWindow, isMinimized, perform } from '../../src/core/index.js'
import type { Desk, HostWindow, HostWindowState, Look } from '../../src/core/index.js'
import { Alert, Desktop, DeskProvider, MenuBar, menuAction, Pane } from '../../src/react/index.js'
import type { Menu, MenuHost, Widget } from '../../src/react/index.js'
import { widgetsKeptClear } from '../../src/react/widgets.js'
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
    expect(inbox.querySelector('.desk-titlebar')).toBeNull()
    expect(document.querySelector('[data-desk-edges="inbox"]')).toBeNull()
    expect(screen.getByRole('region', { name: 'Inbox' })).toBe(inbox)
    // The others keep their frames, and float over it.
    const compose = shown('compose')
    expect(compose.hasAttribute('data-bare')).toBe(false)
    expect(compose.querySelector('.desk-titlebar')).toBeTruthy()
    expect(document.querySelector('[data-desk-edges="compose"] .desk-edge')).toBeTruthy()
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

  it('marks the document while the controls are over any stage, for what is drawn outside one', () => {
    const marked = () => document.documentElement.hasAttribute('data-desk-host-frame')
    const none = render(tree(open()))
    expect(marked()).toBe(false)
    const { frame, set } = hostWindow()
    const first = render(tree(open(), frame))
    const second = render(tree(open(), hostWindow().frame))
    expect(marked()).toBe(true)
    // Either has the frame still: one in full screen, or gone, leaves the other's.
    set({ fullScreen: true })
    expect(marked()).toBe(true)
    second.unmount()
    expect(marked()).toBe(false)
    set({ fullScreen: false })
    expect(marked()).toBe(true)
    none.unmount()
    expect(marked()).toBe(true)
    first.unmount()
    expect(marked()).toBe(false)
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

  /*
   * Frames are from below the controls' row (hostRow.ts), so each place that makes one of a position on the screen is
   * here with the strip over it. jsdom lays nothing out: the stage is 1000 by 700 at the page's corner with 12 of
   * padding, the strip 36 tall, and a window is drawn where the stylesheet would put it.
   */
  describe('a window placed by Desk', () => {
    const ROW = 36
    const rect = (x: number, y: number, width: number, height: number) => ({ x, y, left: x, top: y, width, height, right: x + width, bottom: y + height, toJSON: () => ({}) }) as DOMRect
    const row = () => (strip() ? ROW : 0)
    const drawn = (id: string) => document.querySelector<HTMLElement>(`[data-desk-window="${id}"]`)!
    beforeEach(() => {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000)
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(700)
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this.matches('.desk-host-strip')) return rect(0, 0, 1000, ROW)
        if (this.matches('.desk-widget')) return rect(780, row() + 12, 208, 100)
        if (this.matches('[data-mode="floating"]')) {
          const [x, y, width, height] = [this.style.left, this.style.top, this.style.width, this.style.height].map(parseFloat) as [number, number, number, number]
          return rect(x, y + row(), width, height)
        }
        if (this.matches('[data-mode="filled"]:not([data-bare])')) return rect(0, row(), 1000, 700 - row())
        return rect(0, 0, 1000, 700)
      })
      const real = getComputedStyle
      vi.spyOn(globalThis, 'getComputedStyle').mockImplementation((element, pseudo) =>
        element.matches('.desk-stage') ? ({ paddingLeft: '12px', paddingRight: '12px', paddingTop: `${12 + row()}px`, paddingBottom: '12px', columnGap: '12px' } as CSSStyleDeclaration) : real(element, pseudo),
      )
    })
    afterEach(() => vi.restoreAllMocks())

    const mounted = (frame?: HostWindow, widgets?: readonly Widget[]) => {
      const desk = createDesk()
      desk.open('inbox')
      render(
        <DeskProvider desk={desk} look="mac">
          <Desktop title={id => id} bare={id => id === 'inbox'} renderWindow={id => <p>{id}</p>} {...(frame ? { frame } : {})} {...(widgets ? { widgets } : {})} />
        </DeskProvider>,
      )
      return desk
    }
    const frameOf = (desk: Desk, id: string) => {
      const window = desk.getState().windows.find(w => w.id === id)
      return window?.mode === 'floating' ? window.frame : null
    }
    const drag = (target: Element, from: readonly [number, number], to: readonly [number, number]) => {
      fireEvent.pointerDown(target, { button: 0, pointerId: 1, clientX: from[0], clientY: from[1] })
      fireEvent.pointerMove(target, { pointerId: 1, clientX: to[0], clientY: to[1] })
      fireEvent.pointerUp(target, { pointerId: 1, clientX: to[0], clientY: to[1] })
    }
    const bar = (id: string) => drawn(id).querySelector('.desk-titlebar')!

    it('has a desk of the room below the controls, and all of it in full screen', () => {
      const { frame, set } = hostWindow()
      const desk = mounted(frame)
      act(() => desk.open('tall', { size: { width: 400, height: 2000 } }))
      expect(frameOf(desk, 'tall')).toMatchObject({ y: 16, height: 700 - ROW - 32 })
      set({ fullScreen: true })
      act(() => desk.open('taller', { size: { width: 400, height: 2000 } }))
      expect(frameOf(desk, 'taller')).toMatchObject({ y: 16, height: 700 - 32 })
    })

    it.each([['with the controls', true], ['without', false]])('is never held taller than its room by its least height, %s', (_, controls) => {
      const desk = createDesk()
      desk.open('a')
      render(
        <DeskProvider desk={desk} look="mac">
          <Desktop title={id => id} limits={() => ({ minHeight: 680 })} renderWindow={id => <p>{id}</p>} {...(controls ? { frame: hostWindow().frame } : {})} />
        </DeskProvider>,
      )
      expect(drawn('a').getAttribute('style')).toContain(controls ? 'min-height: min(680px, 100% - var(--desk-host-bar-height))' : 'min-height: min(680px, 100%)')
    })

    it('is drawn lower by the row, and not without one', () => {
      const rules = parse([{ part: 'windows', css: readFileSync('src/css/windows.css', 'utf8') }])
      expect(rules.find(rule => rule.selectors.includes('.desk-window[data-mode="floating"]') && rule.decls.has('margin-top'))!.decls.get('margin-top')).toBe('var(--desk-host-bar-height)')
      const tokens = parse([{ part: 'tokens', css: readFileSync('src/css/tokens.css', 'utf8') }])
      expect(tokens.find(rule => rule.decls.has('--desk-host-bar-height'))!.decls.get('--desk-host-bar-height')).toBe('0px')
    })

    it.each([['with the controls', true], ['without', false]])('dragged out of filling, goes as far as the pointer, %s', (_, controls) => {
      const desk = mounted(controls ? hostWindow().frame : undefined)
      act(() => desk.open('a'))
      const top = drawn('a').getBoundingClientRect().top
      drag(bar('a'), [500, top + 10], [530, top + 60])
      expect(drawn('a').getBoundingClientRect()).toMatchObject({ left: 30, top: top + 50 })
      expect(frameOf(desk, 'a')).toMatchObject({ x: 30, y: 50 })
    })

    it('can’t be dragged up under the controls, nor its top edge pulled there', () => {
      const desk = mounted(hostWindow().frame)
      act(() => desk.open('a', { frame: { x: 300, y: 100, width: 400, height: 300 } }))
      drag(bar('a'), [500, 150], [500, 0])
      expect(drawn('a').getBoundingClientRect().top).toBe(ROW)
      act(() => desk.float('a', { x: 300, y: 100, width: 400, height: 300 }))
      drag(document.querySelector('[data-desk-edges="a"] [data-edge="top"]')!, [500, 136], [500, 0])
      expect(frameOf(desk, 'a')).toEqual({ x: 300, y: 0, width: 400, height: 400 })
    })

    it('keeps its bar on the desk, dragged to the bottom', () => {
      const desk = mounted(hostWindow().frame)
      act(() => desk.open('a', { frame: { x: 300, y: 100, width: 400, height: 300 } }))
      drag(bar('a'), [500, 150], [500, 2000])
      expect(drawn('a').getBoundingClientRect().top).toBe(700 - 12)
    })

    it('takes the half it is dropped or sent to, in the padding below the controls', () => {
      const half = { x: 12, y: 12, width: 482, height: 700 - ROW - 24 }
      const desk = mounted(hostWindow().frame)
      act(() => desk.open('a', { frame: { x: 300, y: 100, width: 400, height: 300 } }))
      drag(bar('a'), [500, 150], [5, 150])
      expect(frameOf(desk, 'a')).toEqual(half)
      act(() => void perform(desk, DeskCommands.snapWindowRight))
      expect(frameOf(desk, 'a')).toEqual({ ...half, x: 506 })
    })

    it('moved from the keyboard, starts where it is drawn', () => {
      const desk = mounted(hostWindow().frame)
      act(() => desk.open('a'))
      act(() => void perform(desk, DeskCommands.moveWindow))
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
      fireEvent.keyDown(document.activeElement!, { key: 'Enter' })
      expect(frameOf(desk, 'a')!.y).toBe(0)
      expect(frameOf(desk, 'a')!.x).toBeGreaterThan(0)
    })

    it('moved from the keyboard, stops at the controls’ row and keeps its bar on the desk', () => {
      const desk = mounted(hostWindow().frame)
      act(() => desk.open('a', { frame: { x: 300, y: 100, width: 400, height: 300 } }))
      act(() => void perform(desk, DeskCommands.moveWindow))
      const step = (key: string, times: number) => {
        for (let i = 0; i < times; i++) fireEvent.keyDown(document.activeElement!, { key, shiftKey: true })
      }
      step('ArrowUp', 5)
      expect(drawn('a').getBoundingClientRect().top).toBe(ROW)
      step('ArrowDown', 20)
      expect(drawn('a').getBoundingClientRect().top).toBe(700 - 12)
    })

    it('is arranged in the padding below the controls, and around a widget kept in front', () => {
      const two = (desk: Desk) => act(() => {
        desk.open('a')
        desk.open('b')
        perform(desk, DeskCommands.arrange)
      })
      const desk = mounted(hostWindow().frame)
      two(desk)
      for (const id of ['a', 'b']) expect(frameOf(desk, id)).toMatchObject({ y: 12, height: 700 - ROW - 24 })
      cleanup()
      // It stands from 12 below the row to 112, the windows from a gap beyond that: 124 in a frame's terms, not 160.
      mounted(hostWindow().frame, [{ id: 'clock', label: 'Clock', content: 'noon' }])
      document.querySelector('.desk-widget')!.setAttribute('data-front', '')
      expect(widgetsKeptClear(stage(), 12)).toEqual({ x: 768, y: 0, width: 232, height: 124 })
      document.querySelector<HTMLElement>('.desk-widgets')!.dataset.corner = 'bottom-right'
      expect(widgetsKeptClear(stage(), 12)).toMatchObject({ y: 0, height: 700 - ROW })
    })

    it('is not dragged by a press on the strip, which is above every window', () => {
      const desk = mounted(hostWindow().frame)
      act(() => desk.open('a', { frame: { x: 300, y: 0, width: 400, height: 300 } }))
      const before = desk.getState()
      drag(strip()!, [500, 10], [560, 200])
      drag(drawn('inbox'), [500, 10], [560, 200])
      expect(desk.getState().windows).toEqual(before.windows)
    })

    it('brings its top band inside at the strip’s bottom, so the strip still drags the host window, and not lower down', () => {
      const style = document.createElement('style')
      style.textContent = readFileSync('src/css/windows.css', 'utf8')
      document.head.append(style)
      try {
        const desk = mounted(hostWindow().frame)
        const out = () => getComputedStyle(document.querySelector('[data-desk-edges="a"]')!).getPropertyValue('--desk-edge-out-top').trim()
        // Free, at the top of the room below the controls: its band would lie over the strip's bottom 4px.
        act(() => desk.open('a', { frame: { x: 300, y: 0, width: 400, height: 300 } }))
        expect(out()).toBe('0px')
        act(() => desk.float('a', { x: 300, y: 20, width: 400, height: 300 }))
        expect(out()).toBe('4px')
        // Filling the desk, it starts at the strip's bottom too.
        act(() => desk.fill('a'))
        expect(drawn('a').dataset.mode).toBe('filled')
        expect(out()).toBe('0px')
      } finally {
        style.remove()
      }
    })

    it('measures the top band’s room from the stage’s top in full screen, where there is no strip', () => {
      const style = document.createElement('style')
      style.textContent = readFileSync('src/css/windows.css', 'utf8')
      document.head.append(style)
      try {
        const { frame, set } = hostWindow()
        const desk = mounted(frame)
        const out = () => getComputedStyle(document.querySelector('[data-desk-edges="a"]')!).getPropertyValue('--desk-edge-out-top').trim()
        act(() => desk.open('a', { frame: { x: 300, y: 10, width: 400, height: 300 } }))
        set({ fullScreen: true })
        expect(strip()).toBeNull()
        // 10px below the stage's top: room for the whole band, not the strip's row taken from it.
        expect(out()).toBe('4px')
        act(() => desk.float('a', { x: 300, y: 2, width: 400, height: 300 }))
        expect(out()).toBe('2px')
        // Out of full screen the strip is back, and the room is from its bottom again.
        set({ fullScreen: false })
        expect(strip()).toBeTruthy()
        expect(out()).toBe('2px')
      } finally {
        style.remove()
      }
    })

    it('leaves the row to the controls in a corner of widgets too', () => {
      const rules = parse([{ part: 'windows', css: readFileSync('src/css/windows.css', 'utf8') }])
      expect(rules.find(rule => rule.selectors.includes('.desk-widgets'))!.decls.get('inset')).toBe('var(--desk-host-bar-height) 0 0')
    })
  })
})
