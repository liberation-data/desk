/*
 * Every component Desk exports has a page in the catalog (desk#442), or is listed as drawing nothing, or as not
 * catalogued yet. A component is a PascalCase export of the react entry (`Button`, not `APP_BRIDGE_SCRIPT` or
 * `useDesk`) whose value is a function or a React component object (forwardRef, memo): a PascalCase string such
 * as `SettingsCommand` is a command's name, not a component. A page is a file in website/src/catalog/components/
 * named for the component. The lists are in website/src/catalog/coverage.mjs. Run after the build: it reads
 * dist/react/index.js, as an app would import it.
 */
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
export const PAGES = join(root, 'website/src/catalog/components')

// A capital first and a lower-case letter somewhere, so `URLField` and `QRCode` count and `TEXT_SCALES` doesn't.
const PASCAL = /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/

// What React draws as a component when it isn't a function: a context or its provider isn't one.
const COMPONENT_TYPES = new Set(['react.forward_ref', 'react.memo', 'react.lazy'].map(name => Symbol.for(name)))

/** Whether an export is a component: PascalCase, and a function or a React component object (forwardRef, memo, lazy). */
export function isComponent(name, value) {
  if (!PASCAL.test(name)) return false
  if (typeof value === 'function') return true
  return typeof value === 'object' && value !== null && COMPONENT_TYPES.has(value.$$typeof)
}

/** The components among a module's exports, sorted. */
export const componentsOf = (exports) =>
  Object.entries(exports)
    .filter(([name, value]) => isComponent(name, value))
    .map(([name]) => name)
    .sort()

/** The component names with a page: the .tsx files in [dir], by name. */
export const pagesIn = (dir) =>
  readdirSync(dir)
    .filter((file) => file.endsWith('.tsx'))
    .map((file) => file.slice(0, -'.tsx'.length))
    .sort()

/**
 * What is wrong with the catalog's coverage, one line each, or none. Every component is in exactly one of the
 * pages, `notDrawn` (each with a reason) and `notYet`; nothing in them is anything but an exported component.
 */
export function coverageProblems({ components, pages, notDrawn, notYet }) {
  const problems = []
  const exported = new Set(components)
  const paged = new Set(pages)
  const drawnNot = new Set(Object.keys(notDrawn))
  const pending = new Set(notYet)
  for (const name of components) {
    const places = [paged.has(name) && 'a page', drawnNot.has(name) && 'NOT_DRAWN', pending.has(name) && 'NOT_YET'].filter(Boolean)
    if (places.length === 0)
      problems.push(`${name} is exported and has no catalog page: add website/src/catalog/components/${name}.tsx (website/README.md, "The catalog")`)
    else if (places.length > 1) problems.push(`${name} is in ${places.join(' and ')}: ${paged.has(name) ? 'it has a page, so take it off the list' : 'list it once'}`)
  }
  for (const name of pages) if (!exported.has(name)) problems.push(`website/src/catalog/components/${name}.tsx is for ${name}, which isn't an exported component`)
  for (const name of [...drawnNot, ...pending]) if (!exported.has(name)) problems.push(`${name} is listed in coverage.mjs and isn't an exported component: take it off`)
  for (const [name, why] of Object.entries(notDrawn))
    if (typeof why !== 'string' || !why.trim()) problems.push(`${name} is in NOT_DRAWN with no reason: say why it draws nothing`)
  if (new Set(notYet).size !== notYet.length) problems.push('NOT_YET names a component twice')
  return problems
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const exports = await import(pathToFileURL(join(root, 'dist/react/index.js')).href)
  const { NOT_DRAWN, NOT_YET } = await import(pathToFileURL(join(root, 'website/src/catalog/coverage.mjs')).href)
  const components = componentsOf(exports)
  const pages = pagesIn(PAGES)
  const problems = coverageProblems({ components, pages, notDrawn: NOT_DRAWN, notYet: NOT_YET })
  for (const problem of problems) console.error(`catalog: ${problem}`)
  if (problems.length === 0)
    console.log(`catalog check: ${components.length} components, ${pages.length} with a page, ${Object.keys(NOT_DRAWN).length} drawing nothing, ${NOT_YET.length} not yet (desk#442)`)
  process.exit(problems.length ? 1 : 0)
}
