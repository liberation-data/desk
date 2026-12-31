// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Checklist, useTasks } from '../../src/react/index.js'
import type { Task, TaskProgress } from '../../src/react/index.js'

afterEach(cleanup)

/** Work the test finishes by hand. */
function gate() {
  let open!: () => void
  let fail!: (error: Error) => void
  const promise = new Promise<void>((resolve, reject) => {
    open = resolve
    fail = reject
  })
  return { promise, open, fail }
}

function Setup({ tasks }: { readonly tasks: readonly Task[] }) {
  const run = useTasks(tasks)
  return (
    <>
      <button type="button" onClick={run.start}>Start</button>
      <button type="button" onClick={run.restart}>Restart</button>
      <output>{run.done ? 'all done' : run.failed ? 'stopped' : run.running ? 'running' : 'idle'}</output>
      <Checklist items={run.items} onRetry={run.start} label="Setting up" />
    </>
  )
}

const row = (name: string) => screen.getByText(name).closest('li') as HTMLElement
const status = () => screen.getByRole('status').textContent ?? screen.getByText(/all done|stopped|running|idle/).textContent

describe('useTasks and Checklist', () => {
  it('runs tasks one after another, showing which is working', async () => {
    const install = gate()
    const read = gate()
    render(
      <Setup
        tasks={[
          { id: 'install', name: 'Save the profile', run: () => install.promise },
          { id: 'read', name: 'Import the rides', detail: 'Waiting for the profile', run: () => read.promise },
        ]}
      />,
    )
    expect(row('Save the profile').dataset.state).toBe('waiting')
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    expect(row('Save the profile').dataset.state).toBe('working')
    expect(row('Import the rides').dataset.state).toBe('waiting')
    await act(async () => install.open())
    expect(row('Save the profile').dataset.state).toBe('done')
    expect(row('Import the rides').dataset.state).toBe('working')
    expect(screen.getByRole('progressbar', { name: 'Setting up' }).getAttribute('aria-valuenow')).toBe('1')
    await act(async () => read.open())
    expect(screen.getByText('all done')).toBeTruthy()
  })

  it('lets a task say how it is getting on', async () => {
    const finish = gate()
    render(
      <Setup
        tasks={[
          {
            id: 'import',
            name: 'Import rides',
            run: async report => {
              report('12 of 24')
              await finish.promise
              report('24 of 24')
            },
          },
        ]}
      />,
    )
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start' })))
    expect(within(row('Import rides')).getByText('12 of 24')).toBeTruthy()
    await act(async () => finish.open())
    expect(within(row('Import rides')).getByText('24 of 24')).toBeTruthy()
  })

  it('stops at a failure, says why, and retries from the task that failed', async () => {
    let installs = 0
    let reads = 0
    render(
      <Setup
        tasks={[
          { id: 'install', name: 'Save the profile', run: () => void (installs += 1) },
          {
            id: 'read',
            name: 'Import the rides',
            run: () => {
              reads += 1
              if (reads === 1) throw new Error('The ride log could not be opened. Check it still exists.')
            },
          },
          { id: 'watch', name: 'Watch for new ones', run: () => {} },
        ]}
      />,
    )
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start' })))
    expect(row('Import the rides').dataset.state).toBe('failed')
    expect(within(row('Import the rides')).getByRole('alert').textContent).toContain('could not be opened')
    expect(row('Watch for new ones').dataset.state).toBe('waiting')
    expect(screen.getByText('stopped')).toBeTruthy()

    await act(async () => fireEvent.click(within(row('Import the rides')).getByRole('button', { name: 'Try again' })))
    expect(screen.getByText('all done')).toBeTruthy()
    expect(installs).toBe(1)
    expect(reads).toBe(2)
  })

  it('runs everything again on restart', async () => {
    let installs = 0
    render(<Setup tasks={[{ id: 'install', name: 'Save the profile', run: () => void (installs += 1) }]} />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start' })))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Restart' })))
    expect(installs).toBe(2)
    expect(status()).toBe('all done')
  })
})

describe('a failure that trying again would not fix', () => {
  const failed = (extra: Partial<TaskProgress> = {}): TaskProgress[] => [
    { id: 'find', name: 'Find the drive', state: 'done' },
    {
      id: 'copy',
      name: 'Copy the rides',
      state: 'failed',
      error: 'The backup drive is read-only. Unlock it, then start again.',
      ...extra,
    },
  ]

  it('shows the message and no Try again when the row says retry: false', () => {
    render(<Checklist items={failed({ retry: false })} onRetry={() => {}} label="Restarting" />)
    const start = row('Copy the rides')
    expect(start.dataset.state).toBe('failed')
    expect(within(start).getByRole('alert').textContent).toContain('Unlock it')
    expect(within(start).queryByRole('button')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('still offers Try again on a failed row that does not say so, or says retry: true', () => {
    const { rerender } = render(<Checklist items={failed()} onRetry={() => {}} />)
    expect(within(row('Copy the rides')).getByRole('button', { name: 'Try again' })).toBeTruthy()
    rerender(<Checklist items={failed({ retry: true })} onRetry={() => {}} />)
    expect(within(row('Copy the rides')).getByRole('button', { name: 'Try again' })).toBeTruthy()
  })

  it('follows retry as it changes on a row already failed, and drops Try again once it runs again', () => {
    const { rerender } = render(<Checklist items={failed()} onRetry={() => {}} />)
    rerender(<Checklist items={failed({ retry: false })} onRetry={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    expect(within(row('Copy the rides')).getByRole('alert').textContent).toContain('Unlock it')
    rerender(<Checklist items={failed({ retry: true })} onRetry={() => {}} />)
    expect(within(row('Copy the rides')).getByRole('button', { name: 'Try again' })).toBeTruthy()
    rerender(<Checklist items={failed({ state: 'working' })} onRetry={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('offers no Try again without onRetry, whatever retry says', () => {
    const { rerender } = render(<Checklist items={failed({ retry: true })} />)
    expect(screen.queryByRole('button')).toBeNull()
    rerender(<Checklist items={failed()} />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(within(row('Copy the rides')).getByRole('alert')).toBeTruthy()
  })

  it('announces the failure as it arrives and leaves focus where it was', () => {
    function Restart({ items }: { readonly items: readonly TaskProgress[] }) {
      return (
        <>
          <button type="button">Back up</button>
          <Checklist items={items} onRetry={() => {}} />
        </>
      )
    }
    const working: TaskProgress[] = [{ id: 'copy', name: 'Copy the rides', state: 'working' }]
    const { rerender } = render(<Restart items={working} />)
    const restart = screen.getByRole('button', { name: 'Back up' })
    restart.focus()
    expect(screen.queryByRole('alert')).toBeNull()
    rerender(<Restart items={failed({ retry: false }).slice(1)} />)
    // The message arrives in an alert, so a screen reader reads it out without focus moving to it.
    expect(screen.getByRole('alert').textContent).toContain('read-only')
    expect(document.activeElement).toBe(restart)
  })

  it('passes a task’s retry: false through useTasks to its row', async () => {
    let seen: readonly TaskProgress[] = []
    function Run() {
      const run = useTasks([
        {
          id: 'copy',
          name: 'Copy the rides',
          retry: false,
          run: () => {
            throw new Error('The backup drive is read-only. Unlock it, then start again.')
          },
        },
      ])
      seen = run.items
      return (
        <>
          <button type="button" onClick={run.start}>Start</button>
          <Checklist items={run.items} onRetry={run.start} />
        </>
      )
    }
    render(<Run />)
    expect(seen[0]?.retry).toBe(false)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start' })))
    expect(row('Copy the rides').dataset.state).toBe('failed')
    expect(within(row('Copy the rides')).getByRole('alert').textContent).toContain('Unlock it')
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('leaves retry off a task’s row when the task does not set it', () => {
    let seen: readonly TaskProgress[] = []
    function Run() {
      seen = useTasks([{ id: 'copy', name: 'Copy the rides', run: () => {} }]).items
      return null
    }
    render(<Run />)
    expect(seen[0]).not.toHaveProperty('retry')
  })

  it('honours retry: false on the error a task throws, for that failure only', async () => {
    const failures: unknown[] = [Object.assign(new Error('The backup drive is read-only. Unlock it, then start again.'), { retry: false }), new Error('The network dropped.')]
    render(
      <Setup
        tasks={[
          {
            id: 'copy',
            name: 'Copy the rides',
            run: () => {
              throw failures.shift()
            },
          },
        ]}
      />,
    )
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start' })))
    expect(row('Copy the rides').dataset.state).toBe('failed')
    expect(within(row('Copy the rides')).getByRole('alert').textContent).toBe('The backup drive is read-only. Unlock it, then start again.')
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    // Started again, by whatever the message told the person to do; this failure can be retried.
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start' })))
    expect(within(row('Copy the rides')).getByRole('alert').textContent).toBe('The network dropped.')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })

  it('offers Try again again when the run after Try again fails retryably', async () => {
    const failures: unknown[] = [new Error('The network dropped.'), new Error('The network dropped again.')]
    render(
      <Setup
        tasks={[
          {
            id: 'copy',
            name: 'Copy the rides',
            run: () => {
              throw failures.shift()
            },
          },
        ]}
      />,
    )
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start' })))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Try again' })))
    expect(within(row('Copy the rides')).getByRole('alert').textContent).toBe('The network dropped again.')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })

  it('clears a thrown retry: false once the task runs again', async () => {
    let seen: readonly TaskProgress[] = []
    const failures: unknown[] = [Object.assign(new Error('The backup drive is read-only. Unlock it, then start again.'), { retry: false }), new Error('The network dropped.')]
    function Run() {
      const run = useTasks([
        {
          id: 'copy',
          name: 'Copy the rides',
          run: () => {
            throw failures.shift()
          },
        },
      ])
      seen = run.items
      return <button type="button" onClick={run.start}>Start</button>
    }
    render(<Run />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start' })))
    expect(seen[0]?.retry).toBe(false)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start' })))
    expect(seen[0]?.state).toBe('failed')
    expect(seen[0]).not.toHaveProperty('retry')
  })

  it('still offers Try again when a task throws something other than an Error, or null', async () => {
    for (const thrown of ['The drive went away.', null, undefined, 42, { retry: 'no' }]) {
      const { unmount } = render(
        <Setup
          tasks={[
            {
              id: 'copy',
              name: 'Copy the rides',
              run: () => {
                throw thrown
              },
            },
          ]}
        />,
      )
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start' })))
      expect(row('Copy the rides').dataset.state).toBe('failed')
      expect(within(row('Copy the rides')).getByRole('alert').textContent).toBe(String(thrown))
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
      unmount()
    }
  })

  it('ignores a thrown retry: false from a run a restart replaced', async () => {
    const gates = [gate(), gate()]
    const runs = [...gates]
    render(<Setup tasks={[{ id: 'copy', name: 'Copy the rides', run: () => runs.shift()?.promise }]} />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start' })))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Restart' })))
    await act(async () => gates[0]?.fail(Object.assign(new Error('The backup drive is read-only.'), { retry: false })))
    expect(row('Copy the rides').dataset.state).toBe('working')
    await act(async () => gates[1]?.fail(new Error('The network dropped.')))
    expect(within(row('Copy the rides')).getByRole('alert').textContent).toBe('The network dropped.')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })

  it('keeps a task’s retry: false over a thrown retry: true', async () => {
    let seen: readonly TaskProgress[] = []
    function Run() {
      const run = useTasks([
        {
          id: 'copy',
          name: 'Copy the rides',
          retry: false,
          run: () => {
            throw Object.assign(new Error('The backup drive is read-only. Unlock it, then start again.'), { retry: true })
          },
        },
      ])
      seen = run.items
      return (
        <>
          <button type="button" onClick={run.start}>Start</button>
          <Checklist items={run.items} onRetry={run.start} />
        </>
      )
    }
    render(<Run />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start' })))
    expect(seen[0]?.retry).toBe(false)
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })
})
