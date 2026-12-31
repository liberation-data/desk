import { useState } from 'react'
import { menuAction, TokenField } from '../../../../src/react/index.js'
import type { TokenFieldProps } from '../../../../src/react/index.js'
import type { CatalogEntry } from '../types.js'

/* People as a mail app's To and Cc hold them: a name, and an address. */
interface Person {
  readonly name: string
  readonly address: string
}

const PEOPLE: readonly Person[] = [
  { name: 'Jordan', address: 'jordan@example.org' },
  { name: 'Casey', address: 'casey@example.org' },
  { name: 'Riley', address: 'riley@example.org' },
  { name: 'Morgan', address: 'morgan@example.org' },
  { name: 'نور الهدى', address: 'nour@example.org' },
]

const fullText = (person: Person) => (person.name ? `${person.name} <${person.address}>` : person.address)

/* `Name <address>` or a bare address, separated by commas, semicolons or lines. */
const parse = (text: string): Person[] =>
  text
    .split(/[,;\n]/)
    .map(part => part.trim())
    .filter(Boolean)
    .map(part => {
      const known = PEOPLE.find(person => fullText(person) === part || person.address === part)
      if (known) return known
      const named = /^(.*)<(.+)>$/.exec(part)
      return named ? { name: named[1]!.trim(), address: named[2]!.trim() } : { name: '', address: part }
    })


/* How a contact was found, when not by name: Mail's "Mum (Robin Sample)". Else the address alone. */
const NICKNAMES: Readonly<Record<string, string>> = { 'jordan@example.org': 'Mum', 'riley@example.org': 'Boss' }
const foundAs = (person: Person) => (NICKNAMES[person.address] ? `${NICKNAMES[person.address]} (${person.name})` : person.address)

const suggest = (text: string) => PEOPLE.filter(person => fullText(person).toLowerCase().includes(text.toLowerCase()))
/* Where the list shows how a contact was found, it finds them that way too: "mum". */
const suggestKnown = (text: string) =>
  PEOPLE.filter(person => `${fullText(person)} ${foundAs(person)}`.toLowerCase().includes(text.toLowerCase()))

/* An avatar of initials, never a photo: the app's own picture, drawn in the suggestion's 24px slot. */
const initials = (person: Person) => (
  <span
    style={{
      display: 'grid',
      placeItems: 'center',
      width: 'var(--desk-space-5)',
      height: 'var(--desk-space-5)',
      borderRadius: '50%',
      background: 'color-mix(in srgb, var(--desk-ink) 14%, var(--desk-surface))',
      color: 'var(--desk-ink)',
      fontSize: 'var(--desk-text-small)',
      fontWeight: 600,
    }}
  >
    {(person.name || person.address).split(/\s+/).map(part => part[0]).slice(0, 2).join('')}
  </span>
)

/* Each person's own colour, as their initials circle would have it (desk#488): Desk works a pale fill out from it. */
const TINTED: readonly Person[] = [
  { name: 'Alex', address: 'alex@example.org' },
  { name: 'Sam', address: 'sam@example.org' },
  { name: 'Robin', address: 'robin@example.org' },
  { name: 'Kim', address: 'kim@example.org' },
]
const COLOURS: Readonly<Record<string, string>> = { 'alex@example.org': '#e11d48', 'sam@example.org': '#0d9488', 'robin@example.org': '#ffd60a' }
const colourOf = (person: Person) => COLOURS[person.address]

/* A field that holds its people, as a page's would. */
function People({ initial = [], label = 'To', ...props }: { readonly initial?: readonly Person[]; readonly label?: string } & Partial<TokenFieldProps<Person>>) {
  const [people, setPeople] = useState<Person[]>([...initial])
  return (
    <TokenField<Person>
      label={label}
      value={people}
      onChange={setPeople}
      parse={parse}
      format={person => person.name || person.address}
      fullText={fullText}
      validate={person => (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(person.address) ? null : 'Add the part after the @, as in name@example.org.')}
      suggest={suggest}
      tokenMenu={(person, token) => [
        menuAction('Copy address', () => void navigator.clipboard?.writeText(person.address).catch(() => {})),
        menuAction('Remove', token.remove),
      ]}
      copyText={items => items.map(fullText).join(', ')}
      {...props}
    />
  )
}

const [JORDAN, CASEY, RILEY, MORGAN, NOUR] = PEOPLE as [Person, Person, Person, Person, Person]

/* Enough first names to wrap past the field's four rows, so it scrolls. */
const MANY = ['Quinn', 'Drew', 'Avery', 'Taylor', 'Jamie', 'Lee', 'Jo', 'Kim', 'Sam', 'Robin', 'Alex', 'Charlie', 'Dana', 'Eli', 'Frankie', 'Harper', 'Jesse', 'Logan', 'Parker', 'Reese', 'Rowan', 'Sasha', 'Skyler', 'Toni', 'Blake', 'Cameron']

const entry: CatalogEntry = {
  name: 'TokenField',
  summary: 'A field of tokens: each item typed, pasted or chosen from suggestions (an address, a person) becomes one block, so nobody has to know that commas separate them.',
  states: {
    rest: {
      note: 'Type a name: the suggestions open with nothing highlighted, and their count is said. Only a click, or Return or Tab on one you reached with the arrows, takes it. An app may give each suggestion a picture and a second line of its own.',
      examples: [
        { caption: 'Two people', view: () => <People initial={[JORDAN, CASEY]} /> },
        { caption: 'With help', view: () => <People label="Cc" initial={[RILEY]} help="Everyone here sees the others’ addresses." /> },
        {
          caption: 'Suggestions with initials, how each was found, and the typed letters marked',
          view: () => <People label="Bcc" suggest={suggestKnown} suggestionIcon={initials} suggestionDetail={foundAs} markMatch />,
        },
        { caption: 'Each person in their own colour, their name still saying who', view: () => <People initial={TINTED} tokenTint={colourOf} /> },
      ],
    },
    empty: {
      note: 'A placeholder is an example of what goes here, shown while the field holds nothing.',
      examples: [{ caption: 'Nothing yet', view: () => <People placeholder="name@example.org" /> }],
    },
    disabled: {
      examples: [{ caption: 'Holding two people', view: () => <People initial={[JORDAN, CASEY]} disabled /> }],
    },
    loading: { none: 'A token field has no loading state. Suggestions that take a while come when they come; the field takes typing meanwhile.' },
    error: {
      note: 'A bad item is still a token: in the bad colour, with a mark, and its reason under the field and in its description.',
      examples: [{ caption: 'An address with no domain', view: () => <People initial={[JORDAN, { name: '', address: 'casey@' }]} /> }],
    },
    'long-text': {
      examples: [
        {
          caption: 'Many people, wrapping to a limit, then scrolling',
          view: () => (
            <People
              initial={[JORDAN, CASEY, RILEY, MORGAN, ...MANY.map(name => ({ name, address: `${name.toLowerCase()}@example.org` }))]}
            />
          ),
        },
        { caption: 'A long name', view: () => <People initial={[{ name: 'The Thursday Evening Reading Group and Its Newsletter Committee', address: 'group@example.org' }]} /> },
      ],
    },
    rtl: {
      examples: [{ caption: 'إلى', view: () => <People label="إلى" initial={[NOUR, JORDAN]} /> }],
    },
    focus: {
      note: 'Tab to the field, then press the Left arrow: the token before the text takes the focus ring. Shift with the arrows selects several; Backspace or Delete removes them; Return edits one.',
      examples: [{ caption: 'Three people', view: () => <People initial={[JORDAN, CASEY, RILEY]} /> }],
    },
  },
  hig: [
    { section: 'Token fields', anchor: 'token-fields', rule: 'What is committed is exactly what the person chose: a suggestion is taken only by Return or Tab on a keyboard highlight, or a click.' },
    { section: 'Token fields', anchor: 'token-fields', rule: 'A bad item stays a token, in the bad colour with its reason; the field never refuses or drops what was typed.' },
    { section: 'Text input', anchor: 'text-input', rule: 'Every field has a visible label. A placeholder is an example, never the label.' },
    { section: 'Menus', anchor: 'menus', rule: 'Context menus open from the keyboard too (the Menu key or Shift+F10), and give focus back to the item when they close.' },
    { section: 'Accessibility', anchor: 'accessibility', rule: 'Touch targets are at least 44 × 44 px, even when the visible control is smaller.' },
  ],
  doDont: [
    {
      why: 'A token field is for a list of people or things. One value, or free text, is a text field.',
      do: { caption: 'People to send to', view: () => <People initial={[JORDAN]} /> },
      dont: { caption: 'One value as a token', view: () => <People label="Subject" initial={[{ name: 'Lunch on Friday', address: 'Lunch on Friday' }]} validate={() => null} suggest={() => []} /> },
    },
  ],
}

export default entry
