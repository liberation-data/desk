import { useState } from 'react'
import { Button, Toggle } from '../../../../src/react/index.js'
import type { CatalogEntry } from '../types.js'

/* A switch that switches, as a page's would. */
function Switch({ initial = false, ...props }: { readonly initial?: boolean } & Omit<Parameters<typeof Toggle>[0], 'checked' | 'onChange'>) {
  const [on, setOn] = useState(initial)
  return <Toggle {...props} checked={on} onChange={setOn} />
}

const entry: CatalogEntry = {
  name: 'Toggle',
  summary: 'A switch for a setting that takes effect at once. One that waits for Save is a Checkbox.',
  states: {
    rest: {
      examples: [
        { caption: 'Off', view: () => <Switch label="Kilometres and metres" /> },
        { caption: 'On', view: () => <Switch label="Kilometres and metres" initial /> },
        { caption: 'With a description', view: () => <Switch label="Kilometres and metres" description="Off shows miles and feet." initial /> },
        { caption: 'Named by aria-label, where its row already says what it is', view: () => <Switch aria-label="Sounds" initial /> },
      ],
    },
    empty: { none: 'A switch is never empty: it is on or off.' },
    disabled: {
      examples: [
        { caption: 'Off', view: () => <Switch label="Kilometres and metres" disabled /> },
        { caption: 'On', view: () => <Switch label="Kilometres and metres" description="Set by your club." initial disabled /> },
      ],
    },
    loading: { none: 'A switch has no loading state: it takes effect at once. A setting that has to be saved somewhere first is a Checkbox with Save.' },
    error: { none: 'A switch has no error of its own. If its change can’t be made, put it back and say why in a toast.' },
    'long-text': {
      examples: [
        {
          caption: 'A long label and description',
          view: () => (
            <Switch
              label="Show the distance in kilometres and the climbing in metres everywhere in the app"
              description="Off shows miles and feet. Rides you have already shared keep the units they were shared in, so the club sees them as you did."
              initial
            />
          ),
        },
      ],
    },
    rtl: {
      examples: [
        { caption: 'Off', view: () => <Switch label="الكيلومترات والأمتار" /> },
        { caption: 'On, with a description', view: () => <Switch label="الكيلومترات والأمتار" description="عند الإيقاف تظهر الأميال." initial /> },
      ],
    },
    focus: {
      note: 'Press Tab to move the focus here, and Space to switch it.',
      examples: [
        { caption: 'Off', view: () => <Switch label="Kilometres and metres" /> },
        { caption: 'On', view: () => <Switch label="Kilometres and metres" initial /> },
      ],
    },
  },
  hig: [
    { section: 'Selection', anchor: 'selection', rule: 'An on/off setting that takes effect immediately is a toggle. One that waits for Save is a checkbox.' },
    { section: 'Accessibility', anchor: 'accessibility', rule: 'Every control has an accessible name: a label, or aria-label where the context already names it.' },
    { section: 'Labels make your app drivable', anchor: 'labels-make-your-app-drivable', rule: 'Desk’s own Toggle registers itself, so a host’s assistant can set it; a switch whose change can’t be undone carries data-assist="off".' },
  ],
  doDont: [
    {
      why: 'A switch takes effect at once. A form that waits for Save uses checkboxes.',
      do: { caption: 'A switch that applies now', view: () => <Switch label="Kilometres and metres" initial /> },
      dont: {
        caption: 'A switch that waits for Save',
        view: () => (
          <div className="catalog-row">
            <Switch label="Kilometres and metres" initial />
            <Button intent="default">Save</Button>
          </div>
        ),
      },
    },
  ],
}

export default entry
