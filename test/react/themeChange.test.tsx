// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyTheme, connectHost, drawnTheme, showTextScale, THEME_CHANGE } from '../../src/core/index.js'
import type { DeskTheme, ThemeChange } from '../../src/core/index.js'
import { createMemoryHost } from '../../src/host/index.js'
import { DeskShell, setColorScheme, setTextScale } from '../../src/react/index.js'
import type { DeskApp } from '../../src/react/index.js'

/*
 * One watcher sees every source of a change to what is drawn. jsdom has no matchMedia, so the system's
 * scheme is played here, and installed before anything starts the watcher.
 */
let systemDark = false
const listeners = new Set<() => void>()
beforeAll(() => {
  globalThis.matchMedia = ((query: string) => ({
    get matches() {
      return query.includes('dark') && systemDark
    },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  })) as unknown as typeof matchMedia
})

const events: ThemeChange[] = []
const record = (event: Event) => events.push((event as CustomEvent<ThemeChange>).detail)
/** MutationObserver reports after the change, in a microtask: let it. */
const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 0)))

beforeEach(async () => {
  document.addEventListener(THEME_CHANGE, record)
})
afterEach(async () => {
  cleanup()
  setColorScheme('system')
  systemDark = false
  delete document.documentElement.dataset.theme
  document.documentElement.removeAttribute('style')
  await settle()
  document.removeEventListener(THEME_CHANGE, record)
  events.length = 0
})

const theme: DeskTheme = { mode: 'dark', look: 'windows', tokens: { '--desk-accent': '#ff8800' } }

async function hosted(onTheme?: (t: DeskTheme) => void) {
  const host = createMemoryHost()
  render(
    <DeskShell look="mac" host={host.connect({ id: 'app', origin: 'http://127.0.0.1:1' })} {...(onTheme ? { onTheme } : {})}>
      <p>app</p>
    </DeskShell>,
  )
  await settle()
  events.length = 0
  const primary = connectHost(host.connect({ id: 'main', origin: 'http://127.0.0.1:2', primary: true, publishes: ['theme'] }))
  return (sent: DeskTheme = theme) => primary.publish('theme', sent)
}

describe('desk-themechange', () => {
  it("fires once for a host's theme, through the default handler", async () => {
    const publish = await hosted()
    act(() => publish())
    await settle()
    expect(events).toEqual([{ scheme: 'dark', look: 'windows' }])
  })

  it("fires once for a host's theme through an app's own handler, which keeps the basics", async () => {
    const publish = await hosted(() => {})
    act(() => publish())
    await settle()
    expect(events).toEqual([{ scheme: 'dark', look: 'windows' }])
  })

  it("fires once for a host's text size through an app's own handler, with the scheme and look unchanged", async () => {
    const publish = await hosted(() => {})
    const sized: DeskTheme = { mode: 'light', look: 'mac', tokens: { '--desk-text-scale': '0.9' } }
    act(() => publish(sized))
    await settle()
    expect(events).toEqual([{ scheme: 'light', look: 'mac' }])
    act(() => publish(sized))
    await settle()
    expect(events).toHaveLength(1)
  })

  it("fires once for a host's new scheme and text size together, through either handler", async () => {
    const both: DeskTheme = { ...theme, tokens: { ...theme.tokens, '--desk-text-scale': '1.1' } }
    for (const onTheme of [undefined, () => {}]) {
      const publish = await hosted(onTheme)
      act(() => publish(both))
      await settle()
      expect(events).toEqual([{ scheme: 'dark', look: 'windows' }])
      cleanup()
      delete document.documentElement.dataset.theme
      document.documentElement.removeAttribute('style')
      await settle()
    }
  })

  it('fires for a text size shown before anything watched the document, as a desk mounting shows it', async () => {
    const doc = document.implementation.createHTMLDocument('')
    const seen: ThemeChange[] = []
    doc.addEventListener(THEME_CHANGE, event => seen.push((event as CustomEvent<ThemeChange>).detail))
    act(() => showTextScale(0.9, doc.documentElement))
    await settle()
    expect(seen).toEqual([{ scheme: 'light', look: 'mac' }])
  })

  it("fires once for a host's new colours under the same scheme and look, and not for the same theme again", async () => {
    const publish = await hosted()
    const colours: DeskTheme = { mode: 'light', look: 'mac', tokens: { '--desk-accent': '#ff8800' } }
    act(() => publish(colours))
    await settle()
    expect(events).toEqual([{ scheme: 'light', look: 'mac' }])
    act(() => publish(colours))
    await settle()
    expect(events).toEqual([{ scheme: 'light', look: 'mac' }])
  })

  it('fires for a theme applied with no desk mounted, on the document it was applied to', async () => {
    const doc = document.implementation.createHTMLDocument('')
    const seen: ThemeChange[] = []
    doc.addEventListener(THEME_CHANGE, event => seen.push((event as CustomEvent<ThemeChange>).detail))
    act(() => applyTheme({ mode: 'light', look: 'mac', tokens: { '--desk-accent': '#ff8800' } }, doc.documentElement))
    await settle()
    act(() => applyTheme(theme, doc.documentElement))
    await settle()
    expect(seen).toEqual([
      { scheme: 'light', look: 'mac' },
      { scheme: 'dark', look: 'windows' },
    ])
    expect(events).toEqual([])
  })

  it("reads no data-look as mac, which desk.css draws without one, not the device's look", () => {
    const agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')
    expect(drawnTheme()).toEqual({ scheme: 'light', look: 'mac' })
    agent.mockRestore()
  })

  it("fires once for the person's own choice of light or dark", async () => {
    const app: DeskApp = { name: 'App', settings: { appearance: { scheme: true } } }
    render(
      <DeskShell look="mac" app={app} host={null}>
        <p>app</p>
      </DeskShell>,
    )
    await settle()
    events.length = 0
    act(() => setColorScheme('dark'))
    await settle()
    expect(events).toEqual([{ scheme: 'dark', look: 'mac' }])
  })

  it("reads an app's dark default as dark while nothing is chosen, and fires once when the person follows the system", async () => {
    const app: DeskApp = { name: 'App', settings: { appearance: { scheme: true, defaultScheme: 'dark' } } }
    render(
      <DeskShell look="mac" app={app} host={null}>
        <p>app</p>
      </DeskShell>,
    )
    await settle()
    expect(drawnTheme()).toEqual({ scheme: 'dark', look: 'mac' })
    events.length = 0
    // The system flipping does not show while the default stands.
    systemDark = true
    act(() => listeners.forEach(listener => listener()))
    systemDark = false
    await settle()
    expect(events).toEqual([])
    act(() => setColorScheme('system'))
    await settle()
    expect(events).toEqual([{ scheme: 'light', look: 'mac' }])
  })

  it("fires once for the person's text size, with the scheme and look unchanged", async () => {
    render(
      <DeskShell look="mac" host={null}>
        <p>app</p>
      </DeskShell>,
    )
    await settle()
    events.length = 0
    act(() => setTextScale(1.25))
    await settle()
    expect(events).toEqual([{ scheme: 'light', look: 'mac' }])
    act(() => setTextScale(1.5))
    await settle()
    expect(events).toHaveLength(2)
    act(() => setTextScale(1))
    await settle()
    expect(events).toHaveLength(3)
  })

  it('fires once when the system flips while following it', async () => {
    render(
      <DeskShell look="mac" host={null}>
        <p>app</p>
      </DeskShell>,
    )
    await settle()
    events.length = 0
    systemDark = true
    act(() => listeners.forEach(listener => listener()))
    await settle()
    expect(events).toEqual([{ scheme: 'dark', look: 'mac' }])
  })

  it('fires once for a change of look', async () => {
    const { rerender } = render(
      <DeskShell look="mac" host={null}>
        <p>app</p>
      </DeskShell>,
    )
    await settle()
    events.length = 0
    rerender(
      <DeskShell look="gnome" host={null}>
        <p>app</p>
      </DeskShell>,
    )
    await settle()
    expect(events).toEqual([{ scheme: 'light', look: 'gnome' }])
  })

  it('stays quiet when nothing drawn changed', async () => {
    render(
      <DeskShell look="mac" host={null}>
        <p>app</p>
      </DeskShell>,
    )
    await settle()
    events.length = 0
    // The same look stamped again, light stamped over a system that is already light, and the system's
    // scheme "changing" while the person has chosen one: nothing on screen moves.
    act(() => {
      document.documentElement.dataset.look = 'mac'
      document.documentElement.dataset.theme = 'light'
    })
    await settle()
    act(() => listeners.forEach(listener => listener()))
    await settle()
    expect(events).toEqual([])
  })
})
