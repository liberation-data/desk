/*
 * One temp folder for the whole test run, and a run that leaves anything in it fails (desk#393).
 *
 * Every test that writes files makes them with `mkdtempSync(join(tmpdir(), …))` and removes them in an
 * `afterEach` or `finally`. Pointing TMPDIR at a folder of the run's own, before the workers start, puts all of
 * that in one place: at the end anything still there was left by a test, and is named, and the run fails; then
 * the folder goes, so even a test that forgot leaves nothing on the machine. Folders from a run that was killed
 * before its end (a memory cap, a timeout) are swept at the next run's start.
 *
 * Plain JS on purpose: tests see only the pieces of Node that test/env.d.ts declares, and this is no test.
 */
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PREFIX = 'desk-test-run-'

export default function setup() {
  const base = tmpdir()
  // A run killed before its teardown left its folder: sweep any whose run is over (its process is gone).
  for (const name of readdirSync(base)) {
    if (!name.startsWith(PREFIX)) continue
    const pid = Number(name.slice(PREFIX.length).split('-')[0])
    // Only our own folders, and one that can't be removed is left: it isn't ours to fail on.
    if (pid && pid !== process.pid && !alive(pid) && mine(join(base, name)))
      try {
        rmSync(join(base, name), { recursive: true, force: true })
      } catch {}
  }
  const root = mkdtempSync(join(base, `${PREFIX}${process.pid}-`))
  // TEMP and TMP too: Windows reads those, not TMPDIR.
  const names = ['TMPDIR', 'TEMP', 'TMP']
  const before = names.map(name => process.env[name])
  for (const name of names) process.env[name] = root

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
