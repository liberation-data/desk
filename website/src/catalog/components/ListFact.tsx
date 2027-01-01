import { List, ListFact } from '../../../../src/react/index.js'
import type { ReactNode } from 'react'
import { OnRecess } from '../lists.js'
import type { CatalogEntry } from '../types.js'

const InList = ({ children, label = 'About this phone' }: { readonly children: ReactNode; readonly label?: string }) => (
  <OnRecess>
    <List label={label}>{children}</List>
  </OnRecess>
)

const entry: CatalogEntry = {
  name: 'ListFact',
  summary: 'A fact in a List: a quiet label over its words, which can be selected and copied.',
  states: {
    rest: {
      examples: [
        { caption: 'One fact', view: () => <InList><ListFact label="Email" value="alex@example.com" /></InList> },
        {
          caption: 'Several, split by hairlines',
          view: () => (
            <InList>
              <ListFact label="Name" value="Alex’s phone" />
              <ListFact label="Version" value="0.97.0" />
            </InList>
          ),
        },
      ],
    },
    empty: { none: 'A fact that isn’t known yet says so in words, such as Not set, rather than showing a label over nothing.' },
    disabled: { none: 'A fact is never disabled: nothing in it is pressed.' },
    loading: { none: 'A fact has no loading state: the list holds a spinner in a row of its own until the facts are known.' },
    error: { none: 'A fact has no error of its own. One that couldn’t be read says so as its words.' },
    'long-text': {
      examples: [
        {
          caption: 'A long value wraps, whole: an address breaks where it must',
          view: () => <InList><ListFact label="Sync address" value="https://rides.example.com/clubs/dandenong-ranges-social/members/alex/calendar.ics" /></InList>,
        },
      ],
    },
    rtl: {
      examples: [{ caption: 'A fact', view: () => <div dir="rtl"><InList label="عن هذا الهاتف"><ListFact label="الإصدار" value="0.97.0" /></InList></div> }],
    },
    focus: { none: 'A fact takes no focus: nothing in it is pressed. Its words can still be selected with a pointer or a finger.' },
  },
  hig: [
    { section: 'Lists and tables', anchor: 'lists-and-tables', rule: 'A fact is a quiet label over its words.' },
    { section: 'Colour', anchor: 'colour', rule: 'Set secondary text apart by size and weight, never by making text paler: muted is 4.5:1 or more on every layer.' },
  ],
}

export default entry
