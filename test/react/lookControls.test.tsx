// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { createDesk } from '../../src/core/index.js'
import type { Desk, Look } from '../../src/core/index.js'
import { Desktop, DeskProvider, useWindowProgress } from '../../src/react/index.js'

afterEach(cleanup)

function mount(look: Look, layout: 'desktop' | 'fullscreen' = 'desktop', withInfo = false): Desk {
  const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
  render(
    <DeskProvider desk={desk} look={look}>
      <Desktop
        layout={layout}
        title={() => 'Rides'}
        note={() => 'Last 30 days'}
        info={() => (withInfo ? <p>About rides</p> : null)}
        actions={() => <button type="button">Share</button>}
        renderWindow={id => <p>{id}</p>}
      />
    </DeskProvider>,
  )
  act(() => desk.open('rides'))
  return desk
}

const titlebar = () => document.querySelector<HTMLElement>('.desk-titlebar')!
/** Every button and the title, in document order: what a keyboard walks and a screen reader reads. */
const sequence = () =>
  [...titlebar().querySelectorAll<HTMLElement>('button, h2')].map(e => e.getAttribute('aria-label') ?? e.textContent)

describe('title bar controls by look', () => {
  it('lead the bar on a Mac: close, minimize, zoom, then the title', () => {
    mount('mac')
    expect(sequence()).toEqual(['Close', 'Minimize', 'Zoom', 'Rides', 'Share'])
  })

  it.each(['gnome', 'windows'] as const)('end the bar on %s: minimize, maximize, close — after the actions', look => {
    // In the document in the order they are seen, not reordered by CSS, so Tab walks them as they read.
    mount(look)
    expect(sequence()).toEqual(['Rides', 'Share', 'Minimize', 'Restore', 'Close'])
  })

  it('ends a Mac bar with the (i), on the far edge from the controls: after the note and the actions', () => {
    mount('mac', 'desktop', true)
    expect(sequence()).toEqual(['Close', 'Minimize', 'Zoom', 'Rides', 'Share', 'About Rides'])
    expect(titlebar().lastElementChild?.querySelector('.desk-window-info')).toBeTruthy()
  })

  it.each(['gnome', 'windows'] as const)('leads the bar with the (i) on %s, on the far edge from the controls', look => {
    mount(look, 'desktop', true)
    expect(sequence()).toEqual(['About Rides', 'Rides', 'Share', 'Minimize', 'Restore', 'Close'])
    expect(titlebar().firstElementChild?.querySelector('.desk-window-info')).toBeTruthy()
    // GNOME's bar is in three parts, and the controls end the last of them.
    const end = look === 'gnome' ? titlebar().lastElementChild?.lastElementChild : titlebar().lastElementChild
    expect(end?.classList.contains('desk-controls')).toBe(true)
  })

  it.each(['mac', 'gnome', 'windows'] as const)('keeps the (i) on the far edge with a count running (%s)', look => {
    function Counting() {
      useWindowProgress({ value: 3, max: 12, label: 'Syncing' })
      return <p>rides</p>
    }
    const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
    render(
      <DeskProvider desk={desk} look={look}>
        <Desktop title={() => 'Rides'} note={() => 'Last 30 days'} info={() => <p>About rides</p>} renderWindow={() => <Counting />} />
      </DeskProvider>,
    )
    act(() => desk.open('rides'))
    expect(titlebar().querySelector('.desk-window-progress')).toBeTruthy()
    const edge = look === 'mac' ? titlebar().lastElementChild : titlebar().firstElementChild
    expect(edge?.querySelector('.desk-window-info')).toBeTruthy()
  })

  /*
   * jsdom lays nothing out, so the boxes can't be measured here: `npm run check:titlebar` measures them in a
   * browser. What put the (i) under GNOME's heading (#68), and the heading under the actions (#70), was a
   * heading laid over the bar and kept clear by a guess at how wide the ends are. Check the bar is a grid
   * whose ends take what they need and whose middle takes what is left, and that nothing is laid over it.
   */
  it('lays a GNOME bar out in three parts, the heading in what the ends leave', () => {
    const css = readFileSync('src/css/looks.css', 'utf8')
    const rule = (selector: string) => {
      const at = css.indexOf(`${selector} {`)
      expect(at, selector).toBeGreaterThanOrEqual(0)
      return css.slice(at, css.indexOf('}', at))
    }
    const bar = rule('[data-look="gnome"] .desk-titlebar')
    expect(bar).toContain('display: grid;')
    expect(bar).toContain('grid-template-columns: minmax(max-content, 1fr) minmax(0, max-content) minmax(max-content, 1fr);')
    expect(rule('[data-look="gnome"] .desk-titlebar-heading')).not.toContain('position: absolute')
    expect(css).not.toContain('.desk-popover-anchor:first-child')
  })

  it.each(['gnome', 'windows'] as const)('say Restore on a window filling the desk and Maximize on a free one (%s)', look => {
    const desk = mount(look)
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    expect(desk.getState().windows[0]?.mode).toBe('floating')
    fireEvent.click(screen.getByRole('button', { name: 'Maximize' }))
    expect(desk.getState().windows[0]?.mode).toBe('filled')
  })

  it.each(['mac', 'gnome', 'windows'] as const)('draw a different glyph on each control (%s)', look => {
    mount(look)
    const controls = within(titlebar()).getAllByRole('button').filter(b => b.classList.contains('desk-control'))
    const glyphs = controls.map(b => b.querySelector('.desk-control-glyph')?.innerHTML)
    expect(glyphs.every(Boolean)).toBe(true)
    expect(new Set(glyphs).size).toBe(controls.length)
  })

  it('draws Restore differently from Maximize, as the platform does', () => {
    const desk = mount('windows')
    const restore = screen.getByRole('button', { name: 'Restore' }).innerHTML
    act(() => desk.toggleMode(desk.getState().windows[0]!.id))
    expect(screen.getByRole('button', { name: 'Maximize' }).innerHTML).not.toBe(restore)
  })

  it('offers only Close when one window has the screen, at the end on gnome', () => {
    mount('gnome', 'fullscreen')
    expect(sequence()).toEqual(['Rides', 'Share', 'Close'])
  })
})
