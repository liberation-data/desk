import { useState } from 'react'
import { TextField } from '../../../../src/react/index.js'
import type { CatalogEntry } from '../types.js'

/* A field that holds what is typed into it, as a page's would. */
function Field({ initial = '', ...props }: { readonly initial?: string } & Omit<Parameters<typeof TextField>[0], 'value' | 'onChange'>) {
  const [value, setValue] = useState(initial)
  return <TextField {...props} value={value} onChange={event => setValue(event.target.value)} />
}

const entry: CatalogEntry = {
  name: 'TextField',
  summary: 'A labelled text input, whose help or error is linked to it so assistive technology reads them with the field.',
  states: {
    rest: {
      examples: [
        { caption: 'With help', view: () => <Field label="Wheel size" initial="29 in" help="As printed on the tyre’s side." /> },
        { caption: 'Label only', view: () => <Field label="Ride name" initial="Dandenongs loop" /> },
        { caption: 'Label hidden, for a toolbar search', view: () => <Field label="Search rides" labelHidden type="search" placeholder="Search" /> },
      ],
    },
    empty: {
      note: 'A placeholder is an example of what goes here, never the label.',
      examples: [{ caption: 'Nothing typed, an example shown', view: () => <Field label="Ride name" placeholder="Dandenongs loop" /> }],
    },
    disabled: {
      examples: [
        { caption: 'With a value', view: () => <Field label="Wheel size" initial="29 in" disabled /> },
        { caption: 'Empty', view: () => <Field label="Ride name" placeholder="Dandenongs loop" disabled /> },
      ],
    },
    loading: { none: 'A field has no loading state. While what it edits is on its way, the view shows Loading in its place, not an empty field.' },
    error: {
      note: 'The error replaces the help and marks the field invalid. It says what went wrong and how to fix it.',
      examples: [
        { caption: 'An error', view: () => <Field label="Wheel size" initial="45 in" help="As printed on the tyre’s side." error="Enter a size from 12 to 29 inches." /> },
      ],
    },
    'long-text': {
      examples: [
        {
          caption: 'A long label, value and help',
          view: () => (
            <Field
              label="The name this ride is shown by in the club’s weekly summary"
              initial="Dandenongs loop by way of the 1 in 20, the Wall and back down through Sassafras"
              help="Everyone in the club sees it, in the email and on the board at the clubhouse, until the ride is over."
            />
          ),
        },
      ],
    },
    rtl: {
      examples: [
        { caption: 'With help', view: () => <Field label="اسم الرحلة" initial="حلقة داندينونغ" help="يراه كل أعضاء النادي." /> },
        { caption: 'An error', view: () => <Field label="مقاس العجلة" initial="45" error="أدخل مقاسًا من 12 إلى 29 بوصة." /> },
      ],
    },
    focus: {
      note: 'Press Tab to move the focus here. A field shows focus on its own edge, in the ring’s colour, with a soft halo.',
      examples: [
        { caption: 'Valid', view: () => <Field label="Ride name" initial="Dandenongs loop" /> },
        { caption: 'Invalid', view: () => <Field label="Wheel size" initial="45 in" error="Enter a size from 12 to 29 inches." /> },
      ],
    },
  },
  hig: [
    { section: 'Text input', anchor: 'text-input', rule: 'Every field has a visible label. A placeholder is an example, never the label.' },
    { section: 'Text input', anchor: 'text-input', rule: 'Validate when a person leaves a field or submits, not on every keystroke, except to lift an error they are fixing.' },
    { section: 'Text input', anchor: 'text-input', rule: 'Put the error beside the field, in words that say how to fix it.' },
    { section: 'Writing', anchor: 'writing', rule: 'Errors say what went wrong and what to do next. No apologies, no blame, no codes on their own.' },
    { section: 'Labels make your app drivable', anchor: 'labels-make-your-app-drivable', rule: 'Every control has a name a person would use, and a label names it: it never shows the value.' },
    { section: 'Code', anchor: 'code', rule: 'Code people copy is a code block, never a read-only text field.' },
  ],
  doDont: [
    {
      why: 'Every field has a visible label. A placeholder is an example, never the label: it goes as soon as the person types.',
      do: { caption: 'A label, and an example', view: () => <Field label="Wheel size" placeholder="29 in" /> },
      dont: { caption: 'The placeholder as the label', view: () => <Field label="Wheel size" labelHidden placeholder="Wheel size" /> },
    },
    {
      why: 'An error says what went wrong and how to fix it.',
      do: { caption: 'How to fix it', view: () => <Field label="Wheel size" initial="45 in" error="Enter a size from 12 to 29 inches." /> },
      dont: { caption: 'Only that it is wrong', view: () => <Field label="Wheel size" initial="45 in" error="Invalid input (E42)" /> },
    },
  ],
}

export default entry
