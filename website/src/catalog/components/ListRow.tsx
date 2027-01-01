import { List, ListRow } from '../../../../src/react/index.js'
import type { ReactNode } from 'react'
import { BikeIcon, CloudIcon, ShareIcon } from '../icons.js'
import { OnRecess, Switch } from '../lists.js'
import type { CatalogEntry } from '../types.js'

/* One row in a List of its own, on the recess, as a phone's settings draw it. */
const InList = ({ children, label = 'Settings' }: { readonly children: ReactNode; readonly label?: string }) => (
  <OnRecess>
    <List label={label}>{children}</List>
  </OnRecess>
)

const entry: CatalogEntry = {
  name: 'ListRow',
  summary: 'A row of a List: one that opens something, with a chevron, or one that holds a control.',
  states: {
    rest: {
      examples: [
        { caption: 'Opens something: the whole row, with a chevron', view: () => <InList><ListRow title="Bikes" leading={<BikeIcon />} onOpen={() => {}} /></InList> },
        { caption: 'With the value it opens, before the chevron', view: () => <InList><ListRow title="Units" detail="Kilometres" onOpen={() => {}} /></InList> },
        { caption: 'With a subtitle', view: () => <InList><ListRow title="Sharing" subtitle="alex@example.com" leading={<ShareIcon />} onOpen={() => {}} /></InList> },
        { caption: 'Holds a switch, named by its title, and opens nothing', view: () => <InList><ListRow title="Sync rides" leading={<CloudIcon />} trailing={<Switch initial />} /></InList> },
        { caption: 'Selected: its page is showing beside the list', view: () => <InList><ListRow title="Bikes" leading={<BikeIcon />} onOpen={() => {}} selected /></InList> },
      ],
    },
    empty: { none: 'A row always has a title: it is what names the row, and its switch.' },
    disabled: {
      examples: [
        { caption: 'A row that opens something', view: () => <InList><ListRow title="Bikes" subtitle="Sign in to see your bikes" onOpen={() => {}} disabled /></InList> },
        { caption: 'A row with a switch: the switch is disabled', view: () => <InList><ListRow title="Sync rides" subtitle="Set by your club" trailing={<Switch initial disabled />} disabled /></InList> },
      ],
    },
    loading: { none: 'A row has no loading state of its own. While what it opens is on its way, the page it opens says so.' },
    error: { none: 'A row has no error of its own: its subtitle says what went wrong, in words that say what to do.' },
    'long-text': {
      examples: [
        {
          caption: 'A long title, subtitle and value wrap, whole',
          view: () => (
            <InList>
              <ListRow
                title="Rides shared with the club’s calendar and its results page"
                subtitle="Everything since you joined, including the rides you marked private at the time"
                detail="Everyone in the club"
                onOpen={() => {}}
              />
            </InList>
          ),
        },
      ],
    },
    rtl: {
      examples: [
        { caption: 'The chevron points left', view: () => <div dir="rtl"><InList label="الإعدادات"><ListRow title="الدراجات" leading={<BikeIcon />} detail="3" onOpen={() => {}} /></InList></div> },
        { caption: 'A switch at the line’s end', view: () => <div dir="rtl"><InList label="الإعدادات"><ListRow title="مزامنة الرحلات" trailing={<Switch initial />} /></InList></div> },
      ],
    },
    focus: {
      note: 'Press Tab to reach the row: the whole row is the focus ring’s, and Return opens it.',
      examples: [{ caption: 'Opens something', view: () => <InList><ListRow title="Bikes" leading={<BikeIcon />} onOpen={() => {}} /></InList> }],
    },
  },
  hig: [
    { section: 'Lists and tables', anchor: 'lists-and-tables', rule: 'A row that opens something is one button or link with a chevron at its end; a row that holds a control opens nothing.' },
    { section: 'Lists and tables', anchor: 'lists-and-tables', rule: 'A list row has one primary line and at most one secondary line.' },
    { section: 'Touch', anchor: 'touch', rule: 'Targets are at least 44 × 44 px.' },
    { section: 'Accessibility', anchor: 'accessibility', rule: 'Every control has an accessible name: a switch in a row is named by the row’s title.' },
  ],
}

export default entry
