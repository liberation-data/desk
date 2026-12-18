/*
 * No two paths the package ships differ only by case. macOS and Windows file systems are case-insensitive, so
 * `dist/editor/editor.js` and `dist/editor/Editor.js` are one file there: whichever is written last replaces the
 * other, and a consumer's build on those systems loses exports (desk#334). Run after the build; it checks every
 * folder in package.json's `files`.
 */
import { lstatSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

/** Every path under [dir], files and folders, relative to the package root. */
function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    yield relative(root, path)
    if (lstatSync(path).isDirectory()) yield* walk(path)
  }
}

/** The groups of [paths] that are one path to a case-insensitive file system. */
export function caseClashes(paths) {
  const seen = new Map()
  for (const path of paths) {
    const key = path.toLowerCase()
    seen.set(key, [...(seen.get(key) ?? []), path])
  }
  return [...seen.values()].filter((group) => group.length > 1)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const paths = []
  for (const entry of pkg.files) {
    const path = join(root, entry)
    try {
      paths.push(relative(root, path), ...(statSync(path).isDirectory() ? walk(path) : []))
    } catch {
      // A listed file that isn't built yet is size.mjs's and require.mjs's to report, not this check's.
    }
  }
  const clashes = caseClashes(paths)
  for (const group of clashes) console.error(`case clash: ${group.join(' and ')} are one file on macOS and Windows`)
  if (clashes.length === 0) console.log(`case check: ${paths.length} shipped paths, none differ only by case`)
  process.exit(clashes.length ? 1 : 0)
}
