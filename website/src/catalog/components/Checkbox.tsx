import { useState } from 'react'
import { Button, Checkbox, Toggle } from '../../../../src/react/index.js'
import type { CatalogEntry } from '../types.js'

/* A checkbox that checks, as a page's would. */
function Box({ initial = false, ...props }: { readonly initial?: boolean } & Omit<Parameters<typeof Checkbox>[0], 'checked' | 'onChange'>) {
  const [on, setOn] = useState(initial)
  return <Checkbox {...props} checked={on} onChange={setOn} />
}

const entry: CatalogEntry = {
  name: 'Checkbox',
  summary: 'For a setting that waits for Save. One that applies at once is a Toggle.',
  states: {
    rest: {
      examples: [
        { caption: 'Unchecked', view: () => <Box label="Share with the club" /> },
        { caption: 'Checked', view: () => <Box label="Share with the club" initial /> },
        { caption: 'Mixed: some of what it stands for', view: () => <Box label="All rides" indeterminate /> },
        { caption: 'With a description', view: () => <Box label="Share with the club" description="Members see the route and the time." initial /> },
      ],
    },
    empty: { none: 'A checkbox is never empty: it is checked, unchecked, or mixed when it stands for several things.' },
    disabled: {
      examples: [
        { caption: 'Unchecked', view: () => <Box label="Share with the club" disabled /> },
        { caption: 'Checked', view: () => <Box label="Share with the club" initial disabled /> },
      ],
    },
    loading: { none: 'A checkbox has no loading state: nothing happens until Save.' },
    error: { none: 'A checkbox has no error of its own. A choice the form needs says so beside it when the person saves.' },
    'long-text': {
      examples: [
        {
          caption: 'A long label and description',
          view: () => (
            <Box
              label="Share this ride, its route and its time with everyone in the club, and on the board at the clubhouse"
              description="Members see the route, the time and who came. People outside the club see nothing, and you can stop sharing at any time."
              initial
            />
          ),
        },
      ],
    },
    rtl: {
      examples: [
        { caption: 'Unchecked', view: () => <Box label="شارك مع النادي" /> },
        { caption: 'Checked, with a description', view: () => <Box label="شارك مع النادي" description="يرى الأعضاء المسار والوقت." initial /> },
      ],
    },
    focus: {
      note: 'Press Tab to move the focus here, and Space to check it.',
      examples: [
        { caption: 'Unchecked', view: () => <Box label="Share with the club" /> },
        { caption: 'Checked', view: () => <Box label="Share with the club" initial /> },
      ],
    },
  },
  hig: [
    { section: 'Selection', anchor: 'selection', rule: 'An on/off setting that waits for Save is a checkbox. One that takes effect immediately is a toggle.' },
    { section: 'Colour', anchor: 'colour', rule: 'Never use colour alone: checked and mixed are told apart by their mark.' },
    { section: 'Accessibility', anchor: 'accessibility', rule: 'Every control has an accessible name, and a visible focus ring.' },
  ],
  doDont: [
    {
      why: 'A checkbox is for a setting that waits for Save; one that applies at once is a switch.',
      do: {
        caption: 'Checkboxes, then Save',
        view: () => (
          <div className="catalog-row">
            <Box label="Share with the club" initial />
            <Button intent="default">Save</Button>
          </div>
        ),
      },
      dont: { caption: 'A switch where Save follows', view: () => <div className="catalog-row"><Toggle label="Share with the club" checked onChange={() => {}} /><Button intent="default">Save</Button></div> },
    },
  ],
}

export default entry
