/*
 * Every JavaScript entry loads with require() too, for a CommonJS host such as an Electron main process:
 * Node 22.12 and later can require() an ES module with no top-level await, given an export condition it
 * matches, which `default` is. Run after the build; a top-level await, or an entry left without
 * `default`, fails here.
 */
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const require = createRequire(import.meta.url)
let failed = 0
for (const [path, target] of Object.entries(pkg.exports)) {
  if (typeof target !== 'object' || !target.import) continue
  const name = path === '.' ? pkg.name : `${pkg.name}/${path.slice(2)}`
  try {
    const loaded = require(name)
    if (Object.keys(loaded).length === 0) throw new Error('loaded with no exports')
    console.log(`require ${name}: ok`)
  } catch (error) {
    failed++
    console.error(`require ${name}: ${error.code ?? ''} ${error.message}`)
  }
}
process.exit(failed ? 1 : 0)
