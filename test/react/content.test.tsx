// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDesk } from '../../src/core/index.js'
import { AboutContent, Content, DeskProvider, SettingsContent, Thread } from '../../src/react/index.js'
import type { DeskApp } from '../../src/react/index.js'

afterEach(cleanup)

const UNITS = { id: 'units', title: 'Units', content: <p>Kilometres</p> }
const REMINDERS = { id: 'reminders', title: 'Reminders', content: <p>Warn me</p> }
const APP: DeskApp = { name: 'Garage', version: '2.1.0', settings: { appearance: true, sections: [UNITS, REMINDERS] } }

const within = (app: DeskApp, node: React.ReactNode) => render(<DeskProvider desk={createDesk()} app={app}>{node}</DeskProvider>)
/** The column a piece of text sits in. */
const columnOf = (text: string | RegExp) => screen.getByText(text).closest('.desk-content')

describe('Desk’s own pages keep to the content width', () => {
  it('About', () => {
    within(APP, <AboutContent />)
    expect(columnOf('Garage')).not.toBeNull()
    expect(columnOf('Version 2.1.0')).toBe(columnOf('Garage'))
  })

  it('Settings on one page, Appearance among its sections', () => {
    within(APP, <SettingsContent />)
    const column = columnOf('Kilometres')
    expect(column).not.toBeNull()
    expect(columnOf('Warn me')).toBe(column)
    expect(screen.getByRole('heading', { name: 'Appearance' }).closest('.desk-content')).toBe(column)
  })

  it('a section of Settings in the sidebar layout', () => {
    within({ name: 'Garage', settings: { layout: 'sidebar', sections: [UNITS, REMINDERS] } }, <SettingsContent />)
    expect(columnOf('Kilometres')).not.toBeNull()
    // The list beside it runs the height of the window, outside the column.
    expect(screen.getByRole('navigation', { name: 'Settings' }).closest('.desk-content')).toBeNull()
  })

  it('a conversation, whose messages keep to one column', () => {
    // jsdom does not scroll.
    Element.prototype.scrollTo = vi.fn()
    render(<Thread messages={[{ id: '1', from: 'them', body: 'Hello' }, { id: '2', from: 'me', body: 'Hi' }]} />)
    expect(columnOf('Hello')).not.toBeNull()
    expect(columnOf('Hi')).toBe(columnOf('Hello'))
    // The log still scrolls at the window’s edge, not the column’s.
    expect(screen.getByRole('log').classList.contains('desk-content')).toBe(false)
  })
})

describe('Content', () => {
  it('only sets the class, with data-measure for running text', () => {
    render(<><Content>Form</Content><Content measure className="mine">Prose</Content></>)
    expect(screen.getByText('Form').className).toBe('desk-content')
    expect(screen.getByText('Form').hasAttribute('data-measure')).toBe(false)
    expect(screen.getByText('Prose').className).toBe('desk-content mine')
    expect(screen.getByText('Prose').hasAttribute('data-measure')).toBe(true)
  })
})
