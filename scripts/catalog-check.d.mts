/** Where the catalog's pages are: one .tsx file per component, named for it. */
export const PAGES: string
/** Whether an export is a component: PascalCase, and a function or a React element type. */
export function isComponent(name: string, value: unknown): boolean
/** The components among a module's exports, sorted. */
export function componentsOf(exports: Readonly<Record<string, unknown>>): string[]
/** The component names with a page in [dir], sorted. */
export function pagesIn(dir: string): string[]
/** What is wrong with the catalog's coverage, one line each; empty when nothing is. */
export function coverageProblems(given: {
  readonly components: readonly string[]
  readonly pages: readonly string[]
  readonly notDrawn: Readonly<Record<string, string>>
  readonly notYet: readonly string[]
}): string[]
