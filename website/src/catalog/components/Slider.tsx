import { useState } from 'react'
import { Slider } from '../../../../src/react/index.js'
import type { CatalogEntry } from '../types.js'

const psi = (value: number) => `${value} psi`

/* A slider that slides, as a page's would. */
function Range({ initial = 32, label = 'Tyre pressure', ...props }: { readonly initial?: number; readonly label?: string; readonly min?: number; readonly max?: number; readonly step?: number; readonly disabled?: boolean; readonly format?: (value: number) => string }) {
  const [value, setValue] = useState(initial)
  return <Slider min={20} max={60} {...props} label={label} value={value} onChange={setValue} />
}

const entry: CatalogEntry = {
  name: 'Slider',
  summary: 'A value along a range, labelled, with the value shown beside the label and read out as it is shown.',
  states: {
    rest: {
      examples: [
        { caption: 'With a unit', view: () => <Range format={psi} /> },
        { caption: 'A plain number', view: () => <Range label="Rides a week" min={0} max={14} initial={3} /> },
        { caption: 'In steps of 5', view: () => <Range label="Tyre pressure" format={psi} step={5} initial={35} /> },
      ],
    },
    empty: { none: 'A slider always holds a value, somewhere along its range.' },
    disabled: { examples: [{ caption: 'Disabled', view: () => <Range format={psi} disabled /> }] },
    loading: { none: 'A slider has no loading state. While its value is on its way, the view shows Loading in its place.' },
    error: { none: 'A slider has no error: it can only hold a value in its range.' },
    'long-text': {
      examples: [
        { caption: 'A long label and value', view: () => <Range label="Pressure in the rear tyre when carrying a full load of camping gear" format={v => `${v} pounds per square inch`} initial={48} /> },
      ],
    },
    rtl: { examples: [{ caption: 'With a unit', view: () => <Range label="ضغط الإطار" format={v => `${v} psi`} /> }] },
    focus: {
      note: 'Press Tab to move the focus here; the arrow keys move the value, and what is said is the shown value.',
      examples: [{ caption: 'Focused', view: () => <Range format={psi} /> }],
    },
  },
  hig: [
    { section: 'Labels make your app drivable', anchor: 'labels-make-your-app-drivable', rule: 'A label names; it never shows the value. Show the value in an output beside the label, or give the widget aria-valuetext.' },
    { section: 'Accessibility', anchor: 'accessibility', rule: 'Everything that can be done with a pointer can be done with a keyboard, with a visible focus ring.' },
    { section: 'Principles', anchor: '1-principles', rule: 'Show the result of an action immediately, where it happened: the value beside the label follows the thumb.' },
  ],
  doDont: [
    {
      why: 'A label names the control and never shows its value: a name travels to an assistant even when the value doesn’t.',
      do: { caption: 'The value beside the label', view: () => <Range format={psi} /> },
      dont: { caption: 'The value in the label', view: () => <Range label="Tyre pressure: 32 psi" /> },
    },
  ],
}

export default entry
