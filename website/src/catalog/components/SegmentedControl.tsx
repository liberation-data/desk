import { useState } from 'react'
import { SegmentedControl } from '../../../../src/react/index.js'
import type { SegmentedOption } from '../../../../src/react/index.js'
import { BikeIcon } from '../icons.js'
import type { CatalogEntry } from '../types.js'

const BIKES: readonly SegmentedOption<string>[] = [
  { value: 'all', label: 'All' },
  { value: 'road', label: 'Road' },
  { value: 'gravel', label: 'Gravel' },
  { value: 'track', label: 'Track' },
]

/* A control that chooses, as a toolbar's would. */
function Segments({ initial = 'all', options = BIKES, label = 'Filter rides by bike', ...props }: { readonly initial?: string; readonly options?: readonly SegmentedOption<string>[]; readonly label?: string; readonly size?: 'regular' | 'small'; readonly disabled?: boolean; readonly width?: 'fit' | 'fill' }) {
  const [value, setValue] = useState(initial)
  return <SegmentedControl {...props} label={label} options={options} value={value} onChange={setValue} />
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September'].map(m => ({ value: m, label: m }))

const entry: CatalogEntry = {
  name: 'SegmentedControl',
  summary: 'A few exclusive choices side by side: one tab stop, the arrow keys moving the selection, a thumb that slides to it.',
  states: {
    rest: {
      examples: [
        { caption: 'Fit: each option as wide as its label', view: () => <Segments /> },
        { caption: 'Small', view: () => <Segments size="small" /> },
        { caption: 'Fill: the row, every option one width', view: () => <Segments label="Connection" width="fill" initial="direct" options={[{ value: 'direct', label: 'Direct' }, { value: 'endpoint', label: 'Via an endpoint' }]} /> },
        { caption: 'With icons, and a count said in words', view: () => <Segments initial="road" options={[{ value: 'road', label: 'Road (6)', accessibleLabel: 'Road, 6 rides', icon: <BikeIcon /> }, { value: 'gravel', label: 'Gravel (2)', accessibleLabel: 'Gravel, 2 rides', icon: <BikeIcon /> }]} /> },
      ],
    },
    empty: { none: 'A segmented control always has one option chosen: it holds a value, which is what it is for.' },
    disabled: {
      examples: [
        { caption: 'The whole control', view: () => <Segments disabled /> },
        { caption: 'One option, passed by the arrow keys', view: () => <Segments options={BIKES.map(o => (o.value === 'track' ? { ...o, disabled: true } : o))} /> },
      ],
    },
    loading: { none: 'A segmented control has no loading state. What it governs shows its own wait below it.' },
    error: { none: 'A segmented control has no error: every option is a valid choice.' },
    'long-text': {
      note: 'A filter row may have more options than fit: they scroll sideways, the selection kept in view.',
      examples: [
        { caption: 'More options than fit', view: () => <Segments label="Filter rides by month" initial="August" options={MONTHS} /> },
        { caption: 'Long labels', view: () => <Segments label="Show" initial="mine" options={[{ value: 'mine', label: 'Rides I recorded myself' }, { value: 'club', label: 'Rides shared by the club' }]} /> },
      ],
    },
    rtl: {
      examples: [
        { caption: 'One chosen', view: () => <Segments label="تصفية حسب الدراجة" initial="road" options={[{ value: 'all', label: 'الكل' }, { value: 'road', label: 'طريق' }, { value: 'gravel', label: 'حصى' }]} /> },
      ],
    },
    focus: {
      note: 'Press Tab to move the focus to the selection; the arrow keys, Home and End move it.',
      examples: [{ caption: 'The selection focused', view: () => <Segments initial="gravel" /> }],
    },
  },
  hig: [
    { section: 'Selection', anchor: 'selection', rule: 'Two to five mutually exclusive options that are all worth seeing are a segmented control. A choice of many values is a pop-up menu.' },
    { section: 'Selection', anchor: 'selection', rule: 'A filter row may have more; those that don’t fit scroll sideways, the selection kept in view.' },
    { section: 'Selection', anchor: 'selection', rule: 'A count in a label is said in words too (“Chat, 6 matches”), not read out as “Chat (6)”.' },
    { section: 'Selection', anchor: 'selection', rule: 'The selected option is a raised thumb on a recessed track, as tall as a button, which slides to the option chosen.' },
    { section: 'Selection', anchor: 'selection', rule: 'Views, not values, are tabs: they switch what is below them.' },
    { section: 'Keyboard', anchor: 'keyboard', rule: 'Tab moves between groups; arrow keys move within a group, such as a segmented control.' },
  ],
  doDont: [
    {
      why: 'Two to five options, all worth seeing at once. A choice of many values is a pop-up menu.',
      do: { caption: 'Four bikes', view: () => <Segments /> },
      dont: { caption: 'Every month, to choose one', view: () => <Segments label="Month" initial="March" options={MONTHS} /> },
    },
  ],
}

export default entry
