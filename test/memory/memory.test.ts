import { describe, expect, it } from 'vitest'
import { checkMemoryBudget, measureAppMemory, MemoryUnmeasurable, settledAppMemory, type ProcFiles } from '../../src/memory/index.js'

/*
 * M1: The app's main process and every process under it are measured, grandchildren too (Chromium's zygote's
 *     renderers), each named by its --type; a process that is not the app's is left out.
 * M2: A command name with spaces and parentheses does not move the parent pid; a command line Chromium rewrote
 *     with spaces between its arguments still says its --type, and a --type Desk does not name is other.
 * M3: A process that ends while it is read, or a zombie with an empty rollup, is left out; the main process gone, or
 *     its rollup without Pss (a kernel before 4.14), is MemoryUnmeasurable, never 0 MiB that passes any budget; the
 *     read's error is its cause, so ENOENT and EACCES tell apart.
 * M4: The settled measurement is the median of the samples, waiting between them; of an even count the higher middle
 *     one; at least one sample.
 * M6: Parents read while processes come and go may loop back to the main process: each process is counted once.
 * M7: A program the app started (a JVM server, with a model mapped in) and everything under it, whatever its own
 *     arguments, is apart from Electron's own: its own total, named by its command, said in the verdict's line and
 *     counted in the budget only when asked; its command is its first argument's last part, a path with spaces
 *     whole, a title padded with NULs to its first option; a process whose command line cannot be read keeps its
 *     parent's side: under Electron's own it counts, under a started program it is started.
 * M5: The verdict holds the total to the budget and says it in one line, by kind.
 * M8: Given the processes Electron lists (app.getAppMetrics()), a child is Electron's own by its pid, of the kind its
 *     type says, whatever its command line: a utility whose program renamed its title stays in the budget (#374);
 *     what it starts itself stays started, and a process Electron doesn't list is classed by its command line as before; the
 *     main process is the browser whatever its row says; a settled measurement asks for them again each sample;
 *     a call for them that fails fails the measurement; with none, the result is today's.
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
    const memory = await measureAppMemory(100, fakeProc({ 100: { parent: 1, pssKiB: 10 }, 101: { parent: 100, pssKiB: 5, name: 'My App (Helper) 2', argv: ['electron', '--type=renderer'] } }))
    expect(memory.processes.map(process => process.pid)).toEqual([100, 101])
  })

  it('M2: a rewritten command line still says its kind; a --type Desk does not name is other', async () => {
    const files = fakeProc({ 100: { parent: 1, pssKiB: 10 }, 101: { parent: 100, pssKiB: 5 }, 102: { parent: 100, pssKiB: 5, argv: ['electron', '--type=broker'] } })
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
    const memory = await measureAppMemory(100, fakeProc({ 100: { parent: 102, pssKiB: 10 }, 101: { parent: 100, pssKiB: 5, argv: ['electron', '--type=renderer'] }, 102: { parent: 101, pssKiB: 5, argv: ['electron', '--type=renderer'] } }))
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

describe('programs the app started', () => {
  const SERVER: Record<number, FakeProcess> = {
    100: { parent: 1, pssKiB: 102400 },
    102: { parent: 100, pssKiB: 51200, argv: ['electron', '--type=renderer'] },
    106: { parent: 100, pssKiB: 2_097_152, argv: ['/usr/lib/jvm/bin/java', '-Xmx4g', '-jar', 'server.jar'] },
    107: { parent: 106, pssKiB: 1024, argv: ['/opt/fornax/fornax-runner', '--type=llm'] },
    108: { parent: 100, pssKiB: 512, argv: ['cat'] },
  }

  it('M7: are apart from Electron\'s own, with their own total, and counted only when asked', async () => {
    const memory = await measureAppMemory(100, fakeProc(SERVER))
    expect(memory.processes.map(process => [process.pid, process.kind])).toEqual([[100, 'browser'], [102, 'renderer']])
    expect(memory.totalMiB).toBe(150)
    expect(memory.started.programs.map(program => [program.pid, program.command])).toEqual([[106, 'java'], [108, 'cat'], [107, 'fornax-runner']])
    expect(memory.started.totalMiB).toBe((2_097_152 + 1024 + 512) / 1024)
    const own = checkMemoryBudget('idle', memory, 200)
    expect(own.within).toBe(true)
    expect(own.line).toBe('idle: 150.0 MiB PSS of 200 — 50.0 spare (2 processes: browser 100.0, renderer 50.0); programs it started: 2049.5 MiB, not counted (java 2048.0, cat 0.5, fornax-runner 1.0)')
    const all = checkMemoryBudget('idle', memory, 200, { withStarted: true })
    expect(all.within).toBe(false)
    expect(all.line).toMatch(/^idle: 2199\.5 MiB PSS of 200 — OVER by 1999\.5 .*programs it started: 2049\.5 MiB, counted /)
  })

  it('M7: a command is its first argument\'s last part, a path with spaces whole, a title to its first option', async () => {
    const files = fakeProc({
      100: { parent: 1, pssKiB: 10 },
      106: { parent: 100, pssKiB: 5, argv: ['/opt/Fornax4j Studio/jre/bin/java', '-jar', 'server.jar'] },
      107: { parent: 100, pssKiB: 5, argv: ['/opt/Fornax4j Studio/fornax-server'] },
      108: { parent: 100, pssKiB: 5, argv: ['fornax-runner --model qwen'] },
      109: { parent: 100, pssKiB: 5, argv: [''] },
      110: { parent: 100, pssKiB: 5, argv: ['/opt/fornax/fornax-worker --threads 4', '', ''] },
    })
    const memory = await measureAppMemory(100, files)
    expect(memory.started.programs.map(program => program.command)).toEqual(['java', 'fornax-server', 'fornax-runner', '?', 'fornax-worker'])
  })

  it('M7: a child whose command line cannot be read keeps its parent\'s side, and so do its children', async () => {
    const files = fakeProc({
      100: { parent: 1, pssKiB: 10 },
      101: { parent: 100, pssKiB: 20, argv: ['electron', '--type=zygote'] },
      102: { parent: 101, pssKiB: 50, argv: ['electron', '--type=renderer'] },
      106: { parent: 100, pssKiB: 30, argv: ['java', '-jar', 'server.jar'] },
      107: { parent: 106, pssKiB: 40, argv: ['electron', '--type=renderer'] },
    })
    const readFile = files.readFile
    files.readFile = async (path, encoding) =>
      path === '/proc/101/cmdline' || path === '/proc/107/cmdline' ? Promise.reject(Object.assign(new Error('EACCES'), { code: 'EACCES' })) : readFile(path, encoding)
    const memory = await measureAppMemory(100, files)
    expect(memory.processes.map(process => [process.pid, process.kind])).toEqual([[100, 'browser'], [101, 'other'], [102, 'renderer']])
    expect(memory.started.programs.map(program => [program.pid, program.command])).toEqual([[106, 'java'], [107, '?']])
  })
})

describe('the processes Electron lists (M8, #374)', () => {
  // A utility process forked for a Next.js server, which renamed its title once it started: no --type is left.
  const RENAMED: Record<number, FakeProcess> = {
    ...APP,
    106: { parent: 100, pssKiB: 40960, argv: ['next-server (v15.1.0)'] },
    107: { parent: 106, pssKiB: 8192, argv: ['/usr/bin/java', '-jar', 'model.jar'] },
  }
  const METRICS = [
    { pid: 100, type: 'Tab' },
    { pid: 102, type: 'Tab' },
    { pid: 103, type: 'GPU' },
    { pid: 104, type: 'Utility' },
    { pid: 106, type: 'Utility' },
  ]

  it('M8: counts a utility that renamed its title as a utility, in the budget, and what it starts as a started program', async () => {
    const memory = await measureAppMemory(100, fakeProc(RENAMED), { metrics: METRICS })
    expect(memory.processes.find(process => process.pid === 106)?.kind).toBe('utility')
    expect(memory.processes.find(process => process.pid === 100)?.kind).toBe('browser')
    expect(memory.started.programs.map(program => [program.pid, program.command])).toEqual([[107, 'java']])
    expect(memory.totalMiB).toBe((102400 + 20480 + 51200 + 30720 + 10240 + 1024 + 40960) / 1024)
    // The utility counts: 245 MiB holds Electron's own without it (211) but not with it (251).
    expect(checkMemoryBudget('idle', memory, 245).within).toBe(false)
  })

  it('M8: classes a process Electron does not list by its command line, as before, and without metrics gives today\'s result', async () => {
    const memory = await measureAppMemory(100, fakeProc(RENAMED), { metrics: METRICS })
    // The zygote and the broker are not in the list: their --type still says what they are.
    expect(memory.processes.find(process => process.pid === 101)?.kind).toBe('zygote')
    expect(memory.processes.find(process => process.pid === 105)?.kind).toBe('other')
    const without = await measureAppMemory(100, fakeProc(RENAMED))
    expect(without.started.programs.map(program => program.pid)).toEqual([106, 107])
    expect(await measureAppMemory(100, fakeProc(RENAMED), '/proc')).toEqual(without)
  })

  it('M8: names a type Desk does not know other, and asks again for each settled sample', async () => {
    const odd = await measureAppMemory(100, fakeProc(RENAMED), { metrics: [{ pid: 106, type: 'Pepper Plugin' }] })
    expect(odd.processes.find(process => process.pid === 106)?.kind).toBe('other')
    let asked = 0
    const metrics = async () => (asked++, METRICS)
    const settled = await settledAppMemory(100, fakeProc(RENAMED), { samples: 3, intervalMs: 0, sleep: async () => {}, metrics })
    expect(asked).toBe(3)
    expect(settled.processes.find(process => process.pid === 106)?.kind).toBe('utility')
  })

  it('M8: fails the measurement when the call for them fails, rather than leave a renamed utility out of the budget', async () => {
    const gone = new Error('the app has closed')
    await expect(measureAppMemory(100, fakeProc(RENAMED), { metrics: async () => { throw gone } })).rejects.toBe(gone)
  })
})
