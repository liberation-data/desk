import type { CachedTheme } from '../../../src/themes/index.js'

/*
 * The catalog's named themes, worn by Desk's own named-theme code (src/themes `wearTheme`) as an app's are, but
 * kept under the catalog's own key (./choices), not `desk.theme`: that is the person's theme in any Desk app on
 * the same origin. Each assigns the colour roles and is light or dark itself (HIG.md §2 Colour), so while one is
 * on it decides light or dark. "Desk" is none: Desk's own stylesheet, in the scheme chosen.
 */

const THEMES: readonly (CachedTheme & { readonly name: string; readonly description: string; readonly tokens: Readonly<Record<`--desk-${string}`, string>> })[] = [
  {
    id: 'harbour',
    name: 'Harbour',
    description: 'Light: sea-glass greys, a teal accent.',
    scheme: 'light',
    tokens: {
      '--desk-ground': '#e6efee',
      '--desk-surface': '#ffffff',
      '--desk-titlebar': '#e4eeed',
      '--desk-band': '#e4eeed',
      '--desk-recess': '#dbe7e6',
      '--desk-ink': '#13211f',
      '--desk-muted': '#41524f',
      '--desk-rule': '#c7d7d5',
      '--desk-accent': '#0f766e',
      '--desk-page': '#f2f6f6',
    },
  },
  {
    id: 'ember',
    name: 'Ember',
    description: 'Dark: warm charcoal, an orange accent.',
    scheme: 'dark',
    tokens: {
      '--desk-ground': '#0e0a08',
      '--desk-surface': '#1c1512',
      '--desk-titlebar': '#150f0c',
      '--desk-band': 'transparent',
      '--desk-recess': 'transparent',
      '--desk-ink': '#f2eae5',
      '--desk-muted': '#b5a69d',
      '--desk-rule': '#3a2c25',
      '--desk-accent': '#f97316',
      '--desk-page': '#2a221e',
    },
  },
]

/** A catalog theme as `wearTheme` puts it on, or null for Desk's own and for an id that is none of them. */
export function catalogTheme(id: string | null): CachedTheme | null {
  const theme = THEMES.find(t => t.id === id)
  return theme ? { id: theme.id, scheme: theme.scheme, tokens: theme.tokens } : null
}

/** The themes' ids, for the kept choice: anything else kept is Desk's own. */
export const THEME_IDS: readonly string[] = THEMES.map(t => t.id)

/** The themes as the switch lists them, Desk's own first. */
export const THEME_CHOICES: readonly { readonly value: string; readonly label: string; readonly scheme?: 'light' | 'dark' }[] = [
  { value: 'desk', label: 'Desk' },
  ...THEMES.map(({ id, name, scheme }) => ({ value: id, label: name, scheme })),
]
