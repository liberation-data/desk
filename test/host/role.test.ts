import { describe, expect, it, vi } from 'vitest'
import { connectHost, DESK_PROTOCOL, isHostToApp } from '../../src/core/index.js'
import { createMemoryHost } from '../../src/host/index.js'

describe('the role', () => {
  it('is said in answer to the hello an app sends on connecting', () => {
    const host = createMemoryHost()
    const primary = connectHost(host.connect({ id: 'main', origin: 'http://127.0.0.1:1', primary: true }))
    const other = connectHost(host.connect({ id: 'ear', origin: 'http://127.0.0.1:2' }))
    expect(primary.primary()).toBe(true)
    expect(other.primary()).toBe(false)
    expect(host.log.filter(l => (l.message as { kind: string }).kind === 'hello').map(l => l.refusal)).toEqual([null, null])
  })

  it('is said again when the host changes it, and a listener hears it at once and on the change', () => {
    const host = createMemoryHost()
    const app = connectHost(host.connect({ id: 'main', origin: 'http://127.0.0.1:1' }))
    const heard = vi.fn()
    app.onRole(heard)
    expect(heard).toHaveBeenCalledWith(false)
    host.router.register({ id: 'main', origin: 'http://127.0.0.1:1', primary: true })
    expect(heard).toHaveBeenLastCalledWith(true)
    expect(app.primary()).toBe(true)
    // The same role again says nothing new.
    host.router.register({ id: 'main', origin: 'http://127.0.0.1:1', primary: true })
    expect(heard).toHaveBeenCalledTimes(2)
  })

  it('is a message of its own shape', () => {
    expect(isHostToApp({ desk: DESK_PROTOCOL, kind: 'role', primary: true })).toBe(true)
    expect(isHostToApp({ desk: DESK_PROTOCOL, kind: 'role', primary: 'yes' })).toBe(false)
  })
})
