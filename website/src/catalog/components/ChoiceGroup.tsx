import { useState } from 'react'
import { ChoiceGroup } from '../../../../src/react/index.js'
import type { ChoiceOption } from '../../../../src/react/index.js'
import { ChipIcon, CloudIcon } from '../icons.js'
import type { CatalogEntry } from '../types.js'

type Where = 'here' | 'server' | 'cloud'

const WHERE: readonly ChoiceOption<Where>[] = [
  { value: 'here', label: 'On this computer', icon: <ChipIcon />, tag: '4 GB', description: 'Private, and works offline. Slower on a laptop.' },
  { value: 'server', label: 'On your server', icon: <ChipIcon />, description: 'Fast, and stays on your network.' },
  { value: 'cloud', label: 'In the cloud', icon: <CloudIcon />, tag: 'needs a key', description: 'The fastest. What you ask leaves this computer.' },
]

/* Cards that choose, as a setup step's would. */
function Cards({ initial = 'here', options = WHERE, ...props }: { readonly initial?: Where | null; readonly options?: readonly ChoiceOption<Where>[]; readonly label?: string; readonly labelHidden?: boolean }) {
  const [value, setValue] = useState<Where | null>(initial)
  return <ChoiceGroup label="Where the model runs" {...props} options={options} value={value} onChange={setValue} />
}

const entry: CatalogEntry = {
  name: 'ChoiceGroup',
  summary: 'A few rich options as cards, each with a name and a line of why. The whole card chooses; underneath, they are radios.',
  wide: true,
  states: {
    rest: {
      examples: [
        { caption: 'One chosen: the accent edge and a ✓', view: () => <Cards /> },
        { caption: 'Without icons or tags', view: () => <Cards options={WHERE.map(({ icon: _, tag: __, ...o }) => o)} initial="server" /> },
      ],
    },
    empty: {
      note: 'Nothing is chosen until the person chooses: no card has the edge or the ✓, and Tab reaches the first.',
      examples: [{ caption: 'None chosen', view: () => <Cards initial={null} /> }],
    },
    disabled: {
      note: 'A group is never disabled as a whole; a card that can’t be chosen yet is, and its line says why.',
      examples: [
        {
          caption: 'One card disabled',
          view: () => <Cards options={WHERE.map(o => (o.value === 'cloud' ? { ...o, disabled: true, description: 'Add a key in Settings to use it.' } : o))} />,
        },
      ],
    },
    loading: { none: 'A choice group has no loading state. While its options are on its way, the step shows Loading in their place.' },
    error: { none: 'A choice group has no error of its own: its options are all valid. A step that needs a choice says so beside the group.' },
    'long-text': {
      examples: [
        {
          caption: 'Long names and lines of why',
          view: () => (
            <Cards
              options={[
                { value: 'here', label: 'On this computer, with the model downloaded once and kept', tag: '4 GB', description: 'Private, and works with no network at all. On a laptop it is slower, and the fan may run while it answers.' },
                { value: 'server', label: 'On the server your organisation runs for everyone', description: 'Fast, and what you ask stays on your network, where your organisation’s rules apply.' },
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
            <Cards
              label="أين يعمل النموذج"
              options={[
                { value: 'here', label: 'على هذا الحاسوب', icon: <ChipIcon />, tag: '4 GB', description: 'خاص، ويعمل دون اتصال.' },
                { value: 'cloud', label: 'في السحابة', icon: <CloudIcon />, description: 'الأسرع. ما تسأله يغادر هذا الحاسوب.' },
              ]}
            />
          ),
        },
      ],
    },
    focus: {
      note: 'Press Tab to move the focus to the chosen card; the arrow keys move the choice.',
      examples: [{ caption: 'The chosen card focused', view: () => <Cards /> }],
    },
  },
  hig: [
    { section: 'Selection', anchor: 'selection', rule: 'A few rich options, each with a name and a line of why, are choice cards. The whole card chooses.' },
    { section: 'Selection', anchor: 'selection', rule: 'The chosen card has the accent edge and a ✓ in its top corner, and no radio is drawn: the ✓ keeps the choice from being shown in colour alone.' },
    { section: 'Selection', anchor: 'selection', rule: 'Under them the cards are radios, so the arrows move the choice and it is announced as selected.' },
    { section: 'Selection', anchor: 'selection', rule: 'A long list is a selection list, and bare radios are for plain, short labels.' },
    { section: 'Colour', anchor: 'colour', rule: 'Never use colour alone. Pair it with a word, an icon or a shape.' },
  ],
  doDont: [
    {
      why: 'Cards are for a few rich options. Plain, short labels are a radio group.',
      do: { caption: 'Each card says why', view: () => <Cards /> },
      dont: {
        caption: 'Cards for a yes or no',
        view: () => <Cards label="Keep the model" options={[{ value: 'here', label: 'Yes' }, { value: 'cloud', label: 'No' }]} />,
      },
    },
  ],
}

export default entry
