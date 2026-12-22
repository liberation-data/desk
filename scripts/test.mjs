#!/usr/bin/env node
/*
 * `npm test`: Vitest in a temp folder of the run's own, removed when it ends (desk#393). Vitest 5 makes a
 * folder for its transformed modules in the temp folder as it starts, and never removes it (16 MB a run here):
 * pointing TMPDIR at a folder of this run's own first puts it there. The tests' own leftovers are checked,
 * and fail the run, in test/temp-root.mjs. Arguments go on to `vitest run`.
 */
import { spawn } from 'node:child_process'
import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { runFolder, tempEnv } from '../test/temp-root.mjs'

const root = runFolder('desk-test-run-')
const vitest = fileURLToPath(new URL('../node_modules/vitest/vitest.mjs', import.meta.url))
const child = spawn(process.execPath, [vitest, 'run', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, ...tempEnv(root) },
})
// A signal sent to this runner alone goes on to Vitest, so it ends before its folder goes.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => child.kill(signal === 'SIGHUP' ? 'SIGTERM' : signal))
const status = await new Promise(resolve => child.on('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0))))
rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
process.exitCode = status
