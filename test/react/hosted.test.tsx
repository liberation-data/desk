// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { StrictMode, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { connectHost, createDesk, focusedId } from '../../src/core/index.js'
import { createFx } from '../../src/fx/index.js'
import { createMemoryHost } from '../../src/host/index.js'
import type { DeskHostBridge, DeskTheme, HostDockItem, HostDockStack, WordmarkImage } from '../../src/core/index.js'
import { Dock, dockAbout, dockItem, dockSettings, dockStack, DeskShell, MenuBar, menuAction, SETTINGS_WINDOW, useCommand, usePublishTheme, useHost, useHostBroadcast } from '../../src/react/index.js'
import type { DeskApp, Menu } from '../../src/react/index.js'
import { hostAbout, hostSettings } from '../../src/react/hostApp.js'
import { HostShell } from '../../src/shell/index.js'

afterEach(() => {
  cleanup()
  delete (globalThis as { deskHost?: unknown }).deskHost
  const root = document.documentElement
  delete root.dataset.theme
  delete root.dataset.look
  root.removeAttribute('style')
})

const flush = () => act(() => Promise.resolve())

const theme: DeskTheme = { mode: 'dark', look: 'windows', tokens: { '--desk-accent': '#ff8800', '--desk-ground': '#101010' } }

function App({ onExport }: { readonly onExport: () => void }) {
  useCommand('rides.export', onExport)
  const menus: Menu[] = [{ id: 'app', label: 'Garage', emphasis: true, items: [menuAction('Export', onExport, { shortcut: 'mod+e' })] }]
  return (
    <>
      <MenuBar menus={menus} />
      <Dock
        entries={[
          dockItem({ id: 'rides', label: 'Rides', icon: <svg />, image: '/rides.png', badge: 3 }),
          dockStack({ id: 'more', label: 'More', items: [{ id: 'notes', label: 'Notes', icon: <svg />, badge: <b>!</b> }] }),
        ]}
      />
      <p>desktop</p>
    </>
  )
}

function hostWithApp(bridgeFor: (host: ReturnType<typeof createMemoryHost>) => DeskHostBridge) {
  const host = createMemoryHost()
  const bridge = bridgeFor(host)
  const desk = createDesk()
  const onExport = vi.fn()
  render(
    <DeskShell desk={desk} host={bridge}>
      <App onExport={onExport} />
    </DeskShell>,
  )
  return { host, desk, onExport }
}

describe('hosted mode', () => {
  it('draws no menu bar or dock, and sends them to the host as data', async () => {
    const { host, desk } = hostWithApp(h => h.connect({ id: 'garage', origin: 'http://127.0.0.1:1' }))
    await flush()
    expect(screen.queryByRole('menubar')).toBeNull()
    expect(screen.queryByRole('toolbar', { name: 'Dock' })).toBeNull()
    expect(screen.getByText('desktop')).toBeTruthy()

    const chrome = host.chrome('garage')
    expect(chrome?.menus[0]).toMatchObject({ id: 'app', label: 'Garage', primary: true })
    // The app binds its own shortcuts in hosted mode, so the host only shows them.
    // As for any host's menu bar: an action's shortcut is the page's, so the host only shows it.
    expect(chrome?.menus[0]?.items[0]).toEqual({ type: 'item', id: 'app:0:Export', label: 'Export', shortcut: 'mod+e', showOnly: true, enabled: true })
    const [rides, more] = chrome?.dock ?? []
    expect(rides).toEqual({ type: 'item', id: 'rides', label: 'Rides', image: 'http://127.0.0.1:1/rides.png', badge: '3', running: false, focused: false, minimized: false })
    expect((more as HostDockStack).items[0]?.badge).toBe('')

    act(() => desk.open('rides'))
    await flush()
    expect((host.chrome('garage')?.dock[0] as HostDockItem).running).toBe(true)
  })

  it("runs the menu items and dock items the host says were chosen", async () => {
    const { host, desk, onExport } = hostWithApp(h => h.connect({ id: 'garage', origin: 'http://127.0.0.1:1' }))
    await flush()
    const exportId = host.chrome('garage')?.menus[0]?.items[0]?.id ?? ''
    act(() => host.command('garage', 'menu', exportId))
    expect(onExport).toHaveBeenCalledTimes(1)
    act(() => host.command('garage', 'dock', 'notes'))
    expect(focusedId(desk.getState())).toBe('notes')
    // An id it never sent runs nothing.
    act(() => host.command('garage', 'dock', 'nothing'))
    expect(focusedId(desk.getState())).toBe('notes')
  })

  it('takes its dock from the host when the Dock goes, so the host draws no item that would run nothing', async () => {
    const host = createMemoryHost()
    const bridge = host.connect({ id: 'garage', origin: 'http://127.0.0.1:1' })
    const desk = createDesk()
    const view = (dock: boolean) => (
      <DeskShell desk={desk} host={bridge}>
        {dock && <Dock entries={[dockItem({ id: 'rides', label: 'Rides', icon: <svg /> })]} />}
      </DeskShell>
    )
    const { rerender } = render(view(true))
    await flush()
    expect(host.chrome('garage')?.dock).toHaveLength(1)
    rerender(view(false))
    await flush()
    expect(host.chrome('garage')?.dock).toEqual([])
  })

  it("sends a dock item's name, which the host's dock gives as its accessible name and tooltip (#485)", async () => {
    const host = createMemoryHost()
    const bridge = host.connect({ id: 'garage', origin: 'http://127.0.0.1:1' })
    const desk = createDesk()
    const view = (name?: string) => (
      <DeskShell desk={desk} host={bridge}>
        <Dock
          entries={[
            dockItem({ id: 'rides', label: 'Rides', ...(name === undefined ? {} : { name }), icon: <svg /> }),
            dockStack({ id: 'more', label: 'More', items: [{ id: 'notes', label: 'Notes', name: 'Notes, 2 new', icon: <svg /> }] }),
          ]}
        />
      </DeskShell>
    )
    const { rerender } = render(view('Rides, 1 waiting'))
    await flush()
    // A name that changes while the app runs is sent again, and one taken away goes from the host's item.
    rerender(view())
    await flush()
    expect(host.chrome('garage')?.dock[0]).not.toHaveProperty('name')
    rerender(view('Rides, 3 waiting'))
    await flush()
    const chrome = host.chrome('garage')
    const [rides, more] = chrome?.dock ?? []
    expect((rides as HostDockItem).name).toBe('Rides, 3 waiting')
    expect((more as HostDockStack).items[0]?.name).toBe('Notes, 2 new')

    render(<HostShell workspaces={[{ id: 'garage', title: 'Garage', state: 'live' }]} current="garage" chrome={{ garage: chrome ?? null }} onSwitch={() => {}} onCommand={() => {}} />)
    const dock = within(screen.getByRole('toolbar', { name: 'Garage dock' }))
    expect(dock.getByRole('button', { name: 'Rides, 3 waiting' }).querySelector('.desk-dock-tip')?.textContent).toBe('Rides, 3 waiting')
    fireEvent.click(dock.getByRole('button', { name: 'More' }))
    expect(screen.getByRole('button', { name: 'Notes, 2 new' })).toBeTruthy()
  })

  it('takes the host from globalThis.deskHost, and stays unhosted with host={null}', async () => {
    const host = createMemoryHost()
    ;(globalThis as { deskHost?: unknown }).deskHost = host.connect({ id: 'found', origin: 'http://127.0.0.1:1' })
    const { unmount } = render(
      <DeskShell>
        <App onExport={() => {}} />
      </DeskShell>,
    )
    await flush()
    expect(screen.queryByRole('menubar')).toBeNull()
    expect(host.chrome('found')?.menus).toHaveLength(1)
    unmount()
    // Leaving takes the chrome away, so the host never shows menus the app took down.
    expect(host.chrome('found')).toEqual({ menus: [], dock: [], settings: [], about: null })

    render(
      <DeskShell host={null}>
        <App onExport={() => {}} />
      </DeskShell>,
    )
    expect(screen.getByRole('menubar')).toBeTruthy()
  })

  it("wears the primary's theme, and its look", async () => {
    const { host } = hostWithApp(h => h.connect({ id: 'garage', origin: 'http://127.0.0.1:1' }))
    const primary = connectHost(host.connect({ id: 'main', origin: 'http://127.0.0.1:2', primary: true, publishes: ['theme'] }))
    act(() => primary.publish('theme', theme))
    await flush()
    const root = document.documentElement
    expect(root.dataset.theme).toBe('dark')
    expect(root.dataset.look).toBe('windows')
    expect(root.style.getPropertyValue('--desk-accent')).toBe('#ff8800')
  })

  it('leaves nothing of the last theme behind when the next one drops a token or its wallpaper', async () => {
    const { host } = hostWithApp(h => h.connect({ id: 'garage', origin: 'http://127.0.0.1:1' }))
    const primary = connectHost(host.connect({ id: 'main', origin: 'http://127.0.0.1:2', primary: true, publishes: ['theme'] }))
    act(() => primary.publish('theme', { ...theme, wallpaper: '#203040' }))
    await flush()
    const root = document.documentElement
    expect(root.style.getPropertyValue('--desk-wallpaper')).toBe('#203040')
    act(() => primary.publish('theme', { mode: 'light', look: 'mac', tokens: { '--desk-accent': '#0066cc' } }))
    await flush()
    expect(root.dataset.theme).toBe('light')
    expect(root.style.getPropertyValue('--desk-accent')).toBe('#0066cc')
    expect(root.style.getPropertyValue('--desk-ground')).toBe('')
    expect(root.style.getPropertyValue('--desk-wallpaper')).toBe('')
  })

  it("wears an image wallpaper from a primary served on its own scheme as an image", async () => {
    const { host } = hostWithApp(h => h.connect({ id: 'garage', origin: 'http://127.0.0.1:1' }))
    const primary = connectHost(host.connect({ id: 'main', origin: 'app://main', primary: true, publishes: ['theme'] }))
    act(() => primary.publish('theme', { ...theme, wallpaper: 'app://main/wall.jpg' }))
    await flush()
    expect(document.documentElement.style.getPropertyValue('--desk-wallpaper')).toBe('url("app://main/wall.jpg")')
  })

  it('lets an app keep its own colours, but always takes light or dark and the look', async () => {
    const host = createMemoryHost()
    const primary = connectHost(host.connect({ id: 'main', origin: 'http://127.0.0.1:2', primary: true, publishes: ['theme'] }))
    primary.publish('theme', theme)
    const mine = vi.fn((t: DeskTheme) => {
      // An app that keeps its own accent, and even tries to stay light.
      document.documentElement.dataset.theme = 'light'
      document.documentElement.style.setProperty('--desk-ground', t.tokens['--desk-ground'] ?? '')
    })
    render(
      <DeskShell host={host.connect({ id: 'studio', origin: 'http://127.0.0.1:1' })} onTheme={mine}>
        <p>studio</p>
      </DeskShell>,
    )
    await flush()
    const root = document.documentElement
    expect(mine).toHaveBeenCalledWith(theme)
    expect(root.dataset.theme).toBe('dark')
    expect(root.dataset.look).toBe('windows')
    expect(root.style.getPropertyValue('--desk-accent')).toBe('')
    expect(root.style.getPropertyValue('--desk-ground')).toBe('#101010')
  })

  it('publishes the theme with usePublishTheme, again when it changes', async () => {
    const host = createMemoryHost()
    let setLook: (look: DeskTheme['look']) => void = () => {}
    function Primary() {
      const [look, set] = useState<DeskTheme['look']>('mac')
      setLook = set
      usePublishTheme({ ...theme, look })
      return <p>{useHost() ? 'hosted' : 'alone'}</p>
    }
    render(
      <DeskShell host={host.connect({ id: 'main', origin: 'http://127.0.0.1:2', primary: true, publishes: ['theme'] })}>
        <Primary />
      </DeskShell>,
    )
    await flush()
    expect(screen.getByText('hosted')).toBeTruthy()
    expect(host.router.kept('main', 'theme')).toMatchObject({ look: 'mac' })
    act(() => setLook('gnome'))
    await flush()
    expect(host.router.kept('main', 'theme')).toMatchObject({ look: 'gnome' })
  })

  it("hears another app's broadcasts with useHostBroadcast, the last one first, until it unmounts", async () => {
    const host = createMemoryHost()
    const rides = connectHost(host.connect({ id: 'rides', origin: 'http://127.0.0.1:2', publishes: ['ride.*'] }))
    rides.publish('ride.started', 'first')
    const heard = vi.fn()
    function Listener() {
      useHostBroadcast<string>('rides', 'ride.*', ({ topic, payload }) => heard(topic, payload))
      return null
    }
    const { unmount } = render(
      <DeskShell host={host.connect({ id: 'garage', origin: 'http://127.0.0.1:1', subscribes: [{ from: 'rides', topic: 'ride.*' }] })}>
        <Listener />
      </DeskShell>,
    )
    await flush()
    rides.publish('ride.ended', 'second')
    expect(heard.mock.calls).toEqual([
      ['ride.started', 'first'],
      ['ride.ended', 'second'],
    ])
    unmount()
    rides.publish('ride.started', 'third')
    expect(heard).toHaveBeenCalledTimes(2)
  })

  it("sends its Settings sections and About to the host, and draws no gear or About item of its own", async () => {
    const host = createMemoryHost()
    const desk = createDesk()
    const app: DeskApp = {
      name: 'Garage',
      version: '1.2.0',
      links: [{ label: 'Source', url: 'https://example.com/garage' }],
      note: 'This build reports what it can see from a browser.',
      facts: () => [
        {
          title: 'Runtime',
          facts: [
            { name: 'Engine', value: 'v8', note: <i>fast</i>, link: { label: 'Why it matters', url: 'https://example.com/engines' } },
            { name: 'Home', value: '/home/someone', copy: false },
          ],
        },
      ],
      settings: {
        appearance: true,
        sections: [{ id: 'sync', title: 'Sync', group: 'Data', badge: 2, content: <p>sync controls</p> }],
      },
    }
    render(
      <DeskShell desk={desk} app={app} host={host.connect({ id: 'garage', origin: 'http://127.0.0.1:1' })}>
        <MenuBar menus={[{ id: 'app', label: 'Garage', emphasis: true, items: [menuAction('Export', () => {})] }, { id: 'help', label: 'Help', items: [menuAction('Guide', () => {})] }]} />
        <Dock
          entries={[
            dockItem({ id: 'rides', label: 'Rides', icon: <svg /> }),
            dockSettings(),
            dockStack({ id: 'more', label: 'More', items: [{ id: 'log', label: 'Log', icon: <svg /> }, dockAbout()] }),
            dockStack({ id: 'help', label: 'Help', items: [dockAbout()] }),
          ]}
        />
      </DeskShell>,
    )
    await flush()
    const chrome = host.chrome('garage')
    // The host's frame owns About and Settings: none of the app's own reach its menus or dock.
    expect(chrome?.menus[0]?.items.map(i => i.label)).toEqual(['Export'])
    // Nor does the Help menu get one: the host's About for this app goes there.
    expect(chrome?.menus.map(m => m.label)).toEqual(['Garage', 'Help'])
    expect(chrome?.menus[1]?.items.map(i => i.label)).toEqual(['Guide'])
    expect(chrome?.dock.map(e => e.id)).toEqual(['rides', 'more'])
    const more = chrome?.dock[1]
    expect(more?.type === 'stack' ? more.items.map(i => i.id) : null).toEqual(['log'])
    // Appearance is the host's to choose, so only the app's own sections are listed.
    expect(chrome?.settings).toEqual([{ id: 'sync', title: 'Sync', group: 'Data', badge: '2' }])
    expect(chrome?.about).toEqual({
      name: 'Garage',
      version: '1.2.0',
      links: [{ label: 'Source', url: 'https://example.com/garage' }],
      note: 'This build reports what it can see from a browser.',
      // A fact's note is React and stays behind; its link crosses.
      facts: [
        {
          title: 'Runtime',
          facts: [
            { name: 'Engine', value: 'v8', link: { label: 'Why it matters', url: 'https://example.com/engines' } },
            { name: 'Home', value: '/home/someone', copy: false },
          ],
        },
      ],
    })

    act(() => host.command('garage', 'settings', 'sync'))
    expect(focusedId(desk.getState())).toBe(SETTINGS_WINDOW)
    expect(desk.getState().routes?.[SETTINGS_WINDOW]).toBe('sync')
  })

  it("leaves ⌘, to the host's frame, so it is bound once, and opens Settings when the host sends it", async () => {
    const host = createMemoryHost()
    const desk = createDesk()
    const app: DeskApp = { name: 'Garage', settings: { sections: [{ id: 'sync', title: 'Sync', content: <p>sync</p> }] } }
    render(
      <DeskShell desk={desk} app={app} host={host.connect({ id: 'garage', origin: 'http://127.0.0.1:1' })}>
        <MenuBar menus={[{ id: 'app', label: 'Garage', emphasis: true, items: [menuAction('Export', () => {})] }]} />
      </DeskShell>,
    )
    await flush()
    // No Settings… of the app's own to show it: the host's frame has the one item.
    expect(host.chrome('garage')?.menus.flatMap(m => m.items).some(i => i.shortcut === 'mod+comma')).toBe(false)
    // The host owns ⌘, as it owns every `mod` shortcut, so Desk steps aside and the page binds nothing.
    fireEvent.keyDown(document.body, { key: ',', ctrlKey: true })
    expect(focusedId(desk.getState())).toBeNull()
    // The host's Settings… sends the app its Settings, once.
    act(() => host.command('garage', 'settings', ''))
    expect(desk.getState().windows.map(w => w.id)).toEqual([SETTINGS_WINDOW])
  })

  it('binds no ⌘, of its own in a hosted app with no menu bar, or before it connects', async () => {
    const host = createMemoryHost()
    const desk = createDesk()
    const app: DeskApp = { name: 'Garage', settings: { sections: [{ id: 'sync', title: 'Sync', content: <p>sync</p> }] } }
    render(
      <DeskShell desk={desk} app={app} host={host.connect({ id: 'garage', origin: 'http://127.0.0.1:1' })}>
        <p>desktop</p>
      </DeskShell>,
    )
    // Before the client connects, and after: the host's frame owns ⌘, either way.
    fireEvent.keyDown(document.body, { key: ',', ctrlKey: true })
    await flush()
    fireEvent.keyDown(document.body, { key: ',', ctrlKey: true })
    expect(focusedId(desk.getState())).toBeNull()
  })

  it('lets the primary keep its own Appearance, declared with themeFromHost: false', async () => {
    const host = createMemoryHost()
    const app: DeskApp = { name: 'Main', themeFromHost: false, settings: { appearance: true } }
    render(
      <DeskShell app={app} host={host.connect({ id: 'main', origin: 'http://127.0.0.1:2', primary: true, publishes: ['theme'] })}>
        <p>main</p>
      </DeskShell>,
    )
    await flush()
    expect(host.chrome('main')?.settings).toEqual([{ id: 'appearance', title: 'Appearance' }])
  })

  it('marks its root data-host-draws-wallpaper while connected to a host that draws the wallpaper, and only then', async () => {
    const root = document.documentElement
    const drawing = createMemoryHost({ drawsWallpaper: true })
    const { unmount } = render(
      <DeskShell host={drawing.connect({ id: 'garage', origin: 'http://127.0.0.1:1' })}>
        <p>desktop</p>
      </DeskShell>,
    )
    await flush()
    expect(root.hasAttribute('data-host-draws-wallpaper')).toBe(true)
    // Not the name an app may give its own mark for a host's theme with a wallpaper.
    expect(root.hasAttribute('data-host-wallpaper')).toBe(false)
    unmount()
    expect(root.hasAttribute('data-host-draws-wallpaper')).toBe(false)

    const plain = createMemoryHost()
    render(
      <DeskShell host={plain.connect({ id: 'garage', origin: 'http://127.0.0.1:1' })}>
        <p>desktop</p>
      </DeskShell>,
    )
    await flush()
    expect(root.hasAttribute('data-host-draws-wallpaper')).toBe(false)
  })

  it('keeps the mark through StrictMode’s second effect, and follows a role that takes it back and gives it again', async () => {
    const root = document.documentElement
    const drawing = createMemoryHost({ drawsWallpaper: true })
    const strict = render(
      <StrictMode>
        <DeskShell host={drawing.connect({ id: 'garage', origin: 'http://127.0.0.1:1' })}>
          <p>desktop</p>
        </DeskShell>
      </StrictMode>,
    )
    await flush()
    expect(root.hasAttribute('data-host-draws-wallpaper')).toBe(true)
    strict.unmount()
    expect(root.hasAttribute('data-host-draws-wallpaper')).toBe(false)

    // A host built without the router, which says it as it likes.
    let tell: (message: unknown) => void = () => {}
    const bridge = { version: 1, send: () => {}, onMessage: (listener: (message: unknown) => void) => ((tell = listener), () => {}) } as unknown as DeskHostBridge
    render(
      <DeskShell host={bridge}>
        <p>desktop</p>
      </DeskShell>,
    )
    await flush()
    const role = (drawsWallpaper?: boolean) => act(() => tell({ desk: 1, kind: 'role', primary: false, ...(drawsWallpaper === undefined ? {} : { drawsWallpaper }) }))
    role(true)
    expect(root.hasAttribute('data-host-draws-wallpaper')).toBe(true)
    role(false)
    expect(root.hasAttribute('data-host-draws-wallpaper')).toBe(false)
    role(true)
    expect(root.hasAttribute('data-host-draws-wallpaper')).toBe(true)
    // Left out, as a host built before it leaves it: false.
    role()
    expect(root.hasAttribute('data-host-draws-wallpaper')).toBe(false)
  })
})


describe('hostSettings', () => {
  it("lists an app whose Settings is its own window as one entry, which opens it", async () => {
    const host = createMemoryHost()
    const open = vi.fn()
    render(
      <DeskShell app={{ name: 'Own', settings: { open } }} host={host.connect({ id: 'own', origin: 'http://127.0.0.1:3' })}>
        <p>own</p>
      </DeskShell>,
    )
    await flush()
    expect(host.chrome('own')?.settings).toEqual([{ id: '', title: 'Settings' }])
    act(() => host.command('own', 'settings', ''))
    expect(open).toHaveBeenCalledWith(undefined)
  })

  // An app that declares only Desk's Appearance: what the host can open depends on which rows are left.
  function appearanceOnly(app: DeskApp, connect: { readonly primary?: boolean; readonly publishes?: readonly 'theme'[] } = {}) {
    const host = createMemoryHost()
    const desk = createDesk()
    render(
      <DeskShell desk={desk} app={app} host={host.connect({ id: 'look', origin: 'http://127.0.0.1:4', ...connect })}>
        <p>look</p>
      </DeskShell>,
    )
    return { host, desk }
  }

  it('lists nothing for an app whose only section is Appearance, when the host themes it: its Settings has nothing to show', async () => {
    const { host, desk } = appearanceOnly({ name: 'Look', settings: { appearance: { scheme: true, look: true, theme: <p>Ember</p> } } })
    await flush()
    expect(host.chrome('look')?.settings).toEqual([])
    // Nothing to open, so a command, which a host should not send, opens no empty Settings.
    act(() => host.command('look', 'settings', ''))
    expect(desk.getState().windows).toEqual([])
  })

  it('lists Appearance, which opens it, for an app whose only section is Appearance with rows the host does not theme', async () => {
    const fx = createFx({ storageKey: 'test.hosted.sounds' })
    const { host, desk } = appearanceOnly({ name: 'Look', settings: { appearance: { scheme: true, sounds: fx } } })
    await flush()
    // Hosted, the scheme is the host's; the sounds are the app's own, and stay.
    expect(host.chrome('look')?.settings).toEqual([{ id: 'appearance', title: 'Appearance' }])
    act(() => host.command('look', 'settings', 'appearance'))
    expect(focusedId(desk.getState())).toBe(SETTINGS_WINDOW)
    expect(desk.getState().routes?.[SETTINGS_WINDOW]).toBe('appearance')
  })

  it("lists Appearance for an app whose only section is Appearance and whose theme is its own, and opens Settings at its top on ''", async () => {
    const { host, desk } = appearanceOnly({ name: 'Look', themeFromHost: false, settings: { appearance: true } }, { primary: true, publishes: ['theme'] })
    await flush()
    expect(host.chrome('look')?.settings).toEqual([{ id: 'appearance', title: 'Appearance' }])
    // The host's Settings… names no section: Settings opens at its top.
    act(() => host.command('look', 'settings', ''))
    expect(focusedId(desk.getState())).toBe(SETTINGS_WINDOW)
    expect(desk.getState().routes?.[SETTINGS_WINDOW]).toBeUndefined()
  })

  it('lists nothing for an app with no settings at all', async () => {
    const { host, desk } = appearanceOnly({ name: 'Plain' })
    await flush()
    expect(host.chrome('look')?.settings).toEqual([])
    act(() => host.command('look', 'settings', ''))
    expect(desk.getState().windows).toEqual([])
    expect(hostSettings(null)).toEqual([])
    expect(hostSettings({ name: 'Plain', settings: {} })).toEqual([])
  })

  it("lists an app's own sections in order, each with its group and its badge as text", () => {
    const app: DeskApp = {
      name: 'Garage',
      settings: {
        sections: [
          { id: 'appearance', title: 'Appearance', content: <p>rows</p> },
          { id: 'sync', title: 'Sync', group: 'Data', badge: 2, content: <p>sync</p> },
          { id: 'units', title: 'Units', content: <p>km</p> },
        ],
      },
    }
    expect(hostSettings(app)).toEqual([
      { id: 'appearance', title: 'Appearance' },
      { id: 'sync', title: 'Sync', group: 'Data', badge: '2' },
      { id: 'units', title: 'Units' },
    ])
  })
})

describe('hostAbout', () => {
  it('tells nothing to report ([]) from facts still being read (null), and leaves out a note drawn with React', () => {
    expect(hostAbout({ name: 'Plain' }, []).facts).toEqual([])
    expect(hostAbout({ name: 'Reading' }, null).facts).toBeNull()
    expect(hostAbout({ name: 'Drawn', note: <b>bold</b> }, [])).toEqual({ name: 'Drawn', links: [], facts: [] })
  })

  it('sends the wordmark picture as its URLs, and its width when given; the icon and wordmark nodes stay behind', async () => {
    const light = 'data:image/png;base64,iVBORw0KGgo='
    const dark = 'data:image/webp;base64,UklGRg=='
    const extra = { light, dark, width: 200, alt: 'not sent' } as WordmarkImage
    expect(hostAbout({ name: 'Marked', icon: <svg />, wordmark: <svg />, wordmarkImage: extra }, [])).toEqual({ name: 'Marked', wordmarkImage: { light, dark, width: 200 }, links: [], facts: [] })
    const host = createMemoryHost()
    render(
      <DeskShell app={{ name: 'Marked', wordmarkImage: { light, dark } }} host={host.connect({ id: 'marked', origin: 'http://127.0.0.1:5' })}>
        <p>marked</p>
      </DeskShell>,
    )
    await flush()
    expect(host.chrome('marked')?.about).toEqual({ name: 'Marked', wordmarkImage: { light, dark }, links: [], facts: [] })
  })

  it('sends [] for an app that declares no facts at all', async () => {
    const host = createMemoryHost()
    render(
      <DeskShell app={{ name: 'Plain' }} host={host.connect({ id: 'plain', origin: 'http://127.0.0.1:4' })}>
        <p>plain</p>
      </DeskShell>,
    )
    await flush()
    expect(host.chrome('plain')?.about).toEqual({ name: 'Plain', links: [], facts: [] })
  })
})
