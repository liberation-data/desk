import { act } from '@testing-library/react'
import { vi } from 'vitest'

/*
 * The page's animation frames, held until painted() runs them. The shell tells the host of an opening two frames on,
 * once the page has painted it (desk#490), so a test calls painted() where the page would have painted. Each round runs
 * the frames asked for before it: the frames they ask for run in the next round, as two nested frames do. Installed in
 * a beforeEach of the blocks that tell the host, undone by vi.unstubAllGlobals.
 */
export function heldFrames() {
  const held = new Map<number, FrameRequestCallback>()
  let last = 0
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    held.set(++last, callback)
    return last
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void held.delete(id))
  return (rounds = 3) => act(() => {
    for (let round = 0; round < rounds; round++) {
      const due = [...held.values()]
      held.clear()
      for (const frame of due) frame(performance.now())
    }
  })
}
