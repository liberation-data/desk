import type { ReactNode } from 'react'

/*
 * What a catalog page is made of (desk#442). One file per component in components/, named for the export it
 * shows (Button.tsx for Button), whose default export is a CatalogEntry. The page at /desk/catalog/<slug>/ is
 * built from it, and `scripts/catalog-check.mjs` counts the file as the component's page.
 */

/** The states every page shows, in this order. A component without one says why instead. */
export const STATES = ['rest', 'empty', 'disabled', 'loading', 'error', 'long-text', 'rtl', 'focus'] as const

export type StateId = (typeof STATES)[number]

/** Each state's heading on the page. */
export const STATE_NAMES: Readonly<Record<StateId, string>> = {
  rest: 'At rest',
  empty: 'Empty',
  disabled: 'Disabled',
  loading: 'Loading',
  error: 'Error',
  'long-text': 'Long text',
  rtl: 'Right to left',
  focus: 'Focus',
}

/** One live example: a caption, and what to draw. `view` may use hooks, so an example can hold its own value. */
export interface Example {
  readonly caption: string
  readonly view: () => ReactNode
}

/** A state the component has: what it is, and the examples that show it. */
export interface Shown {
  readonly note?: string
  readonly examples: readonly Example[]
}

/** A state the component doesn't have, and why: a button has no empty state, it always says what it does. */
export interface NotShown {
  readonly none: string
}

/** A rule from HIG.md, with the heading it is under, as GitHub anchors it: `#text-input` for "Text input". */
export interface HigRule {
  readonly section: string
  readonly anchor: string
  readonly rule: string
}

/** A pair the HIG gives: the right way and the wrong one, side by side, with why. */
export interface DoDont {
  readonly why: string
  readonly do: Example
  readonly dont: Example
}

export interface CatalogEntry {
  /** The export, as `src/react/index.ts` names it. The file is named the same. */
  readonly name: string
  /** One sentence: what it is for. */
  readonly summary: string
  /**
   * Examples that need room, such as cards with a line of why: on its page, two to a row at most, rather than three;
   * on the index, a card two columns wide wherever the grid has two or more.
   */
  readonly wide?: boolean
  readonly states: Readonly<Record<StateId, Shown | NotShown>>
  readonly hig: readonly HigRule[]
  readonly doDont?: readonly DoDont[]
}

export const isShown = (state: Shown | NotShown): state is Shown => 'examples' in state

/** Where a component's page is, under /desk/catalog/: TextField at text-field. */
export const slugOf = (name: string): string => name.replace(/(?<=[a-z0-9])(?=[A-Z])/g, '-').toLowerCase()

/** The HIG on GitHub, at main, where each rule links. */
export const HIG_URL = 'https://github.com/liberation-data/desk/blob/main/HIG.md'

/**
 * The index's order: the wide entries first, then the rest, each by name. A wide card takes two columns, so later in the
 * list it would leave a hole wherever it fell in a row's last column, and start the next row. One wide entry leading
 * starts the first row, so it leaves none in a grid of any width. Two would, in a grid of three, where the second
 * doesn't fit beside the first. Holes are not filled by moving cards about (dense packing), which would put the order
 * seen out of step with the order Tab takes.
 */
export const indexOrder = (entries: readonly CatalogEntry[]): CatalogEntry[] =>
  [...entries].sort((a, b) => Number(b.wide ?? false) - Number(a.wide ?? false) || a.name.localeCompare(b.name))
