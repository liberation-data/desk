// What the landing page says, for the page (pages/index.astro) and for its Markdown copy (pages/index.md.ts,
// lib/page-markdown.ts) alike, so the two can't drift apart. Plain data: no Astro, so the repository's tests can read it.

export const REPO = 'https://github.com/liberation-data/desk';
export const NPM = 'https://www.npmjs.com/package/@liberation-data/desk';
// The release whose docs public/llms.txt, public/llms-full.txt and public/docs.zip hold, and the page's docs download
// links to. Refreshed at each release with those three files (website/README.md); the website workflow checks they all
// name the same release.
export const DOCS = '0.85.0';
export const DOCS_RELEASE = `${REPO}/releases/tag/v${DOCS}`;
export const DOCS_DOWNLOAD = `${REPO}/releases/download/v${DOCS}/desk-docs-${DOCS}`;
export const TITLE = 'Desk: a desktop environment for React apps';
export const DESCRIPTION = 'Build React apps with windows, a dock, a menu bar and keyboard shortcuts.';
export const INSTALL = 'npm install @liberation-data/desk';

// A screenshot from the repository's docs/screenshots, by its file's name.
export type Shot = 'arrange' | 'menus' | 'search' | 'setup' | 'chat' | 'look-gnome' | 'light';

export const SHOWCASE = {
    shot: 'arrange',
    alt: 'Four windows arranged on the desk, with a menu bar and a dock'
} as const satisfies { shot: Shot; alt: string };

export const SHOTS: readonly { shot: Shot; alt: string; title: string; text: string }[] = [
    { shot: 'menus', alt: 'The Window menu open over a filled window, with the dock beside it', title: 'Dock and menu bar', text: 'A dock with badges and stacks, application menus and a Window menu for switching between open windows.' },
    { shot: 'search', alt: 'A search palette over the desk, showing matching windows', title: 'Search', text: 'Keyboard-driven search across results supplied by your application, which can include its open windows.' },
    { shot: 'setup', alt: 'A setup assistant on its welcome step', title: 'Setup assistant', text: 'A multi-step setup wizard with progress indicators.' },
    { shot: 'chat', alt: 'A chat window with a thread of messages and a composer', title: 'Conversation', text: 'A chat interface with a message history and composer. Connect it to a person or an AI backend.' },
    { shot: 'look-gnome', alt: 'Four arranged windows in the GNOME look', title: 'Platform styles', text: 'Choose from GNOME, Windows and macOS styles, or let Desk match the device it’s running on.' },
    { shot: 'light', alt: 'The same four arranged windows in the light theme', title: 'Light and dark', text: 'Customise the appearance through --desk-* CSS variables rather than overriding component styles.' }
];

export const MORE: readonly (readonly [name: string, text: string])[] = [
    ['Tours', 'Build interactive tutorials that guide users through the application itself.'],
    ['Commands', 'Route commands such as Copy, Close and Find to the appropriate component, using a pattern inspired by AppKit’s responder chain.'],
    ['Generated apps', 'Display AI-generated interfaces in sandboxed windows alongside your application’s own content.'],
    ['Dragging between windows', 'Drag and drop typed data between windows, such as a bike ride from a list onto a map.'],
    ['Services', 'Run background tasks independently of the lifetime of a window.'],
    ['Links and Back', 'Open windows through links. Sync the desk with the URL and users can share the windows they have open, or close one with the browser’s Back button.'],
    ['Touch', 'On touchscreens, display one window at a time while preserving the state of the others.'],
    ['No React in the core', 'The core window manager is framework-independent. createDesk() returns a plain object that can be controlled directly by your application, tests or tutorials.']
];

export const SAMPLE = `import { createDesk } from '@liberation-data/desk'
import { Desktop, DeskProvider } from '@liberation-data/desk/react'
import '@liberation-data/desk/desk.css'

const desk = createDesk()

export function App() {
  return (
    <DeskProvider desk={desk}>
      <button onClick={() => desk.open('notes')}>Notes</button>
      <Desktop
        title={id => TITLES[id]}
        renderWindow={id => SURFACES[id]}
        empty={<p>Nothing open</p>}
      />
    </DeskProvider>
  )
}`;
