# Browser host: what's different and why

A host runs several Desk apps as workspaces under one dock: the desktop app does it with Electron's views, and the
browser host with iframes in one page. Both run on one core (`WorkspaceSwitcher` in `@liberation-data/desk/host`)
over one adapter (`WorkspaceViews`), and both are held to one suite of specs (`workspaceHostSpecs` in
`@liberation-data/desk/host/specs`): Desk runs it against a fake adapter and the iframes, and a host built on Desk
runs it against its own views.

Anything not listed here behaves the same in both hosts. A difference found that is not listed is a bug in one of
them: write the spec that shows it, and fix the host, or list it here with its reason.

Most differences are a `HostCapabilities` flag the browser's adapter sets (`FRAME_CAPABILITIES`); cookies and popups
come from the browser and the frames' sandbox, not a flag. The core and the shell read the flags, never the platform.

## The differences

| | Desktop host | Browser host | Why |
|---|---|---|---|
| **Switching keys** (`keysBeforePage`) | Heard before any app, whichever has the keys | Heard only by the host page, while it has the keys; the host may also listen in a frame of its own origin (the browser lets it read that frame's document), never in one of another origin | A page never sees the keys pressed in a frame of another origin: the browser's rule, which no host can change. The Workspaces control and the dock always switch. An app on Desk with the framed bridge could pass the switching keys on (not yet built). `createFrameViews` itself listens for no keys. |
| **Pictures of a workspace** (`capture`) | The overview and the glass of a menu show a picture the host takes of each view | No picture of a frame can be taken from the page that holds it | The browser gives a page no way to draw another origin's frame. The overview shows the live frames scaled down instead; an app's own snapshot message is the other way (measured in desk#324). The glass under a menu is drawn opaque. |
| **The apps' backends** (`backends`) | The host starts, supervises and stops each app's backend | Something else starts them (a developer's run, or a hosting service); the host asks each whether it answers, and shows what to start while it does not | A web page cannot start processes. |
| **Proof of the backend** (`attestation`) | Every response from an app's origin answers a challenge only the backend the host started can; its page signs in with a token the host signs | The browser's origins and the frames' sandbox are the boundary; the console signs in with the browser's own session, being the host page's own origin | No secret is shared between a web page and a backend it did not start. |
| **The menu bar** (`nativeMenus`) | The system's on a Mac; the host draws it on Linux and Windows | The host draws it | A web page has no system menu bar. |
| **Swipes and pinches** (`gestures`) | An app's two-finger swipe moves the workspaces; a pinch opens the overview | Not yet | The apps send them through the hosted protocol in both hosts; the browser host does not act on them yet. |
| **Cookies** | Each app has a cookie store of its own, so one app never sees another's cookie | Cookies ignore ports: every app on one host name shares the browser's cookie jar with the others and with the host page | The browser keys cookies by host name, not origin. An app's script can read another app's cookie unless it is HttpOnly, and can send requests that carry it; SameSite does not separate them, being one site. A backend served this way names its session cookie for itself, marks it HttpOnly, and checks a request's origin or a CSRF token as it would for any same-site page. |
| **Popups and downloads** | A popup of the app's own origin opens in a locked window; downloads are the host's | None from a frame of another origin: `target=_blank` links, sign-in popups and file exports do nothing | The frame's sandbox (`FRAME_SANDBOX`) allows neither, as the desktop host allows no popup it did not vet. |
| **Open in a tab** (`openInTab`) | No | A workspace can be opened in a tab of its own | A browser has tabs. |

## What the browser host relies on

- **Each app opts in to being framed.** An app takes a framing page as its host only when it names the page's origin
  in `<meta name="desk-host-origins" content="…">` (`framedHost`). One that does not runs as if unhosted inside its
  frame: it draws its own menu bar and dock there.
- **Name exact origins, in the page's head.** `findDeskHost` reads the tag from `<head>` only (and hands its origins
  to `framedHost`), so markup an app renders
  into its body never names a host. Each origin is a scheme, host and port with no path or trailing slash; anything
  else is ignored. A workspace whose address redirects to another origin (`127.0.0.1` to `localhost`, say) is not
  heard from: give the host the address the app ends up at.
- **The tag chooses a host; it does not stop framing.** Any page can still frame the app. An app that should be framed
  only by its host also sends `Content-Security-Policy: frame-ancestors` naming the same origins.
- **The frames are sandboxed.** A frame of another origin than the host page's runs its own scripts, forms and
  dialogs at its own origin, and nothing more: no popups, no downloads, no navigating the host page, as the desktop
  host's lockdown allows none either (`FRAME_SANDBOX`). The sandbox holds while the frame stays off the host page's
  origin: a frame that navigates onto a page of that origin is same-origin with the host (its messages are still
  refused, their origin no longer matching). So every other page at the host
  page's origin, other than the workspaces it frames there, sends `frame-ancestors 'none'`. Workspace addresses are http(s) only (`createFrameViews` throws otherwise), resolved
  against the page's base.
- **Messages are checked both ways.** The host hears a frame only from its own window at its own origin, and posts to
  it only at that origin; the app hears its parent only at an origin it named, and posts only there.
- **The page and the apps are one site.** Served from one host name (all `127.0.0.1`, say), so an app's own session
  cookie in its frame is not a third party's.
