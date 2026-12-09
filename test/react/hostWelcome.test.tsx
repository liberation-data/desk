// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHost } from '../../src/host/index.js'
import { DeskProvider, useHostWelcome } from '../../src/react/index.js'

afterEach(cleanup)

function Shown() {
  const hosted = useHostWelcome()
  return <p data-testid="w">{hosted ? `${hosted.welcome.title ?? ''}|${hosted.welcome.body}` : 'own'}</p>
}

describe('useHostWelcome', () => {
  it('gives the host\'s welcome once connected, null outside a host, and runs a command action', async () => {
    const welcomeAction = vi.fn()
    const host = createMemoryHost({ welcomeAction })
    const bridge = host.connect({ id: 'graph', origin: 'http://127.0.0.1:1', welcome: { title: 'World graph', body: 'Read-only.', action: { label: 'Go', command: 'go' } } })
    let run: (() => void) | undefined
    function Runner() {
      run = useHostWelcome()?.run
      return null
    }
    const { getByTestId } = render(<DeskProvider host={bridge}><Shown /><Runner /></DeskProvider>)
    await act(async () => {})
    expect(getByTestId('w').textContent).toBe('World graph|Read-only.')
    run?.()
    expect(welcomeAction).toHaveBeenCalledWith('graph', 'go')
    // The host takes it back: the app shows its own again.
    await act(async () => host.router.register({ id: 'graph', origin: 'http://127.0.0.1:1' }))
    expect(getByTestId('w').textContent).toBe('own')
    cleanup()
    const alone = render(<DeskProvider><Shown /></DeskProvider>)
    expect(alone.getByTestId('w').textContent).toBe('own')
  })
})
