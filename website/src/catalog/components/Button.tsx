import { Button, Spinner } from '../../../../src/react/index.js'
import { PlusIcon, ShareIcon } from '../icons.js'
import type { CatalogEntry } from '../types.js'

const entry: CatalogEntry = {
  name: 'Button',
  summary: 'A push button. Its intent alone decides its look, and it never submits a form unless asked to.',
  states: {
    rest: {
      examples: [
        { caption: 'Normal', view: () => <Button>Add a bike</Button> },
        { caption: 'Default: the one Return performs', view: () => <Button intent="default">Save ride</Button> },
        {
          caption: 'Tinted: a secondary action beside the default, after Cancel',
          view: () => <div className="catalog-row"><Button>Cancel</Button><Button intent="tinted">Save a copy</Button><Button intent="default">Save ride</Button></div>,
        },
        { caption: 'Quiet: beside the content', view: () => <Button intent="quiet" icon={<ShareIcon />}>Share</Button> },
        { caption: 'Destructive: can’t be undone', view: () => <Button intent="destructive">Delete ride</Button> },
        { caption: 'Small', view: () => <Button size="small">Refresh</Button> },
        { caption: 'With an icon', view: () => <Button icon={<PlusIcon />}>Add a bike</Button> },
        { caption: 'Icon only, named by aria-label', view: () => <Button icon={<PlusIcon />} aria-label="Add a bike" /> },
      ],
    },
    empty: { none: 'A button always says what it does. One with only an icon still has a name, its aria-label: see Icon only, above.' },
    disabled: {
      examples: [
        { caption: 'Normal', view: () => <Button disabled>Add a bike</Button> },
        { caption: 'Default', view: () => <Button intent="default" disabled>Save ride</Button> },
        { caption: 'Tinted', view: () => <Button intent="tinted" disabled>Save a copy</Button> },
        { caption: 'Destructive', view: () => <Button intent="destructive" disabled>Delete ride</Button> },
      ],
    },
    loading: {
      note: 'A button has no loading state of its own. While its action runs, it is disabled with a spinner, which is read aloud.',
      examples: [
        {
          caption: 'Disabled, with a spinner',
          view: () => <Button intent="default" disabled icon={<Spinner size="small" label="Saving the ride" />}>Save ride</Button>,
        },
      ],
    },
    error: { none: 'A button has no error of its own. The error goes beside the field it is about, in words that say how to fix it.' },
    'long-text': {
      note: 'A label stays on one line. Keep it a short verb phrase: a long one makes the button as wide.',
      examples: [
        { caption: 'A long label', view: () => <Button intent="default">Save the ride and send it to everyone in the club</Button> },
      ],
    },
    rtl: {
      examples: [
        { caption: 'Default and normal', view: () => <div className="catalog-row"><Button>إلغاء</Button><Button intent="default">حفظ الرحلة</Button></div> },
        { caption: 'With an icon', view: () => <Button icon={<PlusIcon />}>إضافة دراجة</Button> },
      ],
    },
    focus: {
      note: 'Press Tab to move the focus here. The ring is --desk-focus-ring, 2 px wide and 2 px out.',
      examples: [
        { caption: 'Normal', view: () => <Button>Add a bike</Button> },
        { caption: 'Default', view: () => <Button intent="default">Save ride</Button> },
        { caption: 'Tinted', view: () => <Button intent="tinted">Save a copy</Button> },
        { caption: 'Destructive', view: () => <Button intent="destructive">Delete ride</Button> },
      ],
    },
  },
  hig: [
    { section: 'Buttons', anchor: 'buttons', rule: 'One default button per view, in the accent. It is the action people most likely want, and Return performs it.' },
    { section: 'Buttons', anchor: 'buttons', rule: 'Cancel sits before the default button; Escape performs it.' },
    { section: 'Buttons', anchor: 'buttons', rule: 'Destructive buttons are filled in the bad colour, with white words, and are never the default.' },
    { section: 'Buttons', anchor: 'buttons', rule: 'Tinted buttons are a secondary action beside the default, mostly on touch layouts, and are never the default.' },
    { section: 'Buttons', anchor: 'buttons', rule: 'Quiet buttons have no edge: a light tint shows hover, a deeper one pressed.' },
    { section: 'Buttons', anchor: 'buttons', rule: 'Return never does what can’t be taken back.' },
    { section: 'Writing', anchor: 'writing', rule: 'Buttons say what happens: Delete ride, not OK. Sentence case.' },
    { section: 'Accessibility', anchor: 'accessibility', rule: 'Every interactive element has a visible focus ring, and an icon-only button carries aria-label.' },
  ],
  doDont: [
    {
      why: 'A button says what happens.',
      do: { caption: 'Delete ride', view: () => <div className="catalog-row"><Button>Cancel</Button><Button intent="destructive">Delete ride</Button></div> },
      dont: { caption: 'OK', view: () => <div className="catalog-row"><Button>Cancel</Button><Button intent="destructive">OK</Button></div> },
    },
    {
      why: 'Return never does what can’t be taken back: a destructive action is never the default.',
      do: { caption: 'Destructive, beside Cancel', view: () => <div className="catalog-row"><Button>Cancel</Button><Button intent="destructive">Delete ride</Button></div> },
      dont: { caption: 'Destructive as the default', view: () => <div className="catalog-row"><Button>Cancel</Button><Button intent="default">Delete ride</Button></div> },
    },
    {
      why: 'One default button per view, after Cancel.',
      do: { caption: 'Cancel, then the default', view: () => <div className="catalog-row"><Button>Cancel</Button><Button intent="default">Save ride</Button></div> },
      dont: { caption: 'Two defaults, Cancel last', view: () => <div className="catalog-row"><Button intent="default">Save ride</Button><Button intent="default">Save a copy</Button><Button>Cancel</Button></div> },
    },
    {
      why: 'One tinted button at most, beside the default; Cancel stays a normal button.',
      do: { caption: 'Cancel, tinted, then the default', view: () => <div className="catalog-row"><Button>Cancel</Button><Button intent="tinted">Save a copy</Button><Button intent="default">Save ride</Button></div> },
      dont: { caption: 'Two tinted, one of them Cancel', view: () => <div className="catalog-row"><Button intent="tinted">Cancel</Button><Button intent="tinted">Save a copy</Button><Button intent="default">Save ride</Button></div> },
    },
  ],
}

export default entry
