// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDesk } from '../../src/core/index.js'
import { Button, Desktop, DeskProvider, Popover, Sheet, TextField } from '../../src/react/index.js'
import type { SheetProps } from '../../src/react/index.js'
import { inMedia, PARTS, parse, winner } from '../stylesheet.js'

/*
 * A bottom sheet (desk#612): `<Sheet placement="bottom">`, the confirm a phone raises from the foot of its window, a
 * title over a sentence and one prominent button. It is a Sheet in all but where it stands: the same dialog, focus,
 * Escape and Return, with a press on its scrim dismissing it too. Without `placement` a Sheet is as it was, to the byte.
 *
 * jsdom lays nothing out, so where it stands and how it moves are read from the stylesheet, as the cascade gives them.
 */

const rules = parse(PARTS.map(part => ({ part, css: readFileSync(`src/css/${part}.css`, 'utf8') })))
const plain = rules.filter(rule => !rule.at.length)
const REDUCED = 'prefers-reduced-motion: reduce'
const FORCED = 'forced-colors: active'
const value = (element: Element, name: string) => winner(plain, element, name)?.decls.get(name)

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

type Extra = Partial<Pick<SheetProps, 'placement'>>

/** A window whose button opens the sheet: a title, a sentence, Cancel and one default button. */
function Confirm({ onDismiss = () => {}, placement, level = 'window' }: Extra & { readonly onDismiss?: () => void; readonly level?: 'window' | 'desk' }) {
  const [open, setOpen] = useState(false)
  const sheet = (
    <Sheet open={open} {...(placement ? { placement } : {})} title="Send the invoice?" description="Alex gets it by email at once."
      onDismiss={() => (onDismiss(), setOpen(false))}
      actions={<><Button onClick={() => setOpen(false)}>Cancel</Button><Button intent="default">Send</Button></>} />
  )
  const opener = <button type="button" onClick={() => setOpen(true)}>Send…</button>
  if (level === 'desk') return <>{opener}{sheet}</>
  return (
    <Desktop title={id => id} renderWindow={() => <>{opener}{sheet}</>} />
  )
}

function draw(props: Extra & { readonly onDismiss?: () => void; readonly level?: 'window' | 'desk' } = {}) {
  const desk = createDesk()
  desk.open('invoices')
  render(<DeskProvider desk={desk}><Confirm {...props} /></DeskProvider>)
  const opener = screen.getByRole('button', { name: 'Send…' })
  act(() => opener.focus())
  fireEvent.click(opener)
  const sheet = screen.getByRole('dialog', { name: 'Send the invoice?' })
  return { opener, sheet, scrim: sheet.parentElement! }
}

describe('Sheet placement="bottom" (desk#612)', () => {
  it('is the same modal dialog, in its own window, and says where it stands', () => {
    const { sheet, scrim } = draw({ placement: 'bottom' })
    expect(sheet.getAttribute('aria-modal')).toBe('true')
    expect(sheet.closest('[data-desk-window="invoices"]')).toBeTruthy()
    expect(scrim.dataset.level).toBe('window')
    expect(scrim.dataset.placement).toBe('bottom')
    expect(sheet.dataset.placement).toBe('bottom')
  })

  it('stands at the foot of its window, centred across it, as wide as a sheet and no wider, reaching its sides and foot', () => {
    const { sheet, scrim } = draw({ placement: 'bottom' })
    expect(value(scrim, 'place-items')).toBe('end center')
    // No room kept below it or beside it: on a phone it is the window's whole width, its foot on the window's.
    expect(value(scrim, 'padding-inline')).toBe('0')
    expect(value(scrim, 'padding-block-end')).toBe('0')
    // Room above it, as a centred sheet keeps, so a tall one stops short of the window's top.
    expect(value(scrim, 'padding-block-start')).toBe('var(--desk-space-4)')
    // A centred sheet's width: the window's on a phone, --desk-sheet-width (440px) at most on a wide one.
    expect(value(sheet, 'width')).toBe('min(var(--desk-sheet-width), 100%)')
  })

  it('rounds its top corners with the radius an action sheet has, and squares the two on the window\'s foot', () => {
    const { sheet } = draw({ placement: 'bottom' })
    expect(value(sheet, 'border-start-start-radius')).toBe('var(--desk-radius)')
    expect(value(sheet, 'border-start-end-radius')).toBe('var(--desk-radius)')
    expect(value(sheet, 'border-end-start-radius')).toBe('0')
    expect(value(sheet, 'border-end-end-radius')).toBe('0')
    // --desk-radius is the 12px an action sheet's corners are.
    const actionSheet = plain.find(rule => rule.selectors.includes('.desk-action-sheet'))!
    const root = plain.find(rule => rule.decls.has('--desk-radius'))!
    expect(actionSheet.decls.get('border-radius')).toBe(root.decls.get('--desk-radius'))
  })

  it('keeps an edge that shows under a forced palette: its border, on top and at its sides', () => {
    const { sheet } = draw({ placement: 'bottom' })
    // A forced palette takes the shadow, and draws a border in its own colour: the border is the edge.
    expect(value(sheet, 'border')).toBe('1px solid var(--desk-rule)')
    const forced = rules.filter(rule => inMedia(rule, FORCED) && rule.selectors.some(s => sheet.matches(s)))
    const gone = forced.filter(rule => [...rule.decls].some(([name, v]) => name.startsWith('border') && !name.includes('radius') && /none|\b0\b|transparent/.test(v)))
    expect(gone).toEqual([])
    const zeroed = plain.filter(rule => rule.selectors.some(s => sheet.matches(s)) && [...rule.decls].some(([name, v]) =>
      /^border(-block-start|-inline|-inline-start|-inline-end|-top|-left|-right)?(-width)?$/.test(name) && /^(0|none)/.test(v)))
    expect(zeroed).toEqual([])
  })

  it('rises from the foot over the time things appear in, on Desk\'s curve', () => {
    const { sheet } = draw({ placement: 'bottom' })
    const [name, ...timing] = value(sheet, 'animation')!.split(' ')
    expect(timing).toEqual(['var(--desk-duration-appear)', 'var(--desk-ease)'])
    const from = rules.find(rule => rule.at.includes(`@keyframes ${name}`) && rule.selectors.includes('from'))
    expect(from?.decls.get('transform')).toBe('translateY(100%)')
  })

  it('only fades, in 120 ms or less, with less motion asked for', () => {
    const { sheet } = draw({ placement: 'bottom' })
    const reduced = rules.filter(rule => inMedia(rule, REDUCED))
    const still = winner(reduced, sheet, 'animation')?.decls.get('animation')
    const [name, ...rest] = still!.split(' ')
    expect(rest).toEqual(['var(--desk-ease)'])
    // Held at the cap, in a longhand after the shorthand, as the other fades kept under reduced motion are.
    expect(winner(reduced, sheet, 'animation-duration')?.decls.get('animation-duration')).toBe('min(var(--desk-duration-feedback), 120ms)')
    const frames = rules.filter(rule => rule.at.includes(`@keyframes ${name}`))
    expect(frames.length).toBeGreaterThan(0)
    for (const frame of frames) expect([...frame.decls.keys()]).toEqual(['opacity'])
  })

  it('dismisses on a press on its scrim, not on one in the sheet or one that only starts or ends on the scrim', () => {
    const onDismiss = vi.fn()
    const { sheet, scrim } = draw({ placement: 'bottom', onDismiss })
    fireEvent.pointerDown(sheet)
    fireEvent.click(sheet)
    // A press that starts in the sheet (selecting its text) and is let go over the scrim clicks the scrim.
    fireEvent.pointerDown(sheet)
    fireEvent.click(scrim)
    expect(onDismiss).not.toHaveBeenCalled()
    // Nor one that starts on the scrim and is let go in the sheet: a browser clicks what holds both ends, the scrim.
    fireEvent.pointerDown(scrim)
    fireEvent.pointerUp(sheet)
    fireEvent.click(scrim)
    expect(onDismiss).not.toHaveBeenCalled()
    fireEvent.pointerDown(scrim)
    fireEvent.pointerUp(scrim)
    fireEvent.click(scrim)
    expect(onDismiss).toHaveBeenCalledOnce()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('stops listening for presses as it closes, and as it unmounts', () => {
    const added = vi.spyOn(document, 'addEventListener')
    const removed = vi.spyOn(document, 'removeEventListener')
    const listening = () => {
      const gone = new Set(removed.mock.calls.filter(([type]) => type === 'pointerdown').map(([, listener]) => listener))
      return added.mock.calls.filter(([type, listener]) => type === 'pointerdown' && !gone.has(listener)).length
    }
    const desk = createDesk()
    const sheet = (open: boolean) => (
      <DeskProvider desk={desk}><Sheet open={open} placement="bottom" onDismiss={() => {}} title="Send?" /></DeskProvider>
    )
    const { rerender, unmount } = render(sheet(false))
    const before = listening()
    rerender(sheet(true))
    expect(listening()).toBe(before + 1)
    rerender(sheet(false))
    expect(listening()).toBe(before)
    rerender(sheet(true))
    unmount()
    expect(listening()).toBeLessThanOrEqual(before)
  })

  it('with a popover of its own up, a press on its scrim closes only the popover, as Escape would', () => {
    const onDismiss = vi.fn()
    const desk = createDesk()
    desk.open('invoices')
    function WithPopover() {
      const [open, setOpen] = useState(true)
      return (
        <Sheet open placement="bottom" onDismiss={onDismiss} title="Send the invoice?">
          <Popover open={open} onOpenChange={setOpen} label="Copies" trigger={props => <button type="button" {...props}>Copies</button>}>
            <p>Two</p>
          </Popover>
        </Sheet>
      )
    }
    render(<DeskProvider desk={desk}><Desktop title={id => id} renderWindow={() => <WithPopover />} /></DeskProvider>)
    const scrim = screen.getByRole('dialog', { name: 'Send the invoice?' }).parentElement!
    expect(screen.getByRole('dialog', { name: 'Copies' })).toBeTruthy()
    // The popover hears the press first and closes before the click lands: as a browser runs what it queued between the
    // two, so the sheet must know at the press itself that a layer was above it.
    fireEvent.pointerDown(scrim)
    fireEvent.click(scrim)
    expect(screen.queryByRole('dialog', { name: 'Copies' })).toBeNull()
    expect(onDismiss).not.toHaveBeenCalled()
    fireEvent.pointerDown(scrim)
    fireEvent.click(scrim)
    expect(onDismiss).toHaveBeenCalledOnce()
  })

  it('dismisses on Escape, as a sheet does', () => {
    const onDismiss = vi.fn()
    draw({ placement: 'bottom', onDismiss })
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
    expect(onDismiss).toHaveBeenCalledOnce()
  })

  it('takes the focus, keeps it round its buttons, and gives it back to what opened it', async () => {
    const user = userEvent.setup()
    const { opener } = draw({ placement: 'bottom' })
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    const send = screen.getByRole('button', { name: 'Send' })
    expect(document.activeElement).toBe(cancel)
    await user.tab()
    expect(document.activeElement).toBe(send)
    await user.tab()
    expect(document.activeElement).toBe(cancel)
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(send)
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })
    expect(document.activeElement).toBe(opener)
  })

  it('presses its default button on Return, as a sheet does', () => {
    const desk = createDesk()
    desk.open('invoices')
    const send = vi.fn()
    render(
      <DeskProvider desk={desk}>
        <Desktop title={id => id} renderWindow={() => (
          <Sheet open placement="bottom" onDismiss={() => {}} title="Rename" actions={<Button intent="default" onClick={send}>Rename</Button>}>
            <TextField label="Name" defaultValue="March" />
          </Sheet>
        )} />
      </DeskProvider>,
    )
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Name' }), { key: 'Enter' })
    expect(send).toHaveBeenCalledOnce()
  })

  describe('with no window, the desk\'s', () => {
    it('stands at the foot of the page, and dismisses on its scrim and on Escape', () => {
      const onDismiss = vi.fn()
      const { scrim } = draw({ placement: 'bottom', level: 'desk', onDismiss })
      expect(scrim.dataset.level).toBe('desk')
      expect(value(scrim, 'place-items')).toBe('end center')
      fireEvent.pointerDown(scrim)
      fireEvent.click(scrim)
      expect(onDismiss).toHaveBeenCalledOnce()
    })
  })
})

describe('Sheet without placement (desk#612)', () => {
  /** The sheet and its scrim as drawn, the ids React makes aside. */
  const drawn = (placement?: SheetProps['placement']) => {
    const { scrim } = draw(placement ? { placement } : {})
    const html = scrim.outerHTML.replace(/_r_[\da-z]+_|«[^»]*»|:r[\da-z]+:/g, 'ID')
    cleanup()
    return html
  }

  it('is drawn as it always was: the same elements, classes and attributes', () => {
    const before = [
      '<div class="desk-sheet-scrim" data-level="window">',
      '<div role="dialog" aria-modal="true" aria-labelledby="ID-title" tabindex="-1" aria-describedby="ID-description" class="desk-sheet">',
      '<h2 id="ID-title" class="desk-sheet-title">Send the invoice?</h2>',
      '<p id="ID-description" class="desk-sheet-description">Alex gets it by email at once.</p>',
      '<div class="desk-sheet-body"></div>',
      '<div class="desk-sheet-actions">',
      '<button type="button" class="desk-button" data-intent="normal" data-size="regular">Cancel</button>',
      '<button type="button" class="desk-button" data-intent="default" data-size="regular">Send</button>',
      '</div></div></div>',
    ].join('')
    const html = drawn()
    expect(html).toBe(before)
    // Saying the default out loud draws the same.
    expect(drawn('center')).toBe(html)
  })

  it('is centred as it was, does not dismiss on its scrim, and moves as it did', () => {
    const onDismiss = vi.fn()
    const { sheet, scrim } = draw({ onDismiss })
    expect(value(scrim, 'place-items')).toBe('start center')
    expect(value(scrim, 'padding')).toBe('var(--desk-space-4)')
    expect(value(sheet, 'border-radius')).toBe('14px')
    expect(value(sheet, 'animation')).toBe('desk-sheet-in .22s var(--desk-ease)')
    fireEvent.pointerDown(scrim)
    fireEvent.click(scrim)
    expect(onDismiss).not.toHaveBeenCalled()
  })
})
