# Browser host: what's different and why

A host runs several Desk apps as workspaces under one dock: the desktop app does it with Electron's views, and the
browser host with iframes in one page. Both run on one core (`WorkspaceSwitcher` in `@liberation-data/desk/host`)
over one adapter (`WorkspaceViews`), and both are held to one suite of specs (`workspaceHostSpecs` in
`@liberation-data/desk/host/specs`): Desk runs it against a fake adapter and the iframes, and a host built on Desk
runs it against its own views.

Anything not listed here behaves the same in both hosts. A difference found that is not listed is a bug in one of
them: write the spec that shows it, and fix the host, or list it here with its reason.

Each difference is a `HostCapabilities` flag the browser's adapter sets to `false` (`FRAME_CAPABILITIES`). The core
and the shell read the flags, never the platform.

## The differences

| | Desktop host | Browser host | Why |
|---|---|---|---|
| **Switching keys** (`keysBeforePage`) | Heard before any app, whichever has the keys | Heard while the host page, or an app on its own origin, has the keys; an app of another origin keeps them | A page never sees the keys pressed in a frame of another origin: the browser's rule, which no host can change. The Workspaces control and the dock always switch. An app on Desk with the framed bridge can pass the switching keys on (not yet built). |
| **Pictures of a workspace** (`capture`) | The overview and the glass of a menu show a picture the host takes of each view | No picture of a frame can be taken from the page that holds it | The browser gives a page no way to draw another origin's frame. The overview shows the live frames scaled down instead; an app's own snapshot message is the other way (measured in desk#324). The glass under a menu is drawn opaque. |
| **The apps' backends** (`backends`) | The host starts, supervises and stops each app's backend | Something else starts them (a developer's run, or a hosting service); the host asks each whether it answers, and shows what to start while it does not | A web page cannot start processes. |
| **Proof of the backend** (`attestation`) | Every response from an app's origin answers a challenge only the backend the host started can; its page signs in with a token the host signs | The browser's origins and the frames' sandbox are the boundary; the console signs in with the browser's own session, being the host page's own origin | No secret is shared between a web page and a backend it did not start. |
| **The menu bar** (`nativeMenus`) | The system's on a Mac; the host draws it on Linux and Windows | The host draws it | A web page has no system menu bar. |
| **Swipes and pinches** (`gestures`) | An app's two-finger swipe moves the workspaces; a pinch opens the overview | Not yet | The apps send them through the hosted protocol in both hosts; the browser host does not act on them yet. |
| **Open in a tab** (`openInTab`) | No | A workspace can be opened in a tab of its own | A browser has tabs. |

## What the browser host relies on

- **Each app opts in to being framed.** An app takes a framing page as its host only when it names the page's origin
  in `<meta name="desk-host-origins" content="…">` (`framedHost`). One that does not runs as if unhosted inside its
  frame: it draws its own menu bar and dock there.
- **The frames are sandboxed.** A frame of another origin than the host page's runs its own scripts, forms and
  dialogs at its own origin, and nothing more: no popups, no downloads, no navigating the host page, as the desktop
  host's lockdown allows none either (`FRAME_SANDBOX`).
- **Messages are checked both ways.** The host hears a frame only from its own window at its own origin, and posts to
  it only at that origin; the app hears its parent only at an origin it named, and posts only there.
- **The page and the apps are one site.** Served from one host name (all `127.0.0.1`, say), so an app's own session
  cookie in its frame is not a third party's.
