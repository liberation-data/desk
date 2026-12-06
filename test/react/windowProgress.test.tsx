// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { createDesk } from '../../src/core/index.js'
import { DeskProvider, Desktop, useWindowProgress } from '../../src/react/index.js'
import type { WindowProgress } from '../../src/react/index.js'

afterEach(cleanup)

let report: (p: WindowProgress | null) => void = () => {}
let took: boolean | null = null

function Steps({ initial }: { readonly initial: WindowProgress | null }) {
  const [progress, setProgress] = useState(initial)
  report = setProgress
  took = useWindowProgress(progress)
  return <p>steps</p>
}

const mount = (initial: WindowProgress | null) => {
  const desk = createDesk()
  render(
    <DeskProvider desk={desk}>
      <Desktop title={id => id} renderWindow={id => (id === 'next' ? <Steps initial={initial} /> : <p>{id}</p>)} />
    </DeskProvider>,
  )
  act(() => {
    desk.open('next')
    desk.open('logs')
  })
  return desk
}

describe('a window’s progress', () => {
  it('is drawn in the title bar of the window that reported it, and only that one', () => {
    mount({ value: 3, max: 8, label: 'Steps done' })
    const bar = screen.getByRole('progressbar', { name: 'Steps done' })
    expect(bar.getAttribute('aria-valuenow')).toBe('3')
    expect(bar.getAttribute('aria-valuemax')).toBe('8')
    expect(bar.getAttribute('aria-valuetext')).toBe('3 of 8')
    expect(bar.closest('.desk-titlebar')?.textContent).toContain('next')
    expect(document.querySelectorAll('.desk-window-progress')).toHaveLength(1)
    expect(took).toBe(true)
  })

  it('comes before the note, so the end of the bar stays the note’s and the (i)’s', () => {
    const desk = createDesk()
    render(
      <DeskProvider desk={desk}>
        <Desktop
          title={id => id}
          note={() => '/api/v1/next'}
          info={() => <p>About</p>}
          renderWindow={() => <Steps initial={{ value: 3, max: 8, label: 'Steps done' }} />}
        />
      </DeskProvider>,
    )
    act(() => desk.open('next'))
    const bar = document.querySelector('.desk-titlebar')
    expect(bar?.hasAttribute('data-progress')).toBe(true)
    const children = [...(bar?.children ?? [])]
    const at = (name: string) => children.findIndex(child => child.classList.contains(name) || child.querySelector(`.${name}`) != null)
    expect(at('desk-window-progress')).toBeGreaterThan(-1)
    expect(at('desk-window-progress')).toBeLessThan(at('desk-window-note'))
    expect(at('desk-window-note')).toBeLessThan(at('desk-window-info'))
  })

  it('follows the count, and leaves when the window reports null', () => {
    mount({ value: 3, max: 8, label: 'Steps done' })
    act(() => report({ value: 4, max: 8, label: 'Steps done' }))
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('4')
    act(() => report(null))
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  it('leaves with the window', () => {
    const desk = mount({ value: 1, max: 2, label: 'Steps done' })
    act(() => desk.close('next'))
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  it('draws a count past its end as the end', () => {
    mount({ value: 9, max: 8, label: 'Steps done' })
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('8')
  })

  it('draws a count with nothing in it as empty, and one below nothing as nothing', () => {
    mount({ value: 0, max: 0, label: 'Files imported' })
    const bar = screen.getByRole('progressbar', { name: 'Files imported' })
    expect(bar.getAttribute('aria-valuetext')).toBe('0 of 0')
    expect(bar.querySelector<HTMLElement>('.desk-window-progress-fill')?.style.width).toBe('0%')
    act(() => report({ value: -2, max: 4, label: 'Files imported' }))
    expect(bar.getAttribute('aria-valuenow')).toBe('0')
    expect(bar.querySelector<HTMLElement>('.desk-window-progress-fill')?.style.width).toBe('0%')
  })

  it('tells content outside any window that nothing took it, so it can draw the count itself', () => {
    render(<Steps initial={{ value: 1, max: 2, label: 'Steps done' }} />)
    expect(took).toBe(false)
    expect(screen.queryByRole('progressbar')).toBeNull()
  })
})
