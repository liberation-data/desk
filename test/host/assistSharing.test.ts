// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { connectHost, registerAssistField } from '../../src/core/index.js'
import { ASSIST_SHARING_OFF, createMemoryHost } from '../../src/host/index.js'
import type { AssistFieldsAnswer, AssistSharing, HostAssistField, MemoryHost } from '../../src/host/index.js'
import { laidOut } from '../laidOut.js'

/*
 * The person decides whether an app's fields share what they hold with the host's assistant (desk#370): the app
 * marks what could share (data-assist-value), and the router passes a value on only where the person's policy for
 * that app lets it. Off by default.
 */

laidOut()
const closing: (() => void)[] = []
afterEach(() => {
  for (const close of closing.splice(0)) close()
  document.body.innerHTML = ''
})

const PAGE = `
<label>Filter <input type="search" id="filter" data-assist-value value="road"></label>
<label>Sort <select id="sort" data-assist-value><option value="new">Newest</option><option value="old" selected>Oldest</option></select></label>
<label for="rider">Rider name</label><input id="rider" value="Ada">
<label>Password <input type="password" data-assist-value value="hunter2"></label>
<label>Card <input autocomplete="cc-number" data-assist-value value="4111111111111111"></label>
<label>Code <input autocomplete="one-time-code" data-assist-value value="123456"></label>
<input type="hidden" data-assist-value value="secret">
<div data-assist="off"><label>Notes <input data-assist-value value="private notes"></label></div>`

function app(): MemoryHost {
  document.body.innerHTML = PAGE
  const host = createMemoryHost()
  closing.push(() => client.close())
  const client = connectHost(host.connect({ id: 'garage', origin: 'http://127.0.0.1:5190' }))
  return host
}

const listed = (answer: AssistFieldsAnswer): readonly HostAssistField[] => {
  if (!answer.ok) throw new Error(answer.reason)
  return answer.fields
}
const byName = (fields: readonly HostAssistField[]) => Object.fromEntries(fields.map(f => [f.name, { offers: f.offers, value: f.value }]))

describe('sharing field values with the host’s assistant', () => {
  it('shares nothing by default, and says which fields could', async () => {
    const host = app()
    expect(host.router.assist.sharing('garage')).toEqual(ASSIST_SHARING_OFF)
    expect(byName(listed(await host.router.assist.fields('garage')))).toEqual({
      Filter: { offers: true, value: undefined },
      Sort: { offers: true, value: undefined },
      'Rider name': { offers: undefined, value: undefined },
    })
  })

  it('shares what the app marks once the person turns it on, and never the excluded fields', async () => {
    const host = app()
    host.router.assist.setSharing('garage', { values: 'on' })
    const fields = listed(await host.router.assist.fields('garage'))
    expect(byName(fields)).toEqual({
      Filter: { offers: true, value: 'road' },
      Sort: { offers: true, value: 'old' },
      'Rider name': { offers: undefined, value: undefined },
    })
    expect(fields.map(f => f.name), 'a password, card, code, hidden or off field is never listed').toEqual(['Filter', 'Sort', 'Rider name'])
  })

  it('shares only the named fields when the person picks them', async () => {
    const host = app()
    host.router.assist.setSharing('garage', { values: 'on', only: { fields: ['Sort'] } })
    expect(byName(listed(await host.router.assist.fields('garage')))).toMatchObject({ Filter: { offers: true, value: undefined }, Sort: { offers: true, value: 'old' } })
  })

  it('stops sharing when turned off again, and keeps the choice across a new registration', async () => {
    const host = app()
    host.router.assist.setSharing('garage', { values: 'on' })
    host.router.assist.setSharing('garage', { values: 'off' })
    expect(byName(listed(await host.router.assist.fields('garage'))).Filter).toEqual({ offers: true, value: undefined })
    host.router.assist.setSharing('garage', { values: 'on' })
    host.router.unregister('garage')
    expect(host.router.assist.sharing('garage')).toEqual({ values: 'on' })
  })

  it('keeps one app’s choice to itself', async () => {
    const host = app()
    host.router.assist.setSharing('other', { values: 'on' })
    expect(byName(listed(await host.router.assist.fields('garage'))).Filter?.value).toBeUndefined()
  })

  it('takes a policy that is not one as off', () => {
    const host = app()
    for (const bad of [null, { values: 'yes' }, { values: 'on', only: 'Filter' }, { values: 'on', only: ['Filter'] }, { values: 'on', only: { fields: 'Filter' } }, { values: 'on', only: { queries: 'search' } }, 'on'] as unknown as AssistSharing[]) {
      host.router.assist.setSharing('garage', { values: 'on' })
      host.router.assist.setSharing('garage', bad)
      expect(host.router.assist.sharing('garage'), JSON.stringify(bad)).toEqual(ASSIST_SHARING_OFF)
    }
    host.router.assist.setSharing('garage', { values: 'on', only: { fields: ['Sort', 3], queries: [null, 'search'] } } as unknown as AssistSharing)
    expect(host.router.assist.sharing('garage')).toEqual({ values: 'on', only: { fields: ['Sort'], queries: ['search'] } })
  })

  it('tells the app’s watchers when the choice changes', () => {
    const host = app()
    let heard = 0
    closing.push(host.router.assist.watch('garage', () => heard++))
    host.router.assist.setSharing('garage', { values: 'on' })
    expect(heard).toBe(1)
  })

  it('does not let a later change to the policy object change the choice', async () => {
    const host = app()
    const fields = ['Sort']
    const only = { fields }
    host.router.assist.setSharing('garage', { values: 'on', only })
    fields.push('Filter')
    ;(only as { fields: string[] }).fields = ['Filter']
    expect(byName(listed(await host.router.assist.fields('garage'))).Filter?.value).toBeUndefined()
  })

  it('holds a checkbox and a registered field to the choice too, a false value included', async () => {
    const host = app()
    document.body.insertAdjacentHTML('beforeend', '<label><input type="checkbox" id="guards" data-assist-value> Mudguards</label><div id="dial"></div>')
    const element = document.getElementById('dial')!
    closing.push(registerAssistField({ name: 'Gear', kind: 'number', element, get: () => 7, shareValue: true, set: () => {} }))
    expect(byName(listed(await host.router.assist.fields('garage')))).toMatchObject({ Mudguards: { offers: true, value: undefined }, Gear: { offers: true, value: undefined } })
    host.router.assist.setSharing('garage', { values: 'on' })
    expect(byName(listed(await host.router.assist.fields('garage')))).toMatchObject({ Mudguards: { offers: true, value: false }, Gear: { offers: true, value: 7 } })
  })

  it('says a marked field offers while it holds nothing, so the person sees it and nothing about it leaks', async () => {
    const host = app()
    document.body.insertAdjacentHTML(
      'beforeend',
      '<label>Wheels <input type="number" data-assist-value></label><fieldset data-assist-value><legend>Size</legend><label><input type="radio" name="size" value="s"> Small</label><label><input type="radio" name="size" value="l"> Large</label></fieldset><div id="dial"></div>',
    )
    closing.push(registerAssistField({ name: 'Gear', kind: 'number', element: document.getElementById('dial')!, shareValue: true, set: () => {} }))
    const empty = { offers: true, value: undefined }
    expect(byName(listed(await host.router.assist.fields('garage')))).toMatchObject({ Wheels: empty, Size: empty, Gear: empty })
    host.router.assist.setSharing('garage', { values: 'on' })
    expect(byName(listed(await host.router.assist.fields('garage')))).toMatchObject({ Wheels: empty, Size: empty, Gear: empty })
  })

  it('applies a choice made before the app registers', async () => {
    document.body.innerHTML = PAGE
    const host = createMemoryHost()
    host.router.assist.setSharing('garage', { values: 'on', only: { fields: ['Filter'] } })
    const client = connectHost(host.connect({ id: 'garage', origin: 'http://127.0.0.1:5190' }))
    closing.push(() => client.close())
    expect(byName(listed(await host.router.assist.fields('garage')))).toMatchObject({ Filter: { offers: true, value: 'road' }, Sort: { offers: true, value: undefined } })
  })

  it('shares nothing with an empty only, nor with only a list of queries', async () => {
    const host = app()
    for (const only of [{}, { fields: [] }, { queries: ['search'] }]) {
      host.router.assist.setSharing('garage', { values: 'on', only })
      expect(byName(listed(await host.router.assist.fields('garage'))), JSON.stringify(only)).toMatchObject({ Filter: { offers: true, value: undefined }, Sort: { offers: true, value: undefined } })
    }
  })

  it('answers by the choice as it stands when the answer comes, so turning it off mid-ask withholds', async () => {
    const host = app()
    host.router.assist.setSharing('garage', { values: 'on' })
    const asked = host.router.assist.fields('garage')
    host.router.assist.setSharing('garage', { values: 'off' })
    expect(byName(listed(await asked)).Filter).toEqual({ offers: true, value: undefined })
  })

  it('takes a frozen policy, and gives back one that a host can’t change', async () => {
    const host = app()
    host.router.assist.setSharing('garage', Object.freeze({ values: 'on', only: Object.freeze({ fields: Object.freeze(['Sort']) }) }))
    const kept = host.router.assist.sharing('garage')
    expect(kept).toEqual({ values: 'on', only: { fields: ['Sort'] } })
    expect(Object.isFrozen(kept) && Object.isFrozen(kept.only) && Object.isFrozen(kept.only?.fields)).toBe(true)
    const fields = listed(await host.router.assist.fields('garage'))
    expect(Object.isFrozen(ASSIST_SHARING_OFF)).toBe(true)
    // Changing one answer changes neither the choice nor the next answer.
    ;(fields.find(f => f.name === 'Filter') as { value?: unknown }).value = 'leaked'
    expect(byName(listed(await host.router.assist.fields('garage'))).Filter?.value).toBeUndefined()
  })

  it('sets the policy and tells every other watcher when one watcher throws', () => {
    const host = app()
    let heard = 0
    closing.push(host.router.assist.watch('garage', () => { throw new Error('watcher broke') }))
    closing.push(host.router.assist.watch('garage', () => heard++))
    expect(() => host.router.assist.setSharing('garage', { values: 'on' })).not.toThrow()
    expect(host.router.assist.sharing('garage')).toEqual({ values: 'on' })
    expect(heard).toBe(1)
  })
})
