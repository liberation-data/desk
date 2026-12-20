/**
 * An Electron app's memory, measured the same way for every app built on Desk (#302): the proportional set size
 * (PSS) of the app's main process and every process under it, read from Linux's /proc. PSS shares each page among
 * the processes that map it, so a library loaded by every renderer counts once across them, not once each, and
 * the total is what the app really costs the machine. RSS would count it in every process.
 *
 * Run from a test or a nightly against a running app (Playwright's `electronApp.process().pid`): measure once the
 * app is idle after boot, and again after a scripted session, and hold each to its budget. A budget is set a little
 * above the numbers measured when it is first recorded, as the size budgets are; raised only with the reason said.
 *
 * Linux only: macOS and Windows have no /proc, and their own numbers (a footprint, a working set) are not PSS, so a
 * budget for one would not hold for the other. The file system is handed in, so this module has no dependency and
 * runs wherever the caller's Node does; a test hands in a /proc of its own.
 */

/** What the measurement reads: `readFile` and `readdir` from `node:fs/promises` do. */
export interface ProcFiles {
  readFile(path: string, encoding: 'utf8'): Promise<string>
  readdir(path: string): Promise<string[]>
}

/** What Chromium started a process as: `browser` is the main process, which has no `--type`. */
export type ProcessKind = 'browser' | 'renderer' | 'gpu-process' | 'utility' | 'zygote' | 'other'

/** One process of the app. */
export interface ProcessMemory {
  readonly pid: number
  readonly kind: ProcessKind
  /** Its proportional set size, in KiB. */
  readonly pssKiB: number
}

/** The app's processes, its main process first, and their total. */
export interface AppMemory {
  /** The sum of every process's PSS, in MiB. */
  readonly totalMiB: number
  readonly processes: readonly ProcessMemory[]
}

/**
 * /proc could not be read for the app's main process: not Linux, no such process, one of another user's (EACCES), or
 * a kernel before 4.14 (no smaps_rollup, or no Pss in it). The read's own error, when there was one, is its cause.
 */
export class MemoryUnmeasurable extends Error {
  override readonly name = 'MemoryUnmeasurable'
  constructor(readonly pid: number, options?: { cause?: unknown }) {
    super(`The memory of process ${pid} cannot be measured: Linux's /proc has no such process, or no PSS for it.`, options)
  }
}

const KINDS: readonly ProcessKind[] = ['renderer', 'gpu-process', 'utility', 'zygote']

/** The parent pid in /proc/<pid>/stat: the field after the command name, which may itself hold spaces and parentheses. */
const parentOf = (stat: string): number | null => {
  const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
  const parent = Number(fields[1])
  return Number.isSafeInteger(parent) ? parent : null
}

/**
 * A child's kind, from its --type. Chromium rewrites a child's command line with spaces between its arguments in
 * place of NULs (its process title), so either separates them. A child with no --type is `other`: only the main
 * process is the browser.
 */
const kindOf = (cmdline: string): ProcessKind => {
  const type = cmdline.split(/[\0 ]/).find(arg => arg.startsWith('--type='))?.slice('--type='.length)
  return KINDS.find(kind => kind === type) ?? 'other'
}

/** The Pss line of /proc/<pid>/smaps_rollup, in KiB; null when there is none (a zombie's rollup is empty). */
const pssOf = (rollup: string): number | null => {
  const line = rollup.split('\n').find(text => text.startsWith('Pss:'))
  const kib = Number(line?.split(/\s+/)[1])
  return line !== undefined && Number.isFinite(kib) ? kib : null
}

/** Reads a file of a process that may end while it is read: null then. */
const readOrNull = async (files: ProcFiles, path: string): Promise<string | null> => {
  try {
    return await files.readFile(path, 'utf8')
  } catch {
    return null
  }
}

/**
 * Every pid under [root] in the process tree, children after their parents, [root] not included. The stat files are
 * read one by one while processes come and go, so the parents they say may loop back to [root]: each pid is taken once.
 */
async function descendants(files: ProcFiles, proc: string, root: number): Promise<number[]> {
  const pids = (await files.readdir(proc)).filter(name => /^\d+$/.test(name)).map(Number)
  const stats = await Promise.all(pids.map(async pid => ({ pid, stat: await readOrNull(files, `${proc}/${pid}/stat`) })))
  const children = new Map<number, number[]>()
  for (const { pid, stat } of stats) {
    const parent = stat === null ? null : parentOf(stat)
    if (parent !== null) children.set(parent, [...(children.get(parent) ?? []), pid])
  }
  const seen = new Set([root])
  const queue = [...(children.get(root) ?? [])]
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    if (seen.has(next)) continue
    seen.add(next)
    queue.push(...(children.get(next) ?? []))
  }
  seen.delete(root)
  return [...seen]
}

/**
 * The PSS of the app whose main process is [pid], and of every process under it: renderers, the GPU process,
 * utilities and the zygotes. A process that ends while it is read is left out; the main process must be there.
 * [proc] is where /proc is, for a test.
 */
export async function measureAppMemory(pid: number, files: ProcFiles, proc = '/proc'): Promise<AppMemory> {
  const main = await files.readFile(`${proc}/${pid}/smaps_rollup`, 'utf8').catch((cause: unknown) => {
    throw new MemoryUnmeasurable(pid, { cause })
  })
  const mainPss = pssOf(main)
  if (mainPss === null) throw new MemoryUnmeasurable(pid)
  const first: ProcessMemory = { pid, kind: 'browser', pssKiB: mainPss }
  const others = await Promise.all(
    (await descendants(files, proc, pid)).map(async (child): Promise<ProcessMemory | null> => {
      const [rollup, cmdline] = await Promise.all([readOrNull(files, `${proc}/${child}/smaps_rollup`), readOrNull(files, `${proc}/${child}/cmdline`)])
      const pssKiB = rollup === null ? null : pssOf(rollup)
      return pssKiB === null ? null : { pid: child, kind: kindOf(cmdline ?? ''), pssKiB }
    }),
  )
  const processes = [first, ...others.filter((process): process is ProcessMemory => process !== null)]
  return { totalMiB: processes.reduce((total, process) => total + process.pssKiB, 0) / 1024, processes }
}

/**
 * The app's memory once it has settled: [samples] measurements [intervalMs] apart (at least one), and the one whose
 * total is the median, the higher middle one of an even count, so a garbage collection mid-measurement neither passes
 * nor fails a budget by itself. [sleep] waits.
 */
export async function settledAppMemory(
  pid: number,
  files: ProcFiles,
  { samples = 5, intervalMs = 1000, sleep, proc = '/proc' }: { samples?: number; intervalMs?: number; sleep: (ms: number) => Promise<void>; proc?: string },
): Promise<AppMemory> {
  const taken: AppMemory[] = []
  for (let index = 0; index < Math.max(1, samples); index++) {
    if (index > 0) await sleep(intervalMs)
    taken.push(await measureAppMemory(pid, files, proc))
  }
  const sorted = [...taken].sort((a, b) => a.totalMiB - b.totalMiB)
  const median = sorted[Math.floor(sorted.length / 2)]
  if (median === undefined) throw new MemoryUnmeasurable(pid)
  return median
}

/** A measurement held to its budget. */
export interface MemoryVerdict {
  readonly within: boolean
  /** One line for the log: the phase, what was measured, the budget and the room left or the amount over. */
  readonly line: string
}

/** Holds [measured] to [budgetMiB], named [phase] (`idle`, `after session`) in the line it says. */
export function checkMemoryBudget(phase: string, measured: AppMemory, budgetMiB: number): MemoryVerdict {
  const room = budgetMiB - measured.totalMiB
  const kinds = new Map<ProcessKind, number>()
  for (const process of measured.processes) kinds.set(process.kind, (kinds.get(process.kind) ?? 0) + process.pssKiB)
  const parts = [...kinds].map(([kind, kib]) => `${kind} ${(kib / 1024).toFixed(1)}`).join(', ')
  const verdict = room < 0 ? `OVER by ${(-room).toFixed(1)}` : `${room.toFixed(1)} spare`
  return {
    within: room >= 0,
    line: `${phase}: ${measured.totalMiB.toFixed(1)} MiB PSS of ${budgetMiB} — ${verdict} (${measured.processes.length} processes: ${parts})`,
  }
}
