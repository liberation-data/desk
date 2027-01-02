import type { ReactNode } from 'react'
import { Avatar } from '../../../../src/react/index.js'
import type { CatalogEntry } from '../types.js'

/* A picture that loads: a small SVG as a data: URL, so the catalog fetches nothing. */
const PHOTO = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><defs><linearGradient id="g" x2="0" y2="1"><stop offset="0" stop-color="#7dd3fc"/><stop offset="1" stop-color="#0369a1"/></linearGradient></defs><rect width="40" height="40" fill="url(#g)"/><circle cx="20" cy="16" r="7" fill="#f8fafc"/><path d="M6 40c2-9 8-13 14-13s12 4 14 13z" fill="#f8fafc"/></svg>',
)}`
/* A picture that fails: no image in it. */
const BROKEN = 'data:image/png;base64,AAAA'

/* An agent's own mark, as an app draws it: a 5×5 pattern, in the avatar's ink. */
const PATTERN = (
  <svg viewBox="0 0 5 5" fill="currentColor" shapeRendering="crispEdges">
    <rect x="1" y="1" width="1" height="1" /><rect x="3" y="1" width="1" height="1" /><rect x="2" y="2" width="1" height="1" />
    <rect x="1" y="3" width="3" height="1" />
  </svg>
)

function Side({ children }: { readonly children: ReactNode }) {
  return <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--desk-space-3)' }}>{children}</div>
}

/* A row with the name written beside the avatar: the avatar is hidden from the reader, so the name is read once. */
function Row({ name, kind = 'person', detail, tone }: { readonly name: string; readonly kind?: 'person' | 'agent'; readonly detail: string; readonly tone?: 'accent' | 'ok' | 'bad' }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--desk-space-3)' }}>
      <Avatar name={name} kind={kind} decorative {...(tone ? { tone } : {})} />
      <div style={{ display: 'grid', minWidth: 0 }}>
        <span style={{ fontWeight: 600 }}>{name}</span>
        <span className="desk-help">{detail}</span>
      </div>
    </div>
  )
}

const entry: CatalogEntry = {
  name: 'Avatar',
  summary: 'Who, at a glance: a person’s circle or an agent’s rounded square, with their initials, the app’s own mark or a picture.',
  states: {
    rest: {
      note: 'People are circles and agents rounded squares, so the two are told apart by shape. With no tone, the fill is one of eight hues chosen by the seed: the name, or an id.',
      examples: [
        {
          caption: 'People and agents side by side',
          view: () => (
            <Side>
              <Avatar name="Alex Rivera" />
              <Avatar name="Sam Lee" />
              <Avatar name="Build bot 2" kind="agent" />
              <Avatar name="Triage" kind="agent" />
            </Side>
          ),
        },
        {
          caption: 'Tones: neutral, the accent, ok and bad',
          view: () => (
            <Side>
              <Avatar name="Alex Rivera" tone="neutral" />
              <Avatar name="Alex Rivera" tone="accent" />
              <Avatar name="Build bot 2" kind="agent" tone="ok" />
              <Avatar name="Build bot 2" kind="agent" tone="bad" />
            </Side>
          ),
        },
        {
          caption: 'Small, regular and large: 24, 32 and 44 at the default text size',
          view: () => (
            <Side>
              <Avatar name="Sam Lee" size="small" />
              <Avatar name="Sam Lee" />
              <Avatar name="Sam Lee" size="large" />
              <Avatar name="Triage" kind="agent" size="small" />
              <Avatar name="Triage" kind="agent" />
              <Avatar name="Triage" kind="agent" size="large" />
            </Side>
          ),
        },
        {
          caption: 'Two people called Alex, told apart by their ids',
          view: () => (
            <Side>
              <Avatar name="Alex" seed="contact-1" />
              <Avatar name="Alex" seed="contact-2" />
            </Side>
          ),
        },
        {
          // One pair for both schemes, as an agent's chosen look is: the fill 3:1 or more on the light and the dark
          // window (3.7 and 4.8), its mark 5.3:1 on it. A dark fill such as #1e293b would vanish on the dark window.
          caption: 'A picture, and an agent’s own mark and colours, which hold on a light and a dark window',
          view: () => (
            <Side>
              <Avatar name="Alex Rivera" src={PHOTO} />
              <Avatar name="Build bot 2" kind="agent" background="#c2700a" foreground="#0c0a09">{PATTERN}</Avatar>
              <Avatar name="Build bot 2" kind="agent">B2</Avatar>
            </Side>
          ),
        },
        {
          caption: 'In rows, the name beside it: hidden from the reader',
          view: () => (
            <div style={{ display: 'grid', gap: 'var(--desk-space-3)' }}>
              <Row name="Alex Rivera" detail="alex@example.org" />
              <Row name="Build bot 2" kind="agent" detail="Needs you: a question about the release" tone="accent" />
            </div>
          ),
        },
      ],
    },
    empty: {
      note: 'A name with no letters in it (an emoji, a number) shows a question mark, never nothing.',
      examples: [{ caption: 'No letters', view: () => <Side><Avatar name="🚀" /><Avatar name="2024" kind="agent" /></Side> }],
    },
    disabled: { none: 'An avatar isn’t a control. Put it in a Button or a row for something to press; that is what is disabled.' },
    loading: {
      note: 'The initials show until the picture has loaded, so there is never an empty shape.',
      examples: [{ caption: 'A picture, once loaded', view: () => <Avatar name="Alex Rivera" src={PHOTO} size="large" /> }],
    },
    error: {
      note: 'A picture that fails leaves the initials for good: never a broken image.',
      examples: [{ caption: 'A picture that failed', view: () => <Avatar name="Sam Lee" src={BROKEN} size="large" /> }],
    },
    'long-text': {
      note: 'Only two letters are ever drawn, the first of each of the first two words; the name beside it wraps as any text does.',
      examples: [
        { caption: 'A long name', view: () => <Row name="Alexandra Rivera-Montgomery of the Northern Office" detail="alexandra.rivera-montgomery@example.org" /> },
        { caption: 'An address alone, read by its part before the @', view: () => <Side><Avatar name="alex.rivera@example.org" /><Avatar name="sam@example.org" /></Side> },
        { caption: 'A Chinese, Japanese or Korean name: its first character', view: () => <Side><Avatar name="山田太郎" /><Avatar name="김민수" /></Side> },
      ],
    },
    rtl: {
      examples: [
        { caption: 'An Arabic and a Hebrew name', view: () => <Side><Avatar name="سارة لي" /><Avatar name="נועה לוי" /></Side> },
        { caption: 'A row, right to left', view: () => <div dir="rtl"><Row name="سارة لي" detail="sara@example.org" /></div> },
      ],
    },
    focus: { none: 'An avatar takes no focus of its own. In a Button or a row, it is that control’s ring that shows.' },
  },
  hig: [
    { section: 'Lists and tables', anchor: 'lists-and-tables', rule: 'A person is a circle and an agent a rounded square; beside a written name, the avatar is hidden from the reader.' },
    { section: 'Colour', anchor: 'colour', rule: 'Never use colour alone: a state such as “needs you” is said in words beside the avatar, not by its tone alone.' },
    { section: 'Token fields', anchor: 'token-fields', rule: 'A suggestion’s picture, a small avatar, is seen, not read: an option’s name is its words.' },
  ],
  doDont: [
    {
      why: 'A state is said in words beside the avatar, not only by its colour.',
      do: { caption: 'Words beside it', view: () => <Row name="Build bot 2" kind="agent" detail="Needs you" tone="accent" /> },
      dont: { caption: 'A colour alone', view: () => <Avatar name="Build bot 2" kind="agent" tone="bad" /> },
    },
  ],
}

export default entry
