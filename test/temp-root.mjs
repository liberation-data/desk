/*
 * One temp folder for the tests of a run, and a run whose tests leave anything in it fails (desk#393).
 *
 * Every test that writes files makes them with `mkdtempSync(join(tmpdir(), …))` and removes them in an
 * `afterEach` or `finally`. Pointing TMPDIR at a folder of the run's own, before the workers start, puts all of
 * that in one place: at the end anything still there was left by a test, and is named, and the run fails; then
 * the folder goes, so even a test that forgot leaves nothing on the machine. Folders from a run that was killed
 * before its end (a memory cap, a timeout) are swept at the next run's start.
 *
 * Vitest's own temp files can't go here: it picks their folder before this runs, and doesn't remove it.
 * `npm test` runs Vitest through scripts/test.mjs, which gives the whole run a folder before it starts.
 *
 * Plain JS on purpose: tests see only the pieces of Node that test/env.d.ts declares, and this is no test.
 */
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PREFIX = 'desk-tests-'

/**
 * A temp folder of this process's own, `<temp>/<prefix><pid>-…`, after sweeping the ones whose process is gone:
 * a run killed before its end (a memory cap, a timeout) left them.
 */
export function runFolder(prefix) {
  const base = tmpdir()
  for (const name of readdirSync(base)) {
    if (!name.startsWith(prefix)) continue
    const pid = Number(name.slice(prefix.length).split('-')[0])
    // Only our own folders, and one that can't be removed is left: it isn't ours to fail on.
    if (pid && pid !== process.pid && !alive(pid) && mine(join(base, name)))
      try {
        rmSync(join(base, name), { recursive: true, force: true })
      } catch {}
  }
  return mkdtempSync(join(base, `${prefix}${process.pid}-`))
}

/** The environment that sends a process's temp files to `folder`: TEMP and TMP too, as Windows reads those. */
export const tempEnv = folder => ({ TMPDIR: folder, TEMP: folder, TMP: folder })

export default function setup() {
  const root = runFolder(PREFIX)
  const names = Object.keys(tempEnv(root))
  const before = names.map(name => process.env[name])
  Object.assign(process.env, tempEnv(root))

  return () => {
    names.forEach((name, i) => {
      if (before[i] === undefined) delete process.env[name]
      else process.env[name] = before[i]
    })
    const left = existsSync(root) ? readdirSync(root) : []
    rmSync(root, { recursive: true, force: true })
    if (left.length) {
      throw new Error(
        `Tests left ${left.length} item${left.length === 1 ? '' : 's'} in the temp folder: ${left.join(', ')}. ` +
          'Remove what a test makes in an afterEach or a finally.',
      )
    }
  }
}

function alive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

// Another user's run on a shared temp folder is theirs to sweep, and its process isn't one we can see.
function mine(path) {
  try {
    return process.getuid === undefined || statSync(path).uid === process.getuid()
  } catch {
    return false
  }
}
