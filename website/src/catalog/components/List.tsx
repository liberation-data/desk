import { List, ListFact, ListRow, Spinner } from '../../../../src/react/index.js'
import { BikeIcon, CloudIcon, ShareIcon } from '../icons.js'
import { OnRecess, Switch } from '../lists.js'
import type { CatalogEntry } from '../types.js'

const Settings = ({ inset = true }: { readonly inset?: boolean }) => (
  <OnRecess>
    <List caption="Connections" footer="Turning sync off keeps the rides already on this phone." inset={inset}>
      <ListRow title="Sync rides" leading={<CloudIcon />} trailing={<Switch initial />} />
      <ListRow title="Bikes" leading={<BikeIcon />} detail="3" onOpen={() => {}} />
      <ListRow title="Sharing" subtitle="alex@example.com" leading={<ShareIcon />} onOpen={() => {}} />
    </List>
  </OnRecess>
)

const entry: CatalogEntry = {
  name: 'List',
  summary: 'A group of rows for a touch layout: a rounded card on the recess, a quiet caption above and a note below.',
  wide: true,
  states: {
    rest: {
      examples: [
        { caption: 'Inset: a card on the recess, with a caption and a note', view: () => <Settings /> },
        { caption: 'Edge to edge, as Material draws a list', view: () => <Settings inset={false} /> },
        {
          caption: 'Facts: a quiet label over each',
          view: () => (
            <OnRecess>
              <List caption="About this phone">
                <ListFact label="Name" value="Alex’s phone" />
                <ListFact label="Version" value="0.97.0" />
              </List>
            </OnRecess>
          ),
        },
      ],
    },
    empty: {
      note: 'A list with nothing in it says what goes there and how to add the first, in a row of its own.',
      examples: [
        {
          caption: 'No bikes yet',
          view: () => (
            <OnRecess>
              <List caption="Bikes" footer="Add a bike to keep track of its parts.">
                <ListRow title="Add a bike" onOpen={() => {}} />
              </List>
            </OnRecess>
          ),
        },
      ],
    },
    disabled: { none: 'A list is never disabled as a whole: a row that can’t be used yet is, and the note says why.' },
    loading: {
      note: 'While its rows are on their way, the list holds a spinner in a row of its own.',
      examples: [
        {
          caption: 'Finding bikes',
          view: () => (
            <OnRecess>
              <List caption="Bikes">
                <ListRow title="Looking for bikes nearby" leading={<Spinner label="Looking for bikes nearby" />} />
              </List>
            </OnRecess>
          ),
        },
      ],
    },
    error: { none: 'A list has no error of its own. A row that couldn’t load says so in its subtitle, and the note says what to do.' },
    'long-text': {
      examples: [
        {
          caption: 'A long caption and note: they wrap, whole',
          view: () => (
            <OnRecess>
              <List
                caption="Connections to the services your club uses for rides, results and the calendar"
                footer="Turning any of these off keeps what is already on this phone. Nothing you saved is sent anywhere until you turn it back on."
              >
                <ListRow title="Sync rides" trailing={<Switch initial />} />
              </List>
            </OnRecess>
          ),
        },
      ],
    },
    rtl: {
      examples: [
        {
          caption: 'The chevron points to the line’s end',
          view: () => (
            <div dir="rtl">
              <OnRecess>
                <List caption="الاتصالات" footer="إيقاف المزامنة يبقي الرحلات على هذا الهاتف.">
                  <ListRow title="مزامنة الرحلات" leading={<CloudIcon />} trailing={<Switch initial />} />
                  <ListRow title="الدراجات" leading={<BikeIcon />} detail="3" onOpen={() => {}} />
                </List>
              </OnRecess>
            </div>
          ),
        },
      ],
    },
    focus: {
      note: 'Press Tab to reach the list: it is one stop. Up and Down move between its rows and switches, Return opens a row.',
      examples: [{ caption: 'Settings', view: () => <Settings /> }],
    },
  },
  hig: [
    { section: 'Lists and tables', anchor: 'lists-and-tables', rule: 'A phone’s or tablet’s screen built for a finger, above all a settings-like one, is inset-grouped lists; a desktop’s are Table and Sidebar.' },
    { section: 'Lists and tables', anchor: 'lists-and-tables', rule: 'A list row has one primary line and at most one secondary line.' },
    { section: 'Keyboard', anchor: 'keyboard', rule: 'Tab moves between groups; arrow keys move within a group, a list among them.' },
    { section: 'Touch', anchor: 'touch', rule: 'Targets are at least 44 × 44 px.' },
    { section: 'Colour', anchor: 'colour', rule: 'Forced colours keep shape and state: cards and separators keep a CanvasText edge.' },
  ],
  doDont: [
    {
      why: 'An on or off setting that takes effect at once is a switch in its row, not a row that opens a page to hold one.',
      do: {
        caption: 'The switch in the row',
        view: () => (
          <OnRecess>
            <List label="Sync">
              <ListRow title="Sync rides" trailing={<Switch initial />} />
            </List>
          </OnRecess>
        ),
      },
      dont: {
        caption: 'A row that opens a page with one switch on it',
        view: () => (
          <OnRecess>
            <List label="Sync">
              <ListRow title="Sync rides" detail="On" onOpen={() => {}} />
            </List>
          </OnRecess>
        ),
      },
    },
  ],
}

export default entry
