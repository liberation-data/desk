// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Sidebar } from '../../src/react/index.js'
import type { SidebarSection } from '../../src/react/index.js'
import { parse } from '../stylesheet.js'

/* A sidebar's sections, and how their headings read (desk#497). */

afterEach(cleanup)

const SECTIONS: SidebarSection[] = [
  { id: 'places', label: 'Places', items: [{ id: 'inbox', label: 'Inbox' }] },
  { id: 'work', label: 'jasper@example.com', asWritten: true, items: [{ id: 'sent', label: 'Sent' }] },
]

const draw = () => render(<Sidebar label="Mailboxes" sections={SECTIONS} value="inbox" onChange={() => {}} />)
const heading = (section: string) => document.querySelector(`[data-section="${section}"] .desk-sidebar-heading`)

describe('a sidebar’s sections', () => {
  it('carry their id, for an app’s own styles', () => {
    draw()
    expect([...document.querySelectorAll('.desk-sidebar-section')].map(section => section.getAttribute('data-section'))).toEqual(['places', 'work'])
  })

  it('mark a heading that reads as written, and only that one', () => {
    draw()
    expect(heading('work')!.hasAttribute('data-as-written')).toBe(true)
    expect(heading('places')!.hasAttribute('data-as-written')).toBe(false)
  })

  it('draw no heading for a section with no label, asWritten or not', () => {
    render(<Sidebar label="Mailboxes" sections={[{ id: 'bare', asWritten: true, items: [{ id: 'inbox', label: 'Inbox' }] }]} value="inbox" onChange={() => {}} />)
    expect(document.querySelector('[data-section="bare"] .desk-sidebar-heading')).toBeNull()
    expect(document.querySelector('[data-as-written]')).toBeNull()
  })
})

describe('a sidebar heading’s case (controls.css)', () => {
  const rules = parse([{ part: 'controls', css: readFileSync('src/css/controls.css', 'utf8') }])
  const decls = (selector: string) => rules.filter(rule => rule.selectors.includes(selector)).map(rule => rule.decls)

  it('is small capitals by default', () => {
    const [heading] = decls('.desk-sidebar-heading')
    expect(heading!.get('text-transform')).toBe('uppercase')
    expect(heading!.get('letter-spacing')).toBe('.08em')
  })

  it('is as written when marked, keeping the caption’s size, weight and colour', () => {
    const marked = decls('.desk-sidebar-heading[data-as-written]')
    expect(marked).toHaveLength(1)
    expect(marked[0]!.get('text-transform')).toBe('none')
    expect(marked[0]!.get('letter-spacing')).toBe('normal')
    for (const kept of ['font-size', 'font-weight', 'color']) expect(marked[0]!.has(kept)).toBe(false)
  })
})
