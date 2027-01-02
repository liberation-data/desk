import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { applyThemeBasics, createDesk } from '../../../src/core/index.js'
import { Composer, DeskProvider } from '../../../src/react/index.js'
import { attachReferences, useReferences, writeReference } from '../../../src/references/react.js'
import type { Look } from '../../../src/core/index.js'
import type { Reference, ReferenceAnswer, ReferenceChoice, ReferenceHandle, ReferenceLookup } from '../../../src/references/index.js'
import '../../../src/css/tokens.css'
import '../../../src/css/controls.css'
import '../../../src/css/conversation.css'
import '../../../src/css/looks.css'
import '../../../src/css/references.css'

declare global {
  interface Window {
    late?: number
    plain: ReferenceHandle
    /** A one-line field with references, in `place`: a shadow root, say. */
    another: (place: ParentNode) => ReferenceHandle
    /** Gives the tall text box a value, as its app would. */
    setBrief: (value: string) => void
    /** References in `field`, with these people. */
    attach: (field: HTMLTextAreaElement, addresses: Reference[], onInspect?: (reference: Reference, mark: Element) => void) => ReferenceHandle
  }
}

/*
 * The page `scripts/references-check.mjs` types into: a composer at the foot of the window, a tall text box at its top, and
 * a one-line field with no React. `window.values` holds the value of each, and `window.late` is how long an answer takes. `?look=` and `?scheme=` set the page's.
 */
const thing = (sign: '@' | '#', kind: string, name: string, detail?: string): ReferenceChoice => {
  const key = name.toLowerCase().replace(/\W+/g, '-')
  return { id: key, name, kind, ...(detail ? { detail } : {}), insert: { sign, kind: kind.toLowerCase(), name, key } }
}
const THINGS = [
  thing('@', 'Agent', 'Planner', 'Plans the week’s work'),
  thing('@', 'Agent', 'Reviewer', 'Reads changes before they go out'),
  thing('#', 'Task', 'Fix the sign-in page on narrow screens', 'Website, in progress'),
  thing('#', 'Task', 'Write the release notes'),
  thing('#', 'File', 'budget-2027.xlsx'),
  thing('@', 'Person', 'نور الهدى'),
  thing('#', 'Project', 'Website'),
  // Two of one name.
  ...['Sales', 'Support'].map((detail, i): ReferenceChoice => ({ id: `sam-${i + 1}`, name: 'Sam', kind: 'Person', detail, insert: { sign: '@', kind: 'person', name: 'Sam', key: `sam-${i + 1}` } })),
]
const COMMANDS: ReferenceChoice[] = [{ id: 'focus', name: '/focus', kind: 'Command', detail: 'Work on one thing', insert: '/focus' }]

const NOTES = [
  thing('#', 'Note', 'The printer needs a new roll every Monday', 'Planner, 3 May'),
  thing('#', 'Note', 'Invoices go out on the last working day', 'Planner, 12 May'),
]
/* `#` alone offers the kinds, and `#note:` what is in one. */
const KINDS: ReferenceChoice[] = [
  { id: 'kind-note', name: 'Notes', kind: 'Kind', detail: 'What your agents wrote down', insert: '#note:' },
  { id: 'kind-task', name: 'Tasks', kind: 'Kind', detail: 'Work, by its title', insert: '#task:' },
]

const named = (choices: ReferenceChoice[], words: string) => choices.filter(({ name }) => name.toLowerCase().includes(words.toLowerCase()))
function answerTo(sign: string, words: string): ReferenceAnswer {
  if (sign === '/') return { choices: named(COMMANDS, words) }
  if (sign === '#' && words === '') return { choices: KINDS }
  if (sign === '#' && words.startsWith('note:')) return { choices: named(NOTES, words.slice(5)), within: ['Notes'] }
  return { choices: named(THINGS, words) }
}

const lookup: ReferenceLookup = ({ sign, words }, show) => {
  const answer = answerTo(sign, words)
  const late = setTimeout(() => show(answer), window.late ?? 20)
  return () => clearTimeout(late)
}

const addresses = THINGS.flatMap(({ insert }) => (typeof insert !== 'string' && insert.sign === '@' ? [insert] : []))

const values: Record<string, string> = {}
Object.assign(window, { values, sent: [] as string[] })

function Chat() {
  const [value, setValue] = useState(`Ask ${writeReference({ sign: '@', kind: 'agent', name: 'Planner', key: 'planner' })} about it `)
  values.chat = value
  const references = useReferences({ value, onChange: setValue, lookup, addresses, scope: 'page' })
  return (
    <Composer
      fieldRef={references.ref}
      value={references.text}
      onChange={references.onText}
      onSubmit={() => {
        ;(window as unknown as { sent: string[] }).sent.push(value)
        setValue('')
      }}
      label="Message"
    />
  )
}

function Brief() {
  const [value, setValue] = useState('')
  values.brief = value
  window.setBrief = setValue
  const references = useReferences({ value, onChange: setValue, lookup, addresses, scope: 'page' })
  return (
    <div {...references.wrapper}>
      <textarea aria-label="Brief" className="desk-input" maxLength={2000} style={{ height: 96, width: 340 }} ref={references.ref} value={references.text} onChange={references.onText} />
    </div>
  )
}

const query = new URLSearchParams(location.search)
applyThemeBasics({ mode: query.get('scheme') === 'dark' ? 'dark' : 'light', look: (query.get('look') ?? 'mac') as Look })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DeskProvider desk={createDesk()}>
      <main style={{ display: 'flex', flexDirection: 'column', gap: 16, height: '100vh', background: 'var(--desk-surface)', color: 'var(--desk-ink)' }}>
        <div style={{ padding: 16 }}><Brief /></div>
        <div id="plain" style={{ padding: 16 }} />
        <div style={{ marginTop: 'auto' }}><Chat /></div>
      </main>
    </DeskProvider>
  </StrictMode>,
)

const plain = document.createElement('input')
plain.setAttribute('aria-label', 'Ask')
plain.className = 'desk-input'
plain.style.width = '200px'
/** A box of its own for `field`, as each needs. */
const boxed = (field: HTMLElement) => {
  const box = Object.assign(document.createElement('div'), { className: 'desk-reference-field' })
  box.append(field)
  return box
}
const mount = () => {
  const place = document.getElementById('plain')
  if (!place) return void requestAnimationFrame(mount)
  place.append(boxed(plain))
  window.plain = attachReferences(plain, '', () => ({ scope: 'page', lookup, addresses, onChange: value => (values.plain = value) }))
}
mount()
window.another = place => {
  const field = document.createElement('input')
  place.append(boxed(field))
  return attachReferences(field, '', () => ({ scope: 'other', lookup, addresses, onChange: value => (values.another = value) }))
}
window.attach = (field, addresses, onInspect) => attachReferences(field, '', () => ({ lookup, addresses, onInspect, onChange: () => {} }))
