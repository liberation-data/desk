// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDesk, deskStorageKey, localLayoutStore } from '../../src/core/index.js'
import { DeskProvider, DeskShell, Desktop, localSetupStore, setWidgetInFront, Split, useSetupProgress, useWidgetsInFront, widgetMenuItems } from '../../src/react/index.js'

/*
 * Desk apps sharing an origin share localStorage: with a `storageScope`, what each remembers is its own.
 */

afterEach(() => {
  cleanup()
  localStorage.clear()
})

beforeEach(() => {
  Element.prototype.setPointerCapture = () => {}
  Element.prototype.getBoundingClientRect = function () {
    const size = this.hasAttribute('data-side') ? 280 : 0
    return { left: 0, top: 0, right: size, bottom: size, width: size, height: size, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
  }
})

const widen = (to: number) => {
  const edge = screen.getByRole('separator')
  fireEvent.pointerDown(edge, { button: 0, clientX: 280, pointerId: 1 })
  act(() => {
    edge.dispatchEvent(new PointerEvent('pointermove', { clientX: to, bubbles: true }))
    edge.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
  })
}
const size = () => document.querySelector<HTMLElement>('.desk-split')!.style.getPropertyValue('--desk-split-size')
const inDesk = (scope: string | undefined, node: React.ReactNode) => (
  <DeskProvider desk={createDesk(scope === undefined ? {} : { storageScope: scope })}>{node}</DeskProvider>
)
const split = <Split side={<p>side</p>} remember="main"><p>main</p></Split>

describe('a storage scope', () => {
  it('leaves every key as it was without one', () => {
    expect(createDesk().storageScope).toBe('')
    render(inDesk(undefined, split))
    widen(400)
    expect(localStorage.getItem('desk.split.main')).toBe('400')
    setWidgetInFront('due', true)
    expect(localStorage.getItem('desk.widgets.due')).toBe('front')
    localLayoutStore('app').save('notes', { mode: 'filled' })
    expect(localStorage.getItem('desk.layouts.app')).not.toBeNull()
    localSetupStore('app').save({ step: 0, answers: {}, finished: false } as never)
    expect(localStorage.getItem('desk.setup.app')).not.toBeNull()
  })

  it('keeps a split size apart from another app on the origin', () => {
    const { unmount } = render(inDesk('mail', split))
    widen(400)
    unmount()
    expect(localStorage.getItem('desk.mail.split.main')).toBe('400')
    expect(localStorage.getItem('desk.split.main')).toBeNull()
    // Another app's split of the same name opens at its own size.
    const other = render(inDesk('notes', split))
    expect(size()).toBe('min(280px, 50%)')
    other.unmount()
    render(inDesk('mail', split))
    expect(size()).toBe('min(400px, 50%)')
  })

  it('keeps a widget kept in front apart from another app on the origin, ticked in its own menu', () => {
    const Ticked = () => {
      const inFront = useWidgetsInFront()
      return <p>{inFront('due') ? 'front' : 'behind'}</p>
    }
    const [item] = widgetMenuItems([{ id: 'due', label: 'Due' } as never], 'mail').slice(1) as { checked?: () => boolean; run?: () => void }[]
    act(() => setWidgetInFront('due', true, 'mail'))
    expect(localStorage.getItem('desk.mail.widgets.due')).toBe('front')
    expect(item!.checked?.()).toBe(true)
    const { unmount } = render(inDesk('mail', <Ticked />))
    expect(screen.getByText('front')).toBeTruthy()
    unmount()
    render(inDesk('notes', <Ticked />))
    expect(screen.getByText('behind')).toBeTruthy()
    expect(widgetMenuItems([{ id: 'due', label: 'Due' } as never], 'notes').slice(1).map(i => (i as { checked?: () => boolean }).checked?.())).toEqual([false])
  })

  it('hears a widget ticked in another tab of the same scoped app', () => {
    const Ticked = () => <p>{useWidgetsInFront()('due') ? 'front' : 'behind'}</p>
    render(inDesk('mail', <Ticked />))
    // The other tab writes storage directly, and this one hears of it only through the event.
    localStorage.setItem('desk.mail.widgets.due', 'front')
    act(() => void window.dispatchEvent(new StorageEvent('storage', { key: 'desk.mail.widgets.due', newValue: 'front' })))
    expect(screen.getByText('front')).toBeTruthy()
  })

  it('shows a widget the scoped app keeps in front, in front, on its Desktop', () => {
    setWidgetInFront('due', true, 'mail')
    render(inDesk('mail', <Desktop layout="desktop" title={id => id} renderWindow={() => null} widgets={[{ id: 'due', label: 'Due', content: 'due' }]} />))
    expect(document.querySelector('[data-widget="due"]')!.hasAttribute('data-front')).toBe(true)
  })

  it('takes the scope from DeskShell options', () => {
    render(<DeskShell options={{ storageScope: 'mail' }}>{split}</DeskShell>)
    widen(400)
    expect(localStorage.getItem('desk.mail.split.main')).toBe('400')
  })

  it('keeps setup progress under the desk’s scope', async () => {
    const Setup = () => {
      const setup = useSetupProgress({ key: 'app', initial: {} })
      return setup.loaded ? <button type="button" onClick={setup.finish}>Finish</button> : null
    }
    render(inDesk('mail', <Setup />))
    fireEvent.click(await screen.findByRole('button', { name: 'Finish' }))
    expect(localStorage.getItem('desk.mail.setup.app')).not.toBeNull()
    expect(localStorage.getItem('desk.setup.app')).toBeNull()
  })

  it('keeps the unscoped keys outside a desk, and an app’s own setup store as given', async () => {
    const Setup = ({ store }: { store?: ReturnType<typeof localSetupStore<object>> }) => {
      const setup = useSetupProgress(store ? { key: 'app', initial: {}, store } : { key: 'app', initial: {} })
      return setup.loaded ? <button type="button" onClick={setup.finish}>Finish</button> : null
    }
    const { unmount } = render(<>{split}<Setup /></>)
    widen(400)
    fireEvent.click(await screen.findByRole('button', { name: 'Finish' }))
    expect(localStorage.getItem('desk.split.main')).toBe('400')
    expect(localStorage.getItem('desk.setup.app')).not.toBeNull()
    unmount()
    localStorage.clear()
    render(inDesk('mail', <Setup store={localSetupStore('own')} />))
    fireEvent.click(await screen.findByRole('button', { name: 'Finish' }))
    expect(localStorage.getItem('desk.setup.own')).not.toBeNull()
    expect(localStorage.getItem('desk.mail.setup.app')).toBeNull()
  })

  it('scopes layouts and setup when given one', () => {
    localLayoutStore('app', 'mail').save('notes', { mode: 'filled' })
    expect(localStorage.getItem('desk.mail.layouts.app')).not.toBeNull()
    expect(localStorage.getItem('desk.layouts.app')).toBeNull()
    localSetupStore('app', 'mail').save({ step: 0, answers: {}, finished: false } as never)
    expect(localStorage.getItem('desk.mail.setup.app')).not.toBeNull()
    expect(deskStorageKey('', 'split', 'x')).toBe('desk.split.x')
  })

  it('is the only way Desk builds an app’s own key: a person’s choices alone are kept elsewhere, unscoped', () => {
    // The person's own choices, theirs across the origin: the preference store, and the head scripts reading its copy.
    const personWide = ['src/core/preferences.ts', 'src/core/scheme.ts', 'src/themes/script.ts']
    for (const name of readdirSync('src', { recursive: true }).filter(name => /\.tsx?$/.test(name))) {
      const file = `src/${name}`
      const text = readFileSync(file, 'utf8')
      if (file !== 'src/core/storageKey.ts') expect(text, file).not.toMatch(/`desk\.\$\{/)
      const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
      if (/localStorage/.test(code) && !personWide.includes(file) && file !== 'src/core/storageKey.ts') expect(code, file).toMatch(/deskStorageKey\(/)
    }
  })
})
