import { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../../src/css/tokens.css'
import '../../../src/css/controls.css'
import '../../../src/css/looks.css'
import '../../../src/css/editor.css'
import { applyThemeBasics } from '../../../src/core/index.js'
import { Editor } from '../../../src/editor/index.js'
import type { EditorHandle } from '../../../src/editor/index.js'

/*
 * A TEST PAGE FOR THE EDITOR: a field like a text area, and a bare one filling a body as a compose window's does,
 * starting with a reply's quote. Below each, what it would send, as HTML and as plain text. `?theme=dark` for dark,
 * `?look=gnome` (or windows) for another look, `?empty=1` to start both empty and show the placeholders.
 * `window.editors` holds both handles for a check script.
 */
const params = new URLSearchParams(location.search)
const look = params.get('look')
applyThemeBasics({ mode: params.get('theme') === 'dark' ? 'dark' : 'light', look: look === 'gnome' || look === 'windows' ? look : 'mac' })

const REPLY =
  '<p>Sounds good. Two things:</p><ul><li><p>I can bring <strong>tea</strong></p></li><li><p>and <em>cake</em></p></li></ul>' +
  '<p>On Monday, Sam Whitlock wrote:</p><blockquote><p>Are you in for Saturday?</p><blockquote><p>Meet at the summit car park at 6.</p></blockquote>' +
  '<p>Details at <a href="https://example.com/ride">the club page</a>.</p></blockquote>'

function Page() {
  const empty = params.get('empty') === '1'
  const field = useRef<EditorHandle>(null)
  const body = useRef<EditorHandle>(null)
  const [out, setOut] = useState({ html: '', text: '' })
  ;(window as unknown as { editors: unknown }).editors = { field, body }
  return (
    <main style={{ display: 'grid', gap: 'var(--desk-space-5)', padding: 'var(--desk-space-5)', maxInlineSize: 720 }}>
      <section style={{ display: 'grid', gap: 'var(--desk-space-2)' }}>
        <span className="desk-label">Note</span>
        <Editor ref={field} label="Note" placeholder="Write a note" {...(empty ? {} : { initial: { text: 'Remember:\n- milk\n- bread' } })} />
      </section>
      <section
        aria-label="Compose"
        style={{ border: '1px solid var(--desk-rule)', borderRadius: 'var(--desk-radius, 10px)', padding: 'var(--desk-space-4)', minBlockSize: 280, display: 'flex', background: 'var(--desk-surface)' }}
      >
        <Editor
          ref={body}
          bare
          label="Message"
          placeholder="Write your message"
          {...(empty ? {} : { initial: { html: REPLY } })}
          onChange={e => setOut({ html: e.html(), text: e.text() })}
          className="page-body"
        />
      </section>
      <pre id="out-text" style={{ color: 'var(--desk-ink)', whiteSpace: 'pre-wrap' }}>{out.text}</pre>
      <pre id="out-html" style={{ color: 'var(--desk-muted)', whiteSpace: 'pre-wrap' }}>{out.html}</pre>
    </main>
  )
}

document.body.style.background = 'var(--desk-ground, var(--desk-surface))'
document.body.style.margin = '0'
document.body.style.fontFamily = 'var(--desk-font)'
createRoot(document.getElementById('root')!).render(<Page />)
