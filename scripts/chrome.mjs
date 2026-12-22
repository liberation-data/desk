/*
 * Chrome for the browser checks, leaving nothing behind (desk#393). Puppeteer makes Chrome's profile in the temp
 * folder and removes it only in `browser.close()`, so a check that threw, called `process.exit` or was stopped
 * left the profile (often over 100 MB) and sometimes Chrome itself. Here Chrome gets one folder of its own, for
 * its profile and for its temp files too, and on every way out (a normal end, a throw, `process.exit`, Ctrl-C or
 * a kill) Chrome and its helper processes are stopped and the folder removed. If it can't be removed the check
 * fails and says where it is.
 *
 *   const browser = await launchChrome({ headless: true })    # CHROME=/path/to/chrome to use another browser
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import puppeteer from 'puppeteer-core'

/** The browser the checks use: $CHROME, or Google Chrome where it installs. */
export const chromePath =
  process.env.CHROME ??
  (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome-stable')

const folders = new Map() // folder → the Chrome using it, once launched

// Stop Chrome with every helper it started: Puppeteer starts it as a process group of its own.
function stop(browser) {
  const pid = browser?.process()?.pid
  if (!pid) return
  try {
    process.kill(process.platform === 'win32' ? pid : -pid, 'SIGKILL')
  } catch {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {}
  }
}

function remove(folder) {
  try {
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  } catch {}
  if (existsSync(folder)) {
    console.error(`Left Chrome's folder behind: ${folder}`)
    process.exitCode = 1
  }
  folders.delete(folder)
}

function cleanUp() {
  for (const [folder, browser] of folders) {
    stop(browser)
    remove(folder)
  }
}

let hooked = false
function hook() {
  if (hooked) return
  hooked = true
  process.on('exit', cleanUp)
  // A signal ends the check the usual way (128 + its number), so 'exit' runs and the folder goes.
  for (const [signal, number] of [['SIGINT', 2], ['SIGTERM', 15], ['SIGHUP', 1]]) process.on(signal, () => process.exit(128 + number))
}

/** Puppeteer's `launch`, with a folder of Chrome's own that goes when the check ends, however it ends. */
export async function launchChrome(options = {}) {
  hook()
  const folder = mkdtempSync(join(tmpdir(), 'desk-check-chrome-'))
  const temp = join(folder, 'tmp')
  mkdirSync(temp)
  folders.set(folder, undefined)
  try {
    const browser = await puppeteer.launch({
      executablePath: chromePath,
      ...options,
      // Ours, not Puppeteer's: it would stop Chrome on a signal but leave the folder.
      handleSIGINT: false,
      handleSIGTERM: false,
      handleSIGHUP: false,
      userDataDir: join(folder, 'profile'),
      // Chrome's own temp files (its single-instance socket, scoped folders) go in the folder too.
      env: { ...process.env, ...options.env, TMPDIR: temp, TEMP: temp, TMP: temp },
      // No crash reporter: its handler is a process of its own, and outlives a Chrome that is killed.
      args: [...(options.args ?? []), '--disable-breakpad', '--disable-crash-reporter'],
    })
    folders.set(folder, browser)
    return browser
  } catch (error) {
    remove(folder)
    throw error
  }
}
