// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDesk } from '../../src/core/index.js'
import { Desktop, DeskProvider, Dock, MenuBar, PANEL_LIMITS, SettingsContent, SIDEBAR_SIZE } from '../../src/react/index.js'
import type { DeskApp, SettingsSection } from '../../src/react/index.js'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const UNITS: SettingsSection = { id: 'units', title: 'Units', content: <p>Kilometres</p> }
const MAPS: SettingsSection = { id: 'maps', title: 'Maps', group: 'Plugins', note: 'Changes apply after a restart.', content: <p>Map tiles</p> }
const REMINDERS: SettingsSection = { id: 'reminders', title: 'Reminders', content: <p>Warn me</p> }
const SIDEBAR: DeskApp = { name: 'Garage', settings: { layout: 'sidebar', sections: [UNITS, MAPS, REMINDERS] } }

function mount(app: DeskApp) {
  const desk = createDesk({ stage: () => ({ width: 1200, height: 800 }) })
  render(
    <DeskProvider desk={desk} app={app}>
      <MenuBar menus={[]} />
      <Desktop layout="desktop" title={id => id} renderWindow={id => <p>{id}</p>} />
      <Dock entries={[]} />
    </DeskProvider>,
  )
  return desk
}

const windowOf = (id: string) => document.querySelector<HTMLElement>(`[data-desk-window="${id}"]`)!
const openSettings = () => fireEvent.click(within(screen.getByRole('toolbar', { name: 'Dock' })).getByRole('button', { name: /^Settings/ }))
const narrowScreen = () =>
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 600px)', addEventListener() {}, removeEventListener() {} }))

describe('the sidebar layout of Settings', () => {
  it('opens free at its own size, fills the desk when zoomed, and is freed again', () => {
    const desk = mount(SIDEBAR)
    openSettings()
    const opened = desk.getState().windows.find(w => w.id === 'settings')
    expect(opened).toMatchObject({ mode: 'floating', frame: { width: SIDEBAR_SIZE.width, height: SIDEBAR_SIZE.height } })
    expect(windowOf('settings').style.maxWidth).toBe('')
    act(() => desk.toggleMode('settings'))
    expect(desk.getState().windows.find(w => w.id === 'settings')?.mode).toBe('filled')
    expect(windowOf('settings').dataset.centred).toBeUndefined()
    act(() => desk.toggleMode('settings'))
    expect(desk.getState().windows.find(w => w.id === 'settings')?.mode).toBe('floating')
  })

  it('takes the app’s limits, and opens within them', () => {
    const desk = mount({ ...SIDEBAR, settings: { ...SIDEBAR.settings, limits: { minWidth: 500, maxWidth: 700, maxHeight: 500 } } })
    openSettings()
    expect(desk.getState().windows.find(w => w.id === 'settings')).toMatchObject({ frame: { width: 700, height: 500 } })
    expect(windowOf('settings').style.maxWidth).toBe('700px')
  })

  it('opens at the minimum when it is more than the maximum, as the window is drawn', () => {
    const desk = mount({ ...SIDEBAR, settings: { ...SIDEBAR.settings, limits: { minWidth: 900, maxWidth: 700 } } })
    openSettings()
    expect(desk.getState().windows.find(w => w.id === 'settings')).toMatchObject({ frame: { width: 900 } })
  })

  it('leaves the one-page panel fitted to its content', () => {
    const desk = mount({ name: 'Garage', settings: { sections: [UNITS] } })
    openSettings()
    expect(desk.getState().windows.find(w => w.id === 'settings')?.mode).toBe('filled')
    expect(windowOf('settings').dataset.fit).toBeDefined()
    expect(windowOf('settings').style.maxWidth).toBe(`${PANEL_LIMITS.maxWidth}px`)
  })
})

describe('a section’s note', () => {
  it('is the window’s note while its section is open', () => {
    const desk = mount(SIDEBAR)
    act(() => desk.open('settings', { route: 'maps' }))
    const bar = () => windowOf('settings').querySelector('.desk-window-note')?.textContent
    expect(bar()).toBe('Changes apply after a restart.')
    fireEvent.click(within(windowOf('settings')).getByRole('button', { name: 'Units' }))
    expect(bar()).toBeUndefined()
  })

  it('stands under its heading on one page', () => {
    const desk = mount({ name: 'Garage', settings: { sections: [UNITS, MAPS] } })
    act(() => desk.open('settings'))
    expect(windowOf('settings').querySelector('.desk-settings-note')?.textContent).toBe('Changes apply after a restart.')
  })
})

describe('a slot left out as false or empty', () => {
  it('is no note and no badge', () => {
    const desk = mount({ name: 'Garage', settings: { layout: 'sidebar', sections: [{ ...UNITS, note: false, badge: '' }, { ...MAPS, badge: false }] } })
    act(() => desk.open('settings', { route: 'units' }))
    expect(windowOf('settings').querySelector('.desk-window-note')).toBeNull()
    expect(windowOf('settings').querySelector('.desk-sidebar-badge')).toBeNull()
  })

  it('is no empty note in the title bar when it is empty', () => {
    const desk = mount({ name: 'Garage', settings: { layout: 'sidebar', sections: [{ ...UNITS, note: '' }] } })
    act(() => desk.open('settings', { route: 'units' }))
    expect(windowOf('settings').querySelector('.desk-window-note')).toBeNull()
  })

  it('is no note under the heading on one page', () => {
    const desk = mount({ name: 'Garage', settings: { sections: [{ ...UNITS, note: '' }] } })
    act(() => desk.open('settings'))
    expect(windowOf('settings').querySelector('.desk-settings-note')).toBeNull()
  })
})

describe('on a narrow screen', () => {
  it('shows the list alone, then the section with Back, and Back returns focus to the row', () => {
    narrowScreen()
    const desk = mount(SIDEBAR)
    act(() => desk.open('settings'))
    const settings = windowOf('settings')
    expect(within(settings).queryByText('Kilometres')).toBeNull()
    const list = within(settings).getByRole('navigation', { name: 'Settings' })
    const units = within(list).getByRole('button', { name: 'Units' })
    act(() => units.focus())
    // The arrow keys move between the rows without opening one.
    fireEvent.keyDown(list, { key: 'ArrowDown' })
    expect(document.activeElement?.textContent).toBe('Reminders')
    expect(within(settings).queryByText('Warn me')).toBeNull()
    fireEvent.click(document.activeElement!)
    expect(within(settings).getByText('Warn me')).toBeTruthy()
    expect(within(settings).queryByRole('navigation', { name: 'Settings' })).toBeNull()
    fireEvent.click(within(settings).getByRole('button', { name: 'Back to Settings' }))
    expect(document.activeElement?.textContent).toBe('Reminders')
    // The row come back to is the list's one tab stop, and the current one, not the first.
    expect((document.activeElement as HTMLElement).tabIndex).toBe(0)
    expect(document.activeElement?.getAttribute('aria-current')).toBe('page')
    expect(within(settings).getByRole('button', { name: 'Units' }).tabIndex).toBe(-1)
  })

  it('puts focus on the section a row opens, named for it, rather than dropping it to the page', () => {
    narrowScreen()
    const desk = mount(SIDEBAR)
    act(() => desk.open('settings'))
    const settings = windowOf('settings')
    const reminders = within(settings).getByRole('button', { name: 'Reminders' })
    act(() => reminders.focus())
    fireEvent.click(reminders)
    expect(document.activeElement).toBe(settings.querySelector('.desk-pane-body'))
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Reminders')
  })

  it('opens on the section a link names', () => {
    narrowScreen()
    const desk = mount(SIDEBAR)
    act(() => desk.open('settings', { route: 'reminders' }))
    expect(within(windowOf('settings')).getByText('Warn me')).toBeTruthy()
    expect(within(windowOf('settings')).getByRole('button', { name: 'Back to Settings' })).toBeTruthy()
  })

  it('puts the way back in the title row, named for Settings, and the section as the title, once', () => {
    narrowScreen()
    const desk = mount(SIDEBAR)
    act(() => desk.open('settings', { route: 'reminders' }))
    const settings = windowOf('settings')
    const bar = settings.querySelector<HTMLElement>('.desk-titlebar')!
    const back = within(bar).getByRole('button', { name: 'Back to Settings' })
    expect(back.textContent).toContain('Settings')
    expect(within(bar).getByRole('heading').textContent).toBe('Reminders')
    expect(settings.querySelector('section.desk-section[aria-label="Reminders"]')).toBeTruthy()
    expect(within(settings.querySelector('.desk-body')!).queryByRole('heading', { name: 'Reminders' })).toBeNull()
    fireEvent.click(back)
    expect(within(bar).getByRole('heading').textContent).toBe('Settings')
    expect(within(bar).queryByRole('button', { name: 'Back to Settings' })).toBeNull()
    expect(document.activeElement?.textContent).toBe('Reminders')
  })

  it('keeps a section’s note under its heading, where a narrow title bar has no room', () => {
    narrowScreen()
    const desk = mount(SIDEBAR)
    act(() => desk.open('settings', { route: 'maps' }))
    expect(windowOf('settings').querySelector('.desk-settings-note')?.textContent).toBe('Changes apply after a restart.')
    expect(windowOf('settings').querySelector('.desk-window-note')).toBeNull()
  })
})

describe('turning between narrow and wide with a section open', () => {
  it('takes the way back out of the title row, and puts the heading and the note back', () => {
    let narrow = true
    const listeners = new Set<() => void>()
    vi.stubGlobal('matchMedia', (query: string) => ({
      get matches() {
        return narrow && query === '(max-width: 600px)'
      },
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    }))
    const desk = mount(SIDEBAR)
    act(() => desk.open('settings', { route: 'maps' }))
    const settings = windowOf('settings')
    const bar = settings.querySelector<HTMLElement>('.desk-titlebar')!
    expect(within(bar).getByRole('button', { name: 'Back to Settings' })).toBeTruthy()
    act(() => {
      narrow = false
      listeners.forEach(listener => listener())
    })
    expect(within(bar).queryByRole('button', { name: 'Back to Settings' })).toBeNull()
    expect(within(bar).getByRole('heading').textContent).toBe('Settings')
    expect(within(settings.querySelector('.desk-body')!).getByRole('heading', { name: 'Maps' })).toBeTruthy()
    expect(settings.querySelector('.desk-window-note')?.textContent).toBe('Changes apply after a restart.')
    act(() => {
      narrow = true
      listeners.forEach(listener => listener())
    })
    expect(within(bar).getByRole('heading').textContent).toBe('Maps')
    expect(settings.querySelector('.desk-window-note')).toBeNull()
  })
})

describe('Settings drawn outside a window, on a narrow screen', () => {
  it('draws its own way back, with its heading, and goes back to the list', () => {
    narrowScreen()
    const desk = createDesk({ stage: () => ({ width: 390, height: 800 }) })
    render(
      <DeskProvider desk={desk} app={SIDEBAR}>
        <SettingsContent />
      </DeskProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Maps' }))
    expect(screen.getByRole('heading', { name: 'Maps' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back to Settings' }))
    expect(screen.getByRole('navigation', { name: 'Settings' })).toBeTruthy()
    expect(document.activeElement?.textContent).toBe('Maps')
  })
})
