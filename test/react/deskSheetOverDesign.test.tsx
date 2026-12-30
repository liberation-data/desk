// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { useRef, useSyncExternalStore } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { createDesk } from '../../src/core/index.js'
import { ActionSheet, Desktop, DeskProvider, Popover, Sheet } from '../../src/react/index.js'

/*
 * Design check on desk#538: a window's floating panel asked open while a desk-level sheet is already up (from a timer, or
 * a host's event) is drawn in the body above that sheet's scrim. closeUnderSheet takes the sheet up as it opens as
 * "not covering" (the rule kept for an action sheet drawn beside the sheet whose button opened it), so it stays. So does
 * a popover asked open under a desk sheet, or under its own window's sheet.
 */

afterEach(cleanup)

const store = () => {
  let open = false
  const listeners = new Set<() => void>()
  return {
    set(on: boolean) {
      open = on
      listeners.forEach(listener => listener())
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    get: () => open,
  }
}
const deskSheet = store()
const asking = store()
const filtering = store()
const windowSheet = store()
afterEach(() => {
  deskSheet.set(false)
  asking.set(false)
  filtering.set(false)
  windowSheet.set(false)
})

function Window() {
  const open = useSyncExternalStore(asking.subscribe, asking.get)
  const unload = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button ref={unload} type="button">Unload</button>
      <ActionSheet open={open} onDismiss={() => asking.set(false)} anchor={unload} title="Unload" actions={[{ label: 'Unload model', onSelect: () => {} }]} />
      <Popover open={useSyncExternalStore(filtering.subscribe, filtering.get)} onOpenChange={on => filtering.set(on)} label="Filter"
        trigger={props => <button type="button" {...props}>Filter</button>}>
        <button type="button">Clear</button>
      </Popover>
      <Sheet open={useSyncExternalStore(windowSheet.subscribe, windowSheet.get)} onDismiss={() => windowSheet.set(false)} title="Rename">
        <button type="button">Done</button>
      </Sheet>
    </>
  )
}

function DeskSheet() {
  const open = useSyncExternalStore(deskSheet.subscribe, deskSheet.get)
  return (
    <Sheet open={open} onDismiss={() => deskSheet.set(false)} title="Update ready">
      <button type="button">Later</button>
    </Sheet>
  )
}

function mount() {
  const desk = createDesk({ stage: () => ({ width: 1000, height: 700 }) })
  render(
    <DeskProvider desk={desk}>
      <Desktop title={id => id} renderWindow={() => <Window />} />
      <DeskSheet />
    </DeskProvider>,
  )
  act(() => {
    desk.open('rides')
    desk.float('rides', { x: 50, y: 100, width: 400, height: 300 })
  })
}

describe('A window’s panel asked open while a desk-level sheet is already up (desk#538 design check)', () => {
  it('is not left drawn over the desk sheet', async () => {
    mount()
    await act(async () => deskSheet.set(true))
    expect(screen.getByRole('dialog', { name: 'Update ready' })).toBeTruthy()
    await act(async () => asking.set(true))
    expect(screen.queryByRole('menu', { name: 'Unload', hidden: true })).toBeNull()
  })

  it('closes a popover asked open by state while the desk sheet is up', async () => {
    mount()
    await act(async () => deskSheet.set(true))
    await act(async () => filtering.set(true))
    expect(screen.queryByRole('dialog', { name: 'Filter', hidden: true })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Update ready' }).contains(document.activeElement)).toBe(true)
  })

  it('closes a popover asked open by state while its window’s sheet is up', async () => {
    mount()
    await act(async () => windowSheet.set(true))
    expect(screen.getByRole('dialog', { name: 'Rename' })).toBeTruthy()
    await act(async () => filtering.set(true))
    expect(screen.queryByRole('dialog', { name: 'Filter', hidden: true })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Rename' }).contains(document.activeElement)).toBe(true)
  })
})
