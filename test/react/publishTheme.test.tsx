// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { appliedTheme, createDesk } from '../../src/core/index.js'
import type { DeskTheme } from '../../src/core/index.js'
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

function Override({ theme }: { readonly theme: DeskTheme }) {
  usePublishTheme(theme)
  return null
}

function mount({ primary = true, hosted = true, publishTheme, look = 'mac', override }: { primary?: boolean; hosted?: boolean; publishTheme?: boolean; look?: LookChoice; override?: DeskTheme } = {}) {
  const host = createMemoryHost()
  const bridge = host.connect({ id: 'main', origin: ORIGIN, primary, publishes: ['theme'] })
  const published = () => host.log.filter(l => (l.message as { kind: string; topic?: string }).kind === 'publish').map(l => ({ theme: (l.message as { payload: DeskTheme }).payload, refusal: l.refusal }))
  const desk = createDesk()
  const tree = (lookNow: LookChoice, overrideNow?: DeskTheme) => (
    <DeskShell desk={desk} host={hosted ? bridge : null} look={lookNow} {...(publishTheme === undefined ? {} : { publishTheme })}>
      {overrideNow && <Override theme={overrideNow} />}
    </DeskShell>
  )
  const view = render(tree(look, override))
  return { host, published, rerender: (lookNow: LookChoice, overrideNow?: DeskTheme) => view.rerender(tree(lookNow, overrideNow)) }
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

describe('no theme is published', () => {
  it('by an app that isn’t the primary, so nothing is refused', async () => {
    const { published } = mount({ primary: false })
    await flush()
    expect(published()).toEqual([])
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
})
