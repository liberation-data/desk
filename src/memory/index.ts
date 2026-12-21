/**
 * An Electron app's memory, measured the same way for every app built on Desk (#302): the proportional set size
 * (PSS) of the app's main process and every process under it, read from Linux's /proc. PSS shares each page among
 * the processes that map it, so a library loaded by every renderer counts once across them, not once each, and
 * the totals are what the app really costs the machine. RSS would count it in every process. The programs the app
 * starts itself (a server, a JVM) are measured apart from Electron's own, with their own total.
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

/**
 * What Chromium started a process as, from its `--type` (or, given `metrics`, the type Electron lists it as): `browser` is
 * the main process, which has none; `other` is a type Desk does not name (a broker, say).
 */
export type ProcessKind = 'browser' | 'renderer' | 'gpu-process' | 'utility' | 'zygote' | 'other'

/** One of Electron's own processes: the main one, or one Chromium started for it. */
export interface ProcessMemory {
  readonly pid: number
  readonly kind: ProcessKind
  /** Its proportional set size, in KiB. */
  readonly pssKiB: number
}

/** A program the app started (a server, a JVM, a model runner), or one of that program's own children. */
export interface StartedProgram {
  readonly pid: number
  /** Its command's name: the last part of its first argument (`java`, `fornax-server`). */
  readonly command: string
  /** Its proportional set size, in KiB. */
  readonly pssKiB: number
}

/**
 * The app's processes, its main process first, and their total: Electron's own, the main process and every process
 * Chromium started for it (each with a `--type`, or listed by Electron when `metrics` are given). What the app started
 * itself, and everything under that, is apart in [started], with its own total: a server a desktop app runs, with a model mapped in, is not the app's own cost, and a
 * budget counts it only when asked (checkMemoryBudget's `withStarted`).
 */
export interface AppMemory {
  /** The sum of Electron's own processes' PSS, in MiB. */
  readonly totalMiB: number
  readonly processes: readonly ProcessMemory[]
  readonly started: { readonly totalMiB: number; readonly programs: readonly StartedProgram[] }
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

/**
 * A process Electron lists as its own, from the running app's `app.getAppMetrics()` (`{ pid, type }` of each
 * ProcessMetric): `Browser`, `Tab`, `GPU`, `Utility`, `Zygote` and the rest. Passed in as `metrics`, it classes a
 * child by what Electron knows it to be, whatever its command line says: a utility process whose program renames its
 * title (a Next.js server's `next-server (v…)`) has no `--type` left, and is Electron's all the same (#374).
 */
export interface ElectronProcess {
  readonly pid: number
  readonly type: string
}

/** Electron's processes: a list, or a call for one, which a settled measurement makes for each sample. */
export type ElectronProcesses = readonly ElectronProcess[] | (() => readonly ElectronProcess[] | Promise<readonly ElectronProcess[]>)

const KINDS: readonly ProcessKind[] = ['renderer', 'gpu-process', 'utility', 'zygote']

/** The kind of a process Electron lists, by its metric type; one Desk does not name is `other`. */
const METRIC_KINDS: Readonly<Record<string, ProcessKind>> = { Tab: 'renderer', GPU: 'gpu-process', Utility: 'utility', Zygote: 'zygote' }

/** The parent pid in /proc/<pid>/stat: the field after the command name, which may itself hold spaces and parentheses. */
const parentOf = (stat: string): number | null => {
  const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
  const parent = Number(fields[1])
  return Number.isSafeInteger(parent) ? parent : null
}

/**
 * A child's --type, or null for a program the app started. Chromium rewrites a child's command line with spaces
 * between its arguments in place of NULs (its process title), so either separates them.
 */
const typeOf = (cmdline: string): string | null =>
  cmdline.split(/[\0 ]/).find(arg => arg.startsWith('--type='))?.slice('--type='.length) ?? null

/** A Chromium child's kind, from its --type: one Desk does not name (a broker, say) is `other`. */
const kindOf = (type: string): ProcessKind => KINDS.find(kind => kind === type) ?? 'other'

/**
 * The last part of a command line's first argument. Its arguments are split at NULs when it has more than one (a path
 * may hold spaces: /opt/My App/bin/java), and at its first ` -` when it is one string (a process title, as Chromium's,
 * or a path with no arguments).
 */
const commandOf = (cmdline: string): string => {
  const args = cmdline.replace(/\0+$/, '')
  return (args.includes('\0') ? args.split('\0')[0] : args.split(' -')[0])?.split('/').pop() || '?'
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
 * A process under the main one, and whether the app started it (it, or a process above it, has no --type). A command
 * line that cannot be read says nothing, so its process keeps its parent's side: under Electron's own it counts, and a
 * budget is never passed by what could not be read.
 */
interface Descendant {
  readonly pid: number
  readonly started: boolean
}

/**
 * Every process under [root] in the process tree, children after their parents, [root] not included. The stat files
 * are read one by one while processes come and go, so the parents they say may loop back to [root]: each pid is taken
 * once. A process with no --type was started by the app, and so is everything under it, whatever its arguments say.
 */
async function descendants(files: ProcFiles, proc: string, root: number, electron: ReadonlyMap<number, string>): Promise<(Descendant & { readonly cmdline: string })[]> {
  const pids = (await files.readdir(proc)).filter(name => /^\d+$/.test(name)).map(Number)
  const stats = await Promise.all(pids.map(async pid => ({ pid, stat: await readOrNull(files, `${proc}/${pid}/stat`) })))
  const children = new Map<number, number[]>()
  for (const { pid, stat } of stats) {
    const parent = stat === null ? null : parentOf(stat)
    if (parent !== null) children.set(parent, [...(children.get(parent) ?? []), pid])
  }
  const seen = new Set([root])
  const found: (Descendant & { readonly cmdline: string })[] = []
  const queue: Descendant[] = (children.get(root) ?? []).map(pid => ({ pid, started: false }))
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    if (seen.has(next.pid)) continue
    seen.add(next.pid)
    const cmdline = await readOrNull(files, `${proc}/${next.pid}/cmdline`)
    // One Electron lists is its own whatever its command line says; any other is classed by its --type, as before.
    const started = !electron.has(next.pid) && (next.started || (cmdline !== null && typeOf(cmdline) === null))
    found.push({ pid: next.pid, started, cmdline: cmdline ?? '' })
    queue.push(...(children.get(next.pid) ?? []).map(pid => ({ pid, started })))
  }
  return found
}

/**
 * The PSS of the app whose main process is [pid], and of every process under it: Electron's own (renderers, the GPU
 * process, utilities, the zygotes), and apart from them the programs the app started. A process that ends while it is
 * read is left out; the main process must be there. [proc] is where /proc is, for a test (a string alone is it, as
 * before). [metrics] are the processes Electron lists (`app.getAppMetrics()`): each is Electron's own, of the kind its
 * type says. Without them, every child is classed by its command line's --type. A metrics call that throws fails the
 * measurement: classed by command lines alone, a renamed utility would leave the budget unseen.
 */
export async function measureAppMemory(
  pid: number,
  files: ProcFiles,
  options: string | { readonly proc?: string; readonly metrics?: ElectronProcesses } = {},
): Promise<AppMemory> {
  const { proc = '/proc', metrics } = typeof options === 'string' ? { proc: options } : options
  const listed = typeof metrics === 'function' ? await metrics() : metrics ?? []
  const electron = new Map(listed.filter(process => process.pid !== pid).map(process => [process.pid, process.type]))
  const main = await files.readFile(`${proc}/${pid}/smaps_rollup`, 'utf8').catch((cause: unknown) => {
    throw new MemoryUnmeasurable(pid, { cause })
  })
  const mainPss = pssOf(main)
  if (mainPss === null) throw new MemoryUnmeasurable(pid)
  const first: ProcessMemory = { pid, kind: 'browser', pssKiB: mainPss }
  const measured = await Promise.all(
    (await descendants(files, proc, pid, electron)).map(async child => {
      const rollup = await readOrNull(files, `${proc}/${child.pid}/smaps_rollup`)
      return { ...child, pssKiB: rollup === null ? null : pssOf(rollup) }
    }),
  )
  const live = measured.filter((child): child is typeof child & { pssKiB: number } => child.pssKiB !== null)
  const processes: ProcessMemory[] = [
    first,
    ...live.filter(child => !child.started).map(child => {
      const type = electron.get(child.pid)
      return { pid: child.pid, kind: type === undefined ? kindOf(typeOf(child.cmdline) ?? '') : (METRIC_KINDS[type] ?? 'other'), pssKiB: child.pssKiB }
    }),
  ]
  const programs: StartedProgram[] = live.filter(child => child.started).map(child => ({ pid: child.pid, command: commandOf(child.cmdline), pssKiB: child.pssKiB }))
  return {
    totalMiB: sumMiB(processes),
    processes,
    started: { totalMiB: sumMiB(programs), programs },
  }
}

const sumMiB = (processes: readonly { readonly pssKiB: number }[]): number => processes.reduce((total, process) => total + process.pssKiB, 0) / 1024

/**
 * The app's memory once it has settled: [samples] measurements [intervalMs] apart (at least one), and the one whose
 * total (Electron's own) is the median, the higher middle one of an even count, so a garbage collection
 * mid-measurement neither passes nor fails a budget by itself. [sleep] waits; [metrics], a call, is read again for each sample.
 */
export async function settledAppMemory(
  pid: number,
  files: ProcFiles,
  {
    samples = 5,
    intervalMs = 1000,
    sleep,
    proc = '/proc',
    metrics,
  }: { samples?: number; intervalMs?: number; sleep: (ms: number) => Promise<void>; proc?: string; metrics?: ElectronProcesses },
): Promise<AppMemory> {
  const taken: AppMemory[] = []
  for (let index = 0; index < Math.max(1, samples); index++) {
    if (index > 0) await sleep(intervalMs)
    taken.push(await measureAppMemory(pid, files, { proc, ...(metrics ? { metrics } : {}) }))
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

/** Each name's KiB, summed, as `name 12.3, other 4.5` in MiB. */
const byName = (entries: readonly (readonly [string, number])[]): string => {
  const sums = new Map<string, number>()
  for (const [name, kib] of entries) sums.set(name, (sums.get(name) ?? 0) + kib)
  return [...sums].map(([name, kib]) => `${name} ${(kib / 1024).toFixed(1)}`).join(', ')
}

/**
 * Holds [measured] to [budgetMiB], named [phase] (`idle`, `after session`) in the line it says. Electron's own processes
 * count; the programs the app started are said in the line, and count only with [withStarted].
 */
export function checkMemoryBudget(phase: string, measured: AppMemory, budgetMiB: number, { withStarted = false }: { withStarted?: boolean } = {}): MemoryVerdict {
  const { started } = measured
  const total = measured.totalMiB + (withStarted ? started.totalMiB : 0)
  const room = budgetMiB - total
  const verdict = room < 0 ? `OVER by ${(-room).toFixed(1)}` : `${room.toFixed(1)} spare`
  const own = `${measured.processes.length} processes: ${byName(measured.processes.map(process => [process.kind, process.pssKiB]))}`
  const programs =
    started.programs.length === 0
      ? ''
      : `; programs it started: ${started.totalMiB.toFixed(1)} MiB, ${withStarted ? 'counted' : 'not counted'} (${byName(started.programs.map(program => [program.command, program.pssKiB]))})`
  return { within: room >= 0, line: `${phase}: ${total.toFixed(1)} MiB PSS of ${budgetMiB} — ${verdict} (${own})${programs}` }
}
