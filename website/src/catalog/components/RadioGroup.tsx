import { useState } from 'react'
import { RadioGroup } from '../../../../src/react/index.js'
import type { RadioOption } from '../../../../src/react/index.js'
import type { CatalogEntry } from '../types.js'

type Units = 'metric' | 'imperial' | 'mixed'

const UNITS: readonly RadioOption<Units>[] = [
  { value: 'metric', label: 'Kilometres and metres' },
  { value: 'imperial', label: 'Miles and feet' },
  { value: 'mixed', label: 'Kilometres and feet', description: 'As some climbing clubs count.' },
]

type Wallpaper = 'dusk' | 'ridge' | 'none'

const swatch = (background: string) => <span style={{ display: 'block', inlineSize: '100%', blockSize: '100%', background }} />

const WALLPAPERS: readonly RadioOption<Wallpaper>[] = [
  { value: 'dusk', label: 'Dusk', picture: swatch('linear-gradient(160deg, #f6a96b, #6b4fa1)') },
  { value: 'ridge', label: 'Ridge', picture: swatch('linear-gradient(160deg, #9fd0ff, #2f6b4f)') },
  { value: 'none', label: 'None' },
]

/* Radios that choose, as a Settings row's would. */
function Radios<T extends string>({ initial, options, label = 'Units', ...props }: { readonly initial: T | null; readonly options: readonly RadioOption<T>[]; readonly label?: string; readonly disabled?: boolean; readonly labelHidden?: boolean }) {
  const [value, setValue] = useState<T | null>(initial)
  return <RadioGroup {...props} label={label} options={options} value={value} onChange={setValue} />
}

const entry: CatalogEntry = {
  name: 'RadioGroup',
  summary: 'Mutually exclusive choices that each may need a line of explanation, or a small picture.',
  states: {
    rest: {
      examples: [
        { caption: 'One chosen', view: () => <Radios initial="metric" options={UNITS} /> },
        { caption: 'With pictures; None keeps an empty square', view: () => <Radios label="Wallpaper" initial="dusk" options={WALLPAPERS} /> },
      ],
    },
    empty: { examples: [{ caption: 'None chosen yet', view: () => <Radios initial={null} options={UNITS} /> }] },
    disabled: {
      examples: [
        { caption: 'The whole group', view: () => <Radios initial="metric" options={UNITS} disabled /> },
        { caption: 'One option', view: () => <Radios initial="metric" options={UNITS.map(o => (o.value === 'mixed' ? { ...o, disabled: true } : o))} /> },
      ],
    },
    loading: { none: 'A radio group has no loading state. While its options are on their way, the view shows Loading in their place.' },
    error: { none: 'A radio group has no error of its own. A form that needs a choice says so beside the group when the person saves.' },
    'long-text': {
      examples: [
        {
          caption: 'Long labels and descriptions',
          view: () => (
            <Radios
              label="How distances and climbing are shown everywhere in the app"
              initial="metric"
              options={[
                { value: 'metric', label: 'Kilometres for distance and metres for climbing, as most of the world counts', description: 'Rides shared with you show in these units whatever they were recorded in.' },
                { value: 'imperial', label: 'Miles for distance and feet for climbing' },
              ]}
            />
          ),
        },
      ],
    },
    rtl: {
      examples: [
        {
          caption: 'One chosen',
          view: () => (
            <Radios
              label="الوحدات"
              initial="metric"
              options={[
                { value: 'metric', label: 'الكيلومترات والأمتار' },
                { value: 'imperial', label: 'الأميال والأقدام', description: 'كما تعدّها بعض الأندية.' },
              ]}
            />
          ),
        },
      ],
    },
    focus: {
      note: 'Press Tab to move the focus to the chosen radio; the arrow keys move the choice.',
      examples: [{ caption: 'The chosen radio focused', view: () => <Radios initial="metric" options={UNITS} /> }],
    },
  },
  hig: [
    { section: 'Selection', anchor: 'selection', rule: 'More than a segmented control holds: a pop-up menu or a list of radio choices.' },
    { section: 'Selection', anchor: 'selection', rule: 'A choice between pictures (a wallpaper, a theme) stays a list of radio choices, each with a small square picture before its label; an option with no picture keeps an empty square, so the labels stay in line.' },
    { section: 'Selection', anchor: 'selection', rule: 'Bare radios are for plain, short labels; a few rich options are choice cards.' },
    { section: 'Writing', anchor: 'writing', rule: 'Sentence case for labels.' },
  ],
  doDont: [
    {
      why: 'Labels are in sentence case. Title case is for the names of apps and windows.',
      do: { caption: 'Sentence case', view: () => <Radios initial="metric" options={UNITS.slice(0, 2)} /> },
      dont: { caption: 'Labels in title case', view: () => <Radios initial="metric" options={[{ value: 'metric', label: 'Kilometres And Metres' }, { value: 'imperial', label: 'Miles And Feet' }]} /> },
    },
  ],
}

export default entry
