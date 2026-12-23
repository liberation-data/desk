import type { NamedTheme, ThemeSource } from '../../../src/themes/index.js'

/*
 * The catalog's named themes, put on by Desk's own named-theme code (src/themes) as an app's are. Each assigns
 * every colour role and is light or dark itself (HIG.md §2 Colour), so while one is on it decides light or dark.
 * "Desk" is none: Desk's own stylesheet, in the scheme chosen.
 */

const THEMES: readonly (NamedTheme & { readonly tokens: Record<`--desk-${string}`, string> })[] = [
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

export const CATALOG_THEMES: ThemeSource = {
  list: async () => THEMES.map(({ tokens: _, ...listed }) => listed),
  load: async id => {
    const theme = THEMES.find(t => t.id === id)
    if (!theme) throw new Error(`no theme called ${id}`)
    return { tokens: theme.tokens }
  },
}

/** The themes as the switch lists them, Desk's own first. */
export const THEME_CHOICES: readonly { readonly value: string; readonly label: string; readonly scheme?: 'light' | 'dark' }[] = [
  { value: 'desk', label: 'Desk' },
  ...THEMES.map(({ id, name, scheme }) => ({ value: id, label: name, ...(scheme ? { scheme } : {}) })),
]
