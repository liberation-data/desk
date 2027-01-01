// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isTitleCase } from '../../src/core/index.js'
import { App, SURFACES } from '../../examples/garage/app.js'

/*
 * The sample, walked through the way a person would. The library has its own
 * tests; this one exists because a sample can only break when someone clicks —
 * a missing provider blanked the whole app and nothing noticed.
 */

afterEach(cleanup)

beforeEach(() => {
  Element.prototype.scrollTo = vi.fn()
  Element.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  window.location.hash = ''
  localStorage.clear()
})

/*
 * The sample's setup runs real, deliberate pauses — it is showing someone what setting up looks
 * like — and they come to about three seconds before "All set". A wait here is not a measurement of
 * that: it is the point at which a sample that never arrives is declared broken, so it is set well
 * clear of the work rather than just past it. `waitFor` returns the moment the condition holds, so
 * a ceiling this high costs nothing on a machine that is keeping up, and 4s cost a red build on one
 * that was not.
 */
const SETTLE = 10_000

const continueButton = () => screen.getByRole('button', { name: /Continue|Get started|Open the garage|Connect/ })
const dock = () => screen.getByRole('toolbar', { name: 'Garage dock' })

/** Through setup and onto the desktop. */
async function arrive(user: ReturnType<typeof userEvent.setup>) {
  render(<App />)
  await user.click(await screen.findByRole('button', { name: /Get started|Continue/ })) // Welcome
  await vi.waitFor(() => expect(continueButton()).toHaveProperty("disabled", false), { timeout: SETTLE }) // the workshop check
  await user.click(continueButton()) // Workshop
  await user.click(continueButton()) // Rider — prefilled
  await user.click(continueButton()) // Bikes
  await user.click(continueButton()) // Weather: checks the key before moving on
  await vi.waitFor(() => expect(screen.getByRole('heading', { name: 'Where the maps come from' })).toBeTruthy(), { timeout: SETTLE })
  await user.click(continueButton()) // Maps
  await vi.waitFor(() => expect(screen.getByRole('heading', { name: 'All set' })).toBeTruthy(), { timeout: SETTLE })
  await user.click(continueButton()) // Finishing
  await user.click(continueButton()) // Ready → the garage
}

describe('the garage sample', () => {
  it('names every window in title case', () => {
    expect(Object.values(SURFACES).map(s => s.title).filter(title => !isTitleCase(title))).toEqual([])
  })

  it('walks through setup and lands on the desktop, in the window chosen', async () => {
    const user = userEvent.setup()
    await arrive(user)
    expect(dock()).toBeTruthy()
    expect(screen.getByRole('menubar')).toBeTruthy()
    expect(document.querySelector('[data-desk-window="rides"]')?.hasAttribute('data-focused')).toBe(true)
    // Dark until someone chooses, as the garage always opened.
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
  })

  it('resumes setup where it was after a reload, and skips it once finished', async () => {
    const user = userEvent.setup()
    const first = render(<App />)
    await user.click(await screen.findByRole('button', { name: /Get started|Continue/ })) // Welcome
    await vi.waitFor(() => expect(continueButton()).toHaveProperty('disabled', false), { timeout: SETTLE })
    await user.click(continueButton()) // Workshop
    first.unmount()

    const second = render(<App />)
    expect(await screen.findByRole('heading', { name: 'Who is riding?' })).toBeTruthy()
    second.unmount()
    cleanup()
    localStorage.clear()

    await arrive(userEvent.setup())
    cleanup()
    render(<App />)
    expect(await screen.findByRole('menubar')).toBeTruthy()
  })

  it('offers the tour on arrival, and does not start it unasked', async () => {
    const user = userEvent.setup()
    await arrive(user)
    const offer = screen.getByRole('region', { name: 'Tour: What needs doing' })
    expect(within(offer).getByRole('button', { name: 'Show me' })).toBeTruthy()
    await user.click(within(offer).getByRole('button', { name: 'Not now' }))
    expect(screen.queryByRole('region', { name: 'Tour: What needs doing' })).toBeNull()
  })

  it('keeps a weather key the service refuses on its step, and says why', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /Get started|Continue/ })) // Welcome
    await vi.waitFor(() => expect(continueButton()).toHaveProperty('disabled', false), { timeout: SETTLE })
    await user.click(continueButton()) // Workshop
    await user.click(continueButton()) // Rider
    await user.click(continueButton()) // Bikes
    const field = screen.getByLabelText('Service key')
    await user.clear(field)
    await user.type(field, 'not-a-key')
    await user.click(screen.getByRole('button', { name: 'Connect' }))
    expect(screen.getByRole('button', { name: 'Checking the key…' })).toBeTruthy()
    await vi.waitFor(() => expect(screen.getByRole('alert').textContent).toContain('did not accept'), { timeout: SETTLE })
    expect(screen.getByRole('heading', { name: 'Connect a weather service' })).toBeTruthy()
  })

  it('folds the parts sidebar\'s wear section under its heading, with a count said in words, and filters by it', async () => {
    const user = userEvent.setup()
    await arrive(user)
    await user.click(within(dock()).getByRole('button', { name: 'Garage' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Garage' })).getByRole('button', { name: /Parts & Wear/ }))
    const side = await screen.findByRole('navigation', { name: 'Bikes' })
    // Folded at first: the heading is a disclosure button carrying how many parts are due, in words.
    const heading = within(side).getByRole('button', { name: /Wear/ })
    expect(heading.getAttribute('aria-expanded')).toBe('false')
    expect(within(heading).getByRole('img', { name: '4 due' }).textContent).toBe('4')
    await user.click(heading)
    expect(heading.getAttribute('aria-expanded')).toBe('true')
    const main = document.querySelector('.split-main') as HTMLElement
    const shown = () => [...main.querySelectorAll('.wear b')].map(b => b.textContent)
    // A bike still filters by the parts fitted to it.
    await user.click(within(side).getByRole('button', { name: 'Gravel' }))
    expect(shown()).toEqual(['Brake pads (rear)'])
    await user.click(within(side).getByRole('button', { name: 'Due now' }))
    expect(main.textContent).toContain('Chain')
    expect(main.textContent).not.toContain('Cassette')
    const dueNow = shown()
    await user.click(within(side).getByRole('button', { name: 'Due soon' }))
    expect(shown()).toEqual(['Brake pads (rear)', 'Tyres', 'Fork service'])
    // The summary counts what the two filters show, by the meters' own thresholds.
    expect(dueNow.length + shown().length).toBe(4)
    // Folded over the chosen place, the heading holds it, and the page beside it stays.
    await user.click(heading)
    expect(heading.hasAttribute('data-holds-current')).toBe(true)
    expect(shown()).toEqual(['Brake pads (rear)', 'Tyres', 'Fork service'])
    await user.click(heading)
    // The fold is remembered, and outlasts the window.
    expect(Object.keys(localStorage).some(key => key.endsWith('sidebar.garage-parts-wear'))).toBe(true)
    const parts = document.querySelector('[data-desk-window="parts"]') as HTMLElement
    await user.click(within(parts).getByRole('button', { name: 'Close', hidden: true }))
    await vi.waitFor(() => expect(document.querySelector('[data-desk-window="parts"]')).toBeNull())
    await user.click(within(dock()).getByRole('button', { name: 'Garage' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Garage' })).getByRole('button', { name: /Parts & Wear/ }))
    const again = await screen.findByRole('navigation', { name: 'Bikes' })
    expect(within(again).getByRole('button', { name: /Wear/ }).getAttribute('aria-expanded')).toBe('true')
  })

  it('opens every window in the dock without falling over', async () => {
    const user = userEvent.setup()
    await arrive(user)
    for (const name of ['Rides', 'Service', 'Map', 'Chat']) {
      await user.click(within(dock()).getByRole('button', { name }))
      expect(document.querySelector(`[data-desk-window]`)).toBeTruthy()
    }
    // And the rest, through the stacks.
    for (const [stack, item] of [
      ['Garage', 'Bikes'],
      ['Garage', 'Parts & Wear'],
      ['Garage', 'Manual'],
      ['Plan', 'Routes'],
      ['Plan', 'Weather'],
      ['Plan', 'Calendar'],
      ['System', 'Shortcuts'],
      ['System', 'Settings'],
      ['System', 'About'],
    ] as const) {
      await user.click(within(dock()).getByRole('button', { name: stack }))
      await user.click(within(screen.getByRole('dialog', { name: stack })).getByRole('button', { name: new RegExp(item) }))
    }
    expect(screen.getByRole('menubar')).toBeTruthy()
  })

  it('declares itself: About and Settings come from Desk, in its System stack and at the top of the Garage menu, and not in Help', async () => {
    const user = userEvent.setup()
    await arrive(user)
    // Placed in the garage's own stack, so Desk adds no loose ones.
    expect(within(dock()).queryByRole('button', { name: /^About/ })).toBeNull()
    await user.click(within(dock()).getByRole('button', { name: 'System' }))
    const system = within(screen.getByRole('dialog', { name: 'System' })).getAllByRole('button').map(b => b.textContent)
    expect(system.map(text => text?.match(/Shortcuts|Settings|About/)?.[0])).toEqual(['Shortcuts', 'Settings', 'About'])
    await user.keyboard('{Escape}')
    await user.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'Garage' }))
    const items = within(screen.getByRole('menu')).getAllByRole('menuitem').map(i => i.textContent)
    expect(items[0]).toContain('About Garage')
    expect(items[1]).toContain('Settings…')
    expect(items.filter(i => i?.includes('About')).length).toBe(1)
    await user.keyboard('{Escape}')
    await user.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'Help' }))
    const help = within(screen.getByRole('menu')).getAllByRole('menuitem').map(i => i.textContent)
    // On a Mac or Linux (the test's platform) About is in the app menu alone, not in Help.
    expect(help.filter(i => i?.includes('About')).length).toBe(0)
  })

  it('says what is running in About, and copies it without the rider’s name', async () => {
    const user = userEvent.setup()
    await arrive(user)
    await user.click(within(dock()).getByRole('button', { name: 'System' }))
    await user.click(within(screen.getByRole('dialog', { name: 'System' })).getByRole('button', { name: /About/ }))
    const about = document.querySelector('[data-desk-window="about"]') as HTMLElement
    expect(within(about).getByRole('heading', { name: 'Garage' })).toBeTruthy()
    expect(within(about).getByText('Sam Sample')).toBeTruthy()
    const copied = about.querySelector('.desk-about-copied')?.textContent ?? ''
    expect(copied).toContain('Windows open')
    expect(copied).not.toContain('Sam Sample')
  })

  it('opens Settings on a section from a link in the garage', async () => {
    const user = userEvent.setup()
    await arrive(user)
    await user.click(within(dock()).getByRole('button', { name: 'Garage' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Garage' })).getByRole('button', { name: /Parts & Wear/ }))
    await user.click(screen.getByRole('button', { name: 'When to warn…' }))
    const settings = document.querySelector('[data-desk-window="settings"]') as HTMLElement
    expect(within(settings).getByRole('switch', { name: 'Warn me before a part wears out' })).toBeTruthy()
    // The sidebar lists Desk's Appearance first, then the garage's groups.
    expect(within(settings).getByRole('button', { name: /Appearance/ })).toBeTruthy()
  })

  it('lights each part by its wear, and says what the lamp means', async () => {
    const user = userEvent.setup()
    await arrive(user)
    await user.click(within(dock()).getByRole('button', { name: 'Garage' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Garage' })).getByRole('button', { name: /Parts & Wear/ }))
    // The road chain is at 2,860 of 3,000 km.
    const due = await screen.findAllByRole('img', { name: 'Due now' })
    expect(due[0]?.getAttribute('data-color')).toBe('red')
  })

  it('has one switch for its sounds, in Settings, that it remembers', async () => {
    const user = userEvent.setup()
    await arrive(user)
    await user.click(within(dock()).getByRole('button', { name: 'System' }))
    await user.click(within(screen.getByRole('dialog', { name: 'System' })).getByRole('button', { name: /Settings/ }))
    // Desk's Appearance, first in the sidebar, has the switch.
    const sounds = screen.getByRole('switch', { name: /sounds/i })
    expect(sounds.getAttribute('aria-checked')).toBe('true')
    await user.click(sounds)
    expect(sounds.getAttribute('aria-checked')).toBe('false')
    expect(localStorage.getItem('garage.sounds-muted')).toBe('yes')
    // Each can be heard from Reminders, and nowhere else plays one unasked. jsdom has no audio: silent.
    await user.click(screen.getByRole('button', { name: /Reminders/ }))
    for (const name of ['Attention', 'Ready', 'Failed']) expect(screen.getByRole('button', { name })).toBeTruthy()
  })

  it('filters the rides and sends one to the map', async () => {
    const user = userEvent.setup()
    await arrive(user)
    await user.click(within(dock()).getByRole('button', { name: 'Rides' }))
    await user.click(screen.getByRole('radio', { name: 'MTB' }))
    expect(screen.getByText('Lysterfield singletrack')).toBeTruthy()
    expect(screen.queryByText('Dandenongs loop')).toBeNull()
    await user.click(screen.getByRole('radio', { name: 'All' }))
    await user.click(screen.getByText('Dandenongs loop'))
    await user.click(within(dock()).getByRole('button', { name: 'Map' }))
    expect(screen.getAllByText('Dandenongs loop').length).toBeGreaterThan(1)
  })

  it('reads the manual by its outline, a heading at a time', async () => {
    const user = userEvent.setup()
    await arrive(user)
    await user.click(within(dock()).getByRole('button', { name: 'Garage' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Garage' })).getByRole('button', { name: /Manual/ }))
    const outline = screen.getByRole('tree', { name: 'Manual' })
    await user.click(within(outline).getByRole('treeitem', { name: 'Quick links' }))
    expect(screen.getByRole('heading', { name: 'Quick links' })).toBeTruthy()
    expect(screen.getByText(/Single use on eleven and twelve speed/)).toBeTruthy()
    // Nothing is written under Bleeding yet: it is listed, and cannot be opened.
    expect((within(outline).getByRole('treeitem', { name: 'Bleeding' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('marks a service job done, with a way back', async () => {
    const user = userEvent.setup()
    await arrive(user)
    await user.click(within(dock()).getByRole('button', { name: 'Service' }))
    await user.click(screen.getAllByRole('button', { name: 'Mark done' })[0] as HTMLElement)
    const toast = document.querySelector<HTMLElement>('.desk-toast') as HTMLElement
    expect(toast.textContent).toContain('done')
    await user.click(within(toast).getByRole('button', { name: 'Undo' }))
    expect(screen.getAllByRole('button', { name: 'Mark done' }).length).toBeGreaterThan(0)
  })

  it('answers in the chat window', async () => {
    const user = userEvent.setup()
    await arrive(user)
    await user.click(within(dock()).getByRole('button', { name: 'Chat' }))
    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'what needs doing on the chain?{Enter}')
    await vi.waitFor(() => expect(screen.getByText(/road chain is at/)).toBeTruthy(), { timeout: SETTLE })
  })

  it('searches the whole garage from the menu bar', async () => {
    const user = userEvent.setup()
    await arrive(user)
    await user.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'Garage' }))
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /Search/ }))
    await user.type(screen.getByRole('combobox', { name: 'Search' }), 'chain')
    // Results arrive after the typing, not with it: search may be async.
    expect((await screen.findAllByRole('option')).length).toBeGreaterThan(0)
  })

  it('logs a ride from the menu in a sheet of the desk\'s own, then opens Rides', async () => {
    const user = userEvent.setup()
    await arrive(user)
    const rides = () => document.querySelector('[data-desk-window="rides"]')
    const logARide = async () => {
      await user.click(within(screen.getByRole('menubar', { hidden: true })).getByRole('menuitem', { name: 'Ride' }))
      await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /Log a ride/ }))
      return screen.getByRole('dialog', { name: 'Log a ride' })
    }
    // Rides is open on arrival: close it, so opening it is something the sheet did.
    await user.click(within(rides() as HTMLElement).getByRole('button', { name: 'Close', hidden: true }))
    expect(rides()).toBeNull()

    // Cancelled, nothing opens, and what was typed goes.
    let sheet = await logARide()
    await user.type(within(sheet).getByRole('textbox', { name: 'Name' }), 'Abandoned')
    await user.click(within(sheet).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog', { name: 'Log a ride' })).toBeNull()
    expect(rides()).toBeNull()

    sheet = await logARide()
    expect(sheet.closest('[data-desk-window]')).toBeNull()
    expect(within(sheet).getByRole('textbox', { name: 'Name' })).toHaveProperty('value', '')
    expect(within(sheet).getByRole('button', { name: 'Log ride' })).toHaveProperty('disabled', true)
    await user.type(within(sheet).getByRole('textbox', { name: 'Name' }), 'Sunday loop')
    await user.click(within(sheet).getByRole('button', { name: 'Log ride' }))
    expect(screen.queryByRole('dialog', { name: 'Log a ride' })).toBeNull()
    expect(rides()?.hasAttribute('data-focused')).toBe(true)
    expect(rides()?.contains(document.activeElement)).toBe(true)
    // The next ride starts blank.
    expect(within(await logARide()).getByRole('textbox', { name: 'Name' })).toHaveProperty('value', '')
  })

  it('runs setup again from the menu', async () => {
    const user = userEvent.setup()
    await arrive(user)
    await user.click(within(screen.getByRole('menubar')).getByRole('menuitem', { name: 'Garage' }))
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /Run setup again/ }))
    expect(screen.getByRole('heading', { name: 'Welcome to the garage' })).toBeTruthy()
  })
})
