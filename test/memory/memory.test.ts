import { describe, expect, it } from 'vitest'
import { checkMemoryBudget, measureAppMemory, MemoryUnmeasurable, settledAppMemory, type ProcFiles } from '../../src/memory/index.js'

/*
 * M1: The app's main process and every process under it are measured, grandchildren too (Chromium's zygote's
 *     renderers), each named by its --type; a process that is not the app's is left out.
 * M2: A command name with spaces and parentheses does not move the parent pid; a command line Chromium rewrote
 *     with spaces between its arguments still says its --type, and a child with none is other, not the browser.
 * M3: A process that ends while it is read, or a zombie with an empty rollup, is left out; the main process gone, or
 *     its rollup without Pss (a kernel before 4.14), is MemoryUnmeasurable, never 0 MiB that passes any budget; the
 *     read's error is its cause, so ENOENT and EACCES tell apart.
 * M4: The settled measurement is the median of the samples, waiting between them; of an even count the higher middle
 *     one; at least one sample.
 * M6: Parents read while processes come and go may loop back to the main process: each process is counted once.
 * M5: The verdict holds the total to the budget and says it in one line, by kind.
 */

interface FakeProcess {
  readonly parent: number
  readonly pssKiB?: number
  readonly argv?: readonly string[]
  readonly name?: string
}

/** A /proc of these processes: stat, cmdline and smaps_rollup each, as Linux writes them. */
function fakeProc(processes: Record<number, FakeProcess>, proc = '/proc'): ProcFiles {
  const files = new Map<string, string>()
  for (const [pid, process] of Object.entries(processes)) {
    files.set(`${proc}/${pid}/stat`, `${pid} (${process.name ?? 'electron'}) S ${process.parent} 1 1 0 -1`)
    files.set(`${proc}/${pid}/cmdline`, [...(process.argv ?? ['electron'])].join('\0') + '\0')
    if (process.pssKiB !== undefined) files.set(`${proc}/${pid}/smaps_rollup`, `00400000-7fff [rollup]\nRss:  ${process.pssKiB * 2} kB\nPss:  ${process.pssKiB} kB\n`)
  }
  return {
    readFile: async path => {
      const text = files.get(path)
      if (text === undefined) throw Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' })
      return text
    },
    readdir: async path => {
      if (path !== proc) throw Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' })
      return [...Object.keys(processes), 'self', 'meminfo']
    },
  }
}

const APP: Record<number, FakeProcess> = {
  1: { parent: 0, pssKiB: 4096, argv: ['/sbin/init'] },
  100: { parent: 1, pssKiB: 102400 },
  101: { parent: 100, pssKiB: 20480, argv: ['electron', '--type=zygote'] },
  102: { parent: 101, pssKiB: 51200, argv: ['electron', '--type=renderer', '--lang=en'] },
  103: { parent: 100, pssKiB: 30720, argv: ['electron', '--type=gpu-process'] },
  104: { parent: 100, pssKiB: 10240, argv: ['electron', '--type=utility', '--utility-sub-type=network.mojom.NetworkService'] },
  105: { parent: 100, pssKiB: 1024, argv: ['electron', '--type=broker'] },
  200: { parent: 1, pssKiB: 999_999, argv: ['another-app'] },
}

describe('measureAppMemory', () => {
  it('M1: measures the app and every process under it, by kind, and nothing else', async () => {
    const memory = await measureAppMemory(100, fakeProc(APP))
    expect(memory.processes.map(process => [process.pid, process.kind, process.pssKiB])).toEqual([
      [100, 'browser', 102400],
      [101, 'zygote', 20480],
      [103, 'gpu-process', 30720],
      [104, 'utility', 10240],
      [105, 'other', 1024],
      [102, 'renderer', 51200],
    ])
    expect(memory.totalMiB).toBe((102400 + 20480 + 51200 + 30720 + 10240 + 1024) / 1024)
  })

  it('M1: reads the /proc it is given, one sample or settled', async () => {
    const files = fakeProc(APP, '/host/proc')
    expect((await measureAppMemory(100, files, '/host/proc')).processes).toHaveLength(6)
    expect((await settledAppMemory(100, files, { samples: 1, sleep: async () => {}, proc: '/host/proc' })).processes).toHaveLength(6)
    await expect(measureAppMemory(100, files)).rejects.toBeInstanceOf(MemoryUnmeasurable)
  })

  it('M2: a command name with spaces and parentheses keeps its parent', async () => {
    const memory = await measureAppMemory(100, fakeProc({ 100: { parent: 1, pssKiB: 10 }, 101: { parent: 100, pssKiB: 5, name: 'My App (Helper) 2' } }))
    expect(memory.processes.map(process => process.pid)).toEqual([100, 101])
  })

  it('M2: a rewritten command line still says its kind; a child with none is not the browser', async () => {
    const files = fakeProc({ 100: { parent: 1, pssKiB: 10 }, 101: { parent: 100, pssKiB: 5 }, 102: { parent: 100, pssKiB: 5 } })
    const readFile = files.readFile
    files.readFile = async (path, encoding) =>
      path === '/proc/101/cmdline' ? '/opt/app/electron --type=renderer --enable-sandbox --lang=en-AU' : readFile(path, encoding)
    const memory = await measureAppMemory(100, files)
    expect(memory.processes.map(process => process.kind)).toEqual(['browser', 'renderer', 'other'])
  })

  it('M3: a process gone while read is left out; the main process gone cannot be measured', async () => {
    const gone = await measureAppMemory(100, fakeProc({ 100: { parent: 1, pssKiB: 10 }, 101: { parent: 100 } }))
    expect(gone.processes.map(process => process.pid)).toEqual([100])
    const error = await measureAppMemory(7, fakeProc(APP)).catch((thrown: unknown) => thrown)
    expect(error).toBeInstanceOf(MemoryUnmeasurable)
    expect((error as MemoryUnmeasurable).cause).toMatchObject({ code: 'ENOENT' })
  })

  it('M3: a zombie child is left out; a main process whose rollup has no Pss cannot be measured', async () => {
    const files = fakeProc({ 100: { parent: 1, pssKiB: 10 }, 101: { parent: 100, pssKiB: 5 } })
    const readFile = files.readFile
    files.readFile = async (path, encoding) => (path === '/proc/101/smaps_rollup' ? '' : readFile(path, encoding))
    expect((await measureAppMemory(100, files)).processes.map(process => process.pid)).toEqual([100])
    files.readFile = async (path, encoding) => (path === '/proc/100/smaps_rollup' ? 'Rss:  20 kB\n' : readFile(path, encoding))
    await expect(measureAppMemory(100, files)).rejects.toBeInstanceOf(MemoryUnmeasurable)
  })

  it('M6: parents that loop back to the main process count each process once', async () => {
    const memory = await measureAppMemory(100, fakeProc({ 100: { parent: 102, pssKiB: 10 }, 101: { parent: 100, pssKiB: 5 }, 102: { parent: 101, pssKiB: 5 } }))
    expect(memory.processes.map(process => process.pid)).toEqual([100, 101, 102])
    expect(memory.totalMiB).toBe(20 / 1024)
  })
})

describe('settledAppMemory', () => {
  it('M4: is the median of the samples, waiting between them', async () => {
    const totals = [300, 100, 500, 200, 400]
    let call = 0
    const files: ProcFiles = {
      readFile: async path => {
        if (!path.endsWith('/100/smaps_rollup')) throw new Error('ENOENT')
        return `Pss: ${(totals[call++] ?? 0) * 1024} kB\n`
      },
      readdir: async () => ['100'],
    }
    const waits: number[] = []
    const memory = await settledAppMemory(100, files, { samples: 5, intervalMs: 250, sleep: async ms => void waits.push(ms) })
    expect(memory.totalMiB).toBe(300)
    expect(waits).toEqual([250, 250, 250, 250])
  })

  it('M4: of an even count is the higher middle one; fewer than one sample is one', async () => {
    const run = async (totals: number[], samples: number) => {
      let call = 0
      const files: ProcFiles = { readFile: async path => (path.endsWith('/smaps_rollup') ? `Pss: ${(totals[call++] ?? 0) * 1024} kB\n` : ''), readdir: async () => ['100'] }
      return (await settledAppMemory(100, files, { samples, sleep: async () => {} })).totalMiB
    }
    expect(await run([100, 400, 200, 300], 4)).toBe(300)
    expect(await run([100, 400], 0)).toBe(100)
  })
})

describe('checkMemoryBudget', () => {
  it('M5: holds the total to the budget and says so in one line', async () => {
    const memory = await measureAppMemory(100, fakeProc(APP))
    const within = checkMemoryBudget('idle', memory, 220)
    expect(within.within).toBe(true)
    expect(within.line).toBe('idle: 211.0 MiB PSS of 220 — 9.0 spare (6 processes: browser 100.0, zygote 20.0, gpu-process 30.0, utility 10.0, other 1.0, renderer 50.0)')
    const over = checkMemoryBudget('after session', memory, 200)
    expect(over.within).toBe(false)
    expect(over.line).toMatch(/^after session: 211\.0 MiB PSS of 200 — OVER by 11\.0 /)
  })
})
