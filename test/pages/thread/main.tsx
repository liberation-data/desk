import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import '../../../src/css/tokens.css'
import '../../../src/css/controls.css'
import '../../../src/css/looks.css'
import '../../../src/css/conversation.css'
import { applyThemeBasics } from '../../../src/core/index.js'
import { Thread } from '../../../src/react/index.js'
import type { Message } from '../../../src/react/index.js'

/*
 * A TEST PAGE FOR THE THREAD: a short window onto a conversation longer than it, whose last message an answer is
 * streaming into. `window.thread.stream(words)` adds words to the last message, as a streamed answer does, and
 * `window.thread.add()` adds a message. For scripts/thread-check.mjs.
 */
applyThemeBasics({ mode: 'light', look: 'mac' })

const START: Message[] = Array.from({ length: 12 }, (_, i) => ({
  id: String(i),
  from: i % 2 ? 'me' : 'clerk',
  authorName: 'Ledger clerk',
  body: i % 2 ? `Question ${i}` : `Answer ${i}: two suppliers are overdue, and Halden is the older one.`,
}))

function Page() {
  const [messages, setMessages] = useState(START)
  const [answer, setAnswer] = useState('')
  ;(window as unknown as { thread: unknown }).thread = {
    stream: (words: string) => flushSync(() => setAnswer(a => `${a} ${words}`)),
    add: () => flushSync(() => setMessages(m => [...m, { id: String(m.length), from: 'clerk', body: 'Another answer.' }])),
  }
  const shown = answer ? [...messages, { id: 'streaming', from: 'clerk', authorName: 'Ledger clerk', body: answer }] : messages
  return (
    <div style={{ height: 400, width: 600, border: '1px solid #ccc' }}>
      <Thread messages={shown} />
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Page />)
