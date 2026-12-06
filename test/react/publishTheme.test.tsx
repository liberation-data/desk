// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { appliedTheme, createDesk, THEME_CHANGE } from '../../src/core/index.js'
import type { DeskHostBridge, DeskTheme } from '../../src/core/index.js'
import { checkTheme, createMemoryHost } from '../../src/host/index.js'
import { DeskShell, usePublishTheme } from '../../src/react/index.js'
import type { LookChoice } from '../../src/core/index.js'

afterEach(() => {
  cleanup()
  const root = document.documentElement
  delete root.dataset.theme
  delete root.dataset.look
  root.removeAttribute('style')
})

const flush = () => act(() => Promise.resolve())
const ORIGIN = 'http://127.0.0.1:1'

function Override({ theme }: { readonly theme: DeskTheme | null }) {
  usePublishTheme(theme)
  return null
}

function mount({ primary = true, hosted = true, answers = true, publishTheme, look = 'mac', override, onTheme }: { primary?: boolean; hosted?: boolean; answers?: boolean; publishTheme?: boolean; look?: LookChoice; override?: DeskTheme | null; onTheme?: (theme: DeskTheme) => void } = {}) {
  const host = createMemoryHost()
  const connected = host.connect({ id: 'main', origin: ORIGIN, primary, publishes: ['theme'] })
  // A host built before `role`, which never says.
  const bridge: DeskHostBridge = answers ? connected : { ...connected, onMessage: listener => connected.onMessage(m => void (m.kind !== 'role' && listener(m))) }
  const published = () => host.log.filter(l => (l.message as { kind: string; topic?: string }).kind === 'publish').map(l => ({ theme: (l.message as { payload: DeskTheme }).payload, refusal: l.refusal }))
  const desk = createDesk()
  const tree = (lookNow: LookChoice, overrideNow?: DeskTheme | null) => (
    <DeskShell desk={desk} host={hosted ? bridge : null} look={lookNow} {...(publishTheme === undefined ? {} : { publishTheme })} {...(onTheme ? { onTheme } : {})}>
      {overrideNow !== undefined && <Override theme={overrideNow} />}
    </DeskShell>
  )
  const view = render(tree(look, override))
  return { host, published, rerender: (lookNow: LookChoice, overrideNow?: DeskTheme | null) => view.rerender(tree(lookNow, overrideNow)) }
}

describe('the primary’s theme, by default', () => {
  it('is published with no code of the app’s, as worn, and passes the host’s check', async () => {
    document.documentElement.style.setProperty('--desk-accent', '#3478f6')
    document.documentElement.dataset.theme = 'light'
    const { host, published } = mount()
    await flush()
    expect(published()).toHaveLength(1)
    const { theme, refusal } = published()[0]!
    expect(refusal).toBeNull()
    expect(theme).toMatchObject({ mode: 'light', look: 'mac', tokens: { '--desk-accent': '#3478f6' } })
    expect(checkTheme(theme, ORIGIN).ok).toBe(true)
    expect(host.router.kept('main', 'theme')).toEqual(theme)
  })

  it('is published again when the scheme or the look changes, and only then', async () => {
    document.documentElement.dataset.theme = 'light'
    const { published, rerender } = mount()
    await flush()
    act(() => void (document.documentElement.dataset.theme = 'dark'))
    await flush()
    expect(published().map(p => p.theme.mode)).toEqual(['light', 'dark'])
    rerender('gnome')
    await flush()
    expect(published().at(-1)!.theme).toMatchObject({ mode: 'dark', look: 'gnome' })
    const count = published().length
    rerender('gnome')
    await flush()
    expect(published()).toHaveLength(count)
  })

  it('is published again when a token on the root changes', async () => {
    document.documentElement.style.setProperty('--desk-accent', '#3478f6')
    const { published } = mount()
    await flush()
    act(() => document.documentElement.style.setProperty('--desk-accent', '#ff2d55'))
    await flush()
    expect(published().map(p => p.theme.tokens['--desk-accent'])).toEqual(['#3478f6', '#ff2d55'])
  })

  it('is published again on a desk-themechange, as when the system’s scheme flips', async () => {
    const style = document.createElement('style')
    style.textContent = ':root { --desk-accent: #3478f6 }'
    document.head.append(style)
    try {
      const { published } = mount()
      await flush()
      // A change the root's attributes and style don't show: only the event says so.
      style.textContent = ':root { --desk-accent: #ff2d55 }'
      act(() => void document.dispatchEvent(new CustomEvent(THEME_CHANGE)))
      await flush()
      expect(published().map(p => p.theme.tokens['--desk-accent'])).toEqual(['#3478f6', '#ff2d55'])
    } finally {
      style.remove()
    }
  })

  it('leaves out a token that would load something, rather than be refused', async () => {
    document.documentElement.style.setProperty('--desk-wallpaper', 'url("https://elsewhere.example/a.png")')
    document.documentElement.style.setProperty('--desk-ink', '#111')
    const { published } = mount()
    await flush()
    const { theme, refusal } = published()[0]!
    expect(refusal).toBeNull()
    expect(theme.tokens['--desk-wallpaper']).toBeUndefined()
    expect(theme.tokens['--desk-ink']).toBe('#111')
  })
})

describe('the role', () => {
  it('taken away stops the publishing at once, and given back starts it again', async () => {
    document.documentElement.dataset.theme = 'light'
    const { host, published } = mount()
    await flush()
    act(() => host.router.register({ id: 'main', origin: ORIGIN, publishes: ['theme'] }))
    act(() => void (document.documentElement.dataset.theme = 'dark'))
    await flush()
    expect(published().map(p => p.theme.mode)).toEqual(['light'])
    act(() => host.router.register({ id: 'main', origin: ORIGIN, primary: true, publishes: ['theme'] }))
    await flush()
    expect(published().map(p => [p.theme.mode, p.refusal])).toEqual([['light', null], ['dark', null]])
  })

  it('keeps the primary from wearing its own theme when it comes back', async () => {
    const onTheme = vi.fn()
    const { published } = mount({ onTheme })
    await flush()
    expect(published()).toHaveLength(1)
    expect(onTheme).not.toHaveBeenCalled()
  })
})

describe('appliedTheme', () => {
  it('reads Desk’s tokens from the page’s stylesheets, through an @import too', () => {
    const style = document.createElement('style')
    style.textContent = ':root { --desk-accent: #3478f6; --other: red }'
    document.head.append(style)
    try {
      expect(appliedTheme().tokens).toEqual({ '--desk-accent': '#3478f6' })
      // The same sheet reached only through an @import, as an app's own stylesheet imports desk.css.
      const imported = { cssRules: [{ styleSheet: style.sheet }] }
      const sheets = vi.spyOn(document, 'styleSheets', 'get').mockReturnValue([imported] as unknown as StyleSheetList)
      expect(appliedTheme().tokens).toEqual({ '--desk-accent': '#3478f6' })
      sheets.mockRestore()
    } finally {
      style.remove()
    }
  })
})

describe('no theme is published', () => {
  it('by an app that isn’t the primary, so nothing is refused', async () => {
    const { published } = mount({ primary: false })
    await flush()
    expect(published()).toEqual([])
  })

  it('under a host that never says the role, but for usePublishTheme’s', async () => {
    const chosen: DeskTheme = { mode: 'dark', look: 'mac', tokens: {} }
    const { published, rerender } = mount({ answers: false })
    await flush()
    expect(published()).toEqual([])
    rerender('mac', chosen)
    await flush()
    expect(published().map(p => [p.theme, p.refusal])).toEqual([[chosen, null]])
  })

  it('with publishTheme={false}', async () => {
    const { published } = mount({ publishTheme: false })
    await flush()
    act(() => void (document.documentElement.dataset.theme = 'dark'))
    await flush()
    expect(published()).toEqual([])
  })

  it('by an app that isn’t hosted', async () => {
    const { published } = mount({ hosted: false })
    await flush()
    expect(published()).toEqual([])
  })
})

describe('usePublishTheme', () => {
  const chosen: DeskTheme = { mode: 'dark', look: 'windows', tokens: { '--desk-accent': '#ff8800' } }

  it('wins over the worn theme while it is mounted, and the worn one comes back after', async () => {
    const { published, rerender } = mount({ override: chosen })
    await flush()
    expect(published().map(p => p.theme)).toEqual([chosen])
    act(() => void (document.documentElement.dataset.theme = 'light'))
    await flush()
    expect(published().map(p => p.theme)).toEqual([chosen])
    rerender('mac')
    await flush()
    expect(published().at(-1)!.theme).toEqual(appliedTheme())
  })

  it('holds back the worn theme too while its theme is null', async () => {
    const { published } = mount({ override: null })
    await flush()
    act(() => void (document.documentElement.dataset.theme = 'dark'))
    await flush()
    expect(published()).toEqual([])
  })
})

describe('the primary’s text size', () => {
  afterEach(() => localStorage.clear())

  it('is its own: applied, stepped by the keys, and published with its theme', async () => {
    localStorage.setItem('desk.textScale', '1.25')
    const host = createMemoryHost()
    const bridge = host.connect({ id: 'main', origin: ORIGIN, primary: true, publishes: ['theme'] })
    const published = () => host.log.filter(l => (l.message as { kind: string }).kind === 'publish').map(l => (l.message as { payload: DeskTheme }).payload)
    render(<DeskShell desk={createDesk()} host={bridge} app={{ name: 'Garage', version: '1.0', themeFromHost: false, settings: { appearance: true } }}>{null}</DeskShell>)
    await flush()
    expect(document.documentElement.style.getPropertyValue('--desk-text-scale')).toBe('1.25')
    expect(published().at(-1)!.tokens['--desk-text-scale']).toBe('1.25')
    act(() => void fireEvent.keyDown(document.body, { key: '=', ctrlKey: true }))
    await flush()
    expect(published().at(-1)!.tokens['--desk-text-scale']).toBe('1.5')
  })
})
